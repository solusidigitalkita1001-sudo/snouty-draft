/**
 * Memindahkan satu titik air ke lantai lain di skema (pemilik 2026-12-10). Yang dikirim ke server
 * adalah jumlah per lantai untuk jenis alat itu; ukuran pipa dan daftar produk dihitung ulang di
 * sana dari jumlah yang sama, jadi gambar tidak pernah mendahului hitungannya.
 */
import type { FloorPlacementKind, Schematic } from '@snouty/shared-types';

export interface FixtureMove {
  readonly kind: FloorPlacementKind;
  /** Lantai asal dan tujuan, 1 = lantai dasar. */
  readonly from: number;
  readonly to: number;
}

/** Jumlah satu jenis alat per lantai seperti yang sedang digambar, urut dari lantai 1. */
export function perFloorCounts(schematic: Schematic, kind: FloorPlacementKind): number[] {
  const counts = Array.from({ length: schematic.floors.length }, () => 0);
  for (const node of schematic.nodes) {
    if (node.kind !== kind || typeof node.floorLevel !== 'number') continue;
    const index = node.floorLevel - 1;
    if (index >= 0 && index < counts.length) counts[index]! += node.count ?? 1;
  }
  return counts;
}

/** Jumlah per lantai setelah satu alat pindah; `null` bila pindahnya tidak mungkin. */
export function countsAfterMove(schematic: Schematic, move: FixtureMove): number[] | null {
  const counts = perFloorCounts(schematic, move.kind);
  const from = move.from - 1;
  const to = move.to - 1;
  if (from === to || counts[from] === undefined || counts[to] === undefined) return null;
  if (counts[from] < 1) return null;
  counts[from] -= 1;
  counts[to] += 1;
  return counts;
}
