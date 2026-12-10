/**
 * Letak titik air per lantai (`fixtures.floorPlacement`) — bagian yang butuh kebutuhan tercatat.
 *
 * Tiga hal, semuanya fungsi murni:
 *
 *   - letak yang berlaku sekarang untuk tiap alat (yang diatur pengguna, atau sebaran perkiraan
 *     ENG-008 bila belum diatur);
 *   - letak baru ketika sebuah pesan menyebut SATU lantai bersama alatnya ("pindahkan dapur ke
 *     lantai 2", "yang lantai 2 ada 2 kamar mandi", "tambah 1 kamar mandi di lantai 2") — di
 *     produksi 2026-12-09 permintaan pertama diabaikan dua kali berturut-turut;
 *   - kalimat yang mengucapkan letaknya, supaya giliran yang hanya memindah tidak dijawab dengan
 *     daftar yang sama persis seperti sebelumnya.
 */
import { ENG_008 } from '@snouty/engineering';
import type {
  FloorPlacement,
  FloorPlacementKind,
  Locale,
  RequirementFieldPath,
  RequirementState,
} from '@snouty/shared-types';
import type { FieldUpdate } from './context-merger.js';

export const PLACEMENT_KINDS: readonly FloorPlacementKind[] = [
  'bathrooms',
  'basins',
  'kitchens',
  'taps',
  'washingMachines',
];

const number = (value: unknown): number | null => (typeof value === 'number' ? value : null);

/** Total tiap alat seperti yang tercatat; `null` = belum disebut, letaknya belum bisa diatur. */
function totalsOf(state: RequirementState): Readonly<Record<FloorPlacementKind, number | null>> {
  const f = state.fixtures;
  const outdoor = number(f.outdoorTaps?.value);
  const upper = number(f.upperFloorTaps?.value);
  return {
    bathrooms: number(f.bathrooms.value),
    basins: number(f.basins.value),
    kitchens: number(f.kitchens.value),
    taps: outdoor === null && upper === null ? null : (outdoor ?? 0) + (upper ?? 0),
    washingMachines: number(f.washingMachines?.value),
  };
}

/** Sebaran ENG-008 untuk sejumlah alat di sejumlah lantai, urut dari lantai 1. */
function spread(
  floors: number,
  counts: {
    readonly bathrooms?: number;
    readonly basins?: number;
    readonly kitchens?: number;
    readonly outdoorTaps?: number;
    readonly upperFloorTaps?: number;
    readonly washingMachines?: number;
  },
  placement?: FloorPlacement | null,
): Readonly<Record<FloorPlacementKind, number[]>> {
  const plan = ENG_008.compute({
    floors,
    bathrooms: counts.bathrooms ?? 0,
    basins: counts.basins ?? 0,
    kitchens: counts.kitchens ?? 0,
    outdoorTaps: counts.outdoorTaps ?? 0,
    upperFloorTaps: counts.upperFloorTaps ?? 0,
    washingMachines: counts.washingMachines ?? 0,
    ...(placement ? { placement } : {}),
    // Tinggi lantai tidak ikut menentukan letak; rule-nya saja yang memintanya.
    floorHeightM: 3.5,
  }).floorsPlan;
  const byFloor = [...plan].sort((a, b) => a.floor - b.floor);
  return {
    bathrooms: byFloor.map((f) => f.bathrooms),
    basins: byFloor.map((f) => f.basins),
    kitchens: byFloor.map((f) => f.kitchens),
    taps: byFloor.map((f) => f.taps),
    washingMachines: byFloor.map((f) => f.washingMachines ?? 0),
  };
}

/** Jumlah per lantai yang berlaku sekarang, urut dari lantai 1 — hanya alat yang totalnya tercatat. */
export function currentPlacement(state: RequirementState): FloorPlacement {
  const totals = totalsOf(state);
  const all = spread(
    number(state.building.floors.value) ?? 1,
    {
      bathrooms: totals.bathrooms ?? 0,
      basins: totals.basins ?? 0,
      kitchens: totals.kitchens ?? 0,
      outdoorTaps: number(state.fixtures.outdoorTaps?.value) ?? 0,
      upperFloorTaps: number(state.fixtures.upperFloorTaps?.value) ?? 0,
      washingMachines: totals.washingMachines ?? 0,
    },
    state.fixtures.floorPlacement?.value,
  );
  const out: Partial<Record<FloorPlacementKind, number[]>> = {};
  for (const kind of PLACEMENT_KINDS) if (totals[kind] !== null) out[kind] = all[kind];
  return out;
}

/**
 * Pembaruan letak dari pesan ini digabung dengan letak yang sudah diatur: rincian yang hanya
 * menyebut kamar mandi tidak menghapus letak dapur yang sudah dipindah.
 */
export function joinPlacement(
  state: RequirementState,
  updates: readonly FieldUpdate[],
): readonly FieldUpdate[] {
  const recorded = state.fixtures.floorPlacement?.value;
  if (!recorded) return updates;
  return updates.map((update) =>
    update.path === 'fixtures.floorPlacement'
      ? { ...update, value: { ...recorded, ...(update.value as FloorPlacement) } }
      : update,
  );
}

const TOTAL_PATH: Readonly<Record<Exclude<FloorPlacementKind, 'taps'>, RequirementFieldPath>> = {
  bathrooms: 'fixtures.bathrooms',
  basins: 'fixtures.basins',
  kitchens: 'fixtures.kitchens',
  washingMachines: 'fixtures.washingMachines',
};

/** Satu alat disebut bersama satu lantai. */
export interface NamedFloorMention {
  readonly kind: Exclude<FloorPlacementKind, 'taps'>;
  /** Lantai yang disebut, 1 = lantai dasar. */
  readonly level: number;
  /** Jumlah yang disebut untuk lantai itu; alat yang disebut tanpa angka berarti satu. */
  readonly count: number;
}

/**
 * Letak baru dari alat yang disebut bersama SATU lantai.
 *
 *   - totalnya naik di pesan ini → tambahannya duduk di lantai yang disebut;
 *   - totalnya tetap → lantai itu berisi sebanyak yang disebut, selisihnya diambil dari (atau
 *     diberikan ke) lantai lain, mulai dari yang paling penuh (atau paling bawah).
 *
 * Keran tidak ikut: keran luar dan keran lantai atas membawa letaknya di namanya sendiri.
 */
export function placementFromNamedFloor(
  state: RequirementState,
  updates: readonly FieldUpdate[],
  mentions: readonly NamedFloorMention[],
): readonly FieldUpdate[] {
  if (mentions.length === 0 || updates.some((u) => u.path === 'fixtures.floorPlacement')) {
    return updates;
  }
  const floorsUpdate = updates.find((u) => u.path === 'building.floors')?.value;
  const floors = number(floorsUpdate) ?? number(state.building.floors.value) ?? 1;
  if (floors < 2) return updates;
  // Jumlah lantainya baru disebut atau berubah di pesan ini: belum ada letak lama untuk dipegang.
  const before = floors === number(state.building.floors.value) ? currentPlacement(state) : {};
  const next: Partial<Record<FloorPlacementKind, number[]>> = {};

  for (const mention of mentions) {
    if (mention.level < 1 || mention.level > floors) continue;
    const recordedTotal = number(
      (state.fixtures as unknown as Record<string, { value: unknown } | undefined>)[mention.kind]
        ?.value,
    );
    const updatedTotal = number(updates.find((u) => u.path === TOTAL_PATH[mention.kind])?.value);
    const total = updatedTotal ?? recordedTotal;
    if (total === null || total < 1) continue;
    const perFloor = [
      ...(before[mention.kind] ?? spread(floors, { [mention.kind]: total })[mention.kind]),
    ];
    const target = mention.level - 1;
    const had = perFloor.reduce((sum, n) => sum + n, 0);

    if (total > had) {
      perFloor[target]! += total - had;
    } else if (total === had) {
      const wanted = Math.min(total, mention.count);
      // Lantai itu sudah berisi sebanyak yang disebut: tidak ada yang dipindah.
      while (perFloor[target]! < wanted) {
        const donor = fullestOther(perFloor, target);
        if (donor === -1) break;
        perFloor[donor]! -= 1;
        perFloor[target]! += 1;
      }
      while (perFloor[target]! > wanted) {
        const receiver = perFloor.findIndex((_, index) => index !== target);
        perFloor[target]! -= 1;
        perFloor[receiver]! += 1;
      }
    } else {
      continue; // total turun: sebaran perkiraan yang berlaku sampai letaknya diatur lagi
    }
    // Sudah di sana: tidak ada yang dipindah, jadi tidak ada yang dicatat ulang.
    if (perFloor.join() !== (before[mention.kind] ?? []).join()) next[mention.kind] = perFloor;
  }

  if (Object.keys(next).length === 0) return updates;
  return [
    ...updates,
    {
      path: 'fixtures.floorPlacement',
      value: { ...(state.fixtures.floorPlacement?.value ?? {}), ...next },
      source: 'user_stated',
    },
  ];
}

/**
 * Tambahan yang diletakkan di satu lantai tanpa menyebut alat yang dikenal ("tambahkan 1 pipa
 * untuk tanaman hidroponik di teras lantai 2") adalah satu titik air lagi di lantai itu. Di
 * produksi 2026-12-09 permintaan itu mengubah rumah 2 lantai menjadi kasus irigasi lahan.
 *
 * Hanya berlaku bila pesannya tidak membawa satu nilai pun yang dikenal: alat, pompa, dan sumber
 * air sudah punya jalurnya sendiri.
 */
export function addedWaterPoint(
  state: RequirementState,
  updates: readonly FieldUpdate[],
  place: { readonly level: number; readonly count: number } | undefined,
): readonly FieldUpdate[] {
  if (place === undefined || updates.length > 0) return updates;
  const floors = number(state.building.floors.value);
  if (floors === null || place.level < 1 || place.level > floors) return updates;
  const ground = place.level === 1;
  const path: RequirementFieldPath = ground ? 'fixtures.outdoorTaps' : 'fixtures.upperFloorTaps';
  const recorded = number(
    (ground ? state.fixtures.outdoorTaps : state.fixtures.upperFloorTaps)?.value,
  );
  const out: FieldUpdate[] = [
    ...updates,
    { path, value: (recorded ?? 0) + place.count, source: 'user_stated' },
  ];
  // Di bangunan dua lantai nama field-nya sudah menentukan lantainya; di atas itu letaknya dicatat.
  if (floors > 2) {
    const taps = [
      ...spread(
        floors,
        {
          outdoorTaps: number(state.fixtures.outdoorTaps?.value) ?? 0,
          upperFloorTaps: number(state.fixtures.upperFloorTaps?.value) ?? 0,
        },
        state.fixtures.floorPlacement?.value,
      ).taps,
    ];
    taps[place.level - 1]! += place.count;
    out.push({
      path: 'fixtures.floorPlacement',
      value: { ...(state.fixtures.floorPlacement?.value ?? {}), taps },
      source: 'user_stated',
    });
  }
  return out;
}

/** Lantai lain yang isinya paling banyak; `-1` bila semuanya kosong. */
function fullestOther(perFloor: readonly number[], target: number): number {
  let best = -1;
  perFloor.forEach((count, index) => {
    if (index !== target && count > 0 && (best === -1 || count > perFloor[best]!)) best = index;
  });
  return best;
}

/** Alat yang letak per lantainya berbeda antara dua keadaan. */
export function movedKinds(
  before: RequirementState,
  after: RequirementState,
): readonly FloorPlacementKind[] {
  const was = before.fixtures.floorPlacement?.value ?? {};
  const now = after.fixtures.floorPlacement?.value ?? {};
  return PLACEMENT_KINDS.filter((kind) => (was[kind] ?? []).join() !== (now[kind] ?? []).join());
}

const KIND_NAME: Readonly<Record<FloorPlacementKind, readonly [string, string, string]>> = {
  // [Indonesia, English singular, English plural]
  bathrooms: ['kamar mandi', 'bathroom', 'bathrooms'],
  basins: ['wastafel', 'basin', 'basins'],
  kitchens: ['dapur', 'kitchen', 'kitchens'],
  taps: ['keran', 'tap', 'taps'],
  washingMachines: ['mesin cuci', 'washing machine', 'washing machines'],
};

/**
 * Letak yang diatur pengguna, sebagai potongan kalimat: "dapur di lantai 2", "kamar mandi 1 di
 * lantai 1 dan 2 di lantai 2". Letak yang tidak lagi cocok dengan jumlah lantai atau total alatnya
 * tidak diucapkan — mesin hitung pun tidak memakainya.
 */
export function placementPhrases(
  state: RequirementState,
  locale: Locale,
  only?: readonly FloorPlacementKind[],
): readonly string[] {
  const placement = state.fixtures.floorPlacement?.value;
  if (!placement) return [];
  const floors = number(state.building.floors.value) ?? 1;
  const totals = totalsOf(state);
  const en = locale === 'en';
  const phrases: string[] = [];
  for (const kind of PLACEMENT_KINDS) {
    const perFloor = placement[kind];
    const total = totals[kind];
    // Keran luar dan keran lantai atas sudah menyebut letaknya di namanya sendiri.
    if (kind === 'taps' || (only && !only.includes(kind))) continue;
    if (perFloor === undefined || total === null || total < 1) continue;
    if (perFloor.length !== floors || perFloor.reduce((sum, n) => sum + n, 0) !== total) continue;
    const [id, one, many] = KIND_NAME[kind];
    const used = perFloor
      .map((count, index) => ({ count, level: index + 1 }))
      .filter((f) => f.count > 0);
    if (used.length === 1) {
      phrases.push(
        en
          ? `${total === 1 ? `the ${one}` : `the ${many}`} on floor ${used[0]!.level}`
          : `${id} di lantai ${used[0]!.level}`,
      );
      continue;
    }
    const parts = used.map((f) =>
      en ? `${f.count} on floor ${f.level}` : `${f.count} di lantai ${f.level}`,
    );
    const last = parts.pop()!;
    phrases.push(
      en ? `${many}: ${parts.join(', ')} and ${last}` : `${id} ${parts.join(', ')} dan ${last}`,
    );
  }
  return phrases;
}
