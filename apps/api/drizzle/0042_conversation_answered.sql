-- P42-53 (pemilik 2026-12-27): percakapan yang pertanyaannya terjawab dihitung selesai di layar Target.
--
-- Terisi saat pertanyaan produk, perusahaan, atau pengetahuan pipa pertama kali terjawab.
-- Baris lama tetap NULL: hasil giliran lama tidak tersimpan, dan targetnya baru mulai Januari 2027.
ALTER TABLE `conversations`
  ADD COLUMN `answered_at` datetime(3) NULL AFTER `is_check`;
