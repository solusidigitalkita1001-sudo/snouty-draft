/**
 * Video media sosial Pralon (P41-02): satu baris per video yang ditarik dari akun Instagram resmi.
 *
 * Dua hal dipisah tegas di tipe ini. Yang DITARIK (keterangan, tautan, gambar sampul) milik
 * Instagram dan ditimpa setiap penarikan. Yang DIPUTUSKAN orang (status, keluarga produk, topik)
 * milik back-office dan tidak pernah disentuh penarikan — keterangan yang disunting di Instagram
 * tidak boleh menghapus tag yang sudah diperiksa orang.
 */
import type { VideoTopic } from './video-library.port.js';

export const VIDEO_TOPICS = [
  'product',
  'installation',
  'usage',
] as const satisfies readonly VideoTopic[];

/** `pending` = sudah ditarik, belum diperiksa orang. Hanya `approved` yang boleh direkomendasikan. */
export const VIDEO_STATUSES = ['pending', 'approved', 'hidden'] as const;
export type VideoStatus = (typeof VIDEO_STATUSES)[number];

/** Reel dan video feed; foto dan carousel tidak pernah disimpan. */
export const MEDIA_KINDS = ['reel', 'video'] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

export interface VideoTags {
  readonly families: readonly string[];
  readonly topics: readonly VideoTopic[];
}

export interface SocialVideo {
  readonly id: string;
  /** Id media di Instagram — kunci idempotensi penarikan. */
  readonly sourceId: string;
  readonly permalink: string;
  /** Teks luar yang tidak tepercaya: disimpan dan ditampilkan sebagai data, tidak lebih. */
  readonly caption: string;
  /** Alamat sampul di CDN Instagram; bisa kedaluwarsa, jadi tidak pernah dikirim ke browser. */
  readonly remoteThumbnailUrl: string | null;
  /** Jenis berkas salinan sampul di penyimpanan sendiri; `null` = belum ada salinannya. */
  readonly thumbnailMime: string | null;
  readonly mediaKind: MediaKind;
  readonly publishedAt: Date;
  readonly status: VideoStatus;
  /** Tag yang dikonfirmasi orang. Kosong selama belum pernah diperiksa. */
  readonly tags: VideoTags;
  /** Saran mesin dari keterangan; `null` = belum dihitung. */
  readonly suggested: VideoTags | null;
  /** Terisi bila penarikan lengkap terakhir tidak lagi menemukannya di Instagram. */
  readonly goneAt: Date | null;
}

/** Video sebagaimana datang dari sumbernya, sebelum punya baris. */
export interface PulledVideo {
  readonly sourceId: string;
  readonly permalink: string;
  readonly caption: string;
  readonly thumbnailUrl: string | null;
  readonly mediaKind: MediaKind;
  readonly publishedAt: Date;
}

/** Alamat sampul yang boleh dipakai browser: milik origin sendiri, bukan CDN Instagram. */
export function thumbnailPathOf(video: Pick<SocialVideo, 'id' | 'thumbnailMime'>): string | null {
  return video.thumbnailMime !== null ? `/api/v1/videos/${video.id}/thumbnail` : null;
}

// ── Penarikan ────────────────────────────────────────────────────────────────

/** Yang perlu diketahui tentang baris yang sudah ada untuk merencanakan penarikan. */
export type KnownVideo = Pick<SocialVideo, 'id' | 'sourceId' | 'caption' | 'status'>;

export interface PulledChange {
  readonly id: string;
  readonly video: PulledVideo;
  /**
   * Saran lama dibuang supaya dihitung ulang dari keterangan baru — hanya untuk video yang masih
   * menunggu diperiksa. Tag video yang sudah diputuskan orang tidak ikut berubah.
   */
  readonly resuggest: boolean;
}

export interface PullPlan {
  readonly added: readonly PulledVideo[];
  readonly refreshed: readonly PulledChange[];
}

/**
 * Rencana penarikan — fungsi murni, supaya "ditarik dua kali hasilnya sama" bisa dibuktikan tanpa
 * database. Media yang sama dua kali dalam satu tarikan (halaman bergeser saat ada unggahan baru)
 * dihitung sekali.
 */
export function planPull(known: readonly KnownVideo[], pulled: readonly PulledVideo[]): PullPlan {
  const bySource = new Map(known.map((video) => [video.sourceId, video]));
  const seen = new Set<string>();
  const added: PulledVideo[] = [];
  const refreshed: PulledChange[] = [];
  for (const video of pulled) {
    if (seen.has(video.sourceId)) continue;
    seen.add(video.sourceId);
    const existing = bySource.get(video.sourceId);
    if (existing === undefined) {
      added.push(video);
      continue;
    }
    refreshed.push({
      id: existing.id,
      video,
      resuggest: existing.status === 'pending' && existing.caption !== video.caption,
    });
  }
  return { added, refreshed };
}

// ── Keputusan orang ──────────────────────────────────────────────────────────

export interface ReviewDecision extends VideoTags {
  readonly status: VideoStatus;
}

export type ReviewProblem = 'unknown_family' | 'untagged';

/**
 * Yang membuat sebuah keputusan ditolak. Keluarga produk harus ada di katalog yang sedang dipakai
 * — nama keluarga tidak pernah dikarang, juga oleh orang yang mengetik. Video yang disetujui
 * tanpa satu tag pun tidak akan pernah cocok dengan pertanyaan apa pun, jadi menyetujuinya hanya
 * menyembunyikan pekerjaan yang belum selesai.
 */
export function reviewProblem(
  decision: ReviewDecision,
  catalogFamilies: readonly string[],
): ReviewProblem | null {
  if (decision.families.some((family) => !catalogFamilies.includes(family))) {
    return 'unknown_family';
  }
  if (
    decision.status === 'approved' &&
    decision.families.length === 0 &&
    decision.topics.length === 0
  ) {
    return 'untagged';
  }
  return null;
}

/** Urutan tetap dan tanpa kembaran, supaya dua penyimpanan yang sama menghasilkan baris yang sama. */
export function normalizedTags(tags: VideoTags): VideoTags {
  return {
    families: [...new Set(tags.families)].sort(),
    topics: VIDEO_TOPICS.filter((topic) => tags.topics.includes(topic)),
  };
}
