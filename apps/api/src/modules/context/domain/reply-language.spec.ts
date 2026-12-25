/** P25-01 — bahasa balasan mengikuti kalimat pengguna, bukan tombol bahasa. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EntityLexicon } from '../../understanding/domain/vocabulary.js';
import {
  findDataDir,
  loadUnderstandingData,
} from '../../understanding/infrastructure/catalog-files.js';
import { replyLanguageOf as detect } from './reply-language.js';

// Kosakata entitas yang sama dengan produksi: nama produk/merek disisihkan sebelum bahasa dikenali.
const lexicon = new EntityLexicon(loadUnderstandingData(findDataDir()!).vocabulary);
const replyLanguageOf = (text: string) => detect(text, (t) => lexicon.withoutNames(t));

const CASES = JSON.parse(
  readFileSync(new URL('../../../../evals/reply-language-cases.json', import.meta.url), 'utf8'),
) as { id: string[]; en: string[]; neutral: string[] };

describe('replyLanguageOf', () => {
  it.each(['wkwk', 'hmm'])('%s tanpa huruf hidup tidak memutuskan bahasa', (text) => {
    expect(replyLanguageOf(text)).toBeNull();
  });

  it.each([
    ...CASES.id.map((text) => [text, 'id'] as const),
    ...CASES.en.map((text) => [text, 'en'] as const),
  ])('%s → never answered in the other language', (text, language) => {
    const detected = replyLanguageOf(text);
    expect(detected === null || detected === language).toBe(true);
  });

  // 90 %: franc boleh membatalkan tinyld (kalimat panjang bercampur istilah); yang dibatalkan tetap di
  // bahasa percakapan — salah bahasa lebih buruk daripada tidak berpindah.
  it('decides at least 90% of the labeled sentences (the rest keep the conversation language)', () => {
    const labeled = [...CASES.id, ...CASES.en];
    const decided = labeled.filter((text) => replyLanguageOf(text) !== null).length;
    expect(decided / labeled.length).toBeGreaterThanOrEqual(0.9);
  });

  it('the owner report: a short branded Indonesian question is not read as English', () => {
    expect(replyLanguageOf('pralon itu apa?')).toBe('id');
    expect(replyLanguageOf('what is pralon?')).toBe('en');
  });

  it('mixed messages: product names, sizes and English fitting names do not make it English', () => {
    expect(replyLanguageOf('elbow pvc 3 inch ada?')).not.toBe('en');
    expect(replyLanguageOf('tee pvc 2 inch ready?')).not.toBe('id');
  });

  // Produksi 2026-11-02: dijawab dalam bahasa Inggris, padahal penanya menulis Indonesia.
  it('English loanwords in Indonesian trade talk ("ready stok") do not make it English', () => {
    expect(replyLanguageOf('ready stok pvc aw 4 inci ga? butuh 300 batang')).toBe('id');
    expect(replyLanguageOf('order pipa aw 4 inci dong, 300 batang')).not.toBe('en');
  });

  // Produksi 2026-11-04: "ready stock ngga di jakarta?" dijawab bahasa Inggris di percakapan
  // Indonesia. Kalimat sependek itu tidak lagi dibalikkan ke Inggris ketika franc tegas Indonesia.
  it('a short trade question with loanwords up front is never answered in English', () => {
    expect(replyLanguageOf('ready stock ngga di jakarta?')).not.toBe('en');
    expect(replyLanguageOf('stock ready di bandung ngga ya?')).not.toBe('en');
    expect(replyLanguageOf('ready stock di bandung ada?')).not.toBe('en');
    // Yang MEMANG Inggris dan pendek tidak pernah dibaca Indonesia.
    expect(replyLanguageOf('any stock in jakarta?')).toBe('en');
    expect(replyLanguageOf('what can you do?')).not.toBe('id');
    expect(replyLanguageOf('how do you join pipe?')).toBe('en');
  });

  it('leaves messages without language signal undecided', () => {
    expect(replyLanguageOf('ok')).toBeNull();
    expect(replyLanguageOf('4"')).toBeNull();
    expect(replyLanguageOf('   ')).toBeNull();
  });
});
