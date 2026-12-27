-- Rollback untuk 0042. Penandanya hilang; percakapannya tidak tersentuh.
ALTER TABLE `conversations` DROP COLUMN `answered_at`;
