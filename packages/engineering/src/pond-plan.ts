/**
 * Denah kolam: kolam digambar sesuai ukurannya, pipa masuk dari sumber, dan saluran buang di sisi
 * seberangnya, semuanya dalam METER (uji tim 2026-12-30: "denahnya masih seperti topologi"). Jalur
 * dan jumlah bahannya dibaca dari denah ini, sama seperti denah cluster (`site-plan.ts`).
 * **Fungsi murni**, tanpa dependensi: dipakai engine maupun layar.
 */
import { measureSitePlan, type PlanPoint, type SitePlanLayout } from './site-plan.js';

export interface PondPlanLayout {
  /** Pipa masuk; titik pertama adalah sumber air. */
  readonly main: readonly PlanPoint[];
  /** Titik tengah tiap kolam. Nama kuncinya sama dengan denah cluster supaya layarnya satu. */
  readonly houses: readonly PlanPoint[];
  /** Garis saluran buang (bukan pipa). */
  readonly channel: readonly PlanPoint[];
}

export interface PondSize {
  readonly lengthM: number;
  readonly widthM: number;
  readonly depthM: number;
}

export interface PipeRun {
  readonly from: PlanPoint;
  readonly to: PlanPoint;
}

export interface PondPlanMeasure {
  /** Pipa masuk dari sumber sampai kolam terakhir. */
  readonly mainLengthM: number;
  /** Turunan dari pipa masuk ke bibir tiap kolam. */
  readonly inletRuns: readonly PipeRun[];
  readonly connectionTotalM: number;
  /** Pipa kuras mendatar dari tengah kolam ke saluran buang. */
  readonly drainRuns: readonly PipeRun[];
  readonly drainTotalM: number;
  readonly bends: number;
  /** Jarak menyusuri pipa dari sumber ke sambungan kolam pertama. */
  readonly approachM: number;
}

/** Kolam yang masih digambar satu per satu; di atas ini denahnya tidak terbaca. */
export const MAX_PLAN_PONDS = 40;
/** Jarak pipa masuk ke bibir kolam pada denah awal. */
export const POND_INLET_DROP_M = 2;
/** Bagian pipa kuras yang menembus dinding sampai ke saluran. */
const DRAIN_BEYOND_WALL_M = 1;
/** Pipa tegak kuras menonjol di atas muka air. */
const STANDPIPE_ABOVE_WATER_M = 0.3;

const round1 = (value: number) => Math.round(value * 10) / 10;
const distance = (a: PlanPoint, b: PlanPoint) => Math.hypot(b.x - a.x, b.y - a.y);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function nearestOnSegment(p: PlanPoint, a: PlanPoint, b: PlanPoint): PlanPoint {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const squared = dx * dx + dy * dy;
  if (squared === 0) return a;
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / squared, 0, 1);
  return { x: a.x + t * dx, y: a.y + t * dy };
}

interface Tap extends PipeRun {
  readonly segment: number;
}

/** Turunan terpendek dari jalur pipa ke tepi satu kolam; di titik terpendek itu tee-nya dipasang. */
function inletRun(centre: PlanPoint, size: PondSize, main: readonly PlanPoint[]): Tap {
  const [halfW, halfL] = [size.widthM / 2, size.lengthM / 2];
  const onPond = (p: PlanPoint): PlanPoint => ({
    x: clamp(p.x, centre.x - halfW, centre.x + halfW),
    y: clamp(p.y, centre.y - halfL, centre.y + halfL),
  });
  let best: Tap | null = null;
  for (let segment = 0; segment < main.length - 1; segment += 1) {
    const [a, b] = [main[segment]!, main[segment + 1]!];
    // Jarak ke persegi itu cembung sepanjang ruas: proyeksi bolak-balik menuju titik terdekatnya.
    let from = nearestOnSegment(centre, a, b);
    for (let i = 0; i < 40; i += 1) from = nearestOnSegment(onPond(from), a, b);
    const candidate = { from, to: onPond(from), segment };
    if (best === null || distance(from, candidate.to) < distance(best.from, best.to) - 1e-6) {
      best = candidate;
    }
  }
  return best!;
}

function nearestOnLine(p: PlanPoint, line: readonly PlanPoint[]): PlanPoint {
  let best = line[0]!;
  for (let i = 1; i < line.length; i += 1) {
    const point = nearestOnSegment(p, line[i - 1]!, line[i]!);
    if (distance(p, point) < distance(p, best)) best = point;
  }
  return best;
}

export function measurePondPlan(layout: PondPlanLayout, size: PondSize): PondPlanMeasure {
  const { main, houses, channel } = layout;
  const { mainLengthM, bends } = measureSitePlan({ main, houses: [] });
  const inletRuns = houses.map((centre) => inletRun(centre, size, main));
  const drainRuns = houses.map((centre) => ({ from: centre, to: nearestOnLine(centre, channel) }));
  const total = (runs: readonly PipeRun[]) =>
    round1(runs.reduce((sum, run) => sum + distance(run.from, run.to), 0));
  const along = (tap: Tap) => {
    let length = distance(main[tap.segment]!, tap.from);
    for (let i = 1; i <= tap.segment; i += 1) length += distance(main[i - 1]!, main[i]!);
    return length;
  };
  return {
    mainLengthM,
    inletRuns: inletRuns.map(({ from, to }) => ({ from, to })),
    connectionTotalM: total(inletRuns),
    drainRuns,
    drainTotalM: total(drainRuns),
    bends,
    approachM: round1(Math.min(...inletRuns.map(along))),
  };
}

/** Seluruh pipa kuras termasuk pipa tegak di dalam tiap kolam. */
export function pondDrainMeters(ponds: number, depthM: number, drainTotalM: number): number {
  return round1(ponds * (depthM + STANDPIPE_ABOVE_WATER_M) + drainTotalM);
}

export interface PondRowInput {
  readonly ponds: number;
  readonly lengthM: number;
  readonly widthM: number;
  /** Jarak sumber air ke kolam pertama. */
  readonly routeLengthM: number;
  /** Jarak antar kolam yang berderet. */
  readonly gapM: number;
}

/** Panjang deret kolam tanpa denah tergambar: kolamnya terlalu banyak untuk digambar. */
export function pondRowLengths(input: PondRowInput) {
  return {
    mainLengthM: round1(input.routeLengthM + (input.ponds - 1) * (input.widthM + input.gapM)),
    connectionTotalM: round1(input.ponds * POND_INLET_DROP_M),
    drainTotalM: round1(input.ponds * (input.lengthM / 2 + DRAIN_BEYOND_WALL_M)),
    bends: 0,
  };
}

/** Denah awal: kolam berderet, pipa masuk di satu sisi dan saluran buang di sisi seberangnya. */
export function defaultPondPlan(input: PondRowInput): PondPlanLayout {
  const { ponds, lengthM, widthM, routeLengthM, gapM } = input;
  const houses = Array.from({ length: ponds }, (_, i) => ({
    x: routeLengthM + i * (widthM + gapM),
    y: POND_INLET_DROP_M + lengthM / 2,
  }));
  const last = houses[houses.length - 1]!;
  const channelY = POND_INLET_DROP_M + lengthM + DRAIN_BEYOND_WALL_M;
  return {
    main: [
      { x: 0, y: 0 },
      { x: last.x, y: 0 },
    ],
    houses,
    channel: [
      { x: routeLengthM - widthM / 2, y: channelY },
      { x: last.x + widthM / 2, y: channelY },
    ],
  };
}

/** Denah yang tersimpan hanya berlaku untuk kolam bila saluran buangnya ikut tercatat. */
export function isPondPlan(
  layout: SitePlanLayout & { readonly channel?: readonly PlanPoint[] | undefined },
): layout is PondPlanLayout {
  return layout.channel !== undefined && layout.channel.length >= 2;
}
