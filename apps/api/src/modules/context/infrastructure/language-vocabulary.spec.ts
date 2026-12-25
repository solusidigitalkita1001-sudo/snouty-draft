/** Kosakata dua bahasa dari fakta menentukan bahasa kalimat pendek; ragu bila ada lawannya. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { languageByVocabulary } from './language-vocabulary.js';

const cases = JSON.parse(
  readFileSync(join(process.cwd(), 'evals', 'reply-language-cases.json'), 'utf8'),
) as { id: string[]; en: string[] };

describe('languageByVocabulary', () => {
  it('kalimat pendek yang salah dikenali pengenal umum', () => {
    expect(languageByVocabulary('my drain smells bad')).toBe('en');
    expect(languageByVocabulary('bisa pake pipa bekas proyek ga')).toBe('id');
    expect(languageByVocabulary('ventilasi pipa toilet wajib ga')).toBe('id');
  });

  it('kata tunggal atau bukti yang bertentangan tidak memutuskan', () => {
    expect(languageByVocabulary('ok')).toBeNull();
    expect(languageByVocabulary('')).toBeNull();
  });

  it.each([
    ['id', cases.id],
    ['en', cases.en],
  ] as const)('tidak pernah salah bahasa pada kalimat berlabel %s', (label, sentences) => {
    const wrong = sentences.filter((s) => ![label, null].includes(languageByVocabulary(s)));
    expect(wrong).toEqual([]);
  });
});
