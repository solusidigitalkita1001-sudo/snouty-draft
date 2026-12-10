/**
 * Hasil engine hidroponik talang pipa (Kelompok N) + trace → apa yang dilihat pengguna di layar
 * solusi. Kembaran `pond-view.ts` untuk kasus teknis `hydroponic`; invarian T-1 sama: setiap baris
 * membawa `traceIds`, "DASAR PERHITUNGAN" dari `explanation` aturan. **Fungsi murni.**
 */
import {
  applyAssumption,
  assumptionDescription,
  isGullySizeInch,
  type HydroponicInput,
  type HydroponicResult,
} from '@snouty/engineering';
import { DEFAULT_LOCALE, type Locale } from '@snouty/shared-types';
import type {
  Assumption,
  BomItem,
  KeyValue,
  Provenance,
  RecommendationStats,
  RequirementState,
  SystemLine,
  TechnicalParameter,
} from '@snouty/shared-types';
import type { IdentifiedTrace } from './solution-view.js';

function traceIdsFor(traces: readonly IdentifiedTrace[], ...ruleIds: string[]): readonly string[] {
  return traces.filter((trace) => ruleIds.includes(trace.ruleId)).map((trace) => trace.id);
}
function explanationFor(traces: readonly IdentifiedTrace[], ruleId: string): string {
  return traces.find((trace) => trace.ruleId === ruleId)?.explanation ?? '';
}
function provenanceFor(traces: readonly IdentifiedTrace[], ids: readonly string[]): Provenance {
  const order: readonly Provenance[] = ['VERIFIED', 'ESTIMATED', 'ASSUMED', 'UNAVAILABLE'];
  let worst: Provenance = 'VERIFIED';
  for (const trace of traces) {
    if (!ids.includes(trace.id)) continue;
    if (order.indexOf(trace.provenance) > order.indexOf(worst)) worst = trace.provenance;
  }
  return worst;
}

function numberOf(p: TechnicalParameter | undefined): number | undefined {
  return typeof p?.value === 'number' ? p.value : undefined;
}

/**
 * Parameter kasus `hydroponic` → masukan engine; yang kosong dibiarkan untuk asumsi engine. Ukuran
 * talang di luar yang lazim tidak dipakai — hitungannya jatuh ke anggapan, yang tampil sebagai
 * anggapan di layar solusi.
 */
export function hydroponicInputFrom(state: RequirementState): HydroponicInput | null {
  if (state.useCase?.kind !== 'technical' || state.useCase.caseId !== 'hydroponic') return null;
  const p = state.useCase.parameters;
  const gullies = numberOf(p['gully_count']);
  const gullyLengthM = numberOf(p['gully_length']);
  const routeLengthM = numberOf(p['reservoir_distance']);
  if (gullies === undefined || gullyLengthM === undefined || routeLengthM === undefined) {
    return null;
  }
  const size = numberOf(p['gully_size_inch']);
  const holeSpacingCm = numberOf(p['hole_spacing_cm']);
  const flowPerGullyLpm = numberOf(p['gully_flow_lpm']);
  return {
    gullies: Math.max(1, Math.round(gullies)),
    gullyLengthM,
    routeLengthM,
    ...(size !== undefined && isGullySizeInch(size) ? { gullySizeInch: size } : {}),
    ...(holeSpacingCm !== undefined ? { holeSpacingCm } : {}),
    ...(flowPerGullyLpm !== undefined ? { flowPerGullyLpm } : {}),
  };
}

const idNum = (n: number) => String(n).replace('.', ',');
/** Indonesia: koma desimal; Inggris: titik desimal tanpa pemisah ribuan. */
const id = (n: number, locale: Locale = DEFAULT_LOCALE): string =>
  locale === 'en'
    ? n.toLocaleString('en-US', { maximumFractionDigits: 2, useGrouping: false })
    : idNum(n);

export function hydroponicHighlights(
  result: HydroponicResult,
  productCount: number,
  locale: Locale = DEFAULT_LOCALE,
): readonly KeyValue[] {
  const en = locale === 'en';
  return [
    { label: en ? 'Planting holes' : 'Lubang tanam', value: `${result.totalHoles}` },
    {
      label: en ? 'Circulation flow' : 'Debit sirkulasi',
      value: en
        ? `${id(result.totalFlowLpm, locale)} litres/minute`
        : `${id(result.totalFlowLpm, locale)} liter/menit`,
    },
    {
      label: en ? 'Channel pipe' : 'Pipa talang',
      value: `${result.gullyFamily} ${result.gullySize}`,
    },
    {
      label: en ? 'Supply pipe' : 'Pipa pasok',
      value: `${result.pipeFamily} ${result.supplySize}`,
    },
    {
      label: en ? 'Return pipe' : 'Pipa balik',
      value: `${result.pipeFamily} ${result.returnSize}`,
    },
    ...(productCount > 0
      ? [{ label: en ? 'Pralon products' : 'Produk Pralon', value: `${productCount} item` }]
      : []),
  ];
}

/** `stats` bangunan tetap diisi demi pembaca lama (laporan, riwayat). */
export function hydroponicLegacyStats(
  result: HydroponicResult,
  productCount: number,
): RecommendationStats {
  return {
    outletCount: result.totalHoles,
    mainSize: result.supplySize,
    branchCount: result.gullies,
    fixtureConnectionSize: result.gullySize,
    productCount,
  };
}

export function hydroponicSystemLinesFrom(
  result: HydroponicResult,
  traces: readonly IdentifiedTrace[],
  locale: Locale = DEFAULT_LOCALE,
): readonly SystemLine[] {
  const en = locale === 'en';
  const gully = traceIdsFor(traces, 'ENG-311');
  const flow = traceIdsFor(traces, 'ENG-312', 'ENG-102');
  // ENG-102 dijalankan dua kali: pipa pasok lebih dulu, lalu pipa balik.
  const [supplyBasis, returnBasis] = traces
    .filter((trace) => trace.ruleId === 'ENG-102')
    .map((trace) => trace.explanation);
  return [
    {
      name: en ? `${result.pipeFamily} supply pipe` : `Pipa pasok ${result.pipeFamily}`,
      path: en ? 'Nutrient reservoir / pump → rack' : 'Bak nutrisi / pompa → rak talang',
      size: result.supplySize,
      reason: `${explanationFor(traces, 'ENG-312')} ${supplyBasis ?? ''}`.trim(),
      provenance: provenanceFor(traces, flow),
      traceIds: flow,
      role: 'main',
    },
    {
      name: en ? `${result.gullyFamily} channel pipe` : `Pipa talang ${result.gullyFamily}`,
      path: en ? 'Growing channels on the rack' : 'Talang tanam di rak',
      size: result.gullySize,
      reason: explanationFor(traces, 'ENG-311'),
      provenance: provenanceFor(traces, gully),
      traceIds: gully,
      role: 'branch',
    },
    {
      name: en ? `${result.pipeFamily} return pipe` : `Pipa balik ${result.pipeFamily}`,
      path: en ? 'Rack → nutrient reservoir' : 'Rak talang → bak nutrisi',
      size: result.returnSize,
      reason: returnBasis ?? '',
      provenance: provenanceFor(traces, flow),
      traceIds: flow,
      role: 'branch',
    },
  ];
}

/** Nama baris BOM dari engine (Indonesia) → padanan Inggris; yang tak dikenal dipakai apa adanya. */
const BOM_ITEM_EN: Readonly<Record<string, string>> = {
  'Pipa talang PVC D': 'PVC D channel pipe',
  'Dop / tutup ujung talang': 'Channel end cap',
  'Pipa pasok PVC AW': 'PVC AW supply pipe',
  'Pipa balik PVC AW': 'PVC AW return pipe',
  'Elbow 90°': 'Elbow 90°',
  'Lem PVC': 'PVC solvent cement',
};

export function hydroponicBomItemsFrom(
  result: HydroponicResult,
  traces: readonly IdentifiedTrace[],
  locale: Locale = DEFAULT_LOCALE,
): readonly BomItem[] {
  const bomTraces = traceIdsFor(traces, 'ENG-313');
  const basis = explanationFor(traces, 'ENG-313');
  const provenance = provenanceFor(traces, bomTraces);
  return result.bom.map((line) => ({
    item: locale === 'en' ? (BOM_ITEM_EN[line.item] ?? line.item) : line.item,
    size: line.size,
    quantity: line.quantity,
    unit: line.unit,
    basis,
    provenance,
    traceIds: bomTraces,
    ...(line.item === 'Lem PVC' ? { askPralon: true as const } : {}),
  }));
}

/** Asumsi: cara hitung (pertama) + asumsi registry yang dipakai engine. */
export function hydroponicAssumptionsFrom(
  result: HydroponicResult,
  locale: Locale = DEFAULT_LOCALE,
): readonly Assumption[] {
  // Kemiringan talang tidak punya parameter kasus sendiri, jadi tidak ada yang diperbaiki di sana.
  const fieldFor = (parameter: string): string =>
    parameter === 'gully_size_inch' ||
    parameter === 'hole_spacing_cm' ||
    parameter === 'gully_flow_lpm'
      ? parameter
      : '';
  return [
    {
      text:
        locale === 'en'
          ? 'How it is worked out: channel length divided by the hole spacing gives the planting holes; the number of channels times the flow per channel gives the circulation flow, and the supply and return pipes are the sizes that carry that flow at a safe speed. The pump, the nutrient reservoir, the net pots and the header pipes at the rack ends are outside this calculation. This is an initial estimate not yet checked by the Pralon technical team, not a working drawing.'
          : 'Cara hitungnya: panjang talang dibagi jarak lubang memberi jumlah lubang tanam; jumlah talang dikali debit per talang memberi debit sirkulasi, dan pipa pasok serta pipa balik dipilih ukuran yang mengalirkan debit itu dengan kecepatan aman. Pompa, bak nutrisi, netpot, dan pipa pembagi di ujung rak di luar hitungan ini. Ini perkiraan awal yang belum diperiksa tim teknis Pralon, bukan gambar kerja.',
      fieldPath: '',
      ruleId: 'ENG-311',
    },
    ...result.appliedAssumptionIds.map((aid) => {
      const a = applyAssumption(aid);
      return {
        text: assumptionDescription(aid, locale),
        fieldPath: fieldFor(a.parameter),
        ruleId: 'ENG-311',
        assumptionId: a.id,
      };
    }),
  ];
}

/** Prosa deterministik — setiap angka dari hasil hitungan (REC-1). */
export function hydroponicProse(
  result: HydroponicResult,
  locale: Locale = DEFAULT_LOCALE,
): { headline: string; body: string } {
  if (locale === 'en') {
    const l: Locale = 'en';
    return {
      headline: `${result.gullies} ${result.gullyFamily} ${result.gullySize} channels of ${id(result.gullyLengthM, l)} m with ${result.totalHoles} planting holes`,
      body: `Each channel has ${result.holesPerGully} holes and drops ${id(result.dropCm, l)} cm towards its return end. Circulation needs ${id(result.totalFlowLpm, l)} litres/minute (${id(result.designFlowLs, l)} l/s): that is the flow the pump has to deliver, through a ${result.supplySize} class AW supply pipe, with a ${result.returnSize} return pipe back to the reservoir. The materials list and Pralon products are in the next tab; initial estimate, not a final design.`,
    };
  }
  return {
    headline: `${result.gullies} talang ${result.gullyFamily} ${result.gullySize} sepanjang ${id(result.gullyLengthM)} m dengan ${result.totalHoles} lubang tanam`,
    body: `Tiap talang berisi ${result.holesPerGully} lubang dan turun ${id(result.dropCm)} cm ke ujung baliknya. Sirkulasinya butuh ${id(result.totalFlowLpm)} liter/menit (${id(result.designFlowLs)} l/s): itu debit yang harus dialirkan pompanya, lewat pipa pasok ${result.supplySize} kelas AW, dengan pipa balik ${result.returnSize} ke bak nutrisi. Daftar material dan produk Pralon di tab berikutnya; perkiraan awal, bukan desain final.`,
  };
}
