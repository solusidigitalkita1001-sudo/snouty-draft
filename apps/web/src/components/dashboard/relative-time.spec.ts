import { describe, expect, it } from 'vitest';
import { relativeTime } from './relative-time';

const NOW = new Date('2026-12-10T12:00:00Z');

describe('waktu relatif kolom aktivitas', () => {
  it('memakai satuan terbesar yang pas', () => {
    expect(relativeTime('2026-12-10T11:30:00Z', NOW, 'id')).toBe('30 menit yang lalu');
    expect(relativeTime('2026-12-10T07:00:00Z', NOW, 'id')).toBe('5 jam yang lalu');
    expect(relativeTime('2026-12-09T12:00:00Z', NOW, 'id')).toBe('kemarin');
    expect(relativeTime('2026-11-24T12:00:00Z', NOW, 'id')).toBe('2 minggu yang lalu');
    expect(relativeTime('2026-10-06T12:00:00Z', NOW, 'id')).toBe('2 bulan yang lalu');
  });

  it('mengikuti bahasa layar', () => {
    expect(relativeTime('2026-12-07T12:00:00Z', NOW, 'en')).toBe('3 days ago');
  });
});
