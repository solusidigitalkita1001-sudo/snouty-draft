/** P42-48 — jempol per balasan dan pencarian riwayat. */
import { useState } from 'react';
import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ rateAnswer: vi.fn(), fetchHistory: vi.fn() }));
vi.mock('./chat-api', () => api);

const { AnswerRatingBar } = await import('./answer-rating');
const { useHistorySearch } = await import('./history-search');
const ID = 'M'.repeat(26);

function Host() {
  const [value, setValue] = useState<Parameters<typeof AnswerRatingBar>[0]['value']>(null);
  return <AnswerRatingBar messageId={ID} value={value} onChange={setValue} />;
}
const pressed = (name: string) =>
  screen.getByRole('button', { name }).getAttribute('aria-pressed') === 'true';

beforeEach(() => {
  api.rateAnswer.mockReset().mockResolvedValue(true);
  api.fetchHistory.mockReset().mockResolvedValue({ kind: 'ok', items: [] });
});

describe('jempol', () => {
  it('jempol bawah menawarkan alasan; menekan lagi menariknya', async () => {
    render(<Host />);
    expect(screen.queryByText('Kurang lengkap')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kurang membantu' }));
    await waitFor(() =>
      expect(api.rateAnswer).toHaveBeenLastCalledWith(ID, { rating: 'down', reason: null }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Kurang lengkap' }));
    await waitFor(() =>
      expect(api.rateAnswer).toHaveBeenLastCalledWith(ID, { rating: 'down', reason: 'incomplete' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Kurang membantu' }));
    await waitFor(() => expect(api.rateAnswer).toHaveBeenLastCalledWith(ID, null));
    expect(pressed('Kurang membantu')).toBe(false);
  });

  it('gagal tersimpan: tandanya kembali dan orangnya diberi tahu', async () => {
    api.rateAnswer.mockResolvedValue(false);
    render(<Host />);
    fireEvent.click(screen.getByRole('button', { name: 'Membantu' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/belum tersimpan/);
    expect(pressed('Membantu')).toBe(false);
  });
});

describe('cari riwayat', () => {
  it('menunggu ketikan berhenti, dan kosong berarti daftar biasa', async () => {
    const items = [{ id: 'C1', title: 'Rumah 2 lantai' }];
    api.fetchHistory.mockResolvedValue({ kind: 'ok', items });
    const { result, rerender } = renderHook(({ q }) => useHistorySearch(q, 0), {
      initialProps: { q: 'ru' },
    });
    rerender({ q: 'rumah ' });
    await waitFor(() => expect(result.current).toEqual(items));
    expect(api.fetchHistory).toHaveBeenCalledOnce();
    expect(api.fetchHistory).toHaveBeenCalledWith('rumah');
    rerender({ q: '  ' });
    expect(result.current).toBeNull();
  });
});
