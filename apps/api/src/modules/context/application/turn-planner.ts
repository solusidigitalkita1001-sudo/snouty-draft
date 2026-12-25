/**
 * Perencana giliran (P16-29): model membaca percakapan lalu MEMILIH TINDAKAN dari daftar tertutup;
 * kode yang menjalankan tindakan itu atas katalog dan state. Model tidak pernah menulis fakta di
 * sini — keluarannya hanya `{action, family, type, extreme}`, divalidasi skema dan dicocokkan ke
 * keluarga katalog yang benar-benar ada.
 *
 * Mengapa: pencocokan contoh mengenali kalimat yang BERDIRI SENDIRI, tetapi lanjutan yang maknanya
 * bergantung pada konteks ("kalau yang pvc?" setelah jenis HDPE, "paling kecil berapa?", "luasnya
 * ngaruh ga?") sering salah jalur — uji pemilik 2026-10-09: 7 dari 13 meleset. Membaca konteks
 * adalah tugas model (aturan proyek: pemahaman bahasa adalah tugas model).
 *
 * Gagal, lambat, atau keluaran tidak sah → `null`, dan giliran berjalan lewat router lama.
 */
import { z } from 'zod';
import type { ConversationSubject, Locale } from '@snouty/shared-types';
import { parseSize } from '../domain/size-parser.js';
import type { ReplyCapableAi, ReplyTurn } from './reply-writer.js';
import type { MessageUnderstanding } from '../../understanding/application/message-understanding.js';

export const TURN_ACTIONS = [
  'product_types',
  'product_sizes',
  'product_overview',
  'product_question',
  'requirement',
  'case_question',
  'company',
  'chat',
] as const;
export type TurnAction = (typeof TURN_ACTIONS)[number];

const PlanSchema = z.object({
  action: z.enum(TURN_ACTIONS),
  family: z.string().trim().min(1).max(60).nullable().optional(),
  type: z.string().trim().min(1).max(80).nullable().optional(),
  extreme: z.enum(['smallest', 'largest']).nullable().optional(),
});

export interface TurnPlan {
  readonly action: TurnAction;
  /** Keluarga katalog yang SUDAH dicocokkan ke nama keluarga sebenarnya; `null` bila tidak ada. */
  readonly family: string | null;
  readonly type: string | null;
  readonly extreme: 'smallest' | 'largest' | null;
}

/** Turn terakhir yang dikirim ke model; jawaban panjang dipotong — cukup untuk konteks. */
const MAX_TURNS = 4;
const MAX_TURN_CHARS = 200;

const SYSTEM_PROMPT = [
  // Ringkas dengan sengaja: setiap token prompt ±25 ms di CPU server, tanpa cache (2026-10-09).
  'Pilih SATU tindakan untuk pesan terakhir pengguna aplikasi pipa Pralon. Jangan menjawabnya.',
  'product_types: jenis/tipe dalam satu keluarga ("HDPE ada tipe apa", "kalau yang pvc?").',
  'product_sizes: ukuran dalam keluarga/jenis; extreme=smallest/largest bila ditanya terkecil/terbesar.',
  'product_overview: ragam produk Pralon umum. product_question: spesifikasi/konsep produk lain.',
  'requirement: memberi/mengubah data bangunan. case_question: perhitungan, solusi, pengaruh suatu data, siapa yang menghitung, langkah berikutnya.',
  'company: perusahaan PT Pralon. chat: sapaan, siapa SNOUTY, terima kasih, keluhan, di luar pipa.',
  'family = nama persis dari DAFTAR KELUARGA atau null; rujukan ke percakapan sebelumnya memakai keluarga itu.',
  'JSON: {"action":"...","family":...,"type":...,"extreme":...}',
].join('\n');

export function buildPlannerMessage(input: {
  readonly message: string;
  readonly recentTurns: readonly ReplyTurn[];
  readonly families: readonly string[];
  readonly subject: string | null;
}): string {
  const parts = [`DAFTAR KELUARGA: ${input.families.join(', ')}`];
  if (input.subject) parts.push(`TOPIK AKTIF: ${input.subject}`);
  const turns = input.recentTurns.slice(-MAX_TURNS);
  if (turns.length > 0) {
    parts.push('PERCAKAPAN (tertua dulu):');
    for (const t of turns) {
      const text = t.text.replace(/\s+/g, ' ').slice(0, MAX_TURN_CHARS);
      parts.push(`${t.role === 'user' ? 'Pengguna' : 'SNOUTY'}: ${text}`);
    }
  }
  parts.push(`PESAN TERAKHIR PENGGUNA: ${input.message}`);
  return parts.join('\n');
}

/** Nama keluarga dari model → nama keluarga katalog yang ada (tanpa beda huruf/spasi). */
export function resolveFamily(
  proposed: string | null | undefined,
  families: readonly string[],
): string | null {
  if (!proposed) return null;
  const norm = (s: string) => s.toUpperCase().replace(/\s+/g, ' ').trim();
  const target = norm(proposed);
  return families.find((f) => norm(f) === target) ?? null;
}

/** Keluaran model → rencana sah; `null` bila tidak lolos skema. */
export function parsePlan(raw: unknown, families: readonly string[]): TurnPlan | null {
  const parsed = PlanSchema.safeParse(raw);
  if (!parsed.success) return null;
  return {
    action: parsed.data.action,
    family: resolveFamily(parsed.data.family, families),
    type: parsed.data.type ?? null,
    extreme: parsed.data.extreme ?? null,
  };
}

/**
 * Intent yang maknanya utuh tanpa konteks percakapan — bila dikenali YAKIN dari contoh, perencana
 * dilewati (±10 s di CPU server). Lanjutan ("kalau yang…", "paling kecil…") tidak termasuk.
 */
const STANDALONE: ReadonlySet<string> = new Set([
  'company_question',
  // "lu bisa ngitung ga sih" tidak perlu konteks: jawabannya apa yang dikerjakan di sini, dan
  // lewat perencana pertanyaan itu memakan 38,6 detik lalu dijawab prosa model (produksi 2026-10-26).
  'capability_question',
  'price_question',
  'competitor_question',
  'requirement_building',
  'requirement_irrigation',
  'requirement_technical',
  'product_range',
]);
export const CONFIDENT_SCORE = 0.85;

export function isConfidentStandalone(u: MessageUnderstanding): boolean {
  const intent = u.intent;
  if (intent === null) return false;
  // Harga dijawab satu kalimat bersumber dalam keadaan apa pun (kebijakan OQ-03), jadi tidak ada
  // yang bisa direncanakan: labelnya saja cukup, tanpa menunggu lantai 0,85. "berapa duit
  // totalnya" berhenti di 0,790 — cukup untuk diputuskan katalog pemahaman, tidak cukup untuk
  // melewati perencana, dan akibatnya 44 detik lalu balasan karangan model yang menjanjikan
  // estimasi biaya (produksi 2026-10-26).
  if (intent.label === 'price_question') return true;
  if (intent.score < CONFIDENT_SCORE) return false;
  if (STANDALONE.has(intent.label)) return true;
  // Ubahan kebutuhan yang menyebut bendanya ("tambah satu kamar mandi") juga utuh.
  return intent.label === 'requirement_mutation' && u.mentionsRequirement;
}

/**
 * Lanjutan produk yang isinya sudah TERSTRUKTUR: ada subjek produk aktif, dan pesan membawa aspek
 * produk dengan ukuran yang terbaca parser ("what pressure class for 110 mm?", "kalau yang 3 inch
 * ada?") atau hanya menyebut jenis fitting baru atas subjek itu ("and a tee in the same size?").
 * Kode sudah tahu apa yang dicari di katalog; perencana model (±10 s) membacanya sebagai data
 * bangunan atau obrolan lalu jawabannya dikarang (audit campuran 2026-10-20).
 */
export function isStructuredProductFollowUp(
  u: MessageUnderstanding,
  subject: ConversationSubject | undefined,
  message: string,
  isFittingFamily: (family: string) => boolean,
): boolean {
  if (subject?.kind !== 'product' || u.mentionsRequirement) return false;
  if (u.productAspect !== null && parseSize(message) !== null) return true;
  // Aspek produk yang dikenali dengan yakin atas subjek produk aktif ("what sizes do you have in
  // that class?", skor 1,000) tidak perlu ukuran di pesannya: ruas produk membaca aspeknya dari
  // contoh dan produknya dari subjek. Lewat perencana pertanyaan itu 12,5 detik, dan rencananya
  // "ragam produk" — dijawab ikhtisar seluruh katalog (produksi 2026-11-02).
  if (u.productAspect !== null && (u.intent?.score ?? 0) >= CONFIDENT_SCORE) return true;
  return u.families.length > 0 && u.families.every(isFittingFamily);
}

/**
 * Aspek produk yang dikenali YAKIN sementara keluarga katalognya sudah disebut pengguna sendiri di
 * percakapan ini ("ukurannya ada apa aja?" sesudah "apa bedanya pvc aw sama pvc d?"): ruas produk
 * membacanya dari katalog, keluarganya dari kosakata — pencocokan nama, bukan tebakan. Lewat
 * perencana pertanyaan itu 4–12 detik dan keluarganya ditebak model: di produksi 2026-11-02
 * jawabannya ukuran PVC SNI Kelas B, kelas yang tidak pernah disebut siapa pun.
 */
export function aspectOfSpokenFamily(
  u: MessageUnderstanding,
  spokenFamilies: readonly string[],
): boolean {
  if (u.mentionsRequirement || u.productAspect === null) return false;
  return (u.intent?.score ?? 0) >= CONFIDENT_SCORE && spokenFamilies.length > 0;
}

/**
 * Pesan yang menyebut SENDIRI keluarga produk katalognya ("fitting elbow 90 derajat buat uPVC
 * 3/4"") sudah membawa apa yang dicari: keluarganya dari kosakata — pencocokan nama, bukan
 * tebakan model — dan ukurannya dari parser nilai. Ruas pertanyaan produk menjawabnya dari
 * katalog, jadi perencana hanya menambah waktu: di produksi 2026-10-26 pertanyaan itu memakan
 * 10,6 detik, 10,2 detik di antaranya menunggu perencana.
 *
 * Pesan yang juga menyebut kebutuhan ("pipa buat rumah 2 lantai") tidak termasuk — itu jalur
 * kebutuhan, dan presedensinya sudah diputuskan di tempat lain.
 */
export function namesCatalogFamily(
  u: MessageUnderstanding,
  isCatalogFamily: (family: string) => boolean,
): boolean {
  return !u.mentionsRequirement && u.families.some(isCatalogFamily);
}

/**
 * Pertanyaan atas solusi yang BELUM ada (atau sudah usang) pada kasus yang kebutuhannya sudah
 * tercatat: jawabannya teks tetap yang menyebut data yang masih ditunggu. Tidak ada yang bisa
 * direncanakan — di produksi 2026-11-02 "jadi pipa utamanya berapa?" pada kasus masjid memakai
 * 10,7 detik di perencana untuk sampai ke kalimat tetap itu.
 */
export function asksBeforeSolution(
  u: MessageUnderstanding,
  hasCase: boolean,
  hasFreshSolution: boolean,
): boolean {
  if (!hasCase || hasFreshSolution) return false;
  if (u.intent !== null && ABOUT_OWN_CASE.has(u.intent.label) && u.intent.score >= CONFIDENT_SCORE)
    return true;
  const ranked = u.intentRanking.slice(0, 2);
  const top = ranked[0];
  if (top === undefined || !ABOUT_OWN_CASE.has(top.label)) return false;
  // Yang ditanya ALASAN ukurannya ("kenapa pipanya segitu?", 0,782): tanpa hitungan tidak ada
  // alasan yang bisa disebut. Produksi 2026-12-25: 26 detik lalu ikhtisar seluruh katalog.
  if (u.reasonRequest === 'reason' && u.families.length === 0) return true;
  // Dua label teratas sama-sama tentang kasus pengguna sendiri ("jadi pipa utamanya berapa?":
  // bentuk sistem 0,836 lalu minta penjelasan 0,809): yang diperdebatkan hanya bentuk
  // pertanyaannya, bukan apakah ia tentang kasusnya.
  return (
    ranked.length === 2 && ranked.every((r) => ABOUT_OWN_CASE.has(r.label)) && top.score >= 0.65
  );
}
const ABOUT_OWN_CASE: ReadonlySet<string> = new Set([
  'explanation_request',
  'system_layout_question',
]);

/**
 * Label yang jawabannya TEKS TETAP: sapaan, terima kasih, pamit, keluhan, di luar topik, dan
 * pertanyaan kemampuan. Tidak ada yang bisa direncanakan — tidak ada keluarga produk yang dicari
 * dan tidak ada kasus yang dihitung. Di produksi 2026-10-26 "nanya nih" melewati perencana
 * (8,7 detik) lalu dijawab model: "Nah, ini dia pertanyaan yang ada di kartu bawah tentang
 * kebutuhan perencanaan pipa Anda." — kalimat yang tidak berarti apa pun.
 */
const FIXED_ANSWER: ReadonlySet<string> = new Set([
  'greeting',
  'thanks',
  'ack',
  'bye',
  'complaint',
  'question_opener',
  'confused',
  'out_of_scope',
  'capability_question',
  // Penawaran, stok, pengiriman, garansi, cara pesan: jawabannya kalimat tetap plus kartu ke tim
  // sales — tidak ada keluarga produk yang dicari dan tidak ada kasus yang dihitung. Di produksi
  // 2026-11-02 "minimal order berapa?" lewat perencana (9 detik) lalu ditulis model (15 detik),
  // dan yang keluar penjelasan ukuran pipa air bersih — tanpa sepatah kata soal pesanan (P32-55).
  'commercial_question',
  'where_to_buy',
  'identity_question',
  'human_contact',
]);

export function hasFixedAnswer(u: MessageUnderstanding): boolean {
  return u.intent !== null && FIXED_ANSWER.has(u.intent.label);
}

export class TurnPlanner {
  constructor(
    private readonly ai: ReplyCapableAi,
    private readonly timeoutMs: number,
  ) {}

  async plan(input: {
    readonly message: string;
    readonly recentTurns: readonly ReplyTurn[];
    readonly families: readonly string[];
    readonly subject: string | null;
    readonly locale: Locale;
  }): Promise<TurnPlan | null> {
    try {
      const raw = await this.ai.writeProse({
        systemPrompt: SYSTEM_PROMPT,
        userMessage: buildPlannerMessage(input),
        timeoutMs: this.timeoutMs,
        task: 'turn_planning',
      });
      return parsePlan(raw, input.families);
    } catch {
      return null;
    }
  }
}
