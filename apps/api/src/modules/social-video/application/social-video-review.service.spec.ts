/** P41-02 — pemeriksaan video di back-office dan pustaka yang dibaca modul lain. */
import { describe, expect, it } from 'vitest';
import type { PulledVideo } from '../domain/social-video.js';
import { MysqlVideoLibrary } from '../infrastructure/mysql-video-library.js';
import { InMemorySocialVideoRepository } from '../testing/in-memory-social-video.repository.js';
import { SocialVideoReviewService } from './social-video-review.service.js';

const NOW = new Date('2026-12-11T02:00:00.000Z');
const FAMILIES = {
  families: async () => [
    { family: 'PVC AW', categories: [] },
    { family: 'FITTING PVC', categories: [] },
  ],
};

const pulled = (sourceId: string, day: string): PulledVideo => ({
  sourceId,
  permalink: `https://www.instagram.com/reel/${sourceId}/`,
  caption: `keterangan ${sourceId}`,
  thumbnailUrl: null,
  mediaKind: 'reel',
  publishedAt: new Date(`2026-11-${day}T03:00:00.000Z`),
});

async function setup(connected = true) {
  const videos = new InMemorySocialVideoRepository();
  await videos.applyPull({
    added: [pulled('a', '01'), pulled('b', '02'), pulled('c', '03')],
    refreshed: [],
  });
  const service = new SocialVideoReviewService(
    videos,
    FAMILIES,
    () => connected,
    () => NOW,
  );
  return { videos, service, library: new MysqlVideoLibrary(videos) };
}

describe('antrean video', () => {
  it('menyebut jumlah per status dan keluarga yang boleh dipilih', async () => {
    const { service, videos } = await setup();
    await service.review(
      videos.bySource('a').id,
      { status: 'hidden', families: [], topics: [] },
      'ADMIN',
    );

    const board = await service.board('pending');
    expect(board.counts).toEqual({ pending: 2, approved: 0, hidden: 1 });
    expect(board.families).toEqual(['PVC AW', 'FITTING PVC']);
    expect(board.videos.map((card) => card.caption)).toEqual(['keterangan c', 'keterangan b']);
  });

  it('mengatakan apakah akun sudah tersambung dan kapan terakhir ditarik', async () => {
    const { service, videos } = await setup(false);
    expect(await service.board('pending')).toMatchObject({ connected: false, lastSync: null });

    await videos.recordSync({
      startedAt: NOW,
      finishedAt: NOW,
      outcome: 'failed',
      failure: 'auth',
      fetched: 0,
      added: 0,
    });
    expect((await service.board('pending')).lastSync).toEqual({
      at: NOW.toISOString(),
      outcome: 'failed',
      failure: 'auth',
      added: 0,
    });
  });

  it('alamat CDN Instagram tidak pernah dikirim ke layar', async () => {
    const { service, videos } = await setup();
    await videos.applyPull({
      added: [{ ...pulled('d', '04'), thumbnailUrl: 'https://scontent.cdninstagram.com/d.jpg' }],
      refreshed: [],
    });

    const board = await service.board('pending');
    expect(JSON.stringify(board)).not.toContain('cdninstagram');
    expect(board.videos[0]!.thumbnailUrl).toBeNull();
  });
});

describe('keputusan', () => {
  it('menyetujui menyimpan tag pilihan orang', async () => {
    const { service, videos } = await setup();
    const id = videos.bySource('a').id;

    expect(
      await service.review(
        id,
        { status: 'approved', families: ['PVC AW'], topics: ['installation'] },
        'ADMIN',
      ),
    ).toBe('saved');
    expect(videos.bySource('a')).toMatchObject({
      status: 'approved',
      tags: { families: ['PVC AW'], topics: ['installation'] },
    });
  });

  it('keluarga di luar katalog ditolak dan tidak ada yang tersimpan', async () => {
    const { service, videos } = await setup();
    const id = videos.bySource('a').id;

    expect(
      await service.review(
        id,
        { status: 'approved', families: ['PIPA EMAS'], topics: [] },
        'ADMIN',
      ),
    ).toBe('unknown_family');
    expect(videos.bySource('a').status).toBe('pending');
  });

  it('menyetujui tanpa tag ditolak', async () => {
    const { service, videos } = await setup();
    expect(
      await service.review(
        videos.bySource('a').id,
        { status: 'approved', families: [], topics: [] },
        'ADMIN',
      ),
    ).toBe('untagged');
  });

  it('video yang tidak ada', async () => {
    const { service } = await setup();
    expect(
      await service.review(
        '01V1DE09999999999999999999',
        { status: 'hidden', families: [], topics: [] },
        'ADMIN',
      ),
    ).toBe('not_found');
  });
});

describe('pustaka untuk modul lain (VIDEO_LIBRARY)', () => {
  it('kosong selama belum ada yang disetujui orang — saran mesin tidak pernah cukup', async () => {
    const { videos, library } = await setup();
    await videos.saveSuggestion(videos.bySource('a').id, {
      families: ['PVC AW'],
      topics: ['product'],
    });

    expect(await library.approved()).toEqual([]);
  });

  it('hanya yang disetujui, terbaru dulu, dengan tag yang dikonfirmasi', async () => {
    const { service, videos, library } = await setup();
    for (const source of ['a', 'c']) {
      await service.review(
        videos.bySource(source).id,
        { status: 'approved', families: ['PVC AW'], topics: ['usage'] },
        'ADMIN',
      );
    }
    await videos.markThumbnailStored(videos.bySource('c').id, 'image/jpeg');

    const approved = await library.approved();
    expect(approved.map((video) => video.caption)).toEqual(['keterangan c', 'keterangan a']);
    expect(approved[0]).toEqual({
      id: videos.bySource('c').id,
      permalink: 'https://www.instagram.com/reel/c/',
      caption: 'keterangan c',
      thumbnailUrl: `/api/v1/videos/${videos.bySource('c').id}/thumbnail`,
      publishedAt: '2026-11-03T03:00:00.000Z',
      families: ['PVC AW'],
      topics: ['usage'],
    });
    expect(approved[1]!.thumbnailUrl).toBeNull();
  });

  it('video yang disetujui lalu dihapus dari Instagram tidak lagi keluar', async () => {
    const { service, videos, library } = await setup();
    await service.review(
      videos.bySource('a').id,
      { status: 'approved', families: [], topics: ['product'] },
      'ADMIN',
    );
    await videos.markGoneExcept(['b', 'c'], NOW);

    expect(await library.approved()).toEqual([]);
  });

  it('yang disembunyikan tidak keluar', async () => {
    const { service, videos, library } = await setup();
    const id = videos.bySource('a').id;
    await service.review(id, { status: 'approved', families: [], topics: ['product'] }, 'ADMIN');
    await service.review(id, { status: 'hidden', families: [], topics: ['product'] }, 'ADMIN');

    expect(await library.approved()).toEqual([]);
  });
});
