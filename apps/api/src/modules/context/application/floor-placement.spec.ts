/**
 * Rincian per lantai dan letak alat (P40-37).
 *
 * Percakapan pelanggan 2026-12-09: rumah 2 lantai yang dirinci lantai demi lantai tercatat 1 kamar
 * mandi tanpa dapur dan tanpa keran teras; "tambahkan pipa pembuangan dari lantai 2" membuang air
 * bersihnya; "pindahkan dapur ke lantai 2" diabaikan dua kali.
 */
import { describe, expect, it } from 'vitest';
import type { FloorPlacement, RequirementState } from '@snouty/shared-types';
import { mergeRequirement, type FieldUpdate } from '../domain/context-merger.js';
import { applyRelativeCounts } from '../domain/relative-counts.js';
import {
  addedWaterPoint,
  joinPlacement,
  movedKinds,
  placementFromNamedFloor,
  placementPhrases,
} from '../domain/floor-placement.js';
import { emptyRequirementState } from '../domain/requirement-state.factory.js';
import {
  drainageJoinsCleanWater,
  extractionToUpdates,
  fixturesOnNamedFloor,
  floorNamedAsPlace,
} from './extraction-to-updates.js';

const T0 = '2026-12-10T00:00:00.000Z';

const fields = (message: string): Record<string, unknown> =>
  Object.fromEntries(extractionToUpdates({}, message).map((u) => [u.path, u.value]));

const stateOf = (updates: readonly FieldUpdate[], from = emptyRequirementState(T0)) =>
  mergeRequirement(from, updates, T0).state;

const house = (message: string): RequirementState => stateOf(extractionToUpdates({}, message));

/** Satu giliran lanjutan seperti yang dijalankan pipeline: letak digabung, lalu alat dipindah. */
function turn(state: RequirementState, message: string, extra: readonly FieldUpdate[] = []) {
  const floors = state.building.floors.value ?? undefined;
  const updates = placementFromNamedFloor(
    state,
    joinPlacement(state, [...extractionToUpdates({}, message), ...extra]),
    fixturesOnNamedFloor(message, floors),
  );
  return stateOf(updates, state);
}

const placementOf = (state: RequirementState): FloorPlacement | null =>
  state.fixtures.floorPlacement?.value ?? null;

describe('rincian lantai demi lantai', () => {
  const ICAN =
    'saya punya tanah luas 10 x 6 meter persegi, mao bangun rumah 2 lantai, lantai pertama 2 kamar tidur, 1 kamar mandi, 1 tempat cuci piring, keran air di teras, lantai kedua 1 kamar tidur 1 kamar mandi sama keran air di terasnya, tolong bantuin hitung semua nya';

  it('menjumlah tiap alat dari semua lantai dan mencatat letaknya', () => {
    expect(fields(ICAN)).toMatchObject({
      'building.floors': 2,
      'fixtures.bathrooms': 2,
      'fixtures.kitchens': 1,
      'fixtures.outdoorTaps': 1,
      'fixtures.upperFloorTaps': 1,
      'fixtures.floorPlacement': { bathrooms: [1, 1], kitchens: [1, 0], taps: [1, 1] },
    });
  });

  it('jumlah lantai terbaca dari rinciannya bila tidak disebut', () => {
    expect(fields('lantai 1 ada 1 kamar mandi, lantai 2 ada 2 kamar mandi')).toMatchObject({
      'building.floors': 2,
      'fixtures.bathrooms': 3,
      'fixtures.floorPlacement': { bathrooms: [1, 2] },
    });
  });

  it('nama lantai lain: dasar, atas, urutan bahasa Inggris', () => {
    expect(
      fields(
        'rumah 3 lantai, lantai 1 dapur dan 1 kamar mandi, lantai 2 ada 2 kamar mandi, lantai atas mesin cuci',
      )['fixtures.floorPlacement'],
    ).toEqual({ bathrooms: [1, 2, 0], kitchens: [1, 0, 0], washingMachines: [0, 0, 1] });
    expect(
      fields(
        '2-storey house, ground floor has 1 bathroom and a kitchen, second floor has 2 bathrooms',
      ),
    ).toMatchObject({
      'fixtures.bathrooms': 3,
      'fixtures.floorPlacement': { bathrooms: [1, 2], kitchens: [1, 0] },
    });
  });

  it('"2 lantai 3 kamar mandi" bukan rincian: tidak ada lantai yang dinamai', () => {
    const read = fields('rumah 2 lantai 3 kamar mandi');
    expect(read['fixtures.bathrooms']).toBe(3);
    expect(read['fixtures.floorPlacement']).toBeUndefined();
  });

  it('lantai yang dinamai tanpa alat tidak mengarang letak', () => {
    const read = fields('ruko 3 lantai, lantai 1 buat jualan, lantai 2 sama 3 kosan 6 kamar');
    expect(read['fixtures.floorPlacement']).toBeUndefined();
    expect(read['building.floors']).toBe(3);
  });
});

describe('pembuangan yang ditambahkan ke air bersih yang dianggap', () => {
  it('air bersih bawaan tidak hilang ketika pembuangan disebut belakangan', () => {
    const assumed = stateOf([
      { path: 'building.type', value: 'residential', source: 'user_stated' },
      { path: 'water.installationType', value: 'clean_water', source: 'default_applied' },
    ]);
    const updates = extractionToUpdates({}, 'tambahkan pipa untuk pembuangan dari lantai 2');
    expect(drainageJoinsCleanWater(assumed, updates)).toContainEqual({
      path: 'water.installationType',
      value: 'both',
      source: 'user_stated',
    });
  });
});

describe('alat yang disebut bersama satu lantai', () => {
  const twoFloors = house('rumah 2 lantai, 2 kamar mandi, 1 dapur');

  it('membaca alat yang menempel pada lantainya, bukan alat lain di kalimat itu', () => {
    expect(fixturesOnNamedFloor('pindahkan dapur ke lantai 2', 2)).toEqual([
      { kind: 'kitchens', level: 2, count: 1 },
    ]);
    expect(fixturesOnNamedFloor('yang lantai 2 ada 2 kamar mandi', 2)).toEqual([
      { kind: 'bathrooms', level: 2, count: 2 },
    ]);
    expect(fixturesOnNamedFloor('rumah 2 lantai 3 kamar mandi', 2)).toEqual([]);
    expect(fixturesOnNamedFloor('rumah lantai 2 dengan 3 kamar mandi', 2)).toEqual([]);
  });

  it('memindah dapur tanpa mengubah jumlahnya', () => {
    const moved = turn(twoFloors, 'pindahkan dapur ke lantai 2');
    expect(placementOf(moved)).toEqual({ kitchens: [0, 1] });
    expect(moved.fixtures.kitchens.value).toBe(1);
    expect(movedKinds(twoFloors, moved)).toEqual(['kitchens']);
    expect(placementPhrases(moved, 'id')).toEqual(['dapur di lantai 2']);
    expect(placementPhrases(moved, 'en')).toEqual(['the kitchen on floor 2']);
  });

  it('letak yang sudah diatur untuk alat lain tidak hilang', () => {
    const first = turn(twoFloors, 'pindahkan dapur ke lantai 2');
    const second = turn(first, 'yang lantai 2 ada 2 kamar mandi');
    expect(placementOf(second)).toEqual({ kitchens: [0, 1], bathrooms: [0, 2] });
    expect(placementPhrases(second, 'id', movedKinds(first, second))).toEqual([
      'kamar mandi di lantai 2',
    ]);
  });

  it('alat yang ditambah duduk di lantai yang disebut', () => {
    // Arah "tambah" dikenali modul pemahaman; di sini totalnya sudah dinaikkan.
    const added = turn(twoFloors, 'di lantai 1', [
      { path: 'fixtures.bathrooms', value: 3, source: 'user_stated' },
    ]);
    expect(added.fixtures.bathrooms.value).toBe(3);
    const placed = stateOf(
      placementFromNamedFloor(
        twoFloors,
        [{ path: 'fixtures.bathrooms', value: 3, source: 'user_stated' }],
        [{ kind: 'bathrooms', level: 1, count: 1 }],
      ),
      twoFloors,
    );
    expect(placementOf(placed)).toEqual({ bathrooms: [2, 1] });
  });

  it('alat yang sudah di lantai itu tidak dicatat ulang', () => {
    expect(placementOf(turn(twoFloors, 'dapur di lantai 1'))).toBeNull();
  });

  it('lantai yang tidak ada tidak dipakai', () => {
    expect(placementOf(turn(twoFloors, 'pindahkan dapur ke lantai 5'))).toBeNull();
  });

  it('bangunan satu lantai tidak punya letak untuk diatur', () => {
    const flat = house('rumah 1 lantai, 2 kamar mandi, 1 dapur');
    expect(placementOf(turn(flat, 'dapur di lantai 1'))).toBeNull();
  });

  it('letak yang tidak lagi cocok dengan totalnya tidak diucapkan', () => {
    const moved = turn(twoFloors, 'pindahkan dapur ke lantai 2');
    const more = stateOf([{ path: 'fixtures.kitchens', value: 2, source: 'user_stated' }], moved);
    expect(placementPhrases(more, 'id')).toEqual([]);
  });
});

describe('tambahan yang diletakkan di satu lantai tanpa alat yang dikenal', () => {
  const twoFloors = house('rumah 2 lantai, 2 kamar mandi, 1 dapur');
  const added = (state: RequirementState, message: string) => {
    const floors = state.building.floors.value ?? undefined;
    return addedWaterPoint(
      state,
      applyRelativeCounts(extractionToUpdates({}, message), message, state, 'add'),
      floorNamedAsPlace(message, floors),
    ).map((u) => [u.path, u.value]);
  };

  it('menjadi satu titik air di lantai itu, dan jumlah lantainya tidak ikut naik', () => {
    expect(added(twoFloors, 'tambahkan 1 pipa untuk tanaman hidroponik di teras lantai 2')).toEqual(
      [['fixtures.upperFloorTaps', 1]],
    );
    expect(added(twoFloors, 'add 2 pipes for plants on the ground floor')).toEqual([
      ['fixtures.outdoorTaps', 2],
    ]);
  });

  it('di atas dua lantai letaknya ikut dicatat', () => {
    const three = house('rumah 3 lantai, 3 kamar mandi, 1 dapur');
    expect(added(three, 'tambahkan 1 pipa untuk tanaman di teras lantai 3')).toEqual([
      ['fixtures.upperFloorTaps', 1],
      ['fixtures.floorPlacement', { taps: [0, 0, 1] }],
    ]);
  });

  it('alat yang dikenal dan lantai yang ditambah tetap lewat jalurnya sendiri', () => {
    expect(added(twoFloors, 'tambah 1 kamar mandi di lantai 2')).toEqual([
      ['fixtures.bathrooms', 3],
    ]);
    expect(added(twoFloors, 'tambah satu lantai')).toEqual([['building.floors', 3]]);
  });

  it('lantai yang disebut dengan namanya tidak menambah jumlah lantai', () => {
    expect(added(twoFloors, 'tambahkan pipa untuk pembuangan dari lantai 2')).toEqual([
      ['water.installationType', 'drainage'],
    ]);
  });
});

describe('keran yang ditambah dengan letaknya', () => {
  const twoFloors = house('rumah 2 lantai, 2 kamar mandi, 1 dapur');
  const add = (state: RequirementState, message: string) =>
    applyRelativeCounts(extractionToUpdates({}, message), message, state, 'add').map((u) => [
      u.path,
      u.value,
    ]);

  it('di tiap lantai: satu keran di tiap lantai, jumlah lantainya tetap', () => {
    const each = [
      ['fixtures.outdoorTaps', 1],
      ['fixtures.upperFloorTaps', 1],
    ];
    expect(add(twoFloors, 'tambahkan keran air di masing teras lantai')).toEqual(each);
    expect(add(twoFloors, 'tambah keran di tiap lantai')).toEqual(each);
    const three = house('rumah 3 lantai, 3 kamar mandi');
    expect(add(three, 'add 2 taps on every floor')).toEqual([
      ['fixtures.outdoorTaps', 2],
      ['fixtures.upperFloorTaps', 4],
    ]);
  });

  it('di satu lantai yang disebut: menambah keran yang sudah tercatat di sana', () => {
    const withTap = stateOf(
      [{ path: 'fixtures.upperFloorTaps', value: 1, source: 'user_stated' }],
      twoFloors,
    );
    expect(add(withTap, 'tambah 2 keran di lantai 2')).toEqual([['fixtures.upperFloorTaps', 3]]);
    expect(add(withTap, 'tambah keran di lantai 1')).toEqual([['fixtures.outdoorTaps', 1]]);
  });

  it('alat yang ditambah di lantai tertentu tidak menambah lantainya', () => {
    expect(add(twoFloors, 'tambah kamar mandi di lantai atas')).toEqual([
      ['fixtures.bathrooms', 3],
    ]);
  });

  it('keran tanpa angka tidak mencatat titik air lama sebuah renovasi', () => {
    expect(add(twoFloors, 'tambah keran air').map(([path]) => path)).not.toContain(
      'water.existingOutlets',
    );
  });
});
