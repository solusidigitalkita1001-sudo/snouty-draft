/**
 * "Maksudnya yang ini?" — pokok bahasan terdekat saat pertanyaannya mendekati tetapi tidak cukup
 * yakin untuk dijawab (P42-29). Menebak menghasilkan jawaban liar, dan "belum punya acuan" membuat
 * buntu padahal pokok yang benar hampir selalu ada di tiga teratas (91–98 % pada data uji).
 */
import type { MessageUnderstanding } from '../../understanding/application/message-understanding.js';
import { NONE_LABEL } from '../../understanding/domain/labels.js';
import { DEFAULT_LOCALE, type Locale } from '@snouty/shared-types';
import { knowledgeFacts } from '../infrastructure/knowledge-facts.js';

/** Di bawah ini kemiripan hanya karena sama-sama kalimat tentang pipa. */
const MIN_SCORE = 0.6;
const MAX_SUGGESTIONS = 3;

export function suggestedQuestions(
  u: MessageUnderstanding,
  locale: Locale = DEFAULT_LOCALE,
): readonly string[] {
  const ranked = u.topicRanking ?? [];
  // Yang paling mirip justru contoh "bukan urusan topik": tidak ada pokok yang pantas ditawarkan.
  if (ranked[0]?.label === NONE_LABEL) return [];
  return ranked
    .filter((r) => r.score >= MIN_SCORE)
    .flatMap((r) => {
      const fact = knowledgeFacts().find((f) => f.topic === r.label && f.question !== undefined);
      const question = locale === 'en' ? fact?.questionEn : fact?.question;
      return question === undefined ? [] : [question];
    })
    .slice(0, MAX_SUGGESTIONS);
}
