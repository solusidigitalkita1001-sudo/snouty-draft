/** P42-40 — ukuran pilihan pengguna hanya bisa membesarkan hasil hitungan. */
import { describe, expect, it } from 'vitest';
import { computePressurized } from './compute-pressurized.js';
import { computeSolution, type SolutionInput } from './compute-solution.js';

const line = { designFlowLs: 5, routeLengthM: 800, staticHeadM: 12, residualPressureBar: 0.5 };
const house: SolutionInput = {
  buildingType: 'residential',
  floors: 2,
  bathrooms: 2,
  basins: null,
  kitchens: null,
  waterSource: 'rooftop_tank',
  installationType: 'clean_water',
  floorHeightM: null,
  mainRunMeters: null,
  planLengthM: 10,
  planWidthM: 8,
};

describe('ukuran pilihan pengguna', () => {
  it('yang lebih besar dipakai sampai ke tekanan, dan hasil hitungannya tetap tercatat', () => {
    const base = computePressurized(line);
    const chosen = computePressurized({ ...line, chosenSize: '4"' });
    expect(base.recommendedSize).toBe('2½"');
    expect(chosen.recommendedSize).toBe('4"');
    expect(chosen.calculatedSize).toBe('2½"');
    expect(chosen.alternativeSize).toBeNull();
    expect(chosen.totalDynamicHeadM).toBeLessThan(base.totalDynamicHeadM);
  });

  it.each(['2"', '63 mm', 'besar'])('%s diabaikan: terlalu kecil atau bukan ukurannya', (size) => {
    expect(computePressurized({ ...line, chosenSize: size })).toEqual(computePressurized(line));
  });

  it('di rumah: fitting pipa utama dan tekanan titik tertinggi mengikuti', () => {
    const base = computeSolution(house);
    const chosen = computeSolution({ ...house, chosenMainSize: '2"' });
    expect(chosen.mainSize).toBe('2"');
    expect(chosen.supply.main.calculatedSize).toBe(base.mainSize);
    // Pipa utama 2" turun ke cabang 1" lewat reducer.
    expect(chosen.fittings.endReducer).toBe(chosen.mainEndBranchSize);
    expect(chosen.supply.gravityResidualBar!).toBeGreaterThan(base.supply.gravityResidualBar!);
    expect(chosen.branchGroups).toEqual(base.branchGroups);
  });
});
