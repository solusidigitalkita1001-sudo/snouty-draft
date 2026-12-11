/**
 * Sumber video — akun Instagram resmi Pralon lewat API resminya, tidak pernah lewat scraping.
 * Port ini tidak tahu apa pun tentang HTTP; adapternya di `infrastructure/`.
 */
import type { PulledVideo } from './social-video.js';

export const VIDEO_SOURCE = Symbol('VIDEO_SOURCE');

/**
 * Mengapa sebuah penarikan gagal, dalam empat sebab yang bisa ditindaklanjuti orang:
 * `auth` berarti sambungan akun perlu diperbarui, sisanya berarti coba lagi nanti.
 */
export const PULL_FAILURES = ['auth', 'rate_limited', 'unavailable', 'invalid_response'] as const;
export type PullFailure = (typeof PULL_FAILURES)[number];

export type PullResult =
  /** Akun belum disambungkan: bukan kegagalan, hanya belum ada yang bisa ditarik. */
  | { readonly kind: 'not_connected' }
  | {
      readonly kind: 'ok';
      readonly videos: readonly PulledVideo[];
      /** Jumlah media yang dilihat, termasuk foto dan carousel yang dilewati. */
      readonly mediaSeen: number;
      /** Seluruh halaman terbaca. Hanya tarikan lengkap yang boleh menyimpulkan sebuah video hilang. */
      readonly complete: boolean;
    }
  | { readonly kind: 'failed'; readonly reason: PullFailure };

export interface VideoSource {
  readonly connected: boolean;
  pull(): Promise<PullResult>;
}
