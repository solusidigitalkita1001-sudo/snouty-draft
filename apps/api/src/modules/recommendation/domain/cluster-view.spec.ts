/** Daftar belanja dan denah cluster (laporan pemilik 2026-12-26: 12 rumah hanya dapat 4 batang). */
import { computeNetwork } from '@snouty/engineering';
import { describe, expect, it } from 'vitest';
import { emptyRequirementState } from '../../context/domain/requirement-state.factory.js';
import { arrangeSite } from '../application/analysis.service.js';
import { clusterBomItems, clusterProse, clusterSystemLines } from './cluster-view.js';
import { flowSchematicFor } from './flow-schematic.js';
import { networkInputFrom } from './gravity-view.js';

const known = (value: number | string) => ({ label: 'x', value, origin: 'known' as const });
const state = (extra: Record<string, number | string> = {}) => ({
  ...emptyRequirementState('2026-01-01T00:00:00.000Z'),
  useCase: {
    kind: 'technical' as const,
    caseId: 'residential_cluster',
    parameters: Object.fromEntries(
      Object.entries({
        number_of_connections: 12,
        route_length: 16,
        static_head: 4,
        source_type: 'PDAM',
        ...extra,
      }).map(([key, value]) => [key, known(value)]),
    ),
  },
});
const result = computeNetwork(networkInputFrom(state())!);
const traces = result.traces.map((trace, i) => ({ ...trace, id: `T${i}` }));
const stock = { main: null, connection: null };

describe('hasil cluster', () => {
  it('daftar belanja mencakup setiap rumah, bukan hanya pipa utamanya', () => {
    const rows = clusterBomItems(result, 'PVC AW', traces, 'id', stock);
    const quantity = (item: string) => rows.find((row) => row.item === item)?.quantity;
    expect(quantity('Tee ke tiap rumah')).toBe(12);
    expect(quantity('Elbow 90° (naik ke meteran)')).toBe(12);
    expect(quantity('Stop kran tiap rumah')).toBe(12);
    const pipes = rows.filter((row) => row.netLengthM !== undefined);
    expect(pipes.map((row) => row.netLengthM)).toEqual([52, 60]);
    expect(rows.some((row) => row.provenance === 'VERIFIED')).toBe(false);
  });

  it('dua bahasa: jumlah baris sama, tanpa sisa bahasa Indonesia', () => {
    const en = clusterBomItems(result, 'PVC AW', traces, 'en', stock);
    expect(en).toHaveLength(clusterBomItems(result, 'PVC AW', traces, 'id', stock).length);
    expect(en.map((row) => row.item).join(' ')).not.toMatch(/rumah|utama|Katup/);
    expect(clusterProse(result, 'PVC AW', { municipal: true }, 'en').body).toContain(
      'mains pressure',
    );
  });

  it('jalur: pipa utama, sambungan rumah, pompa', () => {
    const lines = clusterSystemLines(result, 'PVC AW', traces);
    expect(lines.map((line) => line.size).slice(0, 2)).toEqual(['1½"', '1"']);
  });

  it('kamar mandi: angka di atas jumlah rumah dibaca sebagai jumlah seluruhnya', () => {
    expect(networkInputFrom(state({ bathrooms: 2 }))!.bathroomsPerConnection).toBe(2);
    expect(networkInputFrom(state({ bathrooms: 24 }))!.bathroomsPerConnection).toBe(2);
  });
});

describe('denah yang digeser', () => {
  const plan = flowSchematicFor(state(), 'x', 'id')!.plan!;
  const layout = {
    main: [plan.main[0]!, { x: 100, y: 0 }],
    houses: plan.houses,
  };

  it('panjang jalurnya ikut denah, dan kembali semula saat denahnya dihapus', () => {
    const next = arrangeSite(state(), layout, 'id');
    expect(networkInputFrom(next)!.routeLengthM).toBe(100);
    expect(computeNetwork(networkInputFrom(next)!).cluster!.mainLengthM).toBe(100);
    expect(flowSchematicFor(next, 'x', 'id')!.plan!.arranged).toBe(true);
    const back = arrangeSite(
      arrangeSite(
        next,
        {
          ...layout,
          main: [
            { x: 0, y: 0 },
            { x: 200, y: 0 },
          ],
        },
        'id',
      ),
      null,
      'id',
    );
    expect(back).toEqual(state());
  });

  it('jumlah rumah lain, pipa tanpa panjang, dan kasus lain ditolak', () => {
    expect(() => arrangeSite(state(), { ...layout, houses: [] }, 'id')).toThrow(/Jumlah rumah/);
    const point = { x: 0, y: 0 };
    expect(() => arrangeSite(state(), { ...layout, main: [point, point] }, 'id')).toThrow(/pendek/);
    const other = { ...state(), useCase: { ...state().useCase, caseId: 'pump_transfer' } };
    expect(() => arrangeSite(other, layout, 'id')).toThrow(/cluster/);
  });
});
