import { describe, expect, it } from 'vitest';
import { peopleStated, tankCoverageReply } from './tank-answer.js';

describe('cakupan toren (probe v8, keputusan pemilik 2026-12-23)', () => {
  it('jumlah penghuni terbaca dari satuannya', () => {
    expect(peopleStated('toren 1000 liter cukup ngga buat rumah 6 orang?')).toBe(6);
    expect(peopleStated('penghuninya 5, toren berapa?')).toBe(5);
    expect(peopleStated('is a 1000 litre tank enough for 4 people?')).toBe(4);
    expect(peopleStated('rumah 2 lantai 3 kamar mandi')).toBeUndefined();
  });

  it('toren 1000 l untuk 6 orang: 900 l sehari, sekitar 1,1 hari', () => {
    const text = tankCoverageReply('toren 1000 liter cukup ngga buat rumah 6 orang?', undefined);
    expect(text).toMatch(/6 orang memakai sekitar 900 liter sehari/);
    expect(text).toMatch(/150 liter per orang/);
    expect(text).toMatch(/belum divalidasi Pralon/);
    expect(text).toMatch(/1,1 hari/);
  });

  it('tanpa jumlah penghuni tidak menebak — ditanyakan', () => {
    const text = tankCoverageReply('toren yang berapa liter yang cocok?', undefined);
    expect(text).toMatch(/Sebutkan jumlah penghuninya/);
    expect(text).not.toMatch(/\d+ orang memakai/);
  });

  it('bahasa Inggris', () => {
    const text = tankCoverageReply('is a 1000 litre tank enough for 4 people?', undefined, 'en');
    expect(text).toMatch(/4 people use about 600 litres a day/);
  });
});
