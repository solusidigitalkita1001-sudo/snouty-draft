/**
 * Cache vektor contoh di berkas — supaya boot berikutnya tidak menyandikan ulang ratusan
 * contoh (±20 detik di CPU). Kunci: id penyandi + teks; penyandi lain = berkas lain.
 * Kegagalan baca/tulis diabaikan: cache adalah percepatan, bukan sumber kebenaran.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface VectorCache {
  /** Lokasi cache — untuk pesan log bila tidak bisa ditulis. */
  readonly dir: string;
  get(encoderId: string, text: string): Float32Array | undefined;
  set(encoderId: string, text: string, vector: Float32Array): void;
  /** `false` bila ada berkas yang gagal ditulis — pemanggil mencatatnya, boot berikutnya menyandikan ulang. */
  flush(): Promise<boolean>;
  /** Membuang vektor contoh yang tidak dipakai lagi (contoh dihapus dari data) lalu menulis ulang. */
  prune(): Promise<boolean>;
  /** Hasil belajar sebuah katalog untuk sidik data itu; `undefined` bila belum ada atau datanya lain. */
  weights(catalog: string, fingerprint: string): ReadonlyMap<string, Float64Array> | undefined;
  keepWeights(
    catalog: string,
    fingerprint: string,
    weights: ReadonlyMap<string, Float64Array>,
  ): boolean;
}

interface StoredWeights {
  readonly fingerprint: string;
  /** Label → Float64Array dalam base64. */
  readonly labels: Readonly<Record<string, string>>;
}

export class FileVectorCache implements VectorCache {
  private readonly files = new Map<string, Map<string, number[]>>();
  private dirty = new Set<string>();

  constructor(readonly dir: string = join(tmpdir(), 'snouty-understanding')) {}

  /** Kunci yang dipakai proses ini — contoh yang sudah dihapus dari data tidak ditulis lagi. */
  private readonly touched = new Map<string, Set<string>>();

  get(encoderId: string, text: string): Float32Array | undefined {
    const key = hash(text);
    const values = this.table(encoderId).get(key);
    if (values) this.touch(encoderId, key);
    return values ? Float32Array.from(values) : undefined;
  }

  set(encoderId: string, text: string, vector: Float32Array): void {
    const key = hash(text);
    // Lima desimal cukup untuk kosinus (selisih < 1e-5); berkasnya ±40% lebih kecil.
    this.table(encoderId).set(
      key,
      Array.from(vector, (v) => Number(v.toFixed(5))),
    );
    this.touch(encoderId, key);
    this.dirty.add(encoderId);
  }

  async flush(): Promise<boolean> {
    let ok = true;
    for (const encoderId of this.dirty) {
      try {
        mkdirSync(this.dir, { recursive: true });
        writeFileSync(
          this.path(encoderId),
          JSON.stringify(Object.fromEntries(this.table(encoderId))),
        );
      } catch {
        // Disk hanya-baca, penuh, atau bukan milik pengguna proses: boot berikutnya menyandikan
        // ulang. Bukan kegagalan — tetapi dilaporkan, karena di CPU server itu ±7 menit.
        ok = false;
      }
    }
    this.dirty = new Set();
    return ok;
  }

  async prune(): Promise<boolean> {
    for (const [encoderId, table] of this.files) {
      const used = this.touched.get(encoderId) ?? new Set<string>();
      for (const key of [...table.keys()]) {
        if (!used.has(key)) {
          table.delete(key);
          this.dirty.add(encoderId);
        }
      }
    }
    return this.flush();
  }

  weights(catalog: string, fingerprint: string): ReadonlyMap<string, Float64Array> | undefined {
    try {
      const stored = JSON.parse(readFileSync(this.weightsPath(catalog), 'utf8')) as StoredWeights;
      if (stored.fingerprint !== fingerprint) return undefined;
      return new Map(
        Object.entries(stored.labels).map(([label, encoded]) => {
          const bytes = Uint8Array.from(Buffer.from(encoded, 'base64'));
          return [label, new Float64Array(bytes.buffer)];
        }),
      );
    } catch {
      // Belum ada atau rusak: katalognya belajar ulang.
      return undefined;
    }
  }

  keepWeights(
    catalog: string,
    fingerprint: string,
    weights: ReadonlyMap<string, Float64Array>,
  ): boolean {
    const labels = Object.fromEntries(
      [...weights].map(([label, values]) => [
        label,
        Buffer.from(values.buffer, values.byteOffset, values.byteLength).toString('base64'),
      ]),
    );
    try {
      mkdirSync(this.dir, { recursive: true });
      // Ditulis utuh lalu diganti nama: API yang sedang menyala bisa membacanya bersamaan.
      const path = this.weightsPath(catalog);
      writeFileSync(`${path}.new`, JSON.stringify({ fingerprint, labels } satisfies StoredWeights));
      renameSync(`${path}.new`, path);
      return true;
    } catch {
      return false;
    }
  }

  private weightsPath(catalog: string): string {
    return join(this.dir, `weights-${catalog}.json`);
  }

  private touch(encoderId: string, key: string): void {
    let keys = this.touched.get(encoderId);
    if (!keys) {
      keys = new Set();
      this.touched.set(encoderId, keys);
    }
    keys.add(key);
  }

  private table(encoderId: string): Map<string, number[]> {
    let table = this.files.get(encoderId);
    if (table) return table;
    table = new Map();
    try {
      const path = this.path(encoderId);
      if (existsSync(path)) {
        const parsed = JSON.parse(readFileSync(path, 'utf8')) as Record<string, number[]>;
        for (const [key, values] of Object.entries(parsed)) table.set(key, values);
      }
    } catch {
      // Berkas rusak: mulai kosong.
    }
    this.files.set(encoderId, table);
    return table;
  }

  private path(encoderId: string): string {
    return join(this.dir, `${encoderId.replace(/[^a-z0-9._-]/gi, '_')}.json`);
  }
}

function hash(text: string): string {
  return createHash('sha1').update(text).digest('hex');
}
