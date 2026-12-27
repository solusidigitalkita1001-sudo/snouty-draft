-- P42-48 (pemilik 2026-12-27): jempol atas/bawah per balasan SNOUTY.
--
-- Satu baris per balasan: `message_id` sekaligus kunci utamanya, jadi menilai ulang mengganti yang
-- lama. Isi percakapannya tidak disalin ke sini — layar back-office membacanya dari `messages`,
-- sehingga percakapan yang dihapus pemiliknya ikut hilang dari sana.
-- Tanpa foreign key: `messages` milik konteks lain (docs/DATABASE.md §5).
CREATE TABLE `feedback` (
  `message_id` char(26) NOT NULL,
  `rating` varchar(4) NOT NULL,
  `reason` varchar(16) NULL,
  `handled_at` datetime(3) NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`message_id`),
  KEY `ix_feedback_created` (`created_at`),
  CONSTRAINT `ck_feedback_rating` CHECK (`rating` IN ('up', 'down')),
  CONSTRAINT `ck_feedback_reason` CHECK (`reason` IN ('wrong', 'off_topic', 'incomplete', 'unclear'))
);
