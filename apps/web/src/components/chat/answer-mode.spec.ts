/**
 * Saklar Hemat | Kualitas dicabut (keputusan pemilik 2026-12-10): antarmuka tidak lagi memilih
 * mode, dan server memakai kualitas untuk pesan yang tidak menyebutnya.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendMessage } from './chat-api';

afterEach(() => vi.unstubAllGlobals());

describe('sendMessage — mode jawaban', () => {
  it('tidak mengirim mode; pilihannya milik server', async () => {
    const fetchMock = vi.fn(async () => new Response('', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await sendMessage('C'.repeat(26), 'pipa vp itu apa?', () => undefined);
    const body = JSON.parse(
      String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    );
    expect(body).toEqual({ text: 'pipa vp itu apa?' });
  });
});
