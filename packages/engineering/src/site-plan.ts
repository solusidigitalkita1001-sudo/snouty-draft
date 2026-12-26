/**
 * Denah jaringan cluster: jalur pipa utama dan titik rumah dalam METER, bisa digeser pengguna
 * (permintaan pemilik 2026-12-26). Panjang pipa, tee, dan belokan dibaca dari denah ini, jadi gambar
 * dan daftar belanja tidak bisa bertentangan. **Fungsi murni**, tanpa dependensi: dipakai engine
 * maupun layar, supaya panjang yang tampil saat menggeser sama dengan yang dihitung.
 */

export interface PlanPoint {
  readonly x: number;
  readonly y: number;
}

export interface SitePlanLayout {
  /** Jalur pipa utama; titik pertama adalah sumber air. */
  readonly main: readonly PlanPoint[];
  /** Titik sambungan tiap rumah (meteran). */
  readonly houses: readonly PlanPoint[];
}

export interface SitePlanMeasure {
  readonly mainLengthM: number;
  readonly connectionTotalM: number;
  readonly longestConnectionM: number;
  /** Belokan pipa utama yang butuh elbow. */
  readonly bends: number;
  /** Titik pipa utama tempat tiap rumah disambung, urut seperti `houses`. */
  readonly taps: readonly PlanPoint[];
}

/** Rumah yang masih digambar satu per satu; di atas ini denahnya tidak terbaca. */
export const MAX_PLAN_HOUSES = 200;
/** Titik belok pipa utama yang boleh disimpan. */
export const MAX_PLAN_POINTS = 60;

/** Perubahan arah di bawah ini diikuti pipa tanpa elbow. */
const MIN_BEND_DEG = 10;
/** Rumah per sisi dalam satu deret sebelum denah awal melipat ke jalan berikutnya. */
const PAIRS_PER_ROW = 10;
/** Kedalaman rumah pada denah awal: jarak antar deret jalan. */
const HOUSE_DEPTH_M = 12;

const round1 = (value: number) => Math.round(value * 10) / 10;
const distance = (a: PlanPoint, b: PlanPoint) => Math.hypot(b.x - a.x, b.y - a.y);

function nearestOnSegment(p: PlanPoint, a: PlanPoint, b: PlanPoint): PlanPoint {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const squared = dx * dx + dy * dy;
  if (squared === 0) return a;
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / squared));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

function nearestTap(house: PlanPoint, main: readonly PlanPoint[]) {
  let best = { point: main[0]!, segment: 0 };
  for (let i = 1; i < main.length; i += 1) {
    const point = nearestOnSegment(house, main[i - 1]!, main[i]!);
    if (distance(house, point) < distance(house, best.point)) best = { point, segment: i - 1 };
  }
  return best;
}

/** Titik pipa utama yang terdekat dari sebuah rumah: di situ tee-nya dipasang. */
export function tapPoint(house: PlanPoint, main: readonly PlanPoint[]): PlanPoint {
  return nearestTap(house, main).point;
}

/** Ruas pipa utama tempat rumah itu tersambung (0 = dari titik pertama ke kedua). */
export function tapSegment(house: PlanPoint, main: readonly PlanPoint[]): number {
  return nearestTap(house, main).segment;
}

function isBend(a: PlanPoint, b: PlanPoint, c: PlanPoint): boolean {
  const before = distance(a, b);
  const after = distance(b, c);
  if (before === 0 || after === 0) return false;
  const cos = ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) / (before * after);
  return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI >= MIN_BEND_DEG;
}

export function measureSitePlan(layout: SitePlanLayout): SitePlanMeasure {
  const { main, houses } = layout;
  let length = 0;
  let bends = 0;
  for (let i = 1; i < main.length; i += 1) {
    length += distance(main[i - 1]!, main[i]!);
    if (i >= 2 && isBend(main[i - 2]!, main[i - 1]!, main[i]!)) bends += 1;
  }
  const taps = houses.map((house) => tapPoint(house, main));
  const runs = houses.map((house, i) => distance(house, taps[i]!));
  return {
    mainLengthM: round1(length),
    connectionTotalM: round1(runs.reduce((sum, run) => sum + run, 0)),
    longestConnectionM: round1(Math.max(0, ...runs)),
    bends,
    taps,
  };
}

export interface DefaultPlanInput {
  readonly connections: number;
  /** Panjang jalur yang disebut pengguna. */
  readonly statedLengthM: number;
  readonly lotWidthM: number;
  /** Jarak pipa utama ke meteran rumah. */
  readonly serviceLengthM: number;
}

/** Panjang jalan yang dilewati pipa supaya semua rumah di kedua sisinya tersambung. */
export function clusterFrontageM(connections: number, lotWidthM: number): number {
  return round1(Math.ceil(connections / 2) * lotWidthM);
}

/**
 * Bagian jalur dari sumber ke rumah pertama. Panjang yang kurang dari separuh deret rumahnya jelas
 * bukan jalur yang melewati semua rumah (laporan pemilik 2026-12-26: 12 rumah dihitung dengan pipa
 * 16 m), jadi dibaca sebagai jarak ke cluster-nya. Di atas itu yang disebut adalah jalurnya sendiri.
 */
export function approachLengthM(
  input: Pick<DefaultPlanInput, 'connections' | 'statedLengthM' | 'lotWidthM'>,
): number {
  const frontage = clusterFrontageM(input.connections, input.lotWidthM);
  return input.statedLengthM < frontage / 2 ? input.statedLengthM : 0;
}

/** Panjang pipa utama: yang disebut, tetapi tidak pernah lebih pendek dari deret rumahnya. */
export function clusterMainLengthM(
  input: Pick<DefaultPlanInput, 'connections' | 'statedLengthM' | 'lotWidthM'>,
): number {
  const frontage = clusterFrontageM(input.connections, input.lotWidthM);
  const approach = approachLengthM(input);
  return round1(approach > 0 ? approach + frontage : Math.max(input.statedLengthM, frontage));
}

/** Denah awal: rumah berhadapan di kedua sisi jalan, dilipat ke deret baru bila panjangnya cukup. */
export function defaultSitePlan(input: DefaultPlanInput): SitePlanLayout {
  const { connections, lotWidthM, serviceLengthM } = input;
  const total = clusterMainLengthM(input);
  const pairs = Math.ceil(connections / 2);
  const rowGap = 2 * serviceLengthM + HOUSE_DEPTH_M;
  let rows = Math.max(1, Math.ceil(pairs / PAIRS_PER_ROW));
  while (rows > 1 && pairs * lotWidthM + (rows - 1) * rowGap > total) rows -= 1;
  const perRow = Math.ceil(pairs / rows);
  const rowLength = perRow * lotWidthM;
  // Deret terakhir boleh lebih pendek; pipanya berhenti di rumah terakhir.
  const lastRowLength = (pairs - perRow * (rows - 1)) * lotWidthM;
  const used = rowLength * (rows - 1) + lastRowLength + (rows - 1) * rowGap;
  const lead = Math.max(0, total - used);

  const main: PlanPoint[] = [{ x: 0, y: 0 }];
  // Titik di mulut cluster: jalan rumahnya bisa digeser atau diputar tanpa membawa sumber airnya.
  if (lead > 0) main.push({ x: round1(lead), y: 0 });
  const houses: PlanPoint[] = [];
  for (let row = 0; row < rows; row += 1) {
    const forward = row % 2 === 0;
    const y = row * rowGap;
    const from = lead + (forward ? 0 : rowLength);
    const direction = forward ? 1 : -1;
    const length = row === rows - 1 ? lastRowLength : rowLength;
    if (row > 0) main.push({ x: round1(from), y });
    main.push({ x: round1(from + direction * length), y });
    for (let pair = 0; pair < length / lotWidthM && houses.length < connections; pair += 1) {
      const x = round1(from + direction * (pair + 0.5) * lotWidthM);
      houses.push({ x, y: y - serviceLengthM });
      if (houses.length < connections) houses.push({ x, y: y + serviceLengthM });
    }
  }
  return { main, houses };
}
