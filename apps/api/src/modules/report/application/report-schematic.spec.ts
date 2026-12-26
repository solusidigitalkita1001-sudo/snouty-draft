/** Denah cluster di laporan cetak: gambar dan angkanya dari denah yang sama dengan layar. */
import { computeNetwork, networkSchematic } from '@snouty/engineering';
import type { FlowSchematic } from '@snouty/shared-types';
import { describe, expect, it } from 'vitest';
import { renderSchematicSvg } from './report-schematic.js';

const colors = new Proxy({} as Parameters<typeof renderSchematicSvg>[2], {
  get: (_, name) => `var(--${String(name)})`,
});

const draw = (connections: number, routeLengthM: number) =>
  renderSchematicSvg(
    networkSchematic(
      { routeLengthM, family: 'PVC AW', source: 'PDAM' },
      computeNetwork({ connections, routeLengthM, staticHeadM: 4 }),
      'x',
      'id',
    ) as FlowSchematic,
    'id',
    colors,
  );

describe('denah cluster di PDF', () => {
  it('setiap rumah tergambar bernomor, dengan panjang pipa utama dan sambungannya', () => {
    const svg = draw(12, 16);
    for (let i = 1; i <= 12; i += 1) expect(svg).toContain(`>${i}</text>`);
    expect(svg).toContain('PVC AW · 52 m');
    expect(svg).toContain('PVC AW · 60 m');
    expect(svg).toContain('PDAM');
  });

  it('denah besar tetap muat satu halaman dan tanpa NaN', () => {
    const svg = draw(200, 5000);
    expect(Number(/viewBox="0 0 [\d.]+ ([\d.]+)"/.exec(svg)![1])).toBeLessThan(620);
    expect(svg).not.toContain('NaN');
  });
});
