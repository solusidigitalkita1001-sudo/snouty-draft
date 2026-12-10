/**
 * Letak titik air per lantai yang diatur pengguna di skema (pemilik 2026-12-10): mesin hitung
 * memakainya apa adanya, gambar mengikutinya, dan letak yang tidak lagi cocok dengan total alat
 * kembali ke sebaran perkiraan.
 */
import { describe, expect, it } from 'vitest';
import { computeSolution, type SolutionInput } from './compute-solution.js';
import { buildSchematic } from './schematic.js';

const house: SolutionInput = {
  buildingType: 'residential',
  floors: 2,
  bathrooms: 2,
  basins: 2,
  kitchens: 1,
  outdoorTaps: 1,
  upperFloorTaps: 1,
  washingMachines: 1,
  waterSource: 'rooftop_tank',
  installationType: 'clean_water',
  floorHeightM: null,
  mainRunMeters: null,
};

const floor = (solution: ReturnType<typeof computeSolution>, level: number) =>
  solution.floorsPlan.find((f) => f.floor === level)!;

describe('letak titik air dari pengguna', () => {
  it('tanpa letak, dapur dan mesin cuci di lantai dasar', () => {
    const solution = computeSolution(house);
    expect(floor(solution, 1)).toMatchObject({ kitchens: 1, washingMachines: 1, taps: 1 });
    expect(floor(solution, 2)).toMatchObject({ kitchens: 0, taps: 1 });
  });

  it('dapur yang dipindah ke lantai 2 dihitung di lantai 2', () => {
    const solution = computeSolution({ ...house, floorPlacement: { kitchens: [0, 1] } });
    expect(floor(solution, 1).kitchens).toBe(0);
    expect(floor(solution, 2).kitchens).toBe(1);
    // Alat yang letaknya tidak diatur tetap di sebaran perkiraannya.
    expect(floor(solution, 1).washingMachines).toBe(1);
  });

  it('kedua keran bisa dikumpulkan di satu lantai', () => {
    const solution = computeSolution({ ...house, floorPlacement: { taps: [0, 2] } });
    expect(floor(solution, 1).taps).toBe(0);
    expect(floor(solution, 2).taps).toBe(2);
  });

  it('total alat tidak berubah karena letaknya', () => {
    const before = computeSolution(house);
    const after = computeSolution({
      ...house,
      floorPlacement: { bathrooms: [2, 0], kitchens: [0, 1], washingMachines: [0, 1] },
    });
    const total = (s: typeof before, key: 'bathrooms' | 'basins' | 'kitchens' | 'taps') =>
      s.floorsPlan.reduce((sum, f) => sum + f[key], 0);
    for (const key of ['bathrooms', 'basins', 'kitchens', 'taps'] as const) {
      expect(total(after, key)).toBe(total(before, key));
    }
    expect(floor(after, 1).bathrooms).toBe(2);
    expect(floor(after, 2).washingMachines).toBe(1);
  });

  it('letak yang jumlahnya tidak lagi cocok dengan total diabaikan, bukan menggagalkan hitungan', () => {
    const solution = computeSolution({
      ...house,
      bathrooms: 3,
      floorPlacement: { bathrooms: [1, 1], kitchens: [0, 0, 1] },
    });
    expect(solution.floorsPlan.reduce((sum, f) => sum + f.bathrooms, 0)).toBe(3);
    expect(floor(solution, 1).kitchens).toBe(1);
  });

  it('gambar menandai titik yang bisa dipindah dengan jenis dan jumlahnya', () => {
    const solution = computeSolution({ ...house, floorPlacement: { kitchens: [0, 1] } });
    const schematic = buildSchematic({
      floors: 2,
      floorHeightM: solution.floorHeightM,
      floorHeightIsDefault: true,
      waterSource: 'rooftop_tank',
      mainSize: solution.mainSize,
      branchSize: '3/4"',
      fixtureSize: solution.fixtureConnectionSize,
      floorsPlan: solution.floorsPlan,
      provenance: solution.overallProvenance,
      catalogVersionLabel: 'dev',
      now: '2026-12-10T00:00:00.000Z',
    });
    const fixtures = schematic.nodes.filter((node) => node.type === 'fixture');
    expect(fixtures.find((node) => node.code === 'DP-2')).toMatchObject({
      floorLevel: 2,
      kind: 'kitchens',
      count: 1,
    });
    expect(fixtures.find((node) => node.code === 'DP-1')).toBeUndefined();
    // Keran dan mesin cuci ikut digambar, supaya bisa dipindah.
    expect(fixtures.find((node) => node.code === 'KR-1')).toMatchObject({ kind: 'taps', count: 1 });
    expect(fixtures.find((node) => node.code === 'MC-1')).toMatchObject({
      kind: 'washingMachines',
    });
  });
});
