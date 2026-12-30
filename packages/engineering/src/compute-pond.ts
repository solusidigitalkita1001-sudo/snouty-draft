/**
 * Orkestrator kolam / tambak ikan (Fase 14). Satu panggilan, satu trace per aturan; nilai yang
 * tidak diberikan diambil dari registry asumsi dan dicatat di `appliedAssumptionIds`.
 * Murni, tanpa I/O.
 */

import { assumptionReader, type AssumptionOverrides } from './parameters/assumptions.js';
import { DEFAULT_ENGINEERING_LOCALE, type EngineeringLocale } from './parameters/locale.js';
import {
  defaultPondPlan,
  MAX_PLAN_PONDS,
  measurePondPlan,
  pondRowLengths,
  type PondPlanLayout,
} from './pond-plan.js';
import { gateEngineProvenance, type Provenance } from './provenance.js';
import type { CalculationTrace } from './compute-solution.js';
import type { RuleVersion } from './rule.js';
import { ENG_102 } from './rules/group-e-irrigation.js';
import { ENG_301, ENG_302, ENG_303, ENG_304, type PondBomLine } from './rules/group-g-pond.js';

export interface PondInput {
  readonly lengthM: number;
  readonly widthM: number;
  readonly depthM?: number;
  readonly ponds?: number;
  readonly fillTimeHours?: number;
  readonly drainTimeHours?: number;
  /** Jarak sumber air ke kolam pertama. */
  readonly routeLengthM?: number;
  /** Denah yang sudah diatur pengguna; diabaikan bila jumlah kolamnya berbeda. */
  readonly plan?: PondPlanLayout;
}

export interface PondResult {
  readonly areaM2: number;
  readonly volumeM3: number;
  readonly designFlowLs: number;
  readonly flowM3h: number;
  readonly inletSize: string;
  readonly inletFamily: 'PVC AW';
  readonly drainSize: string;
  readonly drainFamily: 'PVC D';
  readonly drainFlowLs: number;
  readonly ponds: number;
  readonly depthM: number;
  /** `null` bila kolamnya terlalu banyak untuk digambar satu per satu. */
  readonly layout: PondPlanLayout | null;
  readonly arranged: boolean;
  readonly mainLengthM: number;
  readonly bom: readonly PondBomLine[];
  readonly appliedAssumptionIds: readonly string[];
  readonly traces: readonly CalculationTrace[];
  readonly overallProvenance: Provenance;
}

/** `locale` hanya memilih bahasa `explanation` di trace (P15-04b); angka tidak berubah. */
export function computePond(
  input: PondInput,
  locale: EngineeringLocale = DEFAULT_ENGINEERING_LOCALE,
  /** Nilai asumsi yang diganti pengguna, per ID registry — menggantikan nilai baku. */
  overrides: AssumptionOverrides = {},
): PondResult {
  const traces: CalculationTrace[] = [];
  const { use, applied } = assumptionReader(overrides);

  function run<I, O>(rule: RuleVersion<I, O>, raw: unknown): O {
    const parsed = rule.parseInput(raw);
    const output = rule.compute(parsed);
    traces.push({
      ruleId: rule.ruleId,
      ruleVersion: rule.version,
      inputs: parsed,
      output,
      provenance: gateEngineProvenance({
        ruleStatus: rule.validationStatus,
        hasRealDimensions: false,
      }),
      hasRealDimensions: false,
      explanation: rule.explain(parsed, output, locale),
    });
    return output;
  }

  const depthM = input.depthM ?? use('POND_DEPTH_1M');
  const ponds = input.ponds ?? 1;
  const fillTimeHours = input.fillTimeHours ?? use('POND_FILL_TIME_3H');
  const drainTimeHours = input.drainTimeHours ?? use('POND_DRAIN_TIME_1H');
  const arranged = input.plan !== undefined && input.plan.houses.length === ponds;
  // Denah yang diatur pengguna sudah memuat jarak sumber dan antar kolamnya: tidak ada anggapan.
  const row = arranged
    ? null
    : {
        ponds,
        lengthM: input.lengthM,
        widthM: input.widthM,
        routeLengthM: input.routeLengthM ?? use('POND_INLET_ROUTE_10M'),
        gapM: ponds > 1 ? use('POND_GAP_1M') : 0,
      };
  const layout = row === null ? input.plan! : ponds <= MAX_PLAN_PONDS ? defaultPondPlan(row) : null;
  const lengths =
    layout === null
      ? pondRowLengths(row!)
      : measurePondPlan(layout, { lengthM: input.lengthM, widthM: input.widthM, depthM });
  const inletVelocity = use('DESIGN_VELOCITY_PLASTIC');
  const drainVelocity = use('DRAIN_VELOCITY_GRAVITY');

  const volume = run(ENG_301, { lengthM: input.lengthM, widthM: input.widthM, depthM, ponds });
  const fill = run(ENG_302, { volumeM3: volume.volumeM3, fillTimeHours });
  const inlet = run(ENG_102, { designFlowLs: fill.designFlowLs, velocityMs: inletVelocity });
  const drain = run(ENG_303, {
    volumePerPondM3: volume.volumePerPondM3,
    drainTimeHours,
    drainVelocityMs: drainVelocity,
  });
  const bom = run(ENG_304, {
    ponds,
    depthM,
    mainLengthM: lengths.mainLengthM,
    connectionTotalM: lengths.connectionTotalM,
    drainTotalM: lengths.drainTotalM,
    bends: lengths.bends,
    inletSize: inlet.mainSize,
    drainSize: drain.drainSize,
  });

  return {
    areaM2: volume.areaM2,
    volumeM3: volume.volumeM3,
    designFlowLs: fill.designFlowLs,
    flowM3h: fill.flowM3h,
    inletSize: inlet.mainSize,
    inletFamily: 'PVC AW',
    drainSize: drain.drainSize,
    drainFamily: 'PVC D',
    drainFlowLs: drain.drainFlowLs,
    ponds,
    depthM,
    layout,
    arranged,
    mainLengthM: lengths.mainLengthM,
    bom: bom.lines,
    appliedAssumptionIds: [...new Set(applied)],
    traces,
    overallProvenance: traces.some((t) => t.provenance !== 'VERIFIED') ? 'ASSUMED' : 'VERIFIED',
  };
}
