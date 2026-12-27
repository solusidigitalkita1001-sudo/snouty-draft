import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { DatabaseModule } from './shared/database/database.module.js';
import { CheckTrafficMiddleware } from './shared/http/check-traffic.js';
import { CorrelationIdMiddleware } from './shared/http/correlation-id.middleware.js';
import { LoggingModule } from './shared/logging/logging.module.js';
import { AuditModule } from './shared/audit/audit.module.js';
import { ProspectSignalModule } from './shared/prospect/prospect-signal.module.js';
import { RedisModule } from './shared/redis/redis.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { AccessTokenMiddleware } from './modules/auth/presentation/access-token.middleware.js';
import { RejectStaleTokenMiddleware } from './modules/auth/presentation/reject-stale-token.middleware.js';
import { GuestSessionMiddleware } from './modules/auth/presentation/guest-session.middleware.js';
import { ContextModule } from './modules/context/context.module.js';
import { ConversationModule } from './modules/conversation/conversation.module.js';
import { HandoffModule } from './modules/handoff/handoff.module.js';
import { RuleValidationModule } from './modules/rule-validation/rule-validation.module.js';
import { ProspectModule } from './modules/prospect/prospect.module.js';
import { MarketIntelligenceModule } from './modules/market-intelligence/market-intelligence.module.js';
import { NotificationModule } from './modules/notification/notification.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { OnboardingConsentModule } from './modules/onboarding-consent/onboarding-consent.module.js';
import { ProductCatalogModule } from './modules/product-catalog/product-catalog.module.js';
import { ProductKnowledgeModule } from './modules/product-knowledge/product-knowledge.module.js';
import { RecommendationModule } from './modules/recommendation/recommendation.module.js';
import { ReportModule } from './modules/report/report.module.js';
import { UsageModule } from './modules/usage/usage.module.js';
import { FeedbackModule } from './modules/feedback/feedback.module.js';
import { UnansweredModule } from './modules/unanswered/unanswered.module.js';
import { SocialVideoModule } from './modules/social-video/social-video.module.js';
import { UploadsModule } from './modules/uploads/uploads.module.js';

/**
 * Modul domain menyusul fase demi fase (docs/ARCHITECTURE.md §6).
 *
 * `DatabaseModule` dan `RedisModule` global: satu pool dan satu klien per proses,
 * dibuat di satu tempat dan di-inject — tidak ada modul yang membuka koneksinya
 * sendiri (docs/DATABASE.md §7).
 */
@Module({
  imports: [
    DatabaseModule,
    RedisModule,
    LoggingModule,
    AuditModule,
    ProspectSignalModule,
    NotificationModule,
    HealthModule,
    AuthModule,
    OnboardingConsentModule,
    ConversationModule,
    ContextModule,
    ProductCatalogModule,
    ProductKnowledgeModule,
    RecommendationModule,
    ReportModule,
    HandoffModule,
    RuleValidationModule,
    ProspectModule,
    MarketIntelligenceModule,
    UploadsModule,
    UnansweredModule,
    FeedbackModule,
    UsageModule,
    SocialVideoModule,
  ],
})
export class AppModule implements NestModule {
  /** Correlation ID berlaku untuk SELURUH rute, termasuk `/health`. */
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationIdMiddleware, CheckTrafficMiddleware).forRoutes('*');

    // Aktor diisi dari Bearer token di SEMUA rute API — termasuk /internal, yang
    // guard-nya justru menunggu isian ini. Tidak pernah menolak; hanya mengisi.
    consumer.apply(AccessTokenMiddleware).exclude('health').forRoutes('{*rest}');

    // Token akun yang kedaluwarsa di rute publik → 401 supaya web memperbarui sesi, bukan
    // diturunkan diam-diam menjadi tamu (404 "Susun rekomendasi", laporan pemilik 2026-10-09).
    // Bukan di /internal (token worker bukan JWT) dan /auth (login, refresh).
    consumer
      .apply(RejectStaleTokenMiddleware)
      .exclude('health', 'internal/{*rest}', 'auth/{*rest}')
      .forRoutes('{*rest}');

    // Sesi tamu hanya pada rute publik: /health dipanggil pemeriksa infrastruktur
    // tiap beberapa detik (satu sesi per panggilan = ribuan baris sehari), dan
    // /internal memakai autentikasi akun, bukan sesi tamu.
    //
    // Polanya RELATIF terhadap prefix global: Nest menambahkan `api/v1` di depan
    // pola middleware, jadi menuliskan `api/v1/...` di sini menghasilkan
    // `/api/v1/api/v1/...` yang tidak pernah cocok — dan middleware yang tidak
    // pernah berjalan, tanpa satu pun galat. Ketahuan lewat probe terhadap
    // aplikasi yang berjalan, bukan lewat tes unit: tes unit memanggil `use()`
    // langsung dan tidak pernah menyentuh pencocokan rute.
    // Tautan bagikan (P24-03) dibuka tanpa aktor: sesi tamu per kunjungan hanya menimbun baris.
    // Sampul video (P41-02) sama: satu daftar memuat puluhan gambar, dan tidak satu pun butuh sesi.
    consumer
      .apply(GuestSessionMiddleware)
      .exclude('health', 'internal/{*rest}', 'shared/{*rest}', 'videos/{*rest}')
      .forRoutes('{*rest}');
  }
}
