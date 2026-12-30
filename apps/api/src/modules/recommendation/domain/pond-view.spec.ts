/**
 * Tampilan kolam: bahasa Indonesia tetap seperti semula; bahasa Inggris punya jumlah baris dan
 * angka yang sama.
 */
import { describe, expect, it } from 'vitest';
import { computePond } from '@snouty/engineering';
import type { FlowSchematic, RequirementState } from '@snouty/shared-types';
import { arrangeSite } from '../application/analysis.service.js';
import { emptyRequirementState } from '../../context/domain/requirement-state.factory.js';
import { flowSchematicFor } from './flow-schematic.js';
import {
  pondInputFrom,
  pondAssumptionsFrom,
  pondBomItemsFrom,
  pondHighlights,
  pondProse,
  pondSystemLinesFrom,
} from './pond-view.js';

describe('tampilan kolam', () => {
  const result = computePond({ lengthM: 10, widthM: 5, depthM: 1, ponds: 2, routeLengthM: 30 });
  const traces = result.traces.map((t, i) => ({ ...t, id: `T${i}` }));

  it('highlights', () => {
    const idRows = pondHighlights(result, 4);
    expect(pondHighlights(result, 4, 'id')).toEqual(idRows);
    expect(idRows.map((x) => x.label)).toEqual([
      'Volume air',
      'Debit pengisian',
      'Pipa masuk',
      'Pipa kuras',
      'Produk Pralon',
    ]);
    const en = pondHighlights(result, 4, 'en');
    expect(en).toHaveLength(idRows.length);
    expect(en.map((x) => x.label)).toEqual([
      'Water volume',
      'Filling flow',
      'Inlet pipe',
      'Drain pipe',
      'Pralon products',
    ]);
    expect(en[0]!.value).toBe(`${String(result.volumeM3)} m³`);
    expect(en[2]!.value).toBe(idRows[2]!.value);
  });

  it('baris sistem, BOM, asumsi', () => {
    const idL = pondSystemLinesFrom(result, traces);
    const enL = pondSystemLinesFrom(result, traces, 'en');
    expect(idL[0]!.name).toBe(`Pipa masuk ${result.inletFamily}`);
    expect(enL).toHaveLength(idL.length);
    expect(enL[0]!.name).toBe(`${result.inletFamily} inlet pipe`);
    expect(enL[1]!.path).toBe('Pond bottom → discharge channel');
    expect(enL.map((l) => l.traceIds)).toEqual(idL.map((l) => l.traceIds));

    const idB = pondBomItemsFrom(result, traces);
    const enB = pondBomItemsFrom(result, traces, 'en');
    expect(enB).toHaveLength(idB.length);
    expect(enB.map((b) => b.quantity)).toEqual(idB.map((b) => b.quantity));
    expect(idB.some((b) => b.item === 'Lem PVC')).toBe(true);
    expect(enB.some((b) => b.item === 'PVC solvent cement')).toBe(true);
    expect(enB.some((b) => b.item === 'Valve / stop cock')).toBe(true);

    const idA = pondAssumptionsFrom(result, traces);
    const enA = pondAssumptionsFrom(result, traces, 'en');
    expect(enA).toHaveLength(idA.length);
    expect(idA[0]!.text).toMatch(/^Cara hitungnya: panjang × lebar × kedalaman/);
    expect(enA[0]!.text).toMatch(/^How it is worked out: /);
    expect(idA[0]!.text).not.toMatch(/ENG-\d/);
  });

  it('prosa', () => {
    const idP = pondProse(result, 'id');
    expect(idP).toEqual(pondProse(result));
    expect(idP.headline).toContain('2 kolam');
    const en = pondProse(result, 'en');
    expect(en.headline).toContain('2 ponds');
    expect(en.body).toContain(`${String(result.volumeM3)} m³`);
    expect(en.body).toContain('m³/h');
    expect(en.body).toContain('initial estimate');
  });
});

describe('tampilan kolam: penjelasan trace dua bahasa (P15-04b)', () => {
  it("trace dihitung dengan 'en' → alasan dan dasar BOM berbahasa Inggris", () => {
    const input = { lengthM: 10, widthM: 5, depthM: 1, ponds: 2, routeLengthM: 30 };
    const idResult = computePond(input);
    const enResult = computePond(input, 'en');
    const idTraces = idResult.traces.map((t, i) => ({ ...t, id: `T${i}` }));
    const enTraces = enResult.traces.map((t, i) => ({ ...t, id: `T${i}` }));
    const id = pondSystemLinesFrom(idResult, idTraces, 'id');
    const en = pondSystemLinesFrom(enResult, enTraces, 'en');
    en.forEach((line, i) => expect(line.reason).not.toBe(id[i]!.reason));
    expect(en[0]!.reason).toContain('Filling flow');
    expect(pondBomItemsFrom(enResult, enTraces, 'en')[0]!.basis).toContain('Inlet pipe');
  });
});

describe('denah kolam yang diatur pengguna', () => {
  const known = (value: number) => ({ value, status: 'known' as const, source: 'user_stated' });
  const pond = (extra: Record<string, unknown> = {}): RequirementState =>
    ({
      ...emptyRequirementState('2026-12-30T00:00:00.000Z'),
      useCase: {
        kind: 'technical',
        caseId: 'fish_pond',
        parameters: { pond_length: known(6), pond_width: known(4), ...extra },
      },
    }) as unknown as RequirementState;
  const planOf = (state: RequirementState) => {
    const plan = (flowSchematicFor(state, 'uji', 'id') as FlowSchematic).plan!;
    return { main: plan.main, houses: plan.houses, channel: plan.pond!.channel };
  };
  const routeOf = (state: RequirementState) =>
    state.useCase?.kind === 'technical' ? state.useCase.parameters['route_length']?.value : null;

  it('disimpan, dipakai menghitung, lalu bisa dikembalikan', () => {
    const start = pond();
    const plan = planOf(start);
    const next = arrangeSite(
      start,
      { ...plan, main: [{ x: -15, y: 0 }, ...plan.main.slice(1)] },
      'id',
    );
    expect(computePond(pondInputFrom(next)!)).toMatchObject({ arranged: true, mainLengthM: 25 });
    // Jarak yang tidak pernah disebut tidak berubah menjadi pernyataan pengguna.
    expect(routeOf(next)).toBeUndefined();
    expect(planOf(arrangeSite(next, null, 'id'))).toEqual(plan);
  });

  it('jarak yang pernah disebut ikut denah dan kembali saat denahnya dikembalikan', () => {
    const start = pond({ route_length: known(20) });
    const plan = planOf(start);
    const next = arrangeSite(
      start,
      { ...plan, main: [{ x: -10, y: 0 }, ...plan.main.slice(1)] },
      'id',
    );
    expect(routeOf(next)).toBe(30);
    expect(routeOf(arrangeSite(next, null, 'id'))).toBe(20);
  });

  it('denah tanpa saluran buang atau dengan jumlah kolam lain ditolak', () => {
    const plan = planOf(pond());
    expect(() => arrangeSite(pond(), { main: plan.main, houses: plan.houses }, 'id')).toThrow();
    expect(() => arrangeSite(pond({ number_of_ponds: known(2) }), plan, 'id')).toThrow(
      /Jumlah kolam/,
    );
  });
});
