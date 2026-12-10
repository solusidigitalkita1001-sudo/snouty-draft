/**
 * Pertanyaan pompa dan toren di kasus kolam (OQ-105, keputusan pemilik 2026-12-10): dijawab dari
 * volume dan debit pengisian yang sudah dihitung, tanpa aturan teknik baru.
 */
import { describe, expect, it } from 'vitest';
import type { Recommendation } from '@snouty/shared-types';
import type { ActiveSolution } from '../domain/active-solution.port.js';
import { pondSupplyQuestion, pondSupplyReply } from './solution-facts.js';

const pond = (highlights: Recommendation['highlights']): ActiveSolution => ({
  recommendation: { kind: 'technical', highlights } as unknown as Recommendation,
  stale: false,
});

const computed = pond([
  { label: 'Volume air', value: '25 m³' },
  { label: 'Debit pengisian', value: '0,87 l/s' },
]);

describe('pertanyaan pasokan di kasus kolam', () => {
  it('dikenali dari topiknya, hanya di kasus kolam', () => {
    expect(pondSupplyQuestion('fish_pond', ['pompa'])).toBe('pump');
    expect(pondSupplyQuestion('fish_pond', ['ukuran toren', 'pompa'])).toBe('tank');
    expect(pondSupplyQuestion('fish_pond', ['kelas pvc'])).toBeNull();
    expect(pondSupplyQuestion('well_distribution', ['pompa'])).toBeNull();
    expect(pondSupplyQuestion(undefined, ['pompa'])).toBeNull();
  });

  it('pompa: yang menentukannya letak sumber, angkanya debit pengisian yang dihitung', () => {
    const text = pondSupplyReply(computed, 'pump', 'id')!;
    expect(text).toContain('letak sumber airnya terhadap kolam');
    expect(text).toContain('0,87 l/s');
    expect(text).toContain('25 m³');
    expect(pondSupplyReply(computed, 'pump', 'en')).toContain('0,87 l/s');
  });

  it('toren: volume kolamnya disebut, ukurannya tidak dikarang', () => {
    const text = pondSupplyReply(computed, 'tank', 'id')!;
    expect(text).toContain('25 m³');
    expect(text).toContain('tim teknis Pralon');
    expect(text).not.toMatch(/\d[\d.]*\s*liter/);
  });

  it('hitungan yang belum ada atau sudah usang tidak dikutip angkanya', () => {
    for (const solution of [null, pond(undefined), { ...computed, stale: true }]) {
      const pump = pondSupplyReply(solution, 'pump', 'id');
      expect(pump).toContain('letak sumber airnya terhadap kolam');
      expect(pump).not.toMatch(/\d/);
      expect(pondSupplyReply(solution, 'tank', 'id')).not.toMatch(/\d/);
    }
  });
});
