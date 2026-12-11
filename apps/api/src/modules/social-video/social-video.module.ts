/**
 * Pustaka video media sosial (P41-02, docs/SOCIAL_VIDEO.md).
 *
 * Menarik video dari akun Instagram resmi Pralon lewat API resminya, menyarankan tag dari
 * keterangannya, dan menunggu orang menyetujuinya di back-office. Modul lain hanya melihat
 * `VIDEO_LIBRARY`: video yang sudah disetujui, dengan tag yang dikonfirmasi orang.
 *
 * Bergantung pada `ai` (hanya port penyandi teks) dan `product-catalog` (kosakata keluarga).
 * Tidak mengimpor `context` maupun `recommendation` — merekalah yang kelak membaca pustaka ini.
 *
 * Penarikan dijadwalkan di sini dengan pola yang sama dengan pembersihan lampiran
 * (`uploads.module.ts`): satu `setInterval` di siklus hidup modul. Bukan lewat RabbitMQ — worker
 * sengaja tidak memegang database maupun penyandi teks (OQ-40), dan pekerjaannya sudah idempoten
 * sehingga dijalankan dua kali tidak merusak apa pun.
 */
import { Module, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { loadEnv } from '../../config/env.js';
import { InternalRoleGuard } from '../../shared/http/internal-role.guard.js';
import { LoggerService } from '../../shared/logging/logger.service.js';
import { AiModule } from '../ai/ai.module.js';
import { TEXT_ENCODER, type TextEncoder } from '../ai/domain/text-encoder.port.js';
import { CatalogQueryService } from '../product-catalog/application/catalog-query.service.js';
import { ProductCatalogModule } from '../product-catalog/product-catalog.module.js';
import { SocialVideoReviewService } from './application/social-video-review.service.js';
import { SocialVideoSyncService } from './application/social-video-sync.service.js';
import { TagSuggester } from './application/tag-suggester.js';
import { FAMILY_VOCABULARY, type FamilyVocabulary } from './domain/family-vocabulary.port.js';
import {
  SOCIAL_VIDEO_REPOSITORY,
  type SocialVideoRepository,
} from './domain/social-video.repository.js';
import { THUMBNAIL_STORE, type ThumbnailStore } from './domain/thumbnail-store.port.js';
import { VIDEO_LIBRARY } from './domain/video-library.port.js';
import { VIDEO_SOURCE, type VideoSource } from './domain/video-source.port.js';
import { CatalogFamilyVocabulary } from './infrastructure/catalog-family.vocabulary.js';
import { videoSourceFrom } from './infrastructure/instagram-graph.source.js';
import { LocalThumbnailStore, NoThumbnailStore } from './infrastructure/local-thumbnail.store.js';
import { socialVideoRepositoryProvider } from './infrastructure/mysql-social-video.repository.js';
import { MysqlVideoLibrary } from './infrastructure/mysql-video-library.js';
import { loadTopicData } from './infrastructure/topic-file.js';
import { InternalVideoController } from './presentation/internal-video.controller.js';
import { VideoThumbnailController } from './presentation/video-thumbnail.controller.js';

/**
 * Enam jam: video baru Pralon muncul di antrean pada hari yang sama, dan satu penarikan hanya
 * beberapa panggilan — jauh di bawah batas laju akun.
 */
const SYNC_INTERVAL_MS = 6 * 3_600_000;

const videoSourceProvider = {
  provide: VIDEO_SOURCE,
  useFactory: (): VideoSource => videoSourceFrom(loadEnv()),
};

const familyVocabularyProvider = {
  provide: FAMILY_VOCABULARY,
  inject: [CatalogQueryService],
  useFactory: (catalog: CatalogQueryService): FamilyVocabulary =>
    new CatalogFamilyVocabulary(catalog),
};

const thumbnailStoreProvider = {
  provide: THUMBNAIL_STORE,
  useFactory: (): ThumbnailStore => {
    const root = loadEnv().STORAGE_PATH;
    return root ? new LocalThumbnailStore(root) : new NoThumbnailStore();
  },
};

const videoLibraryProvider = {
  provide: VIDEO_LIBRARY,
  inject: [SOCIAL_VIDEO_REPOSITORY],
  useFactory: (videos: SocialVideoRepository) => new MysqlVideoLibrary(videos),
};

const syncServiceProvider = {
  provide: SocialVideoSyncService,
  inject: [
    VIDEO_SOURCE,
    SOCIAL_VIDEO_REPOSITORY,
    TEXT_ENCODER,
    FAMILY_VOCABULARY,
    THUMBNAIL_STORE,
    LoggerService,
  ],
  useFactory: (
    source: VideoSource,
    videos: SocialVideoRepository,
    encoder: TextEncoder | null,
    families: FamilyVocabulary,
    thumbnails: ThumbnailStore,
    logger: LoggerService,
  ) =>
    new SocialVideoSyncService(
      source,
      videos,
      new TagSuggester(encoder, loadTopicData()),
      families,
      thumbnails,
      logger.child({ module: 'social-video' }),
    ),
};

const reviewServiceProvider = {
  provide: SocialVideoReviewService,
  inject: [SOCIAL_VIDEO_REPOSITORY, FAMILY_VOCABULARY, VIDEO_SOURCE],
  useFactory: (videos: SocialVideoRepository, families: FamilyVocabulary, source: VideoSource) =>
    new SocialVideoReviewService(videos, families, () => source.connected),
};

@Module({
  imports: [AiModule, ProductCatalogModule],
  controllers: [InternalVideoController, VideoThumbnailController],
  providers: [
    socialVideoRepositoryProvider,
    videoSourceProvider,
    familyVocabularyProvider,
    thumbnailStoreProvider,
    videoLibraryProvider,
    syncServiceProvider,
    reviewServiceProvider,
    InternalRoleGuard,
  ],
  exports: [VIDEO_LIBRARY],
})
export class SocialVideoModule implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly sync: SocialVideoSyncService,
    private readonly logger: LoggerService,
  ) {}

  onModuleInit(): void {
    // Tanpa akun tersambung tidak ada yang dijadwalkan: `sync()` mencatatnya sekali lalu selesai.
    const log = this.logger.child({ module: 'social-video' });
    const run = () =>
      void this.sync
        .sync()
        .then((outcome) => (outcome.kind === 'ok' ? this.sync.enrich() : undefined))
        .catch((err: unknown) => log.warn({ err }, 'penarikan video terjadwal gagal'));
    run();
    if (!this.sync.connected) return;
    this.timer = setInterval(run, SYNC_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
