/**
 * Kapan sebuah jawaban ditemani video Pralon, dan video topik apa. docs/VIDEO_RECOMMENDATION.md §1.
 *
 * Aturan di sini adalah aturan atas LABEL pemahaman (intent, aspek produk, topik pengetahuan) —
 * tiga tabel dari enum ke topik video. Tidak ada kalimat pengguna yang dibaca: apakah sebuah pesan
 * menanyakan cara memasang adalah keputusan penyandi dan contoh di `data/understanding`, bukan
 * daftar frasa di berkas ini (aturan proyek 2026-10-07).
 *
 * Tabelnya `Record` atas seluruh enum, bukan `Partial`: label baru tidak bisa ditambahkan tanpa
 * seseorang memutuskan apakah jawabannya boleh ditemani video.
 */
import type {
  AssistantCard,
  AssistantStreamEvent,
  ConversationSubject,
  VideoCardItem,
  VideoTopic,
} from '@snouty/shared-types';
import type { MessageUnderstanding } from '../../understanding/application/message-understanding.js';
import type {
  FineIntent,
  KnowledgeTopicLabel,
  ProductAspectLabel,
} from '../../understanding/domain/labels.js';
import type { VideoRequest } from '../../social-video/application/video-recommendation.service.js';
import type { VideoAsk } from '../../social-video/domain/video-match.js';

/** Yang dibutuhkan giliran chat dari rekomendasi video — satu pertanyaan, nol atau beberapa kartu. */
export interface VideoRecommender {
  recommend(request: VideoRequest): Promise<readonly VideoCardItem[]>;
}

/**
 * `BY_SUBJECT`: intentnya sendiri tidak mengatakan video macam apa yang pas ("pertanyaan
 * pengetahuan" bisa tentang cara menyambung maupun tentang bahan) — topiknya harus datang dari
 * topik pengetahuan atau aspek produk yang dikenali, dan tanpa itu tidak ada video.
 */
const BY_SUBJECT = 'by_subject';

/**
 * `null` = jawaban untuk intent ini tidak pernah ditemani video: sapaan dan basa-basi, urusan
 * perusahaan/pesaing/harga/komersial, giliran kebutuhan (yang dihitung, bukan dijelaskan), dan
 * lanjutan yang hanya mengubah bentuk jawaban sebelumnya.
 */
const VIDEO_FOR_INTENT: Readonly<Record<FineIntent, VideoTopic | typeof BY_SUBJECT | null>> = {
  greeting: null,
  thanks: null,
  ack: null,
  bye: null,
  complaint: null,
  question_opener: null,
  confused: null,
  out_of_scope: null,
  capability_question: null,
  company_question: null,
  competitor_question: null,
  product_concept: 'product',
  product_comparison: 'product',
  product_spec: 'product',
  product_range: 'product',
  price_question: null,
  commercial_question: null,
  where_to_buy: null,
  identity_question: null,
  human_contact: null,
  use_question: 'usage',
  knowledge_question: BY_SUBJECT,
  advice_request: 'product',
  requirement_building: null,
  requirement_irrigation: null,
  requirement_technical: null,
  requirement_mutation: null,
  clarification_answer: null,
  explanation_request: null,
  // Tanpa kasus yang tercatat, pertanyaan bentuk sistem yang punya topik bersumber ("nyambungnya
  // gimana?") dijawab dari pengetahuan — topiknya yang menentukan videonya.
  system_layout_question: BY_SUBJECT,
  follow_up_continue: null,
  follow_up_more: null,
  follow_up_brief: null,
  follow_up_reference: null,
  follow_up_choice: null,
  follow_up_reformat: null,
};

const VIDEO_FOR_ASPECT: Readonly<Record<ProductAspectLabel, VideoTopic>> = {
  sizes: 'product',
  size_availability: 'product',
  compatible_fittings: 'product',
  material: 'product',
  standard: 'product',
  pressure_class: 'product',
  rod_length: 'product',
  joint_type: 'installation',
  application: 'usage',
  dimensions: 'product',
};

/**
 * `null` = topik ini menutup rekomendasi video untuk pesannya: yang dibahas bukan produk Pralon
 * (bahan di luar katalog, pompa, pipa casing), di luar cakupan (proteksi kebakaran, air laut),
 * atau dijawab dari hitungan kasus pengguna sendiri.
 */
const VIDEO_FOR_KNOWLEDGE_TOPIC: Readonly<Record<KnowledgeTopicLabel, VideoTopic | null>> = {
  fitting: 'product',
  upvc: 'product',
  'istilah dimensi': 'product',
  'sambungan lem': 'installation',
  'sambungan rubber ring': 'installation',
  'jenis fitting': 'product',
  penyimpanan: 'usage',
  'perawatan dan gangguan': 'usage',
  'proses produksi': 'product',
  'uji mutu': 'product',
  penimbunan: 'installation',
  'uji tekanan lapangan': 'installation',
  'air panas': 'usage',
  'kelas pvc': 'product',
  'pipa tanam': 'installation',
  'bertekanan vs gravitasi': 'product',
  'kaku vs lentur': 'product',
  'vp vu': 'product',
  'injection fitting': 'product',
  'pipa jacking': 'product',
  conduit: 'product',
  'pipa gas': 'product',
  'ketahanan kimia': 'usage',
  'umur pakai': 'usage',
  'solvent cement': 'installation',
  'ukuran inci': 'product',
  'panjang batang': 'product',
  'jumlah batang': null,
  'tekanan kerja': 'product',
  pippo: 'product',
  sni: 'product',
  'jenis ujung': 'product',
  'kesalahan umum': 'installation',
  'sambungan rumah': 'installation',
  aplikasi: 'usage',
  'fungsi vs bahan': 'product',
  'bahan di luar katalog': null,
  pompa: null,
  'ukuran toren': null,
  'jenis pipa baru': 'product',
  'sambungan hdpe': 'installation',
  'sambungan transisi': 'installation',
  'standar pralon': 'product',
  'pipa pembuangan': 'product',
  'air minum': 'usage',
  'sinar matahari': 'usage',
  'memotong pipa': 'installation',
  'membersihkan pipa': 'usage',
  'perbaikan bocor': 'installation',
  'warna pipa': 'product',
  'pipa dicor': 'installation',
  'pukulan air': 'usage',
  'kemiringan buangan': 'installation',
  'intensitas hujan': null,
  'bau saluran': 'usage',
  'pipa lama cukup': null,
  'belokan pipa': 'product',
  'tee atau y': 'product',
  'udara tekan': null,
  'pipa untuk rangka': 'usage',
  'lem pengganti': 'usage',
  'waktu kering lem': 'installation',
  'tambal sementara': 'installation',
  'air keruh': null,
  'air mati nyala': null,
  'jarak septic tank': null,
  'wc mampet': 'usage',
  'keaslian produk': 'usage',
  'sambung pipa lama': 'installation',
  'tinggi toren': null,
  'pralon vs paralon': 'product',
  'jarak klem': null,
  'pipa melendut': null,
  'membengkokkan pipa': null,
  'jenis katup': null,
  'sambungan drat': null,
  'seal tape': null,
  'lem atau karet': null,
  'saluran lambat': null,
  'sprinkler taman': null,
  'tampung air hujan': null,
  'perlu toren': null,
  'ukuran cabang': null,
  rab: null,
  'katalog pdf': null,
  'kerja sama pralon': null,
  'jam kantor': null,
  'privasi data': null,
  'tanggung jawab hitungan': null,
  'pipa transparan': null,
  'alasan pilih pralon': null,
  'alat pasang pipa': null,
  'pasang sendiri': null,
  'urutan pemasangan': null,
  'air panas lama': null,
  'ukuran lebih kecil': null,
  'kebutuhan lem': null,
  'cari tukang': null,
  'pipa kesumbat semen': null,
  'bak kontrol': null,
  'pipa kena api': null,
  'keran netes': null,
  'sch 40': null,
  'ventilasi wc': null,
  'pipa pecah': null,
  'mengecat pipa': null,
  'ukuran pipa wc': null,
  'tutup pipa': null,
  'pipa pdam': null,
  bahasa: null,
  'kandang ternak': null,
  'laporan dan akun': null,
  'lupa password': null,
  'tagihan air naik': null,
  'kamar mandi rembes': null,
  'pvc atau hdpe lebih murah': null,
  'pipa freon': null,
  tkdn: null,
  'referensi proyek': null,
  'pvc vs besi': null,
  'air pdam kecil': null,
  'sumur kering': null,
  'lumut di pipa': null,
  'jarak air bersih dan kotor': null,
  'pompa nyala terus': null,
  'sumur resapan': null,
  'kloset ke septic tank': null,
  'septic tank ke resapan': null,
  'pipa bekas': null,
  'pipa kolam ikan': null,
  'air toren panas': null,
  'lama pemasangan': null,
  'pipa talang': null,
  'membongkar sambungan': null,
  'dua toren': null,
  'letak meteran': null,
  'sok dan nepel': null,
  'kloset goyang': null,
  'air cucian ke got': null,
  'cara mengukur pipa': null,
  'stop kran macet': null,
  'pipa membeku': null,
  'keamanan lem': null,
  'air bau besi': null,
  'clean out dan floor drain': null,
  'belanja kamar mandi': null,
  'nambah keran': null,
  'lem di pipa basah': null,
  'tanah miring': null,
  'rumus hitungan': null,
  'pipa akuarium': null,
  'pipa got': null,
  'shower air panas dingin': null,
  'air bau kaporit': null,
  'toren luber': null,
  'pipa bunyi panas': null,
  'pipa hitam': null,
  'bocor di bawah lantai': null,
  'kemiringan salah pasang': null,
  'toren tambah lantai': null,
  'tutup toren': null,
  'video tutorial': 'installation',
  'letak stop kran': null,
  'sedot septic tank': null,
  'saringan air': null,
  'sni vs jis': 'product',
  'pipa rumah': 'product',
  'pipa casing': null,
  subduct: 'product',
  'proteksi kebakaran': null,
  'air laut': null,
  'grease trap': null,
  'buangan ac': null,
  'tekanan rendah': null,
  'ukuran lebih besar': null,
  'toren dan keran': null,
};

/**
 * Topik video yang pas untuk sebuah pesan; kosong berarti jawabannya tidak ditemani video.
 * Presedensi: topik pengetahuan (paling spesifik) → aspek produk → intent.
 */
export function wantedVideoTopics(u: MessageUnderstanding): readonly VideoTopic[] {
  const byIntent = u.intent === null ? BY_SUBJECT : VIDEO_FOR_INTENT[u.intent.label];
  if (byIntent === null) return [];

  if (u.knowledgeTopics.length > 0) {
    const topics = u.knowledgeTopics.map((topic) => VIDEO_FOR_KNOWLEDGE_TOPIC[topic]);
    if (topics.includes(null)) return [];
    return [...new Set(topics as VideoTopic[])];
  }
  if (u.productAspect !== null) return [VIDEO_FOR_ASPECT[u.productAspect]];
  return byIntent === BY_SUBJECT ? [] : [byIntent];
}

/** Kartu yang menandai jawaban ini penolakan, serah-terima, atau pertanyaan balik — bukan jawaban. */
const NOT_AN_ANSWER: ReadonlySet<AssistantCard['kind']> = new Set([
  'unsupported',
  'cta',
  'clarification',
  'criteria',
]);

export interface VideoOfferInput {
  readonly understanding: MessageUnderstanding;
  /** Jawaban yang sudah disusun — videonya menemani jawaban, tidak pernah menggantikannya. */
  readonly events: readonly AssistantStreamEvent[];
  /** Subjek percakapan setelah jawaban ini; keluarganya dipakai bila pesan tidak menyebut produk. */
  readonly subject: ConversationSubject | null | undefined;
  /** Keluarga katalog yang dijawab (nama dari katalog), bila jalurnya mengetahuinya. */
  readonly answeredFamilies?: readonly string[];
  readonly isCatalogFamily: (family: string) => boolean;
  /** Video yang sudah ditawarkan di percakapan ini. */
  readonly shown: readonly string[];
}

/**
 * Pertanyaan ke pustaka video untuk giliran ini, atau `null` bila giliran ini tidak ditemani
 * video — pagar eksekusi selektif: tanpa `VideoAsk`, pustaka dan penyandi tidak disentuh.
 */
export function videoAskFor(input: VideoOfferInput): VideoAsk | null {
  const u = input.understanding;
  // Pesaing, dan fluida/sistem di luar cakupan: jawabannya batas atau serah-terima ke tim teknis.
  if (u.mentionsCompetitor || u.mentionsOutOfScopeFluid || u.mentionsOutOfScopeSystem) return null;

  const cards = input.events.flatMap((event) => (event.type === 'card' ? [event.card] : []));
  if (cards.some((card) => NOT_AN_ANSWER.has(card.kind))) return null;
  const answered = input.events.some((event) => event.type === 'token' && event.text.trim() !== '');
  if (!answered) return null;

  const topics = wantedVideoTopics(u);
  if (topics.length === 0) return null;

  const named = [
    ...u.families.filter((family) => input.isCatalogFamily(family)),
    ...(input.answeredFamilies ?? []),
  ];
  const subject = input.subject;
  const families =
    named.length > 0
      ? named
      : subject && (subject.kind === 'product' || subject.kind === 'material')
        ? // Entitas subjek gabungan ("pvc aw dan hdpe") ditulis kode (`productQueryOf`), bukan pengguna.
          subject.entity.split(' dan ')
        : [];
  return { topics, families: [...new Set(families)], shown: input.shown };
}

/** Kartu video disisipkan sebelum `message.end` — bagian dari jawaban, bukan event susulan. */
export function withVideoCard(
  events: readonly AssistantStreamEvent[],
  videos: readonly VideoCardItem[],
): readonly AssistantStreamEvent[] {
  if (videos.length === 0) return events;
  const card: AssistantStreamEvent = { type: 'card', card: { kind: 'video', videos } };
  const end = events.findLastIndex((event) => event.type === 'message.end');
  return end === -1 ? [...events, card] : [...events.slice(0, end), card, ...events.slice(end)];
}

/** ID video yang sudah pernah ditawarkan di percakapan, dari kartu yang tersimpan. */
export function shownVideoIds(
  messages: readonly { readonly cards: readonly AssistantCard[] }[],
): readonly string[] {
  return messages.flatMap((message) =>
    (message.cards ?? []).flatMap((card) =>
      card.kind === 'video' ? card.videos.map((video) => video.id) : [],
    ),
  );
}
