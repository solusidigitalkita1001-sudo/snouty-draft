/** P42-52 — yang dihitung hanya percakapan pelanggan; uji rutin dan akun internal tidak. */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createTestDatabase, testId, type TestDatabase } from '../../../../test/mysql.js';
import { MysqlUsageReader } from './mysql-usage.reader.js';

const FROM = new Date('2026-12-31T17:00:00Z');
const TO = new Date('2027-01-31T17:00:00Z');
let fixture: TestDatabase;

const insert = (table: string, rows: readonly Record<string, unknown>[]) =>
  Promise.all(
    rows.map((row) =>
      fixture.db.execute(
        sql`INSERT INTO ${sql.identifier(table)} (${sql.join(
          Object.keys(row).map((k) => sql.identifier(k)),
          sql`, `,
        )}) VALUES (${sql.join(
          Object.values(row).map((v) => sql`${v}`),
          sql`, `,
        )})`,
      ),
    ),
  );
const conversation = (label: string, kind: 'guest' | 'user', owner: string, more = {}) => ({
  id: testId(label),
  owner_kind: kind,
  owner_id: testId(owner),
  created_at: '2027-01-10 03:00:00',
  ...more,
});
const solution = (label: string, conv: string, at = '2027-01-10 03:05:00') => ({
  id: testId(label),
  conversation_id: testId(conv),
  snapshot_id: testId('SNAP'),
  catalog_version_id: testId('CAT'),
  headline: 'x',
  body: 'x',
  stats: '{}',
  system_lines: '[]',
  products: '[]',
  bom: '[]',
  assumptions: '[]',
  overall_provenance: 'ASSUMED',
  created_at: at,
});
const user = (label: string, at: string) => ({
  id: testId(label),
  email: `${label.toLowerCase()}@example.com`,
  password_hash: 'x',
  name: label,
  created_at: at,
});

beforeAll(async () => {
  fixture = await createTestDatabase('usage');
});
afterAll(async () => {
  await fixture?.close();
});
beforeEach(async () => {
  await fixture.clear();
  // Hanya kolom yang dibaca yang disiapkan; snapshot dan katalognya tidak ikut diuji di sini.
  await fixture.db.execute(sql`SET FOREIGN_KEY_CHECKS = 0`);
});

it('menghitung percakapan, akun baru, laporan, penawaran, dan jawaban yang dinilai salah', async () => {
  await insert('users', [
    user('NEW', '2027-01-10 03:10:00'),
    user('OLD', '2026-11-01 00:00:00'),
    user('STAFF', '2026-11-01 00:00:00'),
  ]);
  await insert('user_roles', [{ user_id: testId('STAFF'), role: 'admin' }]);
  const session = (label: string, owner: string) => ({
    id: testId(label),
    linked_user_id: testId(owner),
    linked_at: '2027-01-10 03:10:00',
    expires_at: '2027-02-10 00:00:00',
    created_at: '2027-01-10 02:59:00',
  });
  await insert('guest_sessions', [session('GNEW', 'NEW'), session('GOLD', 'OLD')]);
  await insert('conversations', [
    conversation('C1', 'guest', 'G1'),
    conversation('C2', 'guest', 'G2'),
    conversation('C3', 'user', 'NEW'),
    conversation('C4', 'user', 'OLD'),
    conversation('C5', 'guest', 'G3'),
    conversation('C6', 'guest', 'G7', { answered_at: '2027-01-10 03:01:00' }),
    // Tidak dihitung: uji rutin, akun internal, bulan lain.
    conversation('X1', 'guest', 'G4', { is_check: 1 }),
    conversation('X2', 'user', 'STAFF'),
    conversation('X3', 'guest', 'G5', { created_at: '2026-12-31 16:59:59' }),
    conversation('X4', 'guest', 'G6', { created_at: '2027-01-31 17:00:00' }),
  ]);
  await insert(
    'recommendations',
    ['C1', 'C3', 'C4', 'X1', 'X2', 'X3', 'X4'].map((c) => solution(`R${c}`, c)),
  );
  await insert('recommendations', [solution('RC1B', 'C1')]);
  await insert('technical_handoffs', [
    { id: testId('H2'), conversation_id: testId('C2'), reason: 'x', captured_json: '{}' },
  ]);
  const report = (label: string, rec: string, status: string) => ({
    id: testId(label),
    recommendation_id: testId(rec),
    report_number: label,
    status,
    payload_json: '{}',
  });
  await insert('reports', [report('P1', 'RC3', 'READY'), report('P2', 'RC4', 'FAILED')]);
  const lead = (owner: string, status: string) => ({
    id: testId(`L${owner}`),
    user_id: testId(owner),
    assigned_to: testId('STAFF'),
    assigned_by: testId('STAFF'),
    status,
  });
  await insert('sales_leads', [lead('NEW', 'won'), lead('OLD', 'quoted'), lead('U3', 'won')]);
  const quoted = (label: string, owner: string, at: string) => ({
    id: testId(label),
    user_id: testId(owner),
    actor_id: testId('STAFF'),
    kind: 'status',
    status: 'quoted',
    created_at: at,
  });
  await insert('lead_activities', [
    quoted('A1', 'NEW', '2027-01-12 00:00:00'),
    quoted('A2', 'OLD', '2027-01-13 00:00:00'),
    quoted('A3', 'U3', '2026-12-01 00:00:00'),
  ]);
  const message = (label: string, conv: string) => ({
    id: testId(label),
    conversation_id: testId(conv),
    role: 'assistant',
    text: 'x',
    cards: '[]',
  });
  await insert('messages', [message('M1', 'C1'), message('M2', 'C2'), message('M3', 'X1')]);
  const rated = (label: string, reason: string) => ({
    message_id: testId(label),
    rating: 'down',
    reason,
    created_at: '2027-01-15 00:00:00',
  });
  await insert('feedback', [rated('M1', 'wrong'), rated('M2', 'incomplete'), rated('M3', 'wrong')]);

  expect(await new MysqlUsageReader(fixture).count(FROM, TO)).toEqual({
    started: 6,
    // C1, C3, C4 bersolusi, C2 ke tim teknis, C6 hanya bertanya dan terjawab; C5 tidak selesai.
    finished: 5,
    withSolution: 3,
    withReport: 1,
    // G1 masih tamu, NEW mendaftar sesudah melihat solusinya; OLD hanya masuk lagi.
    guestsWithSolution: 2,
    guestsRegistered: 1,
    quoted: 2,
    won: 1,
    markedWrong: 1,
  });
});

it('bulan kosong menghasilkan nol, bukan galat', async () => {
  const counts = await new MysqlUsageReader(fixture).count(FROM, TO);
  expect(new Set(Object.values(counts))).toEqual(new Set([0]));
});
