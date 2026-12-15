import { describe, expect, it, vi } from 'vitest';
import type { TextEncoder } from '../../ai/domain/text-encoder.port.js';
import type { LibraryVideo, VideoLibrary } from '../domain/video-library.port.js';
import { InMemoryVideoLibrary } from '../infrastructure/in-memory-video-library.js';
import { VideoRecommendationService } from './video-recommendation.service.js';

function video(over: Partial<LibraryVideo> & { id: string }): LibraryVideo {
  return {
    permalink: `https://www.instagram.com/reel/${over.id}/`,
    caption: 'Cara menyambung pipa dengan lem\n#pralon',
    thumbnailUrl: null,
    publishedAt: '2026-11-01T00:00:00Z',
    families: ['pvc aw'],
    topics: ['installation'],
    ...over,
  };
}

/** Penyandi palsu: vektor dua dimensi yang ditentukan per teks — kemiripannya bisa dihitung di kepala. */
function encoderOf(vectors: Readonly<Record<string, readonly [number, number]>>): TextEncoder & {
  encode: ReturnType<typeof vi.fn>;
} {
  return {
    id: 'fake-encoder',
    encode: vi.fn(async (texts: readonly string[]) =>
      texts.map((text) => Float32Array.from(vectors[text] ?? [0, 0])),
    ),
  };
}

const ASK = { families: ['pvc aw'], topics: ['installation'] as const };

describe('VideoRecommendationService', () => {
  it('pustaka kosong → tidak ada video, dan penyandi tidak disentuh', async () => {
    const encoder = encoderOf({});
    const service = new VideoRecommendationService(new InMemoryVideoLibrary(), encoder);
    expect(await service.recommend({ ask: ASK, question: null })).toEqual([]);
    await service.settled();
    expect(encoder.encode).not.toHaveBeenCalled();
  });

  it('tanpa topik yang diinginkan, pustaka pun tidak dibaca', async () => {
    const library = { approved: vi.fn(async () => [video({ id: 'a' })]) };
    const service = new VideoRecommendationService(library, null);
    expect(await service.recommend({ ask: { families: [], topics: [] }, question: null })).toEqual(
      [],
    );
    expect(library.approved).not.toHaveBeenCalled();
  });

  it('mengembalikan data kartu — tanpa caption; judul dari baris pertamanya', async () => {
    const service = new VideoRecommendationService(
      new InMemoryVideoLibrary([video({ id: 'a', thumbnailUrl: '/media/a.jpg' })]),
      null,
    );
    const videos = await service.recommend({ ask: ASK, question: null });
    expect(videos).toEqual([
      {
        id: 'a',
        permalink: 'https://www.instagram.com/reel/a/',
        thumbnailUrl: '/media/a.jpg',
        title: 'Cara menyambung pipa dengan lem',
        topic: 'installation',
      },
    ]);
    expect(JSON.stringify(videos)).not.toContain('#pralon');
  });

  it('video yang tautannya bukan Instagram tidak pernah ditawarkan', async () => {
    const service = new VideoRecommendationService(
      new InMemoryVideoLibrary([
        video({ id: 'bad', permalink: 'https://example.com/reel/bad/' }),
        video({ id: 'js', permalink: 'javascript:alert(1)' }),
      ]),
      null,
    );
    expect(await service.recommend({ ask: ASK, question: null })).toEqual([]);
  });

  it('kemiripan makna dipakai setelah caption tersandi di latar; sebelum itu hanya tag', async () => {
    const vectors: Readonly<Record<string, readonly [number, number]>> = {
      'pasang rubber ring': [1, 0],
      'gudang penyimpanan': [0, 1],
    };
    // Penyandi yang baru menjawab setelah dilepas — seperti penyandi sungguhan yang butuh waktu.
    let open: () => void = () => {};
    const gate = new Promise<void>((resolve) => (open = resolve));
    const encoder = {
      id: 'fake-encoder',
      encode: vi.fn(async (texts: readonly string[]) => {
        await gate;
        return texts.map((text) => Float32Array.from(vectors[text] ?? [0, 0]));
      }),
    };
    const library = new InMemoryVideoLibrary([
      video({ id: 'ring', families: [], caption: 'Pasang rubber ring' }),
      video({ id: 'gudang', families: [], caption: 'Gudang penyimpanan' }),
    ]);
    const service = new VideoRecommendationService(library, encoder);
    const request = {
      ask: { families: [], topics: ['installation'] as const },
      question: { encoderId: 'fake-encoder', vector: Float32Array.from([1, 0]) },
    };

    // Giliran pertama tidak menunggu penyandian caption: tanpa vektor, tanpa keluarga → kosong.
    expect(await service.recommend(request)).toEqual([]);
    open();
    await service.settled();
    expect((await service.recommend(request)).map((v) => v.id)).toEqual(['ring']);
    // Caption disandikan sekali, dua-dua — bukan sekali per giliran.
    expect(encoder.encode).toHaveBeenCalledTimes(1);
  });

  it('vektor pertanyaan dari penyandi lain tidak dibandingkan', async () => {
    const encoder = encoderOf({ 'pasang rubber ring': [1, 0] });
    const service = new VideoRecommendationService(
      new InMemoryVideoLibrary([
        video({ id: 'ring', families: [], caption: 'Pasang rubber ring' }),
      ]),
      encoder,
    );
    const request = {
      ask: { families: [], topics: ['installation'] as const },
      question: { encoderId: 'hashed-trigram-v1', vector: Float32Array.from([1, 0]) },
    };
    await service.recommend(request);
    await service.settled();
    expect(await service.recommend(request)).toEqual([]);
  });

  it('daftar yang disetujui disimpan di memori sampai TTL lewat; yang kedaluwarsa dimuat ulang di latar', async () => {
    let clock = 0;
    const approved = vi.fn(async (): Promise<readonly LibraryVideo[]> => [video({ id: 'a' })]);
    const service = new VideoRecommendationService({ approved }, null, null, {
      ttlMs: 1_000,
      now: () => clock,
    });
    await service.recommend({ ask: ASK, question: null });
    await service.recommend({ ask: ASK, question: null });
    expect(approved).toHaveBeenCalledTimes(1);

    clock = 1_500;
    approved.mockResolvedValueOnce([video({ id: 'b' })]);
    // Giliran ini masih memakai daftar lama; pemuatan ulangnya tidak ditunggu.
    expect((await service.recommend({ ask: ASK, question: null })).map((v) => v.id)).toEqual(['a']);
    await service.settled();
    expect(approved).toHaveBeenCalledTimes(2);
    expect((await service.recommend({ ask: ASK, question: null })).map((v) => v.id)).toEqual(['b']);
  });

  it('pustaka yang gagal dibaca → tanpa video, tanpa galat, dan tidak dicoba lagi sebelum TTL', async () => {
    const library: VideoLibrary = { approved: vi.fn(async () => Promise.reject(new Error('db'))) };
    const service = new VideoRecommendationService(library, null);
    expect(await service.recommend({ ask: ASK, question: null })).toEqual([]);
    expect(await service.recommend({ ask: ASK, question: null })).toEqual([]);
    expect(library.approved).toHaveBeenCalledTimes(1);
  });

  it('pustaka yang lambat tidak menahan giliran lebih lama dari anggarannya', async () => {
    let release: (videos: readonly LibraryVideo[]) => void = () => {};
    const library: VideoLibrary = {
      approved: () => new Promise((resolve) => (release = resolve)),
    };
    const service = new VideoRecommendationService(library, null, null, { loadBudgetMs: 5 });
    expect(await service.recommend({ ask: ASK, question: null })).toEqual([]);
    release([video({ id: 'a' })]);
    await service.settled();
    expect((await service.recommend({ ask: ASK, question: null })).map((v) => v.id)).toEqual(['a']);
  });

  it('penyandi yang tumbang saat menyandikan caption tidak menggagalkan rekomendasi lewat tag', async () => {
    const encoder: TextEncoder = {
      id: 'fake-encoder',
      encode: vi.fn(async () => Promise.reject(new Error('ollama down'))),
    };
    const service = new VideoRecommendationService(
      new InMemoryVideoLibrary([video({ id: 'a' })]),
      encoder,
    );
    await service.recommend({ ask: ASK, question: null });
    await service.settled();
    expect((await service.recommend({ ask: ASK, question: null })).map((v) => v.id)).toEqual(['a']);
  });
});
