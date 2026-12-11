/**
 * Provider Nest untuk rekomendasi video. Didaftarkan modul yang memakainya (`context`) sampai
 * `SocialVideoModule` ada; setelah itu ia pindah ke sana dan `context` cukup mengimpor modulnya.
 *
 * Penyandi teks boleh `null` (tanpa `LLM_MODEL_EMBEDDING`): video lalu cocok lewat tag keluarga
 * dan topik saja, tanpa kemiripan makna.
 */
import { LoggerService } from '../../../shared/logging/logger.service.js';
import { TEXT_ENCODER, type TextEncoder } from '../../ai/domain/text-encoder.port.js';
import { VIDEO_LIBRARY, type VideoLibrary } from '../domain/video-library.port.js';
import { VideoRecommendationService } from './video-recommendation.service.js';

export const videoRecommendationProvider = {
  provide: VideoRecommendationService,
  inject: [VIDEO_LIBRARY, TEXT_ENCODER, LoggerService],
  useFactory: (library: VideoLibrary, encoder: TextEncoder | null, logger: LoggerService) =>
    new VideoRecommendationService(library, encoder, logger.child({ module: 'social-video' })),
};
