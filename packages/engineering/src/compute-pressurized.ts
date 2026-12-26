/**
 * Orkestrator hidraulik bertekanan (fase 3): transfer pompa, sumur → tandon, dan jalur
 * bertekanan lain yang debit, panjang, dan tinggi statisnya diketahui. Satu panggilan, satu
 * trace per aturan — kembaran `computeIrrigation`. Murni, tanpa I/O.
 *
 * Nilai yang tidak diberikan pemanggil diambil dari registry asumsi dan DICATAT di
 * `appliedAssumptionIds`, supaya kartu "Asumsi sementara" menampilkannya dengan ID yang sama.
 */

import { assumptionReader, type AssumptionOverrides } from './parameters/assumptions.js';
import { sizeTableFor, wallSdrAssumptionId } from './parameters/size-tables.js';
import { DEFAULT_ENGINEERING_LOCALE, type EngineeringLocale } from './parameters/locale.js';
import { gateEngineProvenance, type Provenance } from './provenance.js';
import type { CalculationTrace } from './compute-solution.js';
import type { RuleVersion } from './rule.js';
import {
  ENG_201,
  ENG_202,
  ENG_203,
  ENG_204,
  ENG_205,
  ENG_206,
  ENG_207,
  ENG_714,
  type FittingMinorLossResult,
  type MinorFitting,
  type PipeRatingCheckResult,
  type PumpDutyResult,
  type SizeCandidate,
} from './rules/group-f-pressurized.js';
import { PN_CLASSES } from './rules/group-h-gravity.js';
import { headMToBar, round2 } from './units.js';

export type PipeMaterial = 'PVC' | 'HDPE' | 'PPR' | 'Galvanis';

export interface PressurizedInput {
  readonly designFlowLs: number;
  readonly routeLengthM: number;
  /** Positif = tujuan lebih tinggi dari sumber. */
  readonly staticHeadM: number;
  /** Tekanan sisa yang dibutuhkan di titik keluar; kosong → asumsi margin. */
  readonly residualPressureBar?: number;
  readonly material?: PipeMaterial;
  /** `false` memaksa evaluasi gravitasi (tanpa titik kerja pompa); kosong → dari tinggi statis. */
  readonly pumpRequired?: boolean;
  /**
   * Fitting yang benar-benar ada di jalur kritis. Diberikan → kehilangan sambungan dihitung per
   * fitting (ENG-207, masukan Leo 2026-10-22) dan bisa diperiksa suku per suku; tidak diberikan →
   * taksiran fraksi kerugian gesek (ENG-203) seperti sebelumnya.
   */
  readonly minorFittings?: readonly MinorFitting[];
  /**
   * Ukuran yang dipilih pengguna (P42-40). Hanya bisa MEMBESARKAN hasil hitungan: yang lebih kecil
   * atau tidak ada di tabel bahannya diabaikan, sehingga kebutuhan yang bertambah sesudahnya tetap
   * mendapat ukuran yang cukup.
   */
  readonly chosenSize?: string | null;
}

export interface PressurizedResult {
  readonly candidates: readonly SizeCandidate[];
  /** Ukuran yang dipakai: hasil hitungan, atau pilihan pengguna yang lebih besar. */
  readonly recommendedSize: string;
  /** Ukuran terkecil yang cukup menurut hitungan; beda dari `recommendedSize` bila dipilih sendiri. */
  readonly calculatedSize: string;
  readonly alternativeSize: string | null;
  readonly allCriteriaMet: boolean;
  readonly innerDiameterMm: number;
  readonly velocityMs: number;
  readonly frictionLossM: number;
  readonly minorLossM: number;
  /** Rincian kerugian per fitting bila daftarnya diberikan; `null` = taksiran fraksi. */
  readonly minorLossDetail: FittingMinorLossResult | null;
  readonly totalDynamicHeadM: number;
  readonly hazenWilliamsC: number;
  readonly pumpDuty: PumpDutyResult | null;
  /**
   * Tekanan kerja jalur dibandingkan dengan tekanan kerja pipanya (ENG-714, OQ-96). `ratingBar`
   * `null` = bahannya belum punya tekanan kerja di data mana pun (uPVC), jadi tidak dibandingkan.
   */
  readonly pressureRating: {
    readonly requiredBar: number;
    readonly ratingBar: number | null;
  } & PipeRatingCheckResult;
  readonly appliedAssumptionIds: readonly string[];
  readonly traces: readonly CalculationTrace[];
  readonly overallProvenance: Provenance;
}

function hazenWilliamsId(material: PipeMaterial | undefined): string {
  return material === 'Galvanis' ? 'HAZEN_WILLIAMS_C_GALVANIZED' : 'HAZEN_WILLIAMS_C_PLASTIC';
}

/** `locale` hanya memilih bahasa `explanation` di trace (P15-04b); angka tidak berubah. */
export function computePressurized(
  input: PressurizedInput,
  locale: EngineeringLocale = DEFAULT_ENGINEERING_LOCALE,
  /** Nilai asumsi yang diganti pengguna, per ID registry — menggantikan nilai baku. */
  overrides: AssumptionOverrides = {},
): PressurizedResult {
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
      // Panjang dan tinggi dari kalimat pengguna, bukan ukuran lapangan → tidak VERIFIED di sini.
      provenance: gateEngineProvenance({
        ruleStatus: rule.validationStatus,
        hasRealDimensions: false,
      }),
      hasRealDimensions: false,
      explanation: rule.explain(parsed, output, locale),
    });
    return output;
  }

  const hw = { c: use(hazenWilliamsId(input.material)) };
  const residualPressureBar = input.residualPressureBar ?? use('TRANSFER_DISCHARGE_MARGIN');
  const velocityMinMs = use('VELOCITY_MIN_SELF_CLEANING');
  const velocityMaxMs = use('VELOCITY_MAX_PLASTIC');
  const gradientMaxMPer100m = use('HEADLOSS_GRADIENT_MAX');
  const minorLossFraction = use('MINOR_LOSS_FRACTION');
  // HDPE/MDPE dijual dalam mm (OD); PVC dalam inci — label hasil langsung cocok dengan katalog.
  const table = sizeTableFor(input.material ?? 'PVC');
  // PVC: tebal resmi kelas AW, tanpa asumsi; HDPE: kelas SDR masih asumsi.
  const sdrId = wallSdrAssumptionId(table);
  const wallSdr = sdrId === null ? undefined : use(sdrId);

  const sizing = run(ENG_205, {
    designFlowLs: input.designFlowLs,
    lengthM: input.routeLengthM,
    staticHeadM: input.staticHeadM,
    residualPressureBar,
    hazenWilliamsC: hw.c,
    velocityMinMs,
    velocityMaxMs,
    gradientMaxMPer100m,
    minorLossFraction,
    sizeTable: table,
    wallSdr,
  });
  const calculatedIndex = sizing.candidates.findIndex((c) => c.size === sizing.recommended);
  const chosenIndex = sizing.candidates.findIndex((c) => c.size === input.chosenSize);
  const pick = sizing.candidates[Math.max(calculatedIndex, chosenIndex)]!;
  const enlarged = pick.size !== sizing.recommended;

  // Rantai perhitungan untuk ukuran terpilih — tiap langkah punya trace-nya sendiri.
  const velocity = run(ENG_201, {
    designFlowLs: input.designFlowLs,
    innerDiameterMm: pick.innerDiameterMm,
  });
  const friction = run(ENG_202, {
    designFlowLs: input.designFlowLs,
    innerDiameterMm: pick.innerDiameterMm,
    lengthM: input.routeLengthM,
    hazenWilliamsC: hw.c,
  });
  // Daftar fitting diberikan → tiap suku kerugiannya tampil dan bisa dihitung ulang pemeriksa.
  const minorDetail =
    input.minorFittings !== undefined && input.minorFittings.length > 0
      ? run(ENG_207, { velocityMs: velocity.velocityMs, fittings: input.minorFittings })
      : null;
  const minor =
    minorDetail ??
    run(ENG_203, {
      frictionLossM: friction.frictionLossM,
      fraction: minorLossFraction,
    });
  const tdh = run(ENG_204, {
    staticHeadM: input.staticHeadM,
    frictionLossM: friction.frictionLossM,
    minorLossM: minor.minorLossM,
    residualPressureBar,
  });

  // Tekanan kerja pipa: HDPE punya padanan PN dari kelas SDR-nya (PN = bar), uPVC menyimpan nama
  // kelas tanpa tekanan kerja di katalog maupun data standar. Di situ pembandingnya `null` dan
  // aturannya mengatakan hal itu, bukan mengarang bar (keputusan pemilik 2026-11-24, OQ-96).
  const ratingBar =
    wallSdr === undefined ? null : (PN_CLASSES.find((c) => c.sdr === wallSdr)?.pn ?? null);
  const requiredBar = round2(headMToBar(tdh.totalDynamicHeadM));
  const rating = run(ENG_714, { requiredBar, ratingBar });

  const pumpRequired = input.pumpRequired ?? input.staticHeadM >= 0;
  let pumpDuty: PumpDutyResult | null = null;
  if (pumpRequired) {
    pumpDuty = run(ENG_206, {
      designFlowLs: input.designFlowLs,
      totalDynamicHeadM: tdh.totalDynamicHeadM,
      efficiency: use('PUMP_EFFICIENCY_INDICATIVE'),
    });
  }

  return {
    candidates: sizing.candidates,
    recommendedSize: pick.size,
    calculatedSize: sizing.recommended,
    // Satu ukuran di atas hitungan bukan lagi alternatif bagi yang sudah memilih lebih besar.
    alternativeSize: enlarged ? null : sizing.alternative,
    allCriteriaMet: sizing.allCriteriaMet,
    innerDiameterMm: pick.innerDiameterMm,
    velocityMs: velocity.velocityMs,
    frictionLossM: friction.frictionLossM,
    minorLossM: minor.minorLossM,
    minorLossDetail: minorDetail,
    totalDynamicHeadM: tdh.totalDynamicHeadM,
    hazenWilliamsC: hw.c,
    pumpDuty,
    pressureRating: { requiredBar, ratingBar, ...rating },
    appliedAssumptionIds: [...new Set(applied)],
    traces,
    overallProvenance: traces.some((t) => t.provenance !== 'VERIFIED') ? 'ASSUMED' : 'VERIFIED',
  };
}
