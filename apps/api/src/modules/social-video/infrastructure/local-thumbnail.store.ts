/**
 * Salinan sampul video di `STORAGE_PATH/social-video/<id>` (docs/SOCIAL_VIDEO.md §5).
 *
 * Alamat sampul datang dari jawaban API — masukan luar — jadi server tidak mengunduh dari
 * sembarang alamat: hanya HTTPS, hanya host CDN Meta, tanpa mengikuti pengalihan, dengan batas
 * ukuran, dan isinya harus benar-benar gambar (magic bytes, bukan header `content-type`). Nama
 * berkasnya id baris sendiri, bukan apa pun dari alamat itu.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import type { ThumbnailStore } from '../domain/thumbnail-store.port.js';

const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;
/** Sampul video beberapa ratus KB; 3 MB sudah longgar dan tetap menolak berkas yang bukan sampul. */
const MAX_BYTES = 3 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 15_000;
/** Host CDN tempat Meta menyajikan media Instagram. Di luar ini tidak ada yang diunduh. */
const CDN_SUFFIXES: readonly string[] = ['.cdninstagram.com', '.fbcdn.net'];

type Fetch = (
  url: string,
  init: { readonly signal: AbortSignal; readonly redirect: 'error' },
) => Promise<Response>;

export function allowedThumbnailUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      url.username === '' &&
      url.password === '' &&
      (url.port === '' || url.port === '443') &&
      CDN_SUFFIXES.some((suffix) => url.hostname.endsWith(suffix))
    );
  } catch {
    return false;
  }
}

/** Jenis gambar dari byte pertamanya; `null` untuk apa pun selain JPEG, PNG, dan WebP. */
export function imageMimeOf(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export class LocalThumbnailStore implements ThumbnailStore {
  private readonly dir: string;

  constructor(
    storageRoot: string,
    private readonly fetcher: Fetch = fetch,
  ) {
    this.dir = resolve(storageRoot, 'social-video');
  }

  async save(id: string, remoteUrl: string): Promise<string | null> {
    if (!allowedThumbnailUrl(remoteUrl)) return null;
    let bytes: Uint8Array;
    try {
      const response = await this.fetcher(remoteUrl, {
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
        redirect: 'error',
      });
      if (!response.ok) return null;
      if (Number(response.headers.get('content-length') ?? 0) > MAX_BYTES) return null;
      bytes = new Uint8Array(await response.arrayBuffer());
    } catch {
      return null;
    }
    if (bytes.length === 0 || bytes.length > MAX_BYTES) return null;
    const mimeType = imageMimeOf(bytes);
    if (mimeType === null) return null;
    await mkdir(this.dir, { recursive: true });
    await writeFile(this.pathOf(id), bytes, { mode: 0o640 });
    return mimeType;
  }

  pathOf(id: string): string {
    if (!ULID.test(id)) throw new Error('id video tidak sah');
    const path = resolve(join(this.dir, id));
    if (!path.startsWith(this.dir + sep)) throw new Error('jalur sampul di luar penyimpanan');
    return path;
  }
}

/** Tanpa `STORAGE_PATH` tidak ada salinan sampul; layar menampilkan petak polos sebagai gantinya. */
export class NoThumbnailStore implements ThumbnailStore {
  async save(): Promise<string | null> {
    return null;
  }

  pathOf(): string {
    throw new Error('penyimpanan sampul tidak dikonfigurasi');
  }
}
