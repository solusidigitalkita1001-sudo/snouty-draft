import { describe, expect, it } from 'vitest';
import { tankCoverage } from './tank-coverage.js';

describe('cakupan toren (keputusan pemilik 2026-12-23)', () => {
  it('toren 1000 l untuk 6 orang menampung sekitar sehari', () => {
    const c = tankCoverage(1000, 6);
    expect(c.litresPerPersonPerDay).toBe(150);
    expect(c.dailyLitres).toBe(900);
    expect(c.days).toBe(1.1);
    expect(c.assumptionId).toBe('DEMAND_LPCD_150');
    expect(c.provenance).toBe('ASSUMED');
  });

  it('pemakaian per orang dari pengguna menggantikan anggapan', () => {
    expect(tankCoverage(1000, 4, 100).days).toBe(2.5);
  });

  it('angka tidak masuk akal ditolak, tidak dihitung', () => {
    expect(() => tankCoverage(0, 6)).toThrow(RangeError);
    expect(() => tankCoverage(1000, 0)).toThrow(RangeError);
    expect(() => tankCoverage(1000, 2.5)).toThrow(RangeError);
  });
});
