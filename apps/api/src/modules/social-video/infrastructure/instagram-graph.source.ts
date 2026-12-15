/**
 * Penarik video dari akun Instagram Pralon lewat API resmi Meta (docs/SOCIAL_VIDEO.md §2).
 *
 * Hanya membaca media milik akun yang tokennya dipegang — tidak ada scraping, tidak ada akun
 * lain. Token hanya pernah ada di tiga tempat: env, memori proses, dan parameter permintaan ke
 * host Meta. Ia tidak pernah dicatat: galat dipetakan ke empat sebab stabil, dan alamat
 * permintaan (yang memuat token) tidak pernah masuk log maupun pesan galat.
 */
import type { PulledVideo } from '../domain/social-video.js';
import type { PullFailure, PullResult, VideoSource } from '../domain/video-source.port.js';
import { MEDIA_FIELDS, MediaPageSchema, videoOf, type MediaPage } from './instagram-media.js';

export interface InstagramConfig {
  readonly baseUrl: string;
  readonly accountId: string;
  readonly accessToken: string;
}

type Fetch = (url: string, init: { readonly signal: AbortSignal }) => Promise<Response>;

const PAGE_SIZE = 50;
/**
 * Batas halaman per penarikan. 40 × 50 = 2.000 media — jauh di atas isi akun perusahaan, dan
 * cukup rendah supaya jawaban yang terus memberi "halaman berikutnya" tidak memutar selamanya.
 */
const MAX_PAGES = 40;
const REQUEST_TIMEOUT_MS = 20_000;

/** Kode galat Graph API (docs/SOCIAL_VIDEO.md §2): 190 token, 10/200–299 izin, 4/17/341 batas laju. */
function failureOf(status: number, body: unknown): PullFailure {
  const code = (body as { error?: { code?: unknown } } | null)?.error?.code;
  if (typeof code === 'number') {
    if (code === 190 || code === 10 || (code >= 200 && code <= 299)) return 'auth';
    if (code === 4 || code === 17 || code === 341) return 'rate_limited';
  }
  if (status === 401 || status === 403) return 'auth';
  if (status === 429) return 'rate_limited';
  return 'unavailable';
}

export class InstagramGraphSource implements VideoSource {
  readonly connected = true;

  constructor(
    private readonly config: InstagramConfig,
    private readonly fetcher: Fetch = fetch,
  ) {}

  async pull(): Promise<PullResult> {
    const videos: PulledVideo[] = [];
    let mediaSeen = 0;
    let after: string | undefined;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const result = await this.page(after);
      if ('failure' in result) return { kind: 'failed', reason: result.failure };
      mediaSeen += result.data.length;
      for (const raw of result.data) {
        const video = videoOf(raw);
        if (video !== null) videos.push(video);
      }
      // Halaman berikutnya dibangun dari kursor, bukan dari alamat `next` di dalam jawaban:
      // alamat dari luar tidak pernah menentukan ke mana token dikirim.
      after = result.paging?.next !== undefined ? result.paging.cursors?.after : undefined;
      if (after === undefined) return { kind: 'ok', videos, mediaSeen, complete: true };
    }
    return { kind: 'ok', videos, mediaSeen, complete: false };
  }

  private async page(after: string | undefined): Promise<MediaPage | { failure: PullFailure }> {
    const url = new URL(
      `${this.config.baseUrl}/${encodeURIComponent(this.config.accountId)}/media`,
    );
    url.searchParams.set('fields', MEDIA_FIELDS.join(','));
    url.searchParams.set('limit', String(PAGE_SIZE));
    if (after !== undefined) url.searchParams.set('after', after);
    url.searchParams.set('access_token', this.config.accessToken);

    let response: Response;
    try {
      response = await this.fetcher(url.toString(), {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      // Galat `fetch` bisa memuat alamat lengkap; sebabnya saja yang diteruskan.
      return { failure: 'unavailable' };
    }
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) return { failure: failureOf(response.status, body) };
    const parsed = MediaPageSchema.safeParse(body);
    if (!parsed.success) return { failure: 'invalid_response' };
    return parsed.data;
  }
}

/** Tanpa token tidak ada yang ditarik — dan aplikasi berjalan seperti biasa. */
export class DisconnectedSource implements VideoSource {
  readonly connected = false;

  async pull(): Promise<PullResult> {
    return { kind: 'not_connected' };
  }
}

export function videoSourceFrom(env: {
  readonly INSTAGRAM_ACCESS_TOKEN?: string | undefined;
  readonly INSTAGRAM_ACCOUNT_ID?: string | undefined;
  readonly INSTAGRAM_API_BASE_URL: string;
}): VideoSource {
  if (!env.INSTAGRAM_ACCESS_TOKEN || !env.INSTAGRAM_ACCOUNT_ID) return new DisconnectedSource();
  return new InstagramGraphSource({
    baseUrl: env.INSTAGRAM_API_BASE_URL.replace(/\/+$/, ''),
    accountId: env.INSTAGRAM_ACCOUNT_ID,
    accessToken: env.INSTAGRAM_ACCESS_TOKEN,
  });
}
