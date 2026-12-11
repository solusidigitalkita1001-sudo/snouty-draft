/**
 * P41-02 — salinan sampul. Alamatnya datang dari luar, jadi yang dipaku: server hanya mengunduh
 * dari CDN Meta lewat HTTPS, dan hanya menyimpan berkas yang byte-nya memang gambar.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { LocalThumbnailStore, allowedThumbnailUrl, imageMimeOf } from './local-thumbnail.store.js';

const ID = '01V1DE00000000000000000001';
const CDN = 'https://scontent-cgk1-1.cdninstagram.com/v/t51/thumb.jpg?oe=ABC';
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const root = mkdtempSync(join(tmpdir(), 'snouty-thumb-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const serving = (bytes: Uint8Array, init: ResponseInit = {}) => {
  const calls: string[] = [];
  const fetcher = async (url: string) => {
    calls.push(url);
    return new Response(bytes, init);
  };
  return { fetcher, calls };
};

describe('alamat sampul yang boleh diunduh', () => {
  it('CDN Instagram dan Facebook lewat HTTPS', () => {
    expect(allowedThumbnailUrl(CDN)).toBe(true);
    expect(allowedThumbnailUrl('https://scontent.xx.fbcdn.net/v/thumb.jpg')).toBe(true);
  });

  it.each([
    'http://scontent.cdninstagram.com/thumb.jpg',
    'https://cdninstagram.com.evil.example/thumb.jpg',
    'https://evilcdninstagram.com/thumb.jpg',
    'https://127.0.0.1/thumb.jpg',
    'https://mysql:3306/',
    'https://user:pass@scontent.cdninstagram.com/thumb.jpg',
    'https://scontent.cdninstagram.com:8443/thumb.jpg',
    'file:///etc/passwd',
    'bukan alamat',
  ])('menolak %s', (url) => {
    expect(allowedThumbnailUrl(url)).toBe(false);
  });
});

describe('jenis berkas dari byte-nya', () => {
  it('mengenali JPEG, PNG, dan WebP', () => {
    expect(imageMimeOf(JPEG)).toBe('image/jpeg');
    expect(imageMimeOf(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))).toBe('image/png');
    expect(imageMimeOf(new TextEncoder().encode('RIFF0000WEBPVP8 '))).toBe('image/webp');
  });

  it('HTML atau SVG bukan gambar yang disimpan', () => {
    expect(imageMimeOf(new TextEncoder().encode('<html><script>'))).toBeNull();
    expect(imageMimeOf(new TextEncoder().encode('<svg onload="x">'))).toBeNull();
  });
});

describe('menyimpan sampul', () => {
  it('menyimpan gambar dari CDN di bawah id baris, dan menyebut jenisnya', async () => {
    const { fetcher } = serving(JPEG);
    const store = new LocalThumbnailStore(root, fetcher);

    expect(await store.save(ID, CDN)).toBe('image/jpeg');
    expect(new Uint8Array(readFileSync(store.pathOf(ID)))).toEqual(JPEG);
  });

  it('alamat di luar CDN tidak pernah dipanggil', async () => {
    const { fetcher, calls } = serving(JPEG);
    const store = new LocalThumbnailStore(root, fetcher);

    expect(await store.save(ID, 'https://internal.example/thumb.jpg')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('isi yang bukan gambar ditolak walau header-nya mengaku gambar', async () => {
    const { fetcher } = serving(new TextEncoder().encode('<html>'), {
      headers: { 'content-type': 'image/jpeg' },
    });
    expect(await new LocalThumbnailStore(root, fetcher).save(ID, CDN)).toBeNull();
  });

  it('jawaban gagal dan jaringan putus berakhir tanpa sampul, bukan galat', async () => {
    const notFound = serving(JPEG, { status: 404 });
    expect(await new LocalThumbnailStore(root, notFound.fetcher).save(ID, CDN)).toBeNull();
    const broken = new LocalThumbnailStore(root, async () => {
      throw new Error('putus');
    });
    expect(await broken.save(ID, CDN)).toBeNull();
  });

  it('id yang bukan ULID tidak pernah menjadi jalur berkas', () => {
    const store = new LocalThumbnailStore(root);
    expect(() => store.pathOf('../../etc/passwd')).toThrow();
  });
});
