/**
 * Memindahkan alat di gambar potongan (tab Denah) ke lantai lain. Gambarnya hanya tahu jenis alat
 * dan lantainya; yang dikirim ke kebutuhan adalah jumlah per lantai, urut dari lantai 1 — bentuk
 * yang sama dengan skema (`fixtures.floorPlacement`). Fungsi murni.
 */
import type { FloorPlacementKind, NeedBranch } from '@snouty/shared-types';

/** Alat di gambar → jenis yang letaknya bisa diatur. Shower dan kloset adalah satu kamar mandi. */
const MOVABLE: Readonly<Record<string, 'bathrooms' | 'basins' | 'kitchens'>> = {
  shower: 'bathrooms',
  wc: 'bathrooms',
  basin: 'basins',
  kitchen: 'kitchens',
};

export function movableKind(fixture: string | null | undefined): FloorPlacementKind | null {
  return (fixture ? MOVABLE[fixture] : undefined) ?? null;
}

/** Jumlah satu jenis alat per lantai, urut dari lantai 1. */
export function perFloorOnDrawing(
  branches: readonly NeedBranch[],
  floors: number,
  kind: 'bathrooms' | 'basins' | 'kitchens',
): number[] {
  const counts = Array.from({ length: floors }, () => 0);
  for (const branch of branches) {
    if (branch.floor >= 1 && branch.floor <= floors) counts[branch.floor - 1]! += branch[kind];
  }
  return counts;
}

/** Jumlah per lantai setelah satu alat pindah; `null` bila tidak ada yang bisa dipindah. */
export function afterDrawingMove(
  branches: readonly NeedBranch[],
  floors: number,
  kind: FloorPlacementKind,
  from: number,
  to: number,
): number[] | null {
  if (kind !== 'bathrooms' && kind !== 'basins' && kind !== 'kitchens') return null;
  if (from === to || from < 1 || to < 1 || from > floors || to > floors) return null;
  const counts = perFloorOnDrawing(branches, floors, kind);
  if (counts[from - 1]! < 1) return null;
  counts[from - 1]! -= 1;
  counts[to - 1]! += 1;
  return counts;
}
