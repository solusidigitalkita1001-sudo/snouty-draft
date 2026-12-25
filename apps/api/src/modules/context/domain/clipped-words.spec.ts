import { describe, expect, it } from 'vitest';
import { extractionToUpdates } from '../application/extraction-to-updates.js';
import { restoreClippedWords } from './clipped-words.js';

describe('kata bangunan yang vokalnya dibuang (probe v7, produksi 2026-12-14)', () => {
  it('dikembalikan ke bentuk utuhnya', () => {
    expect(restoreClippedWords('gw mau psg pipa air rmh bru 3 lntai brp inch')).toBe(
      'gw mau psg pipa air rumah bru 3 lantai brp inch',
    );
    expect(restoreClippedWords('gdung 4 tngkt, kmr mndi 6')).toBe(
      'gedung 4 tingkat, kamar mandi 6',
    );
  });

  it('kata utuh dan kata lain tidak disentuh', () => {
    for (const text of [
      'rumah 2 lantai 3 kamar mandi',
      'orangnya ramah, kirim ke smr',
      'toren 1000 lt di atas',
      'the main line is 2 inch',
      'km 12 jalan raya',
    ]) {
      expect(restoreClippedWords(text)).toBe(text);
    }
  });

  it('nilainya terbaca parser tanpa model', () => {
    const read = (path: string) =>
      extractionToUpdates({}, 'gw mau psg pipa air rmh bru 3 lntai brp inch').find(
        (u) => u.path === path,
      )?.value;
    expect(read('building.type')).toBe('residential');
    expect(read('building.floors')).toBe(3);
    expect(
      extractionToUpdates({}, 'rmh 2 lnt, kmr mndi 3').find((u) => u.path === 'fixtures.bathrooms')
        ?.value,
    ).toBe(3);
  });
});

describe('km: kilometer atau kamar mandi (probe 2026-12-23)', () => {
  it('panjang jaringan bukan kamar mandi; kamar mandi tetap kamar mandi', async () => {
    const { spellOutKilometres } = await import('./clipped-words.js');
    expect(spellOutKilometres('jaringan air desa 2 km, 300 rumah')).toBe(
      'jaringan air desa 2 kilometer, 300 rumah',
    );
    expect(spellOutKilometres('pipa 1,5 km ke reservoir')).toBe('pipa 1,5 kilometer ke reservoir');
    expect(spellOutKilometres('rumah 2 lantai 3 km')).toBe('rumah 2 lantai 3 km');
  });
});
