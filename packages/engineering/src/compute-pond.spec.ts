/**
 * Kasus pemilik: "tambak lele 4 x 4 meter, produknya apa aja". Yang dipaku: volume dari
 * dimensi, debit dari lama pengisian, pipa masuk & kuras dari kontinuitas, BOM, asumsi ber-ID.
 */
import { describe, expect, it } from 'vitest';
import { computePond } from './compute-pond.js';
import { measurePondPlan } from './pond-plan.js';

describe('computePond', () => {
  const r = computePond({ lengthM: 4, widthM: 4 });

  it('4 × 4 m dengan asumsi (air 1 m, isi 3 jam, kuras 1 jam): 16 m³, 1,48 l/s, masuk 1¼", kuras 3"', () => {
    expect(r.volumeM3).toBe(16);
    expect(r.designFlowLs).toBe(1.48);
    expect(r.inletSize).toBe('1¼"');
    expect(r.drainSize).toBe('3"');
    expect(r.bom.find((l) => l.item === 'Pipa PVC D')).toMatchObject({ size: '3"', quantity: 2 });
    expect(r.traces.map((t) => t.ruleId)).toEqual([
      'ENG-301',
      'ENG-302',
      'ENG-102',
      'ENG-303',
      'ENG-304',
    ]);
    expect(r.overallProvenance).toBe('ASSUMED');
    expect(r.appliedAssumptionIds).toEqual(
      expect.arrayContaining([
        'POND_DEPTH_1M',
        'POND_FILL_TIME_3H',
        'POND_DRAIN_TIME_1H',
        'POND_INLET_ROUTE_10M',
      ]),
    );
  });

  it('nilai yang diberikan tidak diganti asumsi; 4 kolam menambah tee dan volume', () => {
    const given = computePond({
      lengthM: 4,
      widthM: 4,
      depthM: 1.2,
      ponds: 4,
      fillTimeHours: 2,
      routeLengthM: 25,
    });
    expect(given.appliedAssumptionIds).not.toContain('POND_DEPTH_1M');
    expect(given.appliedAssumptionIds).not.toContain('POND_FILL_TIME_3H');
    expect(given.volumeM3).toBe(76.8);
    expect(given.bom.find((l) => l.item === 'Tee')?.quantity).toBe(3);
    expect(given.designFlowLs).toBeGreaterThan(r.designFlowLs);
  });
});

describe('denah kolam (uji tim 2026-12-30)', () => {
  const rods = (r: ReturnType<typeof computePond>, item: string) =>
    r.bom.find((line) => line.item === item)?.quantity;

  it('satu kolam: denah awal memberi panjang yang sama dengan hitungan sebelumnya', () => {
    const r = computePond({ lengthM: 4, widthM: 4 });
    const m = measurePondPlan(r.layout!, { lengthM: 4, widthM: 4, depthM: 1 });
    expect(m).toMatchObject({
      mainLengthM: 10,
      connectionTotalM: 2,
      drainTotalM: 3,
      approachM: 10,
      bends: 0,
    });
    expect(rods(r, 'Pipa PVC AW')).toBe(3);
  });

  it('beberapa kolam: pipa masuk sampai ke kolam terakhir, bukan berhenti di yang pertama', () => {
    const r = computePond({ lengthM: 6, widthM: 4, ponds: 5, routeLengthM: 10 });
    expect(r.mainLengthM).toBe(30);
    expect(rods(r, 'Pipa PVC AW')).toBe(10);
    expect(r.appliedAssumptionIds).toContain('POND_GAP_1M');
  });

  it('terlalu banyak untuk digambar: tetap dihitung dengan panjang deretnya', () => {
    const r = computePond({ lengthM: 6, widthM: 4, ponds: 41, routeLengthM: 10 });
    expect(r.layout).toBeNull();
    expect(r.mainLengthM).toBe(210);
  });

  it('denah yang digeser menentukan bahannya; anggapan letaknya gugur', () => {
    const start = computePond({ lengthM: 4, widthM: 4 }).layout!;
    const plan = {
      ...start,
      main: [
        { x: 0, y: 0 },
        { x: 0, y: -20 },
        { x: 10, y: -20 },
      ],
      channel: start.channel.map((p) => ({ x: p.x, y: p.y + 10 })),
    };
    const r = computePond({ lengthM: 4, widthM: 4, plan });
    // Turunan terpendek kini dari sumbernya: 8 m ke tepi kiri, 2 m ke bawah.
    expect(measurePondPlan(plan, { lengthM: 4, widthM: 4, depthM: 1 }).connectionTotalM).toBe(8.2);
    expect(r).toMatchObject({ arranged: true, mainLengthM: 30 });
    expect(rods(r, 'Pipa PVC AW')).toBe(10);
    expect(rods(r, 'Pipa PVC D')).toBe(4);
    expect(r.bom.find((l) => l.item === 'Elbow 90°')?.quantity).toBe(4);
    expect(r.appliedAssumptionIds).not.toContain('POND_INLET_ROUTE_10M');
    // Ukurannya dari debit, bukan dari letak.
    expect(r.inletSize).toBe(computePond({ lengthM: 4, widthM: 4 }).inletSize);
  });

  it('jumlah kolam di denah tidak cocok: denah awal yang dipakai', () => {
    const plan = computePond({ lengthM: 4, widthM: 4 }).layout!;
    expect(computePond({ lengthM: 4, widthM: 4, ponds: 2, plan }).arranged).toBe(false);
  });

  it('pipa yang melewati kolam tidak butuh turunan', () => {
    const start = computePond({ lengthM: 4, widthM: 4 }).layout!;
    const plan = {
      ...start,
      main: [
        { x: 0, y: 4 },
        { x: 20, y: 4 },
      ],
    };
    expect(measurePondPlan(plan, { lengthM: 4, widthM: 4, depthM: 1 }).connectionTotalM).toBe(0);
  });
});
