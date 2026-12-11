/**
 * Pustaka video di memori — untuk tes, dan sebagai bawaan sampai pustaka sungguhan (video
 * Instagram Pralon yang disetujui staf) terpasang. Bawaannya KOSONG: tanpa video yang disetujui,
 * rekomendasi video tidak pernah muncul, dan tidak ada yang berpura-pura ada.
 */
import {
  VIDEO_LIBRARY,
  type LibraryVideo,
  type VideoLibrary,
} from '../domain/video-library.port.js';

export class InMemoryVideoLibrary implements VideoLibrary {
  constructor(private readonly videos: readonly LibraryVideo[] = []) {}

  approved(): Promise<readonly LibraryVideo[]> {
    return Promise.resolve(
      [...this.videos].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)),
    );
  }
}

/**
 * Pustaka bawaan yang kosong. Diganti provider `VIDEO_LIBRARY` milik `SocialVideoModule` begitu
 * pustaka sungguhan terpasang — dua provider untuk token yang sama tidak boleh hidup berdampingan.
 */
export const emptyVideoLibraryProvider = {
  provide: VIDEO_LIBRARY,
  useFactory: (): VideoLibrary => new InMemoryVideoLibrary(),
};
