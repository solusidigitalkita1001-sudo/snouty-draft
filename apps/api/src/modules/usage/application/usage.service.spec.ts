/** P42-52 — bulan dibaca menurut WIB, target per bulan, dan pembagi nol tidak menjadi 0 %. */
import { describe, expect, it, vi } from 'vitest';
import type { UsageCounts } from '../domain/usage.js';
import { UsageService } from './usage.service.js';

const COUNTS: UsageCounts = {
  started: 200,
  finished: 160,
  guestsWithSolution: 40,
  guestsRegistered: 9,
  withSolution: 100,
  withReport: 41,
  quoted: 0,
  won: 0,
  markedWrong: 3,
};
const service = (now: string, counts = COUNTS) => {
  const count = vi.fn(async (_from: Date, _to: Date) => counts);
  return { count, usage: new UsageService({ count }, () => new Date(now)) };
};
const found = async (usage: UsageService, month?: string) =>
  Object.fromEntries((await usage.report(month))!.targets.map((t) => [t.key, t]));

describe('UsageService', () => {
  it('awal Januari WIB sudah Januari walau UTC-nya masih Desember', async () => {
    const { usage, count } = service('2026-12-31T18:00:00Z');
    expect(await usage.report()).toMatchObject({ month: '2027-01', beforeTargets: false });
    expect(count.mock.calls[0]?.map((d) => d.toISOString())).toEqual([
      '2026-12-31T17:00:00.000Z',
      '2027-01-31T17:00:00.000Z',
    ]);
  });

  it('angka dibanding targetnya; tanpa pembagi belum ada penilaian', async () => {
    const t = await found(service('2027-01-20T00:00:00Z').usage);
    expect(t['consultations']).toMatchObject({ value: 160, target: 150, met: true, total: 200 });
    expect(t['accounts']).toMatchObject({ value: 22.5, target: 25, met: false });
    expect(t['reports']).toMatchObject({ value: 41, target: 40, met: true });
    expect(t['won']).toMatchObject({ value: null, met: null });
    expect(t['wrong']).toMatchObject({ value: 3, target: 2, met: false });
  });

  it('target percakapan naik ke 300 mulai bulan ketiga', async () => {
    const { usage } = service('2027-04-02T00:00:00Z');
    expect((await found(usage, '2027-02'))['consultations']?.target).toBe(150);
    expect((await found(usage, '2027-03'))['consultations']).toMatchObject({
      target: 300,
      met: false,
    });
  });

  it('bulan yang belum datang atau tidak sah ditolak; Desember 2026 ditandai', async () => {
    const { usage } = service('2027-01-20T00:00:00Z');
    expect(await usage.report('2027-02')).toBeNull();
    expect(await usage.report('2027-13')).toBeNull();
    expect((await usage.report('2026-12'))?.beforeTargets).toBe(true);
  });
});
