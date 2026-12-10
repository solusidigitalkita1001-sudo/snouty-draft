import type { MetadataRoute } from 'next';
import { APP_CANVAS } from '@snouty/ui/tokens';

/**
 * Manifest aplikasi (P40-33, pemilik 2026-12-10): SNOUTY bisa dipasang di layar utama ponsel dan
 * dibuka layar penuh, tanpa bilah browser. Hanya itu — tidak ada service worker, jadi tanpa
 * sinyal ia tetap tidak tampil; browser masa kini tidak lagi mensyaratkannya untuk pemasangan.
 *
 * Yang dibaca orang dari berkas ini hanya nama di bawah ikon dan di dialog pemasangan, jadi
 * isinya nama dan satu kalimat, sama dengan layar muat. `id` dipaku supaya aplikasi yang sudah
 * dipasang tetap aplikasi yang sama bila `start_url` kelak berubah.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'SNOUTY',
    short_name: 'SNOUTY',
    description: 'Asisten solusi perpipaan Pralon.',
    lang: 'id',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    // Warna layar pembuka dan bilah judul: kanvas, supaya menyatu dengan layar muat bermaskot.
    background_color: APP_CANVAS.light,
    theme_color: APP_CANVAS.light,
    icons: [
      { src: '/icons/app-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/app-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      {
        src: '/icons/app-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
