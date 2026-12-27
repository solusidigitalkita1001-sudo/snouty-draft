-- Rollback untuk 0041. Tanda ujinya hilang; percakapannya tidak tersentuh.
ALTER TABLE `conversations`
  DROP KEY `ix_conversations_created`,
  DROP COLUMN `is_check`;
