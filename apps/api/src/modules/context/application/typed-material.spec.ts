/** P42-45 — bahan pipa yang diketik di kasus teknis tercatat; yang hanya ditanyakan tidak. */
import { describe, expect, it } from 'vitest';
import type { RequirementState } from '@snouty/shared-types';
import { understood } from '../../understanding/testing/understood.js';
import { emptyRequirementState } from '../domain/requirement-state.factory.js';
import { applyTechnicalFacts } from '../domain/technical.js';
import { runUnderstanding } from './message-pipeline.js';

const T0 = '2026-12-27T00:00:00.000Z';
const livestock = applyTechnicalFacts(
  emptyRequirementState(T0),
  'livestock_water',
  'air minum ternak, debit 900 liter per jam, jarak dari sumur 100 m, beda tinggi 4 m',
).state;

const turn = async (
  message: string,
  over: Parameters<typeof understood>[1] = {},
  state: RequirementState = livestock,
) =>
  runUnderstanding(null, {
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
const materialOf = (state: RequirementState) =>
  state.useCase?.kind === 'technical' ? state.useCase.parameters['material']?.value : undefined;

describe('bahan pipa yang diketik', () => {
  it('kalimat yang memilih bahan tercatat dan tidak ditanya lagi', async () => {
    const { nextState, events } = await turn('pakai hdpe aja', { chosenMaterial: 'hdpe' });
    expect(materialOf(nextState)).toBe('HDPE');
    const said = JSON.stringify(events);
    expect(said).toContain('bahan pipa HDPE');
    expect(said).not.toContain('Ada preferensi bahan pipa?');
  });

  it('kelas PVC tercatat sebagai PVC', async () => {
    const { nextState } = await turn('oke pake pvc aw', { chosenMaterial: 'pvc aw' });
    expect(materialOf(nextState)).toBe('PVC (uPVC)');
  });

  it('label pilihan dan nama bahannya saja diterima selagi bahannya ditanya', async () => {
    expect(materialOf((await turn('PVC (uPVC)')).nextState)).toBe('PVC (uPVC)');
    expect(materialOf((await turn('hdpe')).nextState)).toBe('HDPE');
  });

  it('bahan yang hanya ditanyakan tidak dicatat', async () => {
    for (const message of ['bisa pakai hdpe ngga', 'hdpe?', 'jelasin pvc']) {
      expect(materialOf((await turn(message)).nextState), message).toBeUndefined();
    }
  });

  it('pilihan baru mengganti yang lama; nama saja tidak, karena bahannya sudah tidak ditanya', async () => {
    const chosen = (await turn('pakai pvc', { chosenMaterial: 'pvc' })).nextState;
    expect(materialOf((await turn('hdpe', {}, chosen)).nextState)).toBe('PVC (uPVC)');
    const switched = await turn('ganti ke hdpe aja', { chosenMaterial: 'hdpe' }, chosen);
    expect(materialOf(switched.nextState)).toBe('HDPE');
    expect(switched.changed).toBe(true);
    // Mengganti pilihan bukan renovasi: hitungannya langsung bisa dibuat lagi.
    expect(JSON.stringify(switched.events)).not.toContain('work_type');
    expect(JSON.stringify(switched.events)).toContain('ANALYZE');
  });

  it('"ganti" sebelum ada bahan yang dipilih tetap isyarat renovasi', async () => {
    const { events } = await turn('mau ganti pakai hdpe', { chosenMaterial: 'hdpe' });
    expect(JSON.stringify(events)).toContain('work_type');
  });

  it('ikut tercatat di giliran pertama yang membuka kasusnya', async () => {
    const { nextState } = await turn(
      'mau pompa air dari sungai, debit 2 l/s, jarak 150 m, beda tinggi 10 m, pakai hdpe',
      { useCase: 'pump_transfer', chosenMaterial: 'hdpe' },
      emptyRequirementState(T0),
    );
    expect(materialOf(nextState)).toBe('HDPE');
  });
});
