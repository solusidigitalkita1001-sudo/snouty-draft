/** Produksi 2026-12-25: "kenapa pipanya segitu?" sebelum hitungannya ada dijawab ikhtisar katalog, 26 detik. */
import { describe, expect, it } from 'vitest';
import { understood } from '../../understanding/testing/understood.js';
import { asksBeforeSolution } from './turn-planner.js';

const why = understood('kenapa pipanya segitu?', {
  reasonRequest: 'reason',
  intentRanking: [
    { label: 'explanation_request', score: 0.782, example: 'kenapa ukurannya segitu?' },
    { label: 'advice_request', score: 0.726, example: 'sebaiknya pakai yang mana?' },
  ],
});

describe('asksBeforeSolution', () => {
  it('alasan ukuran sebelum hitungannya ada tidak direncanakan model', () => {
    expect(asksBeforeSolution(why, true, false)).toBe(true);
  });

  it('tidak berlaku tanpa kasus, atau ketika hitungannya sudah ada', () => {
    expect(asksBeforeSolution(why, false, false)).toBe(false);
    expect(asksBeforeSolution(why, true, true)).toBe(false);
  });

  it('alasan tentang sebuah produk tetap pertanyaan produk', () => {
    expect(asksBeforeSolution({ ...why, families: ['pvc'] }, true, false)).toBe(false);
  });
});
