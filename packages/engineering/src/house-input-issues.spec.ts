/** Review putaran 3, kelompok 2: angka rumah yang janggal ditanya balik. */
import { describe, expect, it } from 'vitest';
import { houseInputIssues } from './house-input-issues.js';

describe('houseInputIssues', () => {
  it('U3: 2 × 2 m, 2 lantai, 6 kamar mandi → 8 m² untuk 6 kamar mandi, kurang dari 2 m² per kamar mandi', () => {
    const [issue] = houseInputIssues({ floors: 2, bathrooms: 6, lengthM: 2, widthM: 2 });
    expect(issue!.code).toBe('area_per_bathroom');
    expect(issue!.question).toBe(
      'Bangunan 2 × 2 m 2 lantai luasnya 8 m², untuk 6 kamar mandi itu kurang dari 2 m² per kamar mandi. Ukuran bangunan dan jumlah kamar mandinya sudah benar?',
    );
  });

  it('tepat 2 m² per kamar mandi masih wajar; luas tapak dipakai bila sisinya tidak ada', () => {
    expect(houseInputIssues({ floors: 1, bathrooms: 2, lengthM: 2, widthM: 2 })).toEqual([]);
    expect(houseInputIssues({ floors: 1, bathrooms: 10, areaM2: 15 })[0]!.code).toBe(
      'area_per_bathroom',
    );
  });

  it('tanah lebih kecil daripada bangunan', () => {
    const [issue] = houseInputIssues({
      floors: 2,
      bathrooms: 2,
      lengthM: 10,
      widthM: 8,
      landLengthM: 8,
      landWidthM: 6,
    });
    expect(issue).toMatchObject({
      code: 'land_smaller_than_building',
      note: 'Tanah 8 × 6 m lebih kecil daripada bangunan 10 × 8 m.',
    });
  });

  it('U1 dan U2 wajar', () => {
    expect(
      houseInputIssues({
        floors: 1,
        bathrooms: 1,
        lengthM: 10,
        widthM: 6,
        landLengthM: 15,
        landWidthM: 8,
      }),
    ).toEqual([]);
    expect(
      houseInputIssues({
        floors: 3,
        bathrooms: 4,
        lengthM: 10,
        widthM: 8,
        landLengthM: 20,
        landWidthM: 10,
      }),
    ).toEqual([]);
  });

  // Laporan SNTY-2026-12-0004: 70 × 70 m, 4 lantai, 7 kamar mandi dihitung sebagai satu rumah.
  it('rumah yang terlalu luas untuk kamar mandinya ditanyakan jenis dan ukurannya', () => {
    const [issue] = houseInputIssues({ floors: 4, bathrooms: 7, lengthM: 70, widthM: 70 });
    expect(issue!.code).toBe('area_for_residential');
    expect(issue!.question).toMatch(/19\.600 m², untuk 7 kamar mandi/);
    expect(issue!.question).toMatch(/gedung, kantor, atau perumahan/);
    // Gedung yang disebut gedung tidak ditanya; rumah besar yang wajar juga tidak.
    expect(
      houseInputIssues({
        floors: 4,
        bathrooms: 7,
        lengthM: 70,
        widthM: 70,
        buildingType: 'light_commercial',
      }),
    ).toEqual([]);
    expect(houseInputIssues({ floors: 2, bathrooms: 2, lengthM: 20, widthM: 15 })).toEqual([]);
  });

  it('hotel bertingkat banyak bukan rumah tinggal yang janggal', () => {
    expect(
      houseInputIssues({
        floors: 8,
        bathrooms: 60,
        lengthM: 30,
        widthM: 20,
        buildingType: 'boarding_house',
      }),
    ).toEqual([]);
  });

  it('data belum lengkap → tidak ada yang dinilai', () => {
    expect(houseInputIssues({ floors: null, bathrooms: 6, lengthM: 2, widthM: 2 })).toEqual([]);
    expect(houseInputIssues({ floors: 2, bathrooms: 6 })).toEqual([]);
  });
});
