/** P42-58 — ubahan yang diketik setelah hitungannya ada mengubah kasusnya, bukan mengulang hasilnya. */
import { describe, expect, it } from 'vitest';
import type { Recommendation, RequirementState } from '@snouty/shared-types';
import { understood } from '../../understanding/testing/understood.js';
import { withCompleteness } from '../domain/completeness.js';
import { mergeRequirement, type FieldUpdate } from '../domain/context-merger.js';
import { emptyRequirementState } from '../domain/requirement-state.factory.js';
import { applyTechnicalFacts } from '../domain/technical.js';
import { tankChangeOf } from '../domain/tank-change.js';
import { optionalQuestionCard, runUnderstanding } from './message-pipeline.js';

const T0 = '2026-12-29T00:00:00.000Z';
const stated = (path: FieldUpdate['path'], value: unknown): FieldUpdate => ({
  path,
  value,
  source: 'user_stated',
});
const houseWith = (source: string): RequirementState =>
  withCompleteness(
    mergeRequirement(
      emptyRequirementState(T0),
      [
        stated('building.type', 'residential'),
        stated('building.floors', 2),
        stated('fixtures.bathrooms', 3),
        stated('water.source', source),
        stated('water.installationType', 'clean_water'),
      ],
      T0,
    ).state,
  );
const house = houseWith('rooftop_tank');

const turn = async (
  message: string,
  over: Parameters<typeof understood>[1] = {},
  state: RequirementState = house,
) => {
  const result = await runUnderstanding(null, {
    messageId: '01JBMESSAGE00000000000000AB',
    message,
    decision: {
      intent: 'REQUIREMENT_STATEMENT',
      confidence: 1,
      shouldExtract: true,
      mutatesState: true,
    },
    state,
    now: T0,
    understanding: understood(message, over),
  });
  return {
    ...result,
    said: result.events.map((e) => (e.type === 'token' ? e.text : '')).join(''),
    recalculates: result.events.some(
      (e) => e.type === 'card' && e.card.kind === 'cta' && e.card.auto === true,
    ),
  };
};
const standOf = (state: RequirementState) => state.assumptionOverrides?.['TANK_STAND_1M'];

describe('pertanyaan tambahan cukup sekali (uji tim 2026-12-30)', () => {
  const ids = (card: ReturnType<typeof optionalQuestionCard>) =>
    card?.kind === 'clarification' ? card.questions.map((q) => q.id) : [];
  const change = (path: FieldUpdate['path'], value: unknown) =>
    withCompleteness(mergeRequirement(house, [stated(path, value)], T0).state);

  it('sebelum ada hitungan ditanyakan; sesudahnya ubahan tidak menanyakannya lagi', () => {
    const more = change('fixtures.bathrooms', 4);
    expect(ids(optionalQuestionCard(more, 'id', null))).toContain('fixtures.basins');
    expect(optionalQuestionCard(more, 'id', house)).toBeNull();
  });

  it('hal yang baru muncul karena ubahannya tetap ditanyakan', () => {
    expect(ids(optionalQuestionCard(change('water.source', 'pump'), 'id', house))).toEqual([
      'water.wellDepthM',
    ]);
  });
});

describe('jumlah di kasus teknis ditambah atau dikurangi (uji situs 2026-12-30)', () => {
  const ponds = (n: number) =>
    applyTechnicalFacts(emptyRequirementState(T0), 'fish_pond', `${n} kolam lele 4 x 6 meter`)
      .state;
  const countAfter = (message: string, op: 'add' | 'remove' | null) => {
    const { state } = applyTechnicalFacts(ponds(3), 'fish_pond', message, { countChange: op });
    return state.useCase?.kind === 'technical'
      ? state.useCase.parameters['number_of_ponds']?.value
      : undefined;
  };

  it('tambah dan kurangi dihitung dari jumlah yang tercatat', () => {
    expect(countAfter('tambah 1 kolam lagi', 'add')).toBe(4);
    expect(countAfter('kurangi 1 kolam', 'remove')).toBe(2);
    expect(countAfter('kurangi 5 kolam', 'remove')).toBe(1);
  });

  it('hasil akhir yang disebut tetap nilai barunya', () => {
    expect(countAfter('tambah jadi 5 kolam', 'add')).toBe(5);
    expect(countAfter('5 kolam', null)).toBe(5);
  });

  it('setelah ada hasilnya, ubahan langsung dihitung ulang', async () => {
    const result = await runUnderstanding(null, {
      messageId: '01JBMESSAGE00000000000000AB',
      message: 'tambah 1 kolam lagi',
      decision: {
        intent: 'REQUIREMENT_STATEMENT',
        confidence: 1,
        shouldExtract: true,
        mutatesState: true,
      },
      state: ponds(3),
      now: T0,
      understanding: understood('tambah 1 kolam lagi', { mutationOp: 'add' }),
      solution: { stale: false, recommendation: {} as Recommendation },
    });
    expect(
      result.events.some((e) => e.type === 'card' && e.card.kind === 'cta' && e.card.auto === true),
    ).toBe(true);
    expect(result.events.map((e) => (e.type === 'token' ? e.text : '')).join('')).toContain(
      '4 kolam',
    );
  });
});

describe('toren yang dinaikkan atau dipindah', () => {
  it('tinggi yang ditetapkan menjadi dudukan di atas atap dan dihitung ulang', async () => {
    const r = await turn('naikin torennya jadi 3 meter', { caseChange: 'tank_set' });
    expect(standOf(r.nextState)).toBe(3);
    expect(r.changed).toBe(true);
    expect(r.recalculates).toBe(true);
    expect(r.said).toContain('jadi 3 m di atas atap (tadinya 1 m), kira-kira 10 m dari tanah');
  });

  it('"lagi" menambah dari dudukan sekarang; lebih tinggi dari atap dibaca dari tanah', () => {
    const at3 = { ...house, assumptionOverrides: { TANK_STAND_1M: 3 } };
    expect(tankChangeOf(at3, 'tank_raise', 'naikin 2 meter lagi')).toMatchObject({ standM: 5 });
    expect(tankChangeOf(at3, 'tank_lower', 'turunin 50 cm')).toMatchObject({ standM: 2.5 });
    expect(tankChangeOf(house, 'tank_set', 'torennya jadi 10 meter')).toMatchObject({ standM: 3 });
    expect(tankChangeOf(house, 'tank_raise', 'naikin 40 meter lagi')).toMatchObject({
      kind: 'out_of_range',
    });
    expect(tankChangeOf(house, 'tank_set', 'torennya jadi 1 meter')).toMatchObject({
      kind: 'same',
    });
  });

  it('lantai yang disebut dijawab menurut bangunannya, tanpa mengubah angka', async () => {
    const roof = await turn('torennya pindahin ke lantai 3', { caseChange: 'tank_floor' });
    expect(roof.said).toContain('Lantai 3 di bangunan ini adalah dak atapnya');
    expect(standOf(roof.nextState)).toBeUndefined();
    expect(roof.nextState.building.floors.value).toBe(2);
    const inside = await turn('torennya di lantai 2 aja', { caseChange: 'tank_floor' });
    expect(inside.said).toContain('perlu pompa pendorong');
    const above = await turn('toren naikin ke lantai 5', { caseChange: 'tank_floor' });
    expect(above.said).toContain('belum ada lantai 5');
  });

  it('pengandaian dijawab simulasi tanpa mengubah kasusnya', async () => {
    const ok = await turn('kalau toren dinaikin 5 meter gimana?', { caseChange: 'tank_what_if' });
    expect(ok.said).toMatch(
      /^Kalau torennya 5 m di atas atap, titik air tertinggi dapat 0,\d+ bar/,
    );
    expect(ok.said).toContain('cukup tanpa pompa pendorong');
    expect(standOf(ok.nextState)).toBeUndefined();
    expect(ok.recalculates).toBe(false);
    const low = await turn('kalau dudukannya cuma 1,5 meter?', { caseChange: 'tank_what_if' });
    expect(low.said).toContain('masih kurang');
    const floor = await turn('kalau torennya di lantai 3?', { caseChange: 'tank_what_if' });
    expect(floor.said).toContain('dak atapnya');
    expect(floor.nextState.building.floors.value).toBe(2);
    expect(tankChangeOf(house, 'tank_what_if', 'kalau toren ditinggiin gimana?')).toBeNull();
  });

  it('tanpa angka ditanya; pertanyaan dan rumah tanpa toren atap tidak diubah', async () => {
    expect((await turn('naikin torennya', { caseChange: 'tank_set' })).said).toContain(
      'berapa meter',
    );
    expect(standOf((await turn('kalau toren dinaikin 3 meter gimana?')).nextState)).toBeUndefined();
    expect(tankChangeOf(houseWith('municipal'), 'tank_set', 'toren 3 meter')).toBeNull();
  });
});

describe('jenis pekerjaan yang diubah', () => {
  it('"ganti pipanya sebagian" mengubah pekerjaannya dan menanyakan pipa lamanya', async () => {
    const r = await turn('ganti pipa nya sebagian yang sambungannyaa', {
      caseChange: 'replace_partial',
    });
    expect(r.nextState.water.workType?.value).toBe('replace_partial');
    expect(r.changed).toBe(true);
    expect(JSON.stringify(r.events)).toContain('water.existingMainSize');
  });

  it('kalimatnya yang mirip permintaan menghitung tetap menanyakan pipa lamanya dulu', async () => {
    const r = await turn('ganti sebagian aja pipanya', {
      caseChange: 'replace_partial',
      computeRequest: 'compute',
    });
    expect(r.nextState.water.existingMainSize?.value ?? null).toBeNull();
    expect(r.recalculates).toBe(false);
  });
});

describe('bahan yang dipilih untuk rumah', () => {
  it('dijawab terus terang bahwa hitungannya tetap PVC, dengan jalan ke tim teknis', async () => {
    const r = await turn('pakai hdpe aja', { chosenMaterial: 'hdpe', intent: 'advice_request' });
    expect(r.said).toContain('saya hitung dengan PVC');
    expect(r.said).not.toContain('tidak ditentukan dari jumlah lantai');
    expect(r.changed).toBe(false);
    expect(JSON.stringify(r.events)).toContain('CONTACT_TECHNICAL');
  });
});

describe('titik air tambahan pada pipa lama', () => {
  it('tidak ikut menaikkan jumlah titik air rumah', async () => {
    const r = await turn('mau tambah 2 titik air di rumah yang sudah ada', { mutationOp: 'add' });
    expect(r.nextState.water.addedOutlets?.value).toBe(2);
    expect(r.nextState.fixtures.outletCount.value).toBeNull();
  });
});
