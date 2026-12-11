'use client';

/**
 * Chart dashboard internal (P26-08). Semuanya **satu seri** — pekerjaannya magnitudo, jadi satu warna
 * saja: tidak ada palet kategorikal yang perlu divalidasi, dan warna tidak pernah menjadi satu-satunya
 * pembawa makna (setiap batang memakai label teks dan angkanya sendiri).
 *
 * Digambar SVG inline dengan token warna yang sama seperti layar lain, jadi mode gelap ikut sendiri
 * tanpa palet kedua. Tanpa pustaka chart: bentuknya batang dan garis sederhana, dan satu dependensi
 * baru tidak sepadan.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import styles from './charts.module.css';

export interface Slice {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  /** Keterangan kedua di bawah label (mis. arti tahap 5A). */
  readonly detail?: string;
}

const EMPTY_BAR = 2;

/**
 * Batang mendatar: label di kiri, batang dan angkanya di kanan. Dipakai untuk peringkat (provinsi,
 * produk, pola proyek) dan untuk corong, karena label teks panjang muat tanpa diputar.
 */
export function BarList({
  slices,
  valueLabel,
  onSelect,
  selected,
  graded = false,
}: {
  slices: readonly Slice[];
  /** Pembaca layar: "7 konsultasi" lebih jelas daripada "7". */
  valueLabel?: (value: number) => string;
  onSelect?: (key: string) => void;
  selected?: string | null;
  /** Deret berurutan (tahap 5A): tiap batang satu langkah gradasi menurut urutannya, bukan besarnya. */
  graded?: boolean;
}) {
  const max = Math.max(...slices.map((s) => s.value), 1);
  return (
    <ul className={styles.chartBars}>
      {slices.map((slice, index) => {
        const width =
          slice.value === 0 ? EMPTY_BAR : Math.max(EMPTY_BAR, (slice.value / max) * 100);
        const on = selected === slice.key;
        const body = (
          <>
            <span className={styles.chartBarLabel}>
              {slice.label}
              {slice.detail !== undefined && <small>{slice.detail}</small>}
            </span>
            <span className={styles.chartBarTrack}>
              <span className={styles.chartBarFill} style={{ width: `${width}%` }} />
            </span>
            <span className={styles.chartBarValue}>{slice.value}</span>
          </>
        );
        const title = valueLabel ? `${slice.label}: ${valueLabel(slice.value)}` : slice.label;
        return (
          <li
            key={slice.key}
            className={[
              styles.chartBar,
              graded ? (styles[`tone${Math.min(5, index + 1)}`] ?? '') : '',
              on ? styles.chartBarOn : '',
            ].join(' ')}
            title={title}
          >
            {onSelect ? (
              <button type="button" aria-pressed={on} onClick={() => onSelect(slice.key)}>
                {body}
              </button>
            ) : (
              <span className={styles.chartRow}>{body}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Tren bulanan sebagai bidang: garis 2px di atas bidang bergradasi, nama tiap bulan di sumbu, dan
 * angkanya di atas tiap titik selama titiknya masih sedikit (P40-55 — dulu garis tipis di kotak
 * kosong dengan dua label di ujung). Satu seri, jadi judul kartunya yang menamai datanya.
 */
export function TrendLine({
  points,
  valueLabel,
}: {
  points: readonly { readonly label: string; readonly value: number }[];
  valueLabel: (value: number) => string;
}) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement | null>(null);
  // Lebar sebenarnya di layar: dengan viewBox tetap, teks sumbu ikut mengecil di ponsel sampai
  // tidak terbaca. Sebelum terukur (dan di jsdom) dipakai lebar kartu desktop.
  const [W, setW] = useState(720);
  useEffect(() => {
    const node = wrap.current;
    if (node === null || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width ?? 0;
      if (width > 0) setW(Math.round(width));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  if (points.length < 2) return null;

  const H = W < 480 ? 200 : 240;
  // Titik pertama dan terakhir tidak menempel ke sumbu: angkanya butuh ruang di kiri-kanan.
  const PAD = { top: 28, right: 32, bottom: 30, left: 64 };
  const max = niceCeil(Math.max(...points.map((p) => p.value), 1));
  const x = (i: number) =>
    PAD.left + (i * (W - PAD.left - PAD.right)) / Math.max(1, points.length - 1);
  const y = (v: number) => PAD.top + (1 - v / max) * (H - PAD.top - PAD.bottom);
  const base = H - PAD.bottom;
  const AXIS = 36;
  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(p.value)}`).join(' ');
  const area = `${line} L${x(points.length - 1)},${base} L${x(0)},${base} Z`;
  const ticks = [0, max / 2, max];
  // Label sumbu dan angka di atas titik hanya selama muat; setahun penuh memakai tiap bulan kedua.
  const every = points.length <= 8 ? 1 : 2;
  const labelled = (i: number) => i % every === 0 || i === points.length - 1;
  const active = hover === null ? null : points[hover];
  const band = (W - PAD.left - PAD.right) / Math.max(1, points.length - 1);

  return (
    <div className={styles.chartLineWrap} ref={wrap}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={styles.chartLine}
        role="img"
        aria-label={points.map((p) => `${p.label}: ${valueLabel(p.value)}`).join('; ')}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" className={styles.chartAreaTop} />
            <stop offset="1" className={styles.chartAreaBottom} />
          </linearGradient>
        </defs>
        {ticks.map((tick) => (
          <g key={tick}>
            <line
              x1={AXIS}
              x2={W - 8}
              y1={y(tick)}
              y2={y(tick)}
              className={tick === 0 ? styles.chartBase : styles.chartGrid}
            />
            <text
              x={AXIS - 8}
              y={y(tick)}
              dy="0.32em"
              textAnchor="end"
              className={styles.chartTick}
            >
              {Math.round(tick)}
            </text>
          </g>
        ))}
        <path d={area} fill={`url(#${id})`} />
        <path d={line} className={styles.chartPath} />
        {points.map((point, i) => (
          <g key={point.label}>
            {hover === i && (
              <line x1={x(i)} x2={x(i)} y1={PAD.top} y2={base} className={styles.chartCrosshair} />
            )}
            <circle
              cx={x(i)}
              cy={y(point.value)}
              r={hover === i ? 6 : 4.5}
              className={styles.chartDot}
            />
            {(labelled(i) || hover === i) && (
              <text
                x={x(i)}
                y={y(point.value) - 12}
                textAnchor="middle"
                className={[styles.chartValue, hover === i ? styles.chartValueOn : ''].join(' ')}
              >
                {point.value}
              </text>
            )}
            {labelled(i) && (
              <text x={x(i)} y={H - 8} textAnchor="middle" className={styles.chartTick}>
                {point.label}
              </text>
            )}
            {/* Sasaran tunjuk selebar jarak antar bulan, bukan sebesar penandanya. */}
            <rect
              x={x(i) - band / 2}
              y={0}
              width={band}
              height={H}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
            />
          </g>
        ))}
      </svg>
      <p className={styles.chartHoverNote} role="status">
        {active ? `${active.label} · ${valueLabel(active.value)}` : ' '}
      </p>
    </div>
  );
}

/** Batas sumbu yang enak dibaca: 377 → 400, 12 → 20, 7 → 10. */
function niceCeil(value: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 4, 5, 10].find((n) => n * magnitude >= value) ?? 10;
  return step * magnitude;
}

export interface RankRow {
  readonly key: string;
  readonly label: string;
  /** Keterangan kedua di baris yang sama, mis. skala dan wilayah proyek. */
  readonly detail?: string;
  /** Lencana kecil di samping label — ukuran pipa, kelas, atau kode. */
  readonly badge?: string;
  readonly value: number;
  readonly icon?: ReactNode;
  /** Deret per bulan; bila ada, digambar sebagai kolom kecil menggantikan batang. */
  readonly spark?: readonly { readonly label: string; readonly value: number }[];
}

/**
 * Daftar peringkat satu baris per butir: nomor, nama + lencana + keterangan, batang (atau kolom
 * per bulan), angka, dan porsinya. Dulu tiap butir tiga baris bertumpuk, dan kartu delapan butir
 * menjadi setinggi layar (pemilik 2026-12-11: "terlalu memanjang").
 */
export function RankList({
  rows,
  valueLabel,
  total,
}: {
  rows: readonly RankRow[];
  valueLabel: (value: number) => string;
  /** Bila diberikan, tiap baris menyebut porsinya terhadap keseluruhan. */
  total?: number;
}) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  const percent = (value: number) =>
    total !== undefined && total > 0 ? Math.round((value / total) * 100) : null;
  return (
    <ol className={styles.rankList}>
      {rows.map((row, index) => {
        const share = percent(row.value);
        // Tinggi kolom relatif terhadap bulan teramai provinsi itu sendiri: kolom ini bercerita
        // tentang naik-turunnya, sedangkan besarnya sudah ada di angka di sebelahnya.
        const sparkMax = Math.max(...(row.spark?.map((s) => s.value) ?? []), 1);
        return (
          <li
            key={row.key}
            className={styles.rankRow}
            title={`${row.label}: ${valueLabel(row.value)}`}
          >
            <span className={styles.rankNo}>{index + 1}</span>
            <span
              className={[
                styles.rankTitle,
                row.detail !== undefined ? styles.rankTitleStack : '',
              ].join(' ')}
            >
              {row.icon !== undefined && <span className={styles.rankIcon}>{row.icon}</span>}
              <span className={styles.rankName}>{row.label}</span>
              {row.badge !== undefined && <span className={styles.rankBadge}>{row.badge}</span>}
              {row.detail !== undefined && <span className={styles.rankDetail}>{row.detail}</span>}
            </span>
            {row.spark !== undefined ? (
              <span className={styles.rankSpark} aria-hidden="true">
                {row.spark.map((month) => (
                  <i
                    key={month.label}
                    title={`${month.label}: ${valueLabel(month.value)}`}
                    className={month.value === 0 ? styles.rankSparkNone : ''}
                    style={{ height: `${Math.max(8, (month.value / sparkMax) * 100)}%` }}
                  />
                ))}
              </span>
            ) : (
              <span className={styles.rankTrack} aria-hidden="true">
                <span
                  className={styles.rankFill}
                  style={{ width: `${Math.max(3, (row.value / max) * 100)}%` }}
                />
              </span>
            )}
            <strong className={styles.rankValue}>{row.value}</strong>
            {share !== null && <small className={styles.rankShare}>{share}%</small>}
          </li>
        );
      })}
    </ol>
  );
}
