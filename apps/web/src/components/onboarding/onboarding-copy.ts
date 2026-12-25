/**
 * Teks pop-up kunjungan pertama (DD-02); kolom isiannya ada di `auth-copy.ts`.
 *
 * Empat butir penjelas lokasi TIDAK BOLEH diparafrase: kalimatnya membawa janji
 * kebijakan (docs/PRIVACY.md §4), bukan sekadar redaksi.
 */

import type { Locale } from '@snouty/shared-types';
import { pickCopy, type CopyShape } from '../copy';

export const ONBOARDING_COPY = {
  register: {
    title: 'Buat akun, lalu ceritakan bangunan Anda',
    subtitle: 'Konsultasi dan hasil hitungannya tersimpan, bisa dibuka lagi kapan saja.',
  },
  location: {
    title: 'Akun Anda sudah jadi',
    subtitle:
      'Dengan mengaktifkan lokasi, SNOUTY dapat membantu Pralon memahami pola kebutuhan produk berdasarkan wilayah dan meningkatkan analisis pasar.',
  },

  locationNote: {
    knowTitle: 'Yang perlu Anda tahu',
    // Janji kebijakan — jangan diparafrase.
    points: [
      'Berbagi lokasi bersifat opsional.',
      'SNOUTY tetap bisa digunakan tanpa lokasi.',
      'Data wilayah dipakai untuk analisis kebutuhan pasar, bukan untuk menentukan rekomendasi.',
      'Tingkat detail cukup di level kota/kabupaten.',
    ],
    granted: {
      title: 'Lokasi berhasil diaktifkan',
      body: 'Terima kasih. Informasi wilayah membantu meningkatkan insight kebutuhan pasar. Bisa dinonaktifkan kapan saja dari pengaturan.',
    },
    denied: {
      title: 'Tidak masalah, kita lanjut saja',
      body: 'SNOUTY tetap bekerja penuh tanpa lokasi. Anda bisa mengaktifkannya nanti dari menu bantuan.',
    },
    blocked: {
      title: 'Izin lokasi diblokir oleh browser',
      body: 'Anda tetap dapat menggunakan SNOUTY. Bila ingin mengaktifkannya, ubah izin lokasi untuk situs ini pada pengaturan browser.',
    },
  },

  actions: {
    enableLocation: 'Aktifkan lokasi',
    requesting: 'Meminta izin…',
    later: 'Nanti saja',
    start: 'Mulai konsultasi',
    continueAsGuest: 'Lanjut sebagai tamu',
    close: 'Tutup',
  },
} as const;

export const ONBOARDING_COPY_EN: CopyShape<typeof ONBOARDING_COPY> = {
  register: {
    title: 'Create an account, then tell us about your building',
    subtitle: 'Your consultations and calculations are saved, ready to reopen any time.',
  },
  location: {
    title: 'Your account is ready',
    subtitle:
      'With location enabled, SNOUTY can help Pralon understand product demand by region and improve market analysis.',
  },

  locationNote: {
    knowTitle: 'What you should know',
    points: [
      'Sharing your location is optional.',
      'SNOUTY can still be used without location.',
      'Regional data is used for market-demand analysis, not to determine recommendations.',
      'City/regency level of detail is enough.',
    ],
    granted: {
      title: 'Location enabled',
      body: 'Thank you. Regional information helps improve market-demand insight. You can turn it off anytime in settings.',
    },
    denied: {
      title: "No problem, let's continue",
      body: 'SNOUTY works fully without location. You can enable it later from the help menu.',
    },
    blocked: {
      title: 'Location permission is blocked by the browser',
      body: 'You can still use SNOUTY. If you want to enable it, change the location permission for this site in your browser settings.',
    },
  },

  actions: {
    enableLocation: 'Enable location',
    requesting: 'Requesting permission…',
    later: 'Maybe later',
    start: 'Start the consultation',
    continueAsGuest: 'Continue as a guest',
    close: 'Close',
  },
};

export function onboardingCopy(locale: Locale): CopyShape<typeof ONBOARDING_COPY> {
  return pickCopy(locale, ONBOARDING_COPY, ONBOARDING_COPY_EN);
}
