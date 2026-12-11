/**
 * P41-02 — penarik video: membaca semua halaman lewat kursor, memetakan galat ke sebab stabil,
 * tidak pernah mengirim token ke alamat yang datang dari jawaban, dan tanpa token tidak
 * melakukan apa pun.
 */
import { describe, expect, it } from 'vitest';
import { loadEnv } from '../../../config/env.js';
import {
  DisconnectedSource,
  InstagramGraphSource,
  videoSourceFrom,
} from './instagram-graph.source.js';

const TOKEN = 'token-uji-bukan-rahasia-sungguhan';
const CONFIG = {
  baseUrl: 'https://graph.facebook.com/v27.0',
  accountId: '17841405822304914',
  accessToken: TOKEN,
};

function media(id: string) {
  return {
    id,
    caption: `video ${id}`,
    media_type: 'VIDEO',
    media_product_type: 'REELS',
    permalink: `https://www.instagram.com/reel/${id}/`,
    timestamp: '2026-11-20T03:15:27+0000',
  };
}

function answering(...bodies: readonly { status?: number; body: unknown }[]) {
  const calls: URL[] = [];
  let index = 0;
  const fetcher = async (url: string) => {
    calls.push(new URL(url));
    const next = bodies[Math.min(index, bodies.length - 1)]!;
    index += 1;
    return new Response(JSON.stringify(next.body), { status: next.status ?? 200 });
  };
  return { fetcher, calls };
}

describe('penarikan video dari Instagram', () => {
  it('meminta media akun sendiri dengan field yang diperlukan', async () => {
    const { fetcher, calls } = answering({ body: { data: [media('a')] } });
    const result = await new InstagramGraphSource(CONFIG, fetcher).pull();

    expect(result).toMatchObject({ kind: 'ok', mediaSeen: 1, complete: true });
    expect(calls[0]!.origin + calls[0]!.pathname).toBe(
      'https://graph.facebook.com/v27.0/17841405822304914/media',
    );
    expect(calls[0]!.searchParams.get('fields')).toBe(
      'id,caption,media_type,media_product_type,permalink,thumbnail_url,timestamp',
    );
  });

  it('mengikuti kursor sampai halaman terakhir', async () => {
    const { fetcher, calls } = answering(
      {
        body: {
          data: [media('a')],
          paging: { cursors: { after: 'CUR1' }, next: 'https://graph.facebook.com/next' },
        },
      },
      { body: { data: [media('b')], paging: { cursors: { after: 'CUR2' } } } },
    );
    const result = await new InstagramGraphSource(CONFIG, fetcher).pull();

    expect(result.kind === 'ok' && result.videos.map((v) => v.sourceId)).toEqual(['a', 'b']);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.searchParams.get('after')).toBe('CUR1');
  });

  it('alamat `next` dari jawaban tidak pernah menentukan ke mana token dikirim', async () => {
    const { fetcher, calls } = answering(
      {
        body: {
          data: [media('a')],
          paging: { cursors: { after: 'CUR1' }, next: 'https://evil.example/steal' },
        },
      },
      { body: { data: [] } },
    );
    await new InstagramGraphSource(CONFIG, fetcher).pull();

    expect(calls.map((url) => url.hostname)).toEqual(['graph.facebook.com', 'graph.facebook.com']);
  });

  it('berhenti di batas halaman dan mengaku tarikannya belum lengkap', async () => {
    const { fetcher, calls } = answering({
      body: { data: [media('a')], paging: { cursors: { after: 'LAGI' }, next: 'https://x.y/z' } },
    });
    const result = await new InstagramGraphSource(CONFIG, fetcher).pull();

    expect(result).toMatchObject({ kind: 'ok', complete: false });
    expect(calls).toHaveLength(40);
  });

  it('media berbentuk aneh dilewati tanpa menggagalkan sisanya', async () => {
    const { fetcher } = answering({ body: { data: [{ id: 5 }, media('a'), 'x'] } });
    const result = await new InstagramGraphSource(CONFIG, fetcher).pull();

    expect(result).toMatchObject({ kind: 'ok', mediaSeen: 3 });
    expect(result.kind === 'ok' && result.videos).toHaveLength(1);
  });
});

describe('kegagalan dipetakan ke sebab yang bisa ditindaklanjuti', () => {
  const failing = async (status: number, body: unknown) =>
    new InstagramGraphSource(CONFIG, answering({ status, body }).fetcher).pull();

  it('token kedaluwarsa (kode 190) → sambungan perlu diperbarui', async () => {
    expect(
      await failing(400, { error: { message: 'expired', type: 'OAuthException', code: 190 } }),
    ).toEqual({ kind: 'failed', reason: 'auth' });
  });

  it('izin dicabut (kode 10 dan 200–299) → sambungan perlu diperbarui', async () => {
    expect(await failing(400, { error: { code: 10 } })).toEqual({ kind: 'failed', reason: 'auth' });
    expect(await failing(403, { error: { code: 200 } })).toEqual({
      kind: 'failed',
      reason: 'auth',
    });
  });

  it('batas laju (kode 4, 17) → coba lagi nanti', async () => {
    expect(await failing(400, { error: { code: 4 } })).toEqual({
      kind: 'failed',
      reason: 'rate_limited',
    });
    expect(await failing(400, { error: { code: 17 } })).toEqual({
      kind: 'failed',
      reason: 'rate_limited',
    });
  });

  it('gangguan layanan → tidak tersedia', async () => {
    expect(await failing(500, { error: { code: 2 } })).toEqual({
      kind: 'failed',
      reason: 'unavailable',
    });
  });

  it('jawaban 200 yang bukan daftar media → jawaban tidak sah', async () => {
    expect(await failing(200, { halo: 'dunia' })).toEqual({
      kind: 'failed',
      reason: 'invalid_response',
    });
  });

  it('jaringan putus tidak membocorkan alamat bertoken lewat galat', async () => {
    const source = new InstagramGraphSource(CONFIG, async (url) => {
      throw new Error(`fetch failed: ${url}`);
    });
    const result = await source.pull();

    expect(result).toEqual({ kind: 'failed', reason: 'unavailable' });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });
});

describe('tanpa token tidak ada yang ditarik', () => {
  const base = { INSTAGRAM_API_BASE_URL: 'https://graph.facebook.com/v27.0' };

  it('tanpa token maupun id akun sumbernya terputus dan tidak memanggil jaringan', async () => {
    const source = videoSourceFrom(base);
    expect(source).toBeInstanceOf(DisconnectedSource);
    expect(source.connected).toBe(false);
    expect(await source.pull()).toEqual({ kind: 'not_connected' });
  });

  it('token tanpa id akun belum cukup', () => {
    expect(videoSourceFrom({ ...base, INSTAGRAM_ACCESS_TOKEN: TOKEN }).connected).toBe(false);
  });

  it('keduanya terisi → tersambung', () => {
    expect(
      videoSourceFrom({ ...base, INSTAGRAM_ACCESS_TOKEN: TOKEN, INSTAGRAM_ACCOUNT_ID: '178414' })
        .connected,
    ).toBe(true);
  });
});

describe('konfigurasi env', () => {
  const required = {
    DB_HOST: '127.0.0.1',
    DB_DATABASE: 'snouty',
    DB_USERNAME: 'snouty',
    DB_PASSWORD: 'x',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'b'.repeat(32),
  };

  it('aplikasi boot tanpa satu pun variabel Instagram', () => {
    const env = loadEnv(required);
    expect(env.INSTAGRAM_ACCESS_TOKEN).toBeUndefined();
    expect(env.INSTAGRAM_API_BASE_URL).toBe('https://graph.facebook.com/v27.0');
  });

  it('baris env yang dibiarkan kosong sama dengan tidak diisi', () => {
    const env = loadEnv({
      ...required,
      INSTAGRAM_ACCESS_TOKEN: '',
      INSTAGRAM_ACCOUNT_ID: '',
      INSTAGRAM_API_BASE_URL: '',
    });
    expect(videoSourceFrom(env).connected).toBe(false);
    expect(env.INSTAGRAM_API_BASE_URL).toBe('https://graph.facebook.com/v27.0');
  });

  it('host selain dua host Meta ditolak — token tidak boleh bisa dikirim ke tempat lain', () => {
    expect(() =>
      loadEnv({
        ...required,
        INSTAGRAM_API_BASE_URL: 'https://graph.facebook.com.evil.example/v27.0',
      }),
    ).toThrow();
    expect(() =>
      loadEnv({ ...required, INSTAGRAM_API_BASE_URL: 'http://graph.facebook.com/v27.0' }),
    ).toThrow();
    expect(
      loadEnv({ ...required, INSTAGRAM_API_BASE_URL: 'https://graph.instagram.com/v27.0' })
        .INSTAGRAM_API_BASE_URL,
    ).toBe('https://graph.instagram.com/v27.0');
  });
});
