/**
 * Rekomendasi video — video Instagram Pralon yang pas, di samping jawaban. docs/VIDEO_RECOMMENDATION.md.
 *
 * Tiga hal yang dijaga di sini, bukan di pemanggil:
 *
 *   - **Tidak pernah menahan atau menggagalkan jawaban.** Pustaka yang lambat, penyandi yang
 *     tumbang, atau galat apa pun berakhir sebagai "tidak ada video" — jawabannya sudah benar
 *     tanpa kartu ini.
 *   - **Tidak ada panggilan model generatif.** Satu-satunya model yang disentuh adalah penyandi
 *     teks, dan itu pun hanya untuk caption — di latar, sekali per video. Vektor pertanyaan
 *     datang dari pemahaman pesan giliran itu, yang sudah menghitungnya.
 *   - **Caption tidak pernah keluar dari modul ini** selain sebagai judul yang sudah dirapikan
 *     (`video-title.ts`): tidak ke prompt, tidak ke klien.
 */
import type { Logger } from 'pino';
import type { VideoCardItem } from '@snouty/shared-types';
import type { TextEncoder } from '../../ai/domain/text-encoder.port.js';
import type { LibraryVideo, VideoLibrary } from '../domain/video-library.port.js';
import { matchVideos, plausibleVideos, type VideoAsk } from '../domain/video-match.js';
import { isInstagramPermalink, videoTitle } from '../domain/video-title.js';

/** Vektor pertanyaan dari pemahaman pesan; hanya sebanding dengan caption dari penyandi yang sama. */
export interface QuestionVector {
  readonly encoderId: string;
  readonly vector: Float32Array;
}

export interface VideoRequest {
  readonly ask: VideoAsk;
  readonly question: QuestionVector | null;
}

export interface VideoRecommendationOptions {
  /** Umur daftar video yang disetujui di memori; persetujuan baru terlihat paling lambat selama ini. */
  readonly ttlMs: number;
  /** Lama maksimum giliran menunggu pustaka pada pemuatan pertama; lewat itu, tanpa video. */
  readonly loadBudgetMs: number;
  readonly now: () => number;
}

const DEFAULTS: VideoRecommendationOptions = {
  ttlMs: 5 * 60_000,
  loadBudgetMs: 300,
  now: () => Date.now(),
};

/**
 * Hanya caption video terbaru sebanyak ini yang disandikan. Di server produksi penyandi memakan
 * ±0,3 detik per teks dan dipakai bersama pemahaman pesan; video di luar batas ini tetap bisa
 * cocok lewat tag keluarga dan topiknya.
 */
const MAX_ENCODED_CAPTIONS = 200;
/** Awal caption sudah memuat isinya; ekornya tagar. Teks pendek juga lebih murah disandikan. */
const CAPTION_CHARS = 400;
/** Sama dengan ukuran batch penyandi (`openai-embedding.encoder.ts`): lebih dari dua, ia macet. */
const ENCODE_STEP = 2;

interface EncodedCaption {
  readonly text: string;
  readonly vector: Float32Array;
}

function captionText(video: LibraryVideo): string {
  return video.caption.slice(0, CAPTION_CHARS).trim().toLowerCase();
}

function dot(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < n; i += 1) sum += a[i]! * b[i]!;
  return sum;
}

export class VideoRecommendationService {
  private readonly options: VideoRecommendationOptions;
  private videos: readonly LibraryVideo[] | null = null;
  private loadedAt = 0;
  private loading: Promise<void> | null = null;
  private readonly captions = new Map<string, EncodedCaption>();
  private encoding: Promise<void> | null = null;

  constructor(
    private readonly library: VideoLibrary,
    private readonly encoder: TextEncoder | null,
    private readonly logger: Logger | null = null,
    options: Partial<VideoRecommendationOptions> = {},
  ) {
    this.options = { ...DEFAULTS, ...options };
  }

  async recommend(request: VideoRequest): Promise<readonly VideoCardItem[]> {
    if (request.ask.topics.length === 0) return [];
    try {
      const videos = await this.approved();
      const plausible = plausibleVideos(request.ask, videos);
      if (plausible.length === 0) return [];
      const matches = matchVideos(
        request.ask,
        plausible.map((video) => ({ video, similarity: this.similarity(video, request.question) })),
      );
      return matches.map(({ video, topic }) => ({
        id: video.id,
        permalink: video.permalink,
        thumbnailUrl: video.thumbnailUrl,
        title: videoTitle(video.caption),
        topic,
      }));
    } catch (error) {
      this.logger?.warn({ err: error }, 'rekomendasi video dilewati');
      return [];
    }
  }

  /** Menunggu pekerjaan latar (muat pustaka, sandi caption) selesai — untuk tes. */
  async settled(): Promise<void> {
    await this.loading;
    await this.encoding;
  }

  private similarity(video: LibraryVideo, question: QuestionVector | null): number | null {
    if (question === null || this.encoder === null || question.encoderId !== this.encoder.id)
      return null;
    const caption = this.captions.get(video.id);
    // Caption yang berubah sejak disandikan dibandingkan lagi setelah disandikan ulang, bukan
    // dengan vektor teks lamanya.
    if (!caption || caption.text !== captionText(video)) return null;
    return dot(question.vector, caption.vector);
  }

  /**
   * Daftar yang disetujui dari memori. Daftar yang sudah kedaluwarsa tetap dipakai sementara
   * yang baru dimuat di latar; hanya pemuatan pertama yang ditunggu, dan itu pun berbatas waktu.
   */
  private async approved(): Promise<readonly LibraryVideo[]> {
    const stale = this.options.now() - this.loadedAt >= this.options.ttlMs;
    if (this.videos === null || stale) this.loading ??= this.load();
    if (this.videos !== null) return this.videos;
    await Promise.race([
      this.loading,
      new Promise<void>((resolve) => {
        setTimeout(resolve, this.options.loadBudgetMs).unref?.();
      }),
    ]);
    return this.videos ?? [];
  }

  private async load(): Promise<void> {
    try {
      const approved = await this.library.approved();
      this.videos = approved.filter((video) => isInstagramPermalink(video.permalink));
      if (this.videos.length !== approved.length) {
        this.logger?.warn(
          { dropped: approved.length - this.videos.length },
          'video dengan tautan bukan Instagram tidak ditawarkan',
        );
      }
      this.encodeCaptionsInBackground(this.videos);
    } catch (error) {
      // Daftar lama (bila ada) tetap dipakai; dicoba lagi setelah TTL, bukan pada setiap giliran.
      this.logger?.warn({ err: error }, 'pustaka video tidak terbaca');
      this.videos ??= [];
    } finally {
      this.loadedAt = this.options.now();
      this.loading = null;
    }
  }

  private encodeCaptionsInBackground(videos: readonly LibraryVideo[]): void {
    const encoder = this.encoder;
    if (encoder === null || this.encoding !== null) return;
    const keep = new Set(videos.map((video) => video.id));
    for (const id of this.captions.keys()) if (!keep.has(id)) this.captions.delete(id);
    const pending = videos
      .slice(0, MAX_ENCODED_CAPTIONS)
      .filter((video) => captionText(video) !== '')
      .filter((video) => this.captions.get(video.id)?.text !== captionText(video));
    if (pending.length === 0) return;
    this.encoding = (async () => {
      try {
        for (let i = 0; i < pending.length; i += ENCODE_STEP) {
          const step = pending.slice(i, i + ENCODE_STEP);
          const texts = step.map(captionText);
          const vectors = await encoder.encode(texts);
          step.forEach((video, k) => {
            const vector = vectors[k];
            if (vector) this.captions.set(video.id, { text: texts[k]!, vector });
          });
        }
      } catch (error) {
        // Sisanya menyusul pada pemuatan berikutnya; sementara itu video cocok lewat tag saja.
        this.logger?.warn({ err: error }, 'caption video belum tersandi seluruhnya');
      } finally {
        this.encoding = null;
      }
    })();
  }
}
