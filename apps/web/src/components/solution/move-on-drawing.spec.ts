import { describe, expect, it } from 'vitest';
import type { NeedBranch } from '@snouty/shared-types';
import {
  afterDrawingMove,
  branchesAfterMove,
  movableKind,
  perFloorOnDrawing,
} from './move-on-drawing';

const branch = (floor: number, bathrooms: number, basins: number, kitchens: number): NeedBranch =>
  ({ floor, bathrooms, basins, kitchens, urinals: 0, size: '1"' }) as unknown as NeedBranch;

const house = [branch(1, 1, 1, 1), branch(2, 1, 1, 0)];

describe('memindahkan alat di gambar potongan', () => {
  it('shower dan kloset adalah kamar mandinya; urinoir tidak dipindah', () => {
    expect(movableKind('shower')).toBe('bathrooms');
    expect(movableKind('wc')).toBe('bathrooms');
    expect(movableKind('kitchen')).toBe('kitchens');
    expect(movableKind('urinal')).toBeNull();
    expect(movableKind(null)).toBeNull();
  });

  it('jumlah per lantai dijumlah dari semua cabang di lantai itu', () => {
    expect(perFloorOnDrawing([...house, branch(2, 1, 0, 0)], 2, 'bathrooms')).toEqual([1, 2]);
  });

  it('dapur lantai 1 pindah ke lantai 2', () => {
    expect(afterDrawingMove(house, 2, 'kitchens', 1, 2)).toEqual([0, 1]);
  });

  it('gambar sementara: alatnya langsung di lantai tujuan, cabang kosong hilang', () => {
    const moved = branchesAfterMove(house, 'kitchens', 1, 2);
    expect(moved.map((b) => [b.floor, b.kitchens])).toEqual([
      [1, 0],
      [2, 1],
    ]);
    const single = [branch(1, 1, 0, 0)];
    const up = branchesAfterMove(single, 'bathrooms', 1, 2);
    expect(up).toHaveLength(1);
    expect(up[0]).toMatchObject({ floor: 2, bathrooms: 1, size: '1"' });
  });

  it('tidak ada yang dipindah dari lantai yang kosong, ke lantai yang sama, atau ke luar gedung', () => {
    expect(afterDrawingMove(house, 2, 'kitchens', 2, 1)).toBeNull();
    expect(afterDrawingMove(house, 2, 'bathrooms', 1, 1)).toBeNull();
    expect(afterDrawingMove(house, 2, 'bathrooms', 1, 3)).toBeNull();
    expect(afterDrawingMove(house, 2, 'taps', 1, 2)).toBeNull();
  });
});
