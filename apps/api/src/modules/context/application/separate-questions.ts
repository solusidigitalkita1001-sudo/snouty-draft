/**
 * Satu pesan, beberapa pertanyaan (P42-31): "milestone pralon apa aja? buktiin kenapa gw harus pakai
 * pralon" dulu hanya dijawab pertanyaan keduanya (laporan pemilik 2026-12-25). Dipisah dari tanda
 * bacanya, dan hanya bila SETIAP potongan punya jawabannya sendiri; selain itu pesannya tetap utuh,
 * karena cerita kebutuhan juga sering terdiri dari beberapa kalimat.
 */
import type { MessageUnderstanding } from '../../understanding/application/message-understanding.js';
import { extractionToUpdates } from './extraction-to-updates.js';
import { answersFromKnowledge } from './intent-router.js';
import { socialKind } from '../domain/social.js';

const MAX_QUESTIONS = 3;

export interface SeparateQuestion {
  readonly understanding: MessageUnderstanding;
  readonly kind: 'company' | 'knowledge';
}

export async function separateQuestions(
  text: string,
  understand: (part: string) => Promise<MessageUnderstanding>,
): Promise<readonly SeparateQuestion[] | null> {
  const parts = text.split(/(?<=[?!.\n])\s+/).filter((part) => /\p{L}/u.test(part));
  if (parts.length < 2 || parts.length > MAX_QUESTIONS + 1) return null;
  if (extractionToUpdates({}, text).length > 0) return null;
  const questions: SeparateQuestion[] = [];
  for (const part of parts) {
    const understanding = await understand(part);
    if (socialKind(understanding) !== null || understanding.intent?.label === 'greeting') continue;
    const kind = answerableAlone(understanding);
    if (kind === null) return null;
    questions.push({ understanding, kind });
  }
  const subjects = new Set(questions.map(subjectOf));
  return questions.length >= 2 && subjects.size === questions.length ? questions : null;
}

function answerableAlone(u: MessageUnderstanding): SeparateQuestion['kind'] | null {
  if (u.mentionsCompetitor) return null;
  if (u.intent?.label === 'company_question' && u.companyTopic !== null) return 'company';
  return answersFromKnowledge(u) ? 'knowledge' : null;
}

const subjectOf = ({ understanding: u, kind }: SeparateQuestion): string =>
  kind === 'company' ? `company:${u.companyTopic}` : `topic:${u.knowledgeTopics[0]}`;
