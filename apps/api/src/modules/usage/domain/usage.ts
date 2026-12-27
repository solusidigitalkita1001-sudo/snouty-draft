/**
 * Target pemakaian (P42-52): angka yang disetujui pemilik 2026-12-27 dari "Prosedur pemakaian dan
 * target" bagian 8, dan hitungan yang dibandingkan dengannya sebulan sekali.
 */
export const USAGE_READER = Symbol('USAGE_READER');

export interface UsageCounts {
  readonly started: number;
  /** Pertanyaannya terjawab, sampai ke solusi, atau diserahkan ke tim teknis. */
  readonly finished: number;
  /** Tamu yang sampai ke solusi sebelum punya akun. */
  readonly guestsWithSolution: number;
  readonly guestsRegistered: number;
  readonly withSolution: number;
  readonly withReport: number;
  /** Prospek yang penawarannya keluar bulan itu, dan berapa di antaranya yang kini menang. */
  readonly quoted: number;
  readonly won: number;
  readonly markedWrong: number;
}

export interface UsageReader {
  count(from: Date, to: Date): Promise<UsageCounts>;
}

export type TargetKey = 'consultations' | 'accounts' | 'reports' | 'won' | 'wrong';

export interface TargetResult {
  readonly key: TargetKey;
  readonly unit: 'count' | 'percent';
  /** `null` = pembaginya nol, jadi belum ada yang bisa dibandingkan. */
  readonly value: number | null;
  readonly target: number;
  readonly met: boolean | null;
  readonly part: number;
  readonly total: number | null;
}

/** Bulan pertama targetnya dicatat; sebelum itu percakapan uji belum ditandai. */
export const FIRST_TARGET_MONTH = '2027-01';
const FULL_VOLUME_MONTH = '2027-03';

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Awal bulan kalender Indonesia (WIB) dalam UTC, sampai awal bulan berikutnya. */
export function monthWindow(month: string): { readonly from: Date; readonly to: Date } | null {
  const match = MONTH.exec(month);
  if (match === null) return null;
  const [year, index] = [Number(match[1]), Number(match[2]) - 1];
  const start = (offset: number) => new Date(Date.UTC(year, index + offset, 1) - WIB_OFFSET_MS);
  return { from: start(0), to: start(1) };
}

export function monthOf(now: Date): string {
  return new Date(now.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 7);
}

export function targetResults(month: string, c: UsageCounts): readonly TargetResult[] {
  return [
    atLeast('consultations', c.finished, month >= FULL_VOLUME_MONTH ? 300 : 150, c.started),
    share('accounts', c.guestsRegistered, c.guestsWithSolution, 25),
    share('reports', c.withReport, c.withSolution, 40),
    share('won', c.won, c.quoted, 15),
    {
      key: 'wrong',
      unit: 'count',
      value: c.markedWrong,
      target: 2,
      met: c.markedWrong <= 2,
      part: c.markedWrong,
      total: null,
    },
  ];
}

function atLeast(key: TargetKey, value: number, target: number, total: number): TargetResult {
  return { key, unit: 'count', value, target, met: value >= target, part: value, total };
}

function share(key: TargetKey, part: number, total: number, target: number): TargetResult {
  const value = total === 0 ? null : (part / total) * 100;
  return {
    key,
    unit: 'percent',
    value: value === null ? null : Math.round(value * 10) / 10,
    target,
    met: value === null ? null : value >= target,
    part,
    total,
  };
}
