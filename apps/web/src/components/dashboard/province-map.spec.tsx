/**
 * P26-12 — peta permintaan: zona provinsi dengan jumlahnya, klik memfokuskan provinsi dan memunculkan
 * titik kotanya, dan angka yang sama tetap terbaca sebagai teks.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { MapDemand } from './dashboard-api';
import { readFileSync } from 'node:fs';
import { ProvinceMap } from './province-map';
import atlas from './provinces.json';

const NAMES = atlas.provinces.map((p) => p.name);
const css = readFileSync('src/components/dashboard/province-map.module.css', 'utf8');

const MAP: MapDemand = {
  provinces: [
    { name: 'Jawa Barat', count: 12 },
    { name: 'Bali', count: 5 },
  ],
  points: [
    { city: 'Bandung', province: 'Jawa Barat', lat: -6.9, lng: 107.6, count: 7 },
    { city: 'Bekasi', province: 'Jawa Barat', lat: -6.2, lng: 107.0, count: 5 },
    { city: 'Denpasar', province: 'Bali', lat: -8.7, lng: 115.2, count: 5 },
  ],
  withoutRegion: 3,
  suppressedPoints: 2,
};

describe('peta permintaan (P26-12)', () => {
  it('provinsi dan jumlahnya terbaca sebagai teks, bukan hanya warna', () => {
    render(<ProvinceMap map={MAP} />);
    // Chip legenda: nama + jumlahnya sebagai teks, bukan hanya warna zona.
    expect(screen.getByRole('button', { name: /Jawa Barat\s*12/ })).toBeDefined();
    expect(screen.getByRole('button', { name: /Bali\s*5/ })).toBeDefined();
    expect(screen.getByText('17 konsultasi dari 2 provinsi')).toBeDefined();
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain(
      'Jawa Barat: 12 konsultasi',
    );
  });

  it('klik provinsi memfokuskannya dan hanya menampilkan kota di dalamnya', () => {
    render(<ProvinceMap map={MAP} />);
    fireEvent.click(screen.getByRole('button', { name: /Jawa Barat/ }));
    const svg = screen.getByRole('img');
    expect(within(svg).getByText('Bandung')).toBeDefined();
    expect(within(svg).getByText('Bekasi')).toBeDefined();
    expect(within(svg).queryByText('Denpasar')).toBeNull();
    expect(screen.getByText(/Jawa Barat — sebaran kota/)).toBeDefined();
  });

  it('provinsi lain bisa ditekan di peta selagi satu provinsi terbuka, dan kotanya ikut pindah (P40-53)', () => {
    render(<ProvinceMap map={MAP} />);
    const zone = (name: string) =>
      screen.getByRole('img').querySelectorAll('path')[NAMES.indexOf(name)]!;

    fireEvent.click(zone('Jawa Barat'));
    fireEvent.click(zone('Bali'));

    const svg = screen.getByRole('img');
    expect(within(svg).getByText('Denpasar')).toBeDefined();
    expect(within(svg).queryByText('Bandung')).toBeNull();
    expect(screen.getByText(/Bali — sebaran kota/)).toBeDefined();
    const cities = screen.getByText('Kota').nextElementSibling;
    expect(cities?.textContent).toBe('Denpasar5');
    // Zona tetangga yang meredup tidak boleh mati terhadap klik.
    expect(css).not.toMatch(/\.zoneDim\s*\{[^}]*pointer-events:\s*none/);
  });

  it('titik kota memuat jumlahnya, jadi terbaca tanpa menunjuknya (P40-53)', () => {
    render(<ProvinceMap map={MAP} />);
    fireEvent.click(screen.getByRole('button', { name: /Jawa Barat/ }));
    const bandung = within(screen.getByRole('img')).getByText('Bandung').parentElement;
    expect(bandung?.textContent).toBe('7Bandung');
  });

  it('daftar di samping peta terurut dari yang terbanyak, dan kota provinsi terpilih ikut terdaftar', () => {
    render(<ProvinceMap map={{ ...MAP, provinces: [...MAP.provinces].reverse() }} />);
    const rows = screen.getAllByRole('button').map((row) => row.textContent);
    expect(rows[0]).toContain('Jawa Barat');
    expect(rows[1]).toContain('Bali');

    fireEvent.click(screen.getByRole('button', { name: /Jawa Barat/ }));
    const cities = screen.getByText('Kota').nextElementSibling;
    expect(cities?.textContent).toContain('Bandung7');
    expect(cities?.textContent).toContain('Bekasi5');
  });

  it('provinsi tanpa titik menyebut sebab yang benar (P40-54)', () => {
    const only = (withCity: number) => ({
      provinces: [{ name: 'Jawa Barat', count: 32, withCity }],
      points: [],
      withoutRegion: 0,
      suppressedPoints: 0,
    });
    const { unmount } = render(<ProvinceMap map={only(0)} />);
    fireEvent.click(screen.getByRole('button', { name: /Jawa Barat/ }));
    expect(
      screen.getByText(/32 konsultasi di provinsi ini hanya tercatat provinsinya/),
    ).toBeDefined();
    expect(screen.queryByText(/tiap kota masih kurang dari 5/)).toBeNull();
    unmount();

    render(<ProvinceMap map={only(8)} />);
    fireEvent.click(screen.getByRole('button', { name: /Jawa Barat/ }));
    expect(screen.getByText(/tiap kota masih kurang dari 5/)).toBeDefined();
  });

  it('titik yang lebih sedikit dari jumlah provinsinya dijelaskan (P40-54)', () => {
    render(
      <ProvinceMap
        map={{
          ...MAP,
          provinces: [{ name: 'Jawa Barat', count: 40, withCity: 15 }],
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Jawa Barat/ }));
    expect(screen.getByText(/12 dari 40 konsultasi tampil sebagai titik kota/)).toBeDefined();
  });

  it('bisa kembali ke seluruh Indonesia', () => {
    render(<ProvinceMap map={MAP} />);
    fireEvent.click(screen.getByRole('button', { name: /Bali\s*5/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Lihat seluruh Indonesia' }));
    expect(screen.getByText('Peta permintaan')).toBeDefined();
  });

  it('konsultasi tanpa wilayah dan kota di bawah ambang disebut, bukan dihilangkan diam-diam', () => {
    render(<ProvinceMap map={MAP} />);
    expect(
      screen.getByText(/3 konsultasi tanpa wilayah · 2 di kota dengan kurang dari 5/),
    ).toBeDefined();
  });

  it('tanpa wilayah sama sekali: kalimat kosong', () => {
    render(
      <ProvinceMap map={{ provinces: [], points: [], withoutRegion: 0, suppressedPoints: 0 }} />,
    );
    expect(screen.getAllByText('Belum ada wilayah yang bisa ditampilkan.').length).toBeGreaterThan(
      0,
    );
  });
});
