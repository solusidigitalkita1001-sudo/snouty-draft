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

/**
 * Cabang seperti akan tergambar setelah satu alat pindah — dipakai untuk langsung menggambar
 * hasilnya saat alat dilepas, sebelum hitungan ulangnya tiba. Ukuran cabang belum dihitung ulang:
 * cabang baru meminjam ukuran cabang asalnya sampai angka yang benar datang.
 */
export function branchesAfterMove(
  branches: readonly NeedBranch[],
  kind: FloorPlacementKind,
  from: number,
  to: number,
): readonly NeedBranch[] {
  if (kind !== 'bathrooms' && kind !== 'basins' && kind !== 'kitchens') return branches;
  const source = branches.findIndex((b) => b.floor === from && b[kind] > 0);
  if (source < 0 || from === to) return branches;
  const next = branches.map((b, i) => (i === source ? { ...b, [kind]: b[kind] - 1 } : b));
  const target = next.findIndex((b) => b.floor === to);
  if (target >= 0) next[target] = { ...next[target]!, [kind]: next[target]![kind] + 1 };
  else
    next.push({
      floor: to,
      size: branches[source]!.size,
      bathrooms: 0,
      basins: 0,
      kitchens: 0,
      urinals: 0,
      [kind]: 1,
    });
  return next.filter((b) => b.bathrooms + b.basins + b.kitchens + b.urinals > 0);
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
