# SNOUTY — Functional Requirements Document (FRD)

Versi 0.2 · 2026-12-26 · Diturunkan dari `docs/SPEC.md`, `docs/CONTEXT_ENGINE.md`,
`docs/ENGINEERING_RULES.md`, `docs/PRODUCT_KNOWLEDGE.md`, dan kode yang sudah berjalan.
Status per kebutuhan: **Ada** (berjalan dan teruji), **Sebagian**, **Belum**.

## 1. Percakapan

| ID      | Kebutuhan                                                                                                             | Status   |
| ------- | --------------------------------------------------------------------------------------------------------------------- | -------- |
| F-CV-1  | Pengguna tamu dapat memulai percakapan tanpa akun; sesi tamu dapat ditautkan ke akun saat registrasi                  | Ada      |
| F-CV-2  | Balasan dialirkan (SSE) dengan tahap `UNDERSTANDING` → … → `solution.ready`                                           | Ada      |
| F-CV-3  | Judul percakapan dibuat otomatis dari kebutuhan yang disebut                                                          | Ada      |
| F-CV-4  | Riwayat percakapan untuk akun terdaftar, status `IN_PROGRESS` / `SOLUTION_READY`                                      | Ada      |
| F-CV-5  | Jawaban ditata seperti teknisi: jawabannya dulu, poin untuk hal sejajar, langkah bernomor untuk urutan kerja          | Ada      |
| F-CV-6  | Lampiran denah (upload)                                                                                               | Sebagian |
| F-CV-7  | Bahasa Indonesia dan Inggris penuh; balasan mengikuti bahasa kalimat pengguna                                         | Ada      |
| F-CV-8  | Proyek, sematan, hapus dengan urungkan, dan tautan bagikan yang bisa dicabut                                          | Ada      |
| F-CV-9  | Percakapan yang dibuka lagi memuat hasil hitungan terakhirnya selama kebutuhannya belum berubah                       | Ada      |
| F-CV-10 | Tamu yang diminta mendaftar kembali ke percakapan yang sama dan aksinya diteruskan (simpan, laporan, minta dihubungi) | Ada      |

## 2. Pemahaman kebutuhan (Context Engine)

| ID      | Kebutuhan                                                                                                                                      | Status                                                                         |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| F-CX-1  | Setiap field kebutuhan adalah `TrackedValue` (nilai, provenance, sumber, alasan, waktu)                                                        | Ada                                                                            |
| F-CX-2  | Intent: pernyataan kebutuhan, mutasi, lookup produk, penjelasan, jawaban klarifikasi, pesaing, di luar cakupan; presedensi kebutuhan di kode   | Ada                                                                            |
| F-CX-3  | Pemahaman kalimat dari contoh yang disimpan sebagai data dan kemiripan makna; tidak ada daftar frasa di kode. Yang tidak terbaca ditanya balik | Ada; ketepatan pertanyaan baru belum memenuhi target (`docs/EVALUATION.md` §4) |
| F-CX-4  | Klarifikasi ≤ 4 pertanyaan per giliran, urut prioritas, selalu ada "Belum tahu"; jawaban dikumpulkan lalu dikirim sekaligus                    | Ada                                                                            |
| F-CX-5  | Default yang diterapkan tercatat sebagai asumsi ber-ID dan bisa diperbaiki ("Perbaiki asumsi ini")                                             | Ada                                                                            |
| F-CX-6  | Edit inline di panel kanan tanpa LLM, solusi dihitung ulang                                                                                    | Ada                                                                            |
| F-CX-7  | Klasifikasi kasus teknis deterministik (15 profil) + ekstraksi fakta tersurat ke parameter universal dengan konversi satuan                    | Ada                                                                            |
| F-CX-8  | Kesiapan dinilai **per keluaran** (bahan, sizing pipa, pompa, tata letak, BOM, produk), bukan satu boolean                                     | Ada (engine) / Sebagian (UI)                                                   |
| F-CX-9  | Percakapan kasus teknis berlanjut tanpa model: angka dalam kalimat dibaca ekstraktor                                                           | Ada                                                                            |
| F-CX-10 | Kebijakan cakupan (air panas, kimia, …) diputuskan sebelum ekstraksi; kebutuhan yang terkumpul dibawa ke kartu validasi teknis                 | Ada                                                                            |
| F-CX-11 | Pertanyaan tentang hasil hitungan (cukup atau tidak, ukuran lain, jumlah batang, fitting, pompa, tekanan) dijawab dari hasil yang tersimpan    | Ada                                                                            |
| F-CX-12 | Kalimat yang tidak terjawab dicatat tanpa identitas untuk ditinjau                                                                             | Ada                                                                            |

## 3. Mesin teknik (packages/engineering)

| ID      | Kebutuhan                                                                                                                                                                                                                                                              | Status                                                         |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| F-EN-1  | Setiap aturan: ID, versi, kategori, `parseInput`, `compute` murni, rujukan sumber, status validasi, ≥ 1 test case, `explain`                                                                                                                                           | Ada (86 aturan)                                                |
| F-EN-2  | Registry parameter universal (±65 kunci: satuan, importance, pertanyaan bahasa pengguna)                                                                                                                                                                               | Ada                                                            |
| F-EN-3  | Registry asumsi ber-ID (nilai, rujukan, keyakinan, `confirmationRequired`); aturan membaca default dari sini                                                                                                                                                           | Ada                                                            |
| F-EN-4  | Grafik ketergantungan keluaran ← masukan; "apa yang kurang untuk menghitung X" transitif                                                                                                                                                                               | Ada                                                            |
| F-EN-5  | Kalkulator bangunan (unit beban, riser, kelas tekanan, bahan), irigasi (debit/ha, diameter, pompa, BOM), hidraulik bertekanan (kecepatan, Hazen-Williams, minor, TDH, sizing multi-kriteria dengan kandidat, titik kerja pompa), kolam (volume, pengisian, kuras, BOM) | Ada                                                            |
| F-EN-6  | Gravitasi (Manning), pembuangan dan ventilasi gedung, air hujan, gorong-gorong, cluster sampai tiap rumah, jaringan air dan air limbah, gedung bertingkat dengan zonasi                                                                                                | Ada; gedung di atas 100 unit beban menunggu tim teknis (OQ-87) |
| F-EN-7  | Trace per aturan tersimpan bersama rekomendasi; "Tampilkan detail teknis" membaca trace, bukan prosa                                                                                                                                                                   | Ada                                                            |
| F-EN-8  | Gerbang provenance: aturan `REQUIRES_DOMAIN_VALIDATION` → hasil `ASSUMED`; dimensi dari pilihan rentang tidak pernah `VERIFIED`                                                                                                                                        | Ada                                                            |
| F-EN-9  | Validasi aturan oleh ahli lewat back-office (tanda tangan, tanggal, versi)                                                                                                                                                                                             | Sebagian (OQ-06)                                               |
| F-EN-10 | Renovasi: tambah, ganti sebagian, atau ganti seluruh pipa untuk semua kasus                                                                                                                                                                                            | Ada                                                            |
| F-EN-11 | Jumlah fitting dihitung dari susunan jalur                                                                                                                                                                                                                             | Ada                                                            |

## 4. Katalog dan pengetahuan produk

| ID     | Kebutuhan                                                                                                                                                                                                      | Status                                                      |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| F-PC-1 | Katalog berversi (`draft` → `active` → `archived`), satu versi aktif, `kind` `pralon`/`sample`                                                                                                                 | Ada                                                         |
| F-PC-2 | Produk: SKU unik per versi, keluarga, kategori, ukuran kanonik, spesifikasi ber-provenance (`VERIFIED` dengan dokumen+halaman, atau `UNAVAILABLE` tanpa nilai), dokumen teknis, gambar, kompatibilitas fitting | Ada                                                         |
| F-PC-3 | Impor idempoten dari sumber tabular lewat kontrak bebas format; semua galat dilaporkan sekaligus; versi dibuat hanya bila 0 galat                                                                              | Ada lewat tim pengembang; unggah dari layar internal: Belum |
| F-PC-4 | Versi `sample` tidak pernah aktif di produksi dan tidak pernah mendasari klaim "Pralon punya/tidak punya"                                                                                                      | Ada                                                         |
| F-PC-5 | Lookup terstruktur: ukuran tersedia, spesifikasi, perbandingan keluarga, fitting sepadan; jawaban dari MySQL, bukan pencarian semantik                                                                         | Ada                                                         |
| F-PC-6 | Pengetahuan konsep (PVC vs HDPE, kegunaan) dari kode, dipisah dari katalog; produk hanya disebut atas versi `pralon`                                                                                           | Ada                                                         |
| F-PC-7 | RAG/Qdrant hanya bila kriteria `PRODUCT_KNOWLEDGE.md` §5 terpenuhi                                                                                                                                             | Belum (sengaja)                                             |
| F-PC-8 | Pengetahuan pipa sehari-hari dalam dua bahasa, tiap jawaban bersumber; yang belum divalidasi Pralon mengatakannya                                                                                              | Ada                                                         |
| F-PC-9 | Video resmi Pralon yang relevan ditawarkan di samping jawaban                                                                                                                                                  | Ada                                                         |

## 5. Rekomendasi, BOM, skema

| ID     | Kebutuhan                                                                                                                                                           | Status                                 |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| F-RC-1 | Analisis berjalan otomatis begitu datanya cukup, atau saat pengguna menekan "Susun rekomendasi"; overlay tanpa tombol batal; gagal → coba lagi                      | Ada                                    |
| F-RC-2 | Pencocokan produk per peran (jalur utama, cabang, fitting) atas versi aktif; status kartu `VERIFIED_SELECTED` / `SIZE_NEEDS_VALIDATION` / `INFORMATION_UNAVAILABLE` | Ada                                    |
| F-RC-3 | BOM per baris dengan dasar perhitungan dan trace; satuan batang/meter/pcs                                                                                           | Ada                                    |
| F-RC-4 | Prosa penjelas lulus pagar REC-1 (setiap angka ada di hasil hitung); fallback templat deterministik                                                                 | Ada                                    |
| F-RC-5 | Layar solusi: Ringkasan · Produk Pralon · Skema · Estimasi Material; statistik per jenis solusi (bangunan, irigasi, kasus teknis)                                   | Ada                                    |
| F-RC-6 | Skema dan denah instalasi per kasus; denah cluster bisa digeser dan dihitung ulang                                                                                  | Ada; jalan bercabang di cluster: Belum |
| F-RC-7 | "Coba ubah": skenario lain dihitung ulang dari layar solusi; memilih ukuran pipa utama sendiri                                                                      | Ada                                    |

## 6. Laporan, handoff, lead

| ID     | Kebutuhan                                                                                                                             | Status                        |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| F-RP-1 | Laporan PDF A4 untuk akun terdaftar: ringkasan, skema, denah, daftar material, dasar hitungan, nomor laporan unik, unduh terotorisasi | Ada                           |
| F-HO-1 | "Kirim ke tim teknis Pralon" dengan kebutuhan terstruktur; antrean internal; SLA 1×24 jam kerja di UI                                 | Ada (target CRM/email: OQ-08) |
| F-PR-1 | Prospek dari akun terdaftar yang bersedia dihubungi, dibagi ke tim sales, dengan status, tindak lanjut, dan pemberitahuan             | Ada                           |
| F-EM-1 | Email masuk diparsing, diredaksi, diklasifikasi menjadi lead dengan skor deterministik                                                | Ada                           |
| F-MI-1 | Agregasi anonim kebutuhan per wilayah; tidak ada jalur impor ke rekomendasi                                                           | Ada                           |

## 7. Back-office

| ID     | Kebutuhan                                                                               | Status                                          |
| ------ | --------------------------------------------------------------------------------------- | ----------------------------------------------- |
| F-BO-1 | Versi katalog: lihat, promosikan, arsipkan                                              | Ada                                             |
| F-BO-2 | Validasi aturan teknik (daftar aturan, status, tanda tangan ahli)                       | Ada; pengesahannya menunggu ahli Pralon (OQ-06) |
| F-BO-3 | Antrean handoff, tier pengguna, audit log                                               | Ada                                             |
| F-BO-4 | Papan prospek dan tim sales, pertanyaan tak terjawab, video, dan data pasar per wilayah | Ada                                             |

## 8. Kebutuhan non-fungsional

| ID  | Kebutuhan                                                                                                  | Status |
| --- | ---------------------------------------------------------------------------------------------------------- | ------ |
| N-1 | Balasan percakapan di bawah 2 detik di server sekarang, termasuk pertanyaan pertama setelah rilis          | Ada    |
| N-2 | Keamanan: JWT access/refresh, rate limit per subjek dan IP, redaksi data pribadi, tidak ada secret di repo | Ada    |
| N-3 | Aksesibilitas WCAG 2.1 AA, dark mode, `prefers-reduced-motion`                                             | Ada    |
| N-4 | Observabilitas: log terstruktur, correlation id, waktu per tahap giliran                                   | Ada    |
| N-5 | Evaluasi otomatis dari kalimat yang sudah dikenal, 115 kasus di situs, dan putaran pertanyaan baru         | Ada    |
| N-6 | Database bersama Pralon tidak pernah disentuh tanpa persetujuan + backup; migrasi dites naik-turun         | Ada    |
