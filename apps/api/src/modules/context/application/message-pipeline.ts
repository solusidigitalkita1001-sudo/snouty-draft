/**
 * MessagePipeline — satu giliran percakapan, dialirkan sebagai event SSE.
 * docs/CONTEXT_ENGINE.md §3 · docs/API_CONTRACTS.md §3.
 *
 * Fase 4 memiliki ruas pertama pipeline: **memahami kebutuhan**. Tahap
 * `ANALYZING_INSTALLATION` → `PREPARING_SCHEMATIC` adalah batas nyata milik
 * Engineering Engine (Fase 6) dan pipeline rekomendasi (Fase 7); pipeline ini
 * berhenti setelah `UNDERSTANDING` dengan kartu klarifikasi (data kurang) atau CTA
 * analisis (data lengkap), dan menyerahkan sisanya ke fase berikut. Memancarkan
 * tahap kosong di sini akan berbohong tentang batas yang belum ada.
 *
 * Dua jaminan yang diuji:
 *   - **Edit inline nol panggilan LLM** (`applyEdit`): nilainya sudah terstruktur.
 *   - Keluaran ekstraksi tak valid tidak pernah menjatuhkan giliran — ia jatuh ke
 *     klarifikasi (AI_BEHAVIOR).
 */

import type {
  Assumption,
  AssistantCard,
  AssistantStreamEvent,
  Dimensions,
  KeyValue,
  RequirementFieldPath,
  RequirementState,
  SnapshotTrigger,
  FloorPlacementKind,
} from '@snouty/shared-types';
import { AiOutputInvalidError, LlmUnavailableError } from '../../ai/domain/ai.errors.js';
import type { AiService } from '../../ai/domain/ai.port.js';
import type { Extraction } from '../../ai/domain/extraction-schema.js';
import { CORE_REQUIREMENT_FIELDS, DEFAULT_LOCALE, type Locale } from '@snouty/shared-types';
import { loadEnv } from '../../../config/env.js';
import { streamedEvents, type EventSink } from '../../../shared/sse/event-stream.js';
import {
  applyAssumption,
  activeParameters,
  caseInputIssues,
  caseProfile,
  caseProfileDescription,
  caseProfileLabel,
  extractTechnicalContext,
  isCaseId,
  supplyLoadWsfu,
  type CaseId,
} from '@snouty/engineering';
import { policyCard } from '../../policy/policy-cards.js';
import {
  caseWithoutCalculatorPolicy,
  exceedsAutomaticFloors,
  scopePolicy,
  useCasePolicy,
} from '../../policy/scope.js';
import {
  applyTechnicalAnswers,
  applyTechnicalFacts,
  assumeTechnicalUnknowns,
  BUILDING_ASPECTS,
  carryBuildingFloors,
  detectTechnicalCase,
  technicalNudge,
  typedAnswers,
  isTechnicalComplete,
  planTechnicalClarification,
  statesOwnCase,
  technicalCaptured,
  technicalGuidance,
} from '../domain/technical.js';
import {
  applyIrrigationAnswers,
  irrigationCaptured,
  irrigationFactsFrom,
  isIrrigationComplete,
  planIrrigationClarification,
} from '../domain/irrigation.js';
import { irrigationGuidance, irrigationNoted } from './irrigation-guidance.js';
import {
  assumableUpdates,
  assumptionCard,
  computeFirstAssumptionUpdates,
} from '../domain/requirement-defaults.js';
import { asksAgain } from '../domain/asked-again.js';
import {
  askableMissing,
  bathroomsFromRooms,
  CONFIRMABLE_CORE_FIELDS,
  houseRefinementQuestions,
  planClarification,
} from '../domain/clarification.js';
import { outlierQuestions, pendingOutliers } from '../domain/plausibility.js';
import { mergeRequirement } from '../domain/context-merger.js';
import { isProductQuestion, isSocial } from '../../understanding/domain/labels.js';
import { commercialAgainReply, repeatedTopicReply } from './reply-copy.js';
import { withCompleteness } from '../domain/completeness.js';
import { fieldEntries } from '../domain/requirement-field.js';
import {
  hasPublicToilets,
  requirementFieldLabel,
  requirementValueLabel,
} from '../domain/requirement-labels.js';
import type { MessageUnderstanding } from '../../understanding/application/message-understanding.js';
import { applyRelativeCounts } from '../domain/relative-counts.js';
import { changesRoofTank, tankChangeOf, type TankChange } from '../domain/tank-change.js';
import { workTypeUpdates } from '../domain/work-type-change.js';
import {
  addedWaterPoint,
  joinPlacement,
  movedKinds,
  placementFromNamedFloor,
  placementPhrases,
} from '../domain/floor-placement.js';
import { parseTemperature } from '../domain/temperature-parser.js';
import {
  drainageJoinsCleanWater,
  extractionToUpdates,
  mentionsTankWithoutLocation,
  fixturesOnNamedFloor,
  floorNamedAsPlace,
  perFloorKeepsTotal,
  type KeptTotal,
} from './extraction-to-updates.js';
import { houseMaterialReply, tankChangeReply } from './case-change-replies.js';
import { existingPipeReply } from './existing-pipe-answer.js';
import {
  asksSolutionQuantity,
  INTENT_CONFIDENCE_THRESHOLD,
  isCaseStatement,
} from './intent-router.js';
import { mentionsPressureQuantity } from './knowledge-answer.js';
import type { RoutingDecision } from './intent-router.js';
import { adviseMaterials, materialFitReply, materialsFor } from './pipe-knowledge.js';
import { productAnswerCopy } from './product-answer-text.js';
import { competitorAnswer } from './competitor-answer.js';
import {
  explanationBeforeSolution,
  computingNowReply,
  handedToTechnicalReply,
  perFloorTotalReply,
  requirementUnchangedReply,
  valueWithoutPlaceReply,
  explanationHandedOff,
  missingForCalculationReply,
  modelBusyReply,
  clarifyAfterMissReply,
  openerReply,
  capabilityReply,
  commercialReply,
  humanContactReply,
  identityReply,
  outOfTopicReply,
  replyFor,
  savingReply,
  tankLocationQuestion,
} from './reply-copy.js';
import { caseFacts } from './case-facts.js';
import { claimVerdict } from './claim-verdict.js';
import { whereToBuyReply } from './where-to-buy.js';
import { parseSize } from '../domain/size-parser.js';
import {
  alreadyComputedReply,
  layoutReply,
  pondSupplyQuestion,
  pondSupplyReply,
  rodsReply,
  pressureReply,
  solutionReasonReply,
  solutionReply,
} from './solution-facts.js';
import type { ReplyTurn, ReplyWriter } from './reply-writer.js';
import type { UnansweredReason } from '../../unanswered/domain/unanswered-sentence.js';
import type { ActiveSolution } from '../domain/active-solution.port.js';
import { caseSwitchCard, caseSwitchFor, caseSwitchReply } from '../domain/case-switch.js';

export interface PipelineInput {
  readonly messageId: string;
  readonly message: string;
  readonly decision: RoutingDecision;
  readonly state: RequirementState;
  /** `now` disuntikkan demi kemurnian dan tes deterministik. */
  readonly now: string;
  /** Giliran terakhir untuk balasan yang nyambung — hanya dipakai ruas tanpa ekstraksi. */
  readonly recentTurns?: readonly ReplyTurn[];
  /** Sink SSE: setiap event dikirim saat terjadi (P14-07), array hasil tetap lengkap. */
  readonly emit?: EventSink;
  /** Bahasa percakapan (Fase 15) — untuk balasan model; teks deterministik menyusul per item. */
  readonly locale?: Locale;
  /**
   * Hasil pemahaman pesan (P16-11): permintaan rekomendasi bahan dan keluarga produk yang disebut
   * dibaca dari sini, bukan dari pola kalimat. Opsional supaya jalur edit/jawaban kartu tak berubah.
   */
  readonly understanding?: MessageUnderstanding;
  /** Rekomendasi yang sudah dihitung (P22-04) — fakta untuk pertanyaan tentang solusinya. */
  readonly solution?: ActiveSolution | null;
}

export interface PipelineResult {
  readonly events: readonly AssistantStreamEvent[];
  /** State akhir — pemanggil menyimpannya sebagai snapshot bila berubah. */
  readonly nextState: RequirementState;
  readonly changed: boolean;
  readonly trigger: SnapshotTrigger;
  /**
   * Giliran ini berakhir tanpa jawaban, dan di jalur mana (P41-01). Ditetapkan di ujung jalurnya
   * sendiri — tidak pernah ditebak dari teks balasan — dan hanya dibaca pencatat kalimat tak
   * terjawab.
   */
  readonly unanswered?: UnansweredReason;
}

/**
 * Menjalankan ruas UNDERSTANDING dan mengumpulkan event. Tidak menyimpan apa pun —
 * persistensi (snapshot, pesan) dilakukan pemanggil di lapisan application supaya
 * transaksi dan urutan tulis tetap satu tempat.
 */
export async function runUnderstanding(
  ai: AiService | null,
  input: PipelineInput,
  reply: ReplyWriter | null = null,
): Promise<PipelineResult> {
  const events = streamedEvents(input.emit, [
    { type: 'message.start', messageId: input.messageId },
  ]);
  const locale = input.locale ?? DEFAULT_LOCALE;

  // Policy 1 DULU, sebelum apa pun: pertanyaan kompetitor tidak pernah masuk jalur rekomendasi.
  // Memeriksanya di sini — bukan setelah ekstraksi — berarti tidak ada jalan ia tercampur dengan
  // pencocokan produk. Isinya keputusan pemilik 2026-10-12 (b): merek lain tidak dinilai, keunggulan
  // Pralon dari profil terverifikasi, lalu tawaran tim teknis.
  if (input.decision.intent === 'COMPETITOR_QUESTION') {
    events.push({
      type: 'token',
      text: competitorAnswer(locale, input.understanding?.knowledgeTopics ?? []),
    });
    events.push({ type: 'card', card: { kind: 'cta', action: 'CONTACT_TECHNICAL' } });
    events.push(endEvent(input.messageId));
    return { events, nextState: input.state, changed: false, trigger: 'extraction' };
  }

  if (!input.decision.shouldExtract) {
    // Sapaan/di luar topik, minta penjelasan, atau model ragu: bukan ruas ekstraksi,
    // tetapi tetap dijawab — giliran yang ditutup tanpa sepatah kata terbaca sebagai
    // kerusakan. (Lookup produk punya ruasnya sendiri sebelum sampai ke sini.)
    const label = input.understanding?.intent?.label;
    const caseCard = followUpCard(withCompleteness(input.state), input.locale);
    const handedOff = caseCard?.kind === 'unsupported';
    // Bentuk sistem pengguna sendiri (P22-02): teks tetap dari jalur dan BOQ solusinya, gambar menyusul.
    const asksRods = input.understanding !== undefined && asksSolutionQuantity(input.understanding);
    const drawing = drawingCardFor(label, input.solution, asksRods);
    // Pertanyaan atas solusi yang SUDAH dihitung dijawab dari solusinya sendiri, bukan ditulis
    // ulang model: di produksi 2026-10-26 "fitting apa aja yang perlu dibeli" memakan 55,7 detik,
    // "berapa batang pipanya" 42,6 detik, dan "kenapa ukurannya 1 inci" 48,1 detik — dan ketiga
    // jawabannya kabur serta saling bertentangan soal ukuran, padahal daftar belanja dan jalurnya
    // sudah berisi angka yang pasti.
    // DASAR angkanya ("kenapa segitu?", "kenapa nggak yang lebih kecil?") dijawab dari jejak
    // hitungan engine — beban alat, debit puncak, jalur, lalu ukuran terkecil yang kecepatan dan
    // kehilangan tekanannya masih dalam batas. Tanpa pembeda ini pertanyaan itu mendapat ringkasan
    // yang sama persis dengan "ukurannya berapa", lalu dinilai ulangan dan dijawab "itu yang saya
    // jelaskan di jawaban sebelumnya" (produksi 2026-11-02) — dasar yang sudah dihitung tidak
    // pernah sampai ke pengguna. Pertanyaan produk dan pengetahuan punya jalurnya sendiri.
    const reasoned =
      input.understanding?.reasonRequest === 'reason' &&
      !!input.solution &&
      !input.solution.stale &&
      !isProductQuestion(label)
        ? solutionReasonReply(input.solution, input.locale ?? DEFAULT_LOCALE)
        : null;
    // Pertanyaan ukuran sebelum ada solusi: bila kebutuhannya yang belum lengkap, yang ditunggu
    // disebut namanya. Menyuruh menekan Susun rekomendasi saat tombolnya belum ada adalah jalan
    // buntu — di produksi 2026-11-02 "jadi pipa utamanya berapa?" di kasus masjid dijawab begitu,
    // padahal yang kurang hanya satu hal (jenis instalasinya).
    // Solusi yang sudah pernah dihitung lalu menjadi usang tetap diarahkan ke tombolnya: datanya
    // dulu cukup, yang berubah tinggal dihitung ulang.
    const beforeSolution =
      (input.solution
        ? null
        : missingForCalculationReply(
            askableMissing(withCompleteness(input.state).missingInformation),
            input.locale ?? DEFAULT_LOCALE,
          )) ?? explanationBeforeSolution(input.locale);
    // Pompa dan toren di kasus kolam dijawab dari hitungan kolamnya (OQ-105).
    const pondAsks = pondSupplyQuestion(
      input.state.useCase?.kind === 'technical' ? input.state.useCase.caseId : undefined,
      input.understanding?.knowledgeTopics ?? [],
    );
    const pondAnswer =
      pondAsks !== null && input.decision.intent === 'EXPLANATION_REQUEST'
        ? pondSupplyReply(input.solution, pondAsks, input.locale ?? DEFAULT_LOCALE)
        : null;
    const fromSolution =
      pondAnswer !== null ||
      reasoned !== null ||
      (drawing !== null && !!input.solution) ||
      (input.decision.intent === 'EXPLANATION_REQUEST' &&
        !!input.solution &&
        !input.solution.stale);
    const notUnderstood = replyFor('CLARIFICATION_NEEDED', input.locale);
    // Pertanyaan yang tidak terbaca di giliran pertama pun dikatakan tidak terbaca: "kalo beli 50
    // batang dapet diskon ga" dulu dibalas perkenalan (produksi 2026-12-25).
    const unreadGuess =
      label === undefined && input.decision.confidence <= INTENT_CONFIDENCE_THRESHOLD;
    const fallback =
      pondAnswer !== null
        ? pondAnswer
        : reasoned !== null
          ? reasoned
          : drawing !== null && input.solution
            ? // "Butuh berapa batang" dijawab baris pipanya saja; daftar belanja penuh milik layar solusi.
              // Tekanan yang ditanya sebagai besaran ("tekanannya cukup ga buat shower di atas?")
              // dijawab baris tekanannya, bukan seluruh jalur dibacakan tanpa menyebut angka barnya
              // (produksi 2026-11-02).
              ((asksRods ? rodsReply(input.solution, input.locale ?? DEFAULT_LOCALE) : null) ??
              (mentionsPressureQuantity(input.message)
                ? pressureReply(input.solution, input.locale ?? DEFAULT_LOCALE)
                : null) ??
              layoutReply(input.solution, input.locale ?? DEFAULT_LOCALE))
            : // Penjelasan atas solusi yang sudah dihitung (P22-04): teks tetap dari solusinya sendiri.
              input.decision.intent === 'EXPLANATION_REQUEST' &&
                input.solution &&
                !input.solution.stale
              ? ((mentionsPressureQuantity(input.message)
                  ? pressureReply(input.solution, input.locale ?? DEFAULT_LOCALE)
                  : null) ?? solutionReply(input.solution, input.locale ?? DEFAULT_LOCALE))
              : label === 'capability_question'
                ? capabilityReply(input.locale)
                : label === 'where_to_buy'
                  ? whereToBuyReply(input.message, input.locale)
                  : label === 'identity_question'
                    ? identityReply(input.locale)
                    : label === 'human_contact'
                      ? humanContactReply(input.locale)
                      : label === 'commercial_question'
                        ? commercialReply(input.locale)
                        : label === 'out_of_scope'
                          ? outOfTopicReply(input.locale)
                          : input.decision.intent === 'EXPLANATION_REQUEST' && handedOff
                            ? // "Mana perhitungannya?" atas kasus yang diserahkan ke tim teknis: tidak ada solusi untuk
                              // dibuka — katakan alasannya (laporan pemilik 2026-10-09).
                              explanationHandedOff(caseCard.reasons, input.locale)
                            : input.decision.intent === 'EXPLANATION_REQUEST' &&
                                (!input.solution || input.solution.stale)
                              ? // Belum ada solusi yang bisa dibuka detailnya — baik karena kebutuhannya belum
                                // lengkap, maupun karena tombol hitungnya belum ditekan. Lewat model giliran ini
                                // 27 detik dan jawabannya mengaku mencatat hal yang tidak punya tempat di
                                // kebutuhan ("sudah saya catat bahwa air kotor dan air bekas dipisahkan",
                                // produksi 2026-10-26).
                                // Kebutuhannya yang belum lengkap: yang ditunggu disebut namanya. Menyuruh
                                // menekan Susun rekomendasi saat tombolnya belum ada adalah jalan buntu —
                                // di produksi 2026-11-02 "jadi pipa utamanya berapa?" di kasus masjid
                                // dijawab begitu, dan yang kurang hanya satu hal (jenis instalasinya).
                                beforeSolution
                              : input.decision.intent === 'OUT_OF_SCOPE' &&
                                  ((input.recentTurns ?? []).some(
                                    (turn) => turn.role === 'assistant',
                                  ) ||
                                    unreadGuess)
                                ? // Perkenalan hanya untuk giliran pertama. Sapaan ulang dijawab ajakan bertanya;
                                  // pesan lain yang di luar topik ("enaknya makan apa?") dijawab di luar topik —
                                  // dulu keduanya mendapat ajakan bertanya (laporan pemilik 2026-10-09).
                                  label === 'greeting'
                                  ? greetingAgain(input.recentTurns ?? [], input.locale)
                                  : unreadGuess
                                    ? // Hanya tebakan cadangan setelah model kehabisan waktu: itu belum paham,
                                      // bukan bukti pesannya di luar bidang ("hah ?", produksi 2026-12-25).
                                      notUnderstood
                                    : outOfTopicReply(input.locale)
                                : input.decision.modelUnavailable === true
                                  ? // Giliran yang kehabisan waktu, bukan pertanyaan yang tidak terbaca (P28-02).
                                    modelBusyReply(input.locale)
                                  : replyFor(input.decision.intent, input.locale);
    // Jalur yang tidak menjawab (P41-01): di luar topik, giliran yang kehabisan waktu, dan maksud
    // yang tidak terbaca. Lanjutan dan basa-basi yang jatuh ke kalimat di-luar-topik tidak dihitung:
    // "lanjut" tanpa subjek bukan topik yang gagal dijawab.
    const unanswered: UnansweredReason | null =
      fallback === null || fromSolution
        ? null
        : fallback === outOfTopicReply(input.locale)
          ? label === undefined || label === 'out_of_scope'
            ? 'out_of_scope'
            : null
          : fallback === modelBusyReply(input.locale)
            ? 'timed_out'
            : fallback === notUnderstood
              ? 'not_understood'
              : null;
    if (fallback !== null) {
      // Model merangkai balasan di atas DATA kasus (P16-28): yang sudah dicatat, status kasus, dan
      // cara SNOUTY menghitung — semuanya dari kode. Angka di luar DATA ditolak `ReplyWriter`, jadi
      // "kenapa 1 inci?" tidak bisa dijawab dengan alasan karangan. Model gagal/lambat → teks tetap.
      // Salam pertama sudah pas sebagai teks tetap — tidak perlu menunggu model.
      const firstGreeting =
        label === 'greeting' && !(input.recentTurns ?? []).some((t) => t.role === 'assistant');
      // Dan kalimat PERTAMA apa pun di percakapan yang di luar ruas kebutuhan: belum ada yang bisa
      // dilanjutkan, jadi perkenalannya yang menjawab. "ok lanjut" di percakapan kosong memakai
      // 25,9 detik di model untuk sampai ke kalimat yang menanyakan hal yang sama (produksi
      // 2026-11-02).
      const firstTurnIntro =
        input.decision.intent === 'OUT_OF_SCOPE' &&
        !(input.recentTurns ?? []).some((t) => t.role === 'assistant');
      // Jawaban tetap yang sudah pas tidak perlu ditulis ulang model: "kamu bisa apa aja?" memakan
      // 24,8 detik di produksi 2026-10-26, dan di tengah percakapan produk model malah mengulang
      // persis jawaban giliran sebelumnya.
      const fixedIsEnough =
        firstGreeting ||
        firstTurnIntro ||
        fromSolution ||
        // Sapaan ulang dan basa-basi juga: teksnya sudah pas, dan model di CPU memakai 14 detik
        // untuk menggantinya dengan kalimat yang lebih buruk (produksi 2026-10-26).
        label === 'greeting' ||
        isSocial(label) ||
        fallback === capabilityReply(input.locale) ||
        // "Ukurannya baru dihitung setelah Anda menekan Susun rekomendasi" sudah menjawab
        // pertanyaan ukuran atas kebutuhan yang belum lengkap; lewat model ia 49,6 detik dan
        // balik menanyakan sumber air yang baru saja disebut pengguna (produksi 2026-10-26).
        fallback === beforeSolution ||
        fallback === outOfTopicReply(input.locale) ||
        (fallback === notUnderstood && input.decision.intent === 'OUT_OF_SCOPE') ||
        fallback === commercialReply(input.locale) ||
        label === 'where_to_buy' ||
        label === 'identity_question' ||
        label === 'human_contact';
      const written =
        reply && loadEnv().LLM_CHAT_REPLY && !fixedIsEnough
          ? await reply.write({
              intent: input.decision.intent,
              userMessage: input.message,
              recentTurns: input.recentTurns ?? [],
              facts:
                caseFacts(
                  withCompleteness(input.state),
                  input.locale ?? DEFAULT_LOCALE,
                  caseCard,
                  input.solution ?? null,
                ) +
                (drawing !== null
                  ? input.locale === 'en'
                    ? '\n- The installation section drawing is shown right below this reply; describe the runs and materials, do not say a drawing is unavailable.'
                    : '\n- Gambar potongan instalasi tampil tepat di bawah jawaban ini; jelaskan jalur dan materialnya, jangan katakan gambar tidak tersedia.'
                  : ''),
              ...(input.locale ? { locale: input.locale } : {}),
              fallback,
            })
          : { text: fallback };
      // Dua pertanyaan BERBEDA yang jatuh ke teks yang sama ("fitting apa aja" lalu "berapa
      // batang pipanya" → potongan instalasi yang sama persis) tidak dikirim ulang kata demi kata.
      // Pertanyaan yang diulang sendiri oleh penanyanya justru meminta jawabannya (`asksAgain`).
      const previous = [...(input.recentTurns ?? [])]
        .reverse()
        .find((t) => t.role === 'assistant')?.text;
      const repeated =
        !asksAgain(input.message, input.recentTurns ?? []) &&
        previous !== undefined &&
        previous.trim() !== '' &&
        previous.trim() === written.text.trim();
      // Pertanyaan dagang punya kalimat ulangnya sendiri: kalimat topik menutup dengan tawaran
      // angka dari lapangan, yang tidak punya arti untuk pertanyaan stok atau minimum order.
      const again =
        label === 'commercial_question'
          ? commercialAgainReply(input.locale)
          : repeatedTopicReply(input.locale);
      events.push({ type: 'token', text: repeated ? again : written.text });
    }
    if (drawing !== null) events.push({ type: 'card', card: drawing });
    // Penawaran milik tim sales (P26-04) — kartunya yang menghubungkan, bukan kalimat yang menyuruh.
    if (label === 'commercial_question' || label === 'where_to_buy' || label === 'human_contact')
      events.push({ type: 'card', card: { kind: 'cta', action: 'CONTACT_SALES' } });
    events.push(endEvent(input.messageId));
    return {
      events,
      nextState: input.state,
      changed: false,
      trigger: 'extraction',
      ...(unanswered !== null ? { unanswered } : {}),
    };
  }

  // Jalur IRIGASI (OQ-47): alur yang sama seperti rumah — fakta tersurat dicatat, arahan
  // diberikan, yang kurang ditanya lewat kartu — tetapi muaranya handoff terstruktur, bukan
  // sizing otomatis. Nol LLM: pertanyaannya tertutup, faktanya dari bentuk kalimat.
  // Irigasi dikenali dari pemahaman (katalog `use-case`/intent, P16-14), bukan daftar kata.
  // Kasus teknis yang SEDANG BERJALAN tidak diambil alih oleh isyarat irigasi: "pompanya apa" di
  // tengah kasus sumur bor dikenali `useCase: irrigation` (pompa memang sering irigasi), dan
  // jawabannya jadi penjelasan irigasi yang bicara soal lahan — padahal yang dibahas sumur
  // (produksi 2026-10-26). Hanya kebutuhan irigasi yang TERSURAT boleh berganti jalur.
  // "udah, itung aja" dijawab "Tekan **Susun rekomendasi**" padahal pengguna baru saja memintanya
  // menghitung (produksi 2026-10-26). Permintaan melanjutkan atas kebutuhan yang sudah bisa
  // dihitung dijalankan di giliran ini, tanpa menunggu ada data yang berubah.
  // Pesan yang menyatakan nilai sekaligus memintanya ("airnya dari toren atas, itung aja")
  // berintent pernyataan kebutuhan, jadi permintaan menghitungnya dibaca katalognya sendiri
  // (produksi 2026-10-27: masjid dengan 20 keran wudhu ditanyai lagi data yang punya anggapan).
  // Klaim ukuran yang diminta dinilai ("tukang bilang 1/2 inci cukup buat 3 lantai, bener ga?")
  // adalah izin memakai anggapan juga: penilaiannya butuh hitungan, dan menagih data dulu membuat
  // klaimnya tidak pernah dijawab (produksi 2026-11-02, 14 detik lalu formulir).
  const checksClaim = input.understanding?.claimCheck === 'check';
  const asksToCompute =
    input.understanding?.intent?.label === 'follow_up_continue' ||
    input.understanding?.computeRequest === 'compute' ||
    checksClaim;

  const statesIrrigation = input.understanding?.intent?.label === 'requirement_irrigation';
  const running = input.state.useCase?.kind;
  // Bangunan yang sudah tercatat dengan lantainya juga tidak berganti menjadi kasus lahan oleh
  // pesan yang tidak membawa satu data irigasi pun: "tambahkan 1 pipa untuk tanaman hidroponik di
  // teras lantai 2" adalah satu titik air di rumah itu (produksi 2026-12-09).
  const buildingOnRecord =
    running === undefined &&
    input.state.building.type.value !== null &&
    input.state.building.floors.value !== null;
  const irrigation =
    (statesIrrigation ||
      (input.understanding?.useCase === 'irrigation' && running !== 'technical')) &&
    !(buildingOnRecord && Object.keys(irrigationFactsFrom(input.message)).length === 0);
  if (irrigation || running === 'irrigation') {
    const applied = applyIrrigationAnswers(input.state, irrigationFactsFrom(input.message));
    events.push({ type: 'requirement.updated', state: applied.state });
    // Arahan bahannya diberikan sekali: di produksi 2026-10-26 blok empat paragraf yang sama
    // persis keluar tiga giliran berturut-turut, dan data yang baru disebut pengguna tidak
    // disinggung sama sekali.
    const introduced = input.state.useCase?.kind === 'irrigation';
    const noted = introduced ? irrigationNoted(input.state, applied.state, locale) : null;
    const guidance = irrigationGuidance(applied.state, locale, { withIntro: !introduced });
    const spoken = noted === null ? guidance : `${noted} ${guidance}`;
    // Kalimat penutup yang sama persis dua giliran berturut-turut tidak dikirim ulang.
    const previously = [...(input.recentTurns ?? [])]
      .reverse()
      .find((t) => t.role === 'assistant')?.text;
    const echoed = previously !== undefined && previously.trim() === spoken.trim();
    events.push({ type: 'token', text: echoed ? requirementUnchangedReply(locale) : spoken });
    const card = irrigationFollowUp(applied.state, locale);
    if (card) events.push({ type: 'card', card });
    events.push(endEvent(input.messageId));
    return {
      events,
      nextState: applied.state,
      changed: applied.changed,
      trigger: 'extraction',
    };
  }

  // Guna di luar cakupan (air panas, cairan proses) diputuskan dari pesannya SEBELUM apa pun:
  // tidak ada field yang mewakilinya, dan kartu klarifikasi "berapa kamar mandi?" adalah
  // jawaban yang salah untuknya. Kebijakan menang atas klasifikasi kasus — "air panas boiler
  // hotel" bukan kasus gedung bertingkat. State tidak disentuh.
  // Kebijakan ini milik KEBUTUHAN, bukan pertanyaan. Fluida di luar cakupan yang hanya DITANYAKAN
  // ("pipa buat air laut di tambak udang tahan ngga?") dijawab dari pengetahuan: menyerahkannya ke
  // tim teknis berarti pertanyaan kecocokan bahan tidak pernah dijawab, padahal jawabannya ada.
  // Kebutuhan yang menyebut fluida itu tetap kena kebijakan ("jalur air panas boiler hotel").
  const asksAboutFluid =
    isProductQuestion(input.understanding?.intent?.label) &&
    input.understanding?.intent?.label !== 'advice_request';
  // Pengecualian "ditanyakan, bukan dibutuhkan" berlaku untuk FLUIDA: kecocokan bahan air laut
  // atau air panas punya jawaban bersumber. Jalur kebakaran tidak punya: tidak ada produk pipa
  // air bersih yang menjawab "pipa sprinkler pemadam kebakaran, pakai Pralon bisa?" selain
  // mengatakan itu kelas produk yang lain. Jadi isyarat sistem menang atas pengecualian ini
  // (produksi 2026-11-27: dua dari tiga penulisannya tetap dijawab sebagai gedung air bersih).
  const outOfScopeSystem = input.understanding?.mentionsOutOfScopeSystem ?? false;
  const captured = capturedFrom(input.state, locale);
  const useCase =
    asksAboutFluid && !outOfScopeSystem
      ? ({ kind: 'supported' } as const)
      : useCasePolicy(
          {
            outOfScopeFluid: input.understanding?.mentionsOutOfScopeFluid ?? false,
            outOfScopeSystem,
            temperatureC: parseTemperature(input.message),
          },
          locale,
          captured.length > 0,
        );
  if (useCase.kind === 'policy') {
    const card = policyCard(useCase, captured, locale);
    // Kartu tanpa satu kata pun di gelembungnya terbaca sebagai balasan hampa: di produksi
    // 12 Nov 2026 pertanyaan air laut dijawab kartu saja, prosanya kosong. Kalimatnya sama
    // dengan jalur penyerahan yang lain.
    events.push({ type: 'token', text: handedToTechnicalReply(locale) });
    if (card) events.push({ type: 'card', card });
    events.push(endEvent(input.messageId));
    return {
      events,
      nextState: input.state,
      changed: false,
      trigger: 'extraction',
      unanswered: 'technical_handoff',
    };
  }

  // Jalur KASUS TEKNIS UMUM (Fase 14): kolam/tambak, transfer pompa, gravitasi, air hujan,
  // gorong-gorong, sumur, cluster, gedung. Fakta tersurat → parameter universal; yang kurang
  // ditanya dengan redaksi registry; kalkulator per kasus — sampai ada, muaranya validasi
  // teknis terstruktur. Nol LLM.
  // Jenis kasus dari katalog `use-case` (P16-14): "kos 3 lantai, 12 kamar mandi, air dari sumur" adalah
  // kebutuhan bangunan; "sumur bor 60 m ke tandon" adalah kasus distribusi sumur; "gedung 8 lantai"
  // kasus gedung bertingkat — dibedakan dari contoh, bukan dari bobot kata.
  // Kasus LAIN yang disebut selagi kasus teknis belum dihitung (OQ-108): ditanyakan lewat kartu
  // pilihan — tidak berganti diam-diam, tidak diabaikan. Menyebutnya lagi tanpa menjawab kartunya
  // adalah jawabannya, dan giliran ini berjalan sebagai giliran pertama kasus yang baru.
  const caseSwitch = caseSwitchFor(
    input.state,
    input.understanding?.useCase ?? null,
    input.message,
    { computed: !!input.solution },
  );
  if (caseSwitch?.kind === 'offer') {
    events.push({ type: 'requirement.updated', state: caseSwitch.state });
    events.push({ type: 'token', text: caseSwitchReply(locale) });
    const choice = caseSwitchCard(caseSwitch.state, locale);
    if (choice) events.push({ type: 'card', card: choice });
    events.push(endEvent(input.messageId));
    return { events, nextState: caseSwitch.state, changed: true, trigger: 'extraction' };
  }
  const caseState = caseSwitch?.kind === 'switch' ? caseSwitch.state : input.state;
  const detected = detectTechnicalCase(input.understanding?.useCase ?? null, caseState);
  // Percakapan rumah yang kebutuhannya sudah tercatat tidak dibajak kasus teknis oleh sebuah
  // PERTANYAAN: di produksi 2026-10-26 "septic tanknya di mana" di rumah 2 lantai yang solusinya
  // sudah dihitung membuka kasus saluran gravitasi, mencatat "jenis cairan air limbah", dan
  // menanyakan debit rencana serta kemiringan saluran. Pernyataan bernilai ("pipa buangan ke
  // saluran kota 40 meter, beda tinggi 1,5 m") tetap membuka kasusnya.
  // Bangunan yang sudah tercatat dengan jumlah lantainya: buangan, air hujan, pompa, dan sumur
  // adalah bagian dari pekerjaan itu, bukan proyek teknis baru.
  const aspectOfBuilding =
    input.state.useCase === undefined &&
    input.state.building.type.value !== null &&
    input.state.building.floors.value !== null &&
    detected !== null &&
    BUILDING_ASPECTS.includes(detected) &&
    !statesOwnCase(detected, input.message);
  const hijacksHouse =
    input.state.useCase === undefined &&
    input.state.building.type.value !== null &&
    input.understanding !== undefined &&
    !isCaseStatement(input.understanding);
  const technicalCase =
    hijacksHouse || aspectOfBuilding
      ? null
      : ((lowRiseHint(detected, input.state, input.message) ? null : detected) ??
        tallBuildingCase(input.state, input.message));
  if (technicalCase !== null) {
    // Bahan yang diganti sesudah pernah dipilih atau dihitung: yang berganti pilihannya, bukan
    // pipa yang sudah terpasang.
    const switchesMaterial =
      !!input.understanding?.chosenMaterial &&
      caseState.useCase?.kind === 'technical' &&
      (!!input.solution || caseState.useCase.parameters['material'] !== undefined);
    const stated = applyTechnicalFacts(caseState, technicalCase, input.message, {
      switchesMaterial,
      countChange: input.understanding?.mutationOp ?? null,
    });
    // Bahan yang diketik ("pakai hdpe aja"); yang sudah terbaca parser nilai ("pipa hdpe") menang.
    const typed = typedAnswers(
      stated.state,
      technicalCase,
      input.message,
      input.understanding ?? null,
    ).filter((answer) => !stated.captured.includes(answer.key));
    const answered = applyTechnicalAnswers(stated.state, typed);
    const read = {
      state: answered.state,
      changed: stated.changed || answered.changed,
      captured: [...stated.captured, ...typed.map((answer) => answer.key)],
    };
    const facts = { ...read, changed: read.changed || caseSwitch?.kind === 'switch' };
    const carried = carryBuildingFloors(facts.state, technicalCase);
    // Pengguna meminta menghitung: yang belum diketahui tetapi punya anggapan diisi anggapan
    // bertanda, lalu kasusnya dihitung di giliran ini (P31-62).
    const assumed = asksToCompute ? assumeTechnicalUnknowns(carried) : null;
    const applied = {
      ...facts,
      state: assumed?.state ?? carried,
      changed: facts.changed || assumed?.changed === true,
    };
    events.push({ type: 'requirement.updated', state: applied.state });
    // Kalimat pembuka kasus hanya di giliran pertama; giliran berikutnya langsung data + pertanyaan.
    const firstTurn = input.state.useCase?.kind !== 'technical' || caseSwitch?.kind === 'switch';
    const card = technicalFollowUp(applied.state, locale);
    const questions = optionalQuestionCard(
      applied.state,
      locale,
      input.solution ? input.state : null,
    );
    // Data yang saling bertentangan ditanyakan balik lebih dulu — sebelum panduan dan tombol hitung.
    const issues = technicalInputIssues(applied.state, locale);
    // Permintaan menghitung yang memang membuat kasusnya lengkap: hitungannya dijalankan di
    // giliran ini dan kalimatnya mengatakan itu. Bila masih ada parameter kritis tanpa anggapan,
    // yang ditanya tetap ditanya — `technicalNudge` menyebut namanya.
    // Hasilnya sudah ada dan datanya berubah: dihitung ulang langsung, sama seperti rumah.
    const recomputes = !!input.solution && !firstTurn && facts.captured.length > 0 && facts.changed;
    const computing =
      (assumed !== null || recomputes) && issues.length === 0 && card?.kind === 'cta';
    const guidance =
      issues.length > 0
        ? issues.join(' ')
        : technicalGuidance(applied.state, locale, { withIntro: firstTurn, computing });
    // Pesan lanjutan tanpa data baru ("lu belum nanya kamar mandi", "kasih gw pilihan") dijawab
    // sesuai isinya di atas DATA kasus — bukan template yang sama diulang (laporan pemilik
    // 2026-10-09). Model gagal → teks panduan seperti biasa.
    // Yang dihitung "data baru" hanya parameter kasus ini: "kenapa harus pakai pompa transfer?"
    // menyebut pompa, tetapi kasus gedung tidak menanyakannya — itu pertanyaan, bukan jawaban.
    const caseParameters = activeParameters(caseProfile(technicalCase));
    const chatOnly = !firstTurn && !facts.captured.some((key) => caseParameters.includes(key));
    // Model hanya untuk pertanyaan yang butuh penjelasan; dorongan/protes/minta pilihan dijawab
    // langsung dari daftar parameter kasus — instan, tanpa model (benchmark P16-40).
    const explains = EXPLAINING_INTENTS.has(input.understanding?.intent?.label ?? '');
    const fit = materialFitFor(input.understanding, technicalCase, locale);
    const text =
      fit !== null && issues.length === 0 && !computing
        ? chatOnly
          ? fit
          : `${fit}\n\n${guidance}`
        : !chatOnly || issues.length > 0 || computing
          ? guidance
          : !explains
            ? technicalNudge(
                applied.state,
                locale,
                input.understanding?.intent?.label === 'follow_up_more',
              )
            : reply && loadEnv().LLM_CHAT_REPLY
              ? (
                  await reply.write({
                    intent: input.decision.intent,
                    userMessage: input.message,
                    recentTurns: input.recentTurns ?? [],
                    facts: caseFacts(applied.state, locale, card, input.solution ?? null),
                    locale,
                    fallback: guidance,
                  })
                ).text
              : guidance;
    // Pesan yang MEMBAWA angka tetapi tidak mengisi satu parameter kasus pun: kalimat panduan yang
    // sama persis diulang terbaca seperti pesan yang hilang. Yang dikatakan adalah bahwa angkanya
    // tidak punya tempat di hitungan ini (produksi 2026-10-26: "toren 2000 liter di atap", lalu
    // "ukuran bangunannya 10 x 20 meter").
    const lastSaid = [...(input.recentTurns ?? [])]
      .reverse()
      .find((turn) => turn.role === 'assistant')?.text;
    // Parameter yang BUKAN parameter kasus ini tidak dihitung terisi: "ukuran bangunannya
    // 10 x 20 meter" di kasus sumur tercatat sebagai ukuran lahan, yang tidak dipakai dan tidak
    // pernah disebut — dari sisi pengguna angkanya hilang begitu saja.
    const ignoredValue =
      lastSaid?.trim() === text.trim() &&
      !facts.captured.some((key) => caseParameters.includes(key)) &&
      extractionToUpdates({}, input.message).length > 0 &&
      // Kalimatnya bicara tentang ANGKA: pesan tanpa satu digit pun tidak boleh dijawab "angka itu
      // tidak punya tempat" (chat pelanggan 2026-12-09: "saluran air bersihnya di atas kolam dan
      // semua kolam terhubung").
      /\d/.test(input.message);
    events.push({
      type: 'token',
      text: ignoredValue ? `${valueWithoutPlaceReply(locale)} ${text}` : text,
    });
    if (questions) events.push({ type: 'card', card: questions });
    // Permintaan menghitung menjalankan hitungannya di giliran ini, seperti jalur bangunan.
    if (card) events.push({ type: 'card', card: computing ? { ...card, auto: true } : card });
    events.push(endEvent(input.messageId));
    return {
      events,
      nextState: applied.state,
      changed: applied.changed,
      trigger: 'extraction',
    };
  }

  events.push({ type: 'stage', stage: 'UNDERSTANDING', status: 'active' });

  // Ekstraksi model boleh gagal; giliran tidak boleh. Fakta tersurat dari teks (lantai, kamar
  // mandi, letak toren, peniadaan) tetap terbaca lewat `extractionToUpdates({}, pesan)`, dan bila
  // itu pun kosong, kartu klarifikasi — BUKAN giliran yang berakhir tanpa sepatah kata
  // (produksi 2026-10-07: ekstraksi gagal dua kali, `missingInformation` state awal kosong,
  // kartu tidak terbit, pengguna menatap layar kosong).
  let extraction: Extraction = {};
  let extractionFailed = false;
  // Diet panggilan model (produksi 2026-10-07: ekstraksi 7B rata-rata 103 s, dan 9 dari 16 kali
  // diulang). Bila fakta tersurat di teks sudah memberi minimal dua dari empat data inti (lantai,
  // kamar mandi, sumber air, jenis instalasi), model tidak dipanggil: sisanya ditanya kartu
  // klarifikasi, yang memang jalur biasa — jauh lebih cepat daripada menunggu tebakan model.
  const quickCore = extractionToUpdates({}, input.message).filter((u) =>
    CORE_REQUIREMENT_FIELDS.includes(u.path as (typeof CORE_REQUIREMENT_FIELDS)[number]),
  ).length;
  // Mutasi relatif yang arahnya dikenali ("tambah satu kamar mandi", P16-12): angkanya dari teks,
  // arahnya dari contoh — model tidak menambah apa pun selain 10–100 detik.
  const mutationOp = input.understanding?.mutationOp ?? null;
  // Permintaan rekomendasi tanpa satu pun hal kebutuhan ("mending pvc apa hdpe?"): tidak ada yang
  // bisa diekstrak — langsung nasihat bahan + kartu klarifikasi, bukan 100 detik model dulu.
  const adviceOnly =
    input.understanding?.intent?.label === 'advice_request' &&
    !input.understanding.mentionsRequirement;
  // Rumah tinggal: setiap data yang dipakai hitungan rumah dibaca parser nilai (jumlah dengan digit
  // atau kata bilangan, sumber, pompa, panjang jalur, sumur, renovasi), dan yang tidak disebut
  // dianggap atau ditanya kartu. Model hanya menambah 15–50 detik (uji sales 2026-10-20; pemilik
  // 2026-10-21 memilih melewati model untuk semua pesan rumah).
  // Rumah yang SUDAH tercatat ikut: keputusan itu tentang kasusnya, bukan tentang satu kalimat.
  // Dulu gerbang ini hanya membaca pesannya sendiri, jadi "rumah gw 2 lantai" melewati model
  // tetapi "kamar mandi 3" sesudahnya tidak — 90 detik untuk satu angka yang sudah dibaca parser
  // nilai, di percakapan yang sudah jelas rumah tinggal (produksi 2026-10-26).
  const house =
    input.state.building.type.value === 'residential' ||
    extractionToUpdates({}, input.message).some(
      (u) => u.path === 'building.type' && u.value === 'residential',
    );
  // Kasus yang diserahkan ke tim teknis tidak dihitung di sini, jadi tebakan model atas kalimat
  // lanjutannya tidak mengubah satu angka pun — hanya menambah belasan detik.
  const handedOff =
    followUpCard(withCompleteness(input.state), input.locale)?.kind === 'unsupported';
  // Percakapan yang jenis bangunannya sudah tercatat: nilai di pesan lanjutan dibaca parser nilai,
  // dan yang tidak disebut ditanya kartu klarifikasi. Model ekstraksi hanya menambah puluhan detik
  // di CPU — di produksi 2026-10-26 percakapan kos 4 lantai memakai 28,4 s lalu 90,5 s lalu 35,4 s
  // untuk tiga pesan yang nilainya sudah terbaca kode ("torennya di atas", "tanahnya 15 x 25 m").
  // Pesan tanpa nilai pun ikut: di percakapan ruko 3 lantai "udah, itung aja" memakai 13,5 detik
  // di model ekstraksi untuk kalimat yang tidak punya satu angka pun (produksi 2026-10-26).
  const onRecord = input.state.building.type.value !== null;
  // Pesan PERTAMA yang menyebut jenis bangunannya ikut: parser nilai membaca lantai, kamar, alat,
  // sumber air, dan ukuran untuk semua jenis — bukan hanya rumah tinggal. Di produksi 2026-10-26
  // pesan pembuka kos memakai 16,4 detik di model ekstraksi dan tetap tidak menemukan kamar
  // mandinya; parser yang menemukannya, dan sisanya memang ditanya kartu klarifikasi.
  const typeStated = extractionToUpdates({}, input.message).some((u) => u.path === 'building.type');
  // Klaim ukuran yang diminta dinilai: jawabannya hitungan atas satu data inti yang sudah dibaca
  // parser plus anggapan rumah, jadi tebakan model tidak mengubah angkanya — ia hanya menambah
  // 16,9 detik (produksi 2026-11-02, setelah penilaiannya sendiri jalan).
  const claimWithFacts = checksClaim && quickCore >= 1;
  const skipModel =
    quickCore >= 2 ||
    house ||
    mutationOp !== null ||
    adviceOnly ||
    handedOff ||
    onRecord ||
    typeStated ||
    claimWithFacts;
  try {
    // Giliran yang memang tidak memanggil model tidak boleh gagal karena modelnya tidak ada:
    // nilainya dibaca parser, dan "pemahaman sedang tidak tersedia" tidak benar di jalur itu.
    if (!skipModel && !ai) throw new AiOutputInvalidError('extraction', 'AI tidak tersedia');
    extraction = skipModel || !ai ? {} : await ai.extract(input.message);
  } catch (error) {
    // Model tidak terjangkau atau kehabisan waktu (produksi 2026-10-07: pesan masjid 2 lantai yang
    // panjang → 7B lewat 180 s → "Pemahaman bahasa sedang tidak tersedia") diperlakukan sama
    // dengan keluaran tidak valid: fakta tersurat di teks tetap dicatat, giliran tidak jatuh.
    if (!(error instanceof AiOutputInvalidError) && !(error instanceof LlmUnavailableError)) {
      throw error;
    }
    extractionFailed = true;
  }

  let merged: RequirementState;
  let changed: boolean;
  let changedPaths: readonly RequirementFieldPath[];
  let keptTotals: readonly KeptTotal[];
  let tankChange: TankChange | null;
  {
    // Pesan pembuka tanpa satu pun fakta ("mau nanya2 dong", "boleh tanya?"): model kecil kerap
    // memberinya label REQUIREMENT_STATEMENT, dan formulir klarifikasi adalah jawaban yang salah
    // untuk orang yang baru hendak bertanya. Ekstraksi kosong berarti tidak ada yang bisa
    // diklarifikasi dari pesan ini — dijawab seperti percakapan. Hanya untuk pernyataan pertama:
    // jawaban klarifikasi dan mutasi yang kosong tetap lewat jalur biasa.
    // Kosong dinilai SETELAH fakta tersurat dari teks ikut dihitung (`extractionToUpdates`):
    // "rumah 2 lantai, tidak ada dapur" dengan model yang mengembalikan {} bukan pembuka
    // (produksi 2026-10-07 — sempat dijawab "silakan tanyakan saja").
    // "tambah satu kamar mandi" atas 3 kamar mandi = 4, bukan 1 (P16-12): jumlah dihitung relatif
    // terhadap state bila arah mutasinya dikenali; field lain tetap absolut.
    // Jawaban "kamar mandinya di dalam tiap kamar" yang DIKETIK di chat berlaku sama seperti
    // dipilih di kartunya: jumlah kamar mandinya adalah jumlah kamarnya (P32-16).
    // Keterangan satu lantai tidak menurunkan total yang sudah tercatat (P33-05); yang
    // dipertahankan diucapkan di bawah, supaya giliran ini tidak berakhir "tetap tercatat".
    const perFloor = perFloorKeepsTotal(
      input.state,
      drainageJoinsCleanWater(
        input.state,
        bathroomsFromRooms(
          input.state,
          applyRelativeCounts(
            extractionToUpdates(extraction, input.message),
            input.message,
            input.state,
            mutationOp,
          ),
        ),
      ),
      input.message,
    );
    keptTotals = perFloor.kept;
    // Letak per lantai: rincian dari pesan ini digabung dengan letak yang sudah diatur, dan alat
    // yang disebut bersama satu lantai dipindah ke sana (produksi 2026-12-09: "pindahkan dapur ke
    // lantai 2" diabaikan dua kali).
    const statedFloors = perFloor.updates.find((u) => u.path === 'building.floors')?.value;
    const placed = placementFromNamedFloor(
      input.state,
      joinPlacement(input.state, perFloor.updates),
      fixturesOnNamedFloor(
        input.message,
        typeof statedFloors === 'number'
          ? statedFloors
          : (input.state.building.floors.value ?? undefined),
      ),
    );
    const counted =
      mutationOp === 'add'
        ? addedWaterPoint(
            input.state,
            placed,
            floorNamedAsPlace(input.message, input.state.building.floors.value ?? undefined),
          )
        : placed;
    // Pengandaian ("kalau torennya di lantai 3 gimana") tidak mencatat apa pun.
    const supposes =
      input.understanding?.caseChange === 'tank_what_if' &&
      changesRoofTank(input.state, 'tank_what_if', input.message);
    const updates = [
      ...(supposes ? [] : counted),
      ...workTypeUpdates(input.state, input.understanding?.caseChange ?? null, counted),
    ];
    if (extractionFailed && updates.length === 0) {
      // Model gagal dan teksnya tidak memuat fakta yang bisa dibaca kode: tanya yang kurang.
      events.push({ type: 'stage', stage: 'UNDERSTANDING', status: 'failed' });
      const plan = planClarification(
        withCompleteness(input.state).missingInformation,
        input.locale,
      );
      // Kartu tanpa satu kalimat pun tampil sebagai gelembung kosong (produksi 2026-12-22: pesan
      // "kamu adalah mas mas kontraktor…" menunggu 90 detik lalu dibalas kosong). Kalimatnya
      // tetap dan ditulis kode — modelnya baru saja gagal.
      events.push({
        type: 'token',
        text: plan ? clarifyAfterMissReply(input.locale) : openerReply(input.locale),
      });
      if (plan)
        events.push({ type: 'card', card: { kind: 'clarification', questions: plan.questions } });
      events.push(endEvent(input.messageId));
      return {
        events,
        nextState: input.state,
        changed: false,
        trigger: 'extraction',
        unanswered: 'timed_out',
      };
    }

    if (
      input.decision.intent === 'REQUIREMENT_STATEMENT' &&
      // Yang dinilai NILAI YANG TERSISA, bukan apakah model mengembalikan sesuatu: tebakan yang
      // dibuang pagar ekstraksi sama kosongnya dengan ekstraksi kosong. Di produksi 2026-12-14
      // "gw mau psg pipa air rmh bru 3 lntai brp inch" — pesan pertama, nol nilai — dijawab
      // "Kebutuhan Anda tetap tercatat seperti di panel" atas panel yang kosong.
      updates.length === 0 &&
      // "mending pvc apa hdpe?" bukan pembuka: nasihat bahannya ditulis di bawah.
      !adviceOnly &&
      // Hanya pesan PEMBUKA. Dengan kebutuhan yang sudah tercatat, "oke lanjut" dan "ada yang
      // lebih murah ga" bukan orang yang baru hendak bertanya — lewat sini keduanya ditulis model
      // di CPU (14 dan 18 detik) dan berbunyi seperti bot (produksi 2026-10-26); jalur biasa di
      // bawah menjawabnya dari DATA kasus.
      capturedFrom(input.state).length === 0
    ) {
      events.push({ type: 'stage', stage: 'UNDERSTANDING', status: 'done', detail: '0 DATA' });
      // Tanpa satu pun fakta, tidak ada DATA yang bisa dirangkai model — dan pagar prosa hanya
      // memeriksa angka, merek, dan struktur, jadi kalimat tanpa angka lolos apa pun isinya.
      // Diukur di produksi 2026-11-02: "mau pasang sprinkler kebakaran, pipanya pralon ada?"
      // 77,5 detik dan jawabannya menceritakan penggunanya sendiri ("Pengguna bertanya
      // tentang…") sekaligus mengarang batas Pralon ("khusus untuk sistem pembuangan air
      // kotor/limbah"); "septic tank biofil ada?" 40,4 detik dan berbunyi seperti bot;
      // "minta penawaran harga 500 batang" 42,5 detik lalu berakhir di kalimat tetap ini juga.
      // Ajakan bertanya tidak punya fakta untuk dirangkai — jadi ia ditulis kode, seketika.
      events.push({ type: 'token', text: openerReply(input.locale) });
      events.push(endEvent(input.messageId));
      return {
        events,
        nextState: input.state,
        changed: false,
        trigger: 'extraction',
        // "mau nanya dong" memang hanya pembuka. Pesan yang MENYEBUT sesuatu — produk, hal
        // kebutuhan, topik — lalu tetap dijawab ajakan bertanya adalah pertanyaan yang tidak
        // terbaca (P41-01). Pembedanya kosakata dan label pemahaman, bukan bentuk kalimatnya.
        ...(input.understanding !== undefined && carriesSubject(input.understanding)
          ? { unanswered: 'not_understood' as const }
          : {}),
      };
    }

    const result = mergeRequirement(input.state, updates, input.now);
    merged = withCompleteness(result.state);
    changed = result.changed.length > 0;
    changedPaths = result.changed;
    tankChange = tankChangeOf(merged, input.understanding?.caseChange ?? null, input.message);
    if (tankChange?.kind === 'moved') {
      merged = tankChange.state;
      changed = true;
    }
    // Bangunan yang lantainya sudah disebut: sisa data inti dianggap dulu, lalu langsung dihitung.
    // Industri saja yang tidak ikut. Pengguna yang memintanya menghitung ikut, jenis bangunan apa
    // pun: di percakapan ruko 3 lantai "udah, itung aja" dijawab pertanyaan jenis instalasi yang
    // sama persis dua kali, padahal jawabannya punya anggapan (air bersih) dan pengguna baru saja
    // mengizinkannya (produksi 2026-10-26).
    // Penggantian sebagian yang baru disebut: pipa lamanya ditanya dulu, karena segmennya mengikuti
    // ukuran itu. Kalimatnya sendiri mirip permintaan menghitung, tetapi bukan izin menganggapnya.
    const startsPartial =
      changedPaths.includes('water.workType') && merged.water.workType?.value === 'replace_partial';
    const assumable =
      asksToCompute && !startsPartial
        ? assumableUpdates(merged, true)
        : computeFirstAssumptionUpdates(merged);
    // Pesan yang isinya HANYA toren tanpa letaknya ("airnya dari sumur bor pakai toren", tidak
    // mengubah apa pun): letaknya ditanyakan, bukan dianggap di atap — itu menjawab penggunanya
    // dengan tebakan atas kalimatnya sendiri (P32-31). Anggapan lain tetap jalan, jadi yang
    // tersisa satu pertanyaan. Pesan yang membawa fakta lain, dan permintaan menghitung yang
    // tersurat, tetap memakai semua anggapan.
    const assumptions =
      !asksToCompute && !changed && mentionsTankWithoutLocation(input.message)
        ? assumable.filter((u) => u.path !== 'water.source')
        : assumable;
    if (assumptions.length > 0) {
      merged = withCompleteness(mergeRequirement(merged, assumptions, input.now).state);
      changed = true;
    }
  }

  // Angka satu lantai yang tidak menurunkan totalnya: yang diucapkan alasannya, bukan ringkasan
  // kebutuhan yang terdengar seolah pesannya tidak terbaca (P33-05).
  const [keptTotal] = keptTotals;
  const keptTotalSaid = keptTotal === undefined ? null : perFloorTotalReply(keptTotal, locale);

  events.push({ type: 'requirement.updated', state: merged });
  events.push({
    type: 'stage',
    stage: 'UNDERSTANDING',
    status: 'done',
    detail: `${merged.completeness.filled} DATA`,
  });

  // Pertanyaan REKOMENDASI bahan ("lebih bagus PVC atau HDPE buat rumah 2 lantai?"): kebutuhannya
  // tetap diekstrak seperti biasa, tetapi pertanyaannya dijawab — bukan diam lalu menyodorkan
  // formulir, dan bukan mengulang penjelasan bahan. Teks dari pengetahuan milik kode.
  // "harga pipa buat rumah 2 lantai berapa?": kebutuhannya dicatat, tetapi pertanyaan harganya
  // tetap dijawab (kebijakan OQ-03) — bukan dibiarkan menguap di balik kartu (audit live 2026-10-08).
  // Permintaan yang murah atau hemat dijawab apa adanya: ukuran tidak diturunkan dari hitungan,
  // dan yang memang bisa dihemat disebut. Di produksi 2026-11-02 permintaan itu tidak dijawab sama
  // sekali — yang terjadi hanya kebutuhannya dicatat.
  // Pertanyaan tentang pipa yang SUDAH terpasang dijawab dari kasusnya, dan ia mendahului kalimat
  // hemat: "pipa lama saya masih bisa dipakai ngga?" terbaca permintaan hemat dan dijawab apa yang
  // bisa dihemat, padahal yang ditanya kapasitas pipa lamanya (produksi 2026-11-02).
  const asksExistingPipe =
    input.understanding?.knowledgeTopics.includes('pipa lama cukup') === true &&
    // "pipa 2 inch cukup ga buat 5 kamar mandi" menilai ukuran yang DIRENCANAKAN; tanpa pipa lama
    // di kasusnya, "pipa lamanya belum disebut" bukan jawabannya (uji 2026-12-25).
    (!checksClaim ||
      (merged.water.existingMainSize?.value ?? null) !== null ||
      (merged.water.workType?.value ?? null) !== null);
  if (asksExistingPipe) {
    events.push({ type: 'token', text: existingPipeReply(merged, input.solution ?? null, locale) });
  }
  const asksCheaper = !asksExistingPipe && input.understanding?.savingRequest === 'cheaper';
  if (asksCheaper) events.push({ type: 'token', text: savingReply(locale) });
  // Klaim ukuran kerap terbaca pertanyaan harga ("masuk akal ga?" dekat dengan "berapa biayanya"),
  // dan kalimat harga di depan penilaian ukuran menjawab pertanyaan yang tidak diajukan. Permintaan
  // hemat sudah menyebut harganya sendiri di kalimat di atas.
  if (input.understanding?.intent?.label === 'price_question' && !checksClaim && !asksCheaper) {
    events.push({ type: 'token', text: productAnswerCopy(locale).priceNotShown });
    events.push({ type: 'card', card: { kind: 'cta', action: 'CONTACT_SALES' } });
  }

  // Bahan yang DIPILIH untuk bangunan yang tercatat dijawab langsung, bukan dengan nasihat umum.
  const houseMaterial = changedPaths.includes('water.existingPipeMaterial')
    ? null
    : houseMaterialReply(merged, input.understanding, locale);
  if (houseMaterial !== null) {
    events.push({ type: 'token', text: houseMaterial });
    events.push({ type: 'card', card: { kind: 'cta', action: 'CONTACT_TECHNICAL' } });
  }
  const materials =
    houseMaterial === null && input.understanding?.intent?.label === 'advice_request'
      ? materialsFor(input.understanding.families)
      : [];
  if (materials.length > 0) {
    events.push({
      type: 'token',
      text: adviseMaterials(
        materials,
        {
          buildingLabel: buildingLabel(merged.building.type.value),
          floors: merged.building.floors.value,
          needsMoreData: merged.missingInformation.length > 0,
        },
        locale,
      ),
    });
  }

  const next = followUpCard(merged, input.locale);
  // Rumah yang baru lengkap di giliran ini langsung dihitung — dengan atau tanpa anggapan.
  // Solusi yang sudah dihitung dan masih sesuai tidak dihitung ulang hanya karena diminta lagi.
  const alreadyComputed =
    input.solution !== null && input.solution !== undefined && !input.solution.stale;
  const card: AssistantCard | null =
    next?.kind === 'cta' &&
    next.action === 'ANALYZE' &&
    (changed || (asksToCompute && !alreadyComputed)) &&
    merged.useCase === undefined
      ? { ...next, auto: true }
      : next;
  // Giliran kebutuhan bangunan tidak pernah bisu (checkpoint Fase 15, S1/S11): satu kalimat
  // tentang apa yang tercatat, lalu kartunya. Jalur irigasi/teknis/kebijakan sudah menulis
  // teksnya sendiri; bahan yang dinasihati di atas pun sudah.
  // Kasus yang SUDAH diserahkan di giliran sebelumnya: kalimat besar penyerahannya tidak diulang
  // kata per kata, tetapi data baru tetap disebut balik supaya terlihat ikut ke tim teknis.
  const policyCardShown = (card?.kind === 'unsupported' && !handedOff) || card?.kind === 'criteria';
  // Penyerahan ke tim teknis yang terjadi DI giliran ini — bukan pesan lanjutan atas kasus yang
  // sudah diserahkan — dicatat sebagai kalimat tak terjawab (P41-01).
  let handedNow = false;
  // Kasus yang sudah diserahkan dan tidak berubah: kartu besar dan kalimatnya tidak diulang tiap
  // pesan — pesannya dijawab di atas DATA kasus di bawah (laporan pemilik 2026-10-09).
  const repeatedHandoff = card?.kind === 'unsupported' && !changed;
  if (
    card?.kind === 'unsupported' &&
    !repeatedHandoff &&
    !handedOff &&
    materials.length === 0 &&
    merged.useCase === undefined
  ) {
    events.push({ type: 'token', text: handedToTechnicalReply(locale) });
    handedNow = true;
  }
  // Pipa lamanya sudah dijawab di atas: ringkasan kebutuhan atau ikhtisar solusi di bawahnya
  // membuat satu giliran menjawab dua hal, dan yang ditanya tenggelam di antaranya.
  if (
    materials.length === 0 &&
    merged.useCase === undefined &&
    !policyCardShown &&
    !asksExistingPipe &&
    (houseMaterial === null || changed)
  ) {
    // Ubahan ("jadi 3 lantai") cukup menyebut yang berubah, bukan mengulang semua kebutuhan.
    const only = input.decision.mutatesState && changedPaths.length > 0 ? changedPaths : undefined;
    const auto = card?.kind === 'cta' && card.auto === true;
    // Permintaan menghitung yang masih menunggu data: yang ditunggu disebut namanya, bukan
    // ringkasan kebutuhan yang sama lalu "bagian mana yang mau diubah".
    const pumpAsked = input.understanding?.knowledgeTopics.includes('pompa') === true;
    const waiting =
      asksToCompute && card?.kind !== 'cta'
        ? missingForCalculationReply(askableMissing(merged.missingInformation), locale)
        : null;
    // Nilai yang baru tercatat di giliran ini tetap disebut balik lebih dulu. Di produksi
    // 2026-11-04 "rumah lama mau ganti pipa yang lama 1/2 inch, sekarang 2 kamar mandi tambah 1"
    // dijawab hanya "saya masih perlu sumber air, jenis instalasi dan jumlah lantai" — pipa lama
    // dan kamar mandinya seolah tidak terbaca, dan pengguna menyebutnya lagi.
    const notedBefore =
      waiting !== null && changed
        ? notedSummary(
            merged,
            locale,
            only,
            false,
            only ? movedKinds(input.state, merged) : undefined,
          )
        : null;
    const stillWaiting =
      waiting === null ? null : notedBefore === null ? waiting : `${notedBefore.opener} ${waiting}`;
    const text =
      stillWaiting ??
      understoodReply(
        merged,
        card?.kind ?? null,
        locale,
        only,
        auto,
        pumpAsked,
        only ? movedKinds(input.state, merged) : undefined,
      );
    // Ringkasan yang sama persis dua giliran berturut-turut: pesannya tidak mengubah kebutuhan,
    // jadi yang dikatakan adalah itu — bukan daftar yang sama diulang kata demi kata.
    const said = [...(input.recentTurns ?? [])].reverse().find((t) => t.role === 'assistant')?.text;
    const same = text !== null && said !== undefined && said.trim() === text.trim();
    // Pesan yang tidak mengubah apa pun pada kasus yang solusinya SUDAH dihitung dijawab dari
    // solusinya. Dulu ia mendapat ringkasan kebutuhan plus "Tekan Susun rekomendasi" — tombol
    // untuk hitungan yang sudah ada (produksi 2026-10-26: "septic tanknya di mana").
    // Pertanyaan tekanan dijawab baris tekanan solusinya, bukan ringkasan ukuran pipa: angka
    // barnya sudah dihitung, termasuk sisa tekanan di titik air tertinggi (produksi 2026-11-02).
    const fromComputed =
      !changed && input.solution && !input.solution.stale
        ? asksToCompute
          ? alreadyComputedReply(input.solution, locale)
          : ((mentionsPressureQuantity(input.message)
              ? pressureReply(input.solution, locale)
              : null) ?? solutionReply(input.solution, locale))
        : null;
    const answer =
      fromComputed !== null && fromComputed.trim() !== said?.trim() ? fromComputed : text;
    // Klaim ukurannya dijawab dengan angka hitungan, bukan dibiarkan menguap di balik kartu.
    const verdict =
      checksClaim && card?.kind === 'cta'
        ? claimVerdict(merged, parseSize(input.message), locale)
        : null;
    // Toren tanpa letaknya: pengguna baru saja menyebut sumber airnya, jadi yang diucapkan
    // pertanyaan letak torennya — bukan "kebutuhan Anda tetap tercatat" (produksi 2026-11-02).
    const tankAsked =
      merged.water.source.value === null && mentionsTankWithoutLocation(input.message)
        ? tankLocationQuestion(locale)
        : null;
    const tankSaid =
      tankChange === null ? null : tankChangeReply(tankChange, input.solution ?? null, locale);
    if (answer !== null || verdict !== null || tankSaid !== null) {
      // Permintaan melanjutkan atas kebutuhan yang hitungannya memang berjalan giliran ini:
      // yang diucapkan bahwa ia berjalan, bukan ringkasan yang sama atau "tetap tercatat".
      const computing =
        asksToCompute && card?.kind === 'cta' && card.auto === true
          ? computingNowReply(locale)
          : null;
      const spoken =
        keptTotalSaid ??
        tankSaid ??
        (same && answer === text
          ? (computing ?? tankAsked ?? requirementUnchangedReply(locale))
          : answer);
      const sentences = [spoken, verdict].filter((part) => part !== null && part !== '').join(' ');
      // Kalimat harga atau nasihat bahan di atas sudah mengirim teksnya sendiri; tanpa pemisah
      // keduanya menempel jadi satu kata ("…Anda butuhkan.Oke, sudah saya catat").
      const separated = events.some((e) => e.type === 'token')
        ? `

${sentences}`
        : sentences;
      events.push({ type: 'token', text: separated });
    }
  }
  // Giliran yang tidak menghasilkan kalimat apa pun ("itung ulang, luasnya belum gw kasih" atas
  // kasus yang tidak berubah) dulu tampil sebagai "Saya belum bisa membaca pesan itu" di web
  // (laporan pemilik 2026-10-09). Sekarang dijawab di atas DATA kasus; model gagal → teks tetap.
  if (!events.some((e) => e.type === 'token')) {
    // Panel kosong: "kebutuhan Anda tetap tercatat seperti di panel" menunjuk ke panel yang tidak
    // berisi apa pun, dan model tidak punya DATA untuk dirangkai (probe 2026-12-23: "pipanya yang
    // bagus yang mana?" di percakapan baru, 15 detik menunggu model lalu kalimat itu).
    const nothingOnRecord = capturedFrom(merged).length === 0;
    const fallback =
      keptTotalSaid ?? (nothingOnRecord ? openerReply(locale) : requirementUnchangedReply(locale));
    // Model hanya untuk maksud yang memang butuh penjelasan — sama seperti jalur kasus teknis
    // (P16-40). Dorongan dan pilihan ("oke lanjut", "ada yang lebih murah ga") dijawab teks tetap:
    // lewat model keduanya 14 dan 18 detik di CPU, dan yang keluar berbunyi seperti bot ("Saya
    // paham keinginan Anda mencari harga lebih hemat…", produksi 2026-10-26).
    const explains = EXPLAINING_INTENTS.has(input.understanding?.intent?.label ?? '');
    const written =
      reply && loadEnv().LLM_CHAT_REPLY && explains && !nothingOnRecord
        ? await reply.write({
            intent: input.decision.intent,
            userMessage: input.message,
            recentTurns: input.recentTurns ?? [],
            facts: caseFacts(merged, locale, card, input.solution ?? null),
            locale,
            fallback,
          })
        : { text: fallback };
    events.push({ type: 'token', text: written.text });
  }
  const refinement =
    card?.kind === 'cta'
      ? optionalQuestionCard(merged, locale, input.solution ? input.state : null)
      : null;
  if (refinement) events.push({ type: 'card', card: refinement });
  if (card && !repeatedHandoff) events.push({ type: 'card', card });

  events.push(endEvent(input.messageId));

  const trigger: SnapshotTrigger = input.decision.mutatesState ? 'user_edit' : 'extraction';
  return {
    events,
    nextState: merged,
    changed,
    trigger,
    ...(handedNow ? { unanswered: 'technical_handoff' as const } : {}),
  };
}

/** Pesan ini menyebut sesuatu yang dikenali kosakata atau pemahaman — bukan sekadar pembuka. */
function carriesSubject(u: MessageUnderstanding): boolean {
  return (
    u.families.length > 0 ||
    u.knowledgeTopics.length > 0 ||
    u.mentionsRequirement ||
    u.mentionsOwnBrand ||
    u.mentionsOutOfScopeFluid ||
    u.mentionsOutOfScopeSystem
  );
}

/**
 * Sapaan di tengah percakapan: ajakan bertanya, atau — bila ajakan itu baru saja dikirim —
 * kalimat pendek, supaya tidak ada balasan tetap yang terulang persis dua kali berturut-turut.
 */
function greetingAgain(recentTurns: readonly ReplyTurn[], locale: Locale | undefined): string {
  const opener = openerReply(locale);
  const lastAssistant = [...recentTurns].reverse().find((turn) => turn.role === 'assistant');
  if (lastAssistant?.text.trim() !== opener) return opener;
  return locale === 'en'
    ? "I'm here — go ahead with your question."
    : 'Saya di sini — silakan langsung tulis pertanyaannya.';
}

/**
 * "Oke, rumah 2 lantai, 3 kamar mandi, toren atap, air bersih." — nilai yang tercatat sebagai satu
 * kalimat, beserta anggapan yang dipakai. Tanpa model.
 */
/** Jawaban cocok-tidaknya bahan yang ditanyakan di kasus teknis; `null` = tidak ditanyakan. */
export function materialFitFor(
  u: MessageUnderstanding | undefined,
  caseId: CaseId,
  locale: Locale,
): string | null {
  // Kelas D dan C dipilih dari peruntukan jalurnya, bukan dari cocok-tidaknya PVC.
  const asked = (u?.askedMaterials ?? []).filter((f) => f !== 'pvc d' && f !== 'pvc c');
  const profile = caseProfile(caseId);
  if (asked.length === 0 || !activeParameters(profile).includes('material')) return null;
  const materials = materialsFor(asked);
  // PPR pipa bertekanan: di saluran gravitasi pertanyaannya tidak dijawab "bisa".
  const gravity = profile.calculations.includes('gravity_capacity');
  if (gravity && materials.some((m) => m.family === 'PPR')) return null;
  return materialFitReply(materials, locale);
}

export function notedSummary(
  state: RequirementState,
  locale: Locale,
  only?: readonly RequirementFieldPath[],
  /**
   * Pesannya menanyakan pompa ("rumah 3 lantai perlu pompa dorong ngga?"): anggapan sumber air
   * tidak boleh ikut memutuskannya. Di produksi 2026-11-04 pertanyaan itu dijawab "saya anggap
   * dulu air dari toren atap TANPA POMPA PENDORONG" — anggapan yang menjawab sendiri pertanyaan
   * yang baru saja diajukan. Perlu-tidaknya pompa adalah keluaran hitungan, bukan anggapan.
   */
  pumpAsked = false,
  /** Alat yang letaknya berubah di giliran ini; tanpa ini semua letak yang diatur diucapkan. */
  moved?: readonly FloorPlacementKind[],
): { readonly opener: string; readonly assumed: readonly string[] } | null {
  // Kalimat, bukan tabel: jumlah fixture membawa NAMA field-nya ("3 kamar mandi", bukan "3 titik"
  // seperti di panel yang sudah berlabel); lantai dan nilai bernama memakai label nilainya.
  const en = locale === 'en';
  const captured: string[] = [];
  // Yang dianggap tidak disebut sebagai "sudah saya catat": ditulis sendiri sebagai anggapan.
  const assumed: string[] = [];
  for (const [path, field] of fieldEntries(state)) {
    if (field.value === null || path === 'building.floorHeightM') continue;
    if (path === 'building.dimensions') {
      // Ukuran bangunan ikut disebut balik: ia yang menentukan panjang pipa, jadi "rumahnya 10 x 12
      // meter" yang tidak pernah muncul di "sudah saya catat" membuat pengguna menyebutnya lagi —
      // padahal angkanya sudah dipakai (produksi 2026-10-26). Ukuran TANAH juga, supaya jelas ia
      // tercatat walau tidak dipakai menghitung pipa.
      const d = field.value as {
        mainRunMeters?: number;
        lengthM?: number;
        widthM?: number;
        areaM2?: number;
        floorAreaM2?: number;
        landLengthM?: number;
        landWidthM?: number;
        landAreaM2?: number;
      };
      if (field.provenance !== 'ASSUMED' && (!only || only.includes(path))) {
        const m = (v: number) =>
          v.toLocaleString(en ? 'en-US' : 'id-ID', { maximumFractionDigits: 1 });
        if (typeof d.mainRunMeters === 'number') {
          captured.push(
            en
              ? `a main run of about ${m(d.mainRunMeters)} m`
              : `jalur utama ±${m(d.mainRunMeters)} m`,
          );
        }
        if (typeof d.lengthM === 'number' && typeof d.widthM === 'number') {
          captured.push(
            en
              ? `a ${m(d.lengthM)} × ${m(d.widthM)} m footprint`
              : `bangunan ${m(d.lengthM)} × ${m(d.widthM)} m`,
          );
        } else if (typeof d.floorAreaM2 === 'number') {
          captured.push(
            en ? `${m(d.floorAreaM2)} m² per floor` : `luas tiap lantai ${m(d.floorAreaM2)} m²`,
          );
        } else if (typeof d.areaM2 === 'number') {
          captured.push(
            en ? `a floor area of ${m(d.areaM2)} m²` : `luas bangunan ${m(d.areaM2)} m²`,
          );
        }
        if (typeof d.landLengthM === 'number' && typeof d.landWidthM === 'number') {
          captured.push(
            en
              ? `land ${m(d.landLengthM)} × ${m(d.landWidthM)} m`
              : `tanah ${m(d.landLengthM)} × ${m(d.landWidthM)} m`,
          );
        } else if (typeof d.landAreaM2 === 'number') {
          captured.push(en ? `land of ${m(d.landAreaM2)} m²` : `tanah ${m(d.landAreaM2)} m²`);
        }
      }
      continue;
    }
    if (field.provenance === 'ASSUMED' && field.source === 'default_applied') {
      const phrase = assumedPhrase(path, field.value, locale, pumpAsked);
      if (phrase !== null) assumed.push(phrase);
      continue;
    }
    if (only && !only.includes(path)) continue;
    if (path.startsWith('fixtures.') && typeof field.value === 'number') {
      if (field.value === 0) continue;
      const label = requirementFieldLabel(path, locale).toLowerCase();
      captured.push(
        en && field.value === 1 ? `1 ${label.replace(/s$/, '')}` : `${field.value} ${label}`,
      );
      continue;
    }
    // Volume tangki membawa nama tangkinya: "1.000 liter" sendirian tidak mengatakan tangki mana
    // (temuan 9).
    if (
      (path === 'water.groundTankL' || path === 'water.roofTankL') &&
      typeof field.value === 'number'
    ) {
      const litres = field.value.toLocaleString(en ? 'en-US' : 'id-ID');
      const tank =
        path === 'water.groundTankL'
          ? en
            ? 'a ground tank of'
            : 'tandon bawah'
          : en
            ? 'a roof tank of'
            : 'toren atap';
      captured.push(`${tank} ${litres} liter${en ? 's' : ''}`);
      continue;
    }
    // Jumlah kamar sewa membawa namanya: tanpa ini kalimatnya berbunyi "rumah kos dan 10"
    // (produksi 2026-11-02).
    if (path === 'building.rooms' && typeof field.value === 'number') {
      captured.push(en ? `${field.value} rooms` : `${field.value} kamar`);
      continue;
    }
    // Angka meter tanpa nama terbaca janggal di kalimat ("…, dan 10 m") — review putaran 4, 6a.
    if (path === 'water.wellDepthM' && typeof field.value === 'number') {
      const m = field.value.toLocaleString(en ? 'en-US' : 'id-ID', { maximumFractionDigits: 1 });
      captured.push(en ? `a well water level of about ${m} m` : `muka air sumur ±${m} m`);
      continue;
    }
    // Kos yang kamar mandinya bersama: tanpa ini jawabannya tidak disebut balik sama sekali, dan
    // kalimatnya berbunyi sama persis seperti giliran sebelumnya (produksi 2026-11-02).
    if (path === 'fixtures.bathroomsPerRoom' && typeof field.value === 'boolean') {
      captured.push(
        field.value
          ? en
            ? 'a bathroom in each room'
            : 'kamar mandi di dalam tiap kamar'
          : en
            ? 'shared bathrooms'
            : 'kamar mandi bersama',
      );
      continue;
    }
    if (typeof field.value === 'boolean') continue;
    // Data pipa lama (P23-03) dibaca sebagai frasa, bukan nilai telanjang ("…, 3/4"").
    if (path === 'water.existingMainSize') {
      captured.push(en ? `an existing ${field.value} main pipe` : `pipa utama lama ${field.value}`);
      continue;
    }
    if (path === 'water.existingPipeMaterial') {
      const material = requirementValueLabel(path, field.value, locale);
      captured.push(en ? `the existing pipe is ${material}` : `pipa lamanya ${material}`);
      continue;
    }
    if (path === 'water.existingOutlets' && typeof field.value === 'number') {
      captured.push(
        en ? `${field.value} existing water points` : `${field.value} titik air yang sudah ada`,
      );
      continue;
    }
    if (path === 'water.addedOutlets' && typeof field.value === 'number') {
      captured.push(en ? `${field.value} added water points` : `tambah ${field.value} titik air`);
      continue;
    }
    if (path === 'water.replacementLengthM' && typeof field.value === 'number') {
      const m = field.value.toLocaleString(en ? 'en-US' : 'id-ID', { maximumFractionDigits: 1 });
      captured.push(en ? `${m} m of pipe to replace` : `${m} m pipa yang diganti`);
      continue;
    }
    // Tujuan air bekas membawa apa yang ke sana: "…, dan saluran kota" tidak mengatakan saluran
    // untuk apa, sama seperti "1.000 liter" yang tidak mengatakan tangki mana (produksi 2026-11-27).
    if (path === 'water.greyWaterDestination') {
      const destination = inSentence(requirementValueLabel(path, field.value, locale));
      captured.push(en ? `grey water to ${destination}` : `air bekas ke ${destination}`);
      continue;
    }
    captured.push(inSentence(requirementValueLabel(path, field.value, locale)));
  }
  // Jumlah alat yang tidak pernah ditanya tetapi tetap dipakai hitungan (smoke test 13 Nov 2026,
  // temuan 8: "needs berisi basin: 2, sedangkan completeness 4/4 tanpa pertanyaan"). Anggapannya
  // ada di registry aturan, bukan di state, jadi ia tidak ikut putaran di atas — dan pengguna
  // tidak pernah diberi tahu angka itu dipakai. Angkanya dibaca dari registry, bukan ditulis
  // ulang di sini.
  assumed.push(...ruleFixtureAssumptions(state, locale));
  // Letak yang diatur pengguna ikut diucapkan: giliran yang hanya memindah satu alat tidak boleh
  // dijawab dengan daftar yang sama persis seperti sebelumnya.
  if (!only || only.includes('fixtures.floorPlacement')) {
    captured.push(...placementPhrases(state, locale, moved));
  }
  if (captured.length === 0) return null;
  const summary = joinList(captured, locale);
  const opener = only
    ? en
      ? `Okay, changed to ${summary}.`
      : `Oke, sudah saya ubah: ${summary}.`
    : en
      ? `Okay, I have noted: ${summary}.`
      : `Oke, sudah saya catat: ${summary}.`;
  return { opener, assumed };
}

/**
 * Kalimat "sudah saya catat" + apa yang terjadi berikutnya. Ringkasannya sendiri disusun
 * `notedSummary`, supaya jalur lain (mis. permintaan hitung yang masih menunggu data) bisa
 * menyebut balik nilai yang baru tercatat tanpa menyalin penyusunnya.
 */
export function understoodReply(
  state: RequirementState,
  nextCard: AssistantCard['kind'] | null,
  locale: Locale,
  only?: readonly RequirementFieldPath[],
  auto = false,
  pumpAsked = false,
  moved?: readonly FloorPlacementKind[],
): string | null {
  const en = locale === 'en';
  const noted = notedSummary(state, locale, only, pumpAsked, moved);
  if (noted === null) return null;
  const { opener, assumed } = noted;
  // Kasus yang ditangani tim teknis: tidak ada hitungan yang ditunggu di sini, jadi data baru
  // ditutup dengan ke mana ia pergi — bukan "beberapa hal lagi supaya hitungannya pas".
  if (nextCard === 'unsupported') {
    return en
      ? `${opener} It goes to the Pralon technical team together with the case.`
      : `${opener} Angkanya ikut ke tim teknis Pralon bersama kasusnya.`;
  }
  if (nextCard === 'cta' && auto) {
    const guess =
      assumed.length === 0
        ? ''
        : en
          ? ` Until you tell me otherwise I am taking ${joinList(assumed, locale)}.`
          : ` Yang belum disebut saya anggap dulu ${joinList(assumed, locale)}.`;
    const change =
      assumed.length === 0
        ? ''
        : en
          ? // Yang di bawah kalimat ini tombol susun rekomendasi, bukan pertanyaan: koreksinya
            // disebut saja di percakapan (smoke test 13 Nov 2026, temuan 8).
            ' If any of that is different, tell me and I will recompute.'
          : ' Kalau ada yang beda, bilang saja, nanti saya hitung ulang.';
    return en
      ? `${opener}${guess} I am working out the pipe sizes and the product list now.${change}`
      : `${opener}${guess} Ukuran pipa dan daftar produknya saya hitung sekarang.${change}`;
  }
  if (nextCard === 'cta') {
    return en
      ? `${opener} Press **Compose recommendation** to see the pipe sizes and the product list.`
      : `${opener} Tekan **Susun rekomendasi** untuk melihat ukuran pipa dan daftar produknya.`;
  }
  if (nextCard === 'clarification' && pendingOutliers(state).length > 0) {
    return en
      ? `${opener} One thing to check first:`
      : `${opener} Ada yang perlu saya pastikan dulu:`;
  }
  return en
    ? `${opener} A few more things so the sizing is right:`
    : `${opener} Tinggal beberapa hal lagi biar hitungannya pas:`;
}

/**
 * Anggapan jumlah alat yang hidup di registry aturan, bukan di state: wastafel dan dapur dipakai
 * hitungan begitu kamar mandinya diketahui, tanpa pernah ditanya. Kalimatnya menyebutnya supaya
 * pengguna bisa membetulkan — dan angkanya dibaca dari registry supaya satu angka saja yang ada.
 *
 * Toilet umum (tempat ibadah, sekolah, klinik) tidak ikut: di sana wastafel dan dapur tetap nol
 * sampai disebut, jadi tidak ada angka yang dipakai dan tidak ada yang perlu disebut.
 */
function ruleFixtureAssumptions(state: RequirementState, locale: Locale): readonly string[] {
  if (state.useCase !== undefined) return [];
  const type = state.building.type.value;
  if (type === null || hasPublicToilets(type)) return [];
  const en = locale === 'en';
  const out: string[] = [];
  if (state.fixtures.basins.value === null && (state.fixtures.bathrooms.value ?? 0) > 0) {
    const perBathroom = applyAssumption('HOUSE_BASINS_PER_BATHROOM_1').value;
    out.push(
      en ? `${perBathroom} wash basin per bathroom` : `${perBathroom} wastafel per kamar mandi`,
    );
  }
  if (state.fixtures.kitchens.value === null) {
    const kitchens = applyAssumption('HOUSE_KITCHEN_1').value;
    out.push(en ? `${kitchens} kitchen` : `${kitchens} dapur`);
  }
  return out;
}

/** Anggapan rumah sebagai frasa ("1 kamar mandi per lantai", "air dari toren atap"). */
function assumedPhrase(
  path: RequirementFieldPath,
  value: unknown,
  locale: Locale,
  pumpAsked = false,
): string | null {
  const en = locale === 'en';
  switch (path) {
    case 'fixtures.bathrooms':
      return en
        ? `1 bathroom per floor (${String(value)} in total)`
        : `1 kamar mandi per lantai (${String(value)} kamar mandi)`;
    case 'water.source':
      // Pompanya yang ditanya: anggapannya berhenti di letak torennya, dan hitungannya yang
      // menjawab perlu-tidaknya pompa pendorong.
      if (pumpAsked) {
        return en
          ? 'water from a rooftop tank — whether a booster pump is needed comes out of the calculation'
          : 'air dari toren atap — perlu-tidaknya pompa pendorong keluar dari hitungannya';
      }
      return en
        ? 'water from a rooftop tank without a booster pump'
        : 'air dari toren atap tanpa pompa pendorong';
    case 'water.installationType':
      return en ? 'clean water only' : 'air bersih saja';
    default:
      return null;
  }
}

/**
 * Label nilai di tengah kalimat: huruf pertama kecil, singkatan tetap ("PDAM", bukan "pdam" —
 * review putaran 3, 3e).
 */
function inSentence(label: string): string {
  return /^[A-Z]{2}/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1);
}

/** "a, b, dan c" / "a dan b" — daftar dalam kalimat, bukan deretan koma. */
function joinList(items: readonly string[], locale: Locale): string {
  const and = locale === 'en' ? 'and' : 'dan';
  if (items.length <= 1) return items[0] ?? '';
  if (items.length === 2) return `${items[0]} ${and} ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, ${and} ${items.at(-1)}`;
}

/**
 * Kartu lanjutan atas state yang SUDAH di-merge — dipakai setelah ekstraksi maupun setelah
 * jawaban klarifikasi, supaya keduanya bermuara di keputusan yang sama:
 *
 *   - Policy 5: scope diputuskan dari kebutuhan nyata, bukan dari kata-kata pesan. Industri
 *     tidak sampai ke CTA analisis; air bersih dan pembuangan rumah dihitung.
 *   - Masih ada field inti kosong → kartu klarifikasi (maks. 4 pertanyaan).
 *   - Lengkap dan dalam cakupan → ajak lanjut ke analisis (Fase 6/7).
 */
export function followUpCard(
  merged: RequirementState,
  locale: Locale = DEFAULT_LOCALE,
): AssistantCard | null {
  if (merged.useCase?.kind === 'irrigation') return irrigationFollowUp(merged, locale);
  if (merged.useCase?.kind === 'technical') return technicalFollowUp(merged, locale);
  const scope = scopePolicy(
    {
      buildingType: merged.building.type.value,
      installationType: merged.water.installationType.value,
      floors: merged.building.floors.value,
      // Beban alat dari alat yang sudah tercatat: di atas kurva debit puncak, bangunannya ke
      // tim teknis — jadi yang muncul kartu penyerahan, bukan tombol yang gagal (P31-69).
      supplyLoadWsfu: supplyLoadWsfu({
        buildingType: merged.building.type.value,
        bathrooms: merged.fixtures.bathrooms.value,
        basins: merged.fixtures.basins.value,
        kitchens: merged.fixtures.kitchens.value,
        urinals: merged.fixtures.urinals?.value ?? null,
      }),
    },
    locale,
  );
  if (scope.kind === 'policy') return policyCard(scope, capturedFrom(merged, locale), locale);
  if (merged.missingInformation.length > 0) {
    const plan = planClarification(merged.missingInformation, locale);
    return plan ? { kind: 'clarification', questions: plan.questions } : null;
  }
  // Angka janggal (luas per kamar mandi, tanah lebih kecil dari bangunan) ditanya balik dulu.
  const outliers = pendingOutliers(merged);
  if (outliers.length > 0) {
    return { kind: 'clarification', questions: outlierQuestions(outliers, locale) };
  }
  return { kind: 'cta', action: 'ANALYZE' };
}

/**
 * Irigasi: masih ada yang kurang → kartu pertanyaan irigasi; lengkap → CTA "Susun
 * rekomendasi" — mesin irigasi (Kelompok E) menghitungnya, semua bertanda asumsi sampai
 * divalidasi (OQ-47). Handoff ke tim teknis tetap tersedia dari layar solusi.
 */
function irrigationFollowUp(state: RequirementState, locale: Locale): AssistantCard | null {
  if (!isIrrigationComplete(state)) {
    const questions = planIrrigationClarification(state, locale);
    return questions.length > 0 ? { kind: 'clarification', questions } : null;
  }
  return { kind: 'cta', action: 'ANALYZE' };
}

/**
 * Kasus teknis: masih ada parameter kritis kosong → kartu pertanyaan berpilihan (angka ditanya
 * di teks); lengkap → validasi teknis terstruktur sampai kalkulator kasusnya tersedia.
 */
/**
 * Pertanyaan yang masih bisa memperbaiki hitungan, sebagai kartu pilihan, di samping tombol Susun
 * rekomendasi — kasus yang sudah bisa dihitung tetap menawarkan kamar mandi, wastafel, tinggi, dan
 * tekanan (laporan pemilik 2026-10-09: pertanyaan dengan pilihan tidak pernah tampil karena
 * kasusnya sudah "lengkap"). `null` bila kasus belum lengkap (kartu itu sudah jadi tindak lanjut)
 * atau tidak ada pertanyaan berpilihan.
 */
export function technicalQuestionCard(
  state: RequirementState,
  locale: Locale,
): AssistantCard | null {
  // Rumah: ukuran, dapur, wastafel yang belum disebut — di samping tombol Susun rekomendasi.
  if (state.useCase === undefined) {
    if (followUpCard(state, locale)?.kind !== 'cta') return null;
    // Data inti yang baru dianggap ditanya lebih dulu — jawabannya menimpa anggapan.
    const assumedCore = CONFIRMABLE_CORE_FIELDS.filter(
      (path) =>
        (path === 'fixtures.bathrooms' ? state.fixtures.bathrooms : state.water.source).source ===
        'default_applied',
    );
    // Satu rencana per field: rencana gabungan dua field berbentuk satu pertanyaan saja.
    const confirm = assumedCore.flatMap(
      (path) => planClarification([path], locale)?.questions ?? [],
    );
    const refinements = houseRefinementQuestions(
      // Titik air tambahan yang disebut: beban lama = rumah yang disebut (P25-06), tidak ditanya lagi.
      (path) =>
        fieldValueKnown(state, path) ||
        (path === 'water.existingOutlets' && (state.water.addedOutlets?.value ?? null) !== null),
      locale,
      state.building.type.value,
      state.water.source.value,
      state.water.workType?.value ?? (state.water.replaceExisting?.value ? 'replace_all' : null),
      state.water.installationType.value,
    );
    const questions = [...confirm, ...refinements];
    return questions.length > 0 ? { kind: 'clarification', questions } : null;
  }
  if (state.useCase.kind !== 'technical' || !isCaseId(state.useCase.caseId)) return null;
  if (!isTechnicalComplete(state)) return null;
  if (caseProfile(state.useCase.caseId).calculatorStatus !== 'available') return null;
  const { card } = planTechnicalClarification(state, locale);
  return card.length > 0 ? { kind: 'clarification', questions: card } : null;
}

/**
 * Pertanyaan tambahan cukup sekali, di hitungan pertama (keputusan pemilik 2026-12-30: "tambah 1
 * kamar mandi" dibalas dengan pertanyaan wastafel dan keran yang sama lagi). `computedFrom` =
 * kebutuhan sebelum giliran ini bila solusinya sudah pernah dihitung: yang ditanya hanya hal yang
 * baru muncul karena ubahannya, misalnya kedalaman sumur setelah sumbernya diganti ke pompa.
 */
export function optionalQuestionCard(
  state: RequirementState,
  locale: Locale,
  computedFrom: RequirementState | null,
): AssistantCard | null {
  const card = technicalQuestionCard(state, locale);
  if (computedFrom === null || card?.kind !== 'clarification') return card;
  const before = technicalQuestionCard(computedFrom, locale);
  const offered = new Set(
    before?.kind === 'clarification' ? before.questions.map((question) => question.id) : [],
  );
  // Kasusnya berganti (rumah → kolam): semua pertanyaannya memang baru.
  if (caseKeyOf(state) !== caseKeyOf(computedFrom)) return card;
  const questions = card.questions.filter((question) => !offered.has(question.id));
  return questions.length > 0 ? { ...card, questions } : null;
}

function caseKeyOf(state: RequirementState): string {
  return state.useCase?.kind === 'technical' ? state.useCase.caseId : (state.useCase?.kind ?? '');
}

/**
 * Nilai kasus yang saling bertentangan (tinggi per lantai, kepadatan penghuni, tekanan di atas
 * batas zona) sebagai kalimat tanya — dari pagar engine, bukan dari teks pesan.
 */
export function technicalInputIssues(state: RequirementState, locale: Locale): readonly string[] {
  if (state.useCase?.kind !== 'technical' || !isCaseId(state.useCase.caseId)) return [];
  const values = Object.fromEntries(
    Object.entries(state.useCase.parameters).map(([key, p]) => [key, p.value]),
  );
  return caseInputIssues(state.useCase.caseId, values, state.useCase.assumptionOverrides ?? {}).map(
    (issue) => (locale === 'en' ? issue.messageEn : issue.message),
  );
}

function technicalFollowUp(state: RequirementState, locale: Locale): AssistantCard | null {
  if (state.useCase?.kind !== 'technical' || !isCaseId(state.useCase.caseId)) return null;
  const profile = caseProfile(state.useCase.caseId);
  // Kalkulatornya belum ada: menagih seluruh parameter lebih dulu hanya menunda kalimat yang sama,
  // dan untuk kolam renang 8 × 4 m yang terjadi di produksi 2026-11-02 justru ukurannya tercatat
  // sebagai ukuran bangunan lalu ditanya jumlah lantainya. Yang sudah disebut diteruskan sekarang.
  if (profile.calculatorStatus !== 'available') {
    return policyCard(
      caseWithoutCalculatorPolicy(
        caseProfileLabel(state.useCase.caseId, locale),
        caseProfileDescription(state.useCase.caseId, locale),
        locale,
      ),
      capturedFrom(state, locale),
      locale,
    );
  }
  if (!isTechnicalComplete(state)) {
    const { card } = planTechnicalClarification(state, locale);
    return card.length > 0 ? { kind: 'clarification', questions: card } : null;
  }
  return technicalInputIssues(state, locale).length > 0 ? null : { kind: 'cta', action: 'ANALYZE' };
}

/**
 * Kebutuhan yang sudah terkumpul, untuk dibawa ke kartu validasi teknis dan antrean tim
 * teknis — supaya pengguna tidak mengulang ceritanya dari nol. Bahasa pengguna, bukan path.
 */
export function capturedFrom(
  state: RequirementState,
  locale: Locale = DEFAULT_LOCALE,
): readonly KeyValue[] {
  const rows: KeyValue[] = [];
  const bathroomHasTap = hasPublicToilets(state.building.type.value);
  for (const [path, field] of fieldEntries(state)) {
    if (field.value !== null) {
      rows.push({
        label: requirementFieldLabel(path, locale),
        value: requirementValueLabel(path, field.value, locale, { bathroomHasTap }),
      });
    }
  }
  return [...rows, ...irrigationCaptured(state, locale), ...technicalCaptured(state, locale)];
}

/** Label bangunan untuk kalimat — mengikuti salinan laporan (`report-assembler.ts`). */
function buildingLabel(type: RequirementState['building']['type']['value']): string | null {
  switch (type) {
    case 'residential':
      return 'rumah tinggal';
    case 'boarding_house':
      return 'rumah kos';
    case 'light_commercial':
      return 'bangunan komersial ringan';
    case 'industrial':
      return 'bangunan industri';
    case 'place_of_worship':
      return 'tempat ibadah';
    case 'public_building':
      return 'sekolah atau klinik';
    default:
      return null;
  }
}

/**
 * Ekstraksi tanpa satu pun field terisi. Grup yang ada tetapi kosong (`building: {}`) dihitung
 * kosong juga — model sering mengembalikan kerangka skema tanpa isi.
 */
export function isEmptyExtraction(extraction: Extraction): boolean {
  return Object.values(extraction).every(
    (group) => group === undefined || Object.values(group).every((value) => value === undefined),
  );
}

/**
 * Gambar potongan instalasi untuk pertanyaan bentuk sistem pipa (P22-02): hanya bila solusinya
 * sudah dihitung dan masih berlaku — gambarnya dibentuk dari kebutuhan bergambar yang sama dengan
 * tab Denah, jadi tidak bisa bertentangan dengan angka di solusi.
 */
export function drawingCardFor(
  label: string | undefined,
  solution: ActiveSolution | null | undefined,
  /** Pertanyaan jumlah batang atas solusi sendiri juga dijawab daftar belanjanya (P31-41). */
  quantityOfOwnSolution = false,
): AssistantCard | null {
  const wantsLayout = label === 'system_layout_question' || quantityOfOwnSolution;
  if (!wantsLayout || !solution || solution.stale) return null;
  const needs = solution.recommendation.needs ?? [];
  return needs.length > 0 ? { kind: 'drawing', needs } : null;
}

export function endEvent(messageId: string): AssistantStreamEvent {
  // Usage nyata diisi pemanggil dari audit biaya; di ruas tanpa model ia nol.
  return { type: 'message.end', messageId, usage: { in: 0, out: 0, costUsd: 0 } };
}

/** Kartu asumsi dari state — dipakai pemanggil saat merender ringkasan. */
/** Anggapan kebutuhan sebagai asumsi rekomendasi. */
export function requirementAssumptionsOf(
  state: RequirementState,
  locale: Locale,
): readonly Assumption[] {
  return assumptionCardFor(state, locale).map((item) => ({
    text: item.reason,
    fieldPath: item.path,
    ...(item.ruleId !== undefined ? { ruleId: item.ruleId } : {}),
  }));
}

export function assumptionCardFor(state: RequirementState, locale: Locale = DEFAULT_LOCALE) {
  return assumptionCard(fieldEntries(state), locale);
}

/**
 * Edit inline ("Ubah" di panel kanan, "Perbaiki asumsi ini"). docs/CONTEXT_ENGINE.md §6.
 *
 * **Nol panggilan LLM**: nilainya sudah terstruktur, yang perlu hanya merge lalu
 * hitung ulang. Fungsi ini sengaja tidak menerima `AiService` — tidak ada yang bisa
 * dipanggil, sehingga jaminan "edit tidak memicu LLM" struktural.
 */
export function applyEdit(
  state: RequirementState,
  edits: ReadonlyArray<{
    path: Parameters<typeof mergeRequirement>[1][number]['path'];
    value: unknown;
  }>,
  now: string,
): { state: RequirementState; changed: boolean } {
  const result = mergeRequirement(
    state,
    edits.map((e) => ({ path: e.path, value: e.value, source: 'user_edited' as const })),
    now,
  );
  return { state: withCompleteness(result.state), changed: result.changed.length > 0 };
}

/** Maksud yang butuh penjelasan model, bukan sekadar daftar yang masih ditanya. */
const EXPLAINING_INTENTS: ReadonlySet<string> = new Set([
  'product_concept',
  'product_comparison',
  'product_spec',
  'product_range',
  'price_question',
  'use_question',
  'knowledge_question',
  'advice_request',
  'explanation_request',
  'system_layout_question',
  'company_question',
  'competitor_question',
  'out_of_scope',
]);

/**
 * Gedung di atas batas hitung rumah (> 4 lantai) dihitung sebagai gedung bertingkat — tangki
 * bawah, pompa transfer, zona tekanan, riser — bukan dihentikan di kartu "perlu tim teknis"
 * (keputusan pemilik 2026-10-09). Jumlah lantai dari parser nilai atau dari kebutuhan tercatat.
 */
function statedFloors(state: RequirementState, message: string): number | null {
  const said = extractTechnicalContext(message, 'multistorey_building_water').find(
    (f) => f.key === 'building_floors',
  )?.value;
  return typeof said === 'number' ? said : state.building.floors.value;
}

function tallBuildingCase(state: RequirementState, message: string): CaseId | null {
  const floors = statedFloors(state, message);
  return floors !== null && exceedsAutomaticFloors(floors) ? 'multistorey_building_water' : null;
}

/**
 * Kasus gedung bertingkat hanya berlaku DI ATAS batas hitung rumah (> 4 lantai, keputusan pemilik
 * 2026-10-09) — di bawahnya jalur bangunan biasa menghitungnya utuh. Katalog kasus kadang memberi
 * label gedung bertingkat untuk bangunan rendah: "i need pipes for a 3 storey office, 6 bathrooms
 * per floor" ditanya jumlah penghuni, luas per lantai, wastafel per lantai, dan tinggi bangunan —
 * tanpa tombol hitung — sedangkan kalimat Indonesia yang sama persis dihitung langsung (produksi
 * 2026-10-26). Kasus yang sudah BERJALAN tidak dibatalkan aturan ini.
 */
function lowRiseHint(useCase: CaseId | null, state: RequirementState, message: string): boolean {
  if (useCase !== 'multistorey_building_water') return false;
  if (state.useCase?.kind === 'technical' && state.useCase.caseId === useCase) return false;
  const floors = statedFloors(state, message);
  return floors !== null && !exceedsAutomaticFloors(floors);
}

/** Field kebutuhan rumah yang sudah disebut pengguna (nilai default/asumsi tidak dihitung). */
function fieldValueKnown(state: RequirementState, path: string): boolean {
  const [group, key] = path.split('.') as [string, string];
  const field = (
    state as unknown as Record<string, Record<string, { value: unknown; source?: string }>>
  )[group]?.[key];
  if (field === undefined || field.value === null || field.source === 'default_applied')
    return false;
  // Ukuran: yang dihitung adalah bangunan — ukuran tanah saja belum menjawab pertanyaannya.
  if (path === 'building.dimensions') {
    const d = field.value as Dimensions;
    return (
      (d.lengthM !== undefined && d.widthM !== undefined) ||
      d.areaM2 !== undefined ||
      d.floorAreaM2 !== undefined
    );
  }
  return true;
}
