-- P42-52: percakapan uji rutin ditandai supaya tidak ikut dihitung di target pemakaian.
--
-- Baris lama tetap 0: sebelum kolom ini ada, percakapan uji tidak bisa dibedakan dari pelanggan.
-- Target baru dicatat mulai Januari 2027, jadi yang lama tidak perlu ditebak.
ALTER TABLE `conversations`
  ADD COLUMN `is_check` tinyint(1) NOT NULL DEFAULT 0 AFTER `market_recorded_at`,
  ADD KEY `ix_conversations_created` (`created_at`);
