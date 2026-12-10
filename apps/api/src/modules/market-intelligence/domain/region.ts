/**
 * Wilayah event pasar dari geolokasi IP (P26-07, OQ-77). Yang disimpan **provinsi**, bukan kota:
 * kota dari IP di Indonesia sering meleset ke kota penyedia internet dan kadang setingkat kecamatan
 * ("Cicurug"), terlalu sempit untuk ambang k-anonimitas dan terlalu yakin untuk akurasinya. IP di
 * luar Indonesia tidak diberi wilayah.
 *
 * Peta ini kosakata nilai (nama provinsi DB-IP berbahasa Inggris → nama resmi), bukan pola kalimat.
 */
const PROVINCE_ID: Readonly<Record<string, string>> = {
  Aceh: 'Aceh',
  Bali: 'Bali',
  'Bangka–Belitung Islands': 'Kepulauan Bangka Belitung',
  'Bangka-Belitung Islands': 'Kepulauan Bangka Belitung',
  Banten: 'Banten',
  Bengkulu: 'Bengkulu',
  'Central Java': 'Jawa Tengah',
  'Central Kalimantan': 'Kalimantan Tengah',
  'Central Papua': 'Papua Tengah',
  'Central Sulawesi': 'Sulawesi Tengah',
  'East Java': 'Jawa Timur',
  'East Kalimantan': 'Kalimantan Timur',
  'East Nusa Tenggara': 'Nusa Tenggara Timur',
  Gorontalo: 'Gorontalo',
  'Highland Papua': 'Papua Pegunungan',
  Jakarta: 'DKI Jakarta',
  Jambi: 'Jambi',
  Lampung: 'Lampung',
  Maluku: 'Maluku',
  'North Kalimantan': 'Kalimantan Utara',
  'North Maluku': 'Maluku Utara',
  'North Sulawesi': 'Sulawesi Utara',
  'North Sumatra': 'Sumatera Utara',
  Papua: 'Papua',
  Riau: 'Riau',
  'Riau Islands': 'Kepulauan Riau',
  'South Kalimantan': 'Kalimantan Selatan',
  'South Papua': 'Papua Selatan',
  'South Sulawesi': 'Sulawesi Selatan',
  'South Sumatra': 'Sumatera Selatan',
  'Southeast Sulawesi': 'Sulawesi Tenggara',
  'Southwest Papua': 'Papua Barat Daya',
  'West Java': 'Jawa Barat',
  'West Kalimantan': 'Kalimantan Barat',
  'West Nusa Tenggara': 'Nusa Tenggara Barat',
  'West Papua': 'Papua Barat',
  'West Sulawesi': 'Sulawesi Barat',
  'West Sumatra': 'Sumatera Barat',
  Yogyakarta: 'DI Yogyakarta',
  'Special Region of Yogyakarta': 'DI Yogyakarta',
};

/** Bentuk catatan mmdb yang dipakai — negara, subdivisi, kota, dan titik kasarnya. */
export interface GeoRecord {
  readonly country?: { readonly iso_code?: string };
  readonly subdivisions?: readonly { readonly names?: { readonly en?: string } }[];
  readonly city?: { readonly names?: { readonly en?: string } };
  readonly location?: { readonly latitude?: number; readonly longitude?: number };
}

/**
 * Tempat satu event pasar: provinsi, kota perkiraan, dan koordinat yang **dibulatkan 0,1°** (±11 km).
 * Pembulatan itu yang membuat titik di peta tetap setingkat kota — bukan alamat (P26-12, OQ-77).
 */
export interface Place {
  readonly province: string | null;
  readonly city: string | null;
  readonly lat: number | null;
  readonly lng: number | null;
}

const COARSE = 10; // satu angka di belakang koma
const coarse = (v: number | undefined) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(v * COARSE) / COARSE : null;

/**
 * Daftar kota/kabupaten dan titik permukiman yang menunjuk ke sana (GeoNames, CC BY 4.0;
 * `data/places/id-districts.json`, dibangun `scripts/build-places.mjs`). `points` deret rata:
 * lintang×1000, bujur×1000, indeks ke `districts`.
 */
export interface DistrictIndex {
  readonly districts: readonly (readonly [name: string, province: string | null])[];
  readonly points: readonly number[];
  /** Nama kecamatan/kota: [nama, lintang×1000, bujur×1000, indeks ke `districts`]. */
  readonly named?: readonly (readonly [string, number, number, number])[];
}

/**
 * Lebih jauh dari ini dari permukiman mana pun berarti titiknya di laut atau di luar Indonesia
 * (Singapura ±23 km dari Batam) — lebih baik tanpa kota daripada kota yang salah.
 */
const MAX_DISTRICT_KM = 15;
/** Seberapa jauh titik IP boleh meleset dari tempat yang namanya ia sebut. */
const MAX_NAMED_KM = 25;
const KM_PER_DEGREE = 111.2;

/**
 * Tempat dari sebuah koordinat (P40-52): kota/kabupaten terdekat dan provinsinya, dengan titik
 * yang dibulatkan 0,1°. Koordinat masuknya tidak pernah keluar dari fungsi ini.
 */
export function placeAt(
  index: DistrictIndex | null,
  lat: number,
  lng: number,
  /**
   * Nama tempat yang disebut sumber titiknya (kota versi basis data IP). Titik IP sering meleset
   * beberapa kilometer ke kota tetangga — "Ciputat" di [-6,24; 106,70] jatuh di Kota Tangerang —
   * jadi tempat bernama sama di sekitar titik itu didahulukan daripada permukiman terdekat.
   */
  name: string | null = null,
): Place | null {
  if (index === null || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const shrink = Math.cos((lat * Math.PI) / 180);
  const squaredTo = (pointLat: number, pointLng: number) => {
    const dy = pointLat / 1000 - lat;
    const dx = (pointLng / 1000 - lng) * shrink;
    return dx * dx + dy * dy;
  };
  let best = -1;
  let bestSquared = Infinity;
  let limitKm = MAX_DISTRICT_KM;

  const wanted = name?.trim().toLowerCase() ?? '';
  if (wanted !== '') {
    for (const [candidate, pointLat, pointLng, district] of index.named ?? []) {
      if (candidate.toLowerCase() !== wanted) continue;
      const squared = squaredTo(pointLat, pointLng);
      if (squared < bestSquared) {
        bestSquared = squared;
        best = district;
      }
    }
    if (Math.sqrt(bestSquared) * KM_PER_DEGREE <= MAX_NAMED_KM) limitKm = MAX_NAMED_KM;
    else {
      best = -1;
      bestSquared = Infinity;
    }
  }
  if (best < 0) {
    const { points } = index;
    for (let i = 0; i + 2 < points.length; i += 3) {
      const squared = squaredTo(points[i] ?? 0, points[i + 1] ?? 0);
      if (squared < bestSquared) {
        bestSquared = squared;
        best = points[i + 2] ?? -1;
      }
    }
  }
  const district = index.districts[best];
  if (district === undefined || Math.sqrt(bestSquared) * KM_PER_DEGREE > limitKm) {
    return null;
  }
  const [city, province] = district;
  return {
    province: province === null ? null : (PROVINCE_ID[province] ?? province),
    city,
    lat: coarse(lat),
    lng: coarse(lng),
  };
}

/**
 * Titik perangkat dari header permintaan: `"lintang,bujur"`. Parser nilai, bukan penebak kalimat.
 * Dibulatkan 0,01° (±1 km) begitu terbaca, sekalipun klien mengirim lebih rinci.
 */
export function parseDevicePoint(raw: unknown): { lat: number; lng: number } | null {
  if (typeof raw !== 'string' || !/^-?\d{1,2}(\.\d{1,6})?,-?\d{1,3}(\.\d{1,6})?$/.test(raw)) {
    return null;
  }
  const [lat = NaN, lng = NaN] = raw.split(',').map(Number);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat: Math.round(lat * 100) / 100, lng: Math.round(lng * 100) / 100 };
}

/**
 * Tempat dari catatan geolokasi IP. Nama kota versi basis data IP sering setingkat kecamatan
 * ("Ciputat", "Cicurug"); bila daftar kota/kabupaten ada, titiknya dinaikkan ke kota/kabupaten
 * tempat ia berada (pemilik 2026-12-10: "masa semuanya di Ciputat").
 */
export function placeOf(
  record: GeoRecord | null | undefined,
  index: DistrictIndex | null = null,
): Place {
  const province = provinceOf(record);
  if (province === null) return { province: null, city: null, lat: null, lng: null };
  const lat = record?.location?.latitude;
  const lng = record?.location?.longitude;
  const named = record?.city?.names?.en ?? null;
  if (typeof lat === 'number' && typeof lng === 'number') {
    const district = placeAt(index, lat, lng, named);
    // Provinsinya ikut dari titik yang sama: basis data IP masih menaruh Ciputat di "Jawa Barat"
    // (Banten berdiri sendiri sejak 2000), dan "Kota Tangerang Selatan, Jawa Barat" adalah dua
    // jawaban yang saling membantah. Kota dan provinsi harus datang dari satu sumber.
    if (district !== null && district.province !== null) return district;
  }
  return { province, city: named === '' ? null : named, lat: coarse(lat), lng: coarse(lng) };
}

export function provinceOf(record: GeoRecord | null | undefined): string | null {
  if (record?.country?.iso_code !== 'ID') return null;
  const name = record.subdivisions?.[0]?.names?.en;
  if (name === undefined || name.trim() === '') return null;
  // Nama baru yang belum ada di peta tetap setingkat provinsi — disimpan apa adanya.
  return PROVINCE_ID[name] ?? name;
}
