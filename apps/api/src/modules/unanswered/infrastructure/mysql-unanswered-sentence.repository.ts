import { and, desc, gte, inArray, isNotNull, isNull, lt } from 'drizzle-orm';
import { unansweredSentences } from '../../../infrastructure/mysql/schema/unanswered.js';
import { DatabaseService, type QueryRunner } from '../../../shared/database/database.service.js';
import {
  UNANSWERED_SENTENCE_REPOSITORY,
  type StoredSentence,
  type UnansweredReason,
  type UnansweredSentenceRepository,
} from '../domain/unanswered-sentence.js';

export class MysqlUnansweredSentenceRepository implements UnansweredSentenceRepository {
  constructor(private readonly database: QueryRunner) {}

  async insert(row: Omit<StoredSentence, 'handledOn'>): Promise<void> {
    await this.database.db.insert(unansweredSentences).values(row);
  }

  async listSince(
    fromDay: string,
    handled: boolean,
    limit: number,
  ): Promise<readonly StoredSentence[]> {
    const rows = await this.database.db
      .select()
      .from(unansweredSentences)
      .where(
        and(
          gte(unansweredSentences.occurredOn, fromDay),
          handled
            ? isNotNull(unansweredSentences.handledOn)
            : isNull(unansweredSentences.handledOn),
        ),
      )
      .orderBy(desc(unansweredSentences.occurredOn), desc(unansweredSentences.id))
      .limit(limit);
    return rows.map(toRow);
  }

  async setHandled(ids: readonly string[], handledOn: string | null): Promise<number> {
    if (ids.length === 0) return 0;
    const [result] = await this.database.db
      .update(unansweredSentences)
      .set({ handledOn })
      .where(inArray(unansweredSentences.id, [...ids]));
    return (result as { affectedRows?: number }).affectedRows ?? 0;
  }

  async deleteBefore(beforeDay: string): Promise<number> {
    const [result] = await this.database.db
      .delete(unansweredSentences)
      .where(lt(unansweredSentences.occurredOn, beforeDay));
    return (result as { affectedRows?: number }).affectedRows ?? 0;
  }

  async listSentences(): Promise<readonly string[]> {
    const rows = await this.database.db
      .select({ sentence: unansweredSentences.sentence })
      .from(unansweredSentences);
    return rows.map((row) => row.sentence);
  }
}

function toRow(row: typeof unansweredSentences.$inferSelect): StoredSentence {
  return {
    id: row.id,
    sentence: row.sentence,
    reason: row.reason as UnansweredReason,
    intent: row.intent,
    topic: row.topic,
    occurredOn: row.occurredOn,
    handledOn: row.handledOn,
  };
}

export const unansweredSentenceRepositoryProvider = {
  provide: UNANSWERED_SENTENCE_REPOSITORY,
  inject: [DatabaseService],
  useFactory: (database: DatabaseService): UnansweredSentenceRepository =>
    new MysqlUnansweredSentenceRepository(database),
};
