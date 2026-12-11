-- Rollback untuk 0039. Pustaka video hilang beserta keputusan orang atasnya (status dan tag);
-- videonya sendiri tetap ada di Instagram dan bisa ditarik ulang, keputusannya tidak.
DROP TABLE `social_video_syncs`;
--> statement-breakpoint
DROP TABLE `social_videos`;
