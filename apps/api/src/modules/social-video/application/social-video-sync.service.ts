/**
 * Penarikan video dari Instagram dan pekerjaan sesudahnya (P41-02, docs/SOCIAL_VIDEO.md §3).
 *
 * Dua tahap yang sengaja dipisah:
 *  1. `sync()` menarik daftar video dan menyimpannya — cepat, dan itulah yang ditunggu orang
 *     yang menekan "tarik sekarang";
 *  2. `enrich()` menyalin sampul dan menghitung saran tag — lambat di CPU (satu keterangan per
 *     panggilan penyandi), jadi berjalan di latar dan boleh berhenti di tengah: yang belum
 *     selesai dilanjutkan penarikan berikutnya.
 *
 * Penarikan idempoten (kunci: id media Instagram) dan tidak pernah menyentuh keputusan orang.
 */
import type { Logger } from 'pino';
import type { FamilyVocabulary } from '../domain/family-vocabulary.port.js';
import { planPull } from '../domain/social-video.js';
import type { SocialVideoRepository } from '../domain/social-video.repository.js';
import type { ThumbnailStore } from '../domain/thumbnail-store.port.js';
import type { PullFailure, VideoSource } from '../domain/video-source.port.js';
import type { TagSuggester } from './tag-suggester.js';

export type SyncOutcome =
  | { readonly kind: 'not_connected' }
  /** Penarikan lain sedang berjalan; yang ini tidak memulai yang kedua. */
  | { readonly kind: 'busy' }
  | { readonly kind: 'ok'; readonly fetched: number; readonly added: number }
  | { readonly kind: 'failed'; readonly reason: PullFailure };

/** Sekali jalan; sisanya menunggu penarikan berikutnya supaya penyandi tidak dikuasai antrean ini. */
const ENRICH_BATCH = 200;

export class SocialVideoSyncService {
  private syncing = false;
  private enriching = false;
  private saidNotConnected = false;

  constructor(
    private readonly source: VideoSource,
    private readonly videos: SocialVideoRepository,
    private readonly suggester: TagSuggester,
    private readonly families: FamilyVocabulary,
    private readonly thumbnails: ThumbnailStore,
    private readonly log: Logger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  get connected(): boolean {
    return this.source.connected;
  }

  async sync(): Promise<SyncOutcome> {
    if (!this.source.connected) {
      // Sekali saja: jadwal memanggil ini berulang, dan baris log yang sama tiap enam jam
      // menenggelamkan yang penting.
      if (!this.saidNotConnected) {
        this.saidNotConnected = true;
        this.log.info('akun Instagram belum disambungkan; penarikan video dilewati');
      }
      return { kind: 'not_connected' };
    }
    if (this.syncing) return { kind: 'busy' };
    this.syncing = true;
    try {
      return await this.pullOnce();
    } finally {
      this.syncing = false;
    }
  }

  private async pullOnce(): Promise<SyncOutcome> {
    const startedAt = this.now();
    const pulled = await this.source.pull();
    if (pulled.kind === 'not_connected') return pulled;
    if (pulled.kind === 'failed') {
      await this.videos.recordSync({
        startedAt,
        finishedAt: this.now(),
        outcome: 'failed',
        failure: pulled.reason,
        fetched: 0,
        added: 0,
      });
      this.log.warn({ reason: pulled.reason }, 'penarikan video Instagram gagal');
      return pulled;
    }

    const plan = planPull(await this.videos.known(), pulled.videos);
    await this.videos.applyPull(plan, this.now());
    // Hanya tarikan LENGKAP yang boleh menyimpulkan sebuah video sudah dihapus, dan jawaban
    // tanpa satu media pun tidak dipercaya untuk itu: akun yang mendadak "kosong" lebih
    // mungkin gangguan daripada Pralon menghapus seluruh unggahannya.
    const gone =
      pulled.complete && pulled.mediaSeen > 0
        ? await this.videos.markGoneExcept(
            pulled.videos.map((video) => video.sourceId),
            this.now(),
          )
        : 0;
    const fetched = plan.added.length + plan.refreshed.length;
    await this.videos.recordSync({
      startedAt,
      finishedAt: this.now(),
      outcome: 'ok',
      failure: null,
      fetched,
      added: plan.added.length,
    });
    this.log.info(
      { fetched, added: plan.added.length, gone, complete: pulled.complete },
      'video Instagram ditarik',
    );
    return { kind: 'ok', fetched, added: plan.added.length };
  }

  /** Sampul dan saran tag untuk yang belum punya. Tidak pernah melempar: galat hanya dicatat. */
  async enrich(): Promise<void> {
    if (this.enriching) return;
    this.enriching = true;
    try {
      await this.storeThumbnails();
      await this.suggestTags();
    } catch (err: unknown) {
      this.log.warn({ err }, 'sampul atau saran tag video belum selesai; dilanjutkan nanti');
    } finally {
      this.enriching = false;
    }
  }

  private async storeThumbnails(): Promise<void> {
    for (const video of await this.videos.awaitingThumbnail(ENRICH_BATCH)) {
      if (video.remoteThumbnailUrl === null) continue;
      const mimeType = await this.thumbnails.save(video.id, video.remoteThumbnailUrl);
      if (mimeType !== null) await this.videos.markThumbnailStored(video.id, mimeType);
    }
  }

  private async suggestTags(): Promise<void> {
    if (!this.suggester.available) return;
    const waiting = await this.videos.awaitingSuggestion(ENRICH_BATCH);
    if (waiting.length === 0) return;
    const families = await this.families.families();
    for (const video of waiting) {
      const suggested = await this.suggester.suggest(video.caption, families);
      if (suggested === null) return;
      await this.videos.saveSuggestion(video.id, suggested, this.now());
    }
  }
}
