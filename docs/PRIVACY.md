# SNOUTY — Privasi

Fase 0b · P0b-08 · Terakhir diperbarui 2026-09-30

Kepatuhan terhadap **UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP)**, diterjemahkan
menjadi keputusan teknis. Sumbernya SPEC §30b.

Catatan: dokumen ini adalah desain teknis, bukan nasihat hukum. Naskah kebijakan privasi dan
penunjukan pengendali data tetap perlu ditinjau pihak yang berwenang di Pralon (OQ-12).

---

## 1. Peran

| Peran menurut UU PDP    | Pihak                                                                   |
| ----------------------- | ----------------------------------------------------------------------- |
| Pengendali Data Pribadi | Pralon                                                                  |
| Prosesor Data Pribadi   | penyedia LLM (OpenRouter dan model di belakangnya), penyedia hosting    |
| Subjek Data             | pelanggan (tamu maupun terdaftar), pengirim email ke `sales@pralon.com` |

Konsekuensi yang paling sering terlewat: mengirim isi percakapan pelanggan ke penyedia LLM adalah
**mengalihkan data pribadi ke prosesor**. Itu perlu dasar hukum dan pembatasan, bukan sekadar
keputusan teknis. Lihat §5.

---

## 2. Inventaris data

| Data                                                                      | Kategori                  | Dari                      | Dipakai untuk                                                                        |
| ------------------------------------------------------------------------- | ------------------------- | ------------------------- | ------------------------------------------------------------------------------------ |
| Nama, email, password hash                                                | identitas                 | registrasi                | autentikasi                                                                          |
| Isi percakapan                                                            | dapat memuat data pribadi | chat                      | menyusun rekomendasi                                                                 |
| Kebutuhan bangunan (lantai, kamar mandi, sumber air)                      | data properti             | chat                      | perhitungan teknik                                                                   |
| Lokasi tingkat kota                                                       | lokasi                    | izin browser, opsional    | **hanya** analisis kebutuhan wilayah                                                 |
| Denah yang diunggah                                                       | dapat memuat alamat       | unggahan                  | membantu estimasi                                                                    |
| Laporan (nama, lokasi proyek)                                             | data pribadi              | dibangkitkan              | dokumen pelanggan                                                                    |
| Email masuk ke sales                                                      | data pribadi pihak ketiga | mailbox                   | analisis lead                                                                        |
| Label maksud pesan, unduh laporan, buka produk, kunjungan tautan (P26-02) | perilaku, tanpa teks/IP   | sistem                    | tahap prospek 5A — **hanya** akun terdaftar yang tampil per orang (`PROSPECT_5A.md`) |
| Izin dihubungi tim Pralon, permintaan "minta dihubungi" (P26-04)          | persetujuan               | daftar, menu Akun, tombol | dasar sah sales menghubungi (OQ-76)                                                  |
| Provinsi dari alamat IP (P26-07)                                          | lokasi kasar, tanpa IP    | geolokasi DB-IP Lite      | **hanya** agregat pasar tanpa identitas; tidak tampil per orang (OQ-77)              |
| Nama, email, dan nomor HP di antrean teknis (P29-01)                      | identitas                 | akun pengirim kasus       | menjawab kasus yang pengguna sendiri serahkan — tidak tampil di layar lain           |
| Kalimat yang tidak bisa dijawab SNOUTY (P41-01)                           | teks tanpa identitas      | chat                      | **hanya** melihat topik apa yang paling sering gagal dijawab — lihat §5              |
| Log & correlation ID                                                      | metadata teknis           | sistem                    | diagnosis                                                                            |

Yang **tidak pernah** dikumpulkan: NIK, data keuangan, biometrik, lokasi presisi (koordinat), kontak
di perangkat.

---

## 3. Persetujuan (consent)

Persetujuan adalah **baris di database**, bukan flag `localStorage` (OQ-19).

```
consents(subject_id, kind, granted, policy_version, granted_at, revoked_at)
kind ∈ { LOCATION, ANALYTICS_STORAGE, SALES_CONTACT }
```

`SALES_CONTACT` (P26-04, OQ-76): opt-in "Saya bersedia dihubungi tim Pralon soal kebutuhan pipa saya" di
form daftar — **tidak pernah tercentang tanpa pilihan pengguna** — dan sakelar di menu Akun. Hanya akun
terdaftar (tamu ditolak API). Tanpa opt-in, sales hanya menghubungi pengguna yang menekan "Minta dihubungi
tim Pralon" sendiri (`sales_requests`). Halaman kebijakan privasi untuk pengguna belum ada (OQ-21); teks
pemberitahuan di form daftar adalah pemberitahuan yang berlaku sampai halaman itu dibuat.

**Antrean teknis bukan jalur sales** (P29-01). Kontak pengirim kasus muncul di layar antrean teknis
tanpa `SALES_CONTACT`, karena dasarnya bukan persetujuan pemasaran melainkan permintaan pengguna
sendiri: ia menekan "Kirim ke tim teknis Pralon" dan produk menjanjikan balasan 1×24 jam kerja.
Kontak itu hanya untuk menjawab kasusnya, hanya di layar itu, dan tidak pernah dipakai menghubungi
orang tentang hal lain.

| Aspek            | Ketentuan                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------ |
| Kapan diminta    | onboarding langkah 4 (lokasi); penyimpanan chat tamu saat sesi dimulai                     |
| Sifat            | opsional, tidak menghalangi — desain menegaskan "SNOUTY tetap bisa digunakan tanpa lokasi" |
| Penjelasan       | diberikan **sebelum** prompt browser muncul, dengan 4 butir penjelas                       |
| Versi kebijakan  | wajib tersimpan di setiap baris                                                            |
| Pencabutan       | kapan saja lewat pengaturan; `revoked_at` diisi, baris tidak dihapus                       |
| Ditolak          | netral, tanpa nada menyalahkan, alur berlanjut (~450 ms)                                   |
| Diblokir browser | kartu amber, aplikasi tetap penuh                                                          |

Flag `localStorage['snouty_onboarding_state']` hanya kenyamanan render pertama supaya modal tidak
berkedip; server tetap yang berwenang, dan keduanya direkonsiliasi saat halaman dimuat.

**Terlaksana di Fase 3.** Tabel `consents` append-only: memberi/menolak/memberi-lagi adalah baris
baru, mencabut mengisi `revoked_at` (tidak pernah `DELETE`). `policy_version` datang dari config
server (`POLICY_VERSION`, baku `v0-draft` — OQ-12), bukan dari klien. Onboarding langkah 4 memanggil
`POST /consents` saat pengguna memutuskan; penolakan tercatat dan **tidak** menghalangi alur. Keadaan
"terbaru" ditentukan oleh `id` ULID (urutan total), bukan stempel waktu yang bisa seri.

---

## 4. Lokasi — janji yang mengikat kode

Onboarding langkah 4 menjanjikan empat hal kepada pengguna:

> · Berbagi lokasi bersifat opsional.
> · SNOUTY tetap bisa digunakan tanpa lokasi.
> · **Data wilayah dipakai untuk analisis kebutuhan pasar, bukan untuk menentukan rekomendasi.**
> · Tingkat detail cukup di level kota/kabupaten.

Butir ketiga bukan sekadar kalimat pemasaran; ia mengikat arsitektur. Maka:

- Koordinat dari browser **segera** diringkas menjadi kota/kabupaten dan koordinat mentahnya dibuang.
  Yang disimpan hanya nama wilayah.
- Sejak P40-52 (keputusan pemilik 2026-12-10) janji itu berjalan: browser membulatkan titiknya
  0,01° (±1 km) sebelum mengirim, hanya pada dua permintaan yang mencatat konsultasi; server memeriksa
  bahwa izin lokasi pemilik percakapan memang tercatat dan belum dicabut, lalu menyimpan kota/kabupaten
  dan titik yang dibulatkan 0,1°. Tanpa izin, wilayah tetap dari alamat IP, dengan nama kecamatan
  dinaikkan ke kota/kabupatennya. Daftar kota/kabupaten: GeoNames, CC BY 4.0.
- Modul `recommendation` dan `engineering` **tidak punya akses** ke data lokasi. Bukan karena
  disepakati begitu, tetapi karena lokasi tidak ada di dalam `RequirementState`, dan aturan dependensi
  di `ARCHITECTURE.md` §7 melarang keduanya menyentuh `market-intelligence`.
- Jadi janji "bukan untuk menentukan rekomendasi" ditegakkan oleh ketiadaan jalur data, bukan oleh
  disiplin. Ini satu-satunya cara janji semacam itu bertahan setelah enam bulan perubahan kode.

---

## 5. Data yang dikirim ke penyedia LLM

Jalur paparan terbesar di sistem, dan perlu perlakuan berbeda per sumber.

| Jalur                    | Yang dikirim                                                 | Pembatasan                                                          |
| ------------------------ | ------------------------------------------------------------ | ------------------------------------------------------------------- |
| Chat pelanggan           | pesan pengguna + requirement state                           | wajar dan diperlukan; dasar hukum: pelaksanaan layanan yang diminta |
| Judul percakapan         | pesan pertama                                                | sama                                                                |
| Prosa rekomendasi        | **hanya nilai terstruktur hasil hitungan** — bukan transkrip | paparan minimum                                                     |
| Analisis email (Fase 11) | isi email pihak ketiga                                       | **paling sensitif** — lihat di bawah                                |

**Email memerlukan redaksi sebelum Fase 11.** Pengirim email ke `sales@pralon.com` tidak pernah
menyetujui isinya diproses model pihak ketiga, dan email bisnis rutin memuat nama, nomor telepon,
alamat, bahkan nilai proyek. Rencananya:

1. Redaksi bertahap sebelum dikirim ke model: nomor telepon, alamat lengkap, NPWP, nomor rekening, dan
   tanda tangan diganti token (`[TELEPON]`, `[ALAMAT]`).
2. Yang dikirim adalah isi yang sudah diredaksi; teks asli tetap di MySQL untuk ditinjau manusia.
3. Nilai asli dipulihkan hanya saat ditampilkan ke peninjau internal yang berwenang.

**Produksi 2026-10-14:** model berjalan lokal di server SNOUTY (Ollama — `qwen3.5:4b`/`9b`, `bge-m3`),
jadi tidak ada data percakapan yang dikirim ke penyedia luar dan perjanjian pemrosesan data dengan
penyedia LLM belum diperlukan. Begitu `OPENROUTER_BASE_URL` diarahkan ke penyedia berbayar, tabel di atas
berlaku penuh dan perjanjian itu wajib lebih dulu.

Ketentuan umum untuk semua jalur: minta penyedia mematikan retensi dan pelatihan bila tersedia,
catat model dan endpoint yang dipakai di `llm_calls`, dan **jangan pernah** mengirim password hash,
token, atau isi berkas unggahan.

### Kalimat yang tidak bisa dijawab (P41-01)

Sampai 2026-12-10 aturannya: isi pertanyaan pengguna tidak pernah dicatat di luar percakapannya
sendiri. Pemilik mengubah aturan itu pada 2026-12-11, dengan batas yang mengikat kode. Alasannya: tim
perlu tahu topik apa yang paling sering gagal dijawab, dan itu tidak terbaca dari angka saja.

Bila sebuah giliran berakhir tanpa jawaban — tidak ada fakta bersumber, produknya tidak ada di katalog,
kolom katalognya kosong, pertanyaan perusahaan yang belum punya sumber, maksud yang tidak terbaca, di
luar topik, kasus yang diserahkan ke tim teknis, atau giliran yang kehabisan waktu — kalimat pengguna
di giliran itu disimpan di tabel `unanswered_sentences`. Yang disimpan dan yang tidak:

| Disimpan                                              | Tidak pernah disimpan                                    |
| ----------------------------------------------------- | -------------------------------------------------------- |
| kalimatnya, setelah kontak diredaksi (≤ 500 karakter) | id pengguna, id tamu, id percakapan, id pesan            |
| jalur tempat giliran itu berakhir                     | alamat IP, lokasi, perangkat                             |
| label maksud dan topik yang dikenali                  | jam kejadian — hanya **hari**-nya                        |
| hari kejadian, dan hari kelompoknya ditandai selesai  | catatan proyek atau pesan lain dari percakapan yang sama |

Empat hal yang menjaganya tetap tanpa identitas:

1. **Tidak ada jalan balik ke orangnya.** Tabelnya tidak punya kolom yang menunjuk pengguna atau
   percakapan, dan id barisnya dibuat dari awal hari, bukan dari saat pesan dikirim — jadi baris ini
   tidak bisa dicocokkan dengan pesan di percakapan seseorang lewat waktunya.
2. **Kontak diredaksi sebelum disimpan, dan sekali lagi saat ditampilkan.** Nomor telepon, alamat
   email, nama akun, tautan pesan singkat, dan deret angka panjang diganti penanda (`[TELEPON]`,
   `[EMAIL]`, `[AKUN]`, `[NOMOR]`). Yang dipakai pengenal nilai — bukan tebakan atas isi pertanyaan.
3. **Sembilan puluh hari, lalu dihapus.** Penghapusannya berjalan otomatis; konfigurasi
   (`UNANSWERED_RETENTION_DAYS`) hanya bisa memendekkan masa itu, tidak memanjangkannya.
4. **Tidak pernah masuk log.** Log tidak punya masa simpan yang bisa dijanjikan.

Batas yang jujur: redaksi tidak mengenali nama orang atau alamat yang ditulis sebagai kalimat biasa
("rumah saya di sebelah masjid …"). Karena itu redaksi hanya lapis kedua; lapis pertamanya adalah baris
yang berdiri sendiri tanpa identitas dan umurnya yang pendek.

Yang melihat: `admin` dan `domain_expert`, di layar back-office "Pertanyaan tak terjawab". Kalimat
dikelompokkan menurut kemiripan makna dengan penyandi teks yang sama dengan pemahaman pesan — berjalan
di server sendiri, tanpa model generatif dan tanpa penyedia luar. Pertanyaan harga dan penawaran,
pertanyaan tentang merek lain, dan giliran yang gagal karena layanan sedang tidak terjangkau **tidak**
dicatat: yang pertama dan kedua jawabannya sudah ditetapkan kebijakan, yang ketiga bukan kekurangan
pengetahuan.

### Penilaian jawaban (P42-48)

Jempol menyimpan id balasan, nilai, dan satu dari empat alasan; isi percakapan tidak disalin. Layar
"Penilaian jawaban" memperlihatkan pertanyaan dan jawaban yang dinilai kurang membantu kepada `admin`
dan `domain_expert`: kontak diredaksi, nama penanya dan tautan ke percakapannya tidak ada. Percakapan
yang dihapus pemiliknya langsung hilang dari layar itu.

---

## 6. Retensi

Usulan (OQ-13); semuanya konfigurasi, bukan literal.

| Data                      | Retensi                   | Setelah itu                                     |
| ------------------------- | ------------------------- | ----------------------------------------------- |
| Percakapan tamu           | 90 hari                   | dianonimkan menjadi agregat market intelligence |
| Percakapan terdaftar      | sampai pengguna menghapus | dihapus atas permintaan                         |
| Denah yang diunggah       | 180 hari                  | dihapus                                         |
| Laporan yang dibangkitkan | 12 bulan                  | dihapus; metadata disimpan                      |
| Email + analisisnya       | 24 bulan                  | dianonimkan                                     |
| Agregat market            | tanpa batas               | sudah anonim sejak awal                         |
| Kalimat tak terjawab      | 90 hari (batas atas)      | dihapus; tidak ada agregat yang disimpan        |
| Log aplikasi              | 30 hari                   | dirotasi                                        |
| Audit log                 | 24 bulan                  | disimpan demi kepatuhan                         |
| `llm_calls`               | 12 bulan                  | hanya metadata biaya, tanpa isi prompt          |

Baris terakhir disengaja: pelacakan biaya tidak memerlukan isi prompt, jadi isi prompt tidak disimpan
di sana. Menyimpan apa yang tidak diperlukan adalah risiko tanpa imbalan.

---

## 7. Anonimisasi untuk market intelligence

Market intelligence bekerja pada agregat, bukan individu. Event yang keluar dari konteks percakapan
kehilangan identitasnya:

```ts
// yang keluar dari conversation ke market
{
  region: 'Bekasi',              // kota/kabupaten, bukan alamat
  buildingType: 'rumah_tinggal',
  outletCount: 8,
  productInterest: ['pvc_aw_1', 'pvc_aw_34'],
  quotationIntent: false,
  occurredAt: '2026-09-30'
}
// tidak ada: userId, guestSessionId, conversationId, nama, email, teks bebas
```

Dua pengaman tambahan: agregat hanya dipublikasikan bila ukuran kelompok ≥ 5 (mencegah identifikasi
ulang di kota kecil), dan pekerjaan agregasi berjalan asinkron sehingga tidak pernah memperlambat
chat (SPEC §15).

---

## 8. Hak subjek data

| Hak (UU PDP)              | Implementasi                                                            | Fase |
| ------------------------- | ----------------------------------------------------------------------- | ---- |
| Akses                     | `GET /me/data-export` → JSON berisi akun, percakapan, snapshot, laporan | 3    |
| Perbaikan                 | edit profil; kebutuhan bisa diedit kapan saja di panel kanan            | 3    |
| Penghapusan               | `DELETE /me` → soft delete lalu penghapusan permanen dalam 30 hari      | 3    |
| Penarikan persetujuan     | pengaturan; `revoked_at` diisi                                          | 3    |
| Keberatan atas pemrosesan | menonaktifkan penyimpanan analitik                                      | 3    |
| Portabilitas              | ekspor JSON di atas                                                     | 3    |

Tamu berada di posisi khusus: tanpa akun, permintaan penghapusan hanya bisa dipenuhi selama cookie
sesinya masih ada. Ini disebutkan jujur di kebijakan privasi, bukan disembunyikan.

Penghapusan tidak menghapus agregat yang sudah anonim — data itu bukan lagi data pribadi. Batas ini
juga dinyatakan di kebijakan.

Hal yang sama berlaku untuk kalimat tak terjawab (§5): barisnya tidak menunjuk siapa pun, jadi ia tidak
ikut di ekspor data dan tidak bisa dicari untuk dihapus atas permintaan satu orang — ia hilang sendiri
paling lama sembilan puluh hari setelah ditulis.

---

## 9. Kontrol keamanan yang menopang privasi

| Kontrol          |                                                                        |
| ---------------- | ---------------------------------------------------------------------- |
| Enkripsi transit | TLS di Nginx                                                           |
| Enkripsi at-rest | tanggung jawab host MySQL — perlu dikonfirmasi bersama backup (OQ)     |
| Kontrol akses    | laporan hanya pemilik + peran berwenang; setiap tulis internal diaudit |
| Log              | tidak pernah memuat data pribadi maupun secret                         |
| Unggahan         | disimpan di luar web root, nama dibangkitkan, MIME & ukuran dibatasi   |
| Minimalisasi     | lokasi hanya level kota; `llm_calls` tanpa isi prompt                  |

---

## 10. Pemberitahuan insiden

UU PDP mewajibkan pemberitahuan kepada subjek data dan otoritas dalam **3×24 jam** sejak kebocoran
diketahui. Prasyarat teknis yang harus sudah ada sebelum produksi:

1. Audit log cukup lengkap untuk menentukan data siapa yang terdampak.
2. Jalur eskalasi yang jelas dan pemilik yang ditunjuk.
3. Kemampuan mengirim pemberitahuan massal kepada pengguna terdaftar.

Status 2026-10-14: runbook ada di `docs/INCIDENT.md` (bendung, amankan bukti, cakupan, pemulihan dari
cadangan harian yang diuji). Masih kurang: (1) `audit_logs` belum mencatat tindakan pengguna cukup
lengkap; (2) penanggung jawab dan pejabat PDP belum ditunjuk (`INCIDENT.md` §0); (3) pemberitahuan massal
belum ada — email pengguna terdaftar tersedia di `users`, tamu tidak punya kontak.

---

## 11. Yang masih terbuka

|       | Pertanyaan                                                                          |
| ----- | ----------------------------------------------------------------------------------- |
| OQ-12 | naskah kebijakan privasi & ketentuan layanan, beserta label versinya                |
| OQ-13 | konfirmasi periode retensi di atas                                                  |
| —     | apakah MySQL di `192.168.1.136` terenkripsi at-rest, dan siapa yang memegang backup |
| —     | perjanjian pemrosesan data dengan OpenRouter dan penyedia model di belakangnya      |
| —     | siapa Pejabat Pelindungan Data (DPO) untuk Pralon, bila ditunjuk                    |

Sampai OQ-12 terjawab, halaman `/privasi` dan `/ketentuan` berisi teks placeholder dan versi
kebijakan tercatat sebagai `v0-draft` di setiap baris consent — sehingga saat naskah asli terbit,
terlihat jelas siapa yang menyetujui versi mana.
