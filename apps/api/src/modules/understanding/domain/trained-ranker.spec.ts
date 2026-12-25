/** Pemenang ditentukan semua contoh, bukan satu contoh terdekat; skornya tetap kemiripan. */
import { describe, expect, it } from 'vitest';
import { rank, type EmbeddedExample } from './classifier.js';
import { TrainedRanker } from './trained-ranker.js';

const v = (...values: number[]) => {
  const length = Math.hypot(...values);
  return Float32Array.from(values, (x) => x / length);
};
const example = (label: string, vector: Float32Array, i: number): EmbeddedExample => ({
  label,
  text: `${label}-${i}`,
  vector,
});

// Satu contoh `b` yang nyasar di tengah kelompok `a`.
const EXAMPLES = [
  ...[v(1, 0.1, 0), v(1, -0.1, 0), v(1, 0, 0.1), v(1, 0, -0.1)].map((x, i) => example('a', x, i)),
  ...[v(1, 0.02, 0.03), v(0, 1, 0), v(0.1, 1, 0)].map((x, i) => example('b', x, i)),
];

describe('TrainedRanker', () => {
  it('satu contoh nyasar tidak mengalahkan kelompok di sekelilingnya', async () => {
    const query = v(1, 0, 0);
    const ring = [v(1, 0.36, 0), v(1, -0.36, 0), v(1, 0, 0.36), v(1, 0, -0.36)];
    const single = [
      ...ring.map((x, i) => example('a', x, i)),
      example('b', v(1, 0.2, 0.2), 0),
      example('b', v(0, 1, 0), 1),
    ];
    expect(rank(query, single)[0]!.label).toBe('b');
    const ranked = (await TrainedRanker.train(single)).rank(query);
    expect(ranked[0]!.label).toBe('a');
    expect(ranked[0]!.score).toBeCloseTo(rank(query, single).find((r) => r.label === 'a')!.score);
  });

  it('kalimat yang sama dengan sebuah contoh mengikuti contoh itu', async () => {
    const ranker = await TrainedRanker.train(EXAMPLES);
    expect(ranker.rank(v(1, 0.02, 0.03))[0]).toMatchObject({ label: 'b', example: 'b-0' });
  });

  it('peringkat turun, dan katalog kosong atau berlabel tunggal tidak melempar', async () => {
    const scores = (await TrainedRanker.train(EXAMPLES)).rank(v(0.5, 1, 0)).map((r) => r.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect((await TrainedRanker.train([])).rank(v(1, 0, 0))).toEqual([]);
    expect((await TrainedRanker.train(EXAMPLES.slice(0, 2))).rank(v(1, 0, 0))).toHaveLength(1);
  });
});
