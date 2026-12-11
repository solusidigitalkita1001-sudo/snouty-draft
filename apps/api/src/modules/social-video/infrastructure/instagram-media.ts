/**
 * Bentuk jawaban `GET /{ig-user-id}/media` dan pemetaannya ke video (docs/SOCIAL_VIDEO.md §2).
 *
 * Jawaban API adalah masukan dari luar: divalidasi di tepi, dan satu media yang bentuknya aneh
 * hanya dilewati — tidak menggagalkan seluruh penarikan. Hampir setiap field opsional karena
 * dokumentasi Meta sendiri menyebut `caption` dan `media_product_type` tidak selalu dikirim.
 */
import { z } from 'zod';
import type { MediaKind, PulledVideo } from '../domain/social-video.js';

/** Field yang diminta — tidak ada `media_url`: berkas videonya tidak pernah diambil. */
export const MEDIA_FIELDS = [
  'id',
  'caption',
  'media_type',
  'media_product_type',
  'permalink',
  'thumbnail_url',
  'timestamp',
] as const;

const MediaSchema = z.object({
  id: z.string().min(1).max(64),
  caption: z.string().optional(),
  media_type: z.string(),
  media_product_type: z.string().optional(),
  permalink: z.string().optional(),
  thumbnail_url: z.string().optional(),
  timestamp: z.string(),
});

export const MediaPageSchema = z.object({
  data: z.array(z.unknown()),
  paging: z
    .object({
      cursors: z.object({ after: z.string().min(1).optional() }).optional(),
      next: z.string().optional(),
    })
    .optional(),
});
export type MediaPage = z.infer<typeof MediaPageSchema>;

/** Batas keterangan Instagram 2.200 karakter; lebih dari itu bukan keterangan yang wajar. */
const CAPTION_LIMIT = 2_200;
const URL_LIMIT = 2_048;
const PERMALINK_HOSTS: readonly string[] = ['www.instagram.com', 'instagram.com'];

/**
 * Satu media menjadi video, atau `null` bila ia bukan video yang boleh direkomendasikan.
 *
 * Yang dilewati: foto, carousel (tautannya membuka album, bukan video), story dan iklan
 * (`media_product_type`), serta media yang tautannya bukan ke instagram.com — tautan itu kelak
 * ditampilkan ke pengguna, jadi alamat lain tidak pernah disimpan.
 */
export function videoOf(raw: unknown): PulledVideo | null {
  const parsed = MediaSchema.safeParse(raw);
  if (!parsed.success) return null;
  const media = parsed.data;
  if (media.media_type !== 'VIDEO') return null;
  const mediaKind = kindOf(media.media_product_type);
  if (mediaKind === null) return null;
  const permalink = httpsUrl(media.permalink);
  if (permalink === null || !PERMALINK_HOSTS.includes(new URL(permalink).hostname)) return null;
  const publishedAt = instantOf(media.timestamp);
  if (publishedAt === null) return null;
  return {
    sourceId: media.id,
    permalink,
    caption: (media.caption ?? '').slice(0, CAPTION_LIMIT),
    thumbnailUrl: httpsUrl(media.thumbnail_url),
    mediaKind,
    publishedAt,
  };
}

/** Tanpa `media_product_type` (tidak selalu dikirim) video dianggap video feed biasa. */
function kindOf(productType: string | undefined): MediaKind | null {
  if (productType === undefined || productType === 'FEED') return 'video';
  if (productType === 'REELS') return 'reel';
  return null;
}

function httpsUrl(value: string | undefined): string | null {
  if (value === undefined || value.length > URL_LIMIT) return null;
  try {
    return new URL(value).protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

/** API menulis zona waktu sebagai `+0000`; ISO 8601 yang dibaca `Date` memakai `+00:00`. */
function instantOf(timestamp: string): Date | null {
  const date = new Date(timestamp.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isNaN(date.getTime()) ? null : date;
}
