/**
 * Konteks Context Engine (docs/ARCHITECTURE.md §6) — Fase 4. Snapshot kebutuhan,
 * routing intent, pipeline pesan + SSE.
 *
 * Mengimpor `AiModule` (digerbang kunci) dan `ConversationModule` (persistensi
 * percakapan & pesan). `ai` adalah layanan, bukan pengambil keputusan: keputusan
 * atas hasilnya hidup di sini.
 */
import { Module } from '@nestjs/common';
import { loadEnv } from '../../config/env.js';
import { RateLimiter } from '../../shared/rate-limit/rate-limiter.js';
import { RedisService } from '../../shared/redis/redis.service.js';
import { LoggerService } from '../../shared/logging/logger.service.js';
import { AiModule } from '../ai/ai.module.js';
import { AI_SERVICE, type AiService } from '../ai/domain/ai.port.js';
import { ConversationModule } from '../conversation/conversation.module.js';
import { ConversationService } from '../conversation/application/conversation.service.js';
import { ProductCatalogModule } from '../product-catalog/product-catalog.module.js';
import { CatalogQueryService } from '../product-catalog/application/catalog-query.service.js';
import { ProductKnowledgeModule } from '../product-knowledge/product-knowledge.module.js';
import { ProductQuestionService } from '../product-knowledge/application/product-question.service.js';
import { CompanyKnowledgeModule } from '../company-knowledge/company-knowledge.module.js';
import { CompanyKnowledgeService } from '../company-knowledge/application/company-knowledge.service.js';
import { UnderstandingModule } from '../understanding/understanding.module.js';
import { UnderstandingService } from '../understanding/application/understanding.service.js';
import { generalKnowledgeSystemPrompt, replySystemPrompt } from '../ai/application/prompts.js';
import { EXAMPLES_ONLY_AI } from './application/examples-only-ai.js';
import { IntentRouter } from './application/intent-router.js';
import { ReplyWriter } from './application/reply-writer.js';
import { GeneralKnowledgeWriter } from './application/general-knowledge.js';
import { MessageService } from './application/message.service.js';
import { RequirementSnapshotStore } from './application/requirement-snapshot.store.js';
import {
  REQUIREMENT_SNAPSHOT_REPOSITORY,
  type RequirementSnapshotRepository,
} from './domain/requirement-snapshot.repository.js';
import { requirementSnapshotRepositoryProvider } from './infrastructure/mysql-requirement-snapshot.repository.js';
import { MessageController } from './presentation/message.controller.js';
import { TurnPlanner } from './application/turn-planner.js';
import { ActiveSolutionRegistry } from './domain/active-solution.port.js';
import { UnansweredModule } from '../unanswered/unanswered.module.js';
import {
  UNANSWERED_SENTENCE_RECORDER,
  type UnansweredSentenceRecorder,
} from '../unanswered/domain/unanswered-sentence.js';
import { VideoRecommendationService } from '../social-video/application/video-recommendation.service.js';
import { videoRecommendationProvider } from '../social-video/application/video-recommendation.provider.js';
import { SocialVideoModule } from '../social-video/social-video.module.js';

const rateLimiterProvider = {
  provide: RateLimiter,
  inject: [RedisService],
  useFactory: (redis: RedisService) => new RateLimiter(redis),
};

const storeProvider = {
  provide: RequirementSnapshotStore,
  inject: [REQUIREMENT_SNAPSHOT_REPOSITORY, RedisService],
  useFactory: (repository: RequirementSnapshotRepository, redis: RedisService) =>
    new RequirementSnapshotStore(repository, redis),
};

const intentRouterProvider = {
  provide: IntentRouter,
  inject: [AI_SERVICE],
  useFactory: (ai: AiService) =>
    new IntentRouter(
      loadEnv().LLM_IN_CONVERSATION ? ai : EXAMPLES_ONLY_AI,
      loadEnv().LLM_REPLY_TIMEOUT_MS,
    ),
};

/** Balasan percakapan ditulis model bila ada; tanpa model tetap ada teks tetapnya. */
const replyWriterProvider = {
  provide: ReplyWriter,
  inject: [AI_SERVICE],
  useFactory: (ai: AiService | null): ReplyWriter | null =>
    ai && loadEnv().LLM_IN_CONVERSATION
      ? new ReplyWriter(ai, replySystemPrompt, loadEnv().LLM_REPLY_TIMEOUT_MS)
      : null,
};

/**
 * Jawaban pengetahuan umum pipa (P30-01). Digerbang `LLM_MODEL_KNOWLEDGE`: menyebut modelnya
 * adalah cara pemilik menyalakan jalur ini. Tanpa itu jalurnya mati dan pertanyaan tak tercakup
 * tetap ditawarkan ke tim teknis — sama seperti sebelum P30-01.
 */
const generalKnowledgeProvider = {
  provide: GeneralKnowledgeWriter,
  inject: [AI_SERVICE],
  useFactory: (ai: AiService | null): GeneralKnowledgeWriter | null =>
    ai && loadEnv().LLM_MODEL_KNOWLEDGE
      ? new GeneralKnowledgeWriter(
          ai,
          generalKnowledgeSystemPrompt,
          loadEnv().LLM_KNOWLEDGE_TIMEOUT_MS,
        )
      : null,
};

const messageServiceProvider = {
  provide: MessageService,
  inject: [
    ConversationService,
    RequirementSnapshotStore,
    IntentRouter,
    CatalogQueryService,
    ProductQuestionService,
    ReplyWriter,
    AI_SERVICE,
    LoggerService,
    CompanyKnowledgeService,
    UnderstandingService,
    ActiveSolutionRegistry,
    GeneralKnowledgeWriter,
    UNANSWERED_SENTENCE_RECORDER,
    VideoRecommendationService,
  ],
  useFactory: (
    conversations: ConversationService,
    store: RequirementSnapshotStore,
    router: IntentRouter,
    catalog: CatalogQueryService,
    productQuestions: ProductQuestionService,
    reply: ReplyWriter | null,
    ai: AiService | null,
    logger: LoggerService,
    company: CompanyKnowledgeService,
    understanding: UnderstandingService,
    activeSolution: ActiveSolutionRegistry,
    knowledge: GeneralKnowledgeWriter | null,
    unanswered: UnansweredSentenceRecorder,
    videos: VideoRecommendationService,
  ) =>
    new MessageService(
      conversations,
      store,
      router,
      catalog,
      productQuestions,
      reply,
      // Tanpa model pun giliran berjalan penuh; `null` hanya bila AI belum dikonfigurasi sama sekali.
      ai === null || loadEnv().LLM_IN_CONVERSATION ? ai : EXAMPLES_ONLY_AI,
      logger.child({ module: 'context' }),
      company,
      understanding,
      // Perencana giliran (P16-29): model memilih tindakan untuk pesan yang bergantung konteks.
      ai && loadEnv().LLM_IN_CONVERSATION && loadEnv().LLM_TURN_PLANNER
        ? new TurnPlanner(ai, loadEnv().LLM_REPLY_TIMEOUT_MS)
        : null,
      activeSolution,
      knowledge,
      unanswered,
      videos,
    ),
};

@Module({
  // Katalog + pengetahuan produk: ruas PRODUCT_LOOKUP menjawab dari keduanya, nol LLM.
  // Pengetahuan perusahaan (Fase 16): ruas COMPANY_QUESTION, terpisah dari katalog.
  // Pemahaman pertanyaan (P16-11): contoh sebagai data + penyandi teks, sebelum model generatif.
  // Kalimat tak terjawab (P41-01): hanya pencatatnya, satu arah.
  imports: [
    // Pustaka video yang disetujui (VIDEO_LIBRARY) datang dari sini; arah: context → social-video.
    SocialVideoModule,
    AiModule,
    ConversationModule,
    ProductCatalogModule,
    ProductKnowledgeModule,
    CompanyKnowledgeModule,
    UnderstandingModule,
    UnansweredModule,
  ],
  controllers: [MessageController],
  providers: [
    rateLimiterProvider,
    requirementSnapshotRepositoryProvider,
    storeProvider,
    intentRouterProvider,
    replyWriterProvider,
    generalKnowledgeProvider,
    // Diikat modul recommendation saat init (P22-04): context tidak mengimpor recommendation.
    ActiveSolutionRegistry,
    // Video Pralon di samping jawaban produk (P41-03). Pustakanya kosong sampai SocialVideoModule
    // terpasang: saat itu kedua provider ini pindah ke sana dan modulnya diimpor di atas.
    videoRecommendationProvider,
    messageServiceProvider,
  ],
  exports: [RequirementSnapshotStore, ActiveSolutionRegistry],
})
export class ContextModule {}
