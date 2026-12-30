# Deploy SNOUTY ke server (ai.pralon.co.id)

2026-10-06 · Target: server `192.168.1.10` (Ubuntu + Docker + Nginx), domain `ai.pralon.co.id`
sudah mengarah ke server. Paket deploy ada di repo: `Dockerfile` (target api/web/worker),
`deploy/docker-compose.prod.yml`, `deploy/env.production.example`, `deploy/nginx/ai.pralon.co.id.conf`,
`deploy/deploy.sh`. Prinsipnya mengikuti `docs/INFRASTRUCTURE.md` §11: **migration adalah langkah
terpisah**, tidak pernah otomatis saat release.

Proyek lama di `/var/www/html/project/beta/snouty` **tidak dihapus** — hanya dipindahkan/dimatikan,
supaya bisa kembali bila deploy baru bermasalah.

## 0. Yang harus disiapkan pemilik (sekali)

| Hal                 | Keputusan / nilai                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model bahasa        | Kunci OpenRouter **baru** (yang lama bocor, revoke) **atau** Ollama di server (CPU: 30–70 s per giliran rumah). Tanpa keduanya, jalur rumah tinggal menjawab "model tidak tersedia"; irigasi/kolam/transfer/drainase tetap jalan (tanpa model). **Akun OpenRouter harus punya kredit**: dibaca 2026-10-06 akun proyek lama bersaldo 0, kunci berbatas harian 0, dan slug `:free` yang dipakai sudah dihapus OpenRouter (model gratis tersisa hanya Nemotron, 50 permintaan/hari, 12–47 s per jawaban, keluaran bercampur "thinking" — tidak layak). **Keputusan pemilik 2026-10-06 malam: Ollama di server** (service `ollama`, profil compose `ollama`, model `qwen2.5:7b-instruct` seperti di lokal; `LLM_REPLY_TIMEOUT_MS=30000`, `LLM_CALL_TIMEOUT_MS=180000`). Cadangan env OpenRouter: `~/.env.production.bak-openrouter`. |
| Database            | Baku: MySQL milik SNOUTY di kontainer (volume di server). Pindah ke server bersama `192.168.1.136` hanya dengan persetujuan + backup (`docs/DATABASE.md` §4).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Katalog             | Katalog contoh **ditolak** di produksi. Impor `data/catalog/2026-10-06-erp/*.csv` lalu promosikan (langkah 6).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| TLS                 | `certbot --nginx` (Let's Encrypt) — port 80/443 harus terbuka dari internet.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Akses               | Password SSH yang pernah dikirim di chat: **ganti** setelah deploy. Untuk operasi lanjutan, pasang kunci publik operator di `~/.ssh/authorized_keys`, jangan bagikan password.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Kirim ke tim teknis | **Belum diisi sampai 2026-10-23, jadi belum ada email yang terkirim.** Tombolnya bekerja dan kasusnya masuk antrean, yang sejak P29-01 bisa dibuka dan dikerjakan di `/internal/handoff` — jadi kasus tidak hilang selama email belum jalan; worker sendiri berhenti di "pengiriman handoff belum dikonfigurasi". Yang dibutuhkan: `N8N_HANDOFF_WEBHOOK_URL`, `N8N_WEBHOOK_SECRET`, `TECH_HANDOFF_TARGET` di `.env.production` (contoh dan bentuk payload-nya ada di `deploy/env.production.example`) plus satu alur n8n yang memverifikasi `x-snouty-signature` lalu mengirim email. OQ-08.                                                                                                                                                                                                                                     |
| Harga di laporan    | `PRICING_ENABLED=false` (baku). Menyalakannya butuh sumber daftar harga resmi lebih dulu — OQ-04.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

## 1. Kenyataan server (dibaca 2026-10-06 malam)

- Ubuntu 22.04, 4 CPU, 15 GB RAM; Docker 29 + Compose v5; user `snouty` ada di grup `docker`
  tetapi **sudo butuh password** → seluruh deploy lewat Docker, tanpa menyentuh paket host.
- Nginx host nonaktif. Port 80/443 dipegang kontainer `snouty_nginx` proyek lama, yang **juga
  melayani `bagspace.pralon.co.id`** (aplikasi lain di server yang sama). Sertifikat Let's Encrypt
  ada di `/etc/letsencrypt` host; `certbot.timer` host memperbaruinya lewat webroot `/var/www/certbot`
  — dan **gagal untuk bagspace** (blok :80 lamanya me-redirect tantangan ACME; sertifikatnya
  kedaluwarsa 2026-09-20). Sertifikat ai.pralon.co.id berlaku sampai 2026-10-12.
- Proyek lama di `/var/www/html/project/beta/snouty` milik root: dibiarkan utuh; kontainernya hanya
  dihentikan saat cut-over. Repo baru di-clone ke `~/snouty`.
- Kunci OpenRouter dipakai dari `backend/.env` proyek lama (prefix berbeda dari kunci yang bocor).

## 2. Proyek lama

Tidak dihapus. `deploy/deploy.sh cutover` menghentikan `snouty_nginx` dan menyalakan nginx compose
(profil `edge`) yang memuat blok ai.pralon.co.id **dan** bagspace (ditambah lokasi ACME supaya
pembaruan sertifikat bagspace bisa berjalan lagi). Setelah ai.pralon.co.id terbukti jalan, kontainer
`snouty_backend`/`snouty_frontend`/`snouty_db`/`snouty_redis` dihentikan dengan `docker stop`; image
dan volume tetap ada. Rollback: `deploy/deploy.sh rollback-edge` lalu `docker start` kontainer lama.

## 3. Ambil kode

```bash
cd ~
git clone https://github.com/solusidigitalkita1001-sudo/snouty-draft.git snouty
cd snouty
git checkout phase-1/P1-01-catalog-foundation      # branch yang berisi seluruh pekerjaan Fase 14
```

## 4. Environment

```bash
cp deploy/env.production.example .env.production
# isi: DB_ROOT_PASSWORD, DB_PASSWORD (openssl rand -base64 24), JWT_*_SECRET (openssl rand -base64 48),
# OPENROUTER_* (atau Ollama), APP_URL. Jangan pernah commit .env.production.
chmod 600 .env.production
```

Ollama (pilihan yang dipakai, gratis — keputusan pemilik 2026-10-07): di `.env.production` set
`COMPOSE_PROFILES=ollama`, `OPENROUTER_BASE_URL=http://ollama:11434/v1`, `OPENROUTER_API_KEY=ollama`, dan
**satu model untuk ketiga tingkat** (`FAST`/`BALANCED`/`STRONG` di `model-routing.ts`): `qwen2.5:7b-instruct`.
Tarik sekali: `docker compose --env-file .env.production -f deploy/docker-compose.prod.yml exec ollama ollama pull qwen2.5:7b-instruct`
(4,7 GB ke volume `ollama-data`). RAM saat model dimuat ±5 GB; `OLLAMA_KEEP_ALIVE=10m` melepasnya setelah 10 menit menganggur (embedding tetap 24 jam).

Model EMBEDDING untuk pemahaman pertanyaan (P16-11, `docs/AI_BEHAVIOR.md` §4a): `bge-m3` (±1,2 GB, 567M
parameter; puluhan milidetik per kalimat di CPU, dan Ollama menjalankannya di runner terpisah dari 7B).
Tarik sekali: `docker compose --env-file .env.production -f deploy/docker-compose.prod.yml exec ollama ollama pull bge-m3`,
lalu `LLM_MODEL_EMBEDDING=bge-m3` di `.env.production`. Sejak P25-03 embedding dilayani service
`ollama-embed` (profil `ollama`, volume model yang sama, `cpus: 1.5`, `EMBEDDING_BASE_URL` diset di compose):
di Ollama yang sama dengan 7B, uji 20 pesan serentak 2026-10-19 mencatat tahap pemahaman sampai 73 s dan
pertanyaan pengetahuan yang semestinya tanpa model ikut timeout. Tanpa embedding API tetap jalan, tetapi setiap pesan
yang tidak terbaca parser nilai jatuh ke model generatif (40–170 s per klasifikasi). Contoh kalimat
dan kosakata ada di `data/understanding/` (ikut ke image). Vektor contoh di-cache di volume
`understanding-cache` (`UNDERSTANDING_CACHE_DIR`, compose): boot pertama menyandikan ±1.300 contoh —
di CPU server ±0,4 s per kalimat, **±8 menit**, dan selama itu pesan pertama menunggu (diukur
2026-10-08) — boot berikutnya hanya menyandikan contoh yang baru/berubah. Pastikan volume itu tidak
dihapus saat merilis.

Mengapa hanya satu model, bukan model kecil untuk tugas ringan: diuji 2026-10-07 di server (4 CPU, tanpa
GPU) — `qwen2.5:3b-instruct` hanya ±2× lebih cepat (prompt 43 vs 23 tok/s, jawaban 1,7 vs 0,9 tok/s), dan
karena Ollama melayani satu permintaan sekali waktu di CPU, tugas ringan (judul) yang berjalan bersamaan
dengan ekstraksi 7B tetap menunggu ekstraksi selesai (judul 3B terukur 99 s saat ekstraksi 95 s berjalan).
Tidak ada untungnya, RAM bertambah 2,5 GB; model 3B dihapus. Model lain yang tidak dipakai dihapus
(`ollama rm`). Percepatan nyata hanya dari GPU atau model berbayar (`docs/PHASE15_CHECKPOINT.md` §3).

Diet panggilan model (P16-10, 2026-10-07): tiga saklar env **baku nonaktif** dan sebaiknya tetap
nonaktif selama model berjalan di CPU — `LLM_CHAT_REPLY` (sapaan, pembuka, judul percakapan ditulis
model), `LLM_STRUCTURED_RETRY` (percobaan kedua bila JSON tidak valid), `LLM_SOLUTION_PROSE`
(headline/body solusi bangunan). Nyalakan (`=true`) hanya bila model cepat (GPU atau berbayar).
Ekstraksi kebutuhan juga dilewati otomatis bila kode sudah membaca ≥ 2 data inti dari teks.

Sejak P42-25 obrolan tidak memanggil model generatif sama sekali: `LLM_IN_CONVERSATION` baku nonaktif,
pemahaman datang dari contoh di `data/understanding`. Nyalakan hanya bila perangkat kerasnya sanggup.
Langkah `warm` (P42-37) menghitung contoh yang berubah sebelum wadah lama diganti, supaya pertanyaan
pertama setelah rilis tidak menunggu. Bila `deploy.sh` sendiri yang berubah, `git pull` dulu di server,
karena skrip yang sedang berjalan memakai isi lamanya.

### 4a2. Model lokal (2026-10-09)

Model generatif lokal: `qwen3.5:4b` dengan `LLM_REASONING_EFFORT=none` (tanpa itu qwen3.5 menulis
penalaran ±5 menit per kalimat di CPU ini). Terukur di server: ekstraksi 2,3 s, intent 0,8 s, paragraf
6 s. `qwen3.5:9b` ada di disk sebagai alternatif (±2× lebih lambat). Timeout: `LLM_CALL_TIMEOUT_MS=60000`,
`LLM_REPLY_TIMEOUT_MS=15000`.

Batas tunggu balasan dikembalikan ke 15 detik pada 2026-11-02 (keputusan pemilik): server sempat
berjalan dengan 60000, dan di mesin ini jalur prosa model tidak pernah selesai di bawah 16 detik —
jadi angka itu hanya menahan pengguna sampai satu menit untuk jawaban yang akhirnya teks tetap.
Klasifikasi maksud (±12 detik di beban penuh) masih selesai di dalam 15 detik.

### 4b. Model chat di penyedia hosted (2026-10-08)

qwen2.5 7B di CPU server (4 core, tanpa GPU) butuh 25–60 detik per panggilan, jadi model hampir
tidak dipakai untuk merangkai jawaban. Model hosted yang cepat memindahkan pemahaman dan perangkaian
ke model, sementara data produk, angka teknik, dan pagar tetap di kode. Embedding (bge-m3) tetap di
Ollama lokal.

Cara singkat: `deploy/use-openrouter.sh` di server — meminta key tanpa menampilkannya, memeriksanya ke
OpenRouter, menulis seluruh variabel di bawah (cadangan `.env.production.bak-*`), lalu release.
`deploy/use-openrouter.sh --local` mengembalikan ke model lokal. Manual, di `.env.production`:

```
OPENROUTER_BASE_URL=https://openrouter.ai/api/v1
OPENROUTER_API_KEY=<kunci dari openrouter.ai/keys>
LLM_MODEL_FAST=<id model, mis. google/gemma-4-31b-it:free>
LLM_MODEL_BALANCED=<id model>
LLM_MODEL_STRONG=<id model>
EMBEDDING_BASE_URL=http://ollama:11434/v1
LLM_CALL_TIMEOUT_MS=30000
LLM_REPLY_TIMEOUT_MS=8000
```

Lalu `deploy/deploy.sh release`. Model `:free` punya batas harian kecil dan datanya bisa dipakai
penyedia; untuk produksi pilih model berbayar murah. Saat penyedia menolak atau limit habis,
panggilan menjadi `LLM_UNAVAILABLE` dan jawaban kembali ke teks tetap — tidak ada yang jatuh.
Kembali ke lokal: kosongkan `OPENROUTER_API_KEY`, isi `OPENROUTER_BASE_URL=http://ollama:11434/v1`
dan model `qwen2.5:7b-instruct`.

## 5. Build, migration, nyalakan

```bash
chmod +x deploy/deploy.sh
deploy/deploy.sh build      # ±5–10 menit pertama kali (pnpm install + next build + Chromium)
deploy/deploy.sh migrate    # langkah sadar: menerapkan drizzle/0000…0017 ke MySQL SNOUTY
deploy/deploy.sh up
deploy/deploy.sh smoke      # ✓ API health, ✓ web 200, katalog aktif (masih kosong → langkah 6)
```

## 6. Impor dan promosikan katalog Pralon (sekali per versi katalog)

```bash
# impor: MySQL kontainer terbuka di 127.0.0.1:3316 → `docker run --network host` (compose v5 tidak
# punya flag itu). Skrip impor tidak butuh Redis.
set -a; . ./.env.production; set +a
docker run --rm --network host \
  -e DB_HOST=127.0.0.1 -e DB_PORT=3316 -e DB_DATABASE=snouty -e DB_USERNAME=root -e DB_PASSWORD="$DB_ROOT_PASSWORD" \
  -v "$PWD/data/catalog:/catalog" snouty-api:latest \
  node scripts/import-catalog-file.mjs /catalog/2026-10-06-erp/snouty_catalog_import_inch.csv \
       /catalog/2026-10-06-erp/snouty_catalog_import_mm_PENDING.csv \
       --label erp-2026-10-06 --source-document "Export ERP master_product_updated.xlsx (diunduh 2026-10-06)" \
       --exclude-rows-with-issues --excluded-out /catalog/excluded-prod.json

# promosi: butuh Redis (cache katalog dibuang) → di jaringan compose; skrip hanya menolak 192.168.1.136.

docker compose --env-file .env.production -f deploy/docker-compose.prod.yml run --rm --no-deps \
  -e DB_HOST=mysql -e DB_PORT=3306 -e DB_USERNAME=root -e DB_PASSWORD="$DB_ROOT_PASSWORD" \
  -e REDIS_URL=redis://redis:6379 api node scripts/promote-catalog-version.mjs erp-2026-10-06

deploy/deploy.sh smoke      # katalog aktif: label erp-2026-10-06, kind pralon
```

Promosi berikutnya lewat back-office (`/internal/catalog/versions/:id/promote`, peran `catalog_admin`).

## 7. Cut-over 80/443 (nginx di compose, TLS dari `/etc/letsencrypt` host)

```bash
deploy/deploy.sh cutover     # stop snouty_nginx lama → nginx compose (profil edge) → nginx -t → cek kedua domain
curl -I https://ai.pralon.co.id/health
curl -I https://bagspace.pralon.co.id/
docker stop snouty_backend snouty_frontend snouty_db snouty_redis   # proyek lama, setelah yakin
```

Varian nginx host (`deploy/nginx/ai.pralon.co.id.conf`) tetap tersedia bila suatu saat nginx host dipakai.

### 7a. Sertifikat TLS kedua domain (dibaca 2026-11-04)

`/etc/letsencrypt` dan `/var/www/certbot` terpasang **read-only** di kontainer nginx; certbot ada di
host dengan timer dua kali sehari. Pembaruan `bagspace.pralon.co.id` gagal berbulan-bulan dan
sertifikatnya kedaluwarsa 20 September 2026 karena lineage-nya memakai `authenticator = standalone`,
sedangkan port 80 dipegang nginx. Diterbitkan ulang lewat webroot (berlaku sampai 2 Februari 2027):

```bash
docker run --rm -v /etc/letsencrypt:/etc/letsencrypt -v /var/lib/letsencrypt:/var/lib/letsencrypt \
  -v /var/www/certbot:/var/www/certbot certbot/certbot certonly --webroot -w /var/www/certbot \
  -d bagspace.pralon.co.id --cert-name bagspace.pralon.co.id --non-interactive --agree-tos
docker restart snouty-nginx-1        # reload saja TIDAK cukup: nginx tetap memegang berkas lama
```

Kedua lineage (`ai.pralon.co.id`, `bagspace.pralon.co.id`) kini `authenticator = webroot`, jadi
timer host memperbaruinya sendiri. Dua hal yang perlu diingat:

- **`certbot renew --dry-run` selalu gagal di server ini** (`Connection reset by peer`): endpoint
  staging Let's Encrypt tidak bisa dihubungi dari jaringan itu, sementara endpoint produksi 200.
  Kegagalan dry-run bukan tanda konfigurasinya salah.
- **Tidak ada deploy hook** di `/etc/letsencrypt/renewal-hooks/deploy/` (butuh root), sehingga setelah
  pembaruan otomatis nginx masih menyajikan sertifikat lama sampai ada yang memuat ulang. `deploy.sh
release` melakukannya untuk ai.pralon.co.id; bagspace ikut terbantu. Usulan untuk pemilik:
  satu baris cron mingguan `docker exec snouty-nginx-1 nginx -s reload`, atau deploy hook bila ada sudo.

## 8. Release berikutnya

```bash
cd /var/www/html/project/beta/snouty
deploy/deploy.sh release     # git pull → build → warm → up → smoke  (migration TIDAK ikut)
# bila ada migration baru di rilis itu (lihat changelog/PROGRESS), urutannya:
#   git pull && deploy/deploy.sh build && deploy/deploy.sh migrate && deploy/deploy.sh up && deploy/deploy.sh smoke
# `migrate` menjalankan db-apply DARI IMAGE api — image lama tidak memuat berkas migration baru
# (kejadian 2026-10-07: 0018 "selesai" tanpa diterapkan karena migrate dijalankan sebelum build).
```

Rollback: `git checkout <commit-sebelumnya> && deploy/deploy.sh build && deploy/deploy.sh up`.
Log: `deploy/deploy.sh logs api` (atau `web`, `worker`).

### 8a. Catatan operasional (2026-10-14)

- **Perubahan `deploy/nginx/nginx.prod.conf`**: setelah `git pull`, uji lalu **restart** (bukan reload) —
  berkasnya di-mount satu file, dan `git pull` membuat inode baru yang tidak terlihat oleh `nginx -s reload`:
  `docker compose … exec -T nginx nginx -t` lalu `docker compose … restart nginx`. bagspace ikut dilayani
  nginx ini.
- **Cadangan**: `deploy/deploy.sh db-backup` (mysqldump gzip ke `~/backups`) sebelum migration atau perubahan hak.
- **Geolokasi IP (P26-07)**: `deploy/deploy.sh geoip` mengunduh DB-IP Lite City (CC BY 4.0, ±120 MB) ke
  `~/snouty/.geoip/` (di luar git), di-mount read-only ke api di `/data/geoip`. Jalankan **sebelum** `up`
  pertama kali (tanpa direktori itu Docker membuatnya sebagai root), lalu bulanan disusul
  `docker compose … restart api`. Tanpa berkas: event pasar tetap tercatat tanpa wilayah.
- **Cadangan otomatis** (crontab user `snouty`): `db-backup-daily` setiap hari 02.30 (simpan 14 hari, log
  `~/backups/backup.log`) dan `deploy/restore-check.sh` setiap Minggu 03.00 (log `~/backups/restore-check.log`)
  — memulihkan cadangan terbaru ke kontainer sementara tanpa port, membandingkan jumlah baris, lalu menghapusnya.
  Cadangan masih di disk yang sama dengan database.
- **Hak database**: `deploy/deploy.sh db-grants` — user aplikasi hanya SELECT/INSERT/UPDATE/DELETE; otomatis
  setelah `migrate` (migration berjalan sebagai root).

### 8b. Enkripsi at-rest — langkah untuk admin server (keputusan pemilik 2026-10-14)

User `snouty` tidak punya sudo, jadi ini dikerjakan admin server. Disk root (LVM `ubuntu-vg`) tidak
terenkripsi dan tidak bisa dienkripsi di tempat tanpa instal ulang; yang praktis: **volume terenkripsi
khusus untuk data SNOUTY**. Data yang harus pindah ke sana: volume Docker `snouty_mysql-data`
(database), `snouty_storage` (unggahan & laporan PDF), dan `/home/snouty/backups`.

1. Siapkan ruang: disk baru, atau ruang kosong di VG (`sudo vgs`). ±20 GB cukup untuk sekarang.
2. `sudo cryptsetup luksFormat /dev/<perangkat>` lalu `sudo cryptsetup open /dev/<perangkat> snouty_crypt`,
   `sudo mkfs.ext4 /dev/mapper/snouty_crypt`, mount di `/srv/snouty-data`.
3. **Pembukaan kunci saat boot** — pilih satu, dan putuskan dulu karena menentukan apa yang terjadi saat
   server restart: (a) frasa sandi manual (paling aman; SNOUTY mati sampai admin membuka kunci), atau
   (b) Clevis + Tang di server lain (terbuka otomatis selama server Tang terjangkau). Jangan menaruh file
   kunci di disk root yang tidak terenkripsi — itu meniadakan enkripsinya.
4. Jendela pemeliharaan (±15 menit, SNOUTY saja): `deploy/deploy.sh db-backup`, lalu
   `docker compose … stop api worker web mysql`, salin isi volume dengan `sudo rsync -aHAX
/var/lib/docker/volumes/snouty_mysql-data/_data/ /srv/snouty-data/mysql/` (dan `snouty_storage`), arahkan
   volume ke lokasi baru (volume `local` dengan `driver_opts: {type: none, o: bind, device: …}` di
   `docker-compose.prod.yml` — perubahan ini dikerjakan bersama tim SNOUTY), nyalakan, `deploy/deploy.sh smoke`
   dan `deploy/restore-check.sh`.
5. Pindahkan `~/backups` ke `/srv/snouty-data/backups` (symlink dari lokasi lama supaya cron tetap jalan).
6. Volume lama dihapus **setelah** satu siklus cadangan + uji pemulihan di lokasi baru berhasil.

Kunci LUKS (header + frasa sandi) dicadangkan terpisah oleh admin — kehilangannya = data tidak bisa dibuka.

## 9. Yang belum dioptimalkan (sengaja)

- Image belum dipangkas (build stage dipakai sebagai runtime): ukuran besar tetapi benar. Pemangkasan
  (`pnpm deploy`, Next standalone, Alpine untuk api) menyusul setelah deploy pertama stabil.
- RabbitMQ memakai kredensial `guest` di jaringan internal compose saja (tidak terbuka ke luar).
- Belum ada backup otomatis volume `mysql-data`; tambahkan cron `mysqldump` sebelum data nyata masuk.
