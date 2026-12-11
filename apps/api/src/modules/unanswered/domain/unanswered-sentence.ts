/**
 * Kalimat yang tidak terjawab (P41-01, keputusan pemilik 2026-12-11).
 *
 * Sampai P41-01 kalimat pengguna yang gagal dijawab sengaja tidak disimpan — yang tercatat hanya
 * aspeknya. Akibatnya tim tahu BERAPA yang gagal, tetapi tidak pernah tahu APA yang ditanyakan,
 * dan topik yang paling sering gagal tidak bisa diperbaiki. Pemilik membalik aturan itu dengan
 * dua pagar yang mengikat kode di modul ini:
 *
 *  1. **Tanpa identitas.** Barisnya tidak punya id pengguna, id percakapan, sesi tamu, maupun IP.
 *     Bukan "tidak diisi": kolomnya tidak ada, jadi tidak ada yang bisa mengisinya belakangan.
 *  2. **Sembilan puluh hari.** Lewat itu barisnya dihapus, bukan diarsipkan.
 *
 * Yang dicatat: kalimatnya (setelah kontak diredaksi), di jalur mana ia berakhir, dan label yang
 * sudah dikenali pemahaman — supaya terlihat apakah ia gagal karena tidak dikenali atau karena
 * datanya memang belum ada.
 */

/**
 * Jalur tempat sebuah giliran berakhir tanpa jawaban. Kosakata tertutup: nilainya ditetapkan
 * kode di ujung jalurnya, tidak pernah ditebak dari teks balasan.
 */
export const UNANSWERED_REASONS = [
  /** Pertanyaan pengetahuan pipa tanpa acuan yang bisa dipegang. */
  'no_source',
  /** Dijawab dari pengetahuan, tetapi data resmi yang diminta belum ada. */
  'knowledge_gap',
  /** Produk yang disebut tidak ditemukan di katalog. */
  'not_in_catalog',
  /** Produknya ada, kolom spesifikasi yang ditanya kosong. */
  'spec_missing',
  /** Pertanyaan produk yang tidak menemukan produk maupun topik: dijawab daftar ragam umum. */
  'overview_fallback',
  /** Pertanyaan perusahaan yang bagiannya belum punya sumber. */
  'company_unknown',
  /** Maksudnya tidak terbaca: dijawab permintaan memperjelas atau ajakan bertanya. */
  'not_understood',
  /** Di luar urusan pipa dan instalasi air. */
  'out_of_scope',
  /** Diserahkan ke tim teknis karena di luar yang bisa dihitung di sini. */
  'technical_handoff',
  /** Giliran kehabisan waktu sebelum ada bacaan yang cukup. */
  'timed_out',
] as const;

export type UnansweredReason = (typeof UNANSWERED_REASONS)[number];

/** Batas panjang kalimat yang disimpan — cukup untuk satu pertanyaan, bukan untuk sebuah cerita. */
export const SENTENCE_MAX_LENGTH = 500;

/** Masa simpan paling lama. Konfigurasi boleh memendekkannya, tidak pernah memanjangkannya. */
export const RETENTION_MAX_DAYS = 90;

/** Satu giliran yang berakhir tanpa jawaban, seperti yang diserahkan jalur percakapan. */
export interface UnansweredTurn {
  /** Kalimat pengguna apa adanya; redaksi dan pemotongan dikerjakan pencatatnya. */
  readonly sentence: string;
  readonly reason: UnansweredReason;
  /** Label maksud dari pemahaman, bila ada yang dikenali. */
  readonly intent: string | null;
  /** Topik pengetahuan, aspek produk, atau topik perusahaan yang dikenali, bila ada. */
  readonly topic: string | null;
}

export const UNANSWERED_SENTENCE_RECORDER = Symbol('UNANSWERED_SENTENCE_RECORDER');

/**
 * Pencatat yang dipanggil jalur percakapan. Tidak mengembalikan apa pun dan tidak pernah
 * melempar: giliran pengguna tidak menunggu catatan ini, dan catatan yang gagal tidak sepadan
 * dengan menggagalkan jawaban.
 */
export interface UnansweredSentenceRecorder {
  record(turn: UnansweredTurn): void;
}

export const UNANSWERED_SENTENCE_REPOSITORY = Symbol('UNANSWERED_SENTENCE_REPOSITORY');

/** Baris tersimpan. Sengaja tanpa satu pun kolom yang menunjuk orang atau percakapan. */
export interface StoredSentence {
  readonly id: string;
  readonly sentence: string;
  readonly reason: UnansweredReason;
  readonly intent: string | null;
  readonly topic: string | null;
  /** Presisi hari (`YYYY-MM-DD`, UTC): jam kejadian tidak dibutuhkan dan tidak disimpan. */
  readonly occurredOn: string;
  /** Hari kelompoknya ditandai sudah ditangani; `null` selama belum. */
  readonly handledOn: string | null;
}

export interface UnansweredSentenceRepository {
  insert(row: Omit<StoredSentence, 'handledOn'>): Promise<void>;
  /** Baris sejak `fromDay` (termasuk), terbaru dulu, paling banyak `limit`. */
  listSince(fromDay: string, handled: boolean, limit: number): Promise<readonly StoredSentence[]>;
  /** Menandai (atau membuka lagi) baris yang disebut; id yang tidak dikenal diabaikan. */
  setHandled(ids: readonly string[], handledOn: string | null): Promise<number>;
  /** Menghapus baris yang terjadi sebelum `beforeDay`; mengembalikan jumlah yang terhapus. */
  deleteBefore(beforeDay: string): Promise<number>;
  /** Seluruh kalimat yang masih tersimpan — untuk merapikan cache vektornya setelah penghapusan. */
  listSentences(): Promise<readonly string[]>;
}

const DAY_MS = 86_400_000;

export function dayOf(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Hari pertama yang masih di dalam jendela `days` hari, dihitung mundur dari `now`. */
export function windowStart(now: Date, days: number): string {
  return dayOf(new Date(now.getTime() - (days - 1) * DAY_MS));
}

/** Baris yang terjadi sebelum hari ini sudah melewati masa simpannya. */
export function retentionCutoff(now: Date, retentionDays: number): string {
  const days = Math.min(Math.max(1, retentionDays), RETENTION_MAX_DAYS);
  return dayOf(new Date(now.getTime() - days * DAY_MS));
}
