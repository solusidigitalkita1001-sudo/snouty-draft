'use client';

/**
 * Peta permintaan (P26-12, dirapikan P26-13 setelah pemilik menilai versi pertama "jelek banget").
 *
 * Tiga hal yang membuat versi pertama buruk dan diperbaiki di sini:
 *   1. **Proporsi melar** — tinggi bingkai dulu ditetapkan 380, padahal rentang Indonesia 45,8° × 16,8°.
 *      Sekarang tinggi diturunkan dari bounds (dengan koreksi kosinus lintang), jadi pulau tidak gepeng.
 *   2. **Teks dan titik ikut membesar saat zoom** — ukurannya dalam satuan peta. Sekarang skalanya
 *      dibagi faktor zoom, jadi label dan titik tetap seukuran di layar.
 *   3. **Zoom melompat** — perpindahan bingkai kini dianimasikan (dan langsung bila pengguna meminta
 *      gerak dikurangi).
 *
 * P40-51 (pemilik 2026-12-10: "masih jelek"): daratan dulu putih di atas laut yang nyaris putih,
 * jadi Indonesia tanpa data tampil sebagai garis-garis pucat. Sekarang laut dan daratan punya
 * nadanya sendiri, angka provinsi menjadi lencana, ada skala warna di dalam peta, dan daftar
 * provinsi terurut berdiri di samping peta menggantikan deretan keping di bawahnya.
 *
 * P40-53 (pemilik 2026-12-11): nama kota tidak terbaca saat provinsi dibuka, dan provinsi lain
 * tidak bisa ditekan selama satu provinsi terbuka. Ukuran teks dan titik dulu dalam satuan peta
 * (1000 lebar), jadi di kanvas 700px sebuah nama "10" tampil 7px dan di ponsel 3,5px; sekarang
 * ukurannya piksel layar yang sebenarnya. Nama kota mencari sisi yang lega (`point-labels.ts`),
 * titik memuat jumlahnya, dan provinsi tetangga tetap bisa ditekan untuk pindah.
 *
 * Zona diwarnai satu hue terang→gelap menurut jumlah konsultasi; warna tidak pernah satu-satunya
 * pembawa makna — ada label angka, tooltip, dan daftar teks di bawah peta.
 */
import { type CSSProperties, type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale } from '../locale';
import { dashboardCopy } from './dashboard-copy';
import type { MapDemand } from './dashboard-api';
import { MapPinIcon, ZoomOutIcon } from './dashboard-icons';
import { LABEL_FONT, placeLabels, spreadDiscs } from './point-labels';
import styles from './province-map.module.css';
import atlas from './provinces.json';

interface Atlas {
  readonly bounds: readonly number[];
  readonly provinces: readonly {
    readonly name: string;
    readonly center: readonly number[];
    readonly rings: readonly (readonly (readonly number[])[])[];
  }[];
}

const MAP = atlas as Atlas;
const [MIN_LNG = 95, MIN_LAT = -11, MAX_LNG = 141, MAX_LAT = 6] = MAP.bounds;
const W = 1000;
/** Tinggi dari rentang sebenarnya: 1° bujur ≈ 1° lintang × cos(lintang) di dekat khatulistiwa. */
const H = Math.round(
  (W * (MAX_LAT - MIN_LAT)) /
    ((MAX_LNG - MIN_LNG) * Math.cos((((MAX_LAT + MIN_LAT) / 2) * Math.PI) / 180)),
);
const STEPS = 5;
const ZOOM_MS = 420;

type Box = { x: number; y: number; w: number; h: number };

function project(lng: number, lat: number): [number, number] {
  return [((lng - MIN_LNG) / (MAX_LNG - MIN_LNG)) * W, ((MAX_LAT - lat) / (MAX_LAT - MIN_LAT)) * H];
}

const pathOf = (rings: Atlas['provinces'][number]['rings']) =>
  `${rings
    .map((ring) =>
      ring
        .map(([lng = 0, lat = 0], i) => {
          const [x, y] = project(lng, lat);
          return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' '),
    )
    .join(' Z ')} Z`;

/** Kotak provinsi, dipaskan ke rasio bingkai supaya zoom tidak menggepengkan isinya. */
function boxOf(rings: Atlas['provinces'][number]['rings'], ratio: number): Box {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const ring of rings) {
    for (const [lng = 0, lat = 0] of ring) {
      const [x, y] = project(lng, lat);
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return framed(minX, minY, maxX, maxY, Math.max(10, (maxX - minX) * 0.14), ratio);
}

/** Kotak berbantalan yang dilebarkan ke `ratio` bingkai, supaya isinya tidak gepeng. */
function framed(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  pad: number,
  ratio: number,
): Box {
  let w = maxX - minX + pad * 2;
  let h = maxY - minY + pad * 2;
  if (w / h > ratio) h = w / ratio;
  else w = h * ratio;
  return { x: (minX + maxX) / 2 - w / 2, y: (minY + maxY) / 2 - h / 2, w, h };
}

type CityPoint = MapDemand['points'][number];

/** Jari-jari titik kota dalam piksel layar; yang terkecil masih memuat angkanya. */
const radius = (count: number, max: number) => 8 + 6 * Math.sqrt(count / max);

/** Apakah ada dua titik yang saling menimpa bila provinsi digambar selebar `box` di kanvas `width`. */
function collide(points: readonly CityPoint[], box: Box, width: number): boolean {
  const max = Math.max(...points.map((p) => p.count), 1);
  const scale = width / box.w;
  return points.some((a, i) =>
    points.slice(i + 1).some((b) => {
      const [ax, ay] = project(a.lng, a.lat);
      const [bx, by] = project(b.lng, b.lat);
      return Math.hypot(ax - bx, ay - by) * scale < radius(a.count, max) + radius(b.count, max) + 2;
    }),
  );
}

/**
 * Bingkai provinsi yang dibuka. Biasanya seluruh provinsi; tetapi bila kotanya berkumpul di satu
 * sudut (Banten: semuanya di sekitar Tangerang) titiknya saling menimpa, jadi bingkai merapat ke
 * kota-kotanya. Tidak lebih sempit dari ~1,4° bujur supaya tetangganya masih tampak dan bisa ditekan.
 */
function focusBox(
  rings: Atlas['provinces'][number]['rings'],
  points: readonly CityPoint[],
  width: number,
  ratio: number,
): Box {
  const whole = boxOf(rings, ratio);
  if (points.length < 2 || !collide(points, whole, width)) return whole;
  const projected = points.map((p) => project(p.lng, p.lat));
  const xs = projected.map(([x]) => x);
  const ys = projected.map(([, y]) => y);
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const tight = framed(
    Math.min(...xs),
    Math.min(...ys),
    Math.max(...xs),
    Math.max(...ys),
    Math.max(6, span * 0.45),
    ratio,
  );
  const grow = Math.max(1, 30 / tight.w);
  const w = tight.w * grow;
  const h = tight.h * grow;
  const box = { x: tight.x + (tight.w - w) / 2, y: tight.y + (tight.h - h) / 2, w, h };
  return box.w < whole.w ? box : whole;
}

/** Perpindahan bingkai yang mulus; langsung bila pengguna meminta gerak dikurangi. */
function useAnimatedBox(target: Box): Box {
  const [box, setBox] = useState(target);
  const from = useRef(target);
  const frame = useRef(0);

  useEffect(() => {
    const reduced =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      from.current = target;
      setBox(target);
      return;
    }
    const start = performance.now();
    const origin = from.current;
    const ease = (t: number) => 1 - (1 - t) ** 3;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / ZOOM_MS);
      const k = ease(t);
      const next = {
        x: origin.x + (target.x - origin.x) * k,
        y: origin.y + (target.y - origin.y) * k,
        w: origin.w + (target.w - origin.w) * k,
        h: origin.h + (target.h - origin.h) * k,
      };
      setBox(next);
      from.current = next;
      if (t < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame.current);
  }, [target]);

  return box;
}

/**
 * Ukuran peta di layar. Sebelum terukur (dan di jsdom) ia seukuran satuan peta, jadi semua
 * hitungan tetap berjalan dengan skala 1.
 */
function useSize(): [RefObject<SVGSVGElement | null>, { width: number; height: number }] {
  const ref = useRef<SVGSVGElement | null>(null);
  const [size, setSize] = useState({ width: W, height: H });
  useEffect(() => {
    const node = ref.current;
    if (node === null || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(([entry]) => {
      const box = entry?.contentRect;
      if (box !== undefined && box.width > 0 && box.height > 0) {
        setSize({ width: box.width, height: box.height });
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, size];
}

export function ProvinceMap({ map }: { map: MapDemand }) {
  const { locale } = useLocale();
  const COPY = dashboardCopy(locale);
  const [focus, setFocus] = useState<string | null>(null);
  const [hover, setHover] = useState<{ label: string; count: number; x: number; y: number } | null>(
    null,
  );

  const shapes = useMemo(() => MAP.provinces.map((p) => ({ ...p, d: pathOf(p.rings) })), []);
  const counts = useMemo(
    () => new Map(map.provinces.map((p) => [p.name, p.count])),
    [map.provinces],
  );
  const ranked = useMemo(
    () => [...map.provinces].sort((a, b) => b.count - a.count),
    [map.provinces],
  );
  const max = Math.max(...map.provinces.map((p) => p.count), 1);
  const located = map.provinces.reduce((sum, p) => sum + p.count, 0);

  const focused = shapes.find((p) => p.name === focus) ?? null;
  const [svg, { width, height }] = useSize();
  // Bingkai mengikuti bentuk peta di layar: di ponsel peta lebih tinggi daripada rentang
  // Indonesia, dan provinsi yang dibuka memakai seluruh tinggi itu.
  const ratio = width / height;
  const points = useMemo(
    () =>
      focus === null
        ? []
        : map.points.filter((point) => point.province === focus).sort((a, b) => b.count - a.count),
    [focus, map.points],
  );
  const full = useMemo(() => framed(0, 0, W, H, 0, ratio), [ratio]);
  const target = useMemo(
    () => (focused ? focusBox(focused.rings, points, width, ratio) : full),
    [focused, points, width, ratio, full],
  );
  const view = useAnimatedBox(target);
  /** Satu piksel layar dalam satuan peta: teks dan titik dikali ini supaya seukuran di zoom mana pun. */
  const k = view.w / width;

  const maxPoint = Math.max(...points.map((p) => p.count), 1);
  // Tempat nama dihitung untuk bingkai tujuan, bukan bingkai yang sedang bergerak: nama tidak
  // berpindah sisi selama animasi zoom.
  const spots = useMemo(() => {
    const scale = width / target.w;
    return placeLabels(
      points.map((point) => {
        const [x, y] = project(point.lng, point.lat);
        return {
          x: (x - target.x) * scale,
          y: (y - target.y) * scale,
          r: radius(point.count, maxPoint),
          label: point.city,
        };
      }),
      { width, height },
    );
  }, [points, maxPoint, target, width, height]);

  // Lencana angka provinsi dalam piksel layar; yang bertumpuk saling menjauh (Banten, Jakarta,
  // dan Jawa Barat berdempetan), dengan garis tipis ke provinsinya.
  const badges = useMemo(() => {
    const scale = width / full.w;
    const homes = ranked.flatMap((province) => {
      const shape = shapes.find((s) => s.name === province.name);
      if (shape === undefined) return [];
      const [homeX, homeY] = project(shape.center[0] ?? 0, shape.center[1] ?? 0);
      return [
        {
          name: province.name,
          count: province.count,
          homeX,
          homeY,
          x: (homeX - full.x) * scale,
          y: (homeY - full.y) * scale,
          r: province.count > 999 ? 15 : province.count > 99 ? 13 : 11,
        },
      ];
    });
    return spreadDiscs(homes).map((spot, index) => {
      const home = homes[index]!;
      return { ...home, ...spot, moved: Math.hypot(spot.x - home.x, spot.y - home.y) > 1 };
    });
  }, [ranked, shapes, full, width]);

  const open = (name: string) => {
    setHover(null);
    setFocus(name);
  };
  const empty = map.provinces.length === 0;

  // Mengapa sebuah provinsi tanpa titik, atau titiknya lebih sedikit dari jumlahnya: kalimatnya
  // harus menyebut sebab yang benar (P40-54). "Tiap kota kurang dari 5" bohong bila kotanya
  // memang tidak pernah tercatat.
  const opened = map.provinces.find((p) => p.name === focus) ?? null;
  const drawn = points.reduce((sum, p) => sum + p.count, 0);
  const focusNote =
    opened === null
      ? null
      : points.length === 0
        ? opened.withCity === 0
          ? COPY.map.noCity(opened.count)
          : COPY.map.noPoints
        : drawn < opened.count
          ? COPY.map.partCity(drawn, opened.count)
          : null;

  return (
    <div className={styles.wrap}>
      <div className={styles.head}>
        <span className={styles.headText}>
          <span className={styles.title}>
            <MapPinIcon />
            {focus === null ? COPY.map.title : COPY.map.focus(focus)}
          </span>
          {!empty && (
            <span className={styles.summary}>
              {focus === null
                ? COPY.map.summary(located, map.provinces.length)
                : COPY.map.count(counts.get(focus) ?? 0)}
            </span>
          )}
        </span>
        {focus !== null && (
          <button type="button" className={styles.back} onClick={() => setFocus(null)}>
            <ZoomOutIcon />
            <span>{COPY.map.zoomOut}</span>
          </button>
        )}
      </div>

      <div className={[styles.body, empty ? styles.bodyAlone : ''].join(' ')}>
        <div className={styles.canvas}>
          <svg
            viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
            ref={svg}
            className={styles.svg}
            style={{ '--map-ratio': `${W} / ${H}` } as CSSProperties}
            role="img"
            aria-label={
              empty
                ? COPY.map.empty
                : map.provinces.map((p) => `${p.name}: ${COPY.map.count(p.count)}`).join('; ')
            }
            onMouseLeave={() => setHover(null)}
          >
            {/* Provinsi yang dibuka digambar terakhir: garis tepinya tidak tertutup tetangganya. */}
            {[...shapes]
              .sort((a, b) => Number(a.name === focus) - Number(b.name === focus))
              .map((province) => {
                const count = counts.get(province.name) ?? 0;
                const step = count === 0 ? 0 : Math.max(1, Math.ceil((count / max) * STEPS));
                const [cx, cy] = project(province.center[0] ?? 0, province.center[1] ?? 0);
                const dim = focus !== null && focus !== province.name;
                return (
                  <path
                    key={province.name}
                    data-province={province.name}
                    d={province.d}
                    className={[
                      styles.zone,
                      styles[`step${step}`],
                      count > 0 ? styles.zoneLive : '',
                      focus === province.name ? styles.zoneOn : '',
                      hover?.label === province.name ? styles.zoneHover : '',
                      dim ? styles.zoneDim : '',
                    ].join(' ')}
                    onMouseEnter={() =>
                      count > 0 && setHover({ label: province.name, count, x: cx, y: cy })
                    }
                    onMouseLeave={() => setHover(null)}
                    onClick={() => count > 0 && open(province.name)}
                  />
                );
              })}

            {/* Angka provinsi sebagai lencana: warna zona saja tidak terbaca di provinsi sekecil
                Jakarta. Yang terbesar digambar terakhir supaya tidak tertutup tetangganya. */}
            {focus === null &&
              [...badges].reverse().map((badge) => (
                <g key={badge.name} className={styles.badge}>
                  {badge.moved && (
                    <line
                      x1={badge.homeX}
                      y1={badge.homeY}
                      x2={view.x + badge.x * k}
                      y2={view.y + badge.y * k}
                    />
                  )}
                  <circle cx={view.x + badge.x * k} cy={view.y + badge.y * k} r={badge.r * k} />
                  <text
                    x={view.x + badge.x * k}
                    y={view.y + badge.y * k}
                    style={{ fontSize: 10.5 * k }}
                  >
                    {badge.count}
                  </text>
                </g>
              ))}

            {/* Terurut dari yang terbesar, jadi titik kecil digambar di atas titik besar di
                sebelahnya dan tidak tertutup. */}
            {points.map((point, index) => {
              const [cx, cy] = project(point.lng, point.lat);
              const spot = spots[index] ?? null;
              const on = hover?.label === point.city;
              return (
                <g
                  key={`${point.city}|${point.lat}|${point.lng}`}
                  className={[styles.pointGroup, on ? styles.pointOn : ''].join(' ')}
                  onMouseEnter={() =>
                    setHover({ label: point.city, count: point.count, x: cx, y: cy })
                  }
                  onMouseLeave={() => setHover(null)}
                >
                  <circle
                    cx={cx}
                    cy={cy}
                    r={radius(point.count, maxPoint) * k}
                    className={styles.point}
                  />
                  <text x={cx} y={cy} className={styles.pointCount} style={{ fontSize: 10.5 * k }}>
                    {point.count}
                  </text>
                  {spot !== null && (
                    <text
                      x={cx + spot.dx * k}
                      y={cy + spot.dy * k}
                      className={styles.pointLabel}
                      style={{
                        fontSize: LABEL_FONT * k,
                        strokeWidth: 3 * k,
                        textAnchor: spot.anchor,
                      }}
                    >
                      {point.city}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {empty && (
            <div className={styles.emptyOver}>
              <strong>{COPY.map.empty}</strong>
              <span>{COPY.map.emptyHint}</span>
            </div>
          )}

          {!empty && (
            <div className={styles.scale} aria-hidden="true">
              <span className={styles.scaleNone}>
                <i className={styles.step0} />
                {COPY.map.legendNone}
              </span>
              <span className={styles.scaleRamp}>
                {COPY.map.legendLow}
                {[1, 2, 3, 4, 5].map((step) => (
                  <i key={step} className={styles[`step${step}`]} />
                ))}
                {COPY.map.legendHigh}
              </span>
            </div>
          )}

          {/* Tooltip sebagai elemen HTML: ukurannya tidak ikut zoom, dan teksnya tajam. */}
          {hover !== null && (
            <div
              // Di dekat tepi atas tooltip turun ke bawah titiknya; kalau tidak ia terpotong bingkai.
              className={[
                styles.tip,
                (hover.y - view.y) / view.h < 0.3 ? styles.tipBelow : '',
              ].join(' ')}
              style={{
                left: ((hover.x - view.x) / view.w) * width,
                top: ((hover.y - view.y) / view.h) * height,
              }}
              role="status"
            >
              <strong>{hover.label}</strong>
              <span>{COPY.map.count(hover.count)}</span>
            </div>
          )}
        </div>

        {/* Daftar di samping peta: angka yang sama sebagai teks, terurut, dan bisa ditekan —
            peta menjawab "di mana", daftar menjawab "berapa". */}
        {!empty && (
          <div className={styles.side}>
            {focus !== null && points.length > 0 && (
              <>
                <h3 className={styles.sideTitle}>{COPY.map.cities}</h3>
                <ul className={styles.cityList}>
                  {points.map((point) => (
                    <li
                      key={`${point.city}|${point.lat}|${point.lng}`}
                      className={hover?.label === point.city ? styles.cityOn : ''}
                      onMouseEnter={() => {
                        const [x, y] = project(point.lng, point.lat);
                        setHover({ label: point.city, count: point.count, x, y });
                      }}
                      onMouseLeave={() => setHover(null)}
                    >
                      <span>{point.city}</span>
                      <span className={styles.rankCount}>{point.count}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}

            <h3 className={styles.sideTitle}>{COPY.map.ranking}</h3>
            <ol className={styles.rank}>
              {ranked.map((province, index) => (
                <li key={province.name}>
                  <button
                    type="button"
                    className={[styles.rankRow, focus === province.name ? styles.rankOn : ''].join(
                      ' ',
                    )}
                    aria-pressed={focus === province.name}
                    onMouseEnter={() => {
                      const shape = shapes.find((s) => s.name === province.name);
                      if (shape === undefined || focus !== null) return;
                      const [x, y] = project(shape.center[0] ?? 0, shape.center[1] ?? 0);
                      setHover({ label: province.name, count: province.count, x, y });
                    }}
                    onMouseLeave={() => setHover(null)}
                    onClick={() => (focus === province.name ? setFocus(null) : open(province.name))}
                  >
                    <span className={styles.rankNumber} aria-hidden="true">
                      {index + 1}
                    </span>
                    <span className={styles.rankName}>{province.name}</span>
                    <span className={styles.rankCount}>{province.count}</span>
                    <span className={styles.rankBar} aria-hidden="true">
                      <span style={{ width: `${(province.count / max) * 100}%` }} />
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>

      {focusNote !== null && <p className={styles.note}>{focusNote}</p>}
      {(map.withoutRegion > 0 || map.suppressedPoints > 0) && (
        <p className={styles.note}>{COPY.map.hidden(map.withoutRegion, map.suppressedPoints)}</p>
      )}
    </div>
  );
}
