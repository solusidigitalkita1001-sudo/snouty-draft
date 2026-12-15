import { describe, expect, it } from 'vitest';
import type { LibraryVideo, VideoTopic } from './video-library.port.js';
import {
  MAX_RECOMMENDED_VIDEOS,
  SIMILARITY_BAR,
  familyOverlap,
  matchVideos,
  plausibleVideos,
  type VideoCandidate,
} from './video-match.js';

function video(
  id: string,
  families: readonly string[],
  topics: readonly VideoTopic[],
  publishedAt = '2026-11-01T00:00:00Z',
): LibraryVideo {
  return {
    id,
    permalink: `https://www.instagram.com/reel/${id}/`,
    caption: `caption ${id}`,
    thumbnailUrl: null,
    publishedAt,
    families,
    topics,
  };
}

const candidate = (v: LibraryVideo, similarity: number | null = null): VideoCandidate => ({
  video: v,
  similarity,
});

const ids = (matches: readonly { video: LibraryVideo }[]) => matches.map((m) => m.video.id);

describe('familyOverlap', () => {
  it('keluarga yang sama = 1, tanpa peduli huruf besar dan spasi', () => {
    expect(familyOverlap(['pvc aw'], ['PVC  AW'])).toBe(1);
  });

  it('keluarga berkerabat (satu nama memuat kata nama lainnya) = 0,5', () => {
    expect(familyOverlap(['pvc'], ['PVC AW'])).toBe(0.5);
    expect(familyOverlap(['fitting pvc'], ['pvc'])).toBe(0.5);
  });

  it('keluarga lain = 0; "pvc d" bukan kerabat "pvc aw"', () => {
    expect(familyOverlap(['hdpe'], ['PVC AW'])).toBe(0);
    expect(familyOverlap(['pvc d'], ['pvc aw'])).toBe(0);
    expect(familyOverlap([], ['pvc aw'])).toBe(0);
  });
});

describe('matchVideos — pagar relevansi', () => {
  it('pustaka kosong → tidak ada rekomendasi', () => {
    expect(matchVideos({ families: ['pvc aw'], topics: ['installation'] }, [])).toEqual([]);
  });

  it('tanpa topik yang diinginkan → tidak ada rekomendasi, semirip apa pun caption-nya', () => {
    const v = video('a', ['pvc aw'], ['installation']);
    expect(matchVideos({ families: ['pvc aw'], topics: [] }, [candidate(v, 0.99)])).toEqual([]);
  });

  it('keluarga bersinggungan dan topik pas → cocok tanpa kemiripan (penyandi tidak tersedia)', () => {
    const v = video('a', ['PVC AW'], ['installation']);
    const matches = matchVideos({ families: ['pvc aw'], topics: ['installation'] }, [candidate(v)]);
    expect(ids(matches)).toEqual(['a']);
    expect(matches[0]).toMatchObject({ topic: 'installation', familyOverlap: 1, topicFit: true });
  });

  it('topik video bukan yang diinginkan → gugur walau keluarganya sama', () => {
    const v = video('a', ['pvc aw'], ['installation']);
    expect(matchVideos({ families: ['pvc aw'], topics: ['product'] }, [candidate(v, 0.9)])).toEqual(
      [],
    );
  });

  it('video keluarga lain gugur walau topiknya pas dan caption-nya mirip', () => {
    const v = video('a', ['hdpe'], ['installation']);
    expect(
      matchVideos({ families: ['pvc aw'], topics: ['installation'] }, [candidate(v, 0.95)]),
    ).toEqual([]);
  });

  it('pertanyaan tanpa nama produk: topik pas saja belum cukup — butuh kemiripan di atas ambang', () => {
    const v = video('a', ['pvc aw'], ['installation']);
    const ask = { families: [], topics: ['installation'] as const };
    expect(matchVideos(ask, [candidate(v)])).toEqual([]);
    expect(matchVideos(ask, [candidate(v, SIMILARITY_BAR - 0.01)])).toEqual([]);
    expect(ids(matchVideos(ask, [candidate(v, SIMILARITY_BAR)]))).toEqual(['a']);
  });

  it('video tanpa tag keluarga: topik pas + kemiripan di atas ambang', () => {
    const v = video('a', [], ['usage']);
    const ask = { families: ['hdpe'], topics: ['usage'] as const };
    expect(matchVideos(ask, [candidate(v, 0.4)])).toEqual([]);
    expect(ids(matchVideos(ask, [candidate(v, 0.7)]))).toEqual(['a']);
  });

  it('video tanpa tag topik butuh keluarga bersinggungan DAN kemiripan', () => {
    const tagged = video('a', ['pvc aw'], []);
    const bare = video('b', [], []);
    const ask = { families: ['pvc aw'], topics: ['product'] as const };
    expect(matchVideos(ask, [candidate(tagged)])).toEqual([]);
    expect(matchVideos(ask, [candidate(bare, 0.95)])).toEqual([]);
    const matches = matchVideos(ask, [candidate(tagged, 0.8)]);
    expect(ids(matches)).toEqual(['a']);
    // Topik di kartu adalah topik pertanyaannya — videonya sendiri tidak punya tag.
    expect(matches[0]?.topic).toBe('product');
  });

  it('video yang sudah ditawarkan di percakapan ini tidak ditawarkan lagi', () => {
    const v = video('a', ['pvc aw'], ['installation']);
    expect(
      matchVideos({ families: ['pvc aw'], topics: ['installation'], shown: ['a'] }, [candidate(v)]),
    ).toEqual([]);
  });
});

describe('matchVideos — peringkat', () => {
  const ask = { families: ['pvc aw'], topics: ['installation'] as const };

  it('paling banyak dua', () => {
    const many = ['a', 'b', 'c', 'd'].map((id) =>
      candidate(video(id, ['pvc aw'], ['installation'])),
    );
    expect(matchVideos(ask, many)).toHaveLength(MAX_RECOMMENDED_VIDEOS);
    expect(MAX_RECOMMENDED_VIDEOS).toBe(2);
  });

  it('keluarga yang sama mendahului keluarga berkerabat, walau yang berkerabat lebih mirip dan lebih baru', () => {
    const exact = candidate(
      video('exact', ['pvc aw'], ['installation'], '2026-01-01T00:00:00Z'),
      0.6,
    );
    const kin = candidate(video('kin', ['pvc'], ['installation'], '2026-12-01T00:00:00Z'), 0.9);
    expect(ids(matchVideos(ask, [kin, exact]))).toEqual(['exact', 'kin']);
  });

  it('topik yang pas mendahului video tanpa tag topik', () => {
    const fit = candidate(video('fit', ['pvc aw'], ['installation']), 0.6);
    const untagged = candidate(video('untagged', ['pvc aw'], []), 0.9);
    expect(ids(matchVideos(ask, [untagged, fit]))).toEqual(['fit', 'untagged']);
  });

  it('setara di tag → yang lebih mirip maknanya dulu; setara lagi → yang terbaru', () => {
    const a = candidate(video('a', ['pvc aw'], ['installation'], '2026-03-01T00:00:00Z'), 0.71);
    const b = candidate(video('b', ['pvc aw'], ['installation'], '2026-02-01T00:00:00Z'), 0.84);
    const c = candidate(video('c', ['pvc aw'], ['installation'], '2026-09-01T00:00:00Z'), 0.712);
    expect(ids(matchVideos(ask, [a, b, c]))).toEqual(['b', 'c']);
  });

  it('topik di kartu mengikuti urutan preferensi pertanyaan', () => {
    const v = candidate(video('a', ['pvc aw'], ['usage', 'installation']));
    const [match] = matchVideos({ families: ['pvc aw'], topics: ['installation', 'usage'] }, [v]);
    expect(match?.topic).toBe('installation');
  });
});

describe('plausibleVideos — sebelum penyandi disentuh', () => {
  it('membuang yang pasti gugur di tag, menyisakan yang masih mungkin', () => {
    const library = [
      video('fit', ['pvc aw'], ['installation']),
      video('wrong-topic', ['pvc aw'], ['product']),
      video('wrong-family', ['hdpe'], ['installation']),
      video('no-family', [], ['installation']),
      video('bare', [], []),
      video('shown', ['pvc aw'], ['installation']),
    ];
    const ask = { families: ['pvc aw'], topics: ['installation'] as const, shown: ['shown'] };
    expect(plausibleVideos(ask, library).map((v) => v.id)).toEqual(['fit', 'no-family']);
    expect(plausibleVideos({ families: [], topics: [] }, library)).toEqual([]);
  });
});
