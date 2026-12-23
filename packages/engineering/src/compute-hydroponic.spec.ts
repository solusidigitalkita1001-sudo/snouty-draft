/**
 * Hidroponik talang pipa PVC berlubang (Kelompok N, keputusan pemilik 2026-12-10). Yang wajib dari
 * pengguna: jumlah talang, panjangnya, dan jarak bak ke rak. Sisanya anggapan yang tercatat.
 */
import { describe, expect, it } from 'vitest';
import { computeHydroponic, isGullySizeInch } from './compute-hydroponic.js';
import { extractTechnicalContext } from './cases/extractor.js';

describe('computeHydroponic', () => {
  const base = { gullies: 8, gullyLengthM: 4, routeLengthM: 5 };

  it('menghitung lubang tanam, debit sirkulasi, ukuran pipa, dan daftar material', () => {
    const r = computeHydroponic(base);
    expect(r.gullySize).toBe('3"');
    expect(r.holesPerGully).toBe(20);
    expect(r.totalHoles).toBe(160);
    expect(r.dropCm).toBe(8);
    expect(r.totalFlowLpm).toBe(16);
    expect(r.designFlowLs).toBe(0.27);
    expect(r.bom[0]).toEqual({
      item: 'Pipa talang PVC D',
      size: '3"',
      quantity: 8,
      unit: 'batang',
    });
    expect(r.bom[1]).toEqual({
      item: 'Dop / tutup ujung talang',
      size: '3"',
      quantity: 16,
      unit: 'pcs',
    });
    expect(r.bom.find((l) => l.item === 'Pipa pasok PVC AW')).toMatchObject({
      size: r.supplySize,
      quantity: 2,
    });
    expect(r.bom.find((l) => l.item === 'Pipa balik PVC AW')).toMatchObject({
      size: r.returnSize,
      quantity: 2,
    });
  });

  it('yang tidak disebut tercatat sebagai anggapan, dan hasilnya tidak pernah VERIFIED', () => {
    const r = computeHydroponic(base);
    expect(r.appliedAssumptionIds).toEqual(
      expect.arrayContaining([
        'HYDRO_GULLY_SIZE_3IN',
        'HYDRO_HOLE_SPACING_20CM',
        'HYDRO_FLOW_PER_GULLY_2LPM',
        'HYDRO_GULLY_SLOPE_2PCT',
      ]),
    );
    expect(r.overallProvenance).toBe('ASSUMED');
    expect(r.traces.every((t) => t.provenance !== 'VERIFIED')).toBe(true);
  });

  it('nilai dari pengguna menggantikan anggapannya', () => {
    const r = computeHydroponic({
      ...base,
      gullySizeInch: 2.5,
      holeSpacingCm: 25,
      flowPerGullyLpm: 1,
    });
    expect(r.gullySize).toBe('2½"');
    expect(r.holesPerGully).toBe(16);
    expect(r.totalFlowLpm).toBe(8);
    expect(r.appliedAssumptionIds).not.toContain('HYDRO_GULLY_SIZE_3IN');
    expect(r.appliedAssumptionIds).not.toContain('HYDRO_HOLE_SPACING_20CM');
    expect(r.appliedAssumptionIds).not.toContain('HYDRO_FLOW_PER_GULLY_2LPM');
  });

  it('talang yang lebih panjang dari satu batang memakai batang utuh tiap talang', () => {
    const r = computeHydroponic({ gullies: 3, gullyLengthM: 6, routeLengthM: 2 });
    expect(r.bom[0]!.quantity).toBe(6);
  });

  it('hanya ukuran talang yang lazim yang dihitung', () => {
    expect([2, 2.5, 3, 4].every(isGullySizeInch)).toBe(true);
    expect(isGullySizeInch(1)).toBe(false);
    expect(isGullySizeInch(6)).toBe(false);
  });
});

describe('fakta hidroponik dari kalimat', () => {
  const read = (text: string) =>
    Object.fromEntries(extractTechnicalContext(text, 'hydroponic').map((f) => [f.key, f.value]));

  it('membaca jumlah talang, panjang, ukuran pipa, jarak lubang, dan jarak bak', () => {
    expect(
      read(
        'mau bikin hidroponik 8 talang panjang 4 meter, pipa talang 3 inci, lubang tiap 20 cm, bak nutrisi 5 meter dari rak',
      ),
    ).toMatchObject({
      gully_count: 8,
      gully_length: 4,
      gully_size_inch: 3,
      hole_spacing_cm: 20,
      reservoir_distance: 5,
    });
  });

  it('kalimat Inggris', () => {
    expect(read('hydroponic rack with 6 channels, length 3 m, holes every 15 cm')).toMatchObject({
      gully_count: 6,
      gully_length: 3,
      hole_spacing_cm: 15,
    });
  });

  it('jarak lubang yang disebut belakangan', () => {
    expect(read('lubangnya tiap 15 cm aja')).toEqual({ hole_spacing_cm: 15 });
  });

  // Produksi 2026-12-22: diketik di chat, tidak terbaca, lalu hitungannya memakai anggapan 20 cm
  // (60 lubang, bukan 33).
  it('"lubang tanaman adalah 35cm" terbaca', () => {
    expect(read('jaraknya antar lubang tanaman adalah 35cm')).toEqual({ hole_spacing_cm: 35 });
    expect(read('jarak lubang tanamnya kira-kira 25 cm')).toEqual({ hole_spacing_cm: 25 });
    expect(read('the holes are spaced about 30 cm apart')).toEqual({ hole_spacing_cm: 30 });
  });

  it('tanpa angka tidak mengarang apa pun', () => {
    expect(read('mau bikin hidroponik di teras')).toEqual({});
  });
});
