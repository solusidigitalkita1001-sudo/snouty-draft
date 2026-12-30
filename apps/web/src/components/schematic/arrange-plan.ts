/**
 * Mengatur denah di layar. Cluster: geser rumah, titik pipa, atau satu ruas jalan beserta rumah yang
 * tersambung padanya. Kolam: kolam, pipa, dan saluran buang bergeser sendiri-sendiri. Fungsi murni di atas titik-titik dalam meter; ukuran pipa dan daftar belanja
 * dihitung ulang di server dari denah yang sama.
 */
import {
  MAX_PLAN_POINTS,
  tapSegment,
  type PlanPoint,
  type SitePlanLayout,
} from '@snouty/engineering';

/** Denah kolam membawa saluran buangnya; `houses` berisi titik tengah kolamnya. */
export type PlanLayout = SitePlanLayout & { readonly channel?: readonly PlanPoint[] | undefined };

export type PlanTarget =
  | { readonly kind: 'house'; readonly index: number }
  | { readonly kind: 'point'; readonly index: number }
  /** Ruas pipa utama dari titik `index` ke `index + 1`. */
  | { readonly kind: 'segment'; readonly index: number }
  /** Seluruh saluran buang, dan salah satu titiknya. */
  | { readonly kind: 'channel'; readonly index: number }
  | { readonly kind: 'channelPoint'; readonly index: number };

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
  layout: PlanLayout,
  target: PlanTarget,
  dx: number,
  dy: number,
): PlanLayout {
  const { main, houses, channel } = layout;
  if (target.kind === 'channel' || target.kind === 'channelPoint') {
    const whole = target.kind === 'channel';
    return {
      ...layout,
      channel: channel?.map((p, i) => (whole || i === target.index ? shifted(p, dx, dy) : p)),
    };
  }
  if (target.kind === 'house') {
    return {
      ...layout,
      houses: houses.map((h, i) => (i === target.index ? shifted(h, dx, dy) : h)),
    };
  }
  if (target.kind === 'point') {
    return {
      ...layout,
      main: main.map((p, i) => (i === target.index ? shifted(p, dx, dy) : p)),
    };
  }
  // Dibulatkan sekali supaya rumah dan pipanya bergeser sama jauh.
  const [mx, my] = [snap(dx), snap(dy)];
  return {
    ...layout,
    main: main.map((p, i) =>
      i === target.index || i === target.index + 1 ? { x: p.x + mx, y: p.y + my } : p,
    ),
    houses: houses.map((h) =>
      channel === undefined && tapSegment(h, main) === target.index
        ? { x: h.x + mx, y: h.y + my }
        : h,
    ),
  };
}

/** Putar sebuah ruas 90° di titik awalnya, bersama rumah dan jalur sesudahnya. */
export function turnSegment(layout: PlanLayout, index: number): PlanLayout {
  const { main, houses, channel } = layout;
  const pivot = main[index];
  if (pivot === undefined || index >= main.length - 1) return layout;
  const turned = (p: PlanPoint): PlanPoint => ({
    x: snap(pivot.x - (p.y - pivot.y)),
    y: snap(pivot.y + (p.x - pivot.x)),
  });
  return {
    ...layout,
    main: main.map((p, i) => (i > index ? turned(p) : p)),
    houses: houses.map((h) =>
      channel === undefined && tapSegment(h, main) >= index ? turned(h) : h,
    ),
  };
}

export function canAddBend(layout: PlanLayout): boolean {
  return layout.main.length < MAX_PLAN_POINTS;
}

/** Titik baru di tengah ruas, siap digeser menjadi belokan. */
export function addBend(layout: PlanLayout, index: number): PlanLayout {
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
export function canRemovePoint(layout: PlanLayout, index: number): boolean {
  return index > 0 && layout.main.length > 2;
}

export function removePoint(layout: PlanLayout, index: number): PlanLayout {
  if (!canRemovePoint(layout, index)) return layout;
  return { ...layout, main: layout.main.filter((_, i) => i !== index) };
}

export function sameLayout(a: PlanLayout, b: PlanLayout): boolean {
  const same = (p: readonly PlanPoint[], q: readonly PlanPoint[]) =>
    p.length === q.length && p.every((point, i) => point.x === q[i]!.x && point.y === q[i]!.y);
  return same(a.main, b.main) && same(a.houses, b.houses) && same(a.channel ?? [], b.channel ?? []);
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
/** Kolam kecil: ruang yang sama dengan cluster membuat kolamnya setitik. */
const POND_MARGIN_M = 4;

export function frameOf(
  layout: PlanLayout,
  pond?: { readonly lengthM: number; readonly widthM: number },
): PlanFrame {
  const [halfW, halfL] = [(pond?.widthM ?? 0) / 2, (pond?.lengthM ?? 0) / 2];
  const points = [
    ...layout.main,
    ...(layout.channel ?? []),
    ...layout.houses.flatMap((h) => [
      { x: h.x - halfW, y: h.y - halfL },
      { x: h.x + halfW, y: h.y + halfL },
    ]),
  ];
  const margin = pond ? POND_MARGIN_M : MARGIN_M;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs) - margin;
  const width = Math.max(...xs) + margin - minX;
  const middle = (Math.min(...ys) + Math.max(...ys)) / 2;
  const height = Math.max(pond ? 0 : MIN_HEIGHT_M, Math.max(...ys) - Math.min(...ys) + 2 * margin);
  return { minX, minY: middle - height / 2, widthM: width, heightM: height };
}
