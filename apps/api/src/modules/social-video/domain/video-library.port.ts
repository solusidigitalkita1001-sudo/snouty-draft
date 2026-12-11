/**
 * Pustaka video yang boleh direkomendasikan (P41-02) — satu-satunya pintu modul lain ke video
 * Instagram Pralon.
 *
 * Yang keluar dari sini HANYA video yang sudah disetujui orang di back-office. Tag saran mesin
 * tidak pernah lewat sini: sebelum disetujui sebuah video tidak punya tag sama sekali di mata
 * pembaca port ini, jadi tidak ada jalur bagi tebakan mesin untuk sampai ke pengguna.
 */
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
