/**
 * P29-01a — antrean teknis. Yang dipaku: kasus benar-benar tampil (layar ini dulu hanya
 * memuat paragraf tentang API), kontak pengguna ikut supaya kasusnya bisa dijawab, tamu
 * dikatakan apa adanya, keterlambatan ditandai, dan status berpindah lewat API.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HandoffCase } from './dashboard-api';

const api = vi.hoisted(() => ({
  fetchHandoffQueue: vi.fn(),
  setHandoffStatus: vi.fn(),
}));
vi.mock('./dashboard-api', () => api);

const { HandoffQueuePanel } = await import('./handoff-queue');

function kasus(over: Partial<HandoffCase> = {}): HandoffCase {
  return {
    id: '01JHANDOFF00000000000000AB',
    reason: 'Instalasi industri perlu diperiksa tim teknis.',
    captured: [
      { label: 'Jumlah lantai', value: '2' },
      { label: 'asumsi:fixtures.bathrooms', value: 'Dianggap 1 kamar mandi per lantai.' },
      { label: 'lampiran:01JUP', value: 'denah.pdf (2,1 MB)' },
    ],
    status: 'QUEUED',
    submitter: { name: 'Budi Santoso', email: 'budi@example.test', phone: '+628123' },
    assignee: null,
    mine: false,
    resolutionNote: null,
    said: [],
    createdAt: '2026-10-20T02:00:00Z',
    dueAt: '2026-10-21T02:00:00Z',
    resolvedAt: null,
    overdue: false,
    ...over,
  };
}

const ok = (over: Partial<HandoffCase> = {}) => ({
  kind: 'ok' as const,
  value: { open: [kasus(over)], closed: [], slaHours: 24 },
});

beforeEach(() => {
  api.fetchHandoffQueue.mockReset();
  api.setHandoffStatus.mockReset().mockResolvedValue(null);
});

describe('antrean teknis', () => {
  /**
   * P39-03 — "sedang dikerjakan" tanpa nama membuat orang kedua tidak tahu apakah kasus itu
   * sudah ada yang pegang; namanya tersimpan sejak kasusnya diambil, hanya tidak pernah tampil.
   */
  it('kasus yang sedang dikerjakan menyebut siapa yang mengerjakannya', async () => {
    api.fetchHandoffQueue.mockResolvedValue(
      ok({ status: 'IN_REVIEW', assignee: { name: 'Sari Dewi' } }),
    );
    render(<HandoffQueuePanel />);

    await waitFor(() => expect(screen.getAllByText(/Dikerjakan Sari Dewi/)).toHaveLength(2));
    expect(screen.queryByText(/^Menunggu /)).toBeNull();
  });

  /**
   * P39-04 — kasus tanpa satu pun fakta terstruktur mengaku "pengguna belum menceritakan apa
   * pun", padahal kalimat yang diketiknya tersimpan utuh.
   */
  it('kalimat pelanggan tampil, dan layar tidak lagi bilang ia tidak bercerita', async () => {
    api.fetchHandoffQueue.mockResolvedValue(
      ok({
        captured: [],
        said: ['limbah kimia dari bengkel pelapisan', 'pH asam, 5 kubik per hari'],
      }),
    );
    render(<HandoffQueuePanel />);

    expect(await screen.findByText(/limbah kimia dari bengkel pelapisan/)).toBeTruthy();
    expect(screen.queryByText(/belum menceritakan apa pun/)).toBeNull();
  });

  it('kasus yang ditutup dalam hitungan detik tidak ditulis 0 menit (P39-05)', async () => {
    api.fetchHandoffQueue.mockResolvedValue({
      kind: 'ok' as const,
      value: {
        open: [],
        closed: [
          kasus({
            status: 'RESOLVED',
            createdAt: '2026-10-20T02:00:00Z',
            resolvedAt: '2026-10-20T02:00:24Z',
          }),
        ],
        slaHours: 24,
      },
    });
    render(<HandoffQueuePanel />);

    await waitFor(() =>
      expect(screen.getAllByText('Ditutup setelah kurang dari semenit')).toHaveLength(2),
    );
  });

  it('kasus terlama langsung terbuka, bukan kotak kosong (P31-80)', async () => {
    api.fetchHandoffQueue.mockResolvedValue(ok());
    render(<HandoffQueuePanel />);

    expect(await screen.findByText('Jumlah lantai')).toBeTruthy();
    expect(screen.queryByText(/Pilih satu kasus/)).toBeNull();
  });

  it('kartu menyebut perkaranya, bukan cuma nama pengirimnya (P31-80)', async () => {
    api.fetchHandoffQueue.mockResolvedValue(ok());
    render(<HandoffQueuePanel />);

    const card = await screen.findByRole('button', { name: /Budi Santoso/ });
    expect(card.textContent).toContain('Instalasi industri perlu diperiksa tim teknis.');
  });

  it('ringkasan: berapa menunggu, berapa lewat janji, berapa ditutup (P31-80)', async () => {
    api.fetchHandoffQueue.mockResolvedValue({
      kind: 'ok',
      value: {
        open: [kasus(), kasus({ id: '01JHANDOFF00000000000000CD', overdue: true })],
        closed: [
          kasus({
            id: '01JHANDOFF00000000000000EF',
            status: 'RESOLVED',
            resolvedAt: '2026-10-22T02:00:00Z',
          }),
        ],
        slaHours: 24,
      },
    });
    render(<HandoffQueuePanel />);

    // Empat tab sekaligus ringkasannya: jumlah, nama, dan berapa yang lewat janji.
    const todo = await screen.findByRole('tab', { name: /Perlu diambil/ });
    expect(todo.textContent).toContain('2');
    expect(todo.textContent).toContain('1 lewat janji');
    expect(screen.getByRole('tab', { name: /Selesai/ }).textContent).toContain('1');
    expect(screen.getByRole('tab', { name: /Saya kerjakan/ }).textContent).toContain('0');
  });

  it('antrean kosong: satu kalimat, tanpa panel yang menunggu dipilih (P31-80)', async () => {
    api.fetchHandoffQueue.mockResolvedValue({
      kind: 'ok',
      value: { open: [], closed: [], slaHours: 24 },
    });
    render(<HandoffQueuePanel />);

    expect(await screen.findByText(/Belum ada kasus yang diserahkan/)).toBeTruthy();
    expect(screen.queryByText(/Pilih satu kasus/)).toBeNull();
  });

  it('menampilkan kasus yang menunggu, bukan penjelasan tentang API', async () => {
    api.fetchHandoffQueue.mockResolvedValue(ok());
    render(<HandoffQueuePanel />);

    expect(await screen.findAllByText('Budi Santoso')).toHaveLength(2);
    expect(screen.queryByText(/API/)).toBeNull();
  });

  it('membuka satu kasus menampilkan yang sudah diceritakan pengguna', async () => {
    api.fetchHandoffQueue.mockResolvedValue(ok());
    render(<HandoffQueuePanel />);

    fireEvent.click(await screen.findByRole('button', { name: /Budi Santoso/ }));

    expect(await screen.findByText('Jumlah lantai')).toBeTruthy();
    expect(screen.getByText('Jumlah lantai').nextElementSibling?.textContent).toBe('2');
    // Asumsi dipisahkan dari yang dinyatakan pengguna: tim teknis harus tahu mana yang ditebak.
    expect(screen.getByText('Dianggap 1 kamar mandi per lantai.')).toBeTruthy();
    expect(screen.getByText('denah.pdf (2,1 MB)')).toBeTruthy();
  });

  it('kontak pengguna bisa langsung dibalas', async () => {
    api.fetchHandoffQueue.mockResolvedValue(ok());
    render(<HandoffQueuePanel />);
    fireEvent.click(await screen.findByRole('button', { name: /Budi Santoso/ }));

    const link = await screen.findByRole('link', { name: /budi@example\.test/ });
    expect(link.getAttribute('href')).toBe('mailto:budi@example.test');
    // Nomornya menjadi tombol WhatsApp dan telepon, bukan teks yang harus disalin.
    expect(screen.getByRole('link', { name: /WhatsApp/ }).getAttribute('href')).toBe(
      'https://wa.me/628123',
    );
    expect(screen.getByRole('link', { name: /Telepon/ }).getAttribute('href')).toBe('tel:+628123');
  });

  it('kasus dari tamu mengatakan apa adanya, bukan kontak kosong', async () => {
    api.fetchHandoffQueue.mockResolvedValue(ok({ submitter: null }));
    render(<HandoffQueuePanel />);
    fireEvent.click(await screen.findByRole('button', { name: /Mengantre/ }));

    expect(await screen.findAllByText(/tidak ada alamat yang bisa dibalas/)).toBeTruthy();
  });

  it('kasus yang lewat janji ditandai terlambat', async () => {
    api.fetchHandoffQueue.mockResolvedValue(ok({ overdue: true }));
    render(<HandoffQueuePanel />);

    expect(await screen.findAllByText(/1×24 jam kerja/)).toHaveLength(2);
  });

  it('kasus hanya bisa ditutup dengan jawabannya, dan jawabannya ikut terkirim (P40-50)', async () => {
    api.fetchHandoffQueue.mockResolvedValue(ok({ status: 'IN_REVIEW', mine: true }));
    render(<HandoffQueuePanel />);

    const close = await screen.findByRole('button', { name: 'Simpan jawaban dan tutup kasus' });
    fireEvent.click(close);
    expect(await screen.findByText('Tulis jawabannya dulu sebelum menutup kasus.')).toBeTruthy();
    expect(api.setHandoffStatus).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Jawaban untuk pelanggan/), {
      target: { value: ' Sudah ditelepon, disarankan CPVC. ' },
    });
    fireEvent.click(close);
    await waitFor(() =>
      expect(api.setHandoffStatus).toHaveBeenCalledWith(
        '01JHANDOFF00000000000000AB',
        'RESOLVED',
        'Sudah ditelepon, disarankan CPVC.',
      ),
    );
  });

  it('kasus yang sudah dijawab menampilkan jawabannya dan siapa yang menjawab (P40-50)', async () => {
    api.fetchHandoffQueue.mockResolvedValue({
      kind: 'ok',
      value: {
        open: [],
        closed: [
          kasus({
            status: 'RESOLVED',
            resolvedAt: '2026-10-20T05:00:00Z',
            resolutionNote: 'Disarankan CPVC untuk jalur 80 °C.',
            assignee: { name: 'Sari Dewi' },
          }),
        ],
        slaHours: 24,
      },
    });
    render(<HandoffQueuePanel />);

    expect(await screen.findByText('Disarankan CPVC untuk jalur 80 °C.')).toBeTruthy();
    expect(screen.getByText('Dijawab Sari Dewi')).toBeTruthy();
  });

  it('layar terbuka di kasus milik sendiri bila ada, bukan di antrean umum (P40-50)', async () => {
    api.fetchHandoffQueue.mockResolvedValue({
      kind: 'ok',
      value: {
        open: [
          kasus({ submitter: { name: 'Rina', email: 'r@x.test', phone: null } }),
          kasus({ id: '01JHANDOFF00000000000000CD', status: 'IN_REVIEW', mine: true }),
        ],
        closed: [],
        slaHours: 24,
      },
    });
    render(<HandoffQueuePanel />);

    const mine = await screen.findByRole('tab', { name: /Saya kerjakan/ });
    expect(mine.getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('button', { name: /Rina/ })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Perlu diambil/ }));
    expect(await screen.findByRole('button', { name: /Rina/ })).toBeTruthy();
  });

  it('mengambil kasus mengirim status baru lalu memuat ulang antreannya', async () => {
    api.fetchHandoffQueue.mockResolvedValue(ok());
    render(<HandoffQueuePanel />);
    fireEvent.click(await screen.findByRole('button', { name: /Budi Santoso/ }));

    fireEvent.click(await screen.findByRole('button', { name: 'Saya kerjakan' }));

    await waitFor(() =>
      expect(api.setHandoffStatus).toHaveBeenCalledWith('01JHANDOFF00000000000000AB', 'IN_REVIEW'),
    );
    expect(api.fetchHandoffQueue).toHaveBeenCalledTimes(2);
  });

  it('kasus yang sudah ditutup bisa dibuka kembali, bukan hilang', async () => {
    api.fetchHandoffQueue.mockResolvedValue({
      kind: 'ok' as const,
      value: {
        open: [],
        closed: [kasus({ status: 'RESOLVED', resolvedAt: '2026-10-20T06:00:00Z' })],
        slaHours: 24,
      },
    });
    render(<HandoffQueuePanel />);
    fireEvent.click(await screen.findByRole('button', { name: /Budi Santoso/ }));

    expect(await screen.findAllByText(/Ditutup setelah/)).not.toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Buka lagi' }));
    await waitFor(() =>
      expect(api.setHandoffStatus).toHaveBeenCalledWith('01JHANDOFF00000000000000AB', 'QUEUED'),
    );
  });

  it('akun tanpa akses diarahkan masuk, bukan antrean kosong', async () => {
    api.fetchHandoffQueue.mockResolvedValue({ kind: 'forbidden' as const });
    render(<HandoffQueuePanel />);

    expect(await screen.findByText(/Halaman ini untuk tim Pralon/)).toBeTruthy();
  });
});
