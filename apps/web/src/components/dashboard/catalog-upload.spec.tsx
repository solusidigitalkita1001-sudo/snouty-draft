/** P42-50 — admin memuat katalog sendiri: hasilnya, alasan ditolak, dan baris yang salah terbaca. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ uploadCatalog: vi.fn() }));
vi.mock('./dashboard-api', () => api);

const { CatalogUpload } = await import('./catalog-upload');

const onLoaded = vi.fn(async () => undefined);
beforeEach(() => {
  api.uploadCatalog.mockReset();
  onLoaded.mockClear();
});

function fill() {
  render(<CatalogUpload onLoaded={onLoaded} />);
  const file = new File(['sku\n'], 'katalog.csv', { type: 'text/csv' });
  fireEvent.change(screen.getByLabelText('Nama versi'), { target: { value: ' Katalog 2027 ' } });
  fireEvent.change(screen.getByLabelText('Asal datanya'), { target: { value: 'Ekspor ERP' } });
  fireEvent.change(screen.getByLabelText('Berkas CSV'), { target: { files: [file] } });
  return file;
}
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Muat katalog' }));

describe('formulir unggah katalog', () => {
  it('baru bisa dikirim setelah nama, asal, dan berkasnya ada', () => {
    render(<CatalogUpload onLoaded={onLoaded} />);
    expect(screen.getByRole('button', { name: 'Muat katalog' })).toHaveProperty('disabled', true);
  });

  it('berhasil: jumlah produknya disebut dan daftar versinya dimuat ulang', async () => {
    api.uploadCatalog.mockResolvedValue({ kind: 'loaded', rows: 2644 });
    const file = fill();
    submit();

    expect(await screen.findByText('2.644 produk masuk sebagai draft.')).toBeTruthy();
    expect(api.uploadCatalog).toHaveBeenCalledWith({
      file,
      label: 'Katalog 2027',
      sourceDocument: 'Ekspor ERP',
    });
    await waitFor(() => expect(onLoaded).toHaveBeenCalled());
  });

  it('baris yang salah disebut nomornya; sisanya dihitung', async () => {
    api.uploadCatalog.mockResolvedValue({
      kind: 'issues',
      rowsRejected: 25,
      issues: Array.from({ length: 25 }, (_, i) => ({
        rowNumber: i + 2,
        column: 'sku',
        message: 'Kolom `sku` wajib diisi.',
      })),
    });
    fill();
    submit();

    expect(await screen.findByText(/25 baris perlu dibetulkan/)).toBeTruthy();
    expect(screen.getByText('Baris 2')).toBeTruthy();
    expect(screen.getByText('5 catatan lain belum ditampilkan.')).toBeTruthy();
    expect(onLoaded).not.toHaveBeenCalled();
    // Isiannya tidak hilang: yang diulang hanya memilih berkas yang sudah dibetulkan.
    expect(screen.getByLabelText('Nama versi')).toHaveProperty('value', ' Katalog 2027 ');
  });

  it('nama yang sudah dipakai dijelaskan dengan kalimat, bukan kode', async () => {
    api.uploadCatalog.mockResolvedValue({ kind: 'refused', reason: 'label_taken', line: null });
    fill();
    submit();
    expect(await screen.findByText(/Nama versi itu sudah dipakai/)).toBeTruthy();
  });
});
