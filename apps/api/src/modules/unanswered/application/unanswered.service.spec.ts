/**
 * P41-01 — layanan kalimat tak terjawab. Yang dipaku:
 *   - baris yang disimpan tidak membawa apa pun yang menunjuk orang, percakapan, atau jam;
 *   - kontak diredaksi sebelum disimpan DAN saat dibaca;
 *   - masa simpan paling lama sembilan puluh hari, berapa pun konfigurasinya;
 *   - penyandi yang mati tidak menggagalkan layar, dan pencatat tidak pernah melempar.
 */
import { describe, expect, it, vi } from 'vitest';
import type { TextEncoder } from '../../ai/domain/text-encoder.port.js';
import type { VectorCache } from '../../understanding/infrastructure/file-vector.cache.js';
import {
  retentionCutoff,
  windowStart,
  type StoredSentence,
  type UnansweredSentenceRepository,
} from '../domain/unanswered-sentence.js';
import { asCheckTraffic } from '../../../shared/http/check-traffic.js';
import { UnansweredService } from './unanswered.service.js';

const NOW = new Date('2026-12-11T14:37:21.456Z');

/** Milidetik yang tertanam di sepuluh karakter pertama sebuah ULID (Crockford base32). */
function decodeTime(id: string): number {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  return [...id.slice(0, 10)].reduce((sum, char) => sum * 32 + alphabet.indexOf(char), 0);
}

class MemoryRepository implements UnansweredSentenceRepository {
  rows: StoredSentence[] = [];
  async insert(row: Omit<StoredSentence, 'handledOn'>) {
    this.rows.push({ ...row, handledOn: null });
  }
  async listSince(fromDay: string, handled: boolean, limit: number) {
    return this.rows
      .filter((r) => r.occurredOn >= fromDay && (r.handledOn !== null) === handled)
      .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.id.localeCompare(a.id))
      .slice(0, limit);
  }
  async setHandled(ids: readonly string[], handledOn: string | null) {
    let n = 0;
    this.rows = this.rows.map((r) => (ids.includes(r.id) ? ((n += 1), { ...r, handledOn }) : r));
    return n;
  }
  async deleteBefore(beforeDay: string) {
    const before = this.rows.length;
    this.rows = this.rows.filter((r) => r.occurredOn >= beforeDay);
    return before - this.rows.length;
  }
  async listSentences() {
    return this.rows.map((r) => r.sentence);
  }
}

/** Cache berkas tiruan: satu "berkas" bersama, tiap pembukaan punya catatan sentuhnya sendiri. */
function fakeDisk() {
  const disk = new Map<string, Float32Array>();
  const open = (): VectorCache => {
    const touched = new Set<string>();
    return {
      weights: () => undefined,
      keepWeights: () => true,
      dir: 'mem',
      get: (_id, text) => {
        const v = disk.get(text);
        if (v) touched.add(text);
        return v;
      },
      set: (_id, text, vector) => {
        disk.set(text, vector);
        touched.add(text);
      },
      flush: async () => true,
      prune: async () => {
        for (const key of [...disk.keys()]) if (!touched.has(key)) disk.delete(key);
        return true;
      },
    };
  };
  return { disk, open };
}

/** Penyandi tiruan: kalimat yang memuat "gas" searah, sisanya tegak lurus. */
function fakeEncoder() {
  const encode = vi.fn(async (texts: readonly string[]) =>
    texts.map((t) => Float32Array.from(t.includes('gas') ? [1, 0] : [0, 1])),
  );
  return { id: 'fake', encode } as unknown as TextEncoder & { encode: typeof encode };
}

function service(
  over: {
    repository?: MemoryRepository;
    encoder?: TextEncoder | null;
    open?: () => VectorCache | null;
    retentionDays?: number;
    now?: Date;
  } = {},
) {
  const repository = over.repository ?? new MemoryRepository();
  const logger = { warn: vi.fn(), info: vi.fn() };
  const svc = new UnansweredService(
    repository,
    over.encoder === undefined ? null : over.encoder,
    over.open ?? (() => null),
    logger as never,
    { retentionDays: over.retentionDays ?? 90 },
    () => over.now ?? NOW,
  );
  return { svc, repository, logger };
}

describe('UnansweredService.store', () => {
  it('menyimpan kalimat, jalur, label dan HARI kejadian — tidak ada kolom lain', async () => {
    const { svc, repository } = service();
    await svc.store({
      sentence: 'pipa subduct itu apa?',
      reason: 'no_source',
      intent: 'product_concept',
      topic: null,
    });
    const [row] = repository.rows;
    expect(Object.keys(row!).sort()).toEqual(
      ['handledOn', 'id', 'intent', 'occurredOn', 'reason', 'sentence', 'topic'].sort(),
    );
    expect(row).toMatchObject({
      sentence: 'pipa subduct itu apa?',
      reason: 'no_source',
      intent: 'product_concept',
      topic: null,
      occurredOn: '2026-12-11',
    });
  });

  it('id tidak membawa jam kejadian: waktunya awal hari, bukan saat pesan dikirim', async () => {
    const { svc, repository } = service();
    await svc.store({
      sentence: 'ada pipa gas?',
      reason: 'not_in_catalog',
      intent: null,
      topic: null,
    });
    expect(decodeTime(repository.rows[0]!.id)).toBe(Date.parse('2026-12-11T00:00:00Z'));
  });

  it('kontak diredaksi sebelum sampai ke penyimpanan', async () => {
    const { svc, repository } = service();
    await svc.store({
      sentence: 'pipa gas ada? wa saya 0812-3456-7890, email budi@gmail.com',
      reason: 'not_in_catalog',
      intent: null,
      topic: null,
    });
    expect(repository.rows[0]!.sentence).not.toMatch(/0812|7890|budi|gmail/);
    expect(repository.rows[0]!.sentence).toContain('pipa gas ada?');
  });

  it('pesan tanpa isi tidak disimpan', async () => {
    const { svc, repository } = service();
    expect(
      await svc.store({
        sentence: '0812-3456-7890',
        reason: 'not_understood',
        intent: null,
        topic: null,
      }),
    ).toBe(false);
    expect(repository.rows).toHaveLength(0);
  });
});

describe('UnansweredService.record', () => {
  it('pertanyaan dari uji rutin tidak dicatat (P42-52)', async () => {
    const { svc, repository } = service();
    const turn = {
      sentence: 'pippo itu apa?',
      reason: 'no_source',
      intent: null,
      topic: null,
    } as const;
    asCheckTraffic(() => svc.record(turn));
    svc.record({ ...turn, sentence: 'pipa buat ac ada?' });
    await vi.waitFor(() => expect(repository.rows).toHaveLength(1));
    expect(repository.rows[0]?.sentence).toBe('pipa buat ac ada?');
  });

  it('penyimpanan yang gagal tidak melempar, dan kalimatnya tidak masuk log', async () => {
    const repository = new MemoryRepository();
    repository.insert = vi.fn(async () => {
      throw new Error('mysql mati');
    });
    const { svc, logger } = service({ repository });
    expect(() =>
      svc.record({ sentence: 'pipa rahasia saya', reason: 'no_source', intent: null, topic: null }),
    ).not.toThrow();
    await vi.waitFor(() => expect(logger.warn).toHaveBeenCalled());
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('rahasia');
  });
});

describe('masa simpan', () => {
  it('batasnya sembilan puluh hari, dan konfigurasi hanya bisa memendekkannya', () => {
    expect(retentionCutoff(NOW, 90)).toBe('2026-09-12');
    expect(retentionCutoff(NOW, 3650)).toBe('2026-09-12');
    expect(retentionCutoff(NOW, 30)).toBe('2026-11-11');
    expect(windowStart(NOW, 30)).toBe('2026-11-12');
  });

  it('maintain menghapus baris yang lewat masa simpan dan membiarkan sisanya', async () => {
    const { svc, repository } = service();
    const row = (id: string, occurredOn: string): StoredSentence => ({
      id,
      sentence: `kalimat ${id}`,
      reason: 'no_source',
      intent: null,
      topic: null,
      occurredOn,
      handledOn: null,
    });
    repository.rows = [
      row('LAMA', '2026-09-11'),
      row('BATAS', '2026-09-12'),
      row('BARU', '2026-12-10'),
    ];
    const result = await svc.maintain();
    expect(result.purged).toBe(1);
    expect(repository.rows.map((r) => r.id)).toEqual(['BATAS', 'BARU']);
  });

  it('vektor milik kalimat yang sudah dihapus ikut dibuang; yang tersisa disandikan di latar', async () => {
    const { disk, open } = fakeDisk();
    const encoder = fakeEncoder();
    const { svc, repository } = service({ encoder, open });
    repository.rows = [
      {
        id: 'A',
        sentence: 'pipa gas lama',
        reason: 'no_source',
        intent: null,
        topic: null,
        occurredOn: '2026-09-01',
        handledOn: null,
      },
      {
        id: 'B',
        sentence: 'pipa gas baru',
        reason: 'no_source',
        intent: null,
        topic: null,
        occurredOn: '2026-12-10',
        handledOn: null,
      },
    ];
    disk.set('pipa gas lama', Float32Array.from([1, 0]));
    const result = await svc.maintain();
    expect(result).toEqual({ purged: 1, encoded: 1 });
    expect([...disk.keys()]).toEqual(['pipa gas baru']);
  });
});

describe('UnansweredService.report', () => {
  async function seeded(over: Parameters<typeof service>[0] = {}) {
    const ctx = service(over);
    for (const sentence of ['ada pipa gas?', 'pipa gas dijual?', 'garansi berapa lama']) {
      await ctx.svc.store({ sentence, reason: 'not_in_catalog', intent: null, topic: null });
    }
    return ctx;
  }

  it('mengelompokkan menurut makna bila penyandi ada, kelompok terbesar dulu', async () => {
    const { svc } = await seeded({ encoder: fakeEncoder(), open: fakeDisk().open });
    const report = await svc.report(30, 'open');
    expect(report.total).toBe(3);
    expect(report.groups.map((g) => g.count)).toEqual([2, 1]);
    expect(report.reasons).toEqual([{ reason: 'not_in_catalog', count: 3 }]);
    expect(report.fromDay).toBe('2026-11-12');
  });

  it('tanpa penyandi, atau penyandi yang gagal: kalimat tetap tampil, tidak melempar', async () => {
    const none = await seeded();
    expect((await none.svc.report(30, 'open')).groups).toHaveLength(3);

    const broken = fakeEncoder();
    broken.encode.mockRejectedValue(new Error('ollama mati'));
    const failing = await seeded({ encoder: broken, open: fakeDisk().open });
    expect((await failing.svc.report(30, 'open')).groups).toHaveLength(3);
  });

  it('layar tidak menunggu banyak penyandian: paling banyak enam belas kalimat per buka', async () => {
    const encoder = fakeEncoder();
    const { svc } = service({ encoder, open: fakeDisk().open });
    for (let i = 0; i < 40; i += 1) {
      await svc.store({
        sentence: `pertanyaan nomor ${i} tentang pipa`,
        reason: 'no_source',
        intent: null,
        topic: null,
      });
    }
    await svc.report(90, 'open');
    expect(encoder.encode.mock.calls.flatMap((c) => c[0])).toHaveLength(16);
    // Dalam potongan kecil: penyandinya dipakai bersama giliran pengguna.
    expect(Math.max(...encoder.encode.mock.calls.map((c) => c[0].length))).toBeLessThanOrEqual(8);
  });

  it('baris lama yang masih memuat kontak tetap tidak menampilkannya', async () => {
    const { svc, repository } = service();
    repository.rows = [
      {
        id: 'A',
        sentence: 'pipa gas? wa 081234567890',
        reason: 'no_source',
        intent: null,
        topic: null,
        occurredOn: '2026-12-10',
        handledOn: null,
      },
    ];
    const text = JSON.stringify(await svc.report(30, 'open'));
    expect(text).not.toContain('081234567890');
    expect(text).toContain('[TELEPON]');
  });

  it('jendela tiga puluh hari tidak memuat yang lebih lama', async () => {
    const { svc, repository } = service();
    repository.rows = [
      {
        id: 'A',
        sentence: 'lama',
        reason: 'no_source',
        intent: null,
        topic: null,
        occurredOn: '2026-10-01',
        handledOn: null,
      },
      {
        id: 'B',
        sentence: 'baru',
        reason: 'no_source',
        intent: null,
        topic: null,
        occurredOn: '2026-12-01',
        handledOn: null,
      },
    ];
    expect((await svc.report(30, 'open')).total).toBe(1);
    expect((await svc.report(90, 'open')).total).toBe(2);
  });

  it('kelompok yang ditandai sudah ditangani pindah dari daftar terbuka, dan bisa dibuka lagi', async () => {
    const { svc } = await seeded({ encoder: fakeEncoder(), open: fakeDisk().open });
    const gas = (await svc.report(30, 'open')).groups[0]!;
    await svc.setHandled(
      gas.sentences.map((s) => s.id),
      true,
    );

    expect((await svc.report(30, 'open')).groups.map((g) => g.count)).toEqual([1]);
    const handled = await svc.report(30, 'handled');
    expect(handled.groups.map((g) => g.count)).toEqual([2]);
    expect(handled.groups[0]!.sentences[0]!.handledOn).toBe('2026-12-11');

    await svc.setHandled(
      gas.sentences.map((s) => s.id),
      false,
    );
    expect((await svc.report(30, 'open')).total).toBe(3);
  });
});
