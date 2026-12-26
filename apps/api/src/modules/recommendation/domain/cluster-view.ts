/**
 * Hasil hitung cluster (ENG-405/420/421 + Kelompok F) → layar solusi: pipa utama, sambungan tiap
 * rumah, pompa, dan daftar belanja yang mencakup seluruh rumah (laporan pemilik 2026-12-26: "masa
 * quantity nya dikit banget? itu kan buat cluster"). **Fungsi murni.**
 */
import type { NetworkResult } from '@snouty/engineering';
import {
  DEFAULT_LOCALE,
  type BomItem,
  type KeyValue,
  type Locale,
  type RecommendationStats,
  type SystemLine,
} from '@snouty/shared-types';
import { solventCement } from './fitting-bom.js';
import { pipePurchase, type StockLength } from './pipe-quantity.js';
import { provenanceFor, traceIdsFor, type IdentifiedTrace } from './solution-view.js';

const num = (value: number, locale: Locale) =>
  value.toLocaleString(locale === 'en' ? 'en-US' : 'id-ID', { maximumFractionDigits: 2 });

function explanation(traces: readonly IdentifiedTrace[], ruleId: string, last = false): string {
  const own = traces.filter((trace) => trace.ruleId === ruleId);
  return (last ? own.at(-1) : own[0])?.explanation ?? '';
}

const planOf = (result: NetworkResult) => {
  if (result.cluster === null) throw new Error('hasil jaringan ini bukan cluster');
  return result.cluster;
};

export function clusterStats(result: NetworkResult, productCount: number): RecommendationStats {
  return {
    outletCount: result.connections,
    mainSize: result.recommendedSize,
    branchCount: result.connections,
    fixtureConnectionSize: planOf(result).connection.size,
    productCount,
  };
}

export function clusterHighlights(
  result: NetworkResult,
  family: string,
  productCount: number,
  locale: Locale = DEFAULT_LOCALE,
): readonly KeyValue[] {
  const en = locale === 'en';
  const plan = planOf(result);
  const pump = result.pumpDuty;
  return [
    { label: en ? 'Houses' : 'Rumah', value: num(result.connections, locale) },
    {
      label: en ? 'Busy-hour flow' : 'Debit saat ramai',
      value: `${num(result.peakFlowLs, locale)} l/s`,
    },
    {
      label: en ? 'Main pipe' : 'Pipa utama',
      value: `${family} ${result.recommendedSize} · ${num(plan.mainLengthM, locale)} m`,
    },
    {
      label: en ? 'House connections' : 'Sambungan rumah',
      value: `${family} ${plan.connection.size} · ${num(plan.connectionTotalM, locale)} m`,
    },
    {
      label: en ? 'Velocity in the main' : 'Kecepatan di pipa utama',
      value: `${num(result.velocityMs, locale)} m/s`,
    },
    {
      label: en ? 'Total head' : 'Head total',
      value: `${num(result.totalDynamicHeadM, locale)} m`,
    },
    ...(pump
      ? [
          {
            label: en ? 'Pump duty point' : 'Titik kerja pompa',
            value: `${num(pump.flowM3h, locale)} ${en ? 'm³/h' : 'm³/jam'} @ ${num(pump.headM, locale)} m`,
          },
        ]
      : []),
    ...(productCount > 0
      ? [{ label: en ? 'Pralon products' : 'Produk Pralon', value: `${productCount} item` }]
      : []),
  ];
}

export function clusterSystemLines(
  result: NetworkResult,
  family: string,
  traces: readonly IdentifiedTrace[],
  locale: Locale = DEFAULT_LOCALE,
): readonly SystemLine[] {
  const en = locale === 'en';
  const plan = planOf(result);
  const sizing = traces.filter((trace) => trace.ruleId === 'ENG-205').map((trace) => trace.id);
  const main = [
    ...traceIdsFor(traces, 'ENG-420'),
    ...sizing.slice(0, 1),
    ...traceIdsFor(traces, 'ENG-201', 'ENG-202'),
  ];
  const service = [...sizing.slice(1), ...traceIdsFor(traces, 'ENG-421')];
  const head = traceIdsFor(traces, 'ENG-415', 'ENG-206');
  const pump = result.pumpDuty;
  return [
    {
      name: en ? `${family} main pipe` : `Pipa utama ${family}`,
      path: en ? 'Source → past every house' : 'Sumber → melewati semua rumah',
      size: result.recommendedSize,
      reason: `${explanation(traces, 'ENG-420')} ${explanation(traces, 'ENG-205')}`.trim(),
      provenance: provenanceFor(traces, main),
      traceIds: main,
      role: 'main',
    },
    {
      name: en
        ? `${family} house connections (${result.connections})`
        : `Sambungan rumah ${family} (${result.connections})`,
      path: en ? 'Main pipe → house meter' : 'Pipa utama → meteran rumah',
      size: plan.connection.size,
      reason: `${explanation(traces, 'ENG-205', true)} ${explanation(traces, 'ENG-421')}`.trim(),
      provenance: provenanceFor(traces, service),
      traceIds: service,
      role: 'branch',
    },
    {
      name: pump
        ? en
          ? 'Pump (duty point)'
          : 'Pompa (titik kerja)'
        : en
          ? 'Gravity flow'
          : 'Aliran gravitasi',
      path: en ? 'Source → main pipe' : 'Sumber → pipa utama',
      size: pump
        ? `${num(pump.flowM3h, locale)} ${en ? 'm³/h' : 'm³/jam'} @ ${num(pump.headM, locale)} m`
        : `${num(result.totalDynamicHeadM, locale)} m`,
      reason: `${explanation(traces, 'ENG-415')} ${explanation(traces, 'ENG-206')}`.trim(),
      provenance: provenanceFor(traces, head),
      traceIds: head,
      role: 'fitting',
    },
  ];
}

/** "1½" × 1"": ukuran utama lalu cabang, penulisan yang sama dengan produk di katalog. */
export function clusterTeeSize(result: NetworkResult): string {
  const branch = planOf(result).connection.size;
  return branch === result.recommendedSize ? branch : `${result.recommendedSize} × ${branch}`;
}

export type ClusterFitting = 'tee' | 'elbow' | 'mainElbow' | 'cap';

export function clusterBomItems(
  result: NetworkResult,
  family: string,
  traces: readonly IdentifiedTrace[],
  locale: Locale = DEFAULT_LOCALE,
  stock: { readonly main: StockLength | null; readonly connection: StockLength | null },
  productIds: Partial<Record<ClusterFitting, string>> = {},
): readonly BomItem[] {
  const en = locale === 'en';
  const plan = planOf(result);
  const { counts, connection } = plan;
  const houses = result.connections;
  const mainSize = result.recommendedSize;
  const ids = traceIdsFor(traces, 'ENG-421', 'ENG-205');
  const provenance = provenanceFor(traces, ids);
  const pipe = (
    item: string,
    size: string,
    lengthM: number,
    detail: string,
    rod: StockLength | null,
    runs: number,
  ): BomItem => {
    const buy = pipePurchase(lengthM, detail, rod, locale, plan.cuttingAllowancePct, runs);
    return {
      item,
      purpose: item,
      size,
      system: 'clean_water',
      quantity: buy.quantity,
      unit: buy.unit,
      netLengthM: lengthM,
      allowancePct: buy.allowancePct,
      basis: `${explanation(traces, 'ENG-421')} ${buy.basis}`.trim(),
      calc: buy.calc,
      provenance,
      traceIds: ids,
      ...(buy.productId ? { productId: buy.productId } : {}),
      ...(buy.rod ? { rod: buy.rod } : {}),
      ...(buy.joints ? { joints: buy.joints } : {}),
    };
  };
  const pieces = (
    item: string,
    size: string,
    quantity: number,
    method: string,
    productId?: string,
  ): BomItem => ({
    item,
    size,
    system: 'clean_water',
    quantity,
    unit: 'pcs',
    basis: `${method} = ${quantity} pcs.`,
    calc: { method, working: String(quantity), result: `${quantity} pcs` },
    provenance,
    traceIds: ids,
    ...(productId ? { productId } : {}),
  });
  const perHouse = en ? `One per house, ${houses} houses` : `Satu per rumah, ${houses} rumah`;
  const rows: BomItem[] = [
    pipe(
      en ? `${family} pipe (main)` : `Pipa ${family} (utama)`,
      mainSize,
      plan.mainLengthM,
      en
        ? `main ${num(plan.mainLengthM, locale)} m`
        : `pipa utama ${num(plan.mainLengthM, locale)} m`,
      stock.main,
      1,
    ),
    pipe(
      en ? `${family} pipe (house connections)` : `Pipa ${family} (sambungan rumah)`,
      connection.size,
      plan.connectionTotalM,
      en ? `connections to ${houses} houses` : `sambungan ke ${houses} rumah`,
      stock.connection,
      houses,
    ),
    pieces(
      en ? 'Tee to each house' : 'Tee ke tiap rumah',
      clusterTeeSize(result),
      counts.tees,
      perHouse,
      productIds.tee,
    ),
    pieces(
      en ? 'Elbow 90° (up to the meter)' : 'Elbow 90° (naik ke meteran)',
      connection.size,
      counts.connectionElbows,
      perHouse,
      productIds.elbow,
    ),
    pieces(
      en ? 'Stop valve per house' : 'Stop kran tiap rumah',
      connection.size,
      counts.houseValves,
      perHouse,
    ),
  ];
  if (counts.mainElbows > 0) {
    rows.push(
      pieces(
        en ? 'Elbow 90° (main pipe bends)' : 'Elbow 90° (belokan pipa utama)',
        mainSize,
        counts.mainElbows,
        en ? 'Bends in the main on the plan' : 'Belokan pipa utama di denah',
        productIds.mainElbow,
      ),
    );
  }
  rows.push(
    pieces(
      en ? 'Main pipe valve' : 'Katup pipa utama',
      mainSize,
      counts.mainValves,
      en
        ? 'Near the source and at the end for flushing'
        : 'Di dekat sumber dan di ujung untuk menguras',
    ),
    pieces(
      en ? 'End cap' : 'Dop ujung pipa utama',
      mainSize,
      counts.endCaps,
      en ? 'At the end of the main' : 'Di ujung pipa utama',
      productIds.cap,
    ),
  );
  if (result.pumpDuty) {
    rows.push(
      pieces(
        en ? 'Check valve' : 'Katup searah (check valve)',
        mainSize,
        1,
        en ? 'After the pump' : 'Setelah pompa',
      ),
      pieces(
        en ? 'Threaded socket / pump adaptor' : 'Sok drat / adaptor pompa',
        mainSize,
        2,
        en ? 'Pump inlet and outlet' : 'Sisi masuk dan keluar pompa',
      ),
    );
  }
  if (family !== 'HDPE') {
    const cement = solventCement(mainSize);
    rows.push({
      item: en ? cement.en : cement.id,
      size: '-',
      system: 'clean_water',
      quantity: 0,
      unit: 'kaleng',
      basis: '',
      provenance: 'ASSUMED',
      traceIds: [],
      pending: true,
      askPralon: true,
      pendingNote: en ? 'Needs the joints per tin' : 'Menunggu jumlah sambungan per kaleng',
    });
  }
  return rows;
}

/** Dua kalimat: ringkasan solusi dipotong setelah kalimat kedua (DD-01 #5). */
export function clusterProse(
  result: NetworkResult,
  family: string,
  options: { readonly municipal: boolean },
  locale: Locale = DEFAULT_LOCALE,
): { headline: string; body: string } {
  const plan = planOf(result);
  const n = (value: number) => num(value, locale);
  const pump = result.pumpDuty;
  const bar = n(result.pressureRating.requiredBar);
  const size = result.recommendedSize;
  if (locale === 'en') {
    const drive =
      pump === null
        ? ' The height difference is enough, so no pump is needed.'
        : options.municipal
          ? ` If the mains pressure on site is below ${bar} bar, a ${n(pump.flowM3h)} m³/h pump makes up the difference.`
          : ` The pump has to deliver ${n(pump.flowM3h)} m³/h at ${n(pump.headM)} m head.`;
    return {
      headline: `${result.connections} houses: ${family} ${size} main over ${n(plan.mainLengthM)} m, with a ${plan.connection.size} connection to each house`,
      body: `At the busiest time the houses draw ${n(result.peakFlowLs)} l/s, and the ${size} main carries it at ${n(result.velocityMs)} m/s.${drive}`,
    };
  }
  const drive =
    pump === null
      ? ' Beda tingginya sudah cukup, jadi tidak perlu pompa.'
      : options.municipal
        ? ` Kalau tekanan PDAM di lokasi belum sampai ${bar} bar, kekurangannya ditutup pompa ${n(pump.flowM3h)} m³/jam.`
        : ` Pompanya harus mampu ${n(pump.flowM3h)} m³/jam pada tinggi angkat ${n(pump.headM)} m.`;
  return {
    headline: `${result.connections} rumah: pipa utama ${family} ${size} sepanjang ${n(plan.mainLengthM)} m, sambungan ${plan.connection.size} ke tiap rumah`,
    body: `Saat paling ramai rumah-rumah ini memakai ${n(result.peakFlowLs)} l/s, dan pipa utama ${size} mengalirkannya ${n(result.velocityMs)} m/s.${drive}`,
  };
}
