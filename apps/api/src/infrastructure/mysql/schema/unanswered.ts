import { sql } from 'drizzle-orm';
import { char, check, date, index, mysqlTable, varchar } from 'drizzle-orm/mysql-core';

/**
 * Kalimat yang tidak terjawab (P41-01, keputusan pemilik 2026-12-11; docs/PRIVACY.md §5).
 *
 * Yang membuat tabel ini boleh ada adalah apa yang TIDAK dimilikinya: tidak ada id pengguna, id
 * percakapan, sesi tamu, IP, maupun stempel waktu. Waktunya berpresisi hari, dan `id`-nya pun
 * dibangkitkan dari awal hari itu — ULID biasa membawa milidetik pembuatannya, yang cukup untuk
 * mencocokkan sebuah baris dengan `messages.created_at` dan menemukan orangnya.
 *
 * Masa simpannya sembilan puluh hari; penghapusnya `UnansweredService.maintain`.
 */
export const unansweredSentences = mysqlTable(
  'unanswered_sentences',
  {
    id: char('id', { length: 26 }).primaryKey(),
    /** Kalimat pengguna setelah email, nomor telepon, dan nama akun diredaksi. */
    sentence: varchar('sentence', { length: 500 }).notNull(),
    /** Jalur tempat giliran berakhir — kosakata tertutup di `unanswered/domain`. */
    reason: varchar('reason', { length: 24 }).notNull(),
    /** Label maksud dan topik dari pemahaman, bila ada yang dikenali. */
    intent: varchar('intent', { length: 64 }),
    topic: varchar('topic', { length: 64 }),
    occurredOn: date('occurred_on', { mode: 'string' }).notNull(),
    /** Hari kelompoknya ditandai sudah ditangani; `NULL` selama belum. */
    handledOn: date('handled_on', { mode: 'string' }),
  },
  (table) => [
    index('ix_unanswered_sentences_day').on(table.occurredOn),
    check(
      'ck_unanswered_sentences_reason',
      sql`${table.reason} IN ('no_source','knowledge_gap','not_in_catalog','spec_missing','overview_fallback','company_unknown','not_understood','out_of_scope','technical_handoff','timed_out')`,
    ),
  ],
);
