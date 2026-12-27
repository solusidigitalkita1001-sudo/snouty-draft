/**
 * IntentRouter — menentukan apa yang harus terjadi atas sebuah pesan.
 * docs/CONTEXT_ENGINE.md §3, §6 · docs/AI_BEHAVIOR.md.
 *
 * Bentuk kalimat dikenali modul `understanding` (contoh sebagai data + kemiripan makna) dan,
 * hanya bila itu ragu, oleh model generatif (port `ai`). **Keputusan atas hasilnya deterministik
 * dan hidup di sini** — bukan di prompt dan bukan di daftar frasa (aturan proyek 2026-10-07).
 * Dua pembedaan yang menentukan:
 *
 *   - `PRODUCT_LOOKUP` dijawab query MySQL, bukan ekstraksi kebutuhan.
 *   - `REQUIREMENT_MUTATION` ("tambah satu kamar mandi") mengubah state;
 *     `EXPLANATION_REQUEST` ("kenapa ukuran ini") tidak. Salah di sini berarti
 *     mengubah kebutuhan pengguna tanpa diminta — maka **bila ragu, bertanya**:
 *     keyakinan di bawah ambang menjadi `CLARIFICATION_NEEDED`, bukan tebakan.
 */

import { Inject, Injectable } from '@nestjs/common';
import type { ConversationSubject, Intent } from '@snouty/shared-types';
import { AiOutputInvalidError } from '../../ai/domain/ai.errors.js';
import { AI_SERVICE, type AiService } from '../../ai/domain/ai.port.js';
import type { IntentClassification } from '../../ai/domain/extraction-schema.js';
import type { MessageUnderstanding } from '../../understanding/application/message-understanding.js';
import {
  isProductQuestion,
  isRequirement,
  isEmptyHanded,
  isSocial,
  type FineIntent,
} from '../../understanding/domain/labels.js';
import {
  intentForSubject,
  isChoiceFollowUp,
  isFollowUp,
  isFormatFollowUp,
} from '../domain/subject.js';
import type { ReplyTurn } from './reply-writer.js';
import { CORE_REQUIREMENT_FIELDS } from '@snouty/shared-types';
import { extractionToUpdates, withoutFixtureFloors } from './extraction-to-updates.js';
import { extractTechnicalContext, isCaseId } from '@snouty/engineering';
import { knowledgeFacts } from '../infrastructure/knowledge-facts.js';
import { EXAMPLES_ONLY_AI } from './examples-only-ai.js';
import { answerableTopics } from './knowledge-answer.js';
import { mentionsPressure, statesRouteLength } from './knowledge-answer.js';

/**
 * Nilai pekerjaan RENOVASI yang tersurat: jenis pekerjaan, ukuran dan bahan pipa lama, titik air
 * lama, panjang yang diganti. Hanya muncul dari kosakata renovasi yang tersurat, jadi ia penanda
 * kebutuhan yang jauh lebih sempit daripada data inti.
 */
const RENOVATION_FIELDS: ReadonlySet<string> = new Set([
  'water.workType',
  'water.existingMainSize',
  'water.existingPipeMaterial',
  'water.existingOutlets',
  'water.addedOutlets',
  'water.replacementLengthM',
  'water.replacedLine',
]);

function statesRenovation(message: string): boolean {
  return extractionToUpdates({}, message).some((u) => RENOVATION_FIELDS.has(u.path));
}

/** Data inti kebutuhan yang tersurat di teks (parser nilai), tanpa model. */
function coreFactsInText(message: string): number {
  return extractionToUpdates({}, message).filter((u) =>
    (CORE_REQUIREMENT_FIELDS as readonly string[]).includes(u.path),
  ).length;
}

/**
 * Data inti yang bercerita tentang BANGUNAN. Jenis instalasi tidak ikut dihitung: di sebuah
 * pertanyaan produk ia tujuan pipanya ("for sewer", "buat pembuangan"), bukan cerita tentang
 * bangunan — dan produksi 2026-11-03 menjawab "do you have 6 inch pipe for sewer?" dengan
 * "sudah saya catat: pembuangan" berikut formulir.
 */
function buildingFactsInText(message: string): number {
  return extractionToUpdates({}, withoutFixtureFloors(message)).filter(
    (u) =>
      (CORE_REQUIREMENT_FIELDS as readonly string[]).includes(u.path) &&
      u.path !== 'water.installationType',
  ).length;
}

/** Selisih skor yang masih terhitung seri antara "bertanya" dan "menyatakan kebutuhan". */
const QUESTION_TIE = 0.03;

/**
 * Pesan yang maksudnya ragu tetapi sama kuatnya terbaca pertanyaan, dan tidak membawa satu angka
 * bangunan pun: "air keran bau kaporit", "beda clean out sama floor drain". Menyebut keran atau
 * rumah bukan cerita tentang bangunan, dan formulir bukan jawaban sebuah pertanyaan (P42-29).
 */
function asksRatherThanStates(u: MessageUnderstanding): boolean {
  if (u.intent !== null || /\d/.test(u.text)) return false;
  const top = u.intentRanking[0];
  const question = u.intentRanking.find((r) => PIPING_INTENTS.has(r.label));
  return (
    top !== undefined &&
    question !== undefined &&
    question.score >= PIPING_HINT_MIN &&
    top.score - question.score <= QUESTION_TIE
  );
}

/**
 * Topik pengetahuan yang pokoknya ALAT SUMBER AIR itu sendiri: pompa, toren, sumur. Kata yang sama
 * dibaca parser nilai sebagai sumber air, jadi di pertanyaan tentang alat itu ia pokok yang
 * ditanyakan, bukan nilai yang dinyatakan.
 */
// Air yang lemah di bawah toren atap juga: "toren" di kalimat itu pokok yang ditanya (probe v8).
const SOURCE_DEVICE_TOPICS: ReadonlySet<string> = new Set([
  'pompa',
  'ukuran toren',
  'pipa casing',
  'tekanan rendah',
]);

/**
 * Satu-satunya data inti di pesan adalah sumber air, pesannya dikenali YAKIN sebagai pertanyaan
 * (bukan pernyataan kebutuhan), dan topiknya alat sumber itu. Produksi 2026-11-12 dan lagi
 * 2026-12-14: "pipa hisap pompa ukurannya sama dengan pipa keluarnya?" (pertanyaan pemakaian,
 * topik pompa 1,000) dijawab "sudah saya catat: pompa" berikut formulir setelah 50 detik.
 * Pesan yang juga menyebut bangunannya ("rumah 3 lantai perlu pompa dorong ngga?") membawa data
 * inti lain dan tetap dihitung.
 */
function asksAboutSourceDevice(u: MessageUnderstanding): boolean {
  // Jenis pertanyaan yang ragu tidak membatalkan topik alat sumber yang jelas: "sumur bor 40 meter,
  // pompa satelit, pipa casingnya pakai apa?" ragu di antara tiga jenis tapi topiknya casing 0,90
  // (audit live 2026-12-23) — dan dulu dijawab dengan membuka hitungan sumur.
  if (u.intent !== null && isRequirement(u.intent.label)) return false;
  if (!u.knowledgeTopics.some((t) => SOURCE_DEVICE_TOPICS.has(t))) return false;
  const facts = extractionToUpdates({}, u.text).filter(
    (v) =>
      (CORE_REQUIREMENT_FIELDS as readonly string[]).includes(v.path) &&
      v.path !== 'water.installationType',
  );
  return facts.length === 1 && facts[0]?.path === 'water.source';
}

/**
 * Label CONTOH yang jawabannya menutup giliran: di luar topik, urusan komersial, dan pertanyaan
 * tentang apa yang bisa dikerjakan di sini. Ketiganya dijawab teks tetap, dan isyarat kebutuhan di
 * pesan tidak boleh membatalkannya — lihat `withRequirementPrecedence`.
 */
const TERMINAL_FINE_INTENTS: ReadonlySet<string> = new Set([
  'out_of_scope',
  'commercial_question',
  'where_to_buy',
  'identity_question',
  'human_contact',
  'capability_question',
]);

/**
 * Label CONTOH yang tetap di luar topik walau pesannya menyinggung topik berfakta: urusan
 * komersial (garansi, pengiriman, pesanan) dan pertanyaan tentang kemampuan sistem ini.
 */
const KEEPS_OUT_OF_SCOPE: ReadonlySet<string> = new Set([
  'commercial_question',
  'where_to_buy',
  'identity_question',
  'human_contact',
  'capability_question',
]);

/** Label model yang kalah oleh isyarat kebutuhan di teks — lihat `withRequirementPrecedence`. */
const YIELDS_TO_REQUIREMENT: ReadonlySet<Intent> = new Set<Intent>([
  'PRODUCT_LOOKUP',
  'OUT_OF_SCOPE',
  'CLARIFICATION_NEEDED',
]);

/** Keyakinan yang diberikan pada intent yang dikenali dari contoh — di atas ambang, di bawah 1. */
const UNDERSTOOD_CONFIDENCE = 0.9;

/**
 * Intent yang PASTI dari hasil pemahaman — pemetaan label halus (data) ke intent kasar (perilaku),
 * beserta pagarnya. `null` = ragu, tanya model generatif.
 *
 * Pagar yang hidup di sini, bukan di data:
 *   - pertanyaan perusahaan yang juga menyebut kebutuhan bangunan ("pabrik Pralon di mana?" vs
 *     "rumah 2 lantai") → bukan pertanyaan perusahaan;
 *   - label pesaing hanya sah bila pesan memang menyebut merek/rujukan pesaing (Policy 1);
 *   - mutasi dan jawaban klarifikasi mustahil tanpa kebutuhan yang sudah ada → pernyataan kebutuhan;
 *   - lanjutan ("boleh", "lanjut") tanpa subjek aktif tidak punya apa pun untuk dilanjutkan.
 */
export function certainIntent(
  u: MessageUnderstanding,
  hasExistingRequirements: boolean,
): IntentClassification | null {
  // Pembuka atau kebingungan yang sampai ke sini membawa isi (tanpa isi ia dijawab `socialReply`):
  // yang menentukan arah isinya, jadi labelnya dianggap ragu.
  const label = u.intent?.label;
  const fine = isEmptyHanded(label) ? undefined : label;
  const sure = (intent: Intent): IntentClassification => ({
    intent,
    confidence: UNDERSTOOD_CONFIDENCE,
  });
  if (!u.mentionsCompetitor && asksForAnswerFirst(u)) return sure('PRODUCT_LOOKUP');
  // Permintaan penawaran membawa produk dan jumlahnya ("500 batang aw 4 inci, kirim ke proyek
  // cikarang"), jadi ia lolos sebagai pernyataan kasus dan berakhir di ekstraksi yang tidak
  // menemukan apa pun — 42,5 detik lalu ajakan bertanya (produksi 2026-11-02). Yang diminta
  // penawaran, bukan hitungan, jadi labelnya menang atas bentuk kalimatnya.
  if (
    fine === 'commercial_question' ||
    fine === 'where_to_buy' ||
    fine === 'identity_question' ||
    fine === 'human_contact'
  )
    return sure('OUT_OF_SCOPE');
  // Klaim ukuran yang diminta dinilai ("tukang saya bilang pipa 1/2 inci cukup buat 3 lantai,
  // bener ga?"): intentnya memang ragu, karena kalimatnya sekaligus berbunyi seperti pertanyaan
  // harga dan permintaan saran. Menilainya butuh hitungan, jadi ia pernyataan kebutuhan — dan
  // tanpa model: di produksi 2026-11-02 pesan ini 14,2 detik lalu klaimnya tidak dijawab.
  // Klaim yang tidak membawa satu pun data inti tidak bisa dihitung, jadi ia lewat jalur biasa.
  if (u.claimCheck === 'check' && !u.mentionsCompetitor && coreFactsInText(u.text) > 0) {
    return sure('REQUIREMENT_STATEMENT');
  }
  // Kasus teknis yang dikenali dari contoh DENGAN angkanya ("proyek perumahan 50 unit") adalah
  // kebutuhan yang dihitung, bukan pertanyaan pengetahuan — tes FAQ 2026-10-12: dulu dijawab
  // paragraf sambungan rumah, atau jatuh ke model lalu "Silakan, tanyakan saja".
  if (!u.mentionsCompetitor && isCaseStatement(u)) return sure('REQUIREMENT_STATEMENT');
  // Pertanyaan perusahaan yang menyebut mereknya sendiri menang atas topik pengetahuan. Di
  // produksi 2026-11-04 "pipa pralon udah SNI belum?" dijawab arti "PRALON Standard" plus paragraf
  // conduit — yang ditanya sertifikatnya, dan daftar sertifikasinya ada di profil perusahaan.
  if (fine === 'company_question' && u.mentionsOwnBrand && !u.mentionsRequirement) {
    return sure('COMPANY_QUESTION');
  }
  // Pertanyaan tekanan yang tidak menyebut produk apa pun, di percakapan yang sudah punya kasus,
  // adalah pertanyaan tentang kasus itu. "tekanan di lantai paling atas berapa bar?" di kasus ruko
  // 3 lantai dijawab "Kelas tekanan berbeda per jenis pipa. Sebutkan jenis dan ukurannya" setelah
  // 12 detik (produksi 2026-11-04) — jawaban untuk pertanyaan tentang produk, bukan bangunannya.
  if (
    u.productAspect === 'pressure_class' &&
    u.families.length === 0 &&
    hasExistingRequirements &&
    !u.mentionsCompetitor
  ) {
    return sure('EXPLANATION_REQUEST');
  }
  // Tebal dinding / berat / diameter dalam dijawab tabel standar Pralon — aspeknya dari contoh sudah
  // cukup, intent yang ragu tidak perlu menunggu model (live 2026-10-14: "tebal pipa d 4 inch" 122 s).
  if (u.productAspect === 'dimensions' && !u.mentionsCompetitor) return sure('PRODUCT_LOOKUP');
  // Intent ragu tetapi topiknya punya fakta bersumber ("pipa VP sama VU tuh apa?"): pengetahuan.
  // Dan sejak P30-07: intent ragu yang peringkat contohnya menunjuk pertanyaan pipa tanpa topik
  // ("apa itu thrust block dan kapan perlu dipasang?", `knowledge_question` 0,570) juga pengetahuan
  // — jalurnya sudah ada (P30-01), dan menanyakannya ke model generatif di CPU hanya menambah
  // puluhan detik untuk sampai ke kesimpulan yang sama.
  if (fine === undefined) {
    if (u.mentionsCompetitor) return null;
    if (
      answersFromKnowledge(u, hasExistingRequirements) ||
      asksRatherThanStates(u) ||
      asksGeneralKnowledge(u)
    )
      return sure('PRODUCT_LOOKUP');
    // Ragu tetapi menyebut sendiri keluarga produknya dan tidak membawa kebutuhan: "Gue butuh
    // fitting elbow 90 derajat buat uPVC 3/4". Ada rekomendasi Pralon?" dijawab ruas pertanyaan
    // produk dari katalog, dan keluarganya datang dari kosakata — pencocokan nama, bukan tebakan.
    // Menanyakannya ke model generatif di CPU hanya menambah waktu untuk kesimpulan yang sama:
    // 15,8 detik di tahap routing, dari 16,2 detik seluruh giliran (produksi 2026-10-26).
    if (u.families.length > 0 && !u.mentionsRequirement) return sure('PRODUCT_LOOKUP');
    return null;
  }

  // Sapaan yang isinya nama produk adalah pertanyaan tentang produk itu. "aw" paling mirip contoh
  // sapaan (0,775) karena pendeknya, dan dijawab pembuka (produksi 2026-12-14) — padahal kosakata
  // mengenalinya sebagai PVC kelas AW, dan itu pencocokan nama, bukan tebakan.
  if (fine === 'greeting' && u.families.length > 0) return sure('PRODUCT_LOOKUP');
  if (
    fine === 'greeting' ||
    fine === 'out_of_scope' ||
    fine === 'capability_question' ||
    isSocial(fine)
  ) {
    return sure('OUT_OF_SCOPE');
  }
  // Policy 1 menang atas apa pun selain basa-basi: "rumah 2 lantai, lebih bagus Pralon atau
  // Rucika?" adalah pertanyaan pesaing walau bentuk kalimatnya kebutuhan — mereknya tidak boleh
  // diam-diam diekstrak lalu diabaikan (tinjauan 2026-10-08).
  if (u.mentionsCompetitor) return sure('COMPETITOR_QUESTION');
  // Topik yang punya fakta bersumber (data/knowledge) dijawab dari pengetahuan + katalog, walau
  // intent-nya ragu atau terbaca daftar katalog ("pipa pralon bisa buat cairan kimia?" → dulu
  // ikhtisar seluruh katalog; daftar FAQ pemilik 2026-10-09). Pernyataan kebutuhan bangunan tetap
  // kebutuhan — kecuali pertanyaan hitung atas panjang jalur ("27 meter butuh berapa batang?").
  if (answersFromKnowledge(u, hasExistingRequirements)) return sure('PRODUCT_LOOKUP');
  if (fine === 'company_question') {
    // "pabrik Pralon di mana?" menyebut Pralon → perusahaan, walau "pabrik" juga kata kebutuhan;
    // bentuk perusahaan tanpa menyebut Pralon tetapi dengan kebutuhan → biar presedensi memutuskan.
    return u.mentionsOwnBrand || !u.mentionsRequirement ? sure('COMPANY_QUESTION') : null;
  }
  if (fine === 'competitor_question') {
    return u.mentionsCompetitor ? sure('COMPETITOR_QUESTION') : sure('PRODUCT_LOOKUP');
  }
  if (fine === 'requirement_building' || fine === 'requirement_irrigation') {
    return sure('REQUIREMENT_STATEMENT');
  }
  if (fine === 'requirement_technical') return sure('REQUIREMENT_STATEMENT');
  if (fine === 'requirement_mutation') {
    return sure(hasExistingRequirements ? 'REQUIREMENT_MUTATION' : 'REQUIREMENT_STATEMENT');
  }
  if (fine === 'clarification_answer') {
    return sure(hasExistingRequirements ? 'CLARIFICATION_ANSWER' : 'REQUIREMENT_STATEMENT');
  }
  if (fine === 'explanation_request' || fine === 'system_layout_question') {
    // Belum ada kebutuhan yang tercatat: tidak ada solusi untuk dijelaskan. Pesan yang membawa hal
    // kebutuhan ("kenapa rumah 2 lantai butuh pipa 1 inci?", "talang atap 150 m2 berapa inch?")
    // memulai kasusnya supaya dihitung; selain itu model yang memutuskan. Dulu keduanya dijawab
    // "ukurannya baru dihitung setelah Susun rekomendasi" tanpa satu angka pun (audit 2026-10-19).
    if (!hasExistingRequirements)
      return u.mentionsRequirement ? sure('REQUIREMENT_STATEMENT') : null;
    return sure('EXPLANATION_REQUEST');
  }
  if (isProductQuestion(fine)) {
    // Merek pesaing di pertanyaan produk adalah urusan Policy 1, bukan pencarian katalog.
    if (u.mentionsCompetitor) return sure('COMPETITOR_QUESTION');
    return sure('PRODUCT_LOOKUP');
  }
  // Lanjutan yang MENYEBUT produk ("and a tee in the same size?") adalah pertanyaan produk atas
  // subjeknya — dulu jatuh ke pembuka, lalu model menulis "Yes, a 2-inch tee is available" tanpa
  // katalog (audit campuran 2026-10-20).
  if ((fine as FineIntent).startsWith('follow_up_') && u.families.length > 0) {
    return sure('PRODUCT_LOOKUP');
  }
  // Lanjutan tanpa subjek (pemanggil sudah mencoba `subjectContinuation`): tidak ada yang
  // dilanjutkan, jadi yang jujur adalah meminta maksudnya. Dulu jawabannya sapaan perkenalan, dan
  // di tengah obrolan itu terbaca tidak mendengarkan (laporan pemilik 2026-12-25).
  if ((fine as FineIntent).startsWith('follow_up_')) return sure('CLARIFICATION_NEEDED');
  return null;
}

/**
 * Presedensi kebutuhan (docs/AI_BEHAVIOR.md §4): pesan yang membawa kebutuhan bangunan
 * ("… buat rumah 2 lantai?") adalah pernyataan kebutuhan walaupun juga menyebut produk atau
 * model ragu. Model 7B menyebutnya PRODUCT_LOOKUP karena kata PVC/HDPE, lalu pengguna
 * mendapat penjelasan bahan yang sama untuk kedua kalinya. Aturannya di kode: tidak
 * bergantung pada model mana yang sedang dipakai, dan bisa diuji tanpa model.
 */
export function withRequirementPrecedence(
  u: MessageUnderstanding,
  classified: IntentClassification,
  hasCase = false,
): IntentClassification {
  let classification = classified;
  // Policy 1 hanya untuk pesaing: pesan yang cuma menyebut Pralon ("produk Pralon yang
  // terkenal apa?") bukan pertanyaan kompetitor walau model berkata begitu — ia pertanyaan
  // produk. Tanpa pagar ini pengguna mendapat kartu "kriteria netral" untuk pertanyaan
  // tentang Pralon sendiri (laporan pemilik 2026-10-06).
  if (classification.intent === 'COMPETITOR_QUESTION' && !u.mentionsCompetitor) {
    classification = { intent: 'PRODUCT_LOOKUP', confidence: classification.confidence };
  }
  // Pagar yang sama untuk PERUSAHAAN: label model hanya berlaku bila pesannya memang menyebut
  // Pralon atau dikenali sebagai pertanyaan perusahaan. Model 7B melabeli "hi, I want to ask
  // something" sebagai COMPANY_QUESTION (checkpoint Fase 15, S4) — sapaan itu pembuka.
  if (
    classification.intent === 'COMPANY_QUESTION' &&
    !u.mentionsOwnBrand &&
    u.intent?.label !== 'company_question'
  ) {
    classification = { intent: 'OUT_OF_SCOPE', confidence: classification.confidence };
  }
  // Dan pagar yang sama untuk DI LUAR TOPIK: "apa itu thrust block dan kapan perlu dipasang?"
  // dilabeli model sebagai di luar topik, lalu dijawab "ini di luar urusan pemasangan pipa yang
  // bisa saya bantu" setelah 63 detik (produksi 2026-10-26) — padahal itu pertanyaan pipa, dan
  // contoh yang RAGU pun sudah menunjukkannya: peringkat teratasnya pertanyaan pengetahuan
  // (0,570), bukan di luar topik. Label contoh yang ragu tidak cukup untuk MENJAWAB, tetapi
  // cukup untuk menolak dibuang dari domain.
  // Policy 1 tetap di atas pagar ini: pesan yang menyebut pesaing tidak boleh berakhir di jalur
  // produk hanya karena model menyebutnya di luar topik (ditemukan tes P30-07).
  // Topik yang punya FAKTA BERSUMBER juga menolak label di luar topik: "kalau hujannya deras
  // banget gimana?" di kasus air hujan dijawab "itu di luar yang bisa saya bantu … untuk
  // pengiriman, harga, atau urusan pesanan" (produksi 2026-11-03), padahal intensitas hujan yang
  // dipakai hitungan ada angkanya.
  // Urusan komersial dan pertanyaan "apa yang bisa kamu kerjakan" tetap jawaban penutupnya:
  // "pipa saya pecah baru 2 tahun, garansi gimana" menyinggung umur pakai, tetapi yang ditanya
  // garansi — dan itu urusan tim Pralon, bukan pelajaran umur pakai pipa.
  const keepsOutOfScope = KEEPS_OUT_OF_SCOPE.has(u.intent?.label ?? '');
  if (
    classification.intent === 'OUT_OF_SCOPE' &&
    !u.mentionsCompetitor &&
    (pointsAtPiping(u) || (!keepsOutOfScope && answersFromKnowledge(u, hasCase)))
  ) {
    classification = { intent: 'PRODUCT_LOOKUP', confidence: classification.confidence };
  }

  const yields =
    YIELDS_TO_REQUIREMENT.has(classification.intent) ||
    classification.confidence < INTENT_CONFIDENCE_THRESHOLD;
  // Permintaan REKOMENDASI ("rekomendasi produk buat …") bukan lookup: tanpa kebutuhan yang
  // diekstrak tidak ada yang bisa direkomendasikan, dan "Produk mana yang Anda maksud?" adalah
  // jawaban yang salah untuknya (laporan pemilik 2026-10-06, "drainase sawah").
  const recommendationAsLookup =
    classification.intent === 'PRODUCT_LOOKUP' && u.intent?.label === 'advice_request';
  // Pertanyaan produk/pengetahuan yang cuma menyebut tempat ("bedanya pvc aw dan pvc d buat
  // rumah saya?") tanpa cerita tentang bangunan — nol atau satu data inti saja (lantai, kamar
  // mandi, sumber, jenis instalasi) — tetap pertanyaan produk: ditarik ke ekstraksi ia hanya
  // memberi formulir, bukan jawaban (audit live 2026-10-08). Permintaan rekomendasi tetap jalur
  // kebutuhan: nasihatnya memang butuh kebutuhan. Kecuali bila tempatnya disebut bersama fluida
  // di luar cakupan ("pipa jalur air panas boiler hotel"): itu kebutuhan yang harus kena kebijakan
  // cakupan, bukan pertanyaan produk yang berakhir "Produk mana…" (verifikasi live P16-14).
  const productOnly =
    isProductQuestion(u.intent?.label) &&
    u.intent?.label !== 'advice_request' &&
    !u.mentionsOutOfScopeFluid &&
    // Pertanyaan pengetahuan tanpa satu angka pun yang menyebut sumurnya tetap pertanyaan: "sumur
    // gw kering, harus gimana" dulu dibalas "sudah saya catat: pompa" (uji 2026-12-26).
    buildingFactsInText(u.text) <=
      (u.intent?.label === 'knowledge_question' && !/\d/.test(u.text) ? 1 : 0);
  // Pertanyaan bertopik fakta ("pipa conduit buat kabel listrik rumah", "jalur gas rumah") tetap
  // dijawab dari pengetahuan walau menyebut tempat — "rumah" di sini bukan kebutuhan bangunan.
  const knowledge = classification.intent === 'PRODUCT_LOOKUP' && answersFromKnowledge(u, hasCase);
  // Di luar topik yang dikenali dari CONTOH kita sendiri tidak menyerah kepada kata kebutuhan yang
  // kebetulan ada di pesan. "septic tank biofil ada?" menyebut tank dan "pompa air merek apa yang
  // bagus" menyebut pompa, jadi keduanya terbaca pernyataan kebutuhan, masuk ke model ekstraksi,
  // dan dijawab ajakan bertanya setelah 16 detik (produksi 2026-11-02). Aturan menyerah ini memang
  // untuk label di luar topik dari MODEL generatif, yang pernah membuang "rumah 2 lantai" dari
  // domain — bukan untuk label yang contohnya kita tulis sendiri. Pesan yang membawa data inti
  // tetap kebutuhan, sama seperti pagar pertanyaan produk di atas.
  // Satu data inti tidak cukup untuk membatalkannya: "toren merek apa yang bagus" terbaca sebagai
  // sumber air toren oleh parser nilai, padahal yang ditanya merek toren. Dua data inti atau lebih
  // berarti pesannya memang bercerita tentang bangunan — ambang yang sama dipakai diet ekstraksi.
  const ownTerminalAnswer =
    classification.intent === 'OUT_OF_SCOPE' &&
    TERMINAL_FINE_INTENTS.has(u.intent?.label ?? '') &&
    coreFactsInText(u.text) < 2;
  // Pesan RENOVASI yang labelnya ragu ("pipa lamanya galvanis 1/2 inci"): nilainya tersurat dan
  // sudah terbaca parser — ukuran pipa lama, bahannya, jenis pekerjaannya — tetapi kosakata entitas
  // tidak menandainya sebagai kebutuhan, jadi ia berakhir di jalur produk dan dijawab "belum punya
  // acuan" (produksi 2026-11-02), padahal yang terjadi hanyalah pengguna menyebut pipa lamanya.
  // Hanya untuk label yang RAGU: pertanyaan produk yang menyinggung pipa lama ("fitting buat
  // nyambung pipa lama galvanis ke pvc apa?") punya labelnya sendiri dan tetap dijawab di sana.
  const renovationStated = u.intent === null && statesRenovation(u.text);
  if (
    knowledge ||
    asksRatherThanStates(u) ||
    ownTerminalAnswer ||
    (!recommendationAsLookup &&
      !renovationStated &&
      (!yields || !u.mentionsRequirement || productOnly))
  ) {
    return classification;
  }
  return {
    intent: 'REQUIREMENT_STATEMENT',
    confidence: Math.max(classification.confidence, INTENT_CONFIDENCE_THRESHOLD),
  };
}

/**
 * Subjek percakapan yang aktif (Fase 16) menyelesaikan pesan yang tidak berdiri sendiri:
 * "boleh", "lengkap dong", "semuanya" atas subjek PERUSAHAAN adalah pertanyaan perusahaan
 * lanjutan — bukan pesan lepas untuk diklasifikasi ulang (yang berakhir "Produk mana yang
 * Anda maksud?"). Subjek hanya berganti bila pengguna menyebut hal baru.
 */
export function subjectContinuation(
  u: MessageUnderstanding,
  subject: ConversationSubject | undefined,
): RoutingDecision | null {
  if (!subject) return null;
  const choice = subject.kind === 'product' && isChoiceFollowUp(u);
  if (!isFollowUp(u) && !isFormatFollowUp(u) && !choice) return null;
  const intent = intentForSubject(subject.kind);
  return {
    intent,
    confidence: 1,
    shouldExtract: intent === 'REQUIREMENT_STATEMENT',
    mutatesState: intent === 'REQUIREMENT_STATEMENT',
  };
}

/**
 * Presedensi subjek: selama subjeknya perusahaan, pesan yang menyebut Pralon tanpa menyebut
 * produk atau kebutuhan tetap pertanyaan perusahaan walau model berkata PRODUCT_LOOKUP/ragu.
 * "Pralon" yang muncul lagi tidak mengembalikan percakapan ke mode produk.
 */
export function withSubjectPrecedence(
  u: MessageUnderstanding,
  subject: ConversationSubject | undefined,
  classified: IntentClassification,
): IntentClassification {
  if (subject?.kind !== 'company') return classified;
  if (!YIELDS_TO_SUBJECT.has(classified.intent)) return classified;
  if (u.families.length > 0 || u.mentionsRequirement) return classified;
  if (!u.mentionsOwnBrand && u.intent?.label !== 'company_question') return classified;
  return { intent: 'COMPANY_QUESTION', confidence: Math.max(classified.confidence, 0.9) };
}

const YIELDS_TO_SUBJECT: ReadonlySet<Intent> = new Set<Intent>([
  'PRODUCT_LOOKUP',
  'OUT_OF_SCOPE',
  'CLARIFICATION_NEEDED',
]);

/**
 * Keputusan yang tidak butuh model: pesan pertama (belum ada kebutuhan) yang menyebut hal-hal
 * kebutuhan dan bukan pertanyaan "kenapa" / pesaing. `null` = tanya model.
 */
export function fastPathIntent(
  u: MessageUnderstanding,
  hasExistingRequirements: boolean,
): IntentClassification | null {
  if (hasExistingRequirements) return null;
  // Pertanyaan tentang produk punya jalurnya sendiri. "do you have 6 inch pipe for sewer?"
  // menyebut sisi buangan sebagai TUJUAN, dan tanpa pagar ini jalan cepat menjadikannya
  // pernyataan kebutuhan: produksi 2026-11-03 menjawabnya "sudah saya catat: pembuangan"
  // berikut formulir, bukan ketersediaan ukuran yang ditanya.
  if (PRODUCT_QUESTION_INTENTS.has(u.intent?.label ?? '')) return null;
  if (
    !u.mentionsRequirement ||
    u.intent?.label === 'explanation_request' ||
    u.intent?.label === 'system_layout_question'
  ) {
    return null;
  }
  if (u.mentionsCompetitor) return null;
  return { intent: 'REQUIREMENT_STATEMENT', confidence: 0.9 };
}

/**
 * Intent contoh yang berarti "ini pertanyaan tentang pipa dan instalasinya, jawab". Dipakai hanya
 * untuk memagari label DI LUAR TOPIK dari model. Harga sengaja tidak termasuk: "harga tiket
 * pesawat berapa?" memang mirip pertanyaan harga, dan menjawabnya dengan kalimat daftar harga
 * distributor Pralon lebih buruk daripada mengatakan itu di luar topik. Kebutuhan juga tidak
 * termasuk — rutenya sendiri, dan tidak boleh ditarik lewat pagar ini.
 */
const PIPING_INTENTS: ReadonlySet<string> = new Set([
  'product_concept',
  'product_comparison',
  'product_spec',
  'product_range',
  'use_question',
  'knowledge_question',
  'advice_request',
  'explanation_request',
  'system_layout_question',
]);

/**
 * Di bawah skor ini, label contoh teratas tidak berarti apa-apa: kalimat sedomain saling mirip
 * 0,65–0,80 pada bge-m3, jadi 0,4-an adalah derau, bukan petunjuk (docs/AI_BEHAVIOR.md §4a).
 * Di atasnya, label teratas belum cukup untuk MENJAWAB (ambangnya 0,65 di data) tetapi cukup
 * untuk menolak membuang pesannya dari domain.
 */
const PIPING_HINT_MIN = 0.55;

export function pointsAtPiping(u: MessageUnderstanding): boolean {
  const top = u.intentRanking[0];
  return top !== undefined && top.score >= PIPING_HINT_MIN && PIPING_INTENTS.has(top.label);
}

/**
 * Intent yang BOLEH dijawab pengetahuan umum. Daftar izin, bukan daftar larangan: pertanyaan
 * pengetahuan, spesifikasi, pemakaian, dan saran yang tidak tercakup data memang perlu jawaban,
 * sedangkan kebutuhan, jawaban klarifikasi, pertanyaan tentang solusi yang sudah dihitung,
 * perusahaan, harga, dan sapaan punya jalurnya masing-masing. Daftar izin juga tidak ikut melebar
 * sendiri saat label intent baru ditambahkan.
 */
const MAY_ASK_GENERAL: ReadonlySet<string> = new Set([
  'knowledge_question',
  'product_spec',
  'use_question',
  'advice_request',
  'product_concept',
]);

/**
 * Pertanyaan pengetahuan pipa yang TIDAK tercakup data (P30-01): tidak satu pun topik cocok,
 * tidak ada aspek spesifikasi yang ditanya, bukan permintaan penyajian ulang, bukan lanjutan atas
 * subjek, dan intent-nya ada di daftar izin.
 *
 * Tanpa pagar ini, jalur pengetahuan umum akan menyalip jawaban bersumber — dan jawaban bersumber
 * selalu lebih baik: ia terbukti, 200–400 ms, dan tidak memerlukan model.
 *
 * Yang SENGAJA tidak dipakai sebagai pagar: entitas kebutuhan yang disebut pesan. "Kenapa air
 * keran kecil padahal toren penuh?" menyebut toren, dan "kelas kekakuan SN di pipa saluran"
 * menyebut saluran — keduanya pertanyaan pengetahuan, bukan kebutuhan. Yang memutuskan ini
 * kebutuhan atau bukan adalah router sebelum ruas ini, dan ia sudah memutuskan: pesan yang
 * sampai ke sini berintent PRODUCT_LOOKUP.
 */
export function asksGeneralKnowledge(u: MessageUnderstanding): boolean {
  if (u.knowledgeTopics.length > 0 || u.productAspect !== null || u.format !== null) return false;
  if (isFollowUp(u) || isFormatFollowUp(u) || isChoiceFollowUp(u)) return false;
  // Contoh yang YAKIN: label itu sendiri yang menentukan. Contoh yang RAGU (`intent` null):
  // peringkat teratasnya harus benar-benar menunjuk pertanyaan pipa, lengkap dengan lantai
  // skornya — tanpa itu, derau 0,4-an akan menarik pesan apa pun ke jalur ini (P30-07).
  const intent = u.intent?.label ?? null;
  // Bahan yang disebut namanya punya penjelasannya sendiri: "pralon jual pipa galvanis?" ragu antara
  // dua label produk, dan keduanya dijawab jalur bahan (uji 2026-12-25).
  if (intent === null) {
    const nearest = u.intentRanking[0]?.label;
    return pointsAtPiping(u) && (u.families.length === 0 || nearest === 'knowledge_question');
  }
  if (!MAY_ASK_GENERAL.has(intent)) return false;
  // Bahan yang dikenali punya penjelasan sendiri yang utuh ("apa itu pipa PVC?"); yang tidak
  // dikenali ("apa itu thrust block?") tidak punya apa pun untuk dirakit kode.
  return intent !== 'product_concept' || u.families.length === 0;
}

/** Tidak ada satu pun yang terbaca dari pesan ini sendirian. */
export function isUnread(u: MessageUnderstanding): boolean {
  return (
    u.intent === null &&
    u.knowledgeTopics.length === 0 &&
    u.families.length === 0 &&
    u.productAspect === null &&
    !u.mentionsRequirement &&
    extractionToUpdates({}, u.text).length === 0
  );
}

/** Di bawah ini, sistem bertanya alih-alih menebak (docs/AI_BEHAVIOR.md). */
export const INTENT_CONFIDENCE_THRESHOLD = 0.6;

/** Tidak ada bacaan sama sekali. */
const UNSURE: IntentClassification = { intent: 'CLARIFICATION_NEEDED', confidence: 0 };

/**
 * Bacaan cadangan saat model generatif tidak menjawab (P28-02).
 *
 * Pemahaman menyimpan peringkat lengkap, bukan hanya label yang lolos ambang. Bila model yang
 * ditanya karena ambang itu tidak kunjung menjawab, label teratas peringkat lebih baik daripada
 * menyerah — ia tetap mekanisme berbasis contoh yang sama, hanya dengan bar yang lebih rendah,
 * dan dipakai HANYA sebagai cadangan. Di produksi satu pertanyaan produk yang benar dijawab
 * "Maaf, saya belum menangkap maksudnya" semata karena model sedang padat (uji 67 pertanyaan,
 * 2026-10-23).
 *
 * Pagarnya: cadangan tidak pernah MENYENTUH kebutuhan. Intent yang mengekstrak ditolak di sini,
 * karena mengubah apa yang tercatat atas bacaan yang lemah persis kesalahan yang paling mahal
 * (CONTEXT_ENGINE §6) — untuk itu bertanya tetap jawabannya.
 */
export function rankedFallbackIntent(
  u: MessageUnderstanding,
  hasExistingRequirements: boolean,
): IntentClassification | null {
  const top = u.intentRanking[0];
  if (top === undefined) return null;
  const guess = certainIntent(
    { ...u, intent: { label: top.label as FineIntent, score: top.score } },
    hasExistingRequirements,
  );
  if (guess === null || EXTRACTING_INTENTS.has(guess.intent)) return null;
  // Tepat di ambang: cukup untuk dijalankan, tetapi tidak berpura-pura seyakin bacaan yang lolos.
  return { intent: guess.intent, confidence: INTENT_CONFIDENCE_THRESHOLD };
}

/** Intent yang membawa kebutuhan untuk diekstrak dan di-merge ke state. */
const EXTRACTING_INTENTS: ReadonlySet<Intent> = new Set<Intent>([
  'REQUIREMENT_STATEMENT',
  'REQUIREMENT_MUTATION',
  'CLARIFICATION_ANSWER',
]);

/** Intent yang MEMUTASI state kebutuhan (vs sekadar menyatakannya pertama kali). */
const MUTATING_INTENTS: ReadonlySet<Intent> = new Set<Intent>([
  'REQUIREMENT_MUTATION',
  'CLARIFICATION_ANSWER',
]);

export interface RoutingDecision {
  readonly intent: Intent;
  readonly confidence: number;
  /** Perlu memanggil ekstraksi + merge? Edit/penjelasan/lookup → false (nol LLM ekstraksi). */
  readonly shouldExtract: boolean;
  /** Mengubah state yang sudah ada? Menentukan apakah snapshot baru ditulis. */
  readonly mutatesState: boolean;
  /**
   * Model generatif tidak menjawab pada waktunya DAN pemahaman tidak punya bacaan cadangan
   * (P28-02). Bukan "tidak paham" — dan balasannya tidak boleh berpura-pura begitu.
   */
  readonly modelUnavailable?: boolean;
}

/** Batas tunggu klasifikasi model bila tidak diberi — setara baku `LLM_REPLY_TIMEOUT_MS`. */
const CLASSIFY_TIMEOUT_MS = 10_000;

@Injectable()
export class IntentRouter {
  constructor(
    @Inject(AI_SERVICE) private readonly ai: AiService,
    private readonly classifyTimeoutMs: number = CLASSIFY_TIMEOUT_MS,
  ) {}

  async route(
    u: MessageUnderstanding,
    hasExistingRequirements: boolean,
    recentTurns: readonly ReplyTurn[] = [],
    subject: ConversationSubject | undefined = undefined,
  ): Promise<RoutingDecision> {
    // Pesan lanjutan atas subjek aktif tidak diklasifikasi ulang (Fase 16) — nol model.
    // Pesan tanpa satu huruf atau angka pun ("   ?", "👍") tidak membawa apa pun untuk dipahami
    // model — dijawab pembuka tanpa 28 detik klasifikasi (audit live 2026-10-08).
    if (!/[\p{L}\p{N}]/u.test(u.text)) {
      // Perkenalan hanya pantas sebagai balasan pertama; "??" di tengah obrolan berarti jawaban
      // tadi tidak dimengerti.
      const talking = recentTurns.some((turn) => turn.role === 'assistant');
      return {
        intent: talking ? 'CLARIFICATION_NEEDED' : 'OUT_OF_SCOPE',
        confidence: 1,
        shouldExtract: false,
        mutatesState: false,
      };
    }

    const continued = subjectContinuation(u, subject);
    if (continued) return continued;

    // Subjek perusahaan aktif: "pabriknya di mana?", "alamat kantor pusatnya?" adalah pertanyaan
    // perusahaan walau "pabrik"/"kantor" juga kata kebutuhan dan Pralon tidak disebut lagi —
    // tanpa ini jalur cepat kebutuhan menyambarnya dan menanyakan jumlah kamar mandi.
    if (
      u.intent?.label === 'company_question' &&
      subject?.kind === 'company' &&
      u.families.length === 0
    ) {
      return {
        intent: 'COMPANY_QUESTION',
        confidence: 0.9,
        shouldExtract: false,
        mutatesState: false,
      };
    }

    // Bentuk yang dikenali dari contoh diputuskan di kode, bukan oleh model: "pralon itu apa?"
    // tidak pernah menjadi pencarian produk apa pun kata model (Fase 16). Pesan PERTAMA yang
    // menyebut hal-hal kebutuhan berakhir REQUIREMENT_STATEMENT (P14-07). Model generatif hanya
    // untuk yang tidak mirip contoh mana pun — di CPU, satu panggilan 10–60 detik.
    const certain = certainIntent(u, hasExistingRequirements);
    const fast = certain ?? fastPathIntent(u, hasExistingRequirements);
    // `null` dari model = ia tidak menjawab (batas waktu / keluaran tidak valid), bukan "ragu".
    // Bacaan teratas pemahaman dipakai sebagai cadangan sebelum menyerah (P28-02).
    const answered =
      fast ?? (await this.classifyWithinLimit(u.text, hasExistingRequirements, recentTurns));
    const fallback = answered ?? rankedFallbackIntent(u, hasExistingRequirements);
    const classification = withSubjectPrecedence(
      u,
      subject,
      withRequirementPrecedence(u, fallback ?? UNSURE, hasExistingRequirements),
    );

    // Ragu → bertanya. Mengubah kebutuhan tanpa diminta jauh lebih mahal daripada
    // satu pertanyaan tambahan (CONTEXT_ENGINE §6).
    if (classification.confidence < INTENT_CONFIDENCE_THRESHOLD) {
      return {
        intent: 'CLARIFICATION_NEEDED',
        confidence: classification.confidence,
        shouldExtract: false,
        mutatesState: false,
        // Tanpa model di percakapan tidak ada yang "kehabisan waktu": pesannya memang tidak terbaca.
        ...(fallback === null && this.ai !== EXAMPLES_ONLY_AI ? { modelUnavailable: true } : {}),
      };
    }

    return {
      intent: classification.intent,
      confidence: classification.confidence,
      shouldExtract: EXTRACTING_INTENTS.has(classification.intent),
      mutatesState: MUTATING_INTENTS.has(classification.intent),
    };
  }

  /**
   * Klasifikasi model dengan batas tunggu balasan percakapan (`LLM_REPLY_TIMEOUT_MS`). Pesan yang
   * tidak mirip contoh mana pun dulu menunggu model sampai 30 detik lalu tetap dijawab "kurang
   * paham" (review putaran 4, poin 3). Lewat batas atau keluaran tidak valid = ragu, dan ragu
   * dijawab pertanyaan balik — bukan giliran yang gagal.
   */
  private async classifyWithinLimit(
    message: string,
    hasExistingRequirements: boolean,
    recentTurns: readonly ReplyTurn[],
  ): Promise<IntentClassification | null> {
    try {
      return await this.ai.classifyIntent({
        message,
        hasExistingRequirements,
        recentTurns,
        timeoutMs: this.classifyTimeoutMs,
      });
    } catch (error) {
      if (error instanceof AiOutputInvalidError) return null;
      throw error;
    }
  }
}

/**
 * Intent yang menanyakan PRODUK: ketersediaan, ukuran, jenis, perbandingan. Pesan seperti ini
 * tidak pernah membuka kasus teknis, meskipun ia membawa angka dan menyebut hal kebutuhan.
 */
const PRODUCT_QUESTION_INTENTS: ReadonlySet<string> = new Set([
  'product_spec',
  'product_range',
  'product_concept',
  'product_comparison',
]);

/** Topik yang faktanya bertanda jawab-dulu (`answerFirst` di data). */
export function asksForAnswerFirst(u: MessageUnderstanding): boolean {
  const nearest = u.knowledgeTopics[0];
  if (nearest === undefined) return false;
  const rule = knowledgeFacts().find((f) => f.topic === nearest)?.answerFirst;
  if (rule === undefined || rule === 'always') return rule === 'always';
  // "air wastafel turunnya lambat" terbaca mirip perubahan kebutuhan, padahal tidak membawa satu
  // nilai pun: yang membuatnya kebutuhan adalah data bangunan atau data kasusnya sendiri yang
  // disebut bersamanya ("air minum kandang 50 ekor sapi", produksi 2026-12-27).
  const statesRequirement =
    u.intent !== null &&
    isRequirement(u.intent.label) &&
    (buildingFactsInText(u.text) > 0 || caseFiguresInText(u) > 0);
  // "tambah 1 keran di taman" sesudah hitungan menambah titik airnya, bukan menanyakan cara memasang
  // keran: jumlah alat adalah isi kasusnya selama maksudnya tidak jelas-jelas bertanya (P42-54).
  const countsFixtures =
    (u.intent === null || isRequirement(u.intent.label)) &&
    extractionToUpdates({}, u.text).some(
      (f) => f.path.startsWith('fixtures.') && typeof f.value === 'number',
    );
  return !statesRequirement && !countsFixtures;
}

/**
 * Angka milik kasus teknis yang dikenali. Ukuran pipa menerangkan pipanya, dan panjang jalur bisa
 * milik pertanyaan umum mana pun, jadi keduanya bukan bukti bahwa pesannya menyatakan kasus.
 */
function caseFiguresInText(u: MessageUnderstanding): number {
  if (u.useCase === null || !isCaseId(u.useCase)) return 0;
  return extractTechnicalContext(u.text, u.useCase).filter(
    (f) => typeof f.value === 'number' && f.unit !== 'inci' && f.key !== 'route_length',
  ).length;
}

/** Topik pertanyaan hitung yang menang atas bentuk kalimat kebutuhan. */
const CALCULATION_TOPICS: ReadonlySet<string> = new Set(['jumlah batang']);

/**
 * Topik tanpa fakta yang tetap dijawab, dari hitungan engine: "toren 1000 liter cukup ngga buat 6
 * orang?" (probe v8, keputusan pemilik 2026-12-23) dulu dijawab formulir kebutuhan.
 */
const COMPUTED_TOPICS: readonly string[] = ['ukuran toren'];

/** Pesan ini punya topik dengan fakta bersumber dan bukan pernyataan kebutuhan bangunan. */
/**
 * Kasus teknis bernilai: jenis kasus dikenali dari contoh (`useCase`), pesan menyebut hal
 * kebutuhan (kosakata), dan memuat angka — jumlah unit, panjang, luas. Angka di sini nilai
 * terstruktur, bukan pola kalimat. Pertanyaan hitung atas topik pengetahuan ("27 meter butuh
 * berapa batang?") tetap pengetahuan.
 */
export function isCaseStatement(u: MessageUnderstanding): boolean {
  if (u.useCase === null || !u.mentionsRequirement || !/\d/.test(u.text)) return false;
  // Pertanyaan tentang produk bukan pernyataan kasus, sebesar apa pun kemiripannya dengan contoh
  // kasus. Produksi 2026-11-03: "do you have 6 inch pipe for sewer?" membuka kasus gedung
  // bertingkat lalu menanyakan jumlah lantai dan tinggi antar lantai — yang ditanya ketersediaan
  // satu ukuran pipa.
  if (u.intent !== null && PRODUCT_QUESTION_INTENTS.has(u.intent.label)) return false;
  if (asksAboutNamedPipe(u)) return false;
  // "Air di lantai 2 kecil padahal toren di atap, kenapa?": angka itu nomor lantai, dan yang ditanya
  // alat sumbernya — bukan kasus yang dinyatakan (probe v8, 2026-12-23).
  if (asksAboutSourceDevice(u)) return false;
  if (!u.knowledgeTopics.some((t) => CALCULATION_TOPICS.has(t))) return true;
  // Topik hitungan hanya mengalahkan pernyataan kasus bila pesannya memang hanya menyebut panjang
  // jalurnya ("27 meter butuh berapa batang?"). "Pipa yg cocok buat proyek perumahan 50 unit?"
  // menyebut kasusnya sendiri — 50 sambungan — dan ia tertarik ke topik jumlah batang juga
  // (FAQ MA-07, 18/19).
  const caseValues = isCaseId(u.useCase)
    ? extractTechnicalContext(u.text, u.useCase).filter((f) => f.key !== 'route_length')
    : [];
  return (
    caseValues.length > 0 ||
    extractionToUpdates({}, u.text).some((v) => v.path !== 'building.dimensions')
  );
}

/**
 * Pertanyaan pemakaian yang dikenali YAKIN, punya fakta bersumber, dan satu-satunya angkanya
 * ukuran pipa yang ditanyakan: angka itu menerangkan pipanya, bukan proyeknya. Produksi
 * 2026-12-14: "hidroponik pakai pipa pvc 3 inch aman ngga buat sayurnya?" (pertanyaan pemakaian
 * 1,000, topik air minum 0,922) membuka kasus hidroponik dan menanyakan jumlah talang — yang
 * ditanya aman-tidaknya. Pesan yang membawa angka proyeknya ("6 talang panjang 4 meter",
 * "perumahan 50 unit") tetap kasus yang dihitung.
 */
function asksAboutNamedPipe(u: MessageUnderstanding): boolean {
  if (u.intent?.label !== 'use_question' || u.useCase === null || !isCaseId(u.useCase))
    return false;
  const facts = answerableTopics();
  if (!u.knowledgeTopics.some((t) => facts.has(t))) return false;
  const figures = extractTechnicalContext(u.text, u.useCase).filter(
    (fact) => typeof fact.value === 'number',
  );
  return figures.every((fact) => fact.unit === 'inci') && coreFactsInText(u.text) === 0;
}

/**
 * Pertanyaan jumlah batang yang TIDAK membawa panjangnya sendiri: ia tentang jalur pengguna, bukan
 * pelajaran umum "27 meter butuh berapa batang". Di produksi 2026-10-26 "how many lengths of pipe"
 * di percakapan yang solusinya sudah dihitung dijawab pelajaran panjang batang standar, padahal
 * daftar belanjanya sudah memuat "main line 1¼" 4 rods".
 */

export function asksSolutionQuantity(u: MessageUnderstanding): boolean {
  if (!u.knowledgeTopics.some((t) => CALCULATION_TOPICS.has(t))) return false;
  // Panjang BATANG yang disebut ("butuh berapa batang pipa 4 meter?") bukan panjang jalur: yang
  // ditanya tetap jumlah batang untuk jalur pengguna sendiri (produksi 2026-11-02).
  return !statesRouteLength(u.text);
}

/**
 * Pertanyaan yang punya FAKTA BERSUMBER dan tidak menyatakan satu nilai pun: ia tidak ikut
 * lanjutan kasus teknis, walau label intentnya tidak dikenali. Produksi 2026-11-03: "pompa
 * boosternya perlu ngga?" di kasus apartemen 12 lantai dijawab daftar data yang masih kurang,
 * padahal fakta pompanya ada dan yang ditanya kapan pompa dorong diperlukan.
 *
 * Pesan yang membawa DATA ("bahannya pvc", "jaraknya 150 m") tetap lanjutan kebutuhan — itu
 * syaratnya: pesan ini tidak menyatakan nilai apa pun.
 */
export function sourcedQuestionOverCase(u: MessageUnderstanding, hasCase: boolean): boolean {
  if (isRequirement(u.intent?.label)) return false;
  if (!answersFromKnowledge(u, hasCase)) return false;
  return extractionToUpdates({}, u.text).length === 0;
}

export function answersFromKnowledge(
  u: MessageUnderstanding,
  /** Ada kebutuhan atau kasus yang tercatat — hanya dengan itu "bentuk sistem" punya acuan. */
  hasCase = false,
): boolean {
  // Cakupan toren dijawab dari hitungan (`tankCoverageReply`), bukan dari fakta — tetapi hanya di
  // luar kasus: di kasus kolam toren dijawab dari hitungan kolamnya (OQ-105), dan di kasus bangunan
  // pertanyaannya tetap lanjutan kasus itu.
  const facts = hasCase ? answerableTopics() : new Set([...answerableTopics(), ...COMPUTED_TOPICS]);
  // Bahan + nilai tekanan ("HDPE atau uPVC untuk 8-12 bar?"): pertanyaan kelas tekanan.
  const pressure = mentionsPressure(u.text) && u.families.length > 0 ? ['tekanan kerja'] : [];
  const topics = [...u.knowledgeTopics, ...pressure].filter((t) => facts.has(t));
  if (topics.length === 0) return false;
  // Pertanyaan tentang bentuk sistem pengguna sendiri (P22-02: 'fitting apa saja yang perlu dibeli')
  // dijawab dari solusinya, bukan dari pengetahuan umum tentang jenis fitting.
  // Pertanyaan hitung atas panjang jalur tetap pengetahuan walau bentuknya mirip pertanyaan sistem
  // ("butuh berapa batang pipa 4 meter untuk jalur 30 meter?", audit 2026-10-19: dijawab model
  // dengan meminta data bangunan).
  const calculation = topics.some((t) => CALCULATION_TOPICS.has(t));
  // Pesan yang MEMBAWA nilai kebutuhan di luar panjang jalur tetap kebutuhan, walau topiknya topik
  // hitungan: "pipa lamanya 3/4 inci, panjangnya sekitar 40 meter" di percakapan renovasi dijawab
  // cara menghitung jumlah batang, dan ukuran pipa lama serta jenis pekerjaannya hilang tanpa jejak
  // (produksi 2026-10-26). "butuh berapa batang pipa 4 meter untuk jalur 30 meter?" hanya menyebut
  // panjang jalurnya, jadi ia tetap pertanyaan hitungan.
  const statesValues = extractionToUpdates({}, u.text).some(
    (v) => v.path !== 'building.dimensions',
  );
  if (calculation && statesValues) return false;
  // Pesan yang MENYATAKAN kebutuhan bangunannya sendiri adalah kasus yang dihitung, bukan
  // pelajaran umum — apa pun label intentnya. "rumah 3 lantai perlu pompa dorong ngga?" dijawab
  // paragraf umum tentang pompa, dan rumah 3 lantainya tidak tercatat (produksi 2026-11-04);
  // perlu-tidaknya pompa dorong justru keluaran hitungan tekanannya. Syaratnya sama dengan
  // `sourcedQuestionOverCase`: topik bersumber menang hanya selama pesannya tidak membawa nilai.
  // Pertanyaan produk tidak ikut — ia tidak pernah membuka kasus (P33-09) — dan yang dihitung
  // adalah DATA INTI bangunan: jenis instalasi tidak termasuk, supaya "apa bedanya pipa drainase
  // dan pipa uPVC?" tetap pertanyaan pengetahuan (pagar yang sama seperti P33-09).
  const productQuestion = u.intent !== null && PRODUCT_QUESTION_INTENTS.has(u.intent.label);
  // Keluhan dan aturan pakai menang atas data bangunan yang ikut disebut: "rumah saya tingkat 2,
  // lantai atas shower ga keluar air" dijawab formulir jumlah kamar mandi (uji 2026-12-25).
  if (asksForAnswerFirst(u)) return true;
  if (
    !calculation &&
    buildingFactsInText(u.text) > 0 &&
    !productQuestion &&
    !asksAboutSourceDevice(u)
  )
    return false;
  // Pesan yang menyatakan kasusnya sendiri dengan angkanya ("pipa yg cocok buat proyek perumahan
  // 50 unit?") adalah kebutuhan, bukan pelajaran umum — apa pun bentuk kalimatnya. Tanpa aturan
  // ini satu contoh pertanyaan bentuk sistem menariknya ke jawaban pengetahuan (FAQ MA-07).
  if (isCaseStatement(u)) return false;
  // Pertanyaan bentuk sistem dijawab dari kasus pengguna — tetapi hanya bila kasusnya ada.
  // Tanpa kebutuhan yang tercatat tidak ada sistem untuk diceritakan, dan "nyambungnya gimana?"
  // (bentuk sistem 0,807, topik sambungan lem 1,000) berakhir sebagai ikhtisar seluruh katalog
  // setelah 12,9 detik — padahal yang ditanya cara menyambung pipa (produksi 2026-11-03).
  if (u.intent?.label === 'system_layout_question' && !calculation && hasCase) return false;
  const requirement = u.intent?.label.startsWith('requirement_') ?? false;
  return !requirement || calculation;
}
