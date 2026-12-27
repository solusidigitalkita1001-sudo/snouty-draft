/** P42-46 — hasil yang dihitung berbahasa Indonesia dibaca dalam bahasa Inggris, angkanya sama. */
import { describe, expect, it, vi } from 'vitest';
import type { Recommendation } from '@snouty/shared-types';
import { emptyRequirementState } from '../../context/domain/requirement-state.factory.js';
import { applyTechnicalFacts } from '../../context/domain/technical.js';
import { replyLanguageOf } from '../../context/domain/reply-language.js';
import { languageByVocabulary } from '../../context/infrastructure/language-vocabulary.js';
import { AnalysisService } from './analysis.service.js';
import { SolutionLanguage } from './solution-language.js';

const T0 = '2026-12-27T00:00:00.000Z';
const STATE = applyTechnicalFacts(
  emptyRequirementState(T0),
  'pump_transfer',
  'mau pompa air dari sungai, debit 2 l/s, jarak 150 m, beda tinggi 10 m, pipa hdpe',
).state;
const languageOf = (text: string) => languageByVocabulary(text) ?? replyLanguageOf(text);

async function computed() {
  const save = vi.fn(async (_r: Recommendation) => undefined);
  const markSolutionReady = vi.fn(async () => undefined);
  const service = new AnalysisService(
    { findVersionById: async () => null } as never,
    { save } as never,
    { markSolutionReady } as never,
    null,
    {
      activeVersion: async () => ({ id: 'V'.repeat(26), label: 'erp-uji' }) as never,
      listProducts: async () => ({ items: [], nextCursor: null }),
      candidatesFor: async () => [],
    },
  );
  await service.run('C'.repeat(26), 'S'.repeat(26), STATE, [], T0);
  return { service, save, markSolutionReady, stored: save.mock.calls[0]![0] };
}

describe('hasil hitungan di bahasa lain', () => {
  it('judul dan nama jalurnya Inggris, ukuran dan idnya tetap, tidak ada yang disimpan', async () => {
    const { service, save, markSolutionReady, stored } = await computed();
    expect(languageOf(`${stored.headline} ${stored.body}`)).toBe('id');
    const compute = vi.fn((r: Recommendation, state: typeof STATE, locale: 'id' | 'en') =>
      service.rewordedIn(r, state, [], locale),
    );
    const language = new SolutionLanguage(async () => STATE, compute, languageOf);

    const english = await language.inLanguage(stored, 'en');
    expect(english.headline).toMatch(/pump/);
    expect(english.headline).not.toMatch(/sejauh|pompa/);
    expect(languageOf(`${english.headline} ${english.body}`)).toBe('en');
    expect(english.id).toBe(stored.id);
    expect(english.systemLines[0]!.size).toBe(stored.systemLines[0]!.size);
    expect(save).toHaveBeenCalledOnce();
    expect(markSolutionReady).toHaveBeenCalledOnce();

    await language.inLanguage(stored, 'en');
    expect(compute).toHaveBeenCalledOnce();
    expect(await language.inLanguage(stored, 'id')).toBe(stored);
    expect(compute).toHaveBeenCalledOnce();
  });

  it('angka yang berbeda atau hitungan yang gagal: yang tersimpan yang dipakai', async () => {
    const { stored } = await computed();
    const changed = {
      ...stored,
      systemLines: stored.systemLines.map((l) => ({ ...l, size: '999 mm' })),
    };
    const other = new SolutionLanguage(
      async () => STATE,
      async () => changed,
      () => 'id',
    );
    expect(await other.inLanguage(stored, 'en')).toBe(stored);
    const failing = new SolutionLanguage(
      async () => STATE,
      () => Promise.reject(new Error('katalog')),
      () => 'id',
    );
    expect(await failing.inLanguage(stored, 'en')).toBe(stored);
  });
});
