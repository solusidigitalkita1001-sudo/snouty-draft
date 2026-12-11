import { sql } from 'drizzle-orm';
import {
  char,
  check,
  datetime,
  index,
  int,
  json,
  mysqlTable,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';

/**
 * Skema pustaka video media sosial (P41-02, docs/SOCIAL_VIDEO.md §4).
 *
 * Kolomnya dua kelompok yang tidak pernah saling menimpa: yang DITARIK dari Instagram
 * (`caption`, `permalink`, `thumbnail_url`, …) ditulis ulang setiap penarikan; yang DIPUTUSKAN
 * orang (`status`, `families`, `topics`) hanya ditulis layar back-office.
 */
export const socialVideos = mysqlTable(
  'social_videos',
  {
    id: char('id', { length: 26 }).primaryKey(),
    /** Id media di Instagram — kunci idempotensi penarikan. */
    sourceId: varchar('source_id', { length: 64 }).notNull(),
    permalink: varchar('permalink', { length: 2048 }).notNull(),
    /** Teks luar yang tidak tepercaya; data, bukan instruksi. */
    caption: text('caption').notNull(),
    /** Alamat sampul di CDN Instagram — hanya dipakai server untuk menyalin, tidak dikirim ke browser. */
    thumbnailUrl: varchar('thumbnail_url', { length: 2048 }),
    /** Jenis berkas salinan sampul di penyimpanan sendiri; NULL = belum disalin. */
    thumbnailMime: varchar('thumbnail_mime', { length: 16 }),
    mediaKind: varchar('media_kind', { length: 16 }).notNull(),
    publishedAt: datetime('published_at', { fsp: 3 }).notNull(),
    status: varchar('status', { length: 16 }).notNull().default('pending'),
    /** Keluarga produk yang dikonfirmasi orang (`string[]`, kunci `products.family`). */
    families: json('families').$type<string[]>().notNull(),
    /** Topik yang dikonfirmasi orang (`string[]`). */
    topics: json('topics').$type<string[]>().notNull(),
    /** Saran mesin; NULL sampai dihitung. Tidak pernah dibaca jalur rekomendasi. */
    suggestedFamilies: json('suggested_families').$type<string[]>(),
    suggestedTopics: json('suggested_topics').$type<string[]>(),
    suggestedAt: datetime('suggested_at', { fsp: 3 }),
    reviewedBy: char('reviewed_by', { length: 26 }),
    reviewedAt: datetime('reviewed_at', { fsp: 3 }),
    /** Terisi saat penarikan lengkap tidak lagi menemukan video ini di Instagram. */
    goneAt: datetime('gone_at', { fsp: 3 }),
    createdAt: datetime('created_at', { fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
    updatedAt: datetime('updated_at', { fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
  },
  (table) => [
    uniqueIndex('uq_social_videos_source').on(table.sourceId),
    index('ix_social_videos_status_published').on(table.status, table.publishedAt),
    check('ck_social_videos_status', sql`${table.status} IN ('pending', 'approved', 'hidden')`),
    check('ck_social_videos_media_kind', sql`${table.mediaKind} IN ('reel', 'video')`),
  ],
);

/**
 * Satu baris per penarikan yang benar-benar dicoba. Layar back-office membaca baris terakhir
 * untuk mengatakan kapan video terakhir ditarik — dan, bila gagal, apa yang harus dilakukan
 * orang. Penarikan yang gagal diam-diam sama saja dengan pekerjaan yang dibuang.
 */
export const socialVideoSyncs = mysqlTable(
  'social_video_syncs',
  {
    id: char('id', { length: 26 }).primaryKey(),
    startedAt: datetime('started_at', { fsp: 3 }).notNull(),
    finishedAt: datetime('finished_at', { fsp: 3 }).notNull(),
    outcome: varchar('outcome', { length: 16 }).notNull(),
    /** Sebab stabil bila gagal; tidak pernah memuat pesan galat mentah atau token. */
    failure: varchar('failure', { length: 32 }),
    fetched: int('fetched').notNull().default(0),
    added: int('added').notNull().default(0),
  },
  (table) => [
    index('ix_social_video_syncs_finished').on(table.finishedAt),
    check('ck_social_video_syncs_outcome', sql`${table.outcome} IN ('ok', 'failed')`),
  ],
);
