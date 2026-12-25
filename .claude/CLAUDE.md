# SNOUTY — Aturan Proyek

SNOUTY adalah AI Pipe Solution Assistant untuk Pralon. Dokumen ini hanya aturan; penjelasan
lengkapnya ada di `docs/`.

## Setiap sesi

1. Baca `docs/SPEC.md`, `docs/PROGRESS.md`, dan `design-input/DESIGN_DECISIONS.md` (bila ada).
2. Laporkan: fase saat ini, item terakhir yang selesai, blocker, item berikutnya.
3. Perbarui `docs/PROGRESS.md` setiap item selesai, lalu commit.

## Bahasa

Balas pengguna dalam **Bahasa Indonesia**. Dokumen di `docs/` juga Bahasa Indonesia.
Kode, identifier, enum, SQL, dan pesan commit tetap Inggris.

## Aturan inti

- **LLM bukan sumber kebenaran teknik.** Perhitungan teknik tidak pernah memanggil LLM.
- **Jangan pernah mengarang** data produk, nilai teknik, atau harga. Tidak tahu → `UNAVAILABLE`,
  pertanyaan klarifikasi, atau rute validasi teknis.
- **Setiap nilai yang ditampilkan membawa provenance.** Aturan `REQUIRES_DOMAIN_VALIDATION` tidak
  pernah menghasilkan `VERIFIED`.
- **Hanya produk Pralon.** Kompetitor boleh dibahas sebagai konteks, tidak pernah direkomendasikan.
- **Aturan bisnis hidup di kode, bukan di prompt.** Aturan yang hanya ada di prompt dianggap tidak
  ada.
- **State percakapan terstruktur**, bukan riwayat chat mentah.
- Eksekusi selektif: jangan jalankan seluruh pipeline untuk setiap pesan.

## Pemahaman pertanyaan pengguna

**Pertanyaan pengguna tidak pernah di-hardcode** (keputusan pemilik 2026-10-07).

- Tidak ada daftar kalimat, frasa, atau regex di kode yang menebak _apa yang ditanya_ pengguna
  ("harganya berapa", "ukuran apa aja", "boleh", "lengkap dong", "cara nyambung"). Pemahaman
  bahasa adalah tugas model, atau mekanisme umum berbasis data (contoh intent sebagai data,
  kemiripan semantik) yang bisa ditambah tanpa mengubah kode.
- Yang boleh di kode: aturan bisnis dan pagar (intent mana boleh ke mana, apa yang tidak boleh
  dikarang, presedensi), parser nilai terstruktur (angka, satuan, enum), dan jawaban yang
  bersumber.
- Latensi bukan alasan menambah pola kalimat. Bila model lambat, pilihannya model yang lebih
  cepat atau mekanisme umum, bukan daftar frasa baru.
- Pola kalimat yang sudah ada dianggap utang teknis yang harus dimigrasi, bukan contoh untuk
  diikuti.

## Teks yang dilihat pengguna

**Tidak pernah ada metatext dan AI slop.** SNOUTY tampil sebagai teknisi Pralon, bukan bot.

- Balasan chat ditata supaya enak dipindai (keputusan pemilik 2026-12-25): jawabannya dulu, satu
  gagasan per paragraf pendek, daftar poin untuk hal sejajar, langkah bernomor untuk urutan kerja,
  tebal hanya untuk istilah kunci. Tanpa judul bagian, tanpa bagian "data/asumsi", tanpa kalimat tentang data, asumsi, model, atau AI sebagai
  konsep, tanpa pembuka basa-basi ("Tentu!", "Berikut adalah…"), tanpa penutup ringkasan.
- UI: tanpa label internal (versi katalog, ID impor, nama aturan, "langkah n dari m"), tanpa
  tautan atau tombol yang tidak punya layar di baliknya, tanpa placeholder yang berpura-pura.
- Struktur terstruktur milik layar solusi, bukan gelembung chat.
- Ragu apakah sebuah teks "kelihatan bikinan AI" → anggap iya, tulis ulang seperti teknisi.

## Kode

- Clean Code, keterbacaan lebih dulu. OOP hanya bila membantu. Komentar menjelaskan **mengapa**.
- Tidak ada logika bisnis di controller atau komponen React.
- Jaga batas modul dan arah dependensi (`docs/ARCHITECTURE.md` §7).
- Periksa kode yang sudah ada lebih dulu; jangan menulis ulang modul yang berfungsi tanpa alasan.
- Perubahan perilaku disertai perubahan tes, dalam commit yang sama.

## Database

**Pengembangan memakai MySQL lokal** (`docker compose up -d mysql`, port 3316). Migration diterapkan
ke sana langsung, tanpa upacara persetujuan. Prosedur: `docs/DATABASE.md` §4a.

MySQL 8 di `192.168.1.136` adalah **infrastruktur bersama** yang memuat tujuh database aplikasi lain.
Ia tujuan akhir, bukan tujuan harian — dan aturan di bawah berlaku penuh begitu ia disentuh:

- **Tidak ada migration tanpa persetujuan pemilik** dan backup yang dikonfirmasi.
- Tidak pernah `DROP DATABASE`, reset skema, `TRUNCATE` tanpa izin, atau force-reset.
- Inspeksi selalu read-only lebih dulu. CI tidak pernah terhubung ke host ini.
- Prosedur lengkap: `docs/DATABASE.md` §4.

## Desain

Keluaran Claude Design adalah sumber kebenaran visual. **Jangan merancang ulang.**
Logika prototipe (formula sizing, harga, regex, timer) bersifat ilustratif — jangan disalin.
Urutan sumber kebenaran: `docs/DESIGN_IMPLEMENTATION.md` §1.

## Ambiguitas

Ambiguitas dan konflik masuk ke `docs/OPEN_QUESTIONS.md` dengan usulan default — **tidak pernah
menjadi asumsi diam-diam**. Lanjutkan pekerjaan yang tidak terhalang.

**Keputusan pemilik selalu berupa pilihan** (permintaan pemilik 2026-10-13): setiap pertanyaan yang
perlu diputuskan pemilik diajukan lewat AskUserQuestion — opsi siap pilih, rekomendasi di urutan
pertama dengan label "(Recommended)" — bukan daftar pertanyaan terbuka yang harus diketik.

## Git

- Branch per fase/item: `phase-<n>/<item-id>-<nama-singkat>`.
- Commit diawali ID item: `P1-03: add catalog import validator`.
- Tidak pernah commit secret atau `.env`. Tidak pernah push ke `main`. Tidak pernah force-push.

## Deploy

**Setiap perubahan yang di-commit langsung naik ke server produksi** (keputusan pemilik 2026-10-07).
Setelah commit + push: `git pull` di `~/snouty` pada `snouty@192.168.1.10`, lalu
`deploy/deploy.sh release` (pull → build → up → smoke). Bila ada migration baru, urutannya
`build → migrate → up → smoke`. Verifikasi di https://ai.pralon.co.id sebelum melapor selesai.
Prosedur dan batasan server: `docs/DEPLOYMENT.md`.

## Progres di Bagspace

**Setiap ada progres, papan "Project Snouty" di Bagspace ikut diperbarui** (permintaan pemilik
2026-12-25). Dikerjakan setelah rilis terverifikasi, sebelum melapor selesai.

- Lihat papan: `node scripts/bagspace.mjs show`. Perbarui: `node scripts/bagspace.mjs apply <file.json>`
  (bentuk berkasnya di kepala skrip; berkasnya di scratchpad, tidak di-commit).
- Tiap item selesai masuk dua tempat di kartu fasenya: satu langkah tercentang di Sections
  (`subPages`, nama diawali ID item, urut nomor) dan satu catatan di Progress log (`log`). Kartu
  tanpa Sections dianggap belum lengkap.
- Fase baru dapat kartu baru di Dikerjakan; fase yang tuntas pindah ke Selesai. Kendala dan pekerjaan
  yang ditemukan masuk Menunggu Pralon atau Berikutnya, dan pindah ke Selesai saat beres. Deskripsi
  proyek ikut diperbarui bila posisi atau hasil ujinya berubah.
- Penugasan: development, deployment, dan dokumentasi ke Bagus; testing ke empat anggota lain di
  proyek itu (kartu di Testing tim). Kartu yang sudah ada tidak ditugaskan ulang.
- Pekerjaan yang punya target angka dibuat sebagai target (`needsQty`, `planQty`, `qtyUnit`,
  hasilnya `actual`); yang butuh uang sebagai budget (`needsCost`). Angkanya dari dokumen, data, atau
  pemilik; tidak ada → dikosongkan, bukan dikira-kira. Satuan persen dibedakan namanya karena
  Bagspace menjumlahkan satuan yang sama.
- Bahasa orang biasa: apa yang berubah bagi pengguna. Tanpa nama mesin model, spesifikasi server,
  kredensial, atau data pelanggan.
- Hanya sentuh kartu berawalan `snouty-`. Kartu, kolom, dan komentar buatan orang dibiarkan.
- Akunnya di `.env.bagspace` (tidak di-commit). Login gagal → laporkan, jangan dipaksa masuk.

## Batasan teknis

Monolith modular — tidak ada microservices. Tidak ada Python kecuali ada kebutuhan konkret.
Qdrant hanya bila kriteria di `docs/PRODUCT_KNOWLEDGE.md` §5 terpenuhi.
