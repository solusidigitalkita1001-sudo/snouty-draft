/**
 * Kewajaran masukan rumah (review putaran 3, kelompok 2): angka yang secara fisik janggal ditanyakan
 * ulang sebelum dihitung, bukan dihitung diam-diam. Pengguna boleh menegaskan angkanya; hitungan
 * tetap jalan dan laporan mencatatnya sebagai data yang perlu diverifikasi.
 *
 * Murni dan tanpa bahasa alami: masukannya angka terstruktur, keluarannya kode + kalimat tetap.
 * Satu sumber untuk kartu tanya di percakapan dan catatan di laporan.
 */

/** Kode masalah — disimpan di state saat pengguna menegaskan angkanya. */
export type HouseOutlierCode =
  | 'area_per_bathroom'
  | 'land_smaller_than_building'
  | 'floors_for_residential'
  | 'area_for_residential';

export interface HouseInputFacts {
  readonly floors: number | null;
  /** Jenis bangunan — rumah tinggal 50 lantai bukan rumah tinggal (smoke test 13 Nov 2026). */
  readonly buildingType?: string | null;
  readonly bathrooms: number | null;
  readonly lengthM?: number;
  readonly widthM?: number;
  /** Luas tapak bangunan bila sisinya tidak disebut. */
  readonly areaM2?: number;
  readonly landLengthM?: number;
  readonly landWidthM?: number;
  readonly landAreaM2?: number;
}

export interface HouseInputIssue {
  readonly code: HouseOutlierCode;
  /** Pertanyaan balik di percakapan. */
  readonly question: string;
  readonly questionEn: string;
  /** Catatan di laporan setelah pengguna menegaskan angkanya. */
  readonly note: string;
  readonly noteEn: string;
}

/**
 * Luas lantai terkecil per kamar mandi yang masih wajar (keputusan pemilik 2026-10-13): kamar mandi
 * terkecil sekitar 1,2 × 1,5 m, jadi di bawah 2 m² per kamar mandi berarti bangunannya habis untuk
 * kamar mandi saja.
 */
export const MIN_FLOOR_AREA_PER_BATHROOM_M2 = 2;

/**
 * Luas lantai terbesar per kamar mandi yang masih wajar untuk SATU rumah tinggal (default OQ-111,
 * 2026-12-23). Rumah 70 × 70 m empat lantai dengan 7 kamar mandi — 2.800 m² per kamar mandi —
 * dihitung tanpa ditanya sebagai rumah tinggal, dengan 135 batang pipa cabang (laporan
 * SNTY-2026-12-0004). Angka seluas itu hampir selalu gedung, kawasan, atau salah tulis.
 */
export const MAX_RESIDENTIAL_FLOOR_AREA_PER_BATHROOM_M2 = 500;

/**
 * Jumlah lantai terbanyak yang masih dibaca sebagai rumah tinggal tanpa ditanya (permintaan
 * pemilik di smoke test 13 Nov 2026: "minta konfirmasi di atas ±4 lantai"). Di atasnya bukan
 * ditolak — ditanya sekali, lalu dihitung dengan jawabannya. Angkanya tetap 4 atas keputusan
 * pemilik 2026-11-24 (OQ-97 ditutup): rumah 5 lantai ada, tetapi ia layak satu pertanyaan.
 */
export const MAX_RESIDENTIAL_FLOORS = 4;

const fmt = (n: number, en: boolean) =>
  n.toLocaleString(en ? 'en-US' : 'id-ID', { maximumFractionDigits: 2 });

function footprint(f: HouseInputFacts): number | null {
  if (f.lengthM !== undefined && f.widthM !== undefined) return f.lengthM * f.widthM;
  return f.areaM2 ?? null;
}

function landArea(f: HouseInputFacts): number | null {
  if (f.landLengthM !== undefined && f.landWidthM !== undefined)
    return f.landLengthM * f.landWidthM;
  return f.landAreaM2 ?? null;
}

function sizeText(
  length: number | undefined,
  width: number | undefined,
  area: number,
  en: boolean,
): string {
  return length !== undefined && width !== undefined
    ? `${fmt(length, en)} × ${fmt(width, en)} m`
    : `${fmt(area, en)} m²`;
}

export function houseInputIssues(f: HouseInputFacts): readonly HouseInputIssue[] {
  const issues: HouseInputIssue[] = [];
  const building = footprint(f);
  const floors = f.floors !== null && f.floors >= 1 ? f.floors : null;

  if (building !== null && floors !== null && f.bathrooms !== null && f.bathrooms > 0) {
    const total = building * floors;
    if (total / f.bathrooms < MIN_FLOOR_AREA_PER_BATHROOM_M2) {
      const size = (en: boolean) => sizeText(f.lengthM, f.widthM, building, en);
      const id = `Bangunan ${size(false)} ${floors} lantai luasnya ${fmt(total, false)} m², untuk ${f.bathrooms} kamar mandi itu kurang dari ${MIN_FLOOR_AREA_PER_BATHROOM_M2} m² per kamar mandi.`;
      const en = `A ${size(true)} building on ${floors} floor${floors === 1 ? '' : 's'} has ${fmt(total, true)} m², which for ${f.bathrooms} bathrooms is under ${MIN_FLOOR_AREA_PER_BATHROOM_M2} m² per bathroom.`;
      issues.push({
        code: 'area_per_bathroom',
        question: `${id} Ukuran bangunan dan jumlah kamar mandinya sudah benar?`,
        questionEn: `${en} Are the building size and the number of bathrooms right?`,
        note: id,
        noteEn: en,
      });
    }
  }

  // Rumah tinggal yang lantainya belasan atau puluhan: entah jenis bangunannya bukan rumah
  // tinggal, entah angkanya salah tulis. Dihitung tanpa ditanya, rumah 50 lantai menghasilkan
  // "tekanan di meteran PDAM 18,76 bar" dengan satu pipa 1 inci (smoke test 13 Nov 2026).
  if (
    floors !== null &&
    floors > MAX_RESIDENTIAL_FLOORS &&
    // Hanya rumah tinggal: hotel dan asrama (penginapan) wajar bertingkat banyak.
    f.buildingType === 'residential'
  ) {
    const id = `${floors} lantai untuk bangunan yang disebut rumah tinggal lebih dari ${MAX_RESIDENTIAL_FLOORS} lantai.`;
    const en = `${floors} floors is more than the ${MAX_RESIDENTIAL_FLOORS} floors a house is taken to have.`;
    issues.push({
      code: 'floors_for_residential',
      question: `${id} Jumlah lantai dan jenis bangunannya sudah benar?`,
      questionEn: `${en} Are the number of floors and the building type right?`,
      note: id,
      noteEn: en,
    });
  }
  // Jenis yang tidak disebut dihitung sebagai rumah tinggal, jadi ikut diperiksa.
  const residential =
    f.buildingType === 'residential' || f.buildingType === null || f.buildingType === undefined;
  if (
    building !== null &&
    floors !== null &&
    f.bathrooms !== null &&
    f.bathrooms > 0 &&
    residential
  ) {
    const total = building * floors;
    if (total / f.bathrooms > MAX_RESIDENTIAL_FLOOR_AREA_PER_BATHROOM_M2) {
      const size = (en: boolean) => sizeText(f.lengthM, f.widthM, building, en);
      const id = `Bangunan ${size(false)} ${floors} lantai luasnya ${fmt(total, false)} m², untuk ${f.bathrooms} kamar mandi itu lebih dari ${fmt(MAX_RESIDENTIAL_FLOOR_AREA_PER_BATHROOM_M2, false)} m² per kamar mandi — besar sekali untuk satu rumah.`;
      const en = `A ${size(true)} building on ${floors} floor${floors === 1 ? '' : 's'} has ${fmt(total, true)} m², which for ${f.bathrooms} bathrooms is over ${fmt(MAX_RESIDENTIAL_FLOOR_AREA_PER_BATHROOM_M2, true)} m² per bathroom — very large for one house.`;
      issues.push({
        code: 'area_for_residential',
        question: `${id} Kalau ini gedung, kantor, atau perumahan beberapa rumah, sebutkan saja; kalau ukurannya salah tulis, betulkan di bawah.`,
        questionEn: `${en} If this is an office, a commercial building or several houses, just say so; if the size is a typo, correct it below.`,
        note: id,
        noteEn: en,
      });
    }
  }
  const land = landArea(f);
  if (building !== null && land !== null && land < building) {
    const b = (en: boolean) => sizeText(f.lengthM, f.widthM, building, en);
    const l = (en: boolean) => sizeText(f.landLengthM, f.landWidthM, land, en);
    const id = `Tanah ${l(false)} lebih kecil daripada bangunan ${b(false)}.`;
    const en = `The ${l(true)} plot is smaller than the ${b(true)} building.`;
    issues.push({
      code: 'land_smaller_than_building',
      question: `${id} Ukuran tanah dan bangunannya sudah benar?`,
      questionEn: `${en} Are the plot and building sizes right?`,
      note: id,
      noteEn: en,
    });
  }
  return issues;
}
