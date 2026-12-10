/**
 * Titik perangkat untuk analisis wilayah (P40-52, docs/PRIVACY.md §4).
 *
 * Wilayah konsultasi dulu hanya ditebak dari alamat IP; sekantor berbagi satu IP, jadi semua orang
 * menumpuk di satu titik. Bila pengguna mengizinkan lokasi, titik perangkatnya ikut dikirim pada
 * permintaan yang mencatat konsultasi — dibulatkan 0,01° (±1 km) DI SINI, sebelum meninggalkan
 * browser, dan server segera meringkasnya menjadi kota/kabupaten.
 *
 * Tidak pernah memunculkan dialog izin: itu hanya terjadi di onboarding, atas tombol pengguna.
 */
import { LOCATION_LS_KEY } from './onboarding-api';

export const DEVICE_PLACE_HEADER = 'x-snouty-place';
const POINT_KEY = 'snouty_device_point';

const round = (value: number) => (Math.round(value * 100) / 100).toFixed(2);

/** `"lintang,bujur"` yang sudah dibulatkan; `null` untuk nilai yang bukan koordinat. */
export function coarsePoint(latitude: number, longitude: number): string | null {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return `${round(latitude)},${round(longitude)}`;
}

/** Menyimpan titik yang baru dibaca untuk sesi tab ini. */
export function rememberDevicePoint(latitude: number, longitude: number): void {
  const point = coarsePoint(latitude, longitude);
  if (point === null) return;
  try {
    sessionStorage.setItem(POINT_KEY, point);
  } catch {
    /* penyimpanan diblokir: konsultasi tetap jalan, wilayahnya dari IP */
  }
}

export function forgetDevicePoint(): void {
  try {
    sessionStorage.removeItem(POINT_KEY);
  } catch {
    /* tidak ada yang perlu dihapus */
  }
}

function locationAllowed(): boolean {
  try {
    return localStorage.getItem(LOCATION_LS_KEY) === 'granted';
  } catch {
    return false;
  }
}

/** Header untuk permintaan yang mencatat konsultasi; kosong tanpa izin atau tanpa titik. */
export function devicePlaceHeaders(): Record<string, string> {
  if (!locationAllowed()) return {};
  try {
    const point = sessionStorage.getItem(POINT_KEY);
    return point === null ? {} : { [DEVICE_PLACE_HEADER]: point };
  } catch {
    return {};
  }
}

/**
 * Membaca ulang titik perangkat di kunjungan berikutnya — hanya bila pengguna sudah mengizinkan
 * lokasi di SNOUTY dan browser masih memegang izinnya, supaya tidak ada dialog yang muncul sendiri.
 */
export async function refreshDevicePoint(): Promise<void> {
  if (!locationAllowed() || typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return;
  }
  try {
    const status = await navigator.permissions?.query({ name: 'geolocation' });
    if (status?.state !== 'granted') return;
  } catch {
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (position) => rememberDevicePoint(position.coords.latitude, position.coords.longitude),
    () => undefined,
    { timeout: 6_000, maximumAge: 600_000 },
  );
}
