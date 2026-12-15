/** Repositori di memori untuk tes use case — perilakunya mengikuti kontrak `SocialVideoRepository`. */
import {
  normalizedTags,
  type KnownVideo,
  type PullPlan,
  type ReviewDecision,
  type SocialVideo,
  type VideoStatus,
  type VideoTags,
} from '../domain/social-video.js';
import type {
  SocialVideoRepository,
  StatusCounts,
  SyncRun,
} from '../domain/social-video.repository.js';

export class InMemorySocialVideoRepository implements SocialVideoRepository {
  readonly rows: SocialVideo[] = [];
  readonly syncs: SyncRun[] = [];
  private sequence = 0;

  /** Id berbentuk ULID yang bisa ditebak tes: `01V1DE0…0001`, `…0002`, dst. */
  private nextId(): string {
    this.sequence += 1;
    return `01V1DE0${String(this.sequence).padStart(19, '0')}`;
  }

  bySource(sourceId: string): SocialVideo {
    const row = this.rows.find((video) => video.sourceId === sourceId);
    if (row === undefined) throw new Error(`tidak ada video ${sourceId}`);
    return row;
  }

  private patch(id: string, change: Partial<SocialVideo>): void {
    const index = this.rows.findIndex((video) => video.id === id);
    if (index >= 0) this.rows[index] = { ...this.rows[index]!, ...change };
  }

  async known(): Promise<readonly KnownVideo[]> {
    return this.rows.map(({ id, sourceId, caption, status }) => ({
      id,
      sourceId,
      caption,
      status,
    }));
  }

  async applyPull(plan: PullPlan): Promise<void> {
    for (const video of plan.added) {
      this.rows.push({
        id: this.nextId(),
        sourceId: video.sourceId,
        permalink: video.permalink,
        caption: video.caption,
        remoteThumbnailUrl: video.thumbnailUrl,
        thumbnailMime: null,
        mediaKind: video.mediaKind,
        publishedAt: video.publishedAt,
        status: 'pending',
        tags: { families: [], topics: [] },
        suggested: null,
        goneAt: null,
      });
    }
    for (const change of plan.refreshed) {
      this.patch(change.id, {
        permalink: change.video.permalink,
        caption: change.video.caption,
        remoteThumbnailUrl: change.video.thumbnailUrl,
        mediaKind: change.video.mediaKind,
        publishedAt: change.video.publishedAt,
        goneAt: null,
        ...(change.resuggest ? { suggested: null } : {}),
      });
    }
  }

  async markGoneExcept(sourceIds: readonly string[], now: Date): Promise<number> {
    const gone = this.rows.filter(
      (video) => video.goneAt === null && !sourceIds.includes(video.sourceId),
    );
    for (const video of gone) this.patch(video.id, { goneAt: now });
    return gone.length;
  }

  async find(id: string): Promise<SocialVideo | null> {
    return this.rows.find((video) => video.id === id) ?? null;
  }

  async list(status: VideoStatus): Promise<readonly SocialVideo[]> {
    return this.rows
      .filter((video) => video.status === status)
      .sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());
  }

  async counts(): Promise<StatusCounts> {
    const counts = { pending: 0, approved: 0, hidden: 0 };
    for (const video of this.rows) counts[video.status] += 1;
    return counts;
  }

  async approved(): Promise<readonly SocialVideo[]> {
    return (await this.list('approved')).filter((video) => video.goneAt === null);
  }

  async saveReview(id: string, decision: ReviewDecision): Promise<void> {
    this.patch(id, { status: decision.status, tags: normalizedTags(decision) });
  }

  async awaitingSuggestion(limit: number): Promise<readonly SocialVideo[]> {
    return this.rows
      .filter((video) => video.status === 'pending' && video.suggested === null)
      .slice(0, limit);
  }

  async saveSuggestion(id: string, suggested: VideoTags): Promise<void> {
    this.patch(id, { suggested: normalizedTags(suggested) });
  }

  async awaitingThumbnail(limit: number): Promise<readonly SocialVideo[]> {
    return this.rows
      .filter((video) => video.thumbnailMime === null && video.remoteThumbnailUrl !== null)
      .slice(0, limit);
  }

  async markThumbnailStored(id: string, mimeType: string): Promise<void> {
    this.patch(id, { thumbnailMime: mimeType });
  }

  async recordSync(run: SyncRun): Promise<void> {
    this.syncs.push(run);
  }

  async lastSync(): Promise<SyncRun | null> {
    return this.syncs.at(-1) ?? null;
  }
}
