/**
 * P41-01 — layar "Pertanyaan tak terjawab": topik diurutkan dari yang paling sering, kalimatnya
 * bisa dibuka, topik bisa ditandai sudah ditangani, dan tidak ada label mesin di layar.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ fetchUnanswered: vi.fn(), markUnansweredHandled: vi.fn() }));
vi.mock('./dashboard-api', () => api);

const { UnansweredPanel, repeatedSentences } = await import('./unanswered-panel');

const sentence = (id: string, text: string, occurredOn: string, reason = 'not_in_catalog') => ({
  id,
  sentence: text,
  reason,
  occurredOn,
  handledOn: null,
});

const GAS = {
  id: 'G1',
  representative: 'ada pipa gas?',
  count: 3,
  reasons: [
    { reason: 'not_in_catalog', count: 2 },
    { reason: 'no_source', count: 1 },
  ],
  intent: 'product_range',
  topic: 'pipa_gas_internal',
  firstOn: '2026-11-20',
  lastOn: '2026-12-09',
  sentences: [
    sentence('G1', 'ada pipa gas?', '2026-12-09'),
    sentence('G2', 'pralon jual pipa gas ga', '2026-12-01'),
    sentence('G3', 'pipa buat gas elpiji, hubungi [TELEPON]', '2026-11-20', 'no_source'),
  ],
};
const WARRANTY = {
  id: 'W1',
  representative: 'subduct itu buat apa',
  count: 1,
  reasons: [{ reason: 'no_source', count: 1 }],
  intent: null,
  topic: null,
  firstOn: '2026-12-05',
  lastOn: '2026-12-05',
  sentences: [sentence('W1', 'subduct itu buat apa', '2026-12-05', 'no_source')],
};

const report = (over: object = {}) => ({
  kind: 'ok',
  value: {
    days: 90,
    fromDay: '2026-09-13',
    view: 'open',
    total: 4,
    truncated: false,
    reasons: [
      { reason: 'not_in_catalog', count: 2 },
      { reason: 'no_source', count: 2 },
    ],
    groups: [GAS, WARRANTY],
    ...over,
  },
});

beforeEach(() => {
  api.fetchUnanswered.mockReset();
  api.markUnansweredHandled.mockReset();
});

describe('layar pertanyaan tak terjawab (P41-01)', () => {
  it('topik terbanyak dulu, dengan jumlah, sebab dalam bahasa biasa, dan rentang tanggalnya', async () => {
    api.fetchUnanswered.mockResolvedValue(report());
    render(<UnansweredPanel />);

    const rows = await screen.findAllByRole('listitem');
    const first = rows.find((row) => within(row).queryByText('3 kali') !== null)!;
    expect(within(first).getByText('ada pipa gas?')).toBeDefined();
    expect(within(first).getByText('Tidak ada di katalog')).toBeDefined();
    expect(within(first).getByText(/20 Nov – 9 Des/)).toBeDefined();
    expect(screen.getByText('1 kali')).toBeDefined();
    // Sembilan puluh hari yang belum ditangani adalah tampilan awalnya.
    expect(api.fetchUnanswered).toHaveBeenCalledWith(90, 'open');
    expect(screen.getByText('Kenapa belum terjawab')).toBeDefined();
  });

  it('label mesin tidak pernah tampil — hanya kalimat orang dan sebabnya', async () => {
    api.fetchUnanswered.mockResolvedValue(report());
    const { container } = render(<UnansweredPanel />);
    await screen.findByText('3 kali');
    const text = container.textContent ?? '';
    for (const internal of ['not_in_catalog', 'no_source', 'product_range', 'pipa_gas_internal']) {
      expect(text).not.toContain(internal);
    }
  });

  it('kalimat sebuah topik dibuka di tempat; topik satu kalimat tidak punya tombolnya', async () => {
    api.fetchUnanswered.mockResolvedValue(report());
    render(<UnansweredPanel />);
    const open = await screen.findByRole('button', { name: 'Lihat 3 kalimat' });
    expect(screen.queryByText('pralon jual pipa gas ga')).toBeNull();
    fireEvent.click(open);
    expect(screen.getByText('pralon jual pipa gas ga')).toBeDefined();
    expect(screen.getByText(/hubungi \[TELEPON\]/)).toBeDefined();
    // Terbuka: tombolnya kini "Tutup", dan topik satu kalimat memang tidak punya tombol buka.
    expect(screen.queryAllByRole('button', { name: /^Lihat/ })).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }));
    expect(screen.queryByText('pralon jual pipa gas ga')).toBeNull();
  });

  it('menandai sudah ditangani mengirim id kalimat topik itu lalu memuat ulang', async () => {
    api.fetchUnanswered
      .mockResolvedValueOnce(report())
      .mockResolvedValueOnce(report({ total: 1, groups: [WARRANTY] }));
    api.markUnansweredHandled.mockResolvedValue(null);
    render(<UnansweredPanel />);
    const buttons = await screen.findAllByRole('button', { name: 'Tandai sudah ditangani' });
    fireEvent.click(buttons[0]!);
    await waitFor(() =>
      expect(api.markUnansweredHandled).toHaveBeenCalledWith(['G1', 'G2', 'G3'], true),
    );
    await waitFor(() => expect(screen.queryByText('ada pipa gas?')).toBeNull());
    // Topik yang tersisa kini juga topik terbanyak, jadi kalimatnya ada di kartu angka dan di daftar.
    expect(screen.getAllByText('subduct itu buat apa').length).toBeGreaterThan(0);
  });

  it('tanda yang gagal tersimpan dikatakan, dan daftarnya tidak berubah', async () => {
    api.fetchUnanswered.mockResolvedValue(report());
    api.markUnansweredHandled.mockResolvedValue('generic');
    render(<UnansweredPanel />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Tandai sudah ditangani' }))[0]!);
    expect((await screen.findByRole('alert')).textContent).toContain('belum tersimpan');
    expect(screen.getByText('3 kali')).toBeDefined();
  });

  it('periode dan tampilan mengubah permintaannya; yang sudah ditangani bisa dibuka lagi', async () => {
    api.fetchUnanswered.mockResolvedValue(report());
    api.markUnansweredHandled.mockResolvedValue(null);
    render(<UnansweredPanel />);
    await screen.findByText('3 kali');
    fireEvent.click(screen.getByRole('button', { name: '30 hari terakhir' }));
    await waitFor(() => expect(api.fetchUnanswered).toHaveBeenCalledWith(30, 'open'));
    fireEvent.click(await screen.findByRole('button', { name: 'Sudah ditangani' }));
    await waitFor(() => expect(api.fetchUnanswered).toHaveBeenCalledWith(30, 'handled'));
    fireEvent.click((await screen.findAllByRole('button', { name: 'Buka lagi' }))[0]!);
    await waitFor(() =>
      expect(api.markUnansweredHandled).toHaveBeenCalledWith(['G1', 'G2', 'G3'], false),
    );
  });

  it('tanpa data: kalimat kosong, dan pilihan tampilannya tetap ada', async () => {
    api.fetchUnanswered.mockResolvedValue(report({ total: 0, reasons: [], groups: [] }));
    render(<UnansweredPanel />);
    expect(
      await screen.findByText('Belum ada pertanyaan tak terjawab di periode ini.'),
    ).toBeDefined();
    expect(screen.getByRole('button', { name: 'Sudah ditangani' })).toBeDefined();
    expect(screen.queryByText('Kenapa belum terjawab')).toBeNull();
  });

  it('gagal memuat: pesan dan tombol muat ulang', async () => {
    api.fetchUnanswered.mockResolvedValue({ kind: 'failed' });
    render(<UnansweredPanel />);
    expect(await screen.findByRole('button', { name: 'Muat ulang' })).toBeDefined();
  });

  it('lebih dari dua belas topik: sisanya di balik satu tombol', async () => {
    const groups = Array.from({ length: 15 }, (_, i) => ({
      ...WARRANTY,
      id: `T${i}`,
      representative: `pertanyaan ke-${i}`,
      sentences: [sentence(`T${i}`, `pertanyaan ke-${i}`, '2026-12-05', 'no_source')],
    }));
    api.fetchUnanswered.mockResolvedValue(report({ total: 15, groups }));
    render(<UnansweredPanel />);
    await screen.findByText('pertanyaan ke-11');
    expect(screen.queryByText('pertanyaan ke-14')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tampilkan semua 15 topik' }));
    expect(screen.getByText('pertanyaan ke-14')).toBeDefined();
  });

  it('repeatedSentences menjumlahkan topik yang muncul lebih dari sekali', () => {
    expect(repeatedSentences([GAS, WARRANTY] as never)).toBe(3);
  });
});
