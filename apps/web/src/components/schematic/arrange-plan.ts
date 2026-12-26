/**
 * Mengatur denah cluster di layar: geser rumah, titik pipa, atau satu ruas jalan beserta rumah yang
 * tersambung padanya. Fungsi murni di atas titik-titik dalam meter; ukuran pipa dan daftar belanja
 * dihitung ulang di server dari denah yang sama.
 */
import {
  MAX_PLAN_POINTS,
  tapSegment,
  type PlanPoint,
  type SitePlanLayout,
} from '@snouty/engineering';

export type PlanTarget =
  | { readonly kind: 'house'; readonly index: number }
  | { readonly kind: 'point'; readonly index: number }
  /** Ruas pipa utama dari titik `index` ke `index + 1`. */
  | { readonly kind: 'segment'; readonly index: number };

/** Letak dibulatkan ke setengah meter: lebih halus dari itu tidak berarti di denah perkiraan. */
const SNAP_M = 0.5;
/** Batas yang sama dengan API. */
const LIMIT_M = 5000;

const snap = (value: number) =>
  Math.min(LIMIT_M, Math.max(-LIMIT_M, Math.round(value / SNAP_M) * SNAP_M));
const shifted = (p: PlanPoint, dx: number, dy: number): PlanPoint => ({
  x: snap(p.x + dx),
  y: snap(p.y + dy),
});

export function moveTarget(
  layout: SitePlanLayout,
  target: PlanTarget,
  dx: number,
  dy: number,
): SitePlanLayout {
  const { main, houses } = layout;
  if (target.kind === 'house') {
    return { main, houses: houses.map((h, i) => (i === target.index ? shifted(h, dx, dy) : h)) };
  }
  if (target.kind === 'point') {
    return { main: main.map((p, i) => (i === target.index ? shifted(p, dx, dy) : p)), houses };
  }
  // Dibulatkan sekali supaya rumah dan pipanya bergeser sama jauh.
  const [mx, my] = [snap(dx), snap(dy)];
  return {
    main: main.map((p, i) =>
      i === target.index || i === target.index + 1 ? { x: p.x + mx, y: p.y + my } : p,
    ),
    houses: houses.map((h) =>
      tapSegment(h, main) === target.index ? { x: h.x + mx, y: h.y + my } : h,
    ),
  };
}

/** Putar sebuah ruas 90° di titik awalnya, bersama rumah dan jalur sesudahnya. */
export function turnSegment(layout: SitePlanLayout, index: number): SitePlanLayout {
  const { main, houses } = layout;
  const pivot = main[index];
  if (pivot === undefined || index >= main.length - 1) return layout;
  const turned = (p: PlanPoint): PlanPoint => ({
    x: snap(pivot.x - (p.y - pivot.y)),
    y: snap(pivot.y + (p.x - pivot.x)),
  });
  return {
    main: main.map((p, i) => (i > index ? turned(p) : p)),
    houses: houses.map((h) => (tapSegment(h, main) >= index ? turned(h) : h)),
  };
}

export function canAddBend(layout: SitePlanLayout): boolean {
  return layout.main.length < MAX_PLAN_POINTS;
}

/** Titik baru di tengah ruas, siap digeser menjadi belokan. */
export function addBend(layout: SitePlanLayout, index: number): SitePlanLayout {
  const a = layout.main[index];
  const b = layout.main[index + 1];
  if (a === undefined || b === undefined || !canAddBend(layout)) return layout;
  const middle = { x: snap((a.x + b.x) / 2), y: snap((a.y + b.y) / 2) };
  return {
    ...layout,
    main: [...layout.main.slice(0, index + 1), middle, ...layout.main.slice(index + 1)],
  };
}

/** Sumber air (titik pertama) dan dua titik terakhir yang tersisa tidak bisa dihapus. */
export function canRemovePoint(layout: SitePlanLayout, index: number): boolean {
  return index > 0 && layout.main.length > 2;
}

export function removePoint(layout: SitePlanLayout, index: number): SitePlanLayout {
  if (!canRemovePoint(layout, index)) return layout;
  return { ...layout, main: layout.main.filter((_, i) => i !== index) };
}

export function sameLayout(a: SitePlanLayout, b: SitePlanLayout): boolean {
  const same = (p: readonly PlanPoint[], q: readonly PlanPoint[]) =>
    p.length === q.length && p.every((point, i) => point.x === q[i]!.x && point.y === q[i]!.y);
  return same(a.main, b.main) && same(a.houses, b.houses);
}

export interface PlanFrame {
  readonly minX: number;
  readonly minY: number;
  readonly widthM: number;
  readonly heightM: number;
}

/** Ruang kosong di sekeliling denah, supaya ada tempat untuk menggeser keluar. */
const MARGIN_M = 8;
const MIN_HEIGHT_M = 36;

export function frameOf(layout: SitePlanLayout): PlanFrame {
  const points = [...layout.main, ...layout.houses];
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs) - MARGIN_M;
  const width = Math.max(...xs) + MARGIN_M - minX;
  const middle = (Math.min(...ys) + Math.max(...ys)) / 2;
  const height = Math.max(MIN_HEIGHT_M, Math.max(...ys) - Math.min(...ys) + 2 * MARGIN_M);
  return { minX, minY: middle - height / 2, widthM: width, heightM: height };
}
