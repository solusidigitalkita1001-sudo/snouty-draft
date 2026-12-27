import { sql } from 'drizzle-orm';
import { char, check, datetime, index, mysqlTable, varchar } from 'drizzle-orm/mysql-core';

/** Jempol atas/bawah per balasan (P42-48). Isi percakapannya tidak disalin ke sini. */
export const feedback = mysqlTable(
  'feedback',
  {
    messageId: char('message_id', { length: 26 }).primaryKey(),
    rating: varchar('rating', { length: 4 }).notNull(),
    reason: varchar('reason', { length: 16 }),
    /** Kapan ditandai sudah ditangani di back-office; `NULL` selama belum. */
    handledAt: datetime('handled_at', { mode: 'date', fsp: 3 }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
  },
  (table) => [
    index('ix_feedback_created').on(table.createdAt),
    check('ck_feedback_rating', sql`${table.rating} IN ('up','down')`),
    check(
      'ck_feedback_reason',
      sql`${table.reason} IN ('wrong','off_topic','incomplete','unclear')`,
    ),
  ],
);
