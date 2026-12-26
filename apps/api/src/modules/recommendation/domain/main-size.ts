/**
 * Memilih ukuran pipa utama sendiri di layar solusi (P42-40). Yang ditawarkan ukuran hasil hitungan
 * dan beberapa di atasnya, masing-masing dihitung ulang engine; satu ukuran di bawahnya ikut
 * ditampilkan supaya terlihat mengapa ia tidak bisa dipakai. **Fungsi murni.**
 */
import {
  computePressurized,
  computeSolution,
  type PressurizedResult,
  type SizeCandidate,
} from '@snouty/engineering';
import type { MainSizeChoices, RequirementState } from '@snouty/shared-types';
import { mainSizeScope, solutionInputFrom } from '../../context/domain/solution-input.js';
import { overridesOf } from './assumption-overrides.js';
import { pressurizedPlanFrom } from './pressurized-view.js';
import { renovationFactsFrom } from './renovation-view.js';

export class MainSizeRejectedError extends Error {
  readonly code = 'VALIDATION_FAILED' as const;

  constructor(message: string) {
    super(message);
    this.name = 'MainSizeRejectedError';
  }
}

/** Banyaknya ukuran di atas hasil hitungan yang ditawarkan. */
const LARGER_SIZES_OFFERED = 3;

interface SizedMain {
  readonly main: PressurizedResult;
  readonly residualBar: number | null;
}

/** Penghitung pipa utama untuk kebutuhan ini; `null` bila ukurannya tidak bisa dipilih di sini. */
function mainSizer(state: RequirementState): ((size: string | null) => SizedMain) | null {
  // Pipa utama yang sudah terpasang tidak diganti pada perluasan dan penggantian sebagian.
  const renovation = renovationFactsFrom(state);
  if (renovation !== null && renovation.mode !== 'replace_all') return null;
  const overrides = overridesOf(state);
  if (state.useCase === undefined) {
    if (state.water.installationType.value === 'drainage') return null;
    const input = solutionInputFrom(state);
    return (size) => {
      const { supply } = computeSolution({ ...input, chosenMainSize: size }, undefined, overrides);
      return { main: supply.main, residualBar: supply.gravityResidualBar };
    };
  }
  const plan = pressurizedPlanFrom(state);
  if (plan === null) return null;
  return (size) => ({
    main: computePressurized({ ...plan.input, chosenSize: size }, undefined, overrides),
    residualBar: null,
  });
}

export function mainSizeChoices(state: RequirementState): MainSizeChoices | null {
  const sizeWith = mainSizer(state);
  if (sizeWith === null) return null;
  const { main } = sizeWith(null);
  const calculated = main.candidates.findIndex((c) => c.size === main.calculatedSize);
  const offered = main.candidates.slice(
    Math.max(0, calculated - 1),
    calculated + LARGER_SIZES_OFFERED + 1,
  );
  const option = (candidate: SizeCandidate) => {
    const sufficient = main.candidates.indexOf(candidate) >= calculated;
    const sized = sufficient ? sizeWith(candidate.size) : null;
    return {
      size: candidate.size,
      sufficient,
      slow: candidate.status === 'too_slow',
      velocityMs: candidate.velocityMs,
      pressureLossM: candidate.frictionLossM,
      residualBar: sized?.residualBar ?? null,
    };
  };
  const chosen = state.chosenMainSize;
  const current =
    chosen !== undefined && chosen.caseId === mainSizeScope(state)
      ? sizeWith(chosen.size).main.recommendedSize
      : main.recommendedSize;
  return { calculated: main.calculatedSize, current, options: offered.map(option) };
}

/** Simpan pilihan (`null` atau ukuran hasil hitungan = kembali ke hitungan). */
export function withMainSize(state: RequirementState, size: string | null): RequirementState {
  const choices = mainSizeChoices(state);
  if (choices === null) {
    throw new MainSizeRejectedError('Ukuran pipa utama tidak bisa dipilih untuk kasus ini.');
  }
  const rest = Object.fromEntries(
    Object.entries(state).filter(([key]) => key !== 'chosenMainSize'),
  ) as unknown as RequirementState;
  if (size === null || size === choices.calculated) return rest;
  if (!choices.options.some((o) => o.size === size && o.sufficient)) {
    throw new MainSizeRejectedError('Ukuran itu tidak cukup untuk kebutuhan ini.');
  }
  return { ...rest, chosenMainSize: { size, caseId: mainSizeScope(state) } };
}
