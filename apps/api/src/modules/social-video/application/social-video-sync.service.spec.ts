/**
 * P41-02 — penarikan video: idempoten, tidak menyentuh keputusan orang, diam tanpa akun
 * tersambung, dan kegagalannya terlihat.
 */
import type { Logger } from 'pino';
import { describe, expect, it } from 'vitest';
import type { PulledVideo } from '../domain/social-video.js';
import type { ThumbnailStore } from '../domain/thumbnail-store.port.js';
import type { PullResult, VideoSource } from '../domain/video-source.port.js';
import { InMemorySocialVideoRepository } from '../testing/in-memory-social-video.repository.js';
import { SocialVideoSyncService } from './social-video-sync.service.js';
import type { TagSuggester } from './tag-suggester.js';

const NOW = new Date('2026-12-11T02:00:00.000Z');
const FAMILIES = { families: async () => [{ family: 'PVC AW', categories: [] }] };

const video = (sourceId: string, caption = `keterangan ${sourceId}`): PulledVideo => ({
  sourceId,
  permalink: `https://www.instagram.com/reel/${sourceId}/`,
  caption,
  thumbnailUrl: `https://scontent.cdninstagram.com/${sourceId}.jpg`,
  mediaKind: 'reel',
  publishedAt: new Date('2026-11-20T03:15:27.000Z'),
});

const ok = (
  videos: readonly PulledVideo[],
  over: { complete?: boolean; mediaSeen?: number } = {},
): PullResult => ({
  kind: 'ok',
  videos,
  mediaSeen: over.mediaSeen ?? videos.length + 2,
  complete: over.complete ?? true,
});

class FakeSource implements VideoSource {
  pulls = 0;
  constructor(
    public next: PullResult,
    readonly connected = true,
  ) {}
  async pull(): Promise<PullResult> {
    this.pulls += 1;
    return this.next;
  }
}

class FakeLog {
  readonly lines: { level: string; message: string; fields: unknown }[] = [];
  info(a: unknown, b?: string) {
    this.push('info', a, b);
  }
  warn(a: unknown, b?: string) {
    this.push('warn', a, b);
  }
  private push(level: string, a: unknown, b?: string) {
    this.lines.push({ level, message: typeof a === 'string' ? a : (b ?? ''), fields: a });
  }
}

function setup(
  source: VideoSource,
  options: {
    suggest?: TagSuggester['suggest'] | null;
    thumbnails?: Partial<ThumbnailStore>;
  } = {},
) {
  const videos = new InMemorySocialVideoRepository();
  const log = new FakeLog();
  const suggested: string[] = [];
  const suggester = {
    available: options.suggest !== null,
    suggest:
      options.suggest ??
      (async (caption: string) => {
        suggested.push(caption);
        return { families: ['PVC AW'], topics: ['installation' as const] };
      }),
  } as unknown as TagSuggester;
  const stored: string[] = [];
  const thumbnails: ThumbnailStore = {
    save: async (id) => {
      stored.push(id);
      return 'image/jpeg';
    },
    pathOf: (id) => id,
    ...options.thumbnails,
  };
  const service = new SocialVideoSyncService(
    source,
    videos,
    suggester,
    FAMILIES,
    thumbnails,
    log as unknown as Logger,
    () => NOW,
  );
  return { service, videos, log, suggested, stored };
}

describe('tanpa akun tersambung', () => {
  it('tidak menarik apa pun, tidak mencatat penarikan, dan mengatakannya sekali saja', async () => {
    const source = new FakeSource({ kind: 'not_connected' }, false);
    const { service, videos, log } = setup(source);

    expect(await service.sync()).toEqual({ kind: 'not_connected' });
    expect(await service.sync()).toEqual({ kind: 'not_connected' });
    expect(await service.sync()).toEqual({ kind: 'not_connected' });

    expect(source.pulls).toBe(0);
    expect(videos.rows).toEqual([]);
    expect(videos.syncs).toEqual([]);
    expect(log.lines).toHaveLength(1);
    expect(log.lines[0]!.message).toMatch(/belum disambungkan/);
  });
});

describe('penarikan', () => {
  it('video baru masuk sebagai menunggu diperiksa, tanpa tag', async () => {
    const { service, videos } = setup(new FakeSource(ok([video('a'), video('b')])));

    expect(await service.sync()).toEqual({ kind: 'ok', fetched: 2, added: 2 });
    expect(videos.rows.map((row) => [row.sourceId, row.status, row.tags])).toEqual([
      ['a', 'pending', { families: [], topics: [] }],
      ['b', 'pending', { families: [], topics: [] }],
    ]);
    expect(videos.syncs.at(-1)).toMatchObject({ outcome: 'ok', fetched: 2, added: 2 });
  });

  it('ditarik dua kali tidak menggandakan apa pun', async () => {
    const { service, videos } = setup(new FakeSource(ok([video('a'), video('b')])));
    await service.sync();
    const ids = videos.rows.map((row) => row.id);

    expect(await service.sync()).toEqual({ kind: 'ok', fetched: 2, added: 0 });
    expect(videos.rows.map((row) => row.id)).toEqual(ids);
  });

  it('keterangan berubah: video yang disetujui memperbarui keterangannya dan MEMPERTAHANKAN tagnya', async () => {
    const source = new FakeSource(ok([video('a', 'lama')]));
    const { service, videos } = setup(source);
    await service.sync();
    const id = videos.bySource('a').id;
    await videos.saveReview(id, {
      status: 'approved',
      families: ['PVC AW'],
      topics: ['installation'],
    });

    source.next = ok([video('a', 'keterangan baru yang disunting')]);
    await service.sync();
    await service.enrich();

    expect(videos.bySource('a')).toMatchObject({
      caption: 'keterangan baru yang disunting',
      status: 'approved',
      tags: { families: ['PVC AW'], topics: ['installation'] },
    });
  });

  it('video yang hilang dari Instagram ditandai, dan kembali bila muncul lagi', async () => {
    const source = new FakeSource(ok([video('a'), video('b')]));
    const { service, videos } = setup(source);
    await service.sync();

    source.next = ok([video('a')]);
    await service.sync();
    expect(videos.bySource('b').goneAt).toEqual(NOW);
    expect(videos.bySource('a').goneAt).toBeNull();

    source.next = ok([video('a'), video('b')]);
    await service.sync();
    expect(videos.bySource('b').goneAt).toBeNull();
  });

  it('tarikan yang tidak lengkap tidak menyimpulkan apa pun hilang', async () => {
    const source = new FakeSource(ok([video('a'), video('b')]));
    const { service, videos } = setup(source);
    await service.sync();

    source.next = ok([video('a')], { complete: false });
    await service.sync();
    expect(videos.bySource('b').goneAt).toBeNull();
  });

  it('jawaban tanpa satu media pun tidak menghapus seluruh pustaka', async () => {
    const source = new FakeSource(ok([video('a')]));
    const { service, videos } = setup(source);
    await service.sync();

    source.next = ok([], { mediaSeen: 0 });
    await service.sync();
    expect(videos.bySource('a').goneAt).toBeNull();
  });

  it('kegagalan dicatat dengan sebabnya dan tidak mengubah pustaka', async () => {
    const source = new FakeSource(ok([video('a')]));
    const { service, videos, log } = setup(source);
    await service.sync();

    source.next = { kind: 'failed', reason: 'auth' };
    expect(await service.sync()).toEqual({ kind: 'failed', reason: 'auth' });
    expect(videos.rows).toHaveLength(1);
    expect(videos.syncs.at(-1)).toMatchObject({ outcome: 'failed', failure: 'auth' });
    expect(log.lines.at(-1)).toMatchObject({ level: 'warn', fields: { reason: 'auth' } });
  });

  it('penarikan kedua saat yang pertama masih berjalan tidak memulai yang baru', async () => {
    let release: (result: PullResult) => void = () => {};
    const source: VideoSource = {
      connected: true,
      pull: () => new Promise<PullResult>((resolve) => (release = resolve)),
    };
    const { service } = setup(source);

    const first = service.sync();
    expect(await service.sync()).toEqual({ kind: 'busy' });
    release(ok([video('a')]));
    expect(await first).toMatchObject({ kind: 'ok', added: 1 });
  });
});

describe('sampul dan saran tag menyusul', () => {
  it('video baru mendapat salinan sampul dan saran tag — sarannya tidak menjadi tag', async () => {
    const { service, videos, stored } = setup(new FakeSource(ok([video('a')])));
    await service.sync();
    await service.enrich();

    const row = videos.bySource('a');
    expect(stored).toEqual([row.id]);
    expect(row.thumbnailMime).toBe('image/jpeg');
    expect(row.suggested).toEqual({ families: ['PVC AW'], topics: ['installation'] });
    expect(row.tags).toEqual({ families: [], topics: [] });
    expect(row.status).toBe('pending');
  });

  it('saran dihitung sekali; baru dihitung ulang bila keterangan video yang menunggu berubah', async () => {
    const source = new FakeSource(ok([video('a', 'lama')]));
    const { service, suggested } = setup(source);
    await service.sync();
    await service.enrich();
    await service.sync();
    await service.enrich();
    expect(suggested).toEqual(['lama']);

    source.next = ok([video('a', 'baru')]);
    await service.sync();
    await service.enrich();
    expect(suggested).toEqual(['lama', 'baru']);
  });

  it('tanpa penyandi video tetap masuk antrean, hanya tanpa saran', async () => {
    const { service, videos } = setup(new FakeSource(ok([video('a')])), { suggest: null });
    await service.sync();
    await service.enrich();

    expect(videos.bySource('a')).toMatchObject({ status: 'pending', suggested: null });
  });

  it('sampul yang gagal diunduh tidak menghentikan saran, dan dicoba lagi nanti', async () => {
    const { service, videos } = setup(new FakeSource(ok([video('a')])), {
      thumbnails: { save: async () => null },
    });
    await service.sync();
    await service.enrich();

    expect(videos.bySource('a').thumbnailMime).toBeNull();
    expect(videos.bySource('a').suggested).not.toBeNull();
    expect(await videos.awaitingThumbnail(10)).toHaveLength(1);
  });

  it('galat di tengah tidak pernah keluar dari enrich', async () => {
    const { service, log } = setup(new FakeSource(ok([video('a')])), {
      suggest: async () => {
        throw new Error('penyandi mati');
      },
    });
    await service.sync();

    await expect(service.enrich()).resolves.toBeUndefined();
    expect(log.lines.at(-1)!.level).toBe('warn');
  });
});
