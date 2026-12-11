-- P41-01: kalimat yang tidak terjawab, tanpa identitas (keputusan pemilik 2026-12-11).
--
-- Sampai hari ini kalimat pengguna yang gagal dijawab tidak disimpan sama sekali — hanya aspeknya
-- yang masuk log — sehingga tim tahu berapa yang gagal tetapi tidak pernah tahu apa yang
-- ditanyakan. Pemilik membalik aturan itu dengan dua syarat, dan keduanya dipegang tabel ini:
--
-- 1. Tanpa identitas. Tidak ada kolom pengguna, percakapan, sesi tamu, IP, atau stempel waktu.
--    `occurred_on` berpresisi hari, dan `id` dibangkitkan dari awal hari itu (bukan dari
--    milidetik pembuatannya), supaya sebuah baris tidak bisa dicocokkan dengan
--    `messages.created_at`.
-- 2. Sembilan puluh hari. Baris yang lebih tua dihapus aplikasi (`UnansweredService.maintain`);
--    indeks pada `occurred_on` ada untuk penghapusan itu dan untuk jendela 30/90 hari di layar.
--
-- `handled_on` diisi saat tim menandai sebuah kelompok sudah ditangani. Siapa yang menandai
-- tercatat di `audit_logs`, bukan di sini.
CREATE TABLE `unanswered_sentences` (
  `id` char(26) NOT NULL,
  `sentence` varchar(500) NOT NULL,
  `reason` varchar(24) NOT NULL,
  `intent` varchar(64) NULL,
  `topic` varchar(64) NULL,
  `occurred_on` date NOT NULL,
  `handled_on` date NULL,
  PRIMARY KEY (`id`),
  KEY `ix_unanswered_sentences_day` (`occurred_on`),
  CONSTRAINT `ck_unanswered_sentences_reason` CHECK (`reason` IN ('no_source','knowledge_gap','not_in_catalog','spec_missing','overview_fallback','company_unknown','not_understood','out_of_scope','technical_handoff','timed_out'))
);
