/**
 * Kalimat tak terjawab (P41-01): mencatat, mengelompokkan untuk layar back-office, menandai
 * kelompok yang sudah ditangani, dan menghapus yang lewat masa simpan.
 *
 * Vektor kalimat TIDAK disimpan di basis data. Polanya sama dengan contoh pemahaman
 * (`understanding/infrastructure/file-vector.cache.ts`): cache berkas berkunci teks, yang bila
 * hilang hanya berarti menyandikan ulang. Penyandian dikerjakan di latar — satu kalimat ±0,3
 * detik di CPU server, jadi layar tidak pernah menunggu ratusan kalimat disandikan — dan vektor
 * milik kalimat yang sudah dihapus ikut dibuang pada perawatan berikutnya.
 */
import type { Logger } from 'pino';
import type { TextEncoder } from '../../ai/domain/text-encoder.port.js';
import type { VectorCache } from '../../understanding/infrastructure/file-vector.cache.js';
import { isCheckTraffic } from '../../../shared/http/check-traffic.js';
import { ulid } from '../../../shared/ulid.js';
import { redactContact, sentenceForStorage } from '../domain/contact-redaction.js';
import { groupSentences, type SentenceGroup } from '../domain/sentence-groups.js';
import {
  dayOf,
  retentionCutoff,
  windowStart,
  type StoredSentence,
  type UnansweredReason,
  type UnansweredSentenceRecorder,
  type UnansweredSentenceRepository,
  type UnansweredTurn,
} from '../domain/unanswered-sentence.js';

/** Baris terbanyak yang dikelompokkan sekali buka: di atas itu perbandingannya terasa di layar. */
const REPORT_LIMIT = 1500;
/** Kalimat yang boleh disandikan saat layar dibuka; sisanya menunggu perawatan berkala. */
const ENCODE_ON_READ = 16;
/** Kalimat yang disandikan per putaran perawatan: ±4.000 kalimat sehari, jauh di atas yang masuk. */
const ENCODE_PER_PASS = 40;
/**
 * Penyandi yang sama melayani pemahaman pesan pengguna, dan ia mengerjakan permintaan satu per
 * satu. Kalimat disandikan dalam potongan kecil supaya giliran pengguna yang datang di tengah
 * perawatan menunggu paling lama satu potongan (±3 detik), bukan seluruh putarannya.
 */
const ENCODE_CHUNK = 8;

export type UnansweredView = 'open' | 'handled';

export interface UnansweredReport {
  readonly days: number;
  readonly fromDay: string;
  readonly view: UnansweredView;
  /** Jumlah kalimat di jendela ini (setelah batas baris). */
  readonly total: number;
  /** Ada lebih banyak kalimat daripada yang dikelompokkan — yang tampil adalah yang terbaru. */
  readonly truncated: boolean;
  readonly reasons: readonly { readonly reason: UnansweredReason; readonly count: number }[];
  readonly groups: readonly SentenceGroup[];
}

export interface UnansweredConfig {
  readonly retentionDays: number;
}

export interface MaintenanceResult {
  readonly purged: number;
  readonly encoded: number;
}

export class UnansweredService implements UnansweredSentenceRecorder {
  private cache: VectorCache | null;
  /** Antrean kerja vektor: cache berkasnya satu, dan dua penulis bersamaan saling menimpa. */
  private vectorWork: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly repository: UnansweredSentenceRepository,
    private readonly encoder: TextEncoder | null,
    /** Cache baru yang membaca berkasnya dari awal; `null` = tanpa cache berkas (tes). */
    private readonly openCache: () => VectorCache | null,
    private readonly logger: Logger | null,
    private readonly config: UnansweredConfig,
    private readonly clock: () => Date = () => new Date(),
  ) {
    this.cache = openCache();
  }

  record(turn: UnansweredTurn): void {
    if (isCheckTraffic()) return;
    void this.store(turn).catch((error: unknown) => {
      // Kalimatnya sengaja tidak ikut ke log: log tidak punya masa simpan sembilan puluh hari.
      this.logger?.warn({ err: error, reason: turn.reason }, 'kalimat tak terjawab tidak tercatat');
    });
  }

  /** Menyimpan satu giliran; `false` bila tidak ada yang layak disimpan. */
  async store(turn: UnansweredTurn): Promise<boolean> {
    const sentence = sentenceForStorage(turn.sentence);
    if (sentence === null) return false;
    const occurredOn = dayOf(this.clock());
    await this.repository.insert({
      // Dari AWAL hari, bukan dari saat ini: ULID membawa milidetik pembuatannya, dan milidetik itu
      // cukup untuk mencocokkan baris ini dengan pesan aslinya di percakapan seseorang.
      id: ulid(Date.parse(`${occurredOn}T00:00:00Z`)),
      sentence,
      reason: turn.reason,
      intent: turn.intent,
      topic: turn.topic,
      occurredOn,
    });
    return true;
  }

  async report(days: number, view: UnansweredView): Promise<UnansweredReport> {
    const fromDay = windowStart(this.clock(), days);
    const fetched = await this.repository.listSince(fromDay, view === 'handled', REPORT_LIMIT + 1);
    // Redaksi diulang saat dibaca: baris yang tersimpan sebelum sebuah pola redaksi diperbaiki
    // tetap tidak pernah menampilkan kontak.
    const rows = fetched
      .slice(0, REPORT_LIMIT)
      .map((row) => ({ ...row, sentence: redactContact(row.sentence) }));
    const vectors = await this.vectorsFor(
      rows.map((row) => row.sentence),
      ENCODE_ON_READ,
    );
    const groups = groupSentences(
      rows.map((sentence, index) => ({ sentence, vector: vectors.found[index] ?? null })),
    );
    return {
      days,
      fromDay,
      view,
      total: rows.length,
      truncated: fetched.length > REPORT_LIMIT,
      reasons: reasonTotals(rows),
      groups,
    };
  }

  /** Menandai kalimat sebuah kelompok sudah ditangani, atau membukanya lagi. */
  setHandled(sentenceIds: readonly string[], handled: boolean): Promise<number> {
    return this.repository.setHandled(sentenceIds, handled ? dayOf(this.clock()) : null);
  }

  /**
   * Perawatan berkala: hapus yang lewat masa simpan, buang vektor yang kalimatnya sudah tidak
   * ada, lalu sandikan kalimat yang belum punya vektor.
   */
  async maintain(): Promise<MaintenanceResult> {
    const purged = await this.repository.deleteBefore(
      retentionCutoff(this.clock(), this.config.retentionDays),
    );
    // Kunci cache-nya kalimat seperti yang ditampilkan `report`, jadi redaksinya ikut di sini.
    const remaining = (await this.repository.listSentences()).map(redactContact);
    await this.forgetVectorsExcept(remaining);
    const { encoded } = await this.vectorsFor(remaining, ENCODE_PER_PASS, true);
    return { purged, encoded };
  }

  /**
   * Cache dibuka ulang dari berkasnya, kalimat yang masih tersimpan disentuh, sisanya dibuang.
   * Cache baru, bukan yang sedang dipakai: `prune` membuang yang tidak disentuh sejak cache itu
   * dibuka, dan cache yang berumur panjang sudah pernah menyentuh kalimat yang kini dihapus.
   */
  private forgetVectorsExcept(sentences: readonly string[]): Promise<void> {
    return this.withVectors(async () => {
      if (this.encoder === null || this.cache === null) return;
      await this.cache.flush();
      const fresh = this.openCache();
      if (fresh === null) return;
      for (const sentence of sentences) fresh.get(this.encoder.id, cacheKey(sentence));
      const written = await fresh.prune();
      if (!written) {
        this.logger?.warn(
          { dir: fresh.dir },
          'cache vektor kalimat tak terjawab tidak bisa ditulis',
        );
      }
      this.cache = fresh;
    });
  }

  /**
   * Vektor tiap kalimat, urutan sama dengan masukan; `null` untuk yang belum tersandi. Paling
   * banyak `budget` kalimat disandikan di panggilan ini. Penyandi yang tidak terjangkau bukan
   * kegagalan: kalimatnya tetap tampil, hanya belum bergabung dengan yang mirip.
   */
  private vectorsFor(
    sentences: readonly string[],
    budget: number,
    flush = false,
  ): Promise<{ found: readonly (Float32Array | null)[]; encoded: number }> {
    return this.withVectors(async () => {
      const encoder = this.encoder;
      if (encoder === null) return { found: sentences.map(() => null), encoded: 0 };
      const keys = sentences.map(cacheKey);
      const known = new Map<string, Float32Array>();
      for (const key of keys) {
        const vector = known.get(key) ?? this.cache?.get(encoder.id, key);
        if (vector !== undefined) known.set(key, vector);
      }
      const missing = [...new Set(keys.filter((key) => !known.has(key)))].slice(0, budget);
      let encoded = 0;
      try {
        for (let start = 0; start < missing.length; start += ENCODE_CHUNK) {
          const chunk = missing.slice(start, start + ENCODE_CHUNK);
          const fresh = await encoder.encode(chunk);
          chunk.forEach((key, index) => {
            const vector = fresh[index];
            if (vector === undefined) return;
            known.set(key, vector);
            this.cache?.set(encoder.id, key, vector);
            encoded += 1;
          });
        }
      } catch (error) {
        this.logger?.warn({ err: error }, 'penyandi teks tidak terjangkau untuk pengelompokan');
      }
      if (flush && encoded > 0) await this.cache?.flush();
      return { found: keys.map((key) => known.get(key) ?? null), encoded };
    });
  }

  private withVectors<T>(work: () => Promise<T>): Promise<T> {
    const next = this.vectorWork.then(work, work);
    this.vectorWork = next.catch(() => undefined);
    return next;
  }
}

/** Sama dengan kunci kueri modul pemahaman: huruf kecil, tanpa spasi tepi. */
function cacheKey(sentence: string): string {
  return sentence.trim().toLowerCase();
}

function reasonTotals(
  rows: readonly StoredSentence[],
): readonly { readonly reason: UnansweredReason; readonly count: number }[] {
  const counts = new Map<UnansweredReason, number>();
  for (const row of rows) counts.set(row.reason, (counts.get(row.reason) ?? 0) + 1);
  return [...counts.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
}
