'use client';

/**
 * Denah cluster atau kolam berskala meter yang bisa digeser (permintaan pemilik 2026-12-26: "skemanya bisa
 * digeser-geser sesuai denah yang dimau"). Panjang pipa di atas gambar ikut berubah saat digeser;
 * ukuran pipa dan daftar belanja menyusul setelah pengguna menghitung ulang.
 *
 * Tanpa `onArrange` gambarnya diam (tautan bagikan, halaman cetak).
 */
import { measurePondPlan, measureSitePlan, pondDrainMeters } from '@snouty/engineering';
import type { FlowSitePlan } from '@snouty/shared-types';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { useLocale } from '../locale';
import {
  addBend,
  canAddBend,
  canRemovePoint,
  frameOf,
  moveTarget,
  removePoint,
  sameLayout,
  turnSegment,
  type PlanLayout,
  type PlanTarget,
} from './arrange-plan';
import { useContainerWidth } from './fit-width';
import { schematicCopy } from './schematic-copy';
import styles from './schematic.module.css';

/** `null` = kembalikan denah awal. Hasilnya `false` bila belum tersimpan atau terhitung. */
export type ArrangeSite = (layout: PlanLayout | null) => Promise<boolean>;

const GRID_M = 5;
const MIN_SCALE = 4;
const MAX_SCALE = 14;
/** Batas tombol perbesar. */
const MAX_ZOOM_SCALE = 28;
const MAX_CANVAS_PX = 2400;
const MIN_POND_PX = 34;
const MAX_HEIGHT_PX = 460;
const ZOOM_STEP = 1.6;
/** Ruang tepi dalam piksel: kotak sumber dan rumah tetap utuh walau denahnya dikecilkan. */
const EDGE_PX = 30;
const FALLBACK_WIDTH = 640;
/** Geser sejauh ini (px layar) baru dianggap menyeret; di bawahnya ia ketukan. */
const DRAG_THRESHOLD = 4;

const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

const isSame = (a: PlanTarget | null, b: PlanTarget) => a?.kind === b.kind && a.index === b.index;

export function SitePlanCanvas({
  plan,
  onArrange,
  ariaLabel,
}: {
  readonly plan: FlowSitePlan;
  readonly onArrange?: ArrangeSite;
  readonly ariaLabel: string;
}) {
  const locale = useLocale().locale;
  const COPY = schematicCopy(locale).plan;
  const pond = plan.pond;
  const saved = useMemo<PlanLayout>(
    () => ({
      main: plan.main,
      houses: plan.houses,
      ...(plan.pond ? { channel: plan.pond.channel } : {}),
    }),
    [plan.main, plan.houses, plan.pond],
  );
  const [layout, setLayout] = useState(saved);
  const [frame, setFrame] = useState(() => frameOf(saved, pond));
  const [zoom, setZoom] = useState(1);
  const [selected, setSelected] = useState<PlanTarget | null>(null);
  const [status, setStatus] = useState<'idle' | 'saving' | 'failed'>('idle');
  const [scrollRef, containerWidth] = useContainerWidth();
  const press = useRef<{
    readonly target: PlanTarget;
    readonly x: number;
    readonly y: number;
    readonly from: PlanLayout;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    setLayout(saved);
    setFrame(frameOf(saved, pond));
    setSelected(null);
    setStatus('idle');
  }, [saved, pond]);

  const editable = onArrange !== undefined && status !== 'saving';
  const dirty = !sameLayout(layout, saved);
  const pondMeasure = pond
    ? measurePondPlan({ ...layout, channel: layout.channel ?? pond.channel }, pond)
    : null;
  const measure = pondMeasure
    ? { ...pondMeasure, taps: pondMeasure.inletRuns.map((run) => run.from) }
    : measureSitePlan(layout);
  const width = containerWidth || FALLBACK_WIDTH;
  const fitScale = Math.min((width - 2 * EDGE_PX) / frame.widthM, MAX_HEIGHT_PX / frame.heightM);
  // Kolam yang lebih kecil dari ini tidak bisa dipegang jari; denahnya digulir saja.
  const minScale = pond
    ? Math.max(MIN_SCALE, MIN_POND_PX / Math.min(pond.widthM, pond.lengthM))
    : MIN_SCALE;
  const startScale = Math.min(
    pond ? MAX_ZOOM_SCALE : MAX_SCALE,
    Math.max(
      // Denah tegak tidak boleh mendorong tombolnya keluar layar.
      fitScale,
      Math.min(minScale, MAX_CANVAS_PX / frame.widthM),
    ),
  );
  const smallest = Math.min(startScale, fitScale);
  const largest = Math.max(startScale, MAX_ZOOM_SCALE);
  // Kolam kecil boleh digambar lebih besar dari cluster supaya kolamnya terbaca.
  const scale = Math.min(largest, Math.max(smallest, startScale * zoom));
  const canvasWidth = Math.max(width, frame.widthM * scale + 2 * EDGE_PX);
  const canvasHeight = frame.heightM * scale + 2 * EDGE_PX;
  // Denah yang lebih sempit dari kotaknya diletakkan di tengah.
  const offsetX = (canvasWidth - frame.widthM * scale) / 2;
  const px = (x: number) => (x - frame.minX) * scale + offsetX;
  const py = (y: number) => (y - frame.minY) * scale + EDGE_PX;
  const house = Math.min(40, Math.max(6, 4.6 * scale));
  // Lebih kecil dari ini nomornya saling menimpa.
  const numbered = house >= 14;

  // Titik di tengah kotak (meter) dijaga saat skala atau bingkainya berubah. Mulanya di deret
  // rumah: pipa dari sumbernya bisa ratusan meter dan rumahnya jadi di luar layar.
  const centerX = useRef<number | null>(null);
  useLayoutEffect(() => {
    const box = scrollRef.current;
    if (box === null) return;
    centerX.current ??=
      saved.houses.reduce((total, point) => total + point.x, 0) / Math.max(1, saved.houses.length);
    box.scrollLeft = (centerX.current - frame.minX) * scale + offsetX - box.clientWidth / 2;
  }, [scrollRef, saved, frame, scale, offsetX]);
  const keepCenter = () => {
    const box = scrollRef.current;
    if (box === null) return;
    centerX.current = (box.scrollLeft + box.clientWidth / 2 - offsetX) / scale + frame.minX;
  };

  const metres = (value: number) =>
    `${value.toLocaleString(locale === 'en' ? 'en-US' : 'id-ID', { maximumFractionDigits: 1 })} m`;

  /** Perubahan yang sudah selesai: bingkai gambar menyesuaikan, supaya tidak ada yang keluar. */
  const settle = (next: PlanLayout) => {
    setLayout(next);
    setFrame(frameOf(next, pond));
    setStatus('idle');
  };

  const interactive = (target: PlanTarget, label: string) =>
    editable
      ? {
          role: 'button',
          tabIndex: 0,
          'aria-label': label,
          'aria-pressed': isSame(selected, target),
          onPointerDown: (event: PointerEvent<SVGGElement>) => {
            event.currentTarget.setPointerCapture?.(event.pointerId);
            press.current = {
              target,
              x: event.clientX,
              y: event.clientY,
              from: layout,
              moved: false,
            };
          },
          onPointerMove: (event: PointerEvent<SVGGElement>) => {
            const start = press.current;
            if (start === null || !isSame(start.target, target)) return;
            const dx = event.clientX - start.x;
            const dy = event.clientY - start.y;
            if (!start.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
            start.moved = true;
            setSelected(target);
            setLayout(moveTarget(start.from, target, dx / scale, dy / scale));
          },
          onPointerUp: () => {
            const start = press.current;
            press.current = null;
            if (start === null) return;
            if (start.moved) settle(layout);
            else setSelected(isSame(selected, target) ? null : target);
          },
          onPointerCancel: () => {
            const start = press.current;
            press.current = null;
            if (start !== null) setLayout(start.from);
          },
          onKeyDown: (event: KeyboardEvent<SVGGElement>) => {
            const step = ARROWS[event.key];
            if (step !== undefined) {
              event.preventDefault();
              setSelected(target);
              settle(moveTarget(layout, target, step[0], step[1]));
            } else if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              setSelected(isSame(selected, target) ? null : target);
            }
          },
        }
      : {};
  const pondSize = pond ? `${metres(pond.widthM).replace(' m', '')} × ${metres(pond.lengthM)}` : '';
  const pondWidth = (pond?.widthM ?? 0) * scale;
  const pondLength = (pond?.lengthM ?? 0) * scale;
  const line = (from: PlanLayout['main'][number], to: PlanLayout['main'][number]) => ({
    x1: px(from.x),
    y1: py(from.y),
    x2: px(to.x),
    y2: py(to.y),
  });
  const className = (target: PlanTarget) =>
    [
      editable ? styles.planMovable : '',
      editable && isSame(selected, target) ? styles.planSelected : '',
    ].join(' ');

  const save = (next: PlanLayout | null) => {
    if (onArrange === undefined) return;
    setSelected(null);
    setStatus('saving');
    // Berhasil: denah barunya datang bersama rekomendasi berikutnya dan mengganti `plan`.
    void onArrange(next).then((ok) => setStatus(ok ? 'idle' : 'failed'));
  };

  const source = layout.main[0]!;
  const second = layout.main[1]!;
  const lead = Math.hypot(second.x - source.x, second.y - source.y) || 1;
  // Pompa digambar tepat setelah sumbernya, searah pipa.
  const pumpGap = Math.min(lead / 2, 46 / scale);
  const pump = {
    x: source.x + ((second.x - source.x) / lead) * pumpGap,
    y: source.y + ((second.y - source.y) / lead) * pumpGap,
  };
  const scaleBarM = [5, 10, 20, 50, 100, 200, 500].find((m) => m * scale >= 60) ?? 1000;
  const titleWidth = Math.max(48, plan.sourceTitle.length * 8 + 16);

  return (
    <>
      <dl className={styles.planFacts} aria-live="polite">
        {pond && pondMeasure ? (
          <>
            {/* Ukurannya dari debit, jadi tidak berubah saat digeser. */}
            <div>
              <dt>{COPY.pondInlet}</dt>
              <dd>
                {metres(pondMeasure.mainLengthM + pondMeasure.connectionTotalM)}
                <span>{plan.mainLabel}</span>
              </dd>
            </div>
            <div>
              <dt>{COPY.pondDrain}</dt>
              <dd>
                {metres(
                  pondDrainMeters(layout.houses.length, pond.depthM, pondMeasure.drainTotalM),
                )}
                <span>{plan.connectionLabel}</span>
              </dd>
            </div>
          </>
        ) : (
          <>
            <div>
              <dt>{COPY.main}</dt>
              <dd>
                {metres(measure.mainLengthM)}
                <span>{dirty ? COPY.sizePending : plan.mainLabel}</span>
              </dd>
            </div>
            <div>
              <dt>{COPY.connections(layout.houses.length)}</dt>
              <dd>
                {metres(measure.connectionTotalM)}
                <span>{dirty ? COPY.sizePending : plan.connectionLabel}</span>
              </dd>
            </div>
          </>
        )}
        {plan.pump !== null && (
          <div>
            <dt>{COPY.pump}</dt>
            <dd>{dirty ? COPY.sizePending : plan.pump}</dd>
          </div>
        )}
      </dl>

      <div className={styles.planZoom}>
        {onArrange !== undefined && (
          <p className={styles.moveHint}>{pond ? COPY.pondHint : COPY.hint}</p>
        )}
        <button
          type="button"
          className={styles.moveBarButton}
          aria-label={COPY.zoomOut}
          disabled={scale <= smallest}
          onClick={() => setZoom(Math.max(smallest / startScale, zoom / ZOOM_STEP))}
        >
          −
        </button>
        <button
          type="button"
          className={styles.moveBarButton}
          aria-label={COPY.zoomIn}
          disabled={scale >= largest}
          onClick={() => setZoom(Math.min(largest / startScale, zoom * ZOOM_STEP))}
        >
          +
        </button>
      </div>
      <div className={styles.planFrame}>
        <div className={styles.canvasScroll} ref={scrollRef} onScroll={keepCenter}>
          <svg
            className={styles.planCanvas}
            width={canvasWidth}
            height={canvasHeight}
            viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
            role="group"
            aria-label={ariaLabel}
          >
            <defs>
              <pattern
                id="snouty-plan-grid"
                x={px(0)}
                y={py(0)}
                width={GRID_M * scale}
                height={GRID_M * scale}
                patternUnits="userSpaceOnUse"
              >
                <path
                  d={`M${GRID_M * scale} 0H0v${GRID_M * scale}`}
                  fill="none"
                  className={styles.gridLine}
                  strokeWidth="1"
                />
              </pattern>
            </defs>
            <rect width={canvasWidth} height={canvasHeight} className={styles.canvasBg} />
            <rect width={canvasWidth} height={canvasHeight} fill="url(#snouty-plan-grid)" />

            {pond && layout.channel && (
              <g
                className={className({ kind: 'channel', index: 0 })}
                {...interactive({ kind: 'channel', index: 0 }, COPY.channel)}
              >
                {layout.channel.slice(1).map((to, index) => (
                  <g key={`channel-${index}`}>
                    <line
                      {...line(layout.channel![index]!, to)}
                      className={styles.planHit}
                      strokeWidth="26"
                    />
                    <line
                      {...line(layout.channel![index]!, to)}
                      className={styles.planChannel}
                      strokeWidth="10"
                    />
                  </g>
                ))}
                <text
                  x={px((layout.channel[0]!.x + layout.channel[layout.channel.length - 1]!.x) / 2)}
                  y={
                    py((layout.channel[0]!.y + layout.channel[layout.channel.length - 1]!.y) / 2) +
                    24
                  }
                  textAnchor="middle"
                  className={styles.planNumber}
                >
                  {COPY.channel}
                </text>
              </g>
            )}

            {pond &&
              layout.houses.map((point, index) => {
                const target = { kind: 'house', index } as const;
                return (
                  <g
                    key={`pond-${index}`}
                    className={className(target)}
                    {...interactive(target, COPY.pond(index + 1))}
                  >
                    <rect
                      x={px(point.x) - pondWidth / 2}
                      y={py(point.y) - pondLength / 2}
                      width={pondWidth}
                      height={pondLength}
                      rx="4"
                      className={styles.planPond}
                    />
                    {pondWidth >= 24 && pondLength >= 24 && (
                      <text
                        x={px(point.x) - pondWidth / 2 + 6}
                        y={py(point.y) - pondLength / 2 + 17}
                        className={styles.planNumber}
                      >
                        {index + 1}
                      </text>
                    )}
                    {pondWidth >= 84 && pondLength >= 84 && (
                      <text
                        x={px(point.x) - pondWidth / 2 + 6}
                        y={py(point.y) - pondLength / 2 + 32}
                        className={styles.planSize}
                      >
                        {pondSize}
                      </text>
                    )}
                  </g>
                );
              })}

            {pondMeasure?.drainRuns.map((run, index) => (
              <g key={`drain-${index}`} className={styles.planTap}>
                <line {...line(run.from, run.to)} className={styles.planDrain} strokeWidth="4" />
                <circle
                  cx={px(run.from.x)}
                  cy={py(run.from.y)}
                  r="5"
                  className={styles.planStandpipe}
                />
              </g>
            ))}
            {pondMeasure?.inletRuns.map((run, index) => (
              <line
                key={`inlet-${index}`}
                {...line(run.from, run.to)}
                className={[styles.pipeMain, styles.planTap].join(' ')}
                strokeWidth="3"
              />
            ))}

            {!pond &&
              layout.houses.map((point, index) => (
                <line
                  key={`run-${index}`}
                  x1={px(point.x)}
                  y1={py(point.y)}
                  x2={px(measure.taps[index]!.x)}
                  y2={py(measure.taps[index]!.y)}
                  className={styles.pipeFixture}
                  strokeWidth="3"
                />
              ))}

            {layout.main.slice(1).map((to, index) => {
              const from = layout.main[index]!;
              const target = { kind: 'segment', index } as const;
              return (
                <g
                  key={`segment-${index}`}
                  className={className(target)}
                  {...interactive(target, COPY.segment(index + 1))}
                >
                  <line {...line(from, to)} className={styles.planHit} strokeWidth="22" />
                  <line
                    {...line(from, to)}
                    className={[styles.pipeMain, styles.planPipe].join(' ')}
                    strokeWidth="4"
                  />
                </g>
              );
            })}

            {measure.taps.map((tap, index) => (
              <circle
                key={`tap-${index}`}
                cx={px(tap.x)}
                cy={py(tap.y)}
                r={numbered ? 4 : 2}
                className={[styles.junction, styles.planTap].join(' ')}
                strokeWidth="2"
              />
            ))}

            {!pond &&
              layout.houses.map((point, index) => {
                const target = { kind: 'house', index } as const;
                const [cx, cy] = [px(point.x), py(point.y)];
                return (
                  <g
                    key={`house-${index}`}
                    className={className(target)}
                    {...interactive(target, COPY.house(index + 1))}
                  >
                    <rect
                      x={cx - house / 2}
                      y={cy - house / 2}
                      width={house}
                      height={house}
                      rx="4"
                      className={styles.fixtureBox}
                    />
                    {numbered && (
                      <text x={cx} y={cy + 4} textAnchor="middle" className={styles.planNumber}>
                        {index + 1}
                      </text>
                    )}
                  </g>
                );
              })}

            {editable &&
              layout.main.slice(1).map((point, i) => {
                const target = { kind: 'point', index: i + 1 } as const;
                return (
                  <g
                    key={`point-${i}`}
                    className={className(target)}
                    {...interactive(target, COPY.point(i + 1))}
                  >
                    <circle cx={px(point.x)} cy={py(point.y)} r="15" className={styles.planHit} />
                    <circle
                      cx={px(point.x)}
                      cy={py(point.y)}
                      r="8"
                      className={styles.junction}
                      strokeWidth="3"
                    />
                  </g>
                );
              })}

            {editable &&
              pond &&
              layout.channel?.map((point, index) => {
                const target = { kind: 'channelPoint', index } as const;
                return (
                  <g
                    key={`channel-point-${index}`}
                    className={className(target)}
                    {...interactive(target, COPY.channelPoint(index + 1))}
                  >
                    <circle cx={px(point.x)} cy={py(point.y)} r="15" className={styles.planHit} />
                    <circle
                      cx={px(point.x)}
                      cy={py(point.y)}
                      r="7"
                      className={styles.junction}
                      strokeWidth="3"
                    />
                  </g>
                );
              })}

            {plan.pump !== null && (
              <g className={styles.planPump}>
                <circle cx={px(pump.x)} cy={py(pump.y)} r="11" className={styles.flowNode} />
                <text
                  x={px(pump.x)}
                  y={py(pump.y) + 4}
                  textAnchor="middle"
                  className={styles.planNumber}
                >
                  P
                </text>
              </g>
            )}
            <g
              className={className({ kind: 'point', index: 0 })}
              {...interactive({ kind: 'point', index: 0 }, COPY.source(plan.sourceTitle))}
            >
              <rect
                x={px(source.x) - titleWidth / 2}
                y={py(source.y) - 15}
                width={titleWidth}
                height="30"
                rx="5"
                className={styles.flowNodeSource}
              />
              <text
                x={px(source.x)}
                y={py(source.y) + 4}
                textAnchor="middle"
                className={styles.planNumber}
              >
                {plan.sourceTitle}
              </text>
            </g>
          </svg>
        </div>
        <span className={styles.planScale} style={{ width: scaleBarM * scale }} aria-hidden="true">
          {scaleBarM} m
        </span>
      </div>

      {onArrange !== undefined && (
        <div className={styles.planBar}>
          {status === 'saving' ? (
            <span role="status">{pond ? COPY.pondSaving : COPY.saving}</span>
          ) : (
            <>
              {selected?.kind === 'segment' && (
                <>
                  <button
                    type="button"
                    className={styles.moveBarButton}
                    onClick={() => settle(turnSegment(layout, selected.index))}
                  >
                    {COPY.turn}
                  </button>
                  {canAddBend(layout) && (
                    <button
                      type="button"
                      className={styles.moveBarButton}
                      onClick={() => {
                        settle(addBend(layout, selected.index));
                        setSelected({ kind: 'point', index: selected.index + 1 });
                      }}
                    >
                      {COPY.addBend}
                    </button>
                  )}
                </>
              )}
              {selected?.kind === 'point' && canRemovePoint(layout, selected.index) && (
                <button
                  type="button"
                  className={styles.moveBarButton}
                  onClick={() => {
                    settle(removePoint(layout, selected.index));
                    setSelected(null);
                  }}
                >
                  {COPY.removePoint}
                </button>
              )}
              {dirty ? (
                <>
                  <button
                    type="button"
                    className={[styles.moveBarButton, styles.planSave].join(' ')}
                    onClick={() => save(layout)}
                  >
                    {COPY.save}
                  </button>
                  <button
                    type="button"
                    className={styles.moveBarButton}
                    onClick={() => {
                      settle(saved);
                      setSelected(null);
                    }}
                  >
                    {COPY.cancel}
                  </button>
                </>
              ) : (
                plan.arranged && (
                  <button type="button" className={styles.moveBarButton} onClick={() => save(null)}>
                    {COPY.reset}
                  </button>
                )
              )}
              {status === 'failed' && <span role="alert">{COPY.failed}</span>}
            </>
          )}
        </div>
      )}
    </>
  );
}
