/**
 * Bahasa sebuah kalimat pendek dari kosakata jawaban SNOUTY sendiri (P42-32). Setiap fakta sudah
 * tertulis dalam dua bahasa, jadi kata yang hanya muncul di satu sisi adalah bukti yang lebih kuat
 * daripada n-gram: "my drain smells bad" terbaca Indonesia dan "bisa pake pipa bekas proyek ga"
 * terbaca Inggris oleh pengenal umum (uji 2026-12-25).
 */
import type { Locale } from '@snouty/shared-types';
import { knowledgeFacts } from './knowledge-facts.js';

/**
 * Satu kata bisa kebetulan pungutan ("wait", "order"), jadi butuh dua yang searah dan dua kali lipat
 * lawannya: "toilet" di "ventilasi pipa toilet wajib ga" tidak menjadikannya Inggris.
 */
const MIN_WORDS = 2;
const outweighs = (votes: number, against: number): boolean =>
  votes >= MIN_WORDS && votes >= 2 * against;

let cached: ReadonlyMap<string, Locale> | null = null;

export function languageByVocabulary(text: string): Locale | null {
  cached ??= exclusiveWords();
  const votes = { id: 0, en: 0 };
  for (const word of new Set(wordsOf(text))) {
    const language = cached.get(word);
    if (language !== undefined) votes[language] += 1;
  }
  if (outweighs(votes.id, votes.en)) return 'id';
  if (outweighs(votes.en, votes.id)) return 'en';
  return null;
}

/** Sekali dua kali terkutip di teks bahasa lain ("pipa" di satu fakta Inggris) belum jadi kata bahasa itu. */
const DOMINANCE = 10;

function exclusiveWords(): ReadonlyMap<string, Locale> {
  const facts = knowledgeFacts();
  const id = wordCounts(facts.map((f) => `${f.text} ${f.question ?? ''}`));
  const en = wordCounts(facts.map((f) => `${f.textEn} ${f.questionEn ?? ''}`));
  const dominant = (own: ReadonlyMap<string, number>, other: ReadonlyMap<string, number>) =>
    [...own].filter(([word, n]) => n >= DOMINANCE * (other.get(word) ?? 0)).map(([word]) => word);
  return new Map<string, Locale>([
    ...dominant(id, en).map((w) => [w, 'id'] as const),
    ...dominant(en, id).map((w) => [w, 'en'] as const),
  ]);
}

/** Kata → banyaknya teks yang memuatnya. */
function wordCounts(texts: readonly string[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const text of texts)
    for (const word of new Set(wordsOf(text))) counts.set(word, (counts.get(word) ?? 0) + 1);
  return counts;
}

const wordsOf = (text: string): string[] => text.toLowerCase().match(/\p{L}{2,}/gu) ?? [];
