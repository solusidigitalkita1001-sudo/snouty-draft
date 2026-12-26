/** P42-40 — ukuran pipa utama dipilih di layar solusi. */
import type { RequirementState } from '@snouty/shared-types';
import { computeSolution } from '@snouty/engineering';
import { describe, expect, it } from 'vitest';
import { emptyRequirementState } from '../../context/domain/requirement-state.factory.js';
import { solutionInputFrom } from '../../context/domain/solution-input.js';
import { MainSizeRejectedError, mainSizeChoices, withMainSize } from './main-size.js';
import { systemLinesFrom, type IdentifiedTrace } from './solution-view.js';

const empty = emptyRequirementState('2026-12-26T00:00:00.000Z');
const known = <T>(value: T) => ({ ...empty.building.floors, value });
const house = {
  ...empty,
  building: { ...empty.building, floors: known(2) },
  fixtures: { ...empty.fixtures, bathrooms: known(2) },
  water: { ...empty.water, source: known('rooftop_tank'), installationType: known('clean_water') },
} as unknown as RequirementState;
const transfer = {
  ...empty,
  useCase: {
    kind: 'technical',
    caseId: 'pump_transfer',
    parameters: {
      design_flow: { label: 'Debit', value: 5, origin: 'known' },
      route_length: { label: 'Jarak', value: 100, origin: 'known' },
      static_head: { label: 'Beda tinggi', value: 12, origin: 'known' },
    },
  },
} as unknown as RequirementState;
const larger = (state: RequirementState) => mainSizeChoices(state)!.options.at(-1)!.size;

describe('pilihan ukuran pipa utama', () => {
  it.each([
    ['rumah', house],
    ['pompa transfer', transfer],
  ])('%s: satu yang terlalu kecil, hasil hitungan, lalu yang lebih besar', (_name, state) => {
    const choices = mainSizeChoices(state)!;
    expect(choices.current).toBe(choices.calculated);
    expect(choices.options.map((o) => o.sufficient)).toEqual([false, true, true, true, true]);
    expect(choices.options[1]!.size).toBe(choices.calculated);
    expect(choices.options.at(-1)!.slow).toBe(true);
    expect(choices.options[1]!.slow).toBe(false);
    expect(choices.options[2]!.velocityMs).toBeLessThan(choices.options[1]!.velocityMs);
  });

  it('disimpan, dipakai hitungan, dan bisa dikembalikan', () => {
    const size = larger(house);
    const chosen = withMainSize(house, size);
    expect(mainSizeChoices(chosen)!.current).toBe(size);
    expect(mainSizeChoices(chosen)!.calculated).toBe(mainSizeChoices(house)!.calculated);
    expect(computeSolution(solutionInputFrom(chosen)).mainSize).toBe(size);
    expect(withMainSize(chosen, null)).toEqual(house);
    expect(withMainSize(chosen, mainSizeChoices(house)!.calculated)).toEqual(house);
  });

  it('yang terlalu kecil atau tidak ditawarkan ditolak', () => {
    const tooSmall = mainSizeChoices(house)!.options[0]!.size;
    expect(() => withMainSize(house, tooSmall)).toThrow(MainSizeRejectedError);
    expect(() => withMainSize(house, '99"')).toThrow(MainSizeRejectedError);
  });

  it('tidak ikut ke kasus lain, dan tidak ada untuk pembuangan saja', () => {
    const chosen = withMainSize(transfer, larger(transfer));
    const backToHouse = { ...house, chosenMainSize: chosen.chosenMainSize } as RequirementState;
    expect(solutionInputFrom(backToHouse).chosenMainSize).toBeNull();
    const drainage = {
      ...house,
      water: { ...house.water, installationType: known('drainage') },
    } as unknown as RequirementState;
    expect(mainSizeChoices(drainage)).toBeNull();
  });

  it('baris pipa utama menyebut pilihan pengguna di samping hasil hitungan', () => {
    const calculated = mainSizeChoices(house)!.calculated;
    const solution = computeSolution(solutionInputFrom(withMainSize(house, larger(house))));
    const traces = solution.traces.map((t, i) => ({ ...t, id: `t${i}` })) as IdentifiedTrace[];
    const main = systemLinesFrom(solution, traces, 'id')[0]!;
    expect(main).toMatchObject({ size: larger(house), calculatedSize: calculated });
    expect(main.reason).toContain(`Anda memilih ${larger(house)}`);
  });
});
