/**
 * Mutasi RELATIF jumlah (P16-12): "tambah satu kamar mandi" atas state 3 kamar mandi berarti 4,
 * bukan 1. Arah (tambah/kurangi) dikenali modul `understanding` dari contoh; angkanya dibaca
 * parser nilai dari teks — tanpa angka berarti satu. Fungsi murni: tidak menyentuh model.
 *
 * Hanya field JUMLAH yang relatif; field lain (sumber air, jenis bangunan) tetap absolut.
 */
import type { RequirementFieldPath, RequirementState } from '@snouty/shared-types';
import type { MutationOpLabel } from '../../understanding/domain/labels.js';
import {
  COUNT_NOUNS,
  floorNamedAsPlace,
  mentionsCount,
  namesAFloor,
  saysPerFloor,
  tapsMentioned,
} from '../application/extraction-to-updates.js';
import type { FieldUpdate } from './context-merger.js';
import { readField } from './requirement-field.js';

/** Kata benda jumlah disebut di pesan (dengan atau tanpa angka). */
function mentionsNoun(message: string, noun: string): boolean {
  return new RegExp(`\\b(?:${noun})\\b`, 'i').test(message);
}

/**
 * Keran yang ditambah dengan letaknya: di tiap lantai, atau di satu lantai yang disebut. Di
 * produksi 2026-12-10 "tambahkan keran air di masing teras lantai" menjadikan rumah 2 lantai
 * 3 lantai dengan "1 titik air yang sudah ada".
 */
function addedTaps(message: string, state: RequirementState, perFloor: boolean): FieldUpdate[] {
  const count = tapsMentioned(message);
  const floors = state.building.floors.value;
  if (count === undefined || typeof floors !== 'number') return [];
  // Jumlah titik air yang ditetapkan pengguna sendiri tetap jalurnya sendiri.
  if (state.fixtures.outletCount.value !== null) return [];
  const place = perFloor ? undefined : floorNamedAsPlace(message, floors);
  if (!perFloor && place === undefined) return [];
  const outdoor = state.fixtures.outdoorTaps?.value ?? 0;
  const upper = state.fixtures.upperFloorTaps?.value ?? 0;
  const onGround = perFloor || place?.level === 1 ? count : 0;
  const above = perFloor
    ? count * (floors - 1)
    : place !== undefined && place.level > 1
      ? count
      : 0;
  const out: FieldUpdate[] = [];
  if (onGround > 0) {
    out.push({ path: 'fixtures.outdoorTaps', value: outdoor + onGround, source: 'user_stated' });
  }
  if (above > 0) {
    out.push({ path: 'fixtures.upperFloorTaps', value: upper + above, source: 'user_stated' });
  }
  return out;
}

export function applyRelativeCounts(
  updates: readonly FieldUpdate[],
  message: string,
  state: RequirementState,
  op: MutationOpLabel | null,
): FieldUpdate[] {
  if (op === null) return [...updates];
  const sign = op === 'add' ? 1 : -1;
  const out: FieldUpdate[] = [];
  const handled = new Set<RequirementFieldPath>();
  // Yang diubah adalah yang jumlahnya terbaca dari pesan ini. "mau nambah 1 kamar mandi di lantai
  // 2" menambah kamar mandi — "lantai" di situ letaknya, bukan yang ditambah — tetapi dulu setiap
  // kata benda jumlah yang DISEBUT ikut naik satu, sehingga rumah 2 lantai menjadi 3 lantai
  // (produksi 2026-11-02). Bila pesan tidak memuat satu jumlah pun ("kurangi kamar mandinya"),
  // semua yang disebut tetap dihitung relatif seperti sebelumnya.
  const stated = new Set(
    updates
      .filter((u) => typeof u.value === 'number' && u.path in COUNT_NOUNS)
      .map((u) => u.path as RequirementFieldPath),
  );

  const perFloor = saysPerFloor(message);
  const placedOnFloor = namesAFloor(message) || perFloor;
  const taps = op === 'add' ? addedTaps(message, state, perFloor) : [];
  if (taps.length > 0) {
    // Keran yang letaknya tersurat sudah tercatat sebagai keran luar / keran lantai atas; ia bukan
    // "jumlah titik air rumah", dan bukan titik air lama sebuah renovasi.
    return [
      ...updates.filter((u) => u.path !== 'fixtures.outletCount' && !u.path.startsWith('water.')),
      ...taps,
    ];
  }
  // Alat lain yang ikut disebut: lantainya letak ("tambah kamar mandi di lantai atas").
  const otherNoun = (Object.entries(COUNT_NOUNS) as [RequirementFieldPath, string][]).some(
    ([path, noun]) => path !== 'building.floors' && mentionsNoun(message, noun),
  );

  for (const [path, noun] of Object.entries(COUNT_NOUNS) as [RequirementFieldPath, string][]) {
    if (!mentionsNoun(message, noun)) continue;
    if (stated.size > 0 && !stated.has(path)) continue;
    // Lantai yang disebut dengan namanya ("lantai 2", "dari lantai 2") adalah LETAK, bukan yang ditambah, juga ketika pesannya tidak memuat
    // jumlah alat yang dikenal: "tambahkan 1 pipa untuk tanaman hidroponik di teras lantai 2"
    // menjadikan rumah 2 lantai 3 lantai.
    if (path === 'building.floors' && (placedOnFloor || otherNoun)) continue;
    // Data renovasi (titik air lama, tambahan) hanya dari angka yang tersurat: "tambah keran air"
    // dulu mencatat "1 titik air yang sudah ada".
    if (path.startsWith('water.') && !stated.has(path)) continue;
    // "tambah 2 titik air" pada pipa yang sudah ada tercatat sebagai titik tambahan; jumlah titik
    // rumahnya tidak ikut naik satu (uji ulang 2026-12-29: balasannya menyebut "1 titik air").
    if (path === 'fixtures.outletCount' && updates.some((u) => u.path === 'water.addedOutlets'))
      continue;
    const absolute = updates.find((u) => u.path === path);
    const literal =
      absolute !== undefined &&
      typeof absolute.value === 'number' &&
      mentionsCount(message, absolute.value, noun);
    // Angka yang TIDAK tersurat berarti parser nilai menghitung totalnya dari kalimat itu sendiri:
    // "sekarang 2 kamar mandi tambah 1" sudah berarti 3. Menjadikannya delta membuang angka yang
    // disebut pengguna — di produksi 2026-11-04 kalimat itu tercatat 1 kamar mandi, bukan 3.
    if (absolute !== undefined && typeof absolute.value === 'number' && !literal) {
      out.push(absolute);
      handled.add(path);
      continue;
    }
    // Angka di pesan adalah DELTA ("tambah 2 titik air"); tanpa angka, satu. `mentionsCount`
    // memastikan angkanya memang berdekatan dengan kata bendanya.
    const delta = literal && typeof absolute.value === 'number' ? absolute.value : 1;
    const current = readField(state, path).value;
    const base = typeof current === 'number' ? current : 0;
    out.push({ path, value: Math.max(0, base + sign * delta), source: 'user_stated' });
    handled.add(path);
  }

  for (const update of updates) if (!handled.has(update.path)) out.push(update);
  return out;
}
