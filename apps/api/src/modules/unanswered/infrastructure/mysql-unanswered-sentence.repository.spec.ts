/**
 * P41-01 — `unanswered_sentences` di MySQL: jendela hari, tanda sudah ditangani, dan penghapusan
 * yang lewat masa simpan. Skemanya sendiri ikut dipaku: tidak ada kolom yang menunjuk orang.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, testId, type TestDatabase } from '../../../../test/mysql.js';
import { MysqlUnansweredSentenceRepository } from './mysql-unanswered-sentence.repository.js';

let fixture: TestDatabase;
let repository: MysqlUnansweredSentenceRepository;

beforeAll(async () => {
  fixture = await createTestDatabase('unanswered_sentences');
  repository = new MysqlUnansweredSentenceRepository(fixture);
});
afterAll(async () => {
  await fixture?.close();
});
beforeEach(async () => {
  await fixture.clear();
});

const row = (label: string, occurredOn: string, sentence = `kalimat ${label}`) => ({
  id: testId(label),
  sentence,
  reason: 'no_source' as const,
  intent: 'product_concept',
  topic: null,
  occurredOn,
});

describe('MysqlUnansweredSentenceRepository', () => {
  it('kolomnya hanya kalimat, jalur, label dan hari — tidak ada yang menunjuk orang', async () => {
    const [rows] = (await fixture.db.execute(
      sql`SELECT column_name AS name FROM information_schema.columns
          WHERE table_schema = DATABASE() AND table_name = 'unanswered_sentences'`,
    )) as unknown as [{ name: string }[]];
    expect(rows.map((r) => r.name).sort()).toEqual(
      ['handled_on', 'id', 'intent', 'occurred_on', 'reason', 'sentence', 'topic'].sort(),
    );
  });

  it('listSince: sejak hari yang diminta, terbaru dulu, dibatasi', async () => {
    await repository.insert(row('UNANSA', '2026-10-01'));
    await repository.insert(row('UNANSB', '2026-12-01'));
    await repository.insert(row('UNANSC', '2026-12-10'));
    const recent = await repository.listSince('2026-11-12', false, 10);
    expect(recent.map((r) => r.occurredOn)).toEqual(['2026-12-10', '2026-12-01']);
    expect(recent[0]).toMatchObject({ intent: 'product_concept', topic: null, handledOn: null });
    expect(await repository.listSince('2026-01-01', false, 2)).toHaveLength(2);
  });

  it('setHandled memindahkan baris antara terbuka dan sudah ditangani', async () => {
    await repository.insert(row('UNANSA', '2026-12-01'));
    await repository.insert(row('UNANSB', '2026-12-02'));
    expect(await repository.setHandled([testId('UNANSA'), testId('TAKADA')], '2026-12-11')).toBe(1);
    expect((await repository.listSince('2026-11-01', false, 10)).map((r) => r.id)).toEqual([
      testId('UNANSB'),
    ]);
    const handled = await repository.listSince('2026-11-01', true, 10);
    expect(handled).toHaveLength(1);
    expect(handled[0]!.handledOn).toBe('2026-12-11');
    await repository.setHandled([testId('UNANSA')], null);
    expect(await repository.listSince('2026-11-01', true, 10)).toHaveLength(0);
    expect(await repository.setHandled([], '2026-12-11')).toBe(0);
  });

  it('deleteBefore menghapus yang lebih lama dari batas, termasuk yang sudah ditangani', async () => {
    await repository.insert(row('UNANSA', '2026-09-11'));
    await repository.insert(row('UNANSB', '2026-09-12'));
    await repository.setHandled([testId('UNANSA')], '2026-09-20');
    expect(await repository.deleteBefore('2026-09-12')).toBe(1);
    expect(await repository.listSentences()).toEqual(['kalimat UNANSB']);
  });

  it('jalur di luar daftar ditolak basis data', async () => {
    await expect(
      repository.insert({ ...row('UNANSA', '2026-12-01'), reason: 'apa_saja' as never }),
    ).rejects.toThrow();
  });
});
