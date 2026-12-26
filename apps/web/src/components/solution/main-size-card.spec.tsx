import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MainSizeCard } from './main-size-card';

const option = (size: string, sufficient: boolean) => ({
  size,
  sufficient,
  slow: size === '2"',
  velocityMs: 1.2,
  pressureLossM: 0.8,
  residualBar: sufficient ? 0.31 : null,
});
const CHOICES = {
  calculated: '1¼"',
  current: '1½"',
  options: [option('1"', false), option('1¼"', true), option('1½"', true), option('2"', true)],
};
const respond = (body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }))),
  );
const button = (name: RegExp) => screen.findByRole('button', { name });

describe('ganti ukuran pipa utama', () => {
  beforeEach(() => respond(CHOICES));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('yang terlalu kecil tidak bisa ditekan; yang lebih besar dikirim', async () => {
    const choose = vi.fn().mockResolvedValue(true);
    render(<MainSizeCard recommendationId="r1" onChoose={choose} />);
    expect((await button(/Terlalu kecil/)).hasAttribute('disabled')).toBe(true);
    expect((await button(/Dipakai/)).getAttribute('aria-pressed')).toBe('true');
    expect((await button(/^2"/)).textContent).toContain('kotoran bisa mengendap');
    expect((await button(/^1"/)).textContent).not.toContain('bar');
    fireEvent.click(await button(/^2"/));
    await waitFor(() => expect(choose).toHaveBeenCalledWith('2"'));
  });

  it('memilih hasil hitungan menghapus pilihan; kegagalan dikatakan', async () => {
    const choose = vi.fn().mockResolvedValue(false);
    render(<MainSizeCard recommendationId="r1" onChoose={choose} />);
    fireEvent.click(await button(/Hasil hitungan/));
    expect(choose).toHaveBeenCalledWith(null);
    expect(await screen.findByText(/belum bisa diganti/)).toBeTruthy();
  });

  it('tidak tampil bila ukurannya tidak bisa dipilih', async () => {
    respond({ error: { code: 'NOT_FOUND' } });
    const { container } = render(<MainSizeCard recommendationId="r1" onChoose={vi.fn()} />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container.innerHTML).toBe('');
  });
});
