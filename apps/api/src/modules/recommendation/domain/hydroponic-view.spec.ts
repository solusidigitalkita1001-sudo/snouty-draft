/**
 * Layar solusi hidroponik talang pipa (keputusan pemilik 2026-12-10): tiap baris membawa dasar
 * hitungannya, anggapan tampil sebagai anggapan, dan tidak ada nomor aturan di teks pengguna.
 */
import { describe, expect, it } from 'vitest';
import { computeHydroponic } from '@snouty/engineering';
import type { RequirementState, TechnicalParameter } from '@snouty/shared-types';
import { statesOwnCase } from '../../context/domain/technical.js';
import {
  hydroponicAssumptionsFrom,
  hydroponicBomItemsFrom,
  hydroponicHighlights,
  hydroponicInputFrom,
  hydroponicProse,
  hydroponicSystemLinesFrom,
} from './hydroponic-view.js';

const known = (value: number): TechnicalParameter =>
  ({ value, status: 'known' }) as unknown as TechnicalParameter;

const stateWith = (parameters: Record<string, TechnicalParameter>): RequirementState =>
  ({
    useCase: { kind: 'technical', caseId: 'hydroponic', parameters },
  }) as unknown as RequirementState;

const result = computeHydroponic({ gullies: 8, gullyLengthM: 4, routeLengthM: 5 });
const traces = result.traces.map((trace, index) => ({ ...trace, id: `t${index}` }));

describe('masukan hidroponik dari kebutuhan', () => {
  it('tiga data wajib: jumlah talang, panjang, jarak bak', () => {
    expect(hydroponicInputFrom(stateWith({ gully_count: known(8) }))).toBeNull();
    expect(
      hydroponicInputFrom(
        stateWith({
          gully_count: known(8),
          gully_length: known(4),
          reservoir_distance: known(5),
        }),
      ),
    ).toEqual({ gullies: 8, gullyLengthM: 4, routeLengthM: 5 });
  });

  it('ukuran talang yang tidak lazim tidak dipakai; hitungannya jatuh ke anggapan', () => {
    const input = hydroponicInputFrom(
      stateWith({
        gully_count: known(8),
        gully_length: known(4),
        reservoir_distance: known(5),
        gully_size_inch: known(7),
        hole_spacing_cm: known(15),
      }),
    );
    expect(input).toEqual({ gullies: 8, gullyLengthM: 4, routeLengthM: 5, holeSpacingCm: 15 });
  });
});

describe('layar solusi hidroponik', () => {
  it('sorotan: lubang tanam lebih dulu, lalu debit sirkulasi', () => {
    const highlights = hydroponicHighlights(result, 3, 'id');
    expect(highlights[0]).toEqual({ label: 'Lubang tanam', value: '160' });
    expect(highlights[1]).toEqual({ label: 'Debit sirkulasi', value: '16 liter/menit' });
  });

  it('tiap jalur membawa dasar hitungannya', () => {
    const lines = hydroponicSystemLinesFrom(result, traces, 'id');
    expect(lines.map((l) => l.name)).toEqual([
      'Pipa pasok PVC AW',
      'Pipa talang PVC D',
      'Pipa balik PVC AW',
    ]);
    for (const line of lines) {
      expect(line.traceIds.length).toBeGreaterThan(0);
      expect(line.reason).not.toBe('');
      expect(line.provenance).not.toBe('VERIFIED');
    }
  });

  it('daftar material: pipa talang, tutup ujung, pasok, balik, lem', () => {
    const bom = hydroponicBomItemsFrom(result, traces, 'id');
    expect(bom[0]).toMatchObject({ item: 'Pipa talang PVC D', size: '3"', quantity: 8 });
    expect(bom.at(-1)).toMatchObject({ item: 'Lem PVC', askPralon: true });
    expect(hydroponicBomItemsFrom(result, traces, 'en')[0]!.item).toBe('PVC D channel pipe');
  });

  it('anggapan tampil sebagai anggapan, tanpa nomor aturan di teksnya', () => {
    const assumptions = hydroponicAssumptionsFrom(result, 'id');
    expect(assumptions[0]!.text).toContain('belum diperiksa tim teknis Pralon');
    expect(assumptions.map((a) => a.assumptionId)).toEqual(
      expect.arrayContaining(['HYDRO_GULLY_SIZE_3IN', 'HYDRO_HOLE_SPACING_20CM']),
    );
    for (const a of [...assumptions, ...hydroponicAssumptionsFrom(result, 'en')]) {
      expect(a.text).not.toMatch(/ENG-\d/);
    }
  });

  it('prosa memakai angka hitungan', () => {
    const prose = hydroponicProse(result, 'id');
    expect(prose.headline).toBe('8 talang PVC D 3" sepanjang 4 m dengan 160 lubang tanam');
    expect(prose.body).toContain('16 liter/menit');
  });
});

describe('hidroponik di rumah yang sudah tercatat', () => {
  it('tanpa data raknya sendiri tetap bagian dari rumah itu', () => {
    expect(
      statesOwnCase('hydroponic', 'tambahkan 1 pipa untuk tanaman hidroponik di teras lantai 2'),
    ).toBe(false);
  });

  it('dengan jumlah dan panjang talang menjadi kasusnya sendiri', () => {
    expect(statesOwnCase('hydroponic', 'hidroponik 8 talang panjang 4 meter di teras')).toBe(true);
  });
});
