/**
 * P41-02 — layar Video. Yang dipaku: tanpa akun tersambung layarnya jujur (tidak ada daftar
 * contoh), saran tag hanya terpilih — tidak tersimpan — sampai orang menyetujui, tombol tarik
 * hanya untuk admin, dan sampul yang gagal dimuat menjadi petak polos.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VideoBoard, VideoCard } from './dashboard-api';

const api = vi.hoisted(() => ({
  fetchVideoBoard: vi.fn(),
  reviewVideo: vi.fn(),
  syncVideos: vi.fn(),
}));
vi.mock('./dashboard-api', () => api);

const session = vi.hoisted(() => ({ roles: ['admin'] as string[] }));
vi.mock('../auth/session', () => ({
  getCurrentUser: () => ({ name: 'Orang Pralon', tier: 'registered', roles: session.roles }),
}));

const { VideoPanel } = await import('./video-panel');

function video(over: Partial<VideoCard> = {}): VideoCard {
  return {
    id: '01V1DE00000000000000000001',
    permalink: 'https://www.instagram.com/reel/CxAbCdEfGhI/',
    caption: 'Cara menyambung pipa PVC AW dengan lem yang benar',
    thumbnailUrl: '/api/v1/videos/01V1DE00000000000000000001/thumbnail',
    mediaKind: 'reel',
    publishedAt: '2026-11-20T03:15:27.000Z',
    status: 'pending',
    tags: { families: [], topics: [] },
    suggested: { families: ['PVC AW'], topics: ['installation'] },
    gone: false,
    ...over,
  };
}

function board(over: Partial<VideoBoard> = {}) {
  const value: VideoBoard = {
    connected: true,
    counts: { pending: 1, approved: 4, hidden: 2 },
    families: ['PVC AW', 'PVC D', 'FITTING PVC'],
    lastSync: { at: '2026-12-11T01:00:00.000Z', outcome: 'ok', failure: null, added: 1 },
    status: 'pending',
    videos: [video()],
    ...over,
  };
  return { kind: 'ok' as const, value };
}

const pressed = (name: string) =>
  screen.getByRole('button', { name }).getAttribute('aria-pressed') === 'true';

beforeEach(() => {
  session.roles = ['admin'];
  api.fetchVideoBoard.mockReset().mockResolvedValue(board());
  api.reviewVideo.mockReset().mockResolvedValue(null);
  api.syncVideos.mockReset().mockResolvedValue({ kind: 'ok', fetched: 3, added: 2 });
});

describe('akun Instagram belum tersambung', () => {
  it('mengatakan apa yang ditunggu, tanpa daftar dan tanpa tombol tarik', async () => {
    api.fetchVideoBoard.mockResolvedValue(
      board({
        connected: false,
        counts: { pending: 0, approved: 0, hidden: 0 },
        lastSync: null,
        videos: [],
      }),
    );
    render(<VideoPanel />);

    expect(await screen.findByText(/Akun Instagram Pralon belum tersambung/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tarik sekarang' })).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByRole('button', { name: /Menunggu diperiksa/ })).toBeNull();
  });

  it('video yang sudah pernah ditarik tetap bisa diperiksa walau sambungannya putus', async () => {
    api.fetchVideoBoard.mockResolvedValue(board({ connected: false }));
    render(<VideoPanel />);

    expect(await screen.findByText(/Cara menyambung pipa PVC AW/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tarik sekarang' })).toBeNull();
  });
});

describe('antrean', () => {
  it('tiga segmen membawa jumlahnya, dan berpindah segmen memuat status itu', async () => {
    render(<VideoPanel />);

    const approved = await screen.findByRole('button', { name: /Disetujui\s*4/ });
    expect(screen.getByRole('button', { name: /Menunggu diperiksa\s*1/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Disembunyikan\s*2/ })).toBeTruthy();

    fireEvent.click(approved);
    await waitFor(() => expect(api.fetchVideoBoard).toHaveBeenLastCalledWith('approved'));
  });

  it('baris video memuat keterangan, tanggal yang dibaca orang, dan tautan ke Instagram', async () => {
    render(<VideoPanel />);

    expect(await screen.findByText(/Cara menyambung pipa PVC AW/)).toBeTruthy();
    expect(screen.getByText(/20 Nov 2026 · Reel/)).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Buka di Instagram' });
    expect(link.getAttribute('href')).toBe('https://www.instagram.com/reel/CxAbCdEfGhI/');
    expect(link.getAttribute('rel')).toContain('noopener');
  });

  it('sampul dimuat dari origin sendiri', async () => {
    const { container } = render(<VideoPanel />);
    await screen.findByText(/Cara menyambung pipa PVC AW/);

    expect(container.querySelector('img')?.getAttribute('src')).toBe(
      '/api/v1/videos/01V1DE00000000000000000001/thumbnail',
    );
  });

  it('sampul yang gagal dimuat diganti petak polos', async () => {
    const { container } = render(<VideoPanel />);
    await screen.findByText(/Cara menyambung pipa PVC AW/);

    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
  });

  it('video tanpa sampul dan tanpa keterangan tetap tampil sebagai baris', async () => {
    api.fetchVideoBoard.mockResolvedValue(
      board({ videos: [video({ thumbnailUrl: null, caption: '' })] }),
    );
    const { container } = render(<VideoPanel />);

    expect(await screen.findByText('Tanpa keterangan')).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
  });

  it('segmen kosong mengatakannya', async () => {
    api.fetchVideoBoard.mockResolvedValue(board({ videos: [] }));
    render(<VideoPanel />);

    expect(await screen.findByText('Tidak ada video yang menunggu diperiksa.')).toBeTruthy();
  });

  it('video yang sudah dihapus dari Instagram ditandai', async () => {
    api.fetchVideoBoard.mockResolvedValue(board({ videos: [video({ gone: true })] }));
    render(<VideoPanel />);

    expect(await screen.findByText('Sudah tidak ada di Instagram')).toBeTruthy();
  });
});

describe('tag dan keputusan', () => {
  it('saran tampil terpilih, dan layar mengatakan itu baru saran', async () => {
    render(<VideoPanel />);
    await screen.findByText(/Cara menyambung pipa PVC AW/);

    expect(pressed('Pemasangan')).toBe(true);
    expect(pressed('Produk')).toBe(false);
    expect(pressed('PVC AW')).toBe(true);
    expect(pressed('PVC D')).toBe(false);
    expect(screen.getByText(/Periksa dulu sebelum menyetujui/)).toBeTruthy();
  });

  it('menyetujui mengirim tag yang sudah diubah orang, bukan sarannya', async () => {
    render(<VideoPanel />);
    await screen.findByText(/Cara menyambung pipa PVC AW/);

    fireEvent.click(screen.getByRole('button', { name: 'PVC AW' }));
    fireEvent.click(screen.getByRole('button', { name: 'FITTING PVC' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pemakaian' }));
    fireEvent.click(screen.getByRole('button', { name: 'Setujui' }));

    await waitFor(() =>
      expect(api.reviewVideo).toHaveBeenCalledWith('01V1DE00000000000000000001', 'approved', {
        families: ['FITTING PVC'],
        topics: ['installation', 'usage'],
      }),
    );
    // Antrean dimuat ulang setelah tersimpan.
    await waitFor(() => expect(api.fetchVideoBoard).toHaveBeenCalledTimes(2));
  });

  it('menyembunyikan tidak butuh tag', async () => {
    api.fetchVideoBoard.mockResolvedValue(board({ videos: [video({ suggested: null })] }));
    render(<VideoPanel />);
    await screen.findByText(/Cara menyambung pipa PVC AW/);

    fireEvent.click(screen.getByRole('button', { name: 'Sembunyikan' }));
    await waitFor(() =>
      expect(api.reviewVideo).toHaveBeenCalledWith('01V1DE00000000000000000001', 'hidden', {
        families: [],
        topics: [],
      }),
    );
  });

  it('penolakan API dijelaskan dengan kalimat, dan antreannya tidak dimuat ulang', async () => {
    api.reviewVideo.mockResolvedValue('untagged');
    api.fetchVideoBoard.mockResolvedValue(board({ videos: [video({ suggested: null })] }));
    render(<VideoPanel />);
    await screen.findByText(/Cara menyambung pipa PVC AW/);

    fireEvent.click(screen.getByRole('button', { name: 'Setujui' }));
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Pilih paling sedikit satu topik atau keluarga produk sebelum menyetujui.',
    );
    expect(api.fetchVideoBoard).toHaveBeenCalledTimes(1);
  });

  it('video yang disetujui menampilkan tag yang dikonfirmasi, bisa diubah atau disembunyikan', async () => {
    api.fetchVideoBoard.mockResolvedValue(
      board({
        status: 'approved',
        videos: [
          video({
            status: 'approved',
            tags: { families: ['PVC D'], topics: ['usage'] },
            suggested: { families: ['PVC AW'], topics: ['installation'] },
          }),
        ],
      }),
    );
    render(<VideoPanel />);
    await screen.findByText(/Cara menyambung pipa PVC AW/);

    expect(pressed('PVC D')).toBe(true);
    expect(pressed('PVC AW')).toBe(false);
    expect(pressed('Pemakaian')).toBe(true);
    expect(screen.queryByText(/Periksa dulu sebelum menyetujui/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Simpan tag' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Setujui' })).toBeNull();
  });

  it('keluarga yang sudah keluar dari katalog tetap tampil supaya bisa dilepas', async () => {
    api.fetchVideoBoard.mockResolvedValue(
      board({
        families: ['PVC AW'],
        videos: [video({ status: 'approved', tags: { families: ['PVC LAMA'], topics: [] } })],
      }),
    );
    render(<VideoPanel />);
    await screen.findByText(/Cara menyambung pipa PVC AW/);

    expect(pressed('PVC LAMA')).toBe(true);
  });

  it('tanpa katalog, layar mengatakan keluarga belum bisa dipilih', async () => {
    api.fetchVideoBoard.mockResolvedValue(
      board({ families: [], videos: [video({ suggested: null })] }),
    );
    render(<VideoPanel />);

    expect(await screen.findByText(/keluarga produk belum bisa dipilih/)).toBeTruthy();
    expect(
      within(screen.getByRole('group', { name: 'Topik' })).getAllByRole('button'),
    ).toHaveLength(3);
  });
});

describe('tarik sekarang', () => {
  it('admin bisa menarik, dan hasilnya disebut', async () => {
    render(<VideoPanel />);

    fireEvent.click(await screen.findByRole('button', { name: 'Tarik sekarang' }));
    expect(await screen.findByText('2 video baru masuk antrean.')).toBeTruthy();
    expect(api.syncVideos).toHaveBeenCalledTimes(1);
  });

  it('catalog_admin tidak melihat tombolnya — API pun menolaknya', async () => {
    session.roles = ['catalog_admin'];
    render(<VideoPanel />);

    await screen.findByText(/Cara menyambung pipa PVC AW/);
    expect(screen.queryByRole('button', { name: 'Tarik sekarang' })).toBeNull();
  });

  it('penarikan yang gagal karena sambungan menjelaskan apa yang harus dilakukan', async () => {
    api.syncVideos.mockResolvedValue({ kind: 'failed', reason: 'auth' });
    render(<VideoPanel />);

    fireEvent.click(await screen.findByRole('button', { name: 'Tarik sekarang' }));
    expect(await screen.findByText(/Sambungan ke Instagram perlu diperbarui/)).toBeTruthy();
  });

  it('kegagalan penarikan terjadwal terakhir tampil tanpa harus menekan apa pun', async () => {
    api.fetchVideoBoard.mockResolvedValue(
      board({
        lastSync: { at: '2026-12-11T01:00:00.000Z', outcome: 'failed', failure: 'auth', added: 0 },
      }),
    );
    render(<VideoPanel />);

    expect(await screen.findByText(/Sambungan ke Instagram perlu diperbarui/)).toBeTruthy();
  });
});

describe('akses', () => {
  it('akun tanpa akses diarahkan masuk', async () => {
    api.fetchVideoBoard.mockResolvedValue({ kind: 'forbidden' as const });
    render(<VideoPanel />);

    expect(await screen.findByText(/Halaman ini untuk tim Pralon/)).toBeTruthy();
  });
});
