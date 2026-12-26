/**
 * Pemulihan sesi hanya dicoba bila browser ini pernah masuk. Tamu tidak pernah punya
 * cookie refresh, jadi `/auth/refresh` untuknya hanya 401 di console — dan itu yang
 * dilaporkan pemilik sebagai "belum clear".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch, hasSessionHint, restoreSession, setAccessToken } from './session';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  localStorage.clear();
  setAccessToken(null);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

describe('restoreSession', () => {
  it('tamu (tanpa penanda) tidak memanggil /auth/refresh sama sekali', async () => {
    expect(await restoreSession()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('setelah masuk, penanda ada dan refresh dicoba', async () => {
    setAccessToken('tok');
    expect(hasSessionHint()).toBe(true);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ accessToken: 'baru' }), { status: 200 }),
    );

    expect(await restoreSession()).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/auth/refresh', expect.anything());
  });

  it('401 saat refresh menghapus penanda — muat berikutnya tidak menembak lagi', async () => {
    setAccessToken('tok');
    fetchMock.mockResolvedValue(new Response('{}', { status: 401 }));

    expect(await restoreSession()).toBe(false);
    expect(hasSessionHint()).toBe(false);
    fetchMock.mockClear();
    expect(await restoreSession()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('dua pemulihan bersamaan memakai satu permintaan: cookie refresh hanya berlaku sekali', async () => {
    setAccessToken('tok');
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ accessToken: 'baru' }), { status: 200 }),
    );
    expect(await Promise.all([restoreSession(), restoreSession()])).toEqual([true, true]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('penanda bukan kredensial: token sendiri tidak pernah masuk localStorage', () => {
    setAccessToken('rahasia');
    expect(JSON.stringify(localStorage)).not.toContain('rahasia');
  });
});

describe('apiFetch', () => {
  const auth = (call: unknown[]) =>
    new Headers((call[1] as RequestInit).headers).get('authorization');

  it('token kedaluwarsa (401): sesi dipulihkan sekali lalu permintaan diulang dengan token baru', async () => {
    setAccessToken('lama');
    fetchMock
      .mockResolvedValueOnce(new Response('{}', { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ accessToken: 'baru' }), { status: 200 }))
      .mockResolvedValueOnce(new Response('{"ok":true}', { status: 201 }));

    const response = await apiFetch('/api/v1/conversations/C/analyze', { method: 'POST' });

    expect(response.status).toBe(201);
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      '/api/v1/conversations/C/analyze',
      '/api/v1/auth/refresh',
      '/api/v1/conversations/C/analyze',
    ]);
    expect(auth(fetchMock.mock.calls[0]!)).toBe('Bearer lama');
    expect(auth(fetchMock.mock.calls[2]!)).toBe('Bearer baru');
  });

  it('tamu tanpa token: 401 diteruskan apa adanya, tanpa refresh', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 401 }));
    const response = await apiFetch('/api/v1/conversations');
    expect(response.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('apiFetch saat sesi belum dipulihkan (laporan pemilik 2026-10-21)', () => {
  it('401 tanpa token tetapi ada petunjuk sesi: sesi dipulihkan lalu permintaan diulang', async () => {
    setAccessToken(null);
    localStorage.setItem('snouty.session', '1');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 401 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ accessToken: 'tok', name: 'Admin', tier: 'registered' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(new Response('{"items":[]}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const response = await apiFetch('/api/v1/internal/prospects');

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    vi.unstubAllGlobals();
  });

  it('tanpa petunjuk sesi, 401 diteruskan apa adanya — tamu tidak memicu refresh', async () => {
    setAccessToken(null);
    localStorage.setItem('snouty.session', '0');
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 401 }));
    vi.stubGlobal('fetch', fetchMock);

    expect((await apiFetch('/api/v1/internal/prospects')).status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
