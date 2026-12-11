/**
 * `VideoLibrary` di atas MySQL — satu-satunya yang dilihat modul lain dari pustaka video.
 * Hanya video yang disetujui dan masih ada di Instagram; hanya tag yang dikonfirmasi orang.
 */
import { thumbnailPathOf } from '../domain/social-video.js';
import type { SocialVideoRepository } from '../domain/social-video.repository.js';
import type { LibraryVideo, VideoLibrary } from '../domain/video-library.port.js';

export class MysqlVideoLibrary implements VideoLibrary {
  constructor(private readonly videos: Pick<SocialVideoRepository, 'approved'>) {}

  async approved(): Promise<readonly LibraryVideo[]> {
    return (await this.videos.approved()).map((video) => ({
      id: video.id,
      permalink: video.permalink,
      caption: video.caption,
      thumbnailUrl: thumbnailPathOf(video),
      publishedAt: video.publishedAt.toISOString(),
      families: video.tags.families,
      topics: video.tags.topics,
    }));
  }
}
