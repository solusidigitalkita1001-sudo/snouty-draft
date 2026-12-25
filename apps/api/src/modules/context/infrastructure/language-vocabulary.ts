/**
 * Bahasa sebuah kalimat pendek dari kosakata jawaban SNOUTY sendiri (P42-32). Setiap fakta sudah
 * tertulis dalam dua bahasa, jadi kata yang hanya muncul di satu sisi adalah bukti yang lebih kuat
 * daripada n-gram: "my drain smells bad" terbaca Indonesia dan "bisa pake pipa bekas proyek ga"
 * terbaca Inggris oleh pengenal umum (uji 2026-12-25).
 */
import type { Locale } from '@snouty/shared-types';
import { knowledgeFacts } from './knowledge-facts.js';

/** Satu kata bisa kebetulan pungutan ("wait", "order"); dua yang searah tanpa lawan tidak. */
const MIN_WORDS = 2;

let cached: ReadonlyMap<string, Locale> | null = null;

export function languageByVocabulary(text: string): Locale | null {
  cached ??= exclusiveWords();
  const votes = { id: 0, en: 0 };
  for (const word of new Set(wordsOf(text))) {
    const language = cached.get(word);
    if (language !== undefined) votes[language] += 1;
  }
  if (votes.en === 0 && votes.id >= MIN_WORDS) return 'id';
  if (votes.id === 0 && votes.en >= MIN_WORDS) return 'en';
  return null;
}

function exclusiveWords(): ReadonlyMap<string, Locale> {
  const facts = knowledgeFacts();
  const id = new Set(facts.flatMap((f) => wordsOf(`${f.text} ${f.question ?? ''}`)));
  const en = new Set(facts.flatMap((f) => wordsOf(`${f.textEn} ${f.questionEn ?? ''}`)));
  return new Map<string, Locale>([
    ...[...id].filter((w) => !en.has(w)).map((w) => [w, 'id'] as const),
    ...[...en].filter((w) => !id.has(w)).map((w) => [w, 'en'] as const),
  ]);
}

const wordsOf = (text: string): string[] => text.toLowerCase().match(/\p{L}{2,}/gu) ?? [];
