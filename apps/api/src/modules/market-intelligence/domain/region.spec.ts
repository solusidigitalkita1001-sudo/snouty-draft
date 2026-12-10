/**
 * P40-52 — tempat event pasar: kota/kabupaten dari koordinat, bukan nama kecamatan versi basis
 * data IP ("masa semuanya di Ciputat", pemilik 2026-12-10).
 */
import { describe, expect, it } from 'vitest';
import { parseDevicePoint, placeAt, placeOf, type DistrictIndex } from './region.js';

const INDEX: DistrictIndex = {
  districts: [
    ['Kota Tangerang Selatan', 'Banten'],
    ['Kota Administrasi Jakarta Selatan', 'Jakarta'],
    ['Kota Bandung', 'West Java'],
    ['Kota Tangerang', 'Banten'],
  ],
  points: [
    -6311, 106747, 0, -6343, 106738, 0, -6261, 106810, 1, -6917, 107619, 2, -6240, 106700, 3,
  ],
  named: [
    ['Ciputat', -6306, 106718, 0],
    ['Ciputat', -6990, 107678, 2],
  ],
};

describe('placeAt', () => {
  it('titik perangkat → kota/kabupaten terdekat, provinsi resmi, titik dibulatkan 0,1°', () => {
    expect(placeAt(INDEX, -6.34, 106.74)).toEqual({
      province: 'Banten',
      city: 'Kota Tangerang Selatan',
      lat: -6.3,
      lng: 106.7,
    });
    expect(placeAt(INDEX, -6.92, 107.61)?.province).toBe('Jawa Barat');
    expect(placeAt(INDEX, -6.26, 106.81)?.province).toBe('DKI Jakarta');
  });

  it('jauh dari permukiman mana pun (laut, luar negeri) atau tanpa daftar → tanpa tempat', () => {
    expect(placeAt(INDEX, 1.35, 103.82)).toBeNull();
    expect(placeAt(null, -6.34, 106.74)).toBeNull();
    expect(placeAt(INDEX, Number.NaN, 106.74)).toBeNull();
  });
});

describe('placeOf (IP)', () => {
  const ciputat = {
    country: { iso_code: 'ID' },
    subdivisions: [{ names: { en: 'Banten' } }],
    city: { names: { en: 'Ciputat' } },
    location: { latitude: -6.3111, longitude: 106.7475 },
  };

  it('nama kecamatan dari basis data IP dinaikkan ke kota/kabupatennya', () => {
    expect(placeOf(ciputat, INDEX)).toEqual({
      province: 'Banten',
      city: 'Kota Tangerang Selatan',
      lat: -6.3,
      lng: 106.7,
    });
  });

  it('titik IP yang meleset ke kota tetangga: nama tempatnya yang menentukan kota/kabupaten', () => {
    // Keadaan nyata di produksi: "Ciputat" di [-6,2; 106,7], permukiman terdekatnya Kota Tangerang.
    expect(placeAt(INDEX, -6.2, 106.7)?.city).toBe('Kota Tangerang');
    expect(placeAt(INDEX, -6.2, 106.7, 'Ciputat')?.city).toBe('Kota Tangerang Selatan');
    // Nama yang sama ratusan kilometer dari titiknya tidak dipakai.
    expect(placeAt(INDEX, -6.92, 107.61, 'Ciputat')?.city).toBe('Kota Bandung');
    expect(placeAt(INDEX, -6.2, 106.7, 'Tempat Tak Dikenal')?.city).toBe('Kota Tangerang');
  });

  it('tanpa daftar: nama dari IP dipertahankan', () => {
    expect(placeOf(ciputat, null).city).toBe('Ciputat');
  });

  it('provinsi yang salah di basis data IP ikut dibetulkan dari titiknya', () => {
    // Keadaan nyata di produksi 2026-12-10: 852 konsultasi "Ciputat, Jawa Barat".
    const stale = { ...ciputat, subdivisions: [{ names: { en: 'West Java' } }] };
    expect(placeOf(stale, INDEX)).toMatchObject({
      province: 'Banten',
      city: 'Kota Tangerang Selatan',
    });
  });

  it('titik IP yang jauh dari kota mana pun: provinsi dan nama dari IP dipertahankan', () => {
    const remote = { ...ciputat, location: { latitude: -9.5, longitude: 100 } };
    expect(placeOf(remote, INDEX)).toMatchObject({ province: 'Banten', city: 'Ciputat' });
  });

  it('IP di luar Indonesia tetap tanpa wilayah', () => {
    expect(placeOf({ ...ciputat, country: { iso_code: 'SG' } }, INDEX).province).toBeNull();
  });
});

describe('parseDevicePoint', () => {
  it('membaca "lintang,bujur" dan membulatkannya 0,01°', () => {
    expect(parseDevicePoint('-6.288412,106.717935')).toEqual({ lat: -6.29, lng: 106.72 });
    expect(parseDevicePoint('-6.3,106.7')).toEqual({ lat: -6.3, lng: 106.7 });
  });

  it('nilai yang bukan koordinat ditolak', () => {
    for (const raw of ['Ciputat', '', '-6.3', '95,200', '-6.3;106.7', undefined, ['-6.3,106.7']]) {
      expect(parseDevicePoint(raw)).toBeNull();
    }
  });
});
