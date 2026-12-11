import { describe, expect, it } from 'vitest';
import { LoggerService } from '../../../shared/logging/logger.service.js';
import { TEXT_ENCODER } from '../../ai/domain/text-encoder.port.js';
import { VIDEO_LIBRARY } from '../domain/video-library.port.js';
import { emptyVideoLibraryProvider } from '../infrastructure/in-memory-video-library.js';
import { videoRecommendationProvider } from './video-recommendation.provider.js';
import { VideoRecommendationService } from './video-recommendation.service.js';

describe('provider rekomendasi video', () => {
  it('disusun dari pustaka, penyandi teks, dan logger — dalam urutan itu', () => {
    expect(videoRecommendationProvider.provide).toBe(VideoRecommendationService);
    expect(videoRecommendationProvider.inject).toEqual([
      VIDEO_LIBRARY,
      TEXT_ENCODER,
      LoggerService,
    ]);
  });

  it('pustaka bawaan kosong dan penyandi yang tidak ada → fitur diam, bukan galat', async () => {
    expect(emptyVideoLibraryProvider.provide).toBe(VIDEO_LIBRARY);
    const library = emptyVideoLibraryProvider.useFactory();
    expect(await library.approved()).toEqual([]);

    const logger = { child: () => null } as unknown as LoggerService;
    const service = videoRecommendationProvider.useFactory(library, null, logger);
    expect(
      await service.recommend({
        ask: { families: ['pvc aw'], topics: ['installation'] },
        question: null,
      }),
    ).toEqual([]);
  });
});
