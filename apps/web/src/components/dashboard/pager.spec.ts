import { describe, expect, it } from 'vitest';
import { pageList } from './pager';

describe('nomor halaman tabel', () => {
  it('sedikit halaman tampil semua', () => {
    expect(pageList(2, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pageList(1, 1)).toEqual([1]);
  });

  it('banyak halaman diringkas di sekitar halaman yang dibuka', () => {
    expect(pageList(1, 20)).toEqual([1, 2, 3, 4, null, 20]);
    expect(pageList(10, 20)).toEqual([1, null, 9, 10, 11, null, 20]);
    expect(pageList(20, 20)).toEqual([1, null, 17, 18, 19, 20]);
  });
});
