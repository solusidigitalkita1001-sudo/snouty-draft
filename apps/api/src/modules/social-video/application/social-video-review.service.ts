/**
 * Pemeriksaan video di back-office (P41-02): antrean per status, dan keputusan orang atasnya.
 * Tidak ada jalur lain yang mengubah status atau tag sebuah video.
 */
import type { FamilyVocabulary } from '../domain/family-vocabulary.port.js';
import {
  reviewProblem,
  thumbnailPathOf,
  type MediaKind,
  type ReviewDecision,
  type ReviewProblem,
  type SocialVideo,
  type VideoStatus,
  type VideoTags,
} from '../domain/social-video.js';
import type {
  SocialVideoRepository,
  StatusCounts,
  SyncRun,
} from '../domain/social-video.repository.js';
import type { PullFailure } from '../domain/video-source.port.js';

export interface VideoCard {
  readonly id: string;
  readonly permalink: string;
  readonly caption: string;
  readonly thumbnailUrl: string | null;
  readonly mediaKind: MediaKind;
  readonly publishedAt: string;
  readonly status: VideoStatus;
  readonly tags: VideoTags;
  readonly suggested: VideoTags | null;
  /** Sudah tidak ada di Instagram; tidak direkomendasikan walau berstatus disetujui. */
  readonly gone: boolean;
}

export interface VideoBoard {
  /** Akun Instagram sudah disambungkan (token dan id akun terisi). */
  readonly connected: boolean;
  readonly counts: StatusCounts;
  /** Keluarga produk dari katalog yang sedang dipakai — satu-satunya yang boleh dipilih. */
  readonly families: readonly string[];
  readonly lastSync: {
    readonly at: string;
    readonly outcome: SyncRun['outcome'];
    readonly failure: PullFailure | null;
    readonly added: number;
  } | null;
  readonly status: VideoStatus;
  readonly videos: readonly VideoCard[];
}

export type ReviewOutcome = 'saved' | 'not_found' | ReviewProblem;

export class SocialVideoReviewService {
  constructor(
    private readonly videos: SocialVideoRepository,
    private readonly families: FamilyVocabulary,
    private readonly connected: () => boolean,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async board(status: VideoStatus): Promise<VideoBoard> {
    const [counts, families, lastSync, videos] = await Promise.all([
      this.videos.counts(),
      this.families.families(),
      this.videos.lastSync(),
      this.videos.list(status),
    ]);
    return {
      connected: this.connected(),
      counts,
      families: families.map((entry) => entry.family),
      lastSync:
        lastSync === null
          ? null
          : {
              at: lastSync.finishedAt.toISOString(),
              outcome: lastSync.outcome,
              failure: lastSync.failure,
              added: lastSync.added,
            },
      status,
      videos: videos.map(toCard),
    };
  }

  async review(id: string, decision: ReviewDecision, actorId: string): Promise<ReviewOutcome> {
    const video = await this.videos.find(id);
    if (video === null) return 'not_found';
    const catalog = (await this.families.families()).map((entry) => entry.family);
    const problem = reviewProblem(decision, catalog);
    if (problem !== null) return problem;
    await this.videos.saveReview(id, decision, actorId, this.now());
    return 'saved';
  }
}

function toCard(video: SocialVideo): VideoCard {
  return {
    id: video.id,
    permalink: video.permalink,
    caption: video.caption,
    thumbnailUrl: thumbnailPathOf(video),
    mediaKind: video.mediaKind,
    publishedAt: video.publishedAt.toISOString(),
    status: video.status,
    tags: video.tags,
    suggested: video.suggested,
    gone: video.goneAt !== null,
  };
}
