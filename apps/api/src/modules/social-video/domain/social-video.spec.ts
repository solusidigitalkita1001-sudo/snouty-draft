/**
 * P41-02 — aturan pustaka video: penarikan idempoten yang tidak menyentuh keputusan orang, dan
 * keputusan yang hanya memakai keluarga produk dari katalog.
 */
import { describe, expect, it } from 'vitest';
import {
  normalizedTags,
  planPull,
  reviewProblem,
  thumbnailPathOf,
  type KnownVideo,
  type PulledVideo,
} from './social-video.js';

const pulled = (sourceId: string, caption = 'keterangan'): PulledVideo => ({
  sourceId,
  permalink: `https://www.instagram.com/reel/${sourceId}/`,
  caption,
  thumbnailUrl: null,
  mediaKind: 'reel',
  publishedAt: new Date('2026-11-20T03:15:27.000Z'),
});

const known = (
  sourceId: string,
  status: KnownVideo['status'],
  caption = 'keterangan',
): KnownVideo => ({ id: `ID-${sourceId}`, sourceId, caption, status });

describe('rencana penarikan', () => {
  it('video yang belum dikenal ditambahkan', () => {
    const plan = planPull([], [pulled('a'), pulled('b')]);
    expect(plan.added.map((v) => v.sourceId)).toEqual(['a', 'b']);
    expect(plan.refreshed).toEqual([]);
  });

  it('ditarik dua kali: yang kedua tidak menambah apa pun', () => {
    const second = planPull(
      [known('a', 'pending'), known('b', 'pending')],
      [pulled('a'), pulled('b')],
    );
    expect(second.added).toEqual([]);
    expect(second.refreshed.map((c) => c.id)).toEqual(['ID-a', 'ID-b']);
    expect(second.refreshed.every((c) => !c.resuggest)).toBe(true);
  });

  it('media yang sama dua kali dalam satu tarikan dihitung sekali', () => {
    expect(planPull([], [pulled('a'), pulled('a')]).added).toHaveLength(1);
  });

  it('keterangan video yang masih menunggu berubah → sarannya dihitung ulang', () => {
    const plan = planPull([known('a', 'pending', 'lama')], [pulled('a', 'baru')]);
    expect(plan.refreshed[0]).toMatchObject({ id: 'ID-a', resuggest: true });
  });

  it('keterangan video yang SUDAH DISETUJUI berubah → tidak ada yang dihitung ulang', () => {
    const plan = planPull([known('a', 'approved', 'lama')], [pulled('a', 'baru')]);
    expect(plan.refreshed[0]).toMatchObject({ id: 'ID-a', resuggest: false });
  });

  it('video yang disembunyikan juga tidak disentuh sarannya', () => {
    const plan = planPull([known('a', 'hidden', 'lama')], [pulled('a', 'baru')]);
    expect(plan.refreshed[0]?.resuggest).toBe(false);
  });
});

describe('keputusan orang', () => {
  const CATALOG = ['PVC AW', 'PVC D', 'FITTING PVC'];

  it('keluarga di luar katalog ditolak — nama keluarga tidak pernah dikarang', () => {
    expect(
      reviewProblem({ status: 'approved', families: ['PVC AW', 'PIPA EMAS'], topics: [] }, CATALOG),
    ).toBe('unknown_family');
  });

  it('menyetujui tanpa satu tag pun ditolak', () => {
    expect(reviewProblem({ status: 'approved', families: [], topics: [] }, CATALOG)).toBe(
      'untagged',
    );
  });

  it('menyembunyikan tidak butuh tag', () => {
    expect(reviewProblem({ status: 'hidden', families: [], topics: [] }, CATALOG)).toBeNull();
  });

  it('satu topik saja sudah cukup untuk disetujui', () => {
    expect(
      reviewProblem({ status: 'approved', families: [], topics: ['installation'] }, CATALOG),
    ).toBeNull();
  });

  it('tanpa katalog aktif tidak ada keluarga yang bisa dipilih', () => {
    expect(reviewProblem({ status: 'approved', families: ['PVC AW'], topics: [] }, [])).toBe(
      'unknown_family',
    );
  });

  it('tag disimpan tanpa kembaran dan dalam urutan tetap', () => {
    expect(
      normalizedTags({
        families: ['PVC D', 'PVC AW', 'PVC D'],
        topics: ['usage', 'product', 'usage'],
      }),
    ).toEqual({ families: ['PVC AW', 'PVC D'], topics: ['product', 'usage'] });
  });
});

describe('sampul', () => {
  it('alamatnya selalu milik origin sendiri, tidak pernah CDN Instagram', () => {
    expect(thumbnailPathOf({ id: '01V1DE00000000000000000001', thumbnailMime: 'image/jpeg' })).toBe(
      '/api/v1/videos/01V1DE00000000000000000001/thumbnail',
    );
  });

  it('tanpa salinan tidak ada alamat', () => {
    expect(thumbnailPathOf({ id: '01V1DE00000000000000000001', thumbnailMime: null })).toBeNull();
  });
});
