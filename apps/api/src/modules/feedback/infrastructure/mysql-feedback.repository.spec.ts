/** P42-48 — jempol per balasan di MySQL: satu baris per balasan, pertanyaannya ikut terbaca. */
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, testId, type TestDatabase } from '../../../../test/mysql.js';
import { conversations, messages } from '../../../infrastructure/mysql/schema/conversation.js';
import { MysqlFeedbackRepository } from './mysql-feedback.repository.js';

const CONV = testId('CONV');
const OWNER = testId('OWNER');
const at = (minute: number) => new Date(Date.UTC(2026, 11, 27, 8, minute));
let fixture: TestDatabase;
let repository: MysqlFeedbackRepository;

beforeAll(async () => {
  fixture = await createTestDatabase('feedback');
  repository = new MysqlFeedbackRepository(fixture);
});
afterAll(async () => {
  await fixture?.close();
});
beforeEach(async () => {
  await fixture.clear();
  await fixture.db.insert(conversations).values({ id: CONV, ownerKind: 'guest', ownerId: OWNER });
  const row = (label: string, role: string, text: string, minute: number) => ({
    id: testId(label),
    conversationId: CONV,
    role,
    text,
    cards: [],
    createdAt: at(minute),
  });
  await fixture.db
    .insert(messages)
    .values([
      row('Q1', 'user', 'pvc aw itu apa', 1),
      row('A1', 'assistant', 'Kelas AW untuk air bertekanan.', 2),
      row('Q2', 'user', 'kalau d', 3),
      row('A2', 'assistant', 'Kelas D untuk air buangan.', 4),
    ]);
});

const down = (label: string) => ({
  messageId: testId(label),
  rating: 'down' as const,
  reason: 'wrong' as const,
});

describe('MysqlFeedbackRepository', () => {
  it('pemilik balasan dikenali; pesan pengguna dan percakapan terhapus tidak bisa dinilai', async () => {
    expect(await repository.ownerOf(testId('A1'))).toEqual({ kind: 'guest', id: OWNER });
    expect(await repository.ownerOf(testId('Q1'))).toBeNull();
    await fixture.db
      .update(conversations)
      .set({ deletedAt: at(9) })
      .where(eq(conversations.id, CONV));
    expect(await repository.ownerOf(testId('A1'))).toBeNull();
  });

  it('menilai ulang mengganti yang lama dan melepas tanda sudah ditangani', async () => {
    await repository.save(down('A1'), at(5));
    await repository.setHandled(testId('A1'), at(6));
    expect(await repository.listDown(at(0), true, 10)).toHaveLength(1);
    await repository.save({ ...down('A1'), reason: 'unclear' }, at(7));
    expect(await repository.listDown(at(0), true, 10)).toHaveLength(0);
    expect(await repository.forConversation(CONV)).toEqual([
      { messageId: testId('A1'), rating: 'down', reason: 'unclear' },
    ]);
    await repository.remove(testId('A1'));
    expect(await repository.forConversation(CONV)).toEqual([]);
  });

  it('daftar tim: tiap balasan bersama pertanyaannya sendiri, percakapan terhapus tidak ikut', async () => {
    await repository.save(down('A1'), at(5));
    await repository.save(down('A2'), at(6));
    const list = await repository.listDown(at(0), false, 10);
    expect(list.map((e) => [e.question, e.answer])).toEqual([
      ['kalau d', 'Kelas D untuk air buangan.'],
      ['pvc aw itu apa', 'Kelas AW untuk air bertekanan.'],
    ]);
    expect(list[0]!.createdAt).toEqual(at(6));
    await fixture.db
      .update(conversations)
      .set({ deletedAt: at(9) })
      .where(eq(conversations.id, CONV));
    expect(await repository.listDown(at(0), false, 10)).toEqual([]);
  });

  it('jumlahnya dipisah per jempol, sejak waktu yang diminta', async () => {
    await repository.save({ messageId: testId('A1'), rating: 'up', reason: null }, at(5));
    await repository.save(down('A2'), at(8));
    expect(await repository.countSince(at(0))).toEqual({ up: 1, down: 1 });
    expect(await repository.countSince(at(7))).toEqual({ up: 0, down: 1 });
  });
});
