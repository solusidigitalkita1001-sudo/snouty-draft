'use client';

/**
 * Denah di tab Denah (DD-01 #7, P17-07): potongan instalasi dan denah jalur per lantai. Gambarnya
 * dari `@snouty/ui/installation-drawing` — SVG yang sama dengan laporan — dan datanya kebutuhan
 * rekomendasi. String SVG dibuat oleh modul kita sendiri dengan label yang di-escape, jadi aman
 * disisipkan.
 */

import type { FloorPlacementKind, SolutionNeed } from '@snouty/shared-types';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { drawingInputFrom, floorPlanSvg, sectionSvg } from '@snouty/ui/installation-drawing';
import { useLocale } from '../locale';
import { schematicCopy } from '../schematic/schematic-copy';
import moveStyles from '../schematic/schematic.module.css';
import { afterDrawingMove, movableKind } from './move-on-drawing';
import { solutionCopy } from './solution-copy';
import styles from './solution.module.css';

/** Jarak geser (px layar) sebelum sebuah tekanan dianggap menyeret, bukan mengetuk. */
const DRAG_THRESHOLD = 6;

interface Picked {
  readonly kind: FloorPlacementKind;
  readonly level: number;
}

interface Drag extends Picked {
  readonly element: SVGGElement;
  readonly startX: number;
  readonly startY: number;
  moved: boolean;
}

export function InstallationDrawingCard({
  needs,
  onPlaceFixtures,
}: {
  needs: readonly SolutionNeed[];
  /**
   * Letak baru satu jenis alat (jumlah per lantai, urut dari lantai 1) setelah pengguna
   * memindahkannya di gambar potongan. Tanpa ini gambarnya diam (kartu di chat, tautan bagikan).
   */
  onPlaceFixtures?: (kind: FloorPlacementKind, perFloor: readonly number[]) => Promise<boolean>;
}) {
  const { locale } = useLocale();
  const COPY = solutionCopy(locale);
  const MOVE = schematicCopy(locale).move;
  const sectionRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const [selected, setSelected] = useState<Picked | null>(null);
  const [moving, setMoving] = useState(false);
  // Gambar baru (hitungan ulang selesai) → pilihan lama tidak lagi menunjuk alat yang sama.
  useEffect(() => {
    setSelected(null);
    setMoving(false);
  }, [needs]);
  const copy = {
    ...COPY.drawing,
    decimal: (value: number) =>
      value.toLocaleString(locale === 'en' ? 'en-US' : 'id-ID', { maximumFractionDigits: 2 }),
  };
  const input = drawingInputFrom(needs);
  if (input === null) return null;
  const levels = Array.from({ length: input.floors }, (_, i) => input.floors - i);
  const movable = onPlaceFixtures !== undefined && input.floors > 1;

  const pick = (target: EventTarget | null): (Picked & { element: SVGGElement }) | null => {
    const element = (target as Element | null)?.closest?.('[data-fixture]') as SVGGElement | null;
    const kind = movableKind(element?.getAttribute('data-fixture'));
    const level = Number(element?.getAttribute('data-level'));
    return element && kind !== null && level >= 1 ? { element, kind, level } : null;
  };

  /** Lantai yang pitanya memuat titik layar itu. */
  const floorAt = (clientX: number, clientY: number): number | null => {
    for (const band of sectionRef.current?.querySelectorAll('[data-floor]') ?? []) {
      const box = band.getBoundingClientRect();
      if (
        clientX >= box.left &&
        clientX <= box.right &&
        clientY >= box.top &&
        clientY <= box.bottom
      )
        return Number(band.getAttribute('data-floor'));
    }
    return null;
  };

  const highlight = (level: number | null) => {
    for (const band of sectionRef.current?.querySelectorAll('[data-floor]') ?? []) {
      if (level !== null && Number(band.getAttribute('data-floor')) === level)
        band.setAttribute('data-over', '');
      else band.removeAttribute('data-over');
    }
  };

  const place = (from: Picked, to: number) => {
    const perFloor = afterDrawingMove(input.branches, input.floors, from.kind, from.level, to);
    if (perFloor === null || onPlaceFixtures === undefined) return;
    setSelected(null);
    setMoving(true);
    void onPlaceFixtures(from.kind, perFloor).then((saved) => {
      if (!saved) setMoving(false);
    });
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!movable || moving) return;
    const picked = pick(event.target);
    if (picked === null) return;
    dragRef.current = { ...picked, startX: event.clientX, startY: event.clientY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag === null) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    drag.moved = true;
    // Gambar diskalakan ke lebar wadahnya: geseran layar dikembalikan ke satuan gambar.
    const svg = drag.element.ownerSVGElement;
    const scale = svg ? svg.viewBox.baseVal.width / svg.getBoundingClientRect().width : 1;
    drag.element.setAttribute('transform', `translate(${dx * scale} ${dy * scale})`);
    drag.element.setAttribute('data-dragging', '');
    const over = floorAt(event.clientX, event.clientY);
    highlight(over !== drag.level ? over : null);
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag === null) return;
    drag.element.removeAttribute('transform');
    drag.element.removeAttribute('data-dragging');
    highlight(null);
    if (!drag.moved) {
      // Ketukan: alatnya dipilih, lantainya dipilih dari tombol di bawah gambar.
      setSelected({ kind: drag.kind, level: drag.level });
      return;
    }
    const to = floorAt(event.clientX, event.clientY);
    if (to !== null) place(drag, to);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!movable || moving || (event.key !== 'Enter' && event.key !== ' ')) return;
    const picked = pick(event.target);
    if (picked === null) return;
    event.preventDefault();
    setSelected({ kind: picked.kind, level: picked.level });
  };

  return (
    <>
      <section className={styles.card}>
        <h3 className={styles.cardTitle}>{COPY.drawing.sectionTitle}</h3>
        <div className={styles.drawingLegend}>
          <span>
            <i style={{ borderColor: 'var(--snouty-pipe-main)' }} />
            {COPY.drawing.legend.main}
          </span>
          <span>
            <i style={{ borderColor: 'var(--snouty-pipe-mid)' }} />
            {COPY.drawing.legend.branch}
          </span>
          {input.drainage && (
            <>
              <span>
                <i style={{ borderColor: 'var(--snouty-muted)' }} />
                {COPY.drawing.legend.soil}
              </span>
              <span>
                <i style={{ borderColor: 'var(--snouty-muted-2)' }} />
                {COPY.drawing.legend.waste}
              </span>
            </>
          )}
        </div>
        {movable && (
          <p className={moveStyles.moveHint}>{moving ? MOVE.recalculating : MOVE.hint}</p>
        )}
        <div
          ref={sectionRef}
          className={movable ? `${styles.drawing} ${styles.drawingMovable}` : styles.drawing}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onKeyDown}
          dangerouslySetInnerHTML={{ __html: sectionSvg(input, copy) }}
        />
        {movable && selected !== null && (
          <div className={moveStyles.moveBar} role="group" aria-label={MOVE.to(selected.kind)}>
            <span className={moveStyles.moveBarLabel}>{MOVE.to(selected.kind)}</span>
            {levels
              .filter((level) => level !== selected.level)
              .map((level) => (
                <button
                  key={level}
                  type="button"
                  className={moveStyles.moveBarButton}
                  onClick={() => place(selected, level)}
                >
                  {MOVE.floor(level)}
                </button>
              ))}
          </div>
        )}
        <p className={styles.drawingNote}>{COPY.drawing.note}</p>
      </section>
      <section className={styles.card}>
        <h3 className={styles.cardTitle}>{COPY.drawing.plansTitle}</h3>
        <div className={styles.plans}>
          {levels.map((level) => (
            <figure key={level} className={styles.plan}>
              <figcaption>{COPY.drawing.planCaption(level)}</figcaption>
              <div dangerouslySetInnerHTML={{ __html: floorPlanSvg(input, level, copy) }} />
            </figure>
          ))}
        </div>
      </section>
    </>
  );
}
