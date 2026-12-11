/**
 * P41-02 — saran tag dari kemiripan vektor. Vektornya buatan (tiga sumbu), supaya yang diuji
 * aturan memilihnya, bukan model penyandinya.
 */
import { describe, expect, it } from 'vitest';
import { NONE_TAG, scoreTags, suggestTags, type Reference } from './tag-suggestion.js';

const unit = (...values: number[]): Float32Array => {
  const length = Math.sqrt(values.reduce((sum, v) => sum + v * v, 0));
  return Float32Array.from(values.map((v) => v / length));
};

const RULES = {
  topicThreshold: 0.6,
  topicWindow: 0.05,
  familyThreshold: 0.5,
  familyWindow: 0.05,
  maxFamilies: 2,
};

const TOPICS: readonly Reference[] = [
  { tag: 'product', vector: unit(1, 0, 0) },
  { tag: 'installation', vector: unit(0, 1, 0) },
  { tag: 'installation', vector: unit(0.2, 1, 0) },
  { tag: 'usage', vector: unit(0, 0, 1) },
  { tag: NONE_TAG, vector: unit(-1, -1, -1) },
];

const FAMILIES: readonly Reference[] = [
  { tag: 'PVC AW', vector: unit(1, 0.1, 0) },
  { tag: 'PVC D', vector: unit(0, 0.1, 1) },
  { tag: 'FITTING PVC', vector: unit(0.1, 1, 0) },
];

describe('saran tag', () => {
  it('skor sebuah tag adalah kemiripan dengan contoh TERDEKATNYA', () => {
    const ranked = scoreTags(unit(0.2, 1, 0), TOPICS);
    expect(ranked[0]).toMatchObject({ tag: 'installation' });
    expect(ranked[0]!.score).toBeCloseTo(1, 5);
  });

  it('keterangan yang jelas satu topik hanya mendapat topik itu', () => {
    expect(suggestTags(unit(0, 1, 0), TOPICS, FAMILIES, RULES)).toEqual({
      topics: ['installation'],
      families: ['FITTING PVC'],
    });
  });

  it('dua topik yang sama dekat disarankan keduanya, dalam urutan tetap', () => {
    expect(suggestTags(unit(1, 0, 1), TOPICS, FAMILIES, RULES).topics).toEqual([
      'product',
      'usage',
    ]);
  });

  it('topik di bawah ambang tidak disarankan walau paling mirip', () => {
    const strict = { ...RULES, topicThreshold: 0.7 };
    expect(suggestTags(unit(1, 1, 1), TOPICS, [], strict).topics).toEqual([]);
  });

  it('paling mirip dengan contoh bukan-produk → tidak ada saran apa pun', () => {
    expect(suggestTags(unit(-1, -1, -0.9), TOPICS, FAMILIES, RULES)).toEqual({
      topics: [],
      families: [],
    });
  });

  it('keluarga dibatasi jumlahnya', () => {
    const near: readonly Reference[] = ['A', 'B', 'C'].map((tag) => ({
      tag,
      vector: unit(1, 0, 0),
    }));
    expect(suggestTags(unit(1, 0, 0), TOPICS, near, RULES).families).toEqual(['A', 'B']);
  });

  it('tanpa keluarga di katalog tidak ada keluarga yang disarankan', () => {
    expect(suggestTags(unit(1, 0, 0), TOPICS, [], RULES).families).toEqual([]);
  });
});
