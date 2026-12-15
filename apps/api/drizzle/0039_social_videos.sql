-- P41-02 (pemilik 2026-12-11): pustaka video dari akun Instagram resmi Pralon.
--
-- Video ditarik otomatis lewat API resmi Instagram untuk pemilik akun, lalu MENUNGGU diperiksa:
-- tidak ada video yang boleh direkomendasikan sebelum seseorang menyetujuinya di back-office.
-- Karena itu barisnya memisahkan dua kelompok kolom yang tidak pernah saling menimpa:
--
--   ditarik     `caption`, `permalink`, `thumbnail_url`, `media_kind`, `published_at`
--               — ditulis ulang setiap penarikan;
--   diputuskan  `status`, `families`, `topics`, `reviewed_by`, `reviewed_at`
--               — hanya ditulis layar back-office.
--
-- `suggested_*` adalah saran mesin dari kemiripan keterangan video; ia tidak pernah dibaca jalur
-- rekomendasi. `source_id` unik: penarikan yang sama dua kali menghasilkan baris yang sama.
--
-- `families` dan `topics` berupa JSON karena pustakanya kecil (ratusan baris) dan pembacanya
-- memuat seluruh video yang disetujui sekaligus — tidak ada query yang menyaring di dalamnya.
-- `reviewed_by` tanpa foreign key: lintas konteks cukup kolom pemilik (docs/DATABASE.md §5).
CREATE TABLE `social_videos` (
  `id` char(26) NOT NULL,
  `source_id` varchar(64) NOT NULL,
  `permalink` varchar(2048) NOT NULL,
  `caption` text NOT NULL,
  `thumbnail_url` varchar(2048) NULL,
  `thumbnail_mime` varchar(16) NULL,
  `media_kind` varchar(16) NOT NULL,
  `published_at` datetime(3) NOT NULL,
  `status` varchar(16) NOT NULL DEFAULT 'pending',
  `families` json NOT NULL,
  `topics` json NOT NULL,
  `suggested_families` json NULL,
  `suggested_topics` json NULL,
  `suggested_at` datetime(3) NULL,
  `reviewed_by` char(26) NULL,
  `reviewed_at` datetime(3) NULL,
  `gone_at` datetime(3) NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_social_videos_source` (`source_id`),
  KEY `ix_social_videos_status_published` (`status`, `published_at`),
  CONSTRAINT `ck_social_videos_status` CHECK (`status` IN ('pending', 'approved', 'hidden')),
  CONSTRAINT `ck_social_videos_media_kind` CHECK (`media_kind` IN ('reel', 'video'))
);
--> statement-breakpoint
-- Satu baris per penarikan yang dicoba, supaya layar bisa mengatakan kapan terakhir ditarik dan
-- — bila gagal — sebabnya. `failure` hanya sebab stabil; pesan galat mentah dan token tidak
-- pernah disimpan.
CREATE TABLE `social_video_syncs` (
  `id` char(26) NOT NULL,
  `started_at` datetime(3) NOT NULL,
  `finished_at` datetime(3) NOT NULL,
  `outcome` varchar(16) NOT NULL,
  `failure` varchar(32) NULL,
  `fetched` int NOT NULL DEFAULT 0,
  `added` int NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `ix_social_video_syncs_finished` (`finished_at`),
  CONSTRAINT `ck_social_video_syncs_outcome` CHECK (`outcome` IN ('ok', 'failed'))
);
