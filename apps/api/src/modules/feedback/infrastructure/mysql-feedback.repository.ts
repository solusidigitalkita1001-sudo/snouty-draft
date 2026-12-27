import { and, desc, eq, gte, isNotNull, isNull, sql } from 'drizzle-orm';
import { conversations, messages } from '../../../infrastructure/mysql/schema/conversation.js';
import { feedback } from '../../../infrastructure/mysql/schema/feedback.js';
import { DatabaseService, type QueryRunner } from '../../../shared/database/database.service.js';
import {
  FEEDBACK_REPOSITORY,
  type FeedbackEntry,
  type FeedbackRating,
  type FeedbackReason,
  type FeedbackRepository,
  type MessageRating,
  type RatedMessageOwner,
} from '../domain/feedback.js';

export class MysqlFeedbackRepository implements FeedbackRepository {
  constructor(private readonly database: QueryRunner) {}

  async ownerOf(messageId: string): Promise<RatedMessageOwner | null> {
    const [row] = await this.database.db
      .select({ kind: conversations.ownerKind, id: conversations.ownerId })
      .from(messages)
      .innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .where(
        and(
          eq(messages.id, messageId),
          eq(messages.role, 'assistant'),
          isNull(conversations.deletedAt),
        ),
      )
      .limit(1);
    return row === undefined ? null : { kind: row.kind as RatedMessageOwner['kind'], id: row.id };
  }

  async save(rating: MessageRating, now: Date): Promise<void> {
    const values = { rating: rating.rating, reason: rating.reason, handledAt: null };
    await this.database.db
      .insert(feedback)
      .values({ messageId: rating.messageId, ...values, createdAt: now })
      // Penilaian yang diubah adalah kabar baru: tanda "sudah ditangani" ikut lepas.
      .onDuplicateKeyUpdate({ set: { ...values, createdAt: now } });
  }

  async remove(messageId: string): Promise<void> {
    await this.database.db.delete(feedback).where(eq(feedback.messageId, messageId));
  }

  async forConversation(conversationId: string): Promise<readonly MessageRating[]> {
    const rows = await this.database.db
      .select({
        messageId: feedback.messageId,
        rating: feedback.rating,
        reason: feedback.reason,
      })
      .from(messages)
      .innerJoin(feedback, eq(feedback.messageId, messages.id))
      .where(eq(messages.conversationId, conversationId));
    return rows.map((row) => ({
      messageId: row.messageId,
      rating: row.rating as FeedbackRating,
      reason: row.reason as FeedbackReason | null,
    }));
  }

  async listDown(since: Date, handled: boolean, limit: number): Promise<readonly FeedbackEntry[]> {
    const rows = await this.database.db
      .select({
        messageId: feedback.messageId,
        // Pesan pengguna terakhir sebelum balasan ini. Kolomnya ditulis lengkap dengan tabelnya:
        // drizzle menulis nama kolom saja di dalam sql mentah, dan di sini keduanya `messages`.
        question: sql<string | null>`(
          SELECT q.text FROM messages q
          WHERE q.conversation_id = \`messages\`.\`conversation_id\` AND q.role = 'user'
            AND q.created_at <= \`messages\`.\`created_at\`
          ORDER BY q.created_at DESC, q.id DESC LIMIT 1)`,
        answer: messages.text,
        reason: feedback.reason,
        createdAt: feedback.createdAt,
      })
      .from(feedback)
      .innerJoin(messages, eq(messages.id, feedback.messageId))
      .innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .where(
        and(
          eq(feedback.rating, 'down'),
          gte(feedback.createdAt, since),
          handled ? isNotNull(feedback.handledAt) : isNull(feedback.handledAt),
          isNull(conversations.deletedAt),
        ),
      )
      .orderBy(desc(feedback.createdAt))
      .limit(limit);
    return rows.map((row) => ({ ...row, reason: row.reason as FeedbackReason | null }));
  }

  async countSince(since: Date): Promise<Readonly<Record<FeedbackRating, number>>> {
    const rows = await this.database.db
      .select({ rating: feedback.rating, total: sql<number>`COUNT(*)` })
      .from(feedback)
      .where(gte(feedback.createdAt, since))
      .groupBy(feedback.rating);
    const of = (rating: FeedbackRating) =>
      Number(rows.find((row) => row.rating === rating)?.total ?? 0);
    return { up: of('up'), down: of('down') };
  }

  async setHandled(messageId: string, handledAt: Date | null): Promise<void> {
    await this.database.db
      .update(feedback)
      .set({ handledAt })
      .where(eq(feedback.messageId, messageId));
  }
}

export const feedbackRepositoryProvider = {
  provide: FEEDBACK_REPOSITORY,
  inject: [DatabaseService],
  useFactory: (database: DatabaseService): FeedbackRepository =>
    new MysqlFeedbackRepository(database),
};
