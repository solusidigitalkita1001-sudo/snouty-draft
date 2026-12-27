import { sql, type SQL } from 'drizzle-orm';
import { DatabaseService, type QueryRunner } from '../../../shared/database/database.service.js';
import { USAGE_READER, type UsageCounts, type UsageReader } from '../domain/usage.js';

/**
 * Membaca saja, lintas konteks, untuk satu layar admin. Yang tidak dihitung: percakapan uji rutin
 * dan percakapan akun yang memegang peran internal.
 */
export class MysqlUsageReader implements UsageReader {
  constructor(private readonly database: QueryRunner) {}

  async count(start: Date, end: Date): Promise<UsageCounts> {
    const [from, to] = [utc(start), utc(end)];
    const customers = sql`
      SELECT c.id, c.owner_kind, c.owner_id, c.created_at, c.answered_at FROM conversations c
      WHERE c.created_at >= ${from} AND c.created_at < ${to} AND c.is_check = 0
        AND NOT (c.owner_kind = 'user'
          AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = c.owner_id))`;
    const solved = sql`EXISTS (SELECT 1 FROM recommendations r WHERE r.conversation_id = b.id)`;

    const [conversations, stillGuests, registered, quotes, wrong] = await Promise.all([
      this.one(sql`
        SELECT COUNT(*) AS started,
          COALESCE(SUM(${solved}), 0) AS withSolution,
          COALESCE(SUM(b.answered_at IS NOT NULL OR ${solved} OR EXISTS (
            SELECT 1 FROM technical_handoffs h WHERE h.conversation_id = b.id)), 0) AS finished,
          COALESCE(SUM(EXISTS (
            SELECT 1 FROM recommendations r JOIN reports p ON p.recommendation_id = r.id
            WHERE r.conversation_id = b.id AND p.status = 'READY')), 0) AS withReport
        FROM (${customers}) b`),
      this.one(sql`
        SELECT COUNT(DISTINCT b.owner_id) AS n FROM (${customers}) b
        WHERE b.owner_kind = 'guest' AND ${solved}`),
      // Penautan tamu ke akun memindahkan percakapannya, jadi asal tamunya dibaca dari sesinya.
      // Akun yang sudah ada sebelum sesi itu hanya masuk lagi, bukan mendaftar.
      this.one(sql`
        SELECT COUNT(DISTINCT g.id) AS n FROM (${customers}) b
        JOIN guest_sessions g ON g.linked_user_id = b.owner_id
          AND b.created_at BETWEEN g.created_at AND g.linked_at
        JOIN users u ON u.id = g.linked_user_id AND u.created_at >= g.created_at
        WHERE b.owner_kind = 'user' AND EXISTS (
          SELECT 1 FROM recommendations r
          WHERE r.conversation_id = b.id AND r.created_at <= g.linked_at)`),
      this.one(sql`
        SELECT COUNT(*) AS quoted, COALESCE(SUM(l.status = 'won'), 0) AS won
        FROM sales_leads l WHERE EXISTS (
          SELECT 1 FROM lead_activities a WHERE a.user_id = l.user_id
            AND a.kind = 'status' AND a.status = 'quoted'
            AND a.created_at >= ${from} AND a.created_at < ${to})`),
      this.one(sql`
        SELECT COUNT(*) AS n FROM feedback f
        JOIN messages m ON m.id = f.message_id
        JOIN conversations c ON c.id = m.conversation_id
        WHERE f.rating = 'down' AND f.reason = 'wrong' AND c.is_check = 0
          AND f.created_at >= ${from} AND f.created_at < ${to}`),
    ]);

    const guestsRegistered = Number(registered['n']);
    return {
      started: Number(conversations['started']),
      finished: Number(conversations['finished']),
      withSolution: Number(conversations['withSolution']),
      withReport: Number(conversations['withReport']),
      guestsRegistered,
      guestsWithSolution: Number(stillGuests['n']) + guestsRegistered,
      quoted: Number(quotes['quoted']),
      won: Number(quotes['won']),
      markedWrong: Number(wrong['n']),
    };
  }

  private async one(query: SQL): Promise<Readonly<Record<string, unknown>>> {
    const [rows] = (await this.database.db.execute(query)) as unknown as [
      readonly Record<string, unknown>[],
    ];
    return rows[0] ?? {};
  }
}

/** Kolom waktunya UTC. Ditulis sebagai teks supaya tidak digeser zona waktu driver. */
function utc(at: Date): string {
  return at.toISOString().slice(0, 23).replace('T', ' ');
}

export const usageReaderProvider = {
  provide: USAGE_READER,
  inject: [DatabaseService],
  useFactory: (database: DatabaseService): UsageReader => new MysqlUsageReader(database),
};
