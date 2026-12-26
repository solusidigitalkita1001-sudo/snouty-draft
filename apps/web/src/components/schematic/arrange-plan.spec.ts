import { measureSitePlan, type SitePlanLayout } from '@snouty/engineering';
import { describe, expect, it } from 'vitest';
import {
  addBend,
  canRemovePoint,
  frameOf,
  moveTarget,
  removePoint,
  turnSegment,
} from './arrange-plan';

const layout: SitePlanLayout = {
  main: [
    { x: 0, y: 0 },
    { x: 16, y: 0 },
    { x: 52, y: 0 },
  ],
  houses: [
    { x: 20, y: -5 },
    { x: 40, y: 5 },
  ],
};

describe('mengatur denah', () => {
  it('rumah digeser: dibulatkan setengah meter, sambungannya memanjang', () => {
    const next = moveTarget(layout, { kind: 'house', index: 1 }, 0.3, 4.9);
    expect(next.houses[1]).toEqual({ x: 40.5, y: 10 });
    expect(measureSitePlan(next).connectionTotalM).toBe(15);
  });

  it('ruas digeser membawa rumah yang tersambung padanya', () => {
    const next = moveTarget(layout, { kind: 'segment', index: 1 }, 0, 10);
    expect(next.main).toEqual([
      { x: 0, y: 0 },
      { x: 16, y: 10 },
      { x: 52, y: 10 },
    ]);
    expect(measureSitePlan(next).connectionTotalM).toBe(10);
  });

  it('ruas diputar 90°: panjang pipa dan sambungan tetap, bertambah satu belokan', () => {
    const next = turnSegment(layout, 1);
    const measure = measureSitePlan(next);
    expect(next.main[2]).toEqual({ x: 16, y: 36 });
    expect([measure.mainLengthM, measure.connectionTotalM, measure.bends]).toEqual([52, 10, 1]);
  });

  it('titik ditambah dan dihapus; sumber dan dua titik terakhir tetap', () => {
    const added = addBend(layout, 1);
    expect(added.main[2]).toEqual({ x: 34, y: 0 });
    expect(removePoint(added, 2)).toEqual(layout);
    expect(canRemovePoint(layout, 0)).toBe(false);
    expect(canRemovePoint({ ...layout, main: layout.main.slice(0, 2) }, 1)).toBe(false);
  });

  it('bingkai selalu memuat semua titik dengan ruang untuk menggeser', () => {
    const frame = frameOf(layout);
    expect(frame.minX).toBeLessThan(0);
    expect(frame.minX + frame.widthM).toBeGreaterThan(52);
    expect(frame.heightM).toBeGreaterThanOrEqual(36);
  });
});
