/**
 * Rincian per lantai di dalam satu pesan: "lantai pertama 1 kamar mandi, 1 tempat cuci piring,
 * keran di teras, lantai kedua 1 kamar mandi sama keran di terasnya".
 *
 * Produksi 2026-12-09: pesan itu tercatat 1 kamar mandi. Pembaca jumlah mengumpulkan angka yang
 * BERBEDA lalu menjumlahkannya, jadi "1 kamar mandi" di dua lantai terlihat seperti satu — dan
 * keran yang disebut tanpa angka di tiap lantai tidak tercatat sama sekali. Di sini pesannya
 * dipotong per lantai yang disebut namanya, tiap potong dihitung sendiri, dan hasilnya dua hal:
 * total tiap alat, dan letaknya per lantai (`fixtures.floorPlacement`).
 *
 * Ini pembaca nilai — nomor lantai dan jumlah alat — bukan penebak maksud pengguna.
 */
import type { FloorPlacement, FloorPlacementKind } from '@snouty/shared-types';

const ORDINALS: ReadonlyArray<readonly [number, string]> = [
  [1, 'pertama|kesatu|satu|dasar|bawah|1'],
  [2, 'kedua|dua|2'],
  [3, 'ketiga|tiga|3'],
  [4, 'keempat|empat|4'],
  [5, 'kelima|lima|5'],
  [6, 'keenam|enam|6'],
];
const ENGLISH_ORDINALS: ReadonlyArray<readonly [number, string]> = [
  [1, 'ground|first|1st'],
  [2, 'second|2nd'],
  [3, 'third|3rd'],
  [4, 'fourth|4th'],
  [5, 'fifth|5th'],
];
const TOP = 'atas|teratas';
const ENGLISH_TOP = 'top|upper';

const NAMES = [...ORDINALS.map(([, words]) => words), TOP].join('|');
const ENGLISH_NAMES = [...ENGLISH_ORDINALS.map(([, words]) => words), ENGLISH_TOP].join('|');
const COUNT_WORDS = 'satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh';

/**
 * Nama lantai SESUDAH kata "lantai". Angka di depannya adalah jumlah lantai, bukan nama: di
 * "rumah 2 lantai 3 kamar mandi" tidak ada "lantai 3".
 */
const FLOOR_NAME = new RegExp(
  String.raw`(?<!\d\s{0,2})(?<!\b(?:${COUNT_WORDS})\s)\b(?:lantai|lt\.?)\s*(?:ke-?\s*)?(${NAMES})\b` +
    String.raw`|\b(${ENGLISH_NAMES})\s+floor\b` +
    String.raw`|\bfloor\s+(\d)\b`,
  'gi',
);

function levelOf(name: string, floors: number | undefined): number | undefined {
  const word = name.toLowerCase();
  const matches = (words: string) => new RegExp(`^(?:${words})$`).test(word);
  if (matches(TOP) || matches(ENGLISH_TOP)) return floors;
  if (/^\d$/.test(word)) return Number(word);
  return [...ORDINALS, ...ENGLISH_ORDINALS].find(([, words]) => matches(words))?.[0];
}

export interface FloorBreakdown {
  readonly floors: number;
  /** Jumlah per lantai, urut dari lantai 1, hanya untuk alat yang disebut. */
  readonly placement: FloorPlacement;
}

/**
 * `countIn` menghitung satu jenis alat di dalam satu potong kalimat — milik pemanggil, supaya
 * kosakata alatnya tetap satu tempat dengan pembaca jumlah yang lain.
 *
 * `undefined` bila pesannya tidak menyebut sedikitnya dua lantai dengan namanya, atau tidak ada
 * alat yang terbaca: pesan seperti itu dibaca pembaca jumlah biasa.
 */
export function floorBreakdown(
  message: string,
  statedFloors: number | undefined,
  kinds: readonly FloorPlacementKind[],
  countIn: (segment: string, kind: FloorPlacementKind) => number,
): FloorBreakdown | undefined {
  const marks: { level: number; start: number; end: number }[] = [];
  for (const match of message.matchAll(FLOOR_NAME)) {
    const level = levelOf(match[1] ?? match[2] ?? match[3] ?? '', statedFloors);
    if (level === undefined || level < 1) return undefined; // "lantai atas" tanpa jumlah lantai
    marks.push({ level, start: match.index, end: match.index + match[0].length });
  }
  const named = new Set(marks.map((mark) => mark.level));
  if (named.size < 2) return undefined;
  const floors = Math.max(statedFloors ?? 0, ...named);
  if (floors > 50) return undefined;

  const placement: Partial<Record<FloorPlacementKind, number[]>> = {};
  marks.forEach((mark, index) => {
    const segment = message.slice(mark.end, marks[index + 1]?.start ?? message.length);
    for (const kind of kinds) {
      const count = countIn(segment, kind);
      if (count <= 0) continue;
      const perFloor = (placement[kind] ??= Array.from({ length: floors }, () => 0));
      perFloor[mark.level - 1]! += count;
    }
  });
  return Object.keys(placement).length === 0 ? undefined : { floors, placement };
}

/** Satu alat disebut menempel pada satu lantai yang bertanda letak. */
export interface LocatedFixture<K extends string> {
  readonly kind: K;
  readonly level: number;
  /** Angka yang menempel pada alatnya; tanpa angka berarti satu. */
  readonly count: number;
}

/**
 * Lantai dengan penanda letaknya — "di lantai 2", "ke lantai atas", "lantai 2 ada", "on the second
 * floor". Tanpa penanda, "rumah lantai 2" (rumah dua lantai) terbaca sebagai letak.
 */
const LOCATED =
  String.raw`(?:\b(?:di|ke|pada|yang|untuk|khusus|buat)\s+(?:lantai|lt\.?)\s*(?:ke-?\s*)?(?<a>${NAMES})\b` +
  String.raw`|\b(?:lantai|lt\.?)\s*(?<b>${NAMES})\s*(?:-?nya)?\s+(?:ada|punya|terdapat|berisi)\b` +
  String.raw`|\b(?:on|to|at)\s+(?:the\s+)?(?<c>${ENGLISH_NAMES})\s+floor\b` +
  String.raw`|\b(?:on|to|at)\s+floor\s+(?<d>\d)\b)`;

/**
 * Alat yang disebut MENEMPEL pada lantai bertanda letak: di depannya ("dapur ke lantai 2", "1
 * kamar mandi di lantai 2") atau sesudahnya ("yang lantai 2 ada 2 kamar mandi"). Alat lain di
 * kalimat yang sama tidak ikut: di "2 kamar mandi, dapur di lantai 2" hanya dapurnya yang berletak.
 */
export function locatedFixtures<K extends string>(
  message: string,
  floors: number | undefined,
  nouns: Readonly<Record<K, string>>,
): readonly LocatedFixture<K>[] {
  const found: LocatedFixture<K>[] = [];
  const text = message.toLowerCase();
  for (const [kind, noun] of Object.entries(nouns) as [K, string][]) {
    const before = new RegExp(
      String.raw`(?:(\d{1,2})\s*(?:buah\s+)?)?\b(?:${noun})(?:nya)?\s+(?:[a-z]+\s+){0,2}?${LOCATED}`,
      'g',
    );
    const after = new RegExp(
      String.raw`${LOCATED}\s*(?:[a-z]+\s+){0,2}?(?:(\d{1,2})\s*(?:buah\s+)?)?(?:${noun})\b`,
      'g',
    );
    for (const [pattern, countAt] of [
      [before, 'first'],
      [after, 'last'],
    ] as const) {
      for (const match of text.matchAll(pattern)) {
        const groups = match.groups ?? {};
        const name = groups['a'] ?? groups['b'] ?? groups['c'] ?? groups['d'];
        const level = name === undefined ? undefined : levelOf(name, floors);
        if (level === undefined) continue;
        const digits = countAt === 'first' ? match[1] : match[match.length - 1];
        // Kelompok bernama ikut terhitung di ujung larik; angka jumlah selalu satu atau dua digit.
        const count = digits !== undefined && /^\d{1,2}$/.test(digits) ? Number(digits) : 1;
        if (!found.some((f) => f.kind === kind && f.level === level)) {
          found.push({ kind, level, count });
        }
      }
    }
  }
  return found;
}

/**
 * Letak yang boleh diselingi satu kata tempat — "di teras lantai 2", "ke balkon lantai atas".
 */
const LOCATED_LOOSE =
  String.raw`(?:\b(?:di|ke|pada|untuk|buat)\s+(?:[a-z]+\s+)?(?:lantai|lt\.?)\s*(?:ke-?\s*)?(?<a>${NAMES})\b` +
  String.raw`|\b(?:on|to|at)\s+(?:the\s+)?(?<c>${ENGLISH_NAMES})\s+floor\b` +
  String.raw`|\b(?:on|to|at)\s+(?:the\s+)?(?:[a-z]+\s+)?(?:on\s+)?floor\s+(?<d>\d)\b)`;

/** Satu lantai yang disebut sebagai LETAK, dan angka lain yang ikut disebut di pesannya. */
export function locatedFloor(
  message: string,
  floors: number | undefined,
): { readonly level: number; readonly count: number } | undefined {
  const text = message.toLowerCase();
  const match = new RegExp(LOCATED_LOOSE).exec(text);
  const groups = match?.groups ?? {};
  const name = groups['a'] ?? groups['c'] ?? groups['d'];
  const level = name === undefined ? undefined : levelOf(name, floors);
  if (match === null || level === undefined) return undefined;
  // Satu-satunya angka lain di pesan adalah jumlahnya ("tambahkan 2 titik di lantai 2").
  const rest = text.replace(match[0], ' ').match(/\b\d{1,2}\b/g) ?? [];
  return { level, count: rest.length === 1 ? Number(rest[0]) : 1 };
}

/**
 * Pesannya menyebut sebuah lantai dengan NAMANYA ("lantai 2", "lantai atas") — itu letak, bukan
 * jumlah lantai. "2 lantai" dan "satu lantai lagi" tidak ikut.
 */
export function namesAFloor(message: string): boolean {
  return new RegExp(FLOOR_NAME.source, 'i').test(message);
}
