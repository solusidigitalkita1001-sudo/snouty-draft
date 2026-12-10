/**
 * Orkestrator hidroponik talang pipa PVC berlubang (Kelompok N). Satu panggilan, satu trace per
 * aturan; nilai yang tidak diberikan diambil dari registry asumsi dan dicatat di
 * `appliedAssumptionIds`. Murni, tanpa I/O.
 */

import { assumptionReader, type AssumptionOverrides } from './parameters/assumptions.js';
import { DEFAULT_ENGINEERING_LOCALE, type EngineeringLocale } from './parameters/locale.js';
import { gateEngineProvenance, type Provenance } from './provenance.js';
import type { CalculationTrace } from './compute-solution.js';
import type { RuleVersion } from './rule.js';
import { ENG_102 } from './rules/group-e-irrigation.js';
import { ENG_311, ENG_312, ENG_313, type HydroponicBomLine } from './rules/group-n-hydroponic.js';

/** Ukuran pipa talang yang lazim, dalam inci → nama ukuran nominalnya. */
const GULLY_SIZES: Readonly<Record<string, string>> = {
  '2': '2"',
  '2.5': '2½"',
  '3': '3"',
  '4': '4"',
};

/** Ukuran pipa talang yang bisa dihitung; di luar itu pemanggil menanyakannya lagi. */
export function isGullySizeInch(value: number): boolean {
  return String(value) in GULLY_SIZES;
}

export interface HydroponicInput {
  readonly gullies: number;
  readonly gullyLengthM: number;
  /** Jarak bak nutrisi ke rak, m. */
  readonly routeLengthM: number;
  readonly gullySizeInch?: number;
  readonly holeSpacingCm?: number;
  readonly flowPerGullyLpm?: number;
}

export interface HydroponicResult {
  readonly gullies: number;
  readonly gullyLengthM: number;
  readonly gullySize: string;
  readonly gullyFamily: 'PVC D';
  readonly holesPerGully: number;
  readonly totalHoles: number;
  readonly dropCm: number;
  readonly totalFlowLpm: number;
  readonly designFlowLs: number;
  readonly flowM3h: number;
  readonly supplySize: string;
  readonly returnSize: string;
  readonly pipeFamily: 'PVC AW';
  readonly bom: readonly HydroponicBomLine[];
  readonly appliedAssumptionIds: readonly string[];
  readonly traces: readonly CalculationTrace[];
  readonly overallProvenance: Provenance;
}

/** `locale` hanya memilih bahasa `explanation` di trace; angka tidak berubah. */
export function computeHydroponic(
  input: HydroponicInput,
  locale: EngineeringLocale = DEFAULT_ENGINEERING_LOCALE,
  overrides: AssumptionOverrides = {},
): HydroponicResult {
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

  const gullySizeInch = input.gullySizeInch ?? use('HYDRO_GULLY_SIZE_3IN');
  const gullySize = GULLY_SIZES[String(gullySizeInch)] ?? GULLY_SIZES['3']!;
  const holeSpacingCm = input.holeSpacingCm ?? use('HYDRO_HOLE_SPACING_20CM');
  const flowPerGullyLpm = input.flowPerGullyLpm ?? use('HYDRO_FLOW_PER_GULLY_2LPM');
  const slopePercent = use('HYDRO_GULLY_SLOPE_2PCT');
  const supplyVelocity = use('DESIGN_VELOCITY_PLASTIC');
  const returnVelocity = use('DRAIN_VELOCITY_GRAVITY');

  const layout = run(ENG_311, {
    gullies: input.gullies,
    gullyLengthM: input.gullyLengthM,
    holeSpacingCm,
    slopePercent,
  });
  const flow = run(ENG_312, { gullies: input.gullies, flowPerGullyLpm });
  const supply = run(ENG_102, { designFlowLs: flow.designFlowLs, velocityMs: supplyVelocity });
  // Pipa balik mengalir sendiri ke bak: debit yang sama pada kecepatan gravitasi.
  const back = run(ENG_102, { designFlowLs: flow.designFlowLs, velocityMs: returnVelocity });
  const bom = run(ENG_313, {
    gullies: input.gullies,
    gullyLengthM: input.gullyLengthM,
    routeLengthM: input.routeLengthM,
    gullySize,
    supplySize: supply.mainSize,
    returnSize: back.mainSize,
  });

  return {
    gullies: input.gullies,
    gullyLengthM: input.gullyLengthM,
    gullySize,
    gullyFamily: 'PVC D',
    holesPerGully: layout.holesPerGully,
    totalHoles: layout.totalHoles,
    dropCm: layout.dropCm,
    totalFlowLpm: flow.totalFlowLpm,
    designFlowLs: flow.designFlowLs,
    flowM3h: flow.flowM3h,
    supplySize: supply.mainSize,
    returnSize: back.mainSize,
    pipeFamily: 'PVC AW',
    bom: bom.lines,
    appliedAssumptionIds: [...new Set(applied)],
    traces,
    overallProvenance: traces.some((t) => t.provenance !== 'VERIFIED') ? 'ASSUMED' : 'VERIFIED',
  };
}
