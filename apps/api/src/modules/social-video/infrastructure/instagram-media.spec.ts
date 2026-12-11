/**
 * P41-02 — jawaban API Instagram menjadi video. Fixture mengikuti bentuk yang diverifikasi dari
 * dokumentasi Meta (docs/SOCIAL_VIDEO.md §2): `data[]` dengan field yang diminta, `paging`
 * berkursor, zona waktu ditulis `+0000`.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MEDIA_FIELDS, MediaPageSchema, videoOf } from './instagram-media.js';

const page = MediaPageSchema.parse(
  JSON.parse(readFileSync(new URL('./fixtures/media-page.json', import.meta.url), 'utf8')),
);
const videos = page.data.map(videoOf);

const reel = {
  id: '1',
  caption: 'x',
  media_type: 'VIDEO',
  media_product_type: 'REELS',
  permalink: 'https://www.instagram.com/reel/abc/',
  timestamp: '2026-11-20T03:15:27+0000',
};

describe('pemetaan media Instagram', () => {
  it('reel menjadi video lengkap dengan tautan, sampul, dan waktu terbitnya', () => {
    expect(videos[0]).toEqual({
      sourceId: '17895695668004550',
      permalink: 'https://www.instagram.com/reel/CxAbCdEfGhI/',
      caption: 'Cara menyambung pipa PVC AW dengan lem yang benar #pralon',
      thumbnailUrl: 'https://scontent.cdninstagram.com/v/t51.2885-15/thumb-1.jpg?oe=6789ABCD',
      mediaKind: 'reel',
      publishedAt: new Date('2026-11-20T03:15:27.000Z'),
    });
  });

  it('video feed tanpa keterangan tetap disimpan, dengan keterangan kosong', () => {
    expect(videos[3]).toMatchObject({ mediaKind: 'video', caption: '' });
  });

  it('video tanpa media_product_type dianggap video feed — field itu tidak selalu dikirim', () => {
    expect(videos[5]).toMatchObject({ mediaKind: 'video', thumbnailUrl: null });
  });

  it('halaman berikutnya dikenali dari kursor', () => {
    expect(page.paging?.cursors?.after).toBe('QVFIUjNXZAnBQSlRa');
  });

  it('berkas videonya tidak pernah diminta', () => {
    expect(MEDIA_FIELDS).not.toContain('media_url');
  });
});

describe('hanya video yang disimpan', () => {
  it('foto dilewati', () => {
    expect(videos[1]).toBeNull();
  });

  it('carousel dilewati', () => {
    expect(videos[2]).toBeNull();
  });

  it('story dilewati walau jenis medianya video', () => {
    expect(videos[4]).toBeNull();
  });

  it('iklan dilewati', () => {
    expect(videoOf({ ...reel, media_product_type: 'AD' })).toBeNull();
  });

  it('dari satu halaman fixture tersisa tiga video', () => {
    expect(videos.filter((video) => video !== null)).toHaveLength(3);
  });
});

describe('media yang bentuknya tidak bisa dipercaya dilewati, bukan menggagalkan penarikan', () => {
  it('tautan ke luar instagram.com tidak pernah disimpan', () => {
    expect(
      videoOf({ ...reel, permalink: 'https://instagram.com.evil.example/reel/abc/' }),
    ).toBeNull();
    expect(videoOf({ ...reel, permalink: 'javascript:alert(1)' })).toBeNull();
    expect(videoOf({ ...reel, permalink: 'http://www.instagram.com/reel/abc/' })).toBeNull();
  });

  it('tanpa tautan sama sekali', () => {
    expect(videoOf({ ...reel, permalink: undefined })).toBeNull();
  });

  it('waktu terbit yang tidak terbaca', () => {
    expect(videoOf({ ...reel, timestamp: 'kemarin' })).toBeNull();
  });

  it('sampul yang bukan https dibuang, videonya tetap', () => {
    expect(videoOf({ ...reel, thumbnail_url: 'http://cdn.example/x.jpg' })).toMatchObject({
      thumbnailUrl: null,
    });
  });

  it('keterangan dipotong di batas keterangan Instagram', () => {
    expect(videoOf({ ...reel, caption: 'a'.repeat(5_000) })?.caption).toHaveLength(2_200);
  });

  it('bukan objek', () => {
    expect(videoOf('teks')).toBeNull();
    expect(videoOf(null)).toBeNull();
  });
});
