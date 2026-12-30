import { describe, expect, it } from 'vitest';
import { groupHistory } from './history-groups';

const now = new Date(2026, 11, 30, 9, 0);
const at = (month: number, day: number, hour = 12) => ({
  updatedAt: new Date(2026, month - 1, day, hour).toISOString(),
});

describe('groupHistory', () => {
  it('mengelompokkan menurut hari kalender, urutannya tetap', () => {
    const groups = groupHistory(
      [at(12, 30, 1), at(12, 29, 23), at(12, 24), at(12, 5), at(11, 6), at(11, 4), at(10, 26)],
      now,
      'id',
    );
    expect(groups.map((g) => [g.label, g.items.length])).toEqual([
      ['Hari ini', 1],
      ['Kemarin', 1],
      ['7 hari terakhir', 1],
      ['30 hari terakhir', 1],
      ['November 2026', 2],
      ['Oktober 2026', 1],
    ]);
  });

  it('bahasa Inggris, dan daftar kosong', () => {
    expect(groupHistory([at(12, 30)], now, 'en')[0]!.label).toBe('Today');
    expect(groupHistory([], now, 'id')).toEqual([]);
  });
});
