/**
 * Kelompok B — geometri dan elevasi. docs/ENGINEERING_RULES.md §3.
 *
 * ENG-008 adalah **murni heuristik gambar**: sistem tidak tahu denah sebenarnya,
 * jadi semua node yang dihasilkan bertanda `ASSUMED`. ENG-011 ("toren atap pada hunian cukup tanpa
 * pompa pendorong") dihapus 2026-10-12: tekanan dari toren kini dihitung (ENG-703).
 */

import { localized, requireInt, requireNumber, type RuleVersion } from '../rule.js';

const PENDING = 'REQUIRES_DOMAIN_VALIDATION' as const;

/** ENG-004 · Tinggi antar lantai default, bila pengguna tidak memberi nilai. */
export const ENG_004: RuleVersion<Record<string, never>, { readonly floorHeightM: number }> = {
  ruleId: 'ENG-004',
  version: 1,
  category: 'geometry',
  parseInput: () => ({}),
  compute: () => ({ floorHeightM: 3.5 }),
  sourceReference:
    'Kedua prototipe; tampil di judul skema sebagai "TINGGI LANTAI · 3,50 M · ASUMSI"',
  validationStatus: PENDING,
  testCases: [{ name: 'default 3,5 meter', input: {}, expected: { floorHeightM: 3.5 } }],
  explain: (_input, output, locale) =>
    localized(locale, {
      id: `Tinggi antar lantai diasumsikan ${output.floorHeightM} meter.`,
      en: `Floor-to-floor height is assumed to be ${output.floorHeightM} meters.`,
    }),
};

/**
 * Letak titik air per lantai yang ditentukan pengguna sendiri (seret di skema). Tiap daftar urut
 * dari lantai 1. Daftar yang panjangnya bukan jumlah lantai, atau jumlahnya bukan total alatnya,
 * tidak dipakai: total di kebutuhan bisa berubah setelah letaknya diatur, dan total itulah yang
 * benar.
 */
export interface FloorPlacement {
  readonly bathrooms?: readonly number[];
  readonly basins?: readonly number[];
  readonly kitchens?: readonly number[];
  /** Keran luar dan keran tambahan, digabung. */
  readonly taps?: readonly number[];
  readonly washingMachines?: readonly number[];
}

export const FLOOR_PLACEMENT_KINDS = [
  'bathrooms',
  'basins',
  'kitchens',
  'taps',
  'washingMachines',
] as const;

export interface FloorPlanInput {
  readonly floors: number;
  readonly bathrooms: number;
  readonly basins: number;
  readonly kitchens: number;
  /** Keran di luar rumah (taman, cuci kendaraan) — di lantai dasar. */
  readonly outdoorTaps?: number;
  /** Keran tambahan di dalam rumah (ruang cuci, dapur atas) — di lantai teratas. */
  readonly upperFloorTaps?: number;
  /** Mesin cuci — di lantai dasar bersama ruang servis (smoke test 13 Nov 2026, temuan 9). */
  readonly washingMachines?: number;
  /** Floor drain balkon — di lantai teratas, tempat balkon biasanya berada. */
  readonly balconyFloorDrains?: number;
  /** Letak yang diatur pengguna — menggantikan sebaran perkiraan untuk alat yang disebutnya. */
  readonly placement?: FloorPlacement;
  readonly floorHeightM: number;
}

export interface FloorNode {
  readonly floor: number;
  readonly bathrooms: number;
  readonly basins: number;
  readonly kitchens: number;
  /** Keran tambahan di lantai ini: keran luar di lantai dasar, keran tambahan di lantai teratas. */
  readonly taps: number;
  /**
   * Mesin cuci dan floor drain balkon di lantai ini — ditulis hanya bila ada, supaya rencana
   * lantai rumah tanpa keduanya tetap berbentuk sama seperti sebelum keduanya bisa diinput.
   */
  readonly washingMachines?: number;
  readonly balconyFloorDrains?: number;
  /** Meter dari lantai dasar. */
  readonly elevationM: number;
}

export interface FloorPlanResult {
  readonly floorsPlan: readonly FloorNode[];
}

/**
 * ENG-008 · Distribusi titik air antar lantai.
 *
 * Batas 3 lantai pada prototipe **tidak** dibawa: itu keterbatasan rendering, bukan
 * aturan teknik (OQ-33).
 *
 * Pembagian sisa jatuh ke lantai teratas (`ceil` di lantai teratas, `floor` di bawah)
 * mengikuti prototipe. Itu pilihan gambar, bukan temuan teknik — dan karena itulah
 * seluruh keluarannya asumsi.
 */
/**
 * Bagi `total` ke `floors` lantai sama rata; sisanya satu-satu mulai dari lantai teratas
 * (`'top'`) atau dari lantai 1 (`'bottom'`). Jumlahnya selalu sama dengan `total` — inilah yang
 * dilanggar v1 (laporan SNTY-2026-10-0015: 1 wastafel di 2 lantai menjadi 2).
 * Hasil urut dari lantai teratas, sama dengan `floorsPlan`.
 */
export function distributeAcrossFloors(
  total: number,
  floors: number,
  remainderTo: 'top' | 'bottom',
): readonly number[] {
  const base = Math.floor(total / floors);
  const remainder = total - base * floors;
  return Array.from({ length: floors }, (_, k) => {
    // k = 0 adalah lantai teratas.
    const fromTop = remainderTo === 'top' ? k : floors - 1 - k;
    return base + (fromTop < remainder ? 1 : 0);
  });
}

function parsePlacement(raw: unknown): FloorPlacement {
  const o = (raw ?? {}) as Record<string, unknown>;
  const placement: Record<string, readonly number[]> = {};
  for (const kind of FLOOR_PLACEMENT_KINDS) {
    const list = o[kind];
    if (list === undefined) continue;
    if (!Array.isArray(list)) throw new Error(`ENG-008: placement.${kind} harus daftar angka`);
    placement[kind] = list.map((n, i) =>
      requireInt('ENG-008', `placement.${kind}[${i}]`, n, { max: 200 }),
    );
  }
  return placement;
}

/** Letak pengguna untuk satu jenis alat, urut dari lantai teratas — atau `null` bila tidak berlaku. */
function placedFromTop(
  list: readonly number[] | undefined,
  total: number,
  floors: number,
): readonly number[] | null {
  if (list === undefined || list.length !== floors) return null;
  if (list.reduce((sum, n) => sum + n, 0) !== total) return null;
  return [...list].reverse();
}

export const ENG_008: RuleVersion<FloorPlanInput, FloorPlanResult> = {
  ruleId: 'ENG-008',
  // v5 (pemilik 2026-12-10): letak yang diatur pengguna di skema dipakai apa adanya; sebaran
  // perkiraan hanya untuk alat yang letaknya belum ia atur.
  // v4 (smoke test 13 Nov 2026, temuan 9): mesin cuci di lantai dasar, floor drain balkon di
  // lantai teratas — keduanya hanya ditulis bila ada.
  // v3 (P33-04, masukan sales 2026-11-03): keran tambahan ikut sebarannya — keran luar di lantai
  // dasar, keran tambahan di lantai teratas.
  // v2 (2026-10-13, laporan SNTY-2026-10-0015): jumlah per lantai selalu sama dengan masukan —
  // v1 memberi setiap lantai minimal 1 wastafel dan membulatkan per lantai. Sisa kamar mandi ke
  // lantai teratas, sisa wastafel ke lantai 1, dapur di lantai 1 (keputusan pemilik 2026-10-13).
  version: 5,
  category: 'geometry',
  parseInput: (raw) => {
    const o = (raw ?? {}) as Record<string, unknown>;
    return {
      floors: requireInt('ENG-008', 'floors', o['floors'], { min: 1, max: 50 }),
      bathrooms: requireInt('ENG-008', 'bathrooms', o['bathrooms'], { max: 200 }),
      basins: requireInt('ENG-008', 'basins', o['basins'], { max: 200 }),
      kitchens: requireInt('ENG-008', 'kitchens', o['kitchens'], { max: 100 }),
      ...(o['outdoorTaps'] === undefined
        ? {}
        : { outdoorTaps: requireInt('ENG-008', 'outdoorTaps', o['outdoorTaps'], { max: 50 }) }),
      ...(o['upperFloorTaps'] === undefined
        ? {}
        : {
            upperFloorTaps: requireInt('ENG-008', 'upperFloorTaps', o['upperFloorTaps'], {
              max: 50,
            }),
          }),
      ...(o['washingMachines'] === undefined
        ? {}
        : {
            washingMachines: requireInt('ENG-008', 'washingMachines', o['washingMachines'], {
              max: 50,
            }),
          }),
      ...(o['balconyFloorDrains'] === undefined
        ? {}
        : {
            balconyFloorDrains: requireInt(
              'ENG-008',
              'balconyFloorDrains',
              o['balconyFloorDrains'],
              { max: 50 },
            ),
          }),
      ...(o['placement'] === undefined ? {} : { placement: parsePlacement(o['placement']) }),
      floorHeightM: requireNumber('ENG-008', 'floorHeightM', o['floorHeightM'], {
        min: 2,
        max: 10,
      }),
    };
  },
  compute: (input) => {
    const placed = input.placement ?? {};
    const tapTotal = (input.outdoorTaps ?? 0) + (input.upperFloorTaps ?? 0);
    const washerTotal = input.washingMachines ?? 0;
    const bathrooms =
      placedFromTop(placed.bathrooms, input.bathrooms, input.floors) ??
      distributeAcrossFloors(input.bathrooms, input.floors, 'top');
    const basins =
      placedFromTop(placed.basins, input.basins, input.floors) ??
      distributeAcrossFloors(input.basins, input.floors, 'bottom');
    const kitchens = placedFromTop(placed.kitchens, input.kitchens, input.floors);
    const taps = placedFromTop(placed.taps, tapTotal, input.floors);
    const washers = placedFromTop(placed.washingMachines, washerTotal, input.floors);
    // Keran tambahan duduk di lantai yang disebut namanya: keran luar di lantai dasar bersama
    // dapur, keran tambahan di lantai teratas — di rumah satu lantai keduanya di lantai yang sama
    // (masukan sales 2026-11-03: "pilihan titik air tambahan, kayak keran di luar, atau keran di
    // lantai atas").
    const top = input.floors;
    const plan: FloorNode[] = bathrooms.map((count, k) => {
      const floor = input.floors - k;
      return {
        floor,
        bathrooms: count,
        basins: basins[k]!,
        kitchens: kitchens ? kitchens[k]! : floor === 1 ? input.kitchens : 0,
        taps: taps
          ? taps[k]!
          : (floor === 1 ? (input.outdoorTaps ?? 0) : 0) +
            (floor === top ? (input.upperFloorTaps ?? 0) : 0),
        // Mesin cuci di lantai dasar (ruang servis), floor drain balkon di lantai teratas.
        // Keduanya ditulis hanya bila ada.
        ...(washers
          ? washers[k]! > 0
            ? { washingMachines: washers[k]! }
            : {}
          : floor === 1 && washerTotal > 0
            ? { washingMachines: washerTotal }
            : {}),
        ...(floor === top && (input.balconyFloorDrains ?? 0) > 0
          ? { balconyFloorDrains: input.balconyFloorDrains }
          : {}),
        elevationM: (floor - 1) * input.floorHeightM,
      };
    });
    return { floorsPlan: plan };
  },
  sourceReference:
    'Sebaran perkiraan tanpa denah: dibagi rata per lantai; sisa kamar mandi ke lantai teratas, sisa wastafel ke lantai 1, dapur di lantai 1 (keputusan pemilik 2026-10-13); mesin cuci di lantai dasar dan floor drain balkon di lantai teratas (menunggu validasi, OQ-99); letak yang diatur pengguna di skema dipakai apa adanya (pemilik 2026-12-10)',
  validationStatus: PENDING,
  testCases: [
    {
      name: 'contoh board: 2 lantai, 3 kamar mandi, 4 wastafel, 1 dapur',
      input: { floors: 2, bathrooms: 3, basins: 4, kitchens: 1, floorHeightM: 3.5 },
      expected: {
        floorsPlan: [
          { floor: 2, bathrooms: 2, basins: 2, kitchens: 0, taps: 0, elevationM: 3.5 },
          { floor: 1, bathrooms: 1, basins: 2, kitchens: 1, taps: 0, elevationM: 0 },
        ],
      },
    },
    {
      name: 'laporan 0015: 2 lantai, 2 kamar mandi, 1 wastafel, 1 dapur → wastafel tetap satu, di lantai 1',
      input: { floors: 2, bathrooms: 2, basins: 1, kitchens: 1, floorHeightM: 3.5 },
      expected: {
        floorsPlan: [
          { floor: 2, bathrooms: 1, basins: 0, kitchens: 0, taps: 0, elevationM: 3.5 },
          { floor: 1, bathrooms: 1, basins: 1, kitchens: 1, taps: 0, elevationM: 0 },
        ],
      },
    },
    {
      name: '3 lantai, 5 kamar mandi, 4 wastafel → 2/2/1 kamar mandi dari atas, 1/1/2 wastafel',
      input: { floors: 3, bathrooms: 5, basins: 4, kitchens: 1, floorHeightM: 3.5 },
      expected: {
        floorsPlan: [
          { floor: 3, bathrooms: 2, basins: 1, kitchens: 0, taps: 0, elevationM: 7 },
          { floor: 2, bathrooms: 2, basins: 1, kitchens: 0, taps: 0, elevationM: 3.5 },
          { floor: 1, bathrooms: 1, basins: 2, kitchens: 1, taps: 0, elevationM: 0 },
        ],
      },
    },
    {
      name: 'satu lantai: semuanya di lantai dasar, elevasi nol',
      input: { floors: 1, bathrooms: 2, basins: 1, kitchens: 1, floorHeightM: 3.5 },
      expected: {
        floorsPlan: [{ floor: 1, bathrooms: 2, basins: 1, kitchens: 1, taps: 0, elevationM: 0 }],
      },
    },
    {
      name: 'keran tambahan: keran luar di lantai 1, keran lantai atas di lantai teratas',
      input: {
        floors: 2,
        bathrooms: 2,
        basins: 2,
        kitchens: 1,
        outdoorTaps: 1,
        upperFloorTaps: 2,
        floorHeightM: 3.5,
      },
      expected: {
        floorsPlan: [
          { floor: 2, bathrooms: 1, basins: 1, kitchens: 0, taps: 2, elevationM: 3.5 },
          { floor: 1, bathrooms: 1, basins: 1, kitchens: 1, taps: 1, elevationM: 0 },
        ],
      },
    },
    {
      name: 'mesin cuci di lantai dasar, floor drain balkon di lantai teratas',
      input: {
        floors: 2,
        bathrooms: 2,
        basins: 2,
        kitchens: 1,
        washingMachines: 1,
        balconyFloorDrains: 2,
        floorHeightM: 3.5,
      },
      expected: {
        floorsPlan: [
          {
            floor: 2,
            bathrooms: 1,
            basins: 1,
            kitchens: 0,
            taps: 0,
            balconyFloorDrains: 2,
            elevationM: 3.5,
          },
          {
            floor: 1,
            bathrooms: 1,
            basins: 1,
            kitchens: 1,
            taps: 0,
            washingMachines: 1,
            elevationM: 0,
          },
        ],
      },
    },
    {
      name: 'letak dari pengguna: dapur dan mesin cuci di lantai 2, sisanya sebaran perkiraan',
      input: {
        floors: 2,
        bathrooms: 2,
        basins: 2,
        kitchens: 1,
        washingMachines: 1,
        placement: { kitchens: [0, 1], washingMachines: [0, 1] },
        floorHeightM: 3.5,
      },
      expected: {
        floorsPlan: [
          {
            floor: 2,
            bathrooms: 1,
            basins: 1,
            kitchens: 1,
            taps: 0,
            washingMachines: 1,
            elevationM: 3.5,
          },
          { floor: 1, bathrooms: 1, basins: 1, kitchens: 0, taps: 0, elevationM: 0 },
        ],
      },
    },
    {
      name: 'letak yang jumlahnya tidak lagi cocok dengan total diabaikan',
      input: {
        floors: 2,
        bathrooms: 3,
        basins: 2,
        kitchens: 1,
        placement: { bathrooms: [1, 1], kitchens: [0, 1, 0] },
        floorHeightM: 3.5,
      },
      expected: {
        floorsPlan: [
          { floor: 2, bathrooms: 2, basins: 1, kitchens: 0, taps: 0, elevationM: 3.5 },
          { floor: 1, bathrooms: 1, basins: 1, kitchens: 1, taps: 0, elevationM: 0 },
        ],
      },
    },
    {
      name: 'rumah satu lantai: keran luar dan keran tambahan duduk di lantai yang sama',
      input: {
        floors: 1,
        bathrooms: 1,
        basins: 1,
        kitchens: 1,
        outdoorTaps: 1,
        upperFloorTaps: 1,
        floorHeightM: 3,
      },
      expected: {
        floorsPlan: [{ floor: 1, bathrooms: 1, basins: 1, kitchens: 1, taps: 2, elevationM: 0 }],
      },
    },
  ],
  explain: (input, output, locale) =>
    localized(locale, {
      id:
        `Titik air disebar ke ${input.floors} lantai karena denahnya belum ada: ${output.floorsPlan
          .map(
            (f) =>
              `lantai ${f.floor} ${f.bathrooms} kamar mandi, ${f.basins} wastafel${f.kitchens > 0 ? `, ${f.kitchens} dapur` : ''}`,
          )
          .join('; ')} (sisa kamar mandi di lantai atas, sisa wastafel di lantai 1). ` +
        `Lantai teratas berada pada ${output.floorsPlan[0]?.elevationM ?? 0} meter dari lantai dasar.`,
      en:
        `Water outlets are spread over ${input.floors} floors because the floor plan is not available yet: ${output.floorsPlan
          .map(
            (f) =>
              `floor ${f.floor} ${f.bathrooms} bathrooms, ${f.basins} basins${f.kitchens > 0 ? `, ${f.kitchens} kitchens` : ''}`,
          )
          .join('; ')} (extra bathrooms on the upper floor, extra basins on floor 1). ` +
        `The top floor is ${output.floorsPlan[0]?.elevationM ?? 0} meters above the ground floor.`,
    }),
};

export const GROUP_B = [ENG_004, ENG_008];
