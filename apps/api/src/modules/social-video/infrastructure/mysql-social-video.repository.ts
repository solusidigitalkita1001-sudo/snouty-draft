import { and, asc, count, desc, eq, isNotNull, isNull, notInArray } from 'drizzle-orm';
import {
  socialVideos,
  socialVideoSyncs,
} from '../../../infrastructure/mysql/schema/social-video.js';
import { DatabaseService } from '../../../shared/database/database.service.js';
import { ulid } from '../../../shared/ulid.js';
import {
  MEDIA_KINDS,
  VIDEO_STATUSES,
  VIDEO_TOPICS,
  normalizedTags,
  type KnownVideo,
  type MediaKind,
  type PullPlan,
  type ReviewDecision,
  type SocialVideo,
  type VideoStatus,
  type VideoTags,
} from '../domain/social-video.js';
import {
  SOCIAL_VIDEO_REPOSITORY,
  type SocialVideoRepository,
  type StatusCounts,
  type SyncRun,
} from '../domain/social-video.repository.js';
import { PULL_FAILURES, type PullFailure } from '../domain/video-source.port.js';
import type { VideoTopic } from '../domain/video-library.port.js';

type Row = typeof socialVideos.$inferSelect;

export class MysqlSocialVideoRepository implements SocialVideoRepository {
  constructor(private readonly database: DatabaseService) {}

  async known(): Promise<readonly KnownVideo[]> {
    const rows = await this.database.db
      .select({
        id: socialVideos.id,
        sourceId: socialVideos.sourceId,
        caption: socialVideos.caption,
        status: socialVideos.status,
      })
      .from(socialVideos);
    return rows.map((row) => ({ ...row, status: statusOf(row.status) }));
  }

  /**
   * Satu transaksi: penarikan yang putus di tengah tidak meninggalkan separuh halaman.
   *
   * Baris baru memakai `ON DUPLICATE KEY`: dua penarikan yang berjalan bersamaan (jadwal dan
   * tombol "tarik sekarang") sama-sama menganggap sebuah video baru, dan yang kedua harus
   * menjadi pembaruan, bukan galat. Kolom keputusan (`status`, `families`, `topics`) tidak
   * disebut di cabang pembaruan mana pun.
   */
  async applyPull(plan: PullPlan, now: Date): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      for (const video of plan.added) {
        const pulled = {
          permalink: video.permalink,
          caption: video.caption,
          thumbnailUrl: video.thumbnailUrl,
          mediaKind: video.mediaKind,
          publishedAt: video.publishedAt,
        };
        await tx
          .insert(socialVideos)
          .values({
            id: ulid(),
            sourceId: video.sourceId,
            ...pulled,
            status: 'pending',
            families: [],
            topics: [],
            createdAt: now,
            updatedAt: now,
          })
          .onDuplicateKeyUpdate({ set: { ...pulled, goneAt: null, updatedAt: now } });
      }
      for (const change of plan.refreshed) {
        await tx
          .update(socialVideos)
          .set({
            permalink: change.video.permalink,
            caption: change.video.caption,
            thumbnailUrl: change.video.thumbnailUrl,
            mediaKind: change.video.mediaKind,
            publishedAt: change.video.publishedAt,
            goneAt: null,
            updatedAt: now,
            ...(change.resuggest
              ? { suggestedFamilies: null, suggestedTopics: null, suggestedAt: null }
              : {}),
          })
          .where(eq(socialVideos.id, change.id));
      }
    });
  }

  async markGoneExcept(sourceIds: readonly string[], now: Date): Promise<number> {
    const [result] = await this.database.db
      .update(socialVideos)
      .set({ goneAt: now, updatedAt: now })
      .where(
        and(
          isNull(socialVideos.goneAt),
          sourceIds.length > 0 ? notInArray(socialVideos.sourceId, [...sourceIds]) : undefined,
        ),
      );
    return result.affectedRows;
  }

  async find(id: string): Promise<SocialVideo | null> {
    const [row] = await this.database.db
      .select()
      .from(socialVideos)
      .where(eq(socialVideos.id, id))
      .limit(1);
    return row ? toVideo(row) : null;
  }

  async list(status: VideoStatus): Promise<readonly SocialVideo[]> {
    const rows = await this.database.db
      .select()
      .from(socialVideos)
      .where(eq(socialVideos.status, status))
      .orderBy(desc(socialVideos.publishedAt), desc(socialVideos.id));
    return rows.map(toVideo);
  }

  async counts(): Promise<StatusCounts> {
    const rows = await this.database.db
      .select({ status: socialVideos.status, total: count() })
      .from(socialVideos)
      .groupBy(socialVideos.status);
    const counts: Record<VideoStatus, number> = { pending: 0, approved: 0, hidden: 0 };
    for (const row of rows) counts[statusOf(row.status)] += row.total;
    return counts;
  }

  async approved(): Promise<readonly SocialVideo[]> {
    const rows = await this.database.db
      .select()
      .from(socialVideos)
      .where(and(eq(socialVideos.status, 'approved'), isNull(socialVideos.goneAt)))
      .orderBy(desc(socialVideos.publishedAt), desc(socialVideos.id));
    return rows.map(toVideo);
  }

  async saveReview(
    id: string,
    decision: ReviewDecision,
    reviewedBy: string,
    now: Date,
  ): Promise<void> {
    const tags = normalizedTags(decision);
    await this.database.db
      .update(socialVideos)
      .set({
        status: decision.status,
        families: [...tags.families],
        topics: [...tags.topics],
        reviewedBy,
        reviewedAt: now,
        updatedAt: now,
      })
      .where(eq(socialVideos.id, id));
  }

  /** Yang tertua dulu, supaya antrean saran habis berurutan dan tidak ada yang kelaparan. */
  async awaitingSuggestion(limit: number): Promise<readonly SocialVideo[]> {
    const rows = await this.database.db
      .select()
      .from(socialVideos)
      .where(and(eq(socialVideos.status, 'pending'), isNull(socialVideos.suggestedAt)))
      .orderBy(asc(socialVideos.id))
      .limit(limit);
    return rows.map(toVideo);
  }

  async saveSuggestion(id: string, suggested: VideoTags, now: Date): Promise<void> {
    const tags = normalizedTags(suggested);
    await this.database.db
      .update(socialVideos)
      .set({
        suggestedFamilies: [...tags.families],
        suggestedTopics: [...tags.topics],
        suggestedAt: now,
      })
      .where(eq(socialVideos.id, id));
  }

  async awaitingThumbnail(limit: number): Promise<readonly SocialVideo[]> {
    const rows = await this.database.db
      .select()
      .from(socialVideos)
      .where(
        and(
          isNull(socialVideos.thumbnailMime),
          isNotNull(socialVideos.thumbnailUrl),
          isNull(socialVideos.goneAt),
        ),
      )
      .orderBy(desc(socialVideos.publishedAt))
      .limit(limit);
    return rows.map(toVideo);
  }

  async markThumbnailStored(id: string, mimeType: string): Promise<void> {
    await this.database.db
      .update(socialVideos)
      .set({ thumbnailMime: mimeType })
      .where(eq(socialVideos.id, id));
  }

  async recordSync(run: SyncRun): Promise<void> {
    await this.database.db.insert(socialVideoSyncs).values({ id: ulid(), ...run });
  }

  async lastSync(): Promise<SyncRun | null> {
    const [row] = await this.database.db
      .select()
      .from(socialVideoSyncs)
      .orderBy(desc(socialVideoSyncs.finishedAt), desc(socialVideoSyncs.id))
      .limit(1);
    if (!row) return null;
    return {
      startedAt: row.startedAt,
      finishedAt: row.finishedAt,
      outcome: row.outcome === 'ok' ? 'ok' : 'failed',
      failure: failureOf(row.failure),
      fetched: row.fetched,
      added: row.added,
    };
  }
}

function toVideo(row: Row): SocialVideo {
  return {
    id: row.id,
    sourceId: row.sourceId,
    permalink: row.permalink,
    caption: row.caption,
    remoteThumbnailUrl: row.thumbnailUrl,
    thumbnailMime: row.thumbnailMime,
    mediaKind: kindOf(row.mediaKind),
    publishedAt: row.publishedAt,
    status: statusOf(row.status),
    tags: { families: strings(row.families), topics: topicsOf(row.topics) },
    suggested:
      row.suggestedAt === null
        ? null
        : {
            families: strings(row.suggestedFamilies),
            topics: topicsOf(row.suggestedTopics),
          },
    goneAt: row.goneAt,
  };
}

/** Kolom JSON dibaca dengan curiga: isinya dijamin kode ini, tetapi tidak dijamin skema. */
function strings(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function topicsOf(value: unknown): readonly VideoTopic[] {
  const given = strings(value);
  return VIDEO_TOPICS.filter((topic) => given.includes(topic));
}

function statusOf(value: string): VideoStatus {
  return VIDEO_STATUSES.find((status) => status === value) ?? 'pending';
}

function kindOf(value: string): MediaKind {
  return MEDIA_KINDS.find((kind) => kind === value) ?? 'video';
}

function failureOf(value: string | null): PullFailure | null {
  return PULL_FAILURES.find((failure) => failure === value) ?? null;
}

export const socialVideoRepositoryProvider = {
  provide: SOCIAL_VIDEO_REPOSITORY,
  inject: [DatabaseService],
  useFactory: (database: DatabaseService): SocialVideoRepository =>
    new MysqlSocialVideoRepository(database),
};
