/**
 * Apa yang ditulis di samping maskot selama jawaban ditunggu (DD-02, pemilik 2026-12-25).
 *
 * API mengirim seluruh giliran sekaligus di akhir, jadi yang diketahui layar hanyalah sudah berapa
 * lama ia menunggu. Urutannya mengikuti urutan kerja server (baca → pikirkan → tulis) dan tidak
 * menyebut angka atau persen: waktunya berbeda-beda, dan bar yang dikarang lebih buruk dari tidak ada.
 */
import type { Mood } from '../mascot/mood';

export type ThinkingPhase = 'reading' | 'thinking' | 'writing' | 'almost';

const STARTS_AT_MS: readonly (readonly [ThinkingPhase, number])[] = [
  ['reading', 0],
  ['thinking', 2_500],
  ['writing', 9_000],
  ['almost', 18_000],
];

export function thinkingPhase(elapsedMs: number): ThinkingPhase {
  return STARTS_AT_MS.findLast(([, from]) => elapsedMs >= from)?.[0] ?? 'reading';
}

/** Milidetik sampai tahap berikutnya; `null` di tahap terakhir. */
export function untilNextPhase(elapsedMs: number): number | null {
  const next = STARTS_AT_MS.find(([, from]) => from > elapsedMs);
  return next === undefined ? null : next[1] - elapsedMs;
}

export function thinkingMood(phase: ThinkingPhase): Mood {
  return phase === 'writing' || phase === 'almost' ? 'write' : 'think';
}
