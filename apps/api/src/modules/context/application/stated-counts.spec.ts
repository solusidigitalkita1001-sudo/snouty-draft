/**
 * Jangan menanyakan ulang apa yang sudah disebut (P27-02).
 *
 * Laporan pemilik 2026-10-23: "ada user nanya bangun rumah dengan spesifikasi beberapa udah
 * disebutin, tp snouty malah menanyakan ulang bbrp spesifikasi yang disebutin tadi".
 *
 * Sebabnya pagar grounding: ia hanya menerima angka yang tersurat PERSIS di dekat kata bendanya,
 * lalu diam-diam memakai angka lain yang kebetulan ada di teks. Kalimat yang membagi per lantai
 * atau per ruang kehilangan jumlahnya, dan alat yang disebut tanpa angka hilang sama sekali.
 *
 * Tes ini memakai keluaran model yang BENAR untuk tiap kalimat, lalu memeriksa apa yang lolos
 * pagar. Dua sisinya sama penting: yang disebut harus masuk, yang tidak disebut harus tetap
 * ditolak (laju halusinasi 0 %, docs/EVALUATION.md).
 */

import { describe, expect, it } from 'vitest';
import type { Extraction } from '../../ai/domain/extraction-schema.js';
import { confirmCount, extractionToUpdates, statedCounts } from './extraction-to-updates.js';

const BATH = 'kamar mandi|km|toilet|wc|bathrooms?|toilets?|restrooms?';
const KITCHEN = 'dapur|kitchens?|pantry';

const fields = (model: Extraction, message: string): Record<string, unknown> =>
  Object.fromEntries(extractionToUpdates(model, message).map((u) => [u.path, u.value]));

const HOUSE = (floors: number, bathrooms: number, kitchens?: number, basins?: number): Extraction =>
  ({
    building: { type: 'residential', floors },
    fixtures: {
      bathrooms,
      ...(kitchens === undefined ? {} : { kitchens }),
      ...(basins === undefined ? {} : { basins }),
    },
    water: { source: 'municipal' },
  }) as Extraction;

describe('jumlah yang tersebar di kalimat tetap terbaca', () => {
  it('"tiap lantai ada 2 kamar mandi" di rumah 2 lantai = 4, bukan 2', () => {
    const message = 'mau bangun rumah dua lantai, tiap lantai ada 2 kamar mandi, dapur 1, PDAM';
    expect(fields(HOUSE(2, 4, 1), message)).toMatchObject({
      'building.floors': 2,
      'fixtures.bathrooms': 4,
      'fixtures.kitchens': 1,
    });
  });

  it('jumlah per lantai dijumlahkan: 1 + 2 = 3 kamar mandi', () => {
    const message =
      'rumah 2 lantai, lantai 1 ada 1 kamar mandi dan dapur, lantai 2 ada 2 kamar mandi, toren atap';
    expect(fields(HOUSE(2, 3, 1), message)).toMatchObject({ 'fixtures.bathrooms': 3 });
  });

  it('alat yang disebut tanpa angka tidak hilang — dapur tidak ditanyakan lagi', () => {
    const message =
      'rumah 2 lantai, lantai 1 ada 1 kamar mandi dan dapur, lantai 2 ada 2 kamar mandi';
    expect(fields(HOUSE(2, 3, 1), message)['fixtures.kitchens']).toBe(1);
  });

  it('kalimat yang tidak terbaca parser teks memakai bacaan model, asal tidak lebih kecil', () => {
    const message =
      'rumah 3 lantai dengan 4 kamar tidur, masing-masing ada kamar mandi dalam, plus 1 kamar mandi tamu, dapur 1, wastafel 2';
    expect(fields(HOUSE(3, 5, 1, 2), message)).toMatchObject({
      'fixtures.bathrooms': 5,
      'fixtures.basins': 2,
      'fixtures.kitchens': 1,
    });
  });

  it('kalimat lugas tetap apa adanya', () => {
    const message = 'saya mau bangun rumah 2 lantai, 3 kamar mandi, 1 dapur, sumber air PDAM';
    expect(fields(HOUSE(2, 3, 1), message)).toMatchObject({
      'building.floors': 2,
      'fixtures.bathrooms': 3,
      'fixtures.kitchens': 1,
      'water.source': 'municipal',
    });
  });
});

describe('pagar halusinasi tetap berdiri', () => {
  it('pesan tanpa fakta bangunan menolak seluruh angka model', () => {
    const message = 'mau tanya soal pipa dong';
    expect(fields(HOUSE(2, 3, 1, 2), message)).toEqual({});
  });

  it('kata bendanya tidak disebut sama sekali → angkanya ditolak', () => {
    expect(confirmCount('rumah 2 lantai', BATH, 3)).toBeUndefined();
    expect(confirmCount('rumah 2 lantai', KITCHEN, 1)).toBeUndefined();
  });

  it('angka yang jauh dari kata bendanya bukan bukti', () => {
    // "2" milik lantai, bukan wastafel; wastafel tidak disebut.
    expect(confirmCount('rumah 2 lantai', 'wastafel', 2)).toBeUndefined();
  });

  it('nol hanya dengan peniadaan di dekat kata bendanya', () => {
    expect(confirmCount('rumah 2 lantai tanpa dapur', KITCHEN, 0)).toBe(0);
    expect(confirmCount('rumah 2 lantai dengan dapur', KITCHEN, 0)).toBeUndefined();
  });

  it('angka tak masuk akal ditolak walau kata bendanya disebut', () => {
    expect(confirmCount('rumah 2 lantai ada kamar mandi', BATH, 900)).toBeUndefined();
  });
});

describe('statedCounts membaca angka yang menempel kata bendanya', () => {
  it('mengumpulkan semua angka yang tersurat', () => {
    expect(statedCounts('lantai 1 ada 1 kamar mandi, lantai 2 ada 2 kamar mandi', BATH)).toEqual([
      1, 2,
    ]);
  });

  it('kata bilangan ikut terbaca', () => {
    expect(statedCounts('di bawah satu kamar mandi, di atas dua kamar mandi', BATH)).toEqual([
      1, 2,
    ]);
  });

  it('kata benda tanpa angka tidak memberi angka', () => {
    expect(statedCounts('ada dapur di belakang', KITCHEN)).toEqual([]);
  });
});

/** Nilai yang tercatat untuk satu field, dibaca dari teks saja (model dilewati). */
const recorded = (message: string, path: string): unknown =>
  extractionToUpdates({} as Extraction, message).find((update) => update.path === path)?.value;

describe('angka bersatuan adalah ukuran, bukan jumlah (produksi 2026-12-09)', () => {
  const TERRACE =
    'saya bangun rumah dengan 1 kamar mandi, dan keran air ke teras dan kolam ikan hias di depan rumah, jarak toren ke kamar mandi 6 meter dengan 2 keran, dan ke depan 10 meter dengan 2 keran saya pakai pipa 1/2 inch, hitung kebutuhan pipa dan fitting';

  it('"kamar mandi 6 meter" bukan enam kamar mandi', () => {
    expect(statedCounts(TERRACE, BATH)).toEqual([1]);
    expect(recorded(TERRACE, 'fixtures.bathrooms')).toBe(1);
  });

  it('jarak di depan kata bendanya juga bukan jumlah', () => {
    expect(statedCounts('jarak 6 meter ke kamar mandi, kamar mandinya 2', BATH)).toEqual([2]);
    expect(statedCounts('dapur 3x4 m, 1 dapur', KITCHEN)).toEqual([1]);
  });

  it('keran yang disebut per jalur dijumlahkan', () => {
    expect(recorded(TERRACE, 'fixtures.outletCount')).toBe(4);
  });

  it('titik lama dan titik tambahan tidak dijumlahkan menjadi titik air rumah', () => {
    const message = 'rumah sudah ada 4 titik air, mau tambah 2 titik air di belakang';
    expect(recorded(message, 'fixtures.outletCount')).toBeUndefined();
  });
});

describe('permintaan BOQ yang menyebut pilihan suplai (produksi 2026-12-09)', () => {
  const BOQ =
    'Buatkan estimasi kebutuhan pipa uPVC untuk rumah 2 lantai. Kamar mandi: 2 unit (1 di lantai dasar, 1 di lantai atas). Dapur: 1 unit. Bedakan pipa air bersih dan air buangan. Panjang pipa (dalam batang standar 4 meter, cadangan 10–15%) serta fitting utama (elbow/knee 90° dan 45°, tee). Pertanyaan klarifikasi jika ada data sistem suplai air (PDAM, sumur bor/pompa pendorong, toren atas) yang perlu disesuaikan.';

  it('yang dinyatakan tetap tercatat', () => {
    expect(recorded(BOQ, 'building.floors')).toBe(2);
    expect(recorded(BOQ, 'fixtures.bathrooms')).toBe(2);
    expect(recorded(BOQ, 'fixtures.kitchens')).toBe(1);
    expect(recorded(BOQ, 'water.installationType')).toBe('both');
  });

  it('daftar kemungkinan sumber bukan sumber yang dinyatakan', () => {
    expect(recorded(BOQ, 'water.source')).toBeUndefined();
    expect(recorded(BOQ, 'water.boosterPump')).toBeUndefined();
    expect(recorded(BOQ, 'water.transferPump')).toBeUndefined();
  });

  it('"dalam batang standar 4 meter" bukan kedalaman sumur', () => {
    expect(recorded(BOQ, 'water.wellDepthM')).toBeUndefined();
  });

  it('panjang batang pipa bukan panjang jalur utama', () => {
    expect(recorded(BOQ, 'building.dimensions')).toBeUndefined();
    expect(recorded('rumah 1 lantai, jalur utama 8 meter', 'building.dimensions')).toEqual({
      mainRunMeters: 8,
    });
  });

  it('kedalaman yang memang disebut tetap terbaca', () => {
    expect(recorded('air dari sumur, dalam 12 meter', 'water.wellDepthM')).toBe(12);
    expect(recorded('sumur bor kedalaman kira-kira 30 m', 'water.wellDepthM')).toBe(30);
  });

  it('satu asal air tetap terbaca seperti biasa', () => {
    expect(recorded('rumah 2 lantai, air PDAM masuk toren atas', 'water.source')).toBe(
      'rooftop_tank',
    );
  });
});
