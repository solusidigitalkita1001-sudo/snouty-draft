export const VIDEO_LIBRARY = Symbol('VIDEO_LIBRARY');
export type VideoTopic = 'product' | 'installation' | 'usage';
export interface LibraryVideo {
  readonly id: string;
  readonly permalink: string;
  readonly caption: string;
  readonly thumbnailUrl: string | null;
  readonly publishedAt: string; // ISO date
  readonly families: readonly string[]; // catalog family keys
  readonly topics: readonly VideoTopic[];
}
export interface VideoLibrary {
  /** Approved videos only, newest first. */
  approved(): Promise<readonly LibraryVideo[]>;
}
