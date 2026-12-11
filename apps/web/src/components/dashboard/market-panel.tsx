'use client';

/**
 * Pasar (P26-07, dirapikan P26-16 setelah pemilik menilai kartunya "cuma tulisan doang").
 *
 * Susunannya: empat angka ringkas di atas, peta permintaan, lalu tren dan tiga daftar peringkat
 * (provinsi, minat produk, pola proyek). Ambang k-anonimitas sudah diterapkan server; panel ini
 * menampilkan dan menyebut berapa kelompok yang ditahan.
 *
 * P40-55 (pemilik 2026-12-11: "terlalu flat dan tidak profesional", kartu "terlalu memanjang"):
 * kartu punya kepala dan kedalaman, daftar peringkat satu baris per butir, dan provinsi serta
 * produk dijumlahkan lintas bulan — dulu "Banten" muncul sekali per bulan.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useLocale } from '../locale';
import { RankList, TrendLine, type RankRow } from './charts';
import {
  fetchMarket,
  type AggregateResult,
  type Loaded,
  type MarketDashboard,
} from './dashboard-api';
import { dashboardCopy } from './dashboard-copy';
import {
  ChartIcon,
  ChatIcon,
  ContactIcon,
  MapPinIcon,
  PipeIcon,
  ScaleIcon,
  StageIcon,
} from './dashboard-icons';
import { ProvinceMap } from './province-map';
import styles from './dashboard.module.css';
import market from './market.module.css';
import { EmptyState } from './empty-state';
import { salesCopy } from './sales-copy';

const PERIODS = [30, 90, 365] as const;
const TOP = 8;

export function MarketPanel() {
  const { locale } = useLocale();
  const COPY = dashboardCopy(locale);
  const LABELS = salesCopy(locale);
  const [days, setDays] = useState<number>(90);
  const [data, setData] = useState<Loaded<MarketDashboard> | null>(null);

  const load = useCallback(async () => {
    setData(null);
    setData(await fetchMarket(days));
  }, [days]);

  useEffect(() => {
    void load();
  }, [load]);

  const month = (ym: string) =>
    new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'id-ID', {
      month: 'short',
      year: '2-digit',
    }).format(new Date(`${ym}-01T00:00:00Z`));
  const day = (iso: string) =>
    new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
  const building = (key: string) => LABELS.buildingTypes[key] ?? LABELS.cases[key] ?? key;
  const region = (key: string) => (key === 'tidak_diketahui' ? COPY.market.unknownRegion : key);
  const percent = (ratio: number) =>
    new Intl.NumberFormat(locale === 'en' ? 'en-GB' : 'id-ID', {
      style: 'percent',
      maximumFractionDigits: 0,
    }).format(ratio);

  return (
    <div className={market.page}>
      <div className={market.head}>
        <div>
          <h1 className={market.title}>{COPY.market.title}</h1>
          <p className={market.subtitle}>{COPY.market.subtitle}</p>
        </div>
        <div className={market.period} role="group" aria-label={COPY.market.period}>
          {PERIODS.map((n) => (
            <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}>
              {COPY.market.days(n)}
            </button>
          ))}
        </div>
      </div>

      {data === null && <p className={styles.muted}>{COPY.loading}</p>}
      {data !== null && data.kind !== 'ok' && (
        <div className={styles.notice} role="alert">
          <p>{COPY.failed}</p>
          <button type="button" className={styles.secondary} onClick={() => void load()}>
            {COPY.retry}
          </button>
        </div>
      )}
      {data?.kind === 'ok' && data.value.total === 0 && (
        <EmptyState mood="confused" text={COPY.market.empty} />
      )}

      {data?.kind === 'ok' && data.value.total > 0 && (
        <MarketBody
          value={data.value}
          copy={COPY}
          month={month}
          building={building}
          region={region}
          percent={percent}
          day={day}
        />
      )}
    </div>
  );
}

function MarketBody({
  value,
  copy: COPY,
  month,
  building,
  region,
  percent,
  day,
}: {
  value: MarketDashboard;
  copy: ReturnType<typeof dashboardCopy>;
  month: (ym: string) => string;
  building: (key: string) => string;
  region: (key: string) => string;
  percent: (ratio: number) => string;
  day: (iso: string) => string;
}) {
  const { funnel } = value;
  const of = (n: number) => (funnel.started === 0 ? 0 : n / funnel.started);
  const trend = monthlyTrend(value.regional, month);
  const provinces = byProvince(value.regional, month);
  const products = summed(value.productInterest, (key) => key.split('|').slice(0, 2).join('|'));

  return (
    <>
      {/* Empat angka yang paling sering ditanyakan, sebelum grafik apa pun. */}
      <div className={market.kpis}>
        <Kpi
          lead
          icon={<ChatIcon />}
          value={String(funnel.started)}
          label={COPY.market.funnel.started}
          detail={COPY.market.since(day(value.fromDay))}
        />
        <Kpi
          icon={<StageIcon stage="act" />}
          value={String(funnel.reachedSolution)}
          label={COPY.market.funnel.reachedSolution}
          share={percent(of(funnel.reachedSolution))}
          ratio={of(funnel.reachedSolution)}
        />
        <Kpi
          icon={<ContactIcon kind="requested" />}
          value={String(funnel.requestedQuotation)}
          label={COPY.market.funnel.requestedQuotation}
          share={percent(of(funnel.requestedQuotation))}
          ratio={of(funnel.requestedQuotation)}
        />
        <Kpi
          icon={<ChartIcon />}
          value={percent(value.scope.ratio)}
          label={COPY.market.funnel.routedToTechnical}
          ratio={value.scope.ratio}
          detail={COPY.market.drainage(value.drainage)}
        />
      </div>

      <div className={market.grid}>
        <section className={market.panel}>
          <div className={market.panelBody}>
            <ProvinceMap map={value.map} />
          </div>
        </section>

        <Panel
          className={market.span7}
          icon={<ChartIcon />}
          title={COPY.market.trendTitle}
          caption={trend.length >= 2 ? COPY.market.months(trend.length) : undefined}
        >
          <TrendCard points={trend} copy={COPY} />
        </Panel>

        <Panel
          className={market.span5}
          icon={<MapPinIcon />}
          title={COPY.market.regional}
          caption={
            trend.length >= 2 ? `${trend[0]?.label} – ${trend[trend.length - 1]?.label}` : undefined
          }
          note={suppressedNote(value.regional, COPY)}
        >
          <Ranked
            rows={provinces.slice(0, TOP).map((row) => ({ ...row, label: region(row.label) }))}
            total={value.total}
            copy={COPY}
          />
        </Panel>

        <Panel
          className={market.span7}
          icon={<PipeIcon />}
          title={COPY.market.products}
          caption={COPY.market.top(Math.min(TOP, products.length))}
          note={suppressedNote(value.productInterest, COPY)}
        >
          <Ranked
            rows={products.slice(0, TOP).map(({ key, count }) => {
              const [family = '', size = ''] = key.split('|');
              return { key, value: count, label: family, badge: size };
            })}
            total={value.total}
            copy={COPY}
          />
        </Panel>

        <Panel
          className={market.span5}
          icon={<ScaleIcon scale="district" />}
          title={COPY.market.projects}
          caption={COPY.market.top(Math.min(TOP, value.projects.buckets.length))}
          note={suppressedNote(value.projects, COPY)}
        >
          <Ranked
            rows={value.projects.buckets.slice(0, TOP).map((bucket) => {
              const [type = '', scale = '', place = ''] = bucket.key.split('|');
              return {
                key: bucket.key,
                value: bucket.count,
                label: building(type),
                detail: `${COPY.market.scale[scale] ?? scale} · ${region(place)}`,
                icon: <ScaleIcon scale={marketScale(scale)} />,
              };
            })}
            total={value.total}
            copy={COPY}
          />
        </Panel>
      </div>

      <p className={market.foot}>
        <a href="https://db-ip.com" target="_blank" rel="noopener noreferrer">
          {COPY.market.attribution}
        </a>
      </p>
    </>
  );
}

/** Skala event pasar (kecil/sedang/besar) → ikon proyek yang sama dengan papan prospek. */
function marketScale(scale: string): string {
  if (scale === 'besar') return 'district';
  if (scale === 'sedang') return 'building';
  return 'house';
}

function Kpi({
  icon,
  value,
  label,
  share,
  ratio,
  detail,
  lead = false,
}: {
  icon: ReactNode;
  value: string;
  label: string;
  /** Porsi terhadap seluruh konsultasi, ditulis di samping angkanya. */
  share?: string;
  /** Porsi yang sama sebagai pita tipis; tanpa ini kartunya tidak berpita. */
  ratio?: number;
  detail?: string;
  lead?: boolean;
}) {
  return (
    <div className={[market.kpi, lead ? market.kpiLead : ''].join(' ')}>
      <span className={market.kpiLabel}>{label}</span>
      <span className={market.kpiIcon} aria-hidden="true">
        {icon}
      </span>
      <span className={market.kpiValue}>
        {value}
        {share !== undefined && <span className={market.kpiShare}>{share}</span>}
      </span>
      {ratio !== undefined && (
        <span className={market.kpiMeter} aria-hidden="true">
          <span style={{ width: `${Math.min(100, Math.max(0, ratio * 100))}%` }} />
        </span>
      )}
      {detail !== undefined && <span className={market.kpiDetail}>{detail}</span>}
    </div>
  );
}

function Panel({
  className,
  icon,
  title,
  caption,
  note,
  children,
}: {
  className: string | undefined;
  icon: ReactNode;
  title: string;
  /** Keterangan singkat di kanan kepala kartu: rentang bulan, "8 teratas". */
  caption?: string | undefined;
  /** Catatan kaki kartu, mis. kelompok yang ditahan ambang. */
  note?: string | null;
  children: ReactNode;
}) {
  return (
    <section className={[market.panel, className ?? ''].join(' ')}>
      <header className={market.panelHead}>
        <span className={market.panelIcon} aria-hidden="true">
          {icon}
        </span>
        <h2 className={market.panelTitle}>{title}</h2>
        {caption !== undefined && <span className={market.panelCaption}>{caption}</span>}
      </header>
      <div className={market.panelBody}>{children}</div>
      {note !== undefined && note !== null && <p className={market.panelNote}>{note}</p>}
    </section>
  );
}

const suppressedNote = (result: AggregateResult, copy: ReturnType<typeof dashboardCopy>) =>
  result.suppressedGroups > 0
    ? copy.market.suppressed(result.suppressedGroups, result.suppressedEvents)
    : null;

/**
 * Kunci agregat memuat bulan ("Banten|2026-12"), jadi daftar peringkat dulu menulis "Banten"
 * empat kali — sekali per bulan — dan bukan peringkat provinsi sama sekali (P40-55). Di sini
 * kelompok yang sama dijumlahkan lintas bulan; ini penjumlahan angka server, bukan hitungan baru.
 */
export function summed(
  result: AggregateResult,
  group: (key: string) => string,
): readonly { readonly key: string; readonly count: number }[] {
  const totals = new Map<string, number>();
  for (const bucket of result.buckets) {
    const key = group(bucket.key);
    totals.set(key, (totals.get(key) ?? 0) + bucket.count);
  }
  return [...totals.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((x, y) => y.count - x.count || x.key.localeCompare(y.key));
}

/** Provinsi dengan jumlahnya dan deret per bulannya, untuk kolom kecil di samping nama. */
export function byProvince(
  regional: AggregateResult,
  label: (ym: string) => string,
): readonly RankRow[] {
  const months = [...new Set(regional.buckets.map((b) => b.key.split('|')[1] ?? ''))]
    .filter((ym) => ym !== '')
    .sort();
  const perMonth = new Map(regional.buckets.map((b) => [b.key, b.count]));
  return summed(regional, (key) => key.split('|')[0] ?? '').map(({ key, count }) => ({
    key,
    label: key,
    value: count,
    spark: months.map((ym) => ({ label: label(ym), value: perMonth.get(`${key}|${ym}`) ?? 0 })),
  }));
}

/**
 * Tren bulanan dari agregat wilayah: kuncinya sudah memuat bulan, jadi jumlah per bulan adalah
 * penjumlahan — bukan perhitungan baru di klien. Bulan tanpa kejadian tetap muncul sebagai nol supaya
 * garisnya tidak memadatkan jeda.
 */
export function monthlyTrend(
  regional: AggregateResult,
  label: (ym: string) => string,
): readonly { readonly label: string; readonly value: number }[] {
  const perMonth = new Map<string, number>();
  for (const bucket of regional.buckets) {
    const ym = bucket.key.split('|')[1];
    if (ym === undefined) continue;
    perMonth.set(ym, (perMonth.get(ym) ?? 0) + bucket.count);
  }
  const months = [...perMonth.keys()].sort();
  const first = months[0];
  const last = months[months.length - 1];
  if (first === undefined || last === undefined) return [];
  const points: { label: string; value: number }[] = [];
  for (let cursor = new Date(`${first}-01T00:00:00Z`); ;) {
    const ym = cursor.toISOString().slice(0, 7);
    points.push({ label: label(ym), value: perMonth.get(ym) ?? 0 });
    if (ym === last) break;
    cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
  }
  return points;
}

/**
 * Garis tren butuh dua titik — sebelum ada bulan kedua `TrendLine` mengembalikan null, dan
 * kartunya tampil sebagai kotak kosong tanpa satu kata pun (P31-78). Sekarang kartunya
 * mengatakan apa yang kurang, sama seperti kartu peringkat di sebelahnya.
 */
function TrendCard({
  points,
  copy,
}: {
  points: readonly { readonly label: string; readonly value: number }[];
  copy: ReturnType<typeof dashboardCopy>;
}) {
  if (points.length < 2) return <p className={market.quiet}>{copy.market.trendThin}</p>;
  return <TrendLine points={points} valueLabel={(n) => copy.market.consultations(n)} />;
}

function Ranked({
  rows,
  total,
  copy,
}: {
  rows: readonly RankRow[];
  total: number;
  copy: ReturnType<typeof dashboardCopy>;
}) {
  if (rows.length === 0) return <p className={market.quiet}>{copy.market.empty}</p>;
  return <RankList rows={rows} total={total} valueLabel={(n) => copy.market.consultations(n)} />;
}
