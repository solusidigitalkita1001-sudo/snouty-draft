/**
 * Kalimat tak terjawab (P41-01): pencatat untuk jalur percakapan, layar back-office, dan
 * perawatan berkala (masa simpan sembilan puluh hari + penyandian di latar).
 *
 * Arah dependensinya satu: `context` memanggil pencatat modul ini, dan modul ini tidak tahu apa
 * pun tentang percakapan — itulah yang menjaga barisnya tanpa identitas. Ia bergantung pada `ai`
 * hanya untuk port penyandi teks, sama seperti `understanding`.
 */
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Module, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { loadEnv } from '../../config/env.js';
import { InternalRoleGuard } from '../../shared/http/internal-role.guard.js';
import { LoggerService } from '../../shared/logging/logger.service.js';
import { AiModule } from '../ai/ai.module.js';
import { TEXT_ENCODER, type TextEncoder } from '../ai/domain/text-encoder.port.js';
import { FileVectorCache } from '../understanding/infrastructure/file-vector.cache.js';
import { UnansweredService } from './application/unanswered.service.js';
import {
  UNANSWERED_SENTENCE_RECORDER,
  UNANSWERED_SENTENCE_REPOSITORY,
  type UnansweredSentenceRepository,
} from './domain/unanswered-sentence.js';
import { unansweredSentenceRepositoryProvider } from './infrastructure/mysql-unanswered-sentence.repository.js';
import { InternalUnansweredController } from './presentation/internal-unanswered.controller.js';

/**
 * Perawatan tiap lima belas menit: penghapusannya satu `DELETE` berindeks, dan kalimat yang baru
 * masuk paling lama seperempat jam kemudian sudah ikut dikelompokkan.
 */
const MAINTENANCE_INTERVAL_MS = 15 * 60_000;
/**
 * Putaran pertama menunggu dua menit setelah boot: saat itu penyandi sedang dipakai memanaskan
 * contoh pemahaman, dan giliran pertama pengguna tidak boleh ikut antre di belakang perawatan.
 */
const FIRST_PASS_DELAY_MS = 2 * 60_000;

const unansweredServiceProvider = {
  provide: UnansweredService,
  inject: [UNANSWERED_SENTENCE_REPOSITORY, TEXT_ENCODER, LoggerService],
  useFactory: (
    repository: UnansweredSentenceRepository,
    encoder: TextEncoder | null,
    logger: LoggerService,
  ) => {
    const env = loadEnv();
    // Folder sendiri di samping cache contoh pemahaman: `prune` milik pemahaman membuang semua
    // yang bukan contohnya, jadi dua pemakai tidak boleh berbagi satu berkas.
    const dir = join(
      env.UNDERSTANDING_CACHE_DIR ?? join(tmpdir(), 'snouty-understanding'),
      'unanswered',
    );
    return new UnansweredService(
      repository,
      encoder,
      () => new FileVectorCache(dir),
      logger.child({ module: 'unanswered' }),
      { retentionDays: env.UNANSWERED_RETENTION_DAYS },
    );
  },
};

const recorderProvider = {
  provide: UNANSWERED_SENTENCE_RECORDER,
  useExisting: UnansweredService,
};

@Module({
  imports: [AiModule],
  controllers: [InternalUnansweredController],
  providers: [
    unansweredSentenceRepositoryProvider,
    unansweredServiceProvider,
    recorderProvider,
    InternalRoleGuard,
  ],
  exports: [recorderProvider],
})
export class UnansweredModule implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private firstPass: NodeJS.Timeout | null = null;

  constructor(
    private readonly unanswered: UnansweredService,
    private readonly logger: LoggerService,
  ) {}

  onModuleInit(): void {
    const log = this.logger.child({ module: 'unanswered' });
    const maintain = () =>
      void this.unanswered
        .maintain()
        .then(
          ({ purged, encoded }) =>
            (purged > 0 || encoded > 0) &&
            log.info({ purged, encoded }, 'kalimat tak terjawab dirawat'),
        )
        .catch((err: unknown) => log.warn({ err }, 'perawatan kalimat tak terjawab gagal'));
    this.firstPass = setTimeout(maintain, FIRST_PASS_DELAY_MS);
    this.firstPass.unref();
    this.timer = setInterval(maintain, MAINTENANCE_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.firstPass) clearTimeout(this.firstPass);
    if (this.timer) clearInterval(this.timer);
  }
}
