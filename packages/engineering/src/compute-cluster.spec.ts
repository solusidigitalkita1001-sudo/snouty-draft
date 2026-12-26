/**
 * Jaringan cluster (laporan pemilik 2026-12-26): 12 rumah dulu dihitung dengan pipa utama 1/2" 16 m
 * tanpa sambungan ke rumah satu pun.
 */
import { describe, expect, it } from 'vitest';
import { computeNetwork } from './compute-network.js';
import { networkSchematic } from './schematic-flow.js';
import { clusterMainLengthM, defaultSitePlan, measureSitePlan } from './site-plan.js';

const twelve = { connections: 12, routeLengthM: 16, staticHeadM: 4, residualPressureBar: 2 };

describe('computeNetwork — cluster', () => {
  it('12 rumah: debit bersamaan, pipa utama melewati semua rumah, sambungan tiap rumah', () => {
    const r = computeNetwork(twelve);
    expect(r.peakFlowLs).toBe(2.47);
    expect(r.recommendedSize).toBe('1½"');
    expect(r.cluster).toMatchObject({
      mainLengthM: 52,
      connectionTotalM: 60,
      arranged: false,
      connection: { size: '1"', count: 12 },
      counts: { tees: 12, connectionElbows: 12, houseValves: 12 },
    });
  });

  it('satu angka head: pompa, tekanan kerja, dan head total dari jalur kritis yang sama', () => {
    const r = computeNetwork(twelve);
    expect(r.pumpDuty!.headM).toBe(r.totalDynamicHeadM);
    expect(r.traces.filter((t) => t.ruleId === 'ENG-714')).toHaveLength(1);
    expect(r.traces.some((t) => t.ruleId === 'ENG-204')).toBe(false);
  });

  it('kamar mandi tiap rumah menaikkan debitnya', () => {
    const two = computeNetwork({ ...twelve, bathroomsPerConnection: 2 });
    expect(two.peakFlowLs).toBeGreaterThan(computeNetwork(twelve).peakFlowLs);
    expect(two.appliedAssumptionIds).not.toContain('CLUSTER_BATHROOMS_PER_HOUSE_1');
  });

  it('debit tidak pernah turun saat rumahnya bertambah', () => {
    const flows = [1, 5, 14, 15, 28, 29, 100, 400, 430, 1000, 5000].map(
      (connections) => computeNetwork({ ...twelve, connections, routeLengthM: 20_000 }).peakFlowLs,
    );
    expect(flows).toEqual([...flows].sort((a, b) => a - b));
  });

  it('denah yang digeser menentukan panjang, belokan, dan ukurannya; asumsi kavling tidak dipakai', () => {
    const houses = Array.from({ length: 12 }, (_, i) => ({ x: 10 + i * 10, y: 8 }));
    const r = computeNetwork({
      ...twelve,
      plan: {
        main: [
          { x: 0, y: 0 },
          { x: 140, y: 0 },
          { x: 140, y: 60 },
        ],
        houses,
      },
    });
    expect(r.cluster).toMatchObject({
      arranged: true,
      mainLengthM: 200,
      connectionTotalM: 96,
      counts: { mainElbows: 1 },
    });
    expect(r.appliedAssumptionIds).not.toContain('CLUSTER_LOT_WIDTH_6M');
  });

  it('denah dengan jumlah rumah lain diabaikan', () => {
    const plan = {
      main: [
        { x: 0, y: 0 },
        { x: 500, y: 0 },
      ],
      houses: [{ x: 1, y: 1 }],
    };
    expect(computeNetwork({ ...twelve, plan }).cluster!.arranged).toBe(false);
  });

  it('skema membawa denahnya sampai 200 rumah, dan sumber air yang disebut', () => {
    const draw = (connections: number) =>
      networkSchematic(
        { routeLengthM: 2000, family: 'PVC AW', source: 'PDAM' },
        computeNetwork({ ...twelve, connections, routeLengthM: 2000 }),
        'x',
        'id',
      );
    expect(draw(200).plan!.houses).toHaveLength(200);
    expect(draw(200).nodes[0]!.title).toBe('PDAM');
    expect(draw(201).plan).toBeUndefined();
    expect(draw(201).links).toHaveLength(draw(201).nodes.length - 1);
  });
});

describe('denah awal', () => {
  it.each([
    [1, 20],
    [12, 16],
    [13, 100],
    [50, 400],
    [120, 600],
    [200, 5000],
  ])(
    '%i rumah, %i m: panjang di gambar sama dengan panjang yang dihitung',
    (connections, stated) => {
      const input = { connections, statedLengthM: stated, lotWidthM: 6, serviceLengthM: 5 };
      const layout = defaultSitePlan(input);
      const measure = measureSitePlan(layout);
      expect(layout.houses).toHaveLength(connections);
      expect(measure.mainLengthM).toBe(clusterMainLengthM(input));
      expect(measure.longestConnectionM).toBe(5);
      expect(new Set(layout.houses.map((h) => `${h.x},${h.y}`)).size).toBe(connections);
    },
  );

  it('panjang yang disebut dipakai apa adanya bila cukup melewati semua rumah', () => {
    const at = (statedLengthM: number) =>
      clusterMainLengthM({ connections: 12, statedLengthM, lotWidthM: 6 });
    expect([at(16), at(30), at(36), at(120)]).toEqual([52, 36, 36, 120]);
  });
});
