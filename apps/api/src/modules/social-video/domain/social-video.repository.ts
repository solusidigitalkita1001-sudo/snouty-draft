import type {
  KnownVideo,
  PullPlan,
  ReviewDecision,
  SocialVideo,
  VideoStatus,
  VideoTags,
} from './social-video.js';
import type { PullFailure } from './video-source.port.js';

export const SOCIAL_VIDEO_REPOSITORY = Symbol('SOCIAL_VIDEO_REPOSITORY');

export interface SyncRun {
  readonly startedAt: Date;
  readonly finishedAt: Date;
  readonly outcome: 'ok' | 'failed';
  readonly failure: PullFailure | null;
  readonly fetched: number;
  readonly added: number;
}

export type StatusCounts = Readonly<Record<VideoStatus, number>>;

export interface SocialVideoRepository {
  known(): Promise<readonly KnownVideo[]>;
  /** Menerapkan rencana penarikan. Tidak pernah menyentuh status dan tag yang diputuskan orang. */
  applyPull(plan: PullPlan, now: Date): Promise<void>;
  /** Menandai video yang tidak lagi ada di sumbernya; mengembalikan jumlah yang baru ditandai. */
  markGoneExcept(sourceIds: readonly string[], now: Date): Promise<number>;

  find(id: string): Promise<SocialVideo | null>;
  list(status: VideoStatus): Promise<readonly SocialVideo[]>;
  counts(): Promise<StatusCounts>;
  /** Disetujui dan masih ada di sumbernya, terbaru dulu. */
  approved(): Promise<readonly SocialVideo[]>;
  saveReview(id: string, decision: ReviewDecision, reviewedBy: string, now: Date): Promise<void>;

  awaitingSuggestion(limit: number): Promise<readonly SocialVideo[]>;
  saveSuggestion(id: string, suggested: VideoTags, now: Date): Promise<void>;
  awaitingThumbnail(limit: number): Promise<readonly SocialVideo[]>;
  markThumbnailStored(id: string, mimeType: string): Promise<void>;

  recordSync(run: SyncRun): Promise<void>;
  lastSync(): Promise<SyncRun | null>;
}
