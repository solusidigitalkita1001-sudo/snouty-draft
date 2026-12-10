/**
 * Kelompok N — hidroponik talang pipa PVC berlubang (NFT/DFT). Keputusan pemilik 2026-12-10,
 * berangkat dari chat pelanggan "tambahkan 1 pipa untuk tanaman hidroponik di teras lantai 2".
 *
 * Yang dihitung: jumlah lubang tanam dan turun talang (geometri), debit sirkulasi dari debit per
 * talang, ukuran pipa pasok dan pipa balik (kontinuitas, memakai ENG-102), dan daftar material:
 * pipa talang, tutup ujung, pipa pasok, pipa balik. Pompa, bak nutrisi, netpot, dan pipa pembagi
 * di ujung rak di luar hitungan ini. Semua `REQUIRES_DOMAIN_VALIDATION`.
 */

import { localized, requireInt, requireNumber, type RuleVersion } from '../rule.js';
import { round1, round2 } from '../units.js';

const PENDING = 'REQUIRES_DOMAIN_VALIDATION' as const;
const ROD_METERS = 4;

// ── ENG-311 · Tata letak talang ─────────────────────────────────────────────

export interface GullyLayoutInput {
  readonly gullies: number;
  readonly gullyLengthM: number;
  readonly holeSpacingCm: number;
  readonly slopePercent: number;
}
export interface GullyLayoutResult {
  readonly holesPerGully: number;
  readonly totalHoles: number;
  /** Beda tinggi ujung masuk dan ujung keluar satu talang, cm. */
  readonly dropCm: number;
  readonly gullyMeters: number;
}

export const ENG_311: RuleVersion<GullyLayoutInput, GullyLayoutResult> = {
  ruleId: 'ENG-311',
  version: 1,
  category: 'load_sizing',
  parseInput: (raw) => {
    const o = (raw ?? {}) as Record<string, unknown>;
    return {
      gullies: requireInt('ENG-311', 'gullies', o['gullies'], { min: 1, max: 500 }),
      gullyLengthM: requireNumber('ENG-311', 'gullyLengthM', o['gullyLengthM'], {
        min: 0.5,
        max: 24,
      }),
      holeSpacingCm: requireNumber('ENG-311', 'holeSpacingCm', o['holeSpacingCm'], {
        min: 5,
        max: 100,
      }),
      slopePercent: requireNumber('ENG-311', 'slopePercent', o['slopePercent'], {
        min: 0,
        max: 10,
      }),
    };
  },
  compute: (input) => {
    const holesPerGully = Math.floor((input.gullyLengthM * 100) / input.holeSpacingCm);
    return {
      holesPerGully,
      totalHoles: holesPerGully * input.gullies,
      // Panjang (m) × kemiringan (%) = turun dalam cm.
      dropCm: round1(input.gullyLengthM * input.slopePercent),
      gullyMeters: round2(input.gullyLengthM * input.gullies),
    };
  },
  sourceReference:
    'Geometri: lubang per talang = panjang ÷ jarak lubang; turun = panjang × kemiringan',
  validationStatus: PENDING,
  testCases: [
    {
      name: '8 talang 4 m, lubang tiap 20 cm, miring 2 % → 20 lubang per talang, turun 8 cm',
      input: { gullies: 8, gullyLengthM: 4, holeSpacingCm: 20, slopePercent: 2 },
      expected: { holesPerGully: 20, totalHoles: 160, dropCm: 8, gullyMeters: 32 },
    },
  ],
  explain: (input, output, locale) =>
    localized(locale, {
      id: `${output.totalHoles} lubang tanam: ${input.gullies} talang × ${output.holesPerGully} lubang (talang ${input.gullyLengthM} m, lubang tiap ${input.holeSpacingCm} cm). Kemiringan ${input.slopePercent} % berarti ujung keluar tiap talang ${output.dropCm} cm lebih rendah dari ujung masuknya.`,
      en: `${output.totalHoles} planting holes: ${input.gullies} channels × ${output.holesPerGully} holes (${input.gullyLengthM} m channel, one hole every ${input.holeSpacingCm} cm). A ${input.slopePercent} % slope puts the outlet end of each channel ${output.dropCm} cm below its inlet end.`,
    }),
};

// ── ENG-312 · Debit sirkulasi ───────────────────────────────────────────────

export interface CirculationFlowInput {
  readonly gullies: number;
  readonly flowPerGullyLpm: number;
}
export interface CirculationFlowResult {
  readonly totalFlowLpm: number;
  readonly designFlowLs: number;
  readonly flowM3h: number;
}

export const ENG_312: RuleVersion<CirculationFlowInput, CirculationFlowResult> = {
  ruleId: 'ENG-312',
  version: 1,
  category: 'load_sizing',
  parseInput: (raw) => {
    const o = (raw ?? {}) as Record<string, unknown>;
    return {
      gullies: requireInt('ENG-312', 'gullies', o['gullies'], { min: 1, max: 500 }),
      flowPerGullyLpm: requireNumber('ENG-312', 'flowPerGullyLpm', o['flowPerGullyLpm'], {
        min: 0.2,
        max: 20,
      }),
    };
  },
  compute: (input) => {
    const totalFlowLpm = round2(input.gullies * input.flowPerGullyLpm);
    return {
      totalFlowLpm,
      designFlowLs: round2(totalFlowLpm / 60),
      flowM3h: round2((totalFlowLpm * 60) / 1000),
    };
  },
  sourceReference: 'Q = jumlah talang × debit per talang',
  validationStatus: PENDING,
  testCases: [
    {
      name: '8 talang × 2 liter/menit → 16 liter/menit → 0,27 l/s',
      input: { gullies: 8, flowPerGullyLpm: 2 },
      expected: { totalFlowLpm: 16, designFlowLs: 0.27, flowM3h: 0.96 },
    },
  ],
  explain: (input, output, locale) =>
    localized(locale, {
      id: `Debit sirkulasi ${output.totalFlowLpm} liter/menit (${output.designFlowLs} l/s) = ${input.gullies} talang × ${input.flowPerGullyLpm} liter/menit.`,
      en: `Circulation flow ${output.totalFlowLpm} litres/minute (${output.designFlowLs} l/s) = ${input.gullies} channels × ${input.flowPerGullyLpm} litres/minute.`,
    }),
};

// ── ENG-313 · Daftar material hidroponik ────────────────────────────────────

export interface HydroponicBomInput {
  readonly gullies: number;
  readonly gullyLengthM: number;
  readonly routeLengthM: number;
  readonly gullySize: string;
  readonly supplySize: string;
  readonly returnSize: string;
}
export interface HydroponicBomLine {
  readonly item: string;
  readonly size: string;
  readonly quantity: number;
  readonly unit: 'batang' | 'pcs' | 'kaleng';
}
export interface HydroponicBomResult {
  readonly gullyRods: number;
  readonly supplyRods: number;
  readonly returnRods: number;
  readonly lines: readonly HydroponicBomLine[];
}

export const ENG_313: RuleVersion<HydroponicBomInput, HydroponicBomResult> = {
  ruleId: 'ENG-313',
  version: 1,
  category: 'material',
  parseInput: (raw) => {
    const o = (raw ?? {}) as Record<string, unknown>;
    return {
      gullies: requireInt('ENG-313', 'gullies', o['gullies'], { min: 1, max: 500 }),
      gullyLengthM: requireNumber('ENG-313', 'gullyLengthM', o['gullyLengthM'], {
        min: 0.5,
        max: 24,
      }),
      routeLengthM: requireNumber('ENG-313', 'routeLengthM', o['routeLengthM'], {
        min: 0.5,
        max: 500,
      }),
      gullySize: String(o['gullySize'] ?? ''),
      supplySize: String(o['supplySize'] ?? ''),
      returnSize: String(o['returnSize'] ?? ''),
    };
  },
  compute: (input) => {
    // Tiap talang dipotong dari batangnya sendiri: sisa potongan tidak disambung menjadi talang.
    const gullyRods = Math.ceil(input.gullyLengthM / ROD_METERS) * input.gullies;
    const supplyRods = Math.ceil(input.routeLengthM / ROD_METERS);
    const returnRods = Math.ceil(input.routeLengthM / ROD_METERS);
    return {
      gullyRods,
      supplyRods,
      returnRods,
      lines: [
        { item: 'Pipa talang PVC D', size: input.gullySize, quantity: gullyRods, unit: 'batang' },
        {
          item: 'Dop / tutup ujung talang',
          size: input.gullySize,
          quantity: 2 * input.gullies,
          unit: 'pcs',
        },
        { item: 'Pipa pasok PVC AW', size: input.supplySize, quantity: supplyRods, unit: 'batang' },
        { item: 'Elbow 90°', size: input.supplySize, quantity: 2, unit: 'pcs' },
        { item: 'Pipa balik PVC AW', size: input.returnSize, quantity: returnRods, unit: 'batang' },
        { item: 'Elbow 90°', size: input.returnSize, quantity: 2, unit: 'pcs' },
        { item: 'Lem PVC', size: '-', quantity: 1, unit: 'kaleng' },
      ],
    };
  },
  sourceReference:
    'Estimasi tata letak: satu talang dari batangnya sendiri; pipa pasok dan pipa balik masing-masing sepanjang jarak bak ke rak; batang 4 m',
  validationStatus: PENDING,
  testCases: [
    {
      name: '8 talang 4 m, bak 5 m dari rak, talang 3", pasok 1/2", balik 3/4"',
      input: {
        gullies: 8,
        gullyLengthM: 4,
        routeLengthM: 5,
        gullySize: '3"',
        supplySize: '1/2"',
        returnSize: '3/4"',
      },
      expected: {
        gullyRods: 8,
        supplyRods: 2,
        returnRods: 2,
        lines: [
          { item: 'Pipa talang PVC D', size: '3"', quantity: 8, unit: 'batang' },
          { item: 'Dop / tutup ujung talang', size: '3"', quantity: 16, unit: 'pcs' },
          { item: 'Pipa pasok PVC AW', size: '1/2"', quantity: 2, unit: 'batang' },
          { item: 'Elbow 90°', size: '1/2"', quantity: 2, unit: 'pcs' },
          { item: 'Pipa balik PVC AW', size: '3/4"', quantity: 2, unit: 'batang' },
          { item: 'Elbow 90°', size: '3/4"', quantity: 2, unit: 'pcs' },
          { item: 'Lem PVC', size: '-', quantity: 1, unit: 'kaleng' },
        ],
      },
    },
  ],
  explain: (input, output, locale) =>
    localized(locale, {
      id: `${output.gullyRods} batang pipa talang ${input.gullySize} untuk ${input.gullies} talang ${input.gullyLengthM} m dengan dua tutup ujung tiap talang; pipa pasok ${input.supplySize} dan pipa balik ${input.returnSize} masing-masing sepanjang ${input.routeLengthM} m dari bak ke rak; batang 4 m. Pipa pembagi di ujung rak mengikuti lebar raknya dan belum masuk daftar ini.`,
      en: `${output.gullyRods} lengths of ${input.gullySize} channel pipe for ${input.gullies} channels of ${input.gullyLengthM} m with two end caps each; ${input.supplySize} supply pipe and ${input.returnSize} return pipe, each ${input.routeLengthM} m from the reservoir to the rack; 4 m pipe lengths. The header pipes at the rack ends follow the rack width and are not in this list yet.`,
    }),
};

export const GROUP_N = [ENG_311, ENG_312, ENG_313] as const;
