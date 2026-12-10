-- P40-50: jawaban tim teknis atas sebuah kasus. Sebelumnya menutup kasus hanya mengubah status —
-- apa yang dijawab ke pelanggan tidak tercatat di mana pun, jadi rekan yang membuka kasus yang sama
-- (atau pelanggan yang bertanya lagi) tidak punya apa pun untuk dibaca. NULL untuk kasus yang belum
-- dijawab dan baris sebelum 0037.
ALTER TABLE `technical_handoffs` ADD COLUMN `resolution_note` TEXT NULL AFTER `assigned_to`;
