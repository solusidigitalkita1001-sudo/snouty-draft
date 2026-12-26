/**
 * Pemeringkat yang belajar dari SEMUA contoh sebuah katalog (regresi ridge berkernel RBF) — murni.
 *
 * Tetangga terdekat memutuskan dari satu contoh saja, jadi kalimat baru yang kebetulan mirip
 * susunannya dengan contoh yang salah ikut salah, dan menambah contoh hanya menutup kalimat yang
 * sudah ketahuan. Diukur 2026-12-25 pada contoh yang datang SESUDAH data latihnya: intent tepat
 * 43 % → 71 %, topik 50 % → 65 %, jenis kasus 36 % → 68 % (P42-29, `docs/EVALUATION.md`).
 *
 * Pemenangnya ditentukan hasil belajar; skornya tetap kemiripan kosinus dengan contoh terdekat
 * di label pemenang, supaya ambang "seberapa dikenal" di katalog tetap berarti sama.
 */
import { dot, rank, type EmbeddedExample, type LabelScore } from './classifier.js';

const GAMMA = 2;
const RIDGE = 0.1;
/** Selisih hasil belajar → selisih skor; ditala supaya `margin` katalog tetap berarti. */
const GAP_SCALE = 0.2;
/** Pesan yang praktis sama dengan sebuah contoh selalu mengikuti contoh itu. */
const SAME_SENTENCE = 0.985;
/** Baris yang dihitung sebelum memberi giliran ke permintaan lain. */
const ROWS_PER_SLICE = 64;

/** Ikut identitas hasil belajar yang tersimpan: setelan lain berarti belajar ulang. */
export const TRAINING_SETUP = `rbf:${GAMMA}:${RIDGE}`;

const kernel = (cosine: number): number => Math.exp(-GAMMA * (2 - 2 * cosine));
const yieldTurn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

export class TrainedRanker {
  private constructor(
    private readonly examples: readonly EmbeddedExample[],
    private readonly weights: ReadonlyMap<string, Float64Array>,
  ) {}

  static async train(examples: readonly EmbeddedExample[]): Promise<TrainedRanker> {
    const factor = await choleskyOfKernel(examples);
    const weights = new Map<string, Float64Array>();
    for (const label of new Set(examples.map((e) => e.label))) {
      weights.set(
        label,
        solve(factor, (i) => (examples[i]!.label === label ? 1 : 0)),
      );
      await yieldTurn();
    }
    return new TrainedRanker(examples, weights);
  }

  /** Hasil belajar yang tersimpan; `null` bila tidak lengkap untuk contoh-contoh ini. */
  static restore(
    examples: readonly EmbeddedExample[],
    weights: ReadonlyMap<string, Float64Array>,
  ): TrainedRanker | null {
    const complete = [...new Set(examples.map((e) => e.label))].every(
      (label) => weights.get(label)?.length === examples.length,
    );
    return complete ? new TrainedRanker(examples, weights) : null;
  }

  get learned(): ReadonlyMap<string, Float64Array> {
    return this.weights;
  }

  rank(query: Float32Array): LabelScore[] {
    const nearest = rank(query, this.examples);
    if (nearest.length < 2 || nearest[0]!.score >= SAME_SENTENCE) return nearest;
    const similarity = Float64Array.from(this.examples, (e) => kernel(dot(query, e.vector)));
    const learned = nearest
      .map((entry) => ({ entry, value: weighted(this.weights.get(entry.label)!, similarity) }))
      .sort((a, b) => b.value - a.value);
    const top = learned[0]!;
    return learned.map(({ entry, value }) => ({
      ...entry,
      score: top.entry.score - GAP_SCALE * (top.value - value),
      confidence: value,
    }));
  }
}

function weighted(weights: Float64Array, values: Float64Array): number {
  let sum = 0;
  for (let i = 0; i < weights.length; i += 1) sum += weights[i]! * values[i]!;
  return sum;
}

/** Faktor segitiga bawah L dari K + λI = L·Lᵀ. */
async function choleskyOfKernel(examples: readonly EmbeddedExample[]): Promise<Float64Array[]> {
  const rows: Float64Array[] = [];
  for (let i = 0; i < examples.length; i += 1) {
    const row = new Float64Array(i + 1);
    for (let j = 0; j <= i; j += 1) {
      const other = j === i ? row : rows[j]!;
      let sum = kernel(dot(examples[i]!.vector, examples[j]!.vector)) + (i === j ? RIDGE : 0);
      for (let k = 0; k < j; k += 1) sum -= row[k]! * other[k]!;
      row[j] = i === j ? Math.sqrt(sum) : sum / other[j]!;
    }
    rows.push(row);
    if (i % ROWS_PER_SLICE === 0) await yieldTurn();
  }
  return rows;
}

function solve(factor: readonly Float64Array[], target: (i: number) => number): Float64Array {
  const n = factor.length;
  const x = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const row = factor[i]!;
    let sum = target(i);
    for (let k = 0; k < i; k += 1) sum -= row[k]! * x[k]!;
    x[i] = sum / row[i]!;
  }
  for (let i = n - 1; i >= 0; i -= 1) {
    const row = factor[i]!;
    const value = x[i]! / row[i]!;
    x[i] = value;
    for (let k = 0; k < i; k += 1) x[k] = x[k]! - row[k]! * value;
  }
  return x;
}
