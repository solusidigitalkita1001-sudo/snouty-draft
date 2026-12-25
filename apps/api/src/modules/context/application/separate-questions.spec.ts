/** Beberapa pertanyaan dalam satu pesan dijawab semua; cerita kebutuhan tetap utuh (P42-31). */
import { describe, expect, it } from 'vitest';
import { understandingOf } from '../../understanding/application/message-understanding.js';
import { separateQuestions } from './separate-questions.js';
import { suggestedQuestions } from './topic-suggestions.js';

const HISTORY = 'milestone pralon itu apa aja si ?';
const REASON = 'tolong buktiin kenapa gw harus pake pralon';
const understand = async (part: string) => {
  if (part === HISTORY)
    return understandingOf(part, { intent: 'company_question', companyTopic: 'history' });
  if (part === REASON) return understandingOf(part, { knowledgeTopics: ['alasan pilih pralon'] });
  if (part === 'halo.') return understandingOf(part, { intent: 'greeting' });
  return understandingOf(part);
};

describe('separateQuestions', () => {
  it('dua pertanyaan yang masing-masing punya jawaban dipisah', async () => {
    const questions = await separateQuestions(`halo. ${HISTORY} ${REASON}`, understand);
    expect(questions?.map((q) => q.kind)).toEqual(['company', 'knowledge']);
  });

  it('satu potongan tak terbaca, satu pertanyaan, atau data bangunan → pesan tetap utuh', async () => {
    expect(await separateQuestions(`${HISTORY} hmm gitu ya`, understand)).toBeNull();
    expect(await separateQuestions(HISTORY, understand)).toBeNull();
    expect(await separateQuestions('rumah 2 lantai. kamar mandinya 3.', understand)).toBeNull();
  });
});

describe('suggestedQuestions', () => {
  const ranked = (...entries: [string, number][]) =>
    understandingOf('x', {
      topicRanking: entries.map(([label, score]) => ({ label, score, example: '' })),
    });

  it('menawarkan pokok terdekat sebagai pertanyaan, sesuai bahasa', () => {
    const u = ranked(['tekanan rendah', 0.73], ['wc mampet', 0.68], ['sni', 0.4]);
    expect(suggestedQuestions(u)).toEqual([
      'Kenapa air di keran kecil?',
      'Kenapa WC sering mampet?',
    ]);
    expect(suggestedQuestions(u, 'en')[0]).toBe('Why is the water flow at my tap weak?');
  });

  it('yang termirip bukan topik apa pun → tidak menawarkan', () => {
    expect(suggestedQuestions(ranked(['none', 0.8], ['sni', 0.7]))).toEqual([]);
  });
});
