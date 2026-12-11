/**
 * P41-02 — pustaka video di MySQL (migration 0039): penarikan idempoten di tingkat baris,
 * keputusan orang yang tidak tersentuh penarikan, dan `approved()` yang hanya memuat video
 * yang disetujui dan masih ada.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../../test/mysql.js';
import type { DatabaseService } from '../../../shared/database/database.service.js';
import { planPull, type PulledVideo } from '../domain/social-video.js';
import { MysqlSocialVideoRepository } from './mysql-social-video.repository.js';

let fixture: TestDatabase;
let videos: MysqlSocialVideoRepository;
const NOW = new Date('2026-12-11T02:00:00.000Z');
const REVIEWER = '01ADM1N0000000000000000001';

const pulled = (
  sourceId: string,
  day: string,
  caption = `keterangan ${sourceId}`,
): PulledVideo => ({
  sourceId,
  permalink: `https://www.instagram.com/reel/${sourceId}/`,
  caption,
  thumbnailUrl: `https://scontent.cdninstagram.com/${sourceId}.jpg`,
  mediaKind: 'reel',
  publishedAt: new Date(`2026-11-${day}T03:00:00.000Z`),
});

async function pull(...incoming: PulledVideo[]): Promise<void> {
  await videos.applyPull(planPull(await videos.known(), incoming), NOW);
}

async function idOf(sourceId: string): Promise<string> {
  const row = (await videos.known()).find((video) => video.sourceId === sourceId);
  if (row === undefined) throw new Error(`tidak ada ${sourceId}`);
  return row.id;
}

beforeAll(async () => {
  fixture = await createTestDatabase('social_videos');
  videos = new MysqlSocialVideoRepository({ db: fixture.db } as unknown as DatabaseService);
});
beforeEach(async () => {
  await fixture.clear();
});
afterAll(async () => {
  await fixture.close();
});

describe('penarikan', () => {
  it('video baru tersimpan menunggu diperiksa, dengan tag kosong', async () => {
    await pull(pulled('a', '01'));

    const [row] = await videos.list('pending');
    expect(row).toMatchObject({
      sourceId: 'a',
      status: 'pending',
      tags: { families: [], topics: [] },
      suggested: null,
      thumbnailMime: null,
      goneAt: null,
    });
    expect(row!.publishedAt).toEqual(new Date('2026-11-01T03:00:00.000Z'));
  });

  it('ditarik dua kali tetap satu baris per video', async () => {
    await pull(pulled('a', '01'), pulled('b', '02'));
    await pull(pulled('a', '01'), pulled('b', '02'));

    expect(await videos.counts()).toEqual({ pending: 2, approved: 0, hidden: 0 });
  });

  it('dua penarikan bersamaan yang sama-sama menganggap video baru tidak bertabrakan', async () => {
    await videos.applyPull(planPull([], [pulled('a', '01', 'pertama')]), NOW);
    await videos.applyPull(planPull([], [pulled('a', '01', 'kedua')]), NOW);

    expect(await videos.counts()).toMatchObject({ pending: 1 });
    expect((await videos.list('pending'))[0]!.caption).toBe('kedua');
  });

  it('keterangan berubah: tag video yang disetujui tetap, keterangannya ikut baru', async () => {
    await pull(pulled('a', '01', 'lama'));
    const id = await idOf('a');
    await videos.saveReview(
      id,
      { status: 'approved', families: ['PVC AW'], topics: ['installation'] },
      REVIEWER,
      NOW,
    );

    await pull(pulled('a', '01', 'baru'));

    expect(await videos.find(id)).toMatchObject({
      caption: 'baru',
      status: 'approved',
      tags: { families: ['PVC AW'], topics: ['installation'] },
    });
  });

  it('keterangan video yang menunggu berubah → sarannya dikosongkan untuk dihitung ulang', async () => {
    await pull(pulled('a', '01', 'lama'));
    const id = await idOf('a');
    await videos.saveSuggestion(id, { families: [], topics: ['product'] }, NOW);
    expect(await videos.awaitingSuggestion(10)).toHaveLength(0);

    await pull(pulled('a', '01', 'baru'));

    expect((await videos.find(id))!.suggested).toBeNull();
    expect(await videos.awaitingSuggestion(10)).toHaveLength(1);
  });

  it('yang tidak lagi terlihat ditandai hilang, dan pulih saat terlihat lagi', async () => {
    await pull(pulled('a', '01'), pulled('b', '02'));

    expect(await videos.markGoneExcept(['a'], NOW)).toBe(1);
    expect((await videos.find(await idOf('b')))!.goneAt).toEqual(NOW);
    expect(await videos.markGoneExcept(['a'], NOW)).toBe(0);

    await pull(pulled('a', '01'), pulled('b', '02'));
    expect((await videos.find(await idOf('b')))!.goneAt).toBeNull();
  });
});

describe('keputusan dan pustaka', () => {
  it('approved() hanya memuat yang disetujui dan masih ada, terbaru dulu', async () => {
    await pull(pulled('a', '01'), pulled('b', '02'), pulled('c', '03'), pulled('d', '04'));
    for (const source of ['a', 'c', 'd']) {
      await videos.saveReview(
        await idOf(source),
        { status: 'approved', families: [], topics: ['usage'] },
        REVIEWER,
        NOW,
      );
    }
    await videos.markGoneExcept(['a', 'b', 'c'], NOW);

    expect((await videos.approved()).map((video) => video.sourceId)).toEqual(['c', 'a']);
  });

  it('tag tersimpan tanpa kembaran dan terbaca kembali utuh', async () => {
    await pull(pulled('a', '01'));
    const id = await idOf('a');
    await videos.saveReview(
      id,
      {
        status: 'approved',
        families: ['PVC D', 'PVC AW', 'PVC D'],
        topics: ['usage', 'product'],
      },
      REVIEWER,
      NOW,
    );

    expect((await videos.find(id))!.tags).toEqual({
      families: ['PVC AW', 'PVC D'],
      topics: ['product', 'usage'],
    });
  });

  it('status di luar tiga yang sah ditolak basis data', async () => {
    await pull(pulled('a', '01'));
    await expect(
      videos.saveReview(
        await idOf('a'),
        { status: 'published' as never, families: [], topics: [] },
        REVIEWER,
        NOW,
      ),
    ).rejects.toThrow();
  });

  it('salinan sampul dicatat dan tidak diminta lagi', async () => {
    await pull(pulled('a', '01'));
    expect(await videos.awaitingThumbnail(10)).toHaveLength(1);

    await videos.markThumbnailStored(await idOf('a'), 'image/jpeg');
    expect(await videos.awaitingThumbnail(10)).toHaveLength(0);
  });
});

describe('catatan penarikan', () => {
  it('yang terakhir selesai yang dibaca', async () => {
    expect(await videos.lastSync()).toBeNull();
    await videos.recordSync({
      startedAt: new Date('2026-12-10T02:00:00.000Z'),
      finishedAt: new Date('2026-12-10T02:00:05.000Z'),
      outcome: 'ok',
      failure: null,
      fetched: 4,
      added: 4,
    });
    await videos.recordSync({
      startedAt: NOW,
      finishedAt: NOW,
      outcome: 'failed',
      failure: 'auth',
      fetched: 0,
      added: 0,
    });

    expect(await videos.lastSync()).toMatchObject({ outcome: 'failed', failure: 'auth' });
  });
});
