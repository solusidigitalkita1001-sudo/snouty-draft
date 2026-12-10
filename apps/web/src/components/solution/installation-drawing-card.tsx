'use client';

/**
 * Denah di tab Denah (DD-01 #7, P17-07): potongan instalasi dan denah jalur per lantai. Gambarnya
 * dari `@snouty/ui/installation-drawing` — SVG yang sama dengan laporan — dan datanya kebutuhan
 * rekomendasi. String SVG dibuat oleh modul kita sendiri dengan label yang di-escape, jadi aman
 * disisipkan.
 */

import type { FloorPlacementKind, NeedBranch, SolutionNeed } from '@snouty/shared-types';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { drawingInputFrom, floorPlanSvg, sectionSvg } from '@snouty/ui/installation-drawing';
import { useLocale } from '../locale';
import { schematicCopy } from '../schematic/schematic-copy';
import moveStyles from '../schematic/schematic.module.css';
import { afterDrawingMove, branchesAfterMove, movableKind } from './move-on-drawing';
import { solutionCopy } from './solution-copy';
import styles from './solution.module.css';

/** Jarak geser (px layar) sebelum sebuah tekanan dianggap menyeret, bukan mengetuk. */
const DRAG_THRESHOLD = 6;

interface Picked {
  readonly kind: FloorPlacementKind;
  readonly level: number;
}

interface Band {
  readonly level: number;
  readonly element: Element;
  readonly box: DOMRect;
}

interface Drag extends Picked {
  /** Yang ikut bergerak: alatnya, dan pasangannya bila ia bagian dari kamar mandi. */
  readonly elements: readonly SVGGElement[];
  readonly startX: number;
  readonly startY: number;
  /** Satuan gambar per piksel layar, dan letak pita lantai — diukur sekali saat ditekan. */
  readonly scale: number;
  readonly bands: readonly Band[];
  moved: boolean;
  x: number;
  y: number;
  frame: number;
}

/** Shower dan kloset satu kamar mandi digambar bersebelahan; keduanya pindah bersama. */
function withPartner(element: SVGGElement): readonly SVGGElement[] {
  const kind = element.getAttribute('data-fixture');
  const partner =
    kind === 'shower'
      ? element.nextElementSibling
      : kind === 'wc'
        ? element.previousElementSibling
        : null;
  const expected = kind === 'shower' ? 'wc' : 'shower';
  return partner?.getAttribute('data-fixture') === expected
    ? [element, partner as SVGGElement]
    : [element];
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
  // Letak sesudah alat dilepas, digambar seketika; hitungan ulang menggantinya dengan ukuran baru.
  const [preview, setPreview] = useState<readonly NeedBranch[] | null>(null);
  // Gambar baru (hitungan ulang selesai) → pilihan lama tidak lagi menunjuk alat yang sama.
  useEffect(() => {
    setSelected(null);
    setMoving(false);
    setPreview(null);
  }, [needs]);
  const copy = {
    ...COPY.drawing,
    decimal: (value: number) =>
      value.toLocaleString(locale === 'en' ? 'en-US' : 'id-ID', { maximumFractionDigits: 2 }),
  };
  const computed = drawingInputFrom(needs);
  if (computed === null) return null;
  const input = preview === null ? computed : { ...computed, branches: preview };
  const levels = Array.from({ length: input.floors }, (_, i) => input.floors - i);
  const movable = onPlaceFixtures !== undefined && input.floors > 1;

  const pick = (target: EventTarget | null): (Picked & { element: SVGGElement }) | null => {
    const element = (target as Element | null)?.closest?.('[data-fixture]') as SVGGElement | null;
    const kind = movableKind(element?.getAttribute('data-fixture'));
    const level = Number(element?.getAttribute('data-level'));
    return element && kind !== null && level >= 1 ? { element, kind, level } : null;
  };

  /** Lantai yang pitanya memuat titik layar itu. */
  const floorAt = (bands: readonly Band[], clientX: number, clientY: number): number | null =>
    bands.find(
      ({ box }) =>
        clientX >= box.left && clientX <= box.right && clientY >= box.top && clientY <= box.bottom,
    )?.level ?? null;

  const highlight = (bands: readonly Band[], level: number | null) => {
    for (const band of bands) {
      if (band.level === level) band.element.setAttribute('data-over', '');
      else band.element.removeAttribute('data-over');
    }
  };

  const place = (from: Picked, to: number) => {
    const perFloor = afterDrawingMove(input.branches, input.floors, from.kind, from.level, to);
    if (perFloor === null || onPlaceFixtures === undefined) return;
    setSelected(null);
    setMoving(true);
    // Alatnya langsung tampil di lantai tujuan; tanpa ini ia melompat balik lalu menunggu.
    setPreview(branchesAfterMove(input.branches, from.kind, from.level, to));
    void onPlaceFixtures(from.kind, perFloor).then((saved) => {
      if (saved) return;
      setMoving(false);
      setPreview(null);
    });
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!movable || moving || event.button > 0) return;
    const picked = pick(event.target);
    if (picked === null) return;
    // Semua ukuran diambil sekali di sini: mengukur di tiap gerakan memaksa tata letak dihitung
    // ulang puluhan kali per detik dan seretannya tersendat.
    const svg = picked.element.ownerSVGElement;
    const bands = [...(sectionRef.current?.querySelectorAll('[data-floor]') ?? [])].map(
      (element) => ({
        element,
        level: Number(element.getAttribute('data-floor')),
        box: element.getBoundingClientRect(),
      }),
    );
    dragRef.current = {
      kind: picked.kind,
      level: picked.level,
      elements: withPartner(picked.element),
      startX: event.clientX,
      startY: event.clientY,
      scale: svg ? svg.viewBox.baseVal.width / svg.getBoundingClientRect().width : 1,
      bands,
      moved: false,
      x: event.clientX,
      y: event.clientY,
      frame: 0,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag === null) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (!drag.moved) {
      if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < DRAG_THRESHOLD) return;
      drag.moved = true;
      for (const element of drag.elements) element.setAttribute('data-dragging', '');
      sectionRef.current?.setAttribute('data-dragging-any', '');
    }
    // Satu gambar ulang per bingkai layar, berapa pun banyaknya gerakan penunjuk di antaranya.
    if (drag.frame !== 0) return;
    drag.frame = requestAnimationFrame(() => {
      drag.frame = 0;
      if (dragRef.current !== drag) return;
      const dx = (drag.x - drag.startX) * drag.scale;
      const dy = (drag.y - drag.startY) * drag.scale;
      for (const element of drag.elements)
        element.setAttribute('transform', `translate(${dx} ${dy})`);
      const over = floorAt(drag.bands, drag.x, drag.y);
      highlight(drag.bands, over !== drag.level ? over : null);
    });
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag === null) return;
    if (drag.frame !== 0) cancelAnimationFrame(drag.frame);
    highlight(drag.bands, null);
    sectionRef.current?.removeAttribute('data-dragging-any');
    const to = drag.moved ? floorAt(drag.bands, event.clientX, event.clientY) : null;
    const lands = to !== null && to !== drag.level;
    for (const element of drag.elements) {
      element.removeAttribute('data-dragging');
      if (lands) continue;
      // Tidak jadi pindah: alatnya meluncur pulang, bukan melompat.
      element.setAttribute('data-returning', '');
      element.removeAttribute('transform');
      setTimeout(() => element.removeAttribute('data-returning'), 220);
    }
    if (!drag.moved) {
      // Ketukan: alatnya dipilih, lantainya dipilih dari tombol di bawah gambar.
      setSelected({ kind: drag.kind, level: drag.level });
      return;
    }
    if (lands) place(drag, to);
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
