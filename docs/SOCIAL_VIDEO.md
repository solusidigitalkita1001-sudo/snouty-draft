# SNOUTY — Pustaka Video Instagram Pralon

Fase 41 · P41-02 · Dibuat 2026-12-11 · **Dibangun, akun belum disambungkan**

SNOUTY menyarankan video milik Pralon sendiri — pengenalan produk, cara pemasangan, pemakaian —
dari akun Instagram resmi Pralon. Dokumen ini menjelaskan dari mana videonya datang, bagaimana ia
disimpan dan diperiksa, dan apa yang perlu dilakukan tim media sosial supaya akunnya tersambung.

Keputusan pemilik yang membentuk dokumen ini (2026-12-11): daftar video **ditarik otomatis dari akun
Instagram Pralon lewat API resmi Instagram untuk pemilik akun**. Tidak ada scraping, tidak ada
layanan pihak ketiga, tidak ada akun selain milik Pralon.

---

## 1. Tiga aturan yang membentuk modul ini

**Tidak ada video yang sampai ke pengguna sebelum disetujui orang.** Video yang ditarik masuk
sebagai _menunggu diperiksa_. Hanya yang disetujui di layar back-office "Video" yang keluar lewat
port `VideoLibrary` — satu-satunya pintu modul lain ke pustaka ini.

**Saran mesin hanyalah saran.** Tag (keluarga produk dan topik) disarankan dari kemiripan makna
keterangan video. Saran itu tampil terpilih di layar pemeriksaan dan tidak pernah dibaca jalur
rekomendasi; yang menjadikannya tag adalah tombol setujui.

**Keterangan video adalah teks luar yang tidak tepercaya.** Ia disimpan dan ditampilkan sebagai
data. Satu-satunya model yang pernah menerimanya adalah penyandi teks (teks → vektor); ia tidak
disisipkan ke prompt mana pun, jadi kalimat perintah di dalam keterangan tidak punya siapa pun untuk
diperintah (`SECURITY.md` §6).

---

## 2. Yang diverifikasi dari dokumentasi resmi Meta (2026-12-11)

Dibaca dari dokumentasi pengembang Meta pada tanggal di atas, bukan dari ingatan. **Belum ada satu
pun panggilan ke API yang sebenarnya** — token belum ada — jadi semua di bawah ini adalah apa yang
tertulis, belum apa yang teramati.

| Hal                 | Yang tertulis                                                                                                                                                                                                                                                                         | Sumber  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Syarat akun         | Akun Instagram **profesional** (bisnis atau kreator). Aplikasi yang hanya melayani akun milik sendiri cukup _Standard Access_ — tanpa App Review.                                                                                                                                     | [1]     |
| Dua jalur masuk     | _Instagram Login_: host `graph.instagram.com`, izin `instagram_business_basic`, tidak butuh Halaman Facebook. _Facebook Login_: host `graph.facebook.com`, izin `instagram_basic` + `pages_show_list` (atau `pages_read_engagement`), akun **harus** terhubung ke Halaman Facebook.   | [1][2]  |
| Daftar media        | `GET /{ig-user-id}/media`. Paling banyak 10.000 media terbaru; story tidak termasuk.                                                                                                                                                                                                  | [3]     |
| Field media         | `id`, `caption`, `media_type` (`IMAGE` \| `VIDEO` \| `CAROUSEL_ALBUM`), `media_product_type` (`AD` \| `FEED` \| `STORY` \| `REELS`), `permalink` ("Permanent URL to the media"), `thumbnail_url` (hanya untuk `VIDEO`), `timestamp` (ISO 8601 UTC, contoh `2019-09-26T22:36:43+0000`) | [4]     |
| Catatan field       | Halaman rujukan menandai **`caption` dan `media_product_type` "Available for Instagram API with Facebook Login only"**. `media_url` bisa tidak dikirim (audio berlisensi) — kita memang tidak memintanya.                                                                             | [4]     |
| Memilih field       | Parameter `fields` umum Graph API; halaman berikutnya lewat `paging.cursors.after` selama `paging.next` ada; kursor tidak boleh disimpan.                                                                                                                                             | [5][6]  |
| Umur token          | Instagram Login: token dari dasbor aplikasi berumur **60 hari**, bisa diperpanjang (`GET /refresh_access_token`, `grant_type=ig_refresh_token`) bila sudah berumur ≥ 24 jam dan belum kedaluwarsa; yang kedaluwarsa tidak bisa diperpanjang.                                          | [7][8]  |
|                     | Facebook Login: token pengguna berumur panjang ±60 hari; **token pengguna sistem** di Business Manager bisa dibuat **tidak pernah kedaluwarsa**.                                                                                                                                      | [9][10] |
| Batas laju          | Panggilan per 24 jam = 4.800 × jumlah impresi akun. Satu penarikan kita beberapa panggilan saja.                                                                                                                                                                                      | [1]     |
| Galat               | `{ "error": { "message", "type", "code", … } }`. Kode 190 = token kedaluwarsa/tidak sah; 10 dan 200–299 = izin; 4, 17, 341 = batas laju; 1, 2 = gangguan sementara.                                                                                                                   | [11]    |
| Alamat gambar (CDN) | "The CDN URL is privacy-aware and will not return the media when the content has been deleted or has expired." Dokumentasi **tidak menjanjikan** alamat sampul berumur panjang.                                                                                                       | [1]     |

Sumber:

1. https://developers.facebook.com/docs/instagram-platform/overview
2. https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/get-started
3. https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media
4. https://developers.facebook.com/docs/instagram-platform/reference/instagram-media
5. https://developers.facebook.com/docs/graph-api/overview
6. https://developers.facebook.com/docs/graph-api/results
7. https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/get-started
8. https://developers.facebook.com/docs/instagram-platform/reference/refresh_access_token
9. https://developers.facebook.com/docs/facebook-login/guides/access-tokens/get-long-lived
10. https://developers.facebook.com/docs/business-management-apis/system-users/install-apps-and-generate-tokens
11. https://developers.facebook.com/docs/graph-api/guides/error-handling

### Yang belum bisa dipastikan

- **Apakah jalur Instagram Login benar-benar tidak mengirim `caption`.** Halaman rujukan
  mengatakannya; contoh di halaman lain memakai host `graph.instagram.com`. Tanpa keterangan, saran
  tag tidak punya bahan. Karena itu jalur baku kita **Facebook Login**, dan kodenya menerima
  keterangan yang kosong apa adanya.
- **Token jenis apa yang diterima `/{ig-user-id}/media` di jalur Facebook Login.** Halaman rujukan
  hanya menyebut token _User_; token pengguna sistem disebut di halaman field media. Dipastikan saat
  token pertama dicoba.
- **Host CDN sampul.** Dokumentasi tidak menyebutnya. Kode hanya mengunduh dari `*.cdninstagram.com`
  dan `*.fbcdn.net`; bila ternyata host lain, sampul tampil sebagai petak polos dan daftarnya perlu
  ditambah.
- **Versi API.** Contoh dokumentasi memakai `v27.0`; itu yang menjadi nilai baku.

---

## 3. Alur

```
jadwal (tiap 6 jam) / tombol "Tarik sekarang" (admin)
        │
        ▼
  tarik daftar media akun  ──►  hanya VIDEO (reel dan video feed)
        │                         foto, carousel, story, iklan dilewati
        ▼
  simpan per id media (idempoten)  ──►  baru: MENUNGGU DIPERIKSA, tanpa tag
        │                                lama: keterangan/tautan/sampul diperbarui,
        │                                      status dan tag TIDAK disentuh
        ▼
  di latar: salin sampul ke penyimpanan sendiri, hitung saran tag
        │
        ▼
  layar back-office "Video": orang memeriksa tag, menyetujui atau menyembunyikan
        │
        ▼
  VideoLibrary.approved()  ──►  dibaca modul yang menyarankan video ke pengguna
```

Rinciannya:

- **Idempoten.** Kuncinya id media Instagram (`source_id`, unik). Ditarik dua kali menghasilkan
  baris yang sama.
- **Keterangan yang disunting di Instagram** memperbarui keterangan di sini. Untuk video yang masih
  menunggu, sarannya dihitung ulang; untuk video yang sudah disetujui atau disembunyikan, tag dan
  statusnya tetap.
- **Video yang dihapus dari Instagram** ditandai (`gone_at`) saat sebuah tarikan _lengkap_ tidak
  lagi menemukannya, dan sejak itu tidak keluar dari `approved()`. Tarikan yang terpotong, atau
  jawaban tanpa satu media pun, tidak dipakai untuk menyimpulkan itu.
- **Carousel dilewati seluruhnya**, juga yang berisi video: tautannya membuka album, bukan videonya.
- **Tanpa token** tidak ada yang ditarik. Itu dicatat sekali di log, dan aplikasi berjalan seperti
  biasa.
- **Kegagalan terlihat.** Setiap penarikan dicatat (`social_video_syncs`); layar menampilkan sebab
  kegagalan terakhir dalam kalimat biasa — terutama "sambungan perlu diperbarui" saat tokennya
  kedaluwarsa.

Penjadwalnya memakai pola yang sudah ada untuk pekerjaan berkala di API (pembersihan lampiran):
satu pengatur waktu di siklus hidup modul. Tidak lewat antrean worker — worker sengaja tidak memegang
database maupun penyandi teks — dan pekerjaannya aman dijalankan dua kali.

---

## 4. Penyimpanan (migration 0039)

`social_videos` — satu baris per video.

| Kolom                                                    | Isi                                                        | Ditulis oleh |
| -------------------------------------------------------- | ---------------------------------------------------------- | ------------ |
| `id`                                                     | ULID                                                       | penarikan    |
| `source_id`                                              | id media Instagram, **unik**                               | penarikan    |
| `permalink`, `caption`                                   | tautan tetap ke Instagram; keterangan (teks luar)          | penarikan    |
| `thumbnail_url`                                          | alamat sampul di CDN — hanya dipakai server untuk menyalin | penarikan    |
| `thumbnail_mime`                                         | jenis berkas salinan sampul; kosong = belum disalin        | latar        |
| `media_kind`                                             | `reel` \| `video`                                          | penarikan    |
| `published_at`                                           | waktu terbit (UTC)                                         | penarikan    |
| `gone_at`                                                | terisi bila sudah tidak ada di Instagram                   | penarikan    |
| `suggested_families`, `suggested_topics`, `suggested_at` | saran mesin; tidak pernah dibaca jalur rekomendasi         | latar        |
| `status`                                                 | `pending` \| `approved` \| `hidden`                        | **orang**    |
| `families`, `topics`                                     | tag yang dikonfirmasi (JSON)                               | **orang**    |
| `reviewed_by`, `reviewed_at`                             | siapa dan kapan                                            | **orang**    |

`social_video_syncs` — satu baris per penarikan: waktu, hasil (`ok` \| `failed`), sebab stabil bila
gagal (`auth`, `rate_limited`, `unavailable`, `invalid_response`), jumlah yang ditarik dan yang baru.
Tidak pernah memuat pesan galat mentah atau token.

**Keluarga produk** memakai kosakata katalog yang sedang dipakai (`products.family`, lewat use case
`product-catalog`) — tidak ada daftar keluarga di modul ini, dan keluarga yang tidak ada di katalog
ditolak saat disimpan. **Topik** adalah tiga nilai tetap: `product`, `installation`, `usage`.

---

## 5. Gambar sampul

Kebijakan konten situs hanya mengizinkan gambar dari origin sendiri (`img-src 'self'`), dan alamat
sampul dari Instagram tidak dijanjikan berumur panjang. Jadi sampul **disalin sekali** ke
`STORAGE_PATH/social-video/<id>` dan disajikan lewat `GET /api/v1/videos/:id/thumbnail`.

- Server hanya mengunduh lewat HTTPS dari host CDN Meta, tanpa mengikuti pengalihan, paling besar
  3 MB, dan hanya menyimpan berkas yang byte awalnya JPEG, PNG, atau WebP.
- Alamat CDN tidak pernah dikirim ke browser; browser staf dan pengguna tidak pernah menghubungi
  Instagram hanya karena membuka daftar.
- Tanpa salinan (belum sempat, gagal, atau `STORAGE_PATH` kosong) layar menampilkan petak polos.
- Endpoint sampul tidak memakai guard: isinya satu bingkai dari video yang Pralon unggah ke akun
  publiknya sendiri, dan `<img>` tidak bisa membawa header otorisasi.

---

## 6. Menyambungkan akun

### Variabel lingkungan (semuanya opsional)

| Variabel                 | Isi                                                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `INSTAGRAM_ACCESS_TOKEN` | token akses dari Meta. **Rahasia** — hanya di berkas env server                                                                       |
| `INSTAGRAM_ACCOUNT_ID`   | id akun Instagram profesional (angka), bukan nama pengguna                                                                            |
| `INSTAGRAM_API_BASE_URL` | baku `https://graph.facebook.com/v27.0`; jalur Instagram Login: `https://graph.instagram.com/v27.0`. Hanya dua host itu yang diterima |

Tanpa token **dan** id akun, penarikan dilewati.

### Yang perlu dilakukan tim media sosial Pralon

Jalur yang disarankan (Facebook Login dengan token pengguna sistem, karena tokennya bisa dibuat
tidak kedaluwarsa dan keterangan video dijamin ikut):

1. Pastikan akun Instagram Pralon berjenis **profesional** (bisnis), dan sudah **terhubung ke
   Halaman Facebook Pralon**.
2. Pastikan Halaman Facebook dan akun Instagram itu ada di **Meta Business (Business Manager) milik
   Pralon**, dan orang yang mengerjakan langkah ini adalah admin di sana.
3. Di developers.facebook.com, buat satu **aplikasi** berjenis Business atas nama Business Manager
   Pralon. Aplikasi ini tidak perlu dipublikasikan atau ditinjau Meta: ia hanya membaca akun Pralon
   sendiri.
4. Di pengaturan Business Manager, buat satu **pengguna sistem** (_system user_), beri ia akses ke
   Halaman Facebook dan akun Instagram Pralon, lalu buat **token** untuk aplikasi tadi dengan izin
   `instagram_basic` dan `pages_show_list` (tambahkan `pages_read_engagement` dan
   `business_management` bila diminta). Pilih masa berlaku **tidak kedaluwarsa**.
5. Serahkan **token** itu kepada pengelola server SNOUTY lewat jalur yang aman (bukan grup chat,
   bukan email biasa). Token ini setara kata sandi baca untuk akun tersebut.

Dokumentasi Meta menyebut token pengguna sistem bisa dibuat dari antarmuka Business Manager tetapi
tidak merinci nama menunya; langkah 4 ditulis dari susunan menu yang lazim dan bisa sedikit berbeda.

Pengelola server lalu mencari **id akun Instagram** dengan token itu (sekali saja, cara yang
didokumentasikan Meta [2]): `GET /me/accounts` untuk id Halaman, lalu
`GET /{id-halaman}?fields=instagram_business_account`. Angka di `instagram_business_account.id`
itulah `INSTAGRAM_ACCOUNT_ID`.

Setelah keduanya diisi di server dan aplikasi dijalankan ulang, video pertama muncul di layar
"Video" dalam beberapa menit, dan admin bisa menekan "Tarik sekarang".

Bila Pralon tidak memakai Business Manager, jalur Instagram Login juga didukung (token 60 hari dari
dasbor aplikasi, harus diperpanjang sebelum habis) — lihat keterbatasannya di §2 dan §8.

---

## 7. Saran tag

Keterangan video (600 karakter pertama) disandikan menjadi vektor dengan penyandi teks yang sama
dengan pemahaman pertanyaan, lalu dibandingkan dengan:

- **contoh keterangan per topik** di `data/social-video/topics.json` — data, bukan daftar kata di
  kode. Berkas itu juga memuat contoh _bukan tentang produk_ (ucapan hari raya, kuis, acara): bila
  itulah yang paling mirip, video tidak diberi saran apa pun;
- **teks keluarga produk** yang disusun dari katalog: nama keluarga dan kategori resminya.

Topik atau keluarga disarankan bila kemiripannya melewati ambang dan tidak tertinggal jauh dari yang
teratas; ambangnya ada di berkas data yang sama. Menambah contoh mengubah saran tanpa mengubah kode.

**Seberapa baik?** Diukur 2026-12-11 dengan penyandi lokal terhadap 14 keterangan **buatan sendiri**
(bukan keterangan Pralon yang sebenarnya — akunnya belum tersambung). Dari 10 keterangan tentang
produk, topik yang diharapkan ikut disarankan pada 10 dan menjadi yang teratas pada 9; keempat
keterangan bukan-produk tidak diberi saran apa pun. Keluarga produk tepat pada 11 dari 14, kosong
padahal ada pada 1, berlebih pada 1 (yang benar ikut, ditambah dua keluarga lain), dan keliru pada
1: keterangan yang hanya menyebut "pipa PVC" secara umum mendapat tiga keluarga PVC sekaligus.
Angka ini belum berarti apa pun untuk keterangan asli. Setelah akun tersambung, bandingkan saran
dengan keputusan orang pada 50 video pertama, lalu tambah contoh.

Tanpa penyandi teks, video tetap masuk antrean tanpa saran.

---

## 8. Yang belum ada

- **Perpanjangan token otomatis** untuk jalur Instagram Login. Token 60 hari yang habis menghentikan
  penarikan; layar mengatakannya, tetapi yang memperbarui masih orang.
- **Pemeriksaan sekaligus banyak.** Setiap video diputuskan satu per satu.
- **Carousel berisi video** dan **story** tidak ditarik.
- **Desain layar.** Layar "Video" memakai kartu dan keping back-office yang sudah ada; belum ada
  rancangan khusus untuknya.

---

## 9. Endpoint

| Endpoint                           | Peran                    | Guna                                           |
| ---------------------------------- | ------------------------ | ---------------------------------------------- |
| `GET /internal/videos?status=`     | `admin`, `catalog_admin` | antrean per status, jumlah, keluarga katalog   |
| `POST /internal/videos/:id/review` | `admin`, `catalog_admin` | status + tag; masuk jejak audit `video.review` |
| `POST /internal/videos/sync`       | `admin`                  | tarik sekarang; masuk jejak audit `video.sync` |
| `GET /videos/:id/thumbnail`        | — (publik)               | salinan sampul                                 |

Menyetujui tanpa satu tag pun ditolak (`untagged`); keluarga di luar katalog ditolak
(`unknown_family`).
