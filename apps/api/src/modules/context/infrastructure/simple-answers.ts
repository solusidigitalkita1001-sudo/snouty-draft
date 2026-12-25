/**
 * Penjelasan versi gampang sebagai DATA (`data/knowledge/simple-answers.json`), dipakai ketika
 * pengguna bilang tidak paham sesudah sebuah jawaban. Audit live 2026-12-25: "ga paham, jelasin yang
 * gampang dong" hanya ditanya balik bagian mana yang membingungkan.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Locale } from '@snouty/shared-types';
import { z } from 'zod';
import type { MessageUnderstanding } from '../../understanding/application/message-understanding.js';
import { KNOWLEDGE_TOPICS } from '../../understanding/domain/labels.js';
import { findDataDir } from '../../understanding/infrastructure/catalog-files.js';

const SimpleAnswerSchema = z
  .object({
    topics: z.array(z.enum(KNOWLEDGE_TOPICS)).min(1).optional(),
    /** Keluarga yang disebut pertanyaannya, persis: "bedanya pvc aw sama d?" bukan "pvc aw itu apa?". */
    families: z.array(z.string().min(1)).min(1).optional(),
    text: z.string().min(1),
    textEn: z.string().min(1),
    /** Fakta yang disederhanakan; entri ini tidak boleh membawa klaim yang tidak ada di sana. */
    source: z.string().min(1),
  })
  .strict()
  .refine((a) => a.topics !== undefined || a.families !== undefined, {
    message: 'entri harus punya topik atau keluarga produk',
  });

const FileSchema = z.object({
  $comment: z.string().optional(),
  answers: z.array(SimpleAnswerSchema),
});

let cached: readonly z.infer<typeof SimpleAnswerSchema>[] | null = null;

function simpleAnswers(): readonly z.infer<typeof SimpleAnswerSchema>[] {
  if (cached !== null) return cached;
  const understanding = findDataDir();
  const file = understanding
    ? join(dirname(understanding), 'knowledge', 'simple-answers.json')
    : null;
  cached =
    file !== null && existsSync(file)
      ? FileSchema.parse(JSON.parse(readFileSync(file, 'utf8'))).answers
      : [];
  return cached;
}

/** Versi gampang untuk pertanyaan yang baru dijawab; `null` bila pokok bahasannya belum punya. */
export function simpleAnswerFor(question: MessageUnderstanding, locale: Locale): string | null {
  const answers = simpleAnswers();
  // Topik terdekat lebih dulu; keluarga yang disebut hanya bila tidak ada topik yang cocok.
  const byTopic = question.knowledgeTopics
    .map((topic) =>
      answers.find((a) => (a.topics as readonly string[] | undefined)?.includes(topic)),
    )
    .find((a) => a !== undefined);
  const match =
    byTopic ??
    answers.find(
      (a) =>
        a.families?.length === question.families.length &&
        a.families.every((f) => question.families.includes(f)),
    );
  if (match === undefined) return null;
  return locale === 'en' ? match.textEn : match.text;
}
