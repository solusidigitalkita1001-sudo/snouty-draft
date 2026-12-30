import { describe, expect, it } from 'vitest';
import { COUNT_NOUNS, extractionToUpdates } from '../application/extraction-to-updates.js';
import { separateTrailingCounts } from './trailing-counts.js';

const separate = (m: string) => separateTrailingCounts(m, Object.values(COUNT_NOUNS));
const counts = (m: string) =>
  Object.fromEntries(
    extractionToUpdates({}, m)
      .filter((u) => u.path.startsWith('fixtures.') || u.path === 'building.floors')
      .map((u) => [u.path, u.value]),
  );

describe('jumlah yang ditulis sesudah kata bendanya (audit live 2026-12-25)', () => {
  it('"kamar mandi 3 dapur 1" → 3 kamar mandi dan 1 dapur, bukan 4 dapur', () => {
    expect(counts('rumah 2 lantai kamar mandi 3 dapur 1, pdam masuk toren atap')).toMatchObject({
      'building.floors': 2,
      'fixtures.bathrooms': 3,
      'fixtures.kitchens': 1,
    });
  });

  it('deret panjang: tiap angka milik kata benda di depannya', () => {
    expect(counts('lantai 2 kamar mandi 3 wastafel 4 dapur 1')).toMatchObject({
      'fixtures.bathrooms': 3,
      'fixtures.basins': 4,
      'fixtures.kitchens': 1,
    });
  });

  it('"lantai 2" di dalam deret jumlah adalah jumlah lantainya (uji 2026-12-30)', () => {
    for (const m of [
      'km 3 dapur 1 lantai 2',
      'kamar mandi 3, dapur 1, lantai 2',
      'lantai 2 kamar mandi 3 dapur 1',
      'rumah kamar mandi 3 lantai 2 dapur 1',
      'kamar mandi 3 dapur 1 dan lantai 2',
    ])
      expect(counts(m), m).toMatchObject({
        'building.floors': 2,
        'fixtures.bathrooms': 3,
        'fixtures.kitchens': 1,
      });
  });

  it('lantai yang disebut sebagai letak tetap letak', () => {
    for (const m of ['kamar mandi 3 dapur 1 di lantai 2', 'toren lantai 3, kamar mandi 2 dapur 1'])
      expect(counts(m)['building.floors'], m).toBeUndefined();
  });

  it('gaya "angka lalu kata benda" tidak disentuh', () => {
    for (const m of [
      '2 lantai 3 kamar mandi 1 dapur',
      'rumah 2 lantai 3 kamar mandi 1 dapur 2 wastafel',
      '3 kamar mandi 2 lantai 1 dapur 2 wastafel',
    ])
      expect(separate(m)).toBe(m);
  });

  it('angka yang diikuti kata benda tanpa angka sendiri tidak dipisah', () => {
    expect(separate('di lantai 2 kamar mandi dan dapur')).toBe('di lantai 2 kamar mandi dan dapur');
  });
});
