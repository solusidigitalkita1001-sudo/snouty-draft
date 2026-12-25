import { describe, expect, it } from 'vitest';
import { thinkingMood, thinkingPhase, untilNextPhase } from './thinking-phase';

describe('tahap menunggu jawaban', () => {
  it('berurutan: baca, pikirkan, tulis, sebentar lagi', () => {
    expect([0, 2_499, 2_500, 9_000, 18_000, 60_000].map(thinkingPhase)).toEqual([
      'reading',
      'reading',
      'thinking',
      'writing',
      'almost',
      'almost',
    ]);
  });

  it('tahu kapan harus berganti, dan berhenti di tahap terakhir', () => {
    expect(untilNextPhase(0)).toBe(2_500);
    expect(untilNextPhase(2_500)).toBe(6_500);
    expect(untilNextPhase(18_000)).toBeNull();
  });

  it('maskot berpikir dulu, baru menulis', () => {
    expect(thinkingMood('reading')).toBe('think');
    expect(thinkingMood('writing')).toBe('write');
  });
});
