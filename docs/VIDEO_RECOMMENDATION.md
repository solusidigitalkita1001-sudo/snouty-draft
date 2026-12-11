# Rekomendasi Video Pralon

Ketika SNOUTY menjawab pertanyaan tentang produk, cara memasang pipa, atau cara memakai produk
Pralon, jawabannya bisa ditemani **video Instagram milik Pralon sendiri** yang pas. Video itu
pelengkap di samping jawaban: tidak pernah menggantikan jawabannya, dan tidak pernah menjadi sumber
nilai teknik.

Dokumen ini menjelaskan aturan pencocokan dan pagarnya (P41-03). Pustaka videonya — pengambilan dari
Instagram, persetujuan, dan pemberian tag oleh staf — adalah pekerjaan terpisah; di sini pustaka
hanya dikenal lewat satu port.

---

## 1. Kapan sebuah jawaban ditemani video

Tiga saringan, berurutan. Gugur di salah satu berarti giliran itu tidak menyentuh pustaka maupun
penyandi teks sama sekali.

**Ruas jawabannya.** Hanya dua ruas giliran chat yang memanggil rekomendasi video: jawaban
pertanyaan produk/pengetahuan pipa, dan jawaban produk yang dipilih perencana giliran. Giliran
kebutuhan (yang dihitung), edit kebutuhan, jawaban kartu klarifikasi, sapaan dan basa-basi,
pertanyaan perusahaan, dan pertanyaan tentang hasil hitungan tidak punya jalur ke sini.

**Label pemahamannya.** Topik video yang diinginkan diturunkan dari label yang sudah dihasilkan
pemahaman pesan — tiga tabel dari enum ke topik video di
`apps/api/src/modules/context/application/video-offer.ts`. Presedensinya: topik pengetahuan (paling
spesifik) → aspek produk → intent.

| Sumber label      | Contoh label                                                    | Topik video    |
| ----------------- | --------------------------------------------------------------- | -------------- |
| Topik pengetahuan | sambungan lem, sambungan rubber ring, memotong pipa, pipa tanam | `installation` |
| Topik pengetahuan | penyimpanan, perawatan dan gangguan, air minum, umur pakai      | `usage`        |
| Topik pengetahuan | kelas pvc, jenis fitting, sni, pipa gas, conduit                | `product`      |
| Aspek produk      | ukuran, material, standar, tekanan kerja, dimensi               | `product`      |
| Aspek produk      | sambungan                                                       | `installation` |
| Aspek produk      | aplikasi                                                        | `usage`        |
| Intent            | konsep, perbandingan, spesifikasi, ragam produk, minta saran    | `product`      |
| Intent            | pertanyaan pemakaian                                            | `usage`        |

Yang **tidak pernah** ditemani video, apa pun label lainnya: sapaan dan basa-basi, keluhan, di luar
topik, pertanyaan perusahaan, pesaing, harga, urusan komersial, pernyataan dan mutasi kebutuhan,
permintaan penjelasan atas hitungan, dan lanjutan yang hanya mengubah bentuk jawaban sebelumnya.
Topik pengetahuan yang bukan produk Pralon atau di luar cakupan (bahan di luar katalog, pompa, pipa
casing, proteksi kebakaran, air laut) menutup rekomendasi untuk seluruh pesan. Pertanyaan
pengetahuan yang topiknya tidak dikenali tidak ditebak: tanpa topik, tanpa video.

Tabelnya ditulis atas **seluruh** nilai enum. Label baru tidak bisa ditambahkan tanpa seseorang
memutuskan apakah jawabannya boleh ditemani video — kodenya tidak akan lolos pemeriksaan tipe.

**Jawabannya sendiri.** Jawaban yang berupa serah-terima ke tim teknis, penawaran tim sales,
penolakan membandingkan merek, atau pertanyaan balik tidak ditemani video; begitu juga pesan yang
menyebut pesaing atau fluida/sistem di luar cakupan. Video hanya menemani jawaban yang memang
menjawab.

Tidak ada daftar frasa atau regex yang menebak apa yang ditanya pengguna. Apakah sebuah kalimat
menanyakan cara memasang diputuskan pemahaman pesan dari contoh di `data/understanding/`; kode di
sini hanya bekerja dengan enum, tag, dan skor kemiripan.

---

## 2. Aturan pencocokan

Fungsi murni di `apps/api/src/modules/social-video/domain/video-match.ts`. Masukannya: keluarga
produk yang dibicarakan, topik yang diinginkan, video yang sudah ditawarkan di percakapan itu, dan
skor kemiripan pertanyaan–caption.

**Keluarga yang dibicarakan** diambil dari keluarga produk yang disebut pesan (kosakata), keluarga
katalog yang dijawab, atau — bila pesan tidak menyebut produk — subjek produk percakapan.

**Pagar relevansi, per video:**

1. Video punya tag topik, tetapi bukan topik yang diinginkan → gugur.
2. Pertanyaan dan video sama-sama menyebut keluarga, tetapi tidak bersinggungan → gugur. Video HDPE
   untuk pertanyaan PVC adalah video yang salah, semirip apa pun caption-nya.
3. Keluarga bersinggungan **dan** topik pas → lolos. Tag yang dipasang staf sudah cukup sebagai
   bukti; ini juga yang membuat fitur tetap bekerja saat penyandi teks tidak tersedia.
4. Topik pas tetapi tidak ada keluarga untuk dibandingkan (pertanyaan tanpa nama produk, atau video
   tanpa tag keluarga) → lolos hanya bila kemiripan maknanya ≥ **0,55**.
5. Video tanpa tag topik → butuh keluarga bersinggungan **dan** kemiripan ≥ 0,55.
6. Video yang sudah ditawarkan di percakapan itu tidak ditawarkan lagi.

Keluarga "bersinggungan" berarti sama (nilai 1), atau satu nama memuat seluruh kata nama lainnya —
"pvc" dengan "pvc aw", "pvc" dengan "fitting pvc" (nilai 0,5). "pvc d" dan "pvc aw" tidak
bersinggungan.

**Peringkat** bagi yang lolos, berurutan: tumpang-tindih keluarga → topik pas → kemiripan makna
(dibulatkan dua angka) → yang terbaru. Diambil **paling banyak dua**. Tidak ada yang lolos berarti
tidak ada kartu — jawaban tanpa video lebih baik daripada jawaban dengan video yang tidak nyambung.

**Kemiripan makna** memakai penyandi teks yang sama dengan pemahaman pesan. Vektor pertanyaan
diambil dari pemahaman giliran itu (sudah dihitung, tidak disandikan dua kali); vektor caption
dihitung di latar, sekali per video. Vektor dari penyandi yang berbeda tidak pernah dibandingkan.

---

## 3. Pagar

- **Hanya video Pralon.** Satu-satunya sumber adalah pustaka video yang disetujui staf. Tidak ada
  pencarian ke luar, tidak ada sumber kedua.
- **Video bukan sumber nilai teknik.** Caption tidak pernah dirender sebagai jawaban dan tidak
  pernah dikirim ke klien. Yang diambil hanya baris pertamanya sebagai judul kartu, setelah tagar,
  sebutan akun, tautan, dan emoji dibuang — dan **judul yang memuat angka dibuang seluruhnya**
  (kartu lalu memakai judul umum per topik). Caption boleh berbunyi "tahan sampai sekian bar"; di
  layar SNOUTY, angka tanpa asal-usul tidak boleh muncul di sebelah jawaban teknis.
- **Caption adalah teks luar yang tidak tepercaya.** Ia tidak pernah masuk ke prompt model
  generatif. Satu-satunya model yang membacanya adalah penyandi teks, yang hanya menghasilkan
  vektor.
- **Tidak ada panggilan model generatif** untuk fitur ini.
- **Tidak pernah menahan atau menggagalkan jawaban.** Pustaka yang lambat (lebih dari 300 ms pada
  pemuatan pertama), penyandi yang tumbang, atau galat apa pun berakhir sebagai "tanpa video".
- **Tautan hanya ke Instagram.** Video yang tautannya bukan `https://instagram.com/…` dibuang di
  server dan diperiksa lagi di klien.
- **Tanpa sematan.** Kartunya tautan yang dibuka di tab baru (`rel="noopener noreferrer"`): tidak
  ada skrip Instagram, tidak ada iframe, tidak ada putar otomatis.
- **Cuplikan hanya dari origin sendiri.** Kebijakan keamanan konten produksi hanya mengizinkan
  gambar dari origin sendiri, dan memuat gambar langsung dari CDN Instagram berarti memberi tahu
  pihak ketiga siapa yang sedang membuka percakapan. Cuplikan dengan alamat luar, tanpa alamat, atau
  yang gagal dimuat (alamat kedaluwarsa) digantikan ubin netral.

---

## 4. Bentuk data dan tampilan

Video dikirim sebagai satu varian `AssistantCard` — data terstruktur pada jawaban, bukan teks yang
ditempel ke gelembung chat:

```ts
{ kind: 'video'; videos: VideoCardItem[] } // maks 2

interface VideoCardItem {
  id: string;
  permalink: string; // selalu https ke instagram.com
  thumbnailUrl: string | null;
  title: string | null; // null → klien menulis judul umum per topik
  topic: 'product' | 'installation' | 'usage';
}
```

Kartu ini mengalir sebagai event `card` sebelum `message.end` dan ikut tersimpan bersama pesan
asisten, sehingga tampil lagi saat riwayat dibuka — dan dari situlah SNOUTY tahu video mana yang
sudah ditawarkan.

Di chat, kartunya tampil di bawah jawaban: cuplikan atau ubin netral, label topik dengan kata biasa
("Cara pasang", "Kenal produk", "Cara pakai"), judul, dan "Tonton di Instagram". Layar solusi tidak
memuat kartu video.

**Menunggu desain.** Kartu ini tidak ada di keluaran Claude Design. Ia dibangun minimal dari token
yang ada dan ditandai `data-needs-design`, tanpa mengubah apa pun di sekitarnya.

---

## 5. Kinerja

- Daftar video yang disetujui disimpan di memori selama 5 menit. Daftar yang kedaluwarsa tetap
  dipakai sementara yang baru dimuat di latar; persetujuan baru terlihat paling lambat 5 menit
  kemudian.
- Caption disandikan di latar, dua-dua, hanya untuk video baru atau yang caption-nya berubah, dan
  hanya 200 video terbaru. Selama caption sebuah video belum tersandi, video itu tetap bisa cocok
  lewat tagnya.
- Vektor caption hidup di memori proses. Setelah API dinyalakan ulang, caption disandikan lagi di
  latar.
- Pustaka kosong berarti nol pekerjaan: fitur ini diam sampai ada video yang disetujui.

**Menala ambang kemiripan.** Angka 0,55 diturunkan dari ambang katalog pemahaman (0,65–0,74 untuk
pertanyaan dengan contoh pertanyaan), diturunkan satu langkah karena caption lebih panjang dan
bukan berbentuk pertanyaan. Ia **belum ditala pada caption Pralon yang sebenarnya**. Setelah pustaka
terisi: ambil 30–50 pertanyaan nyata, catat skor video yang benar dan yang salah untuk tiap
pertanyaan, lalu pasang ambang di antara keduanya (`SIMILARITY_BAR` di `video-match.ts`).

---

## 6. Letak kode

| Bagian                         | Berkas                                                             |
| ------------------------------ | ------------------------------------------------------------------ |
| Port pustaka                   | `modules/social-video/domain/video-library.port.ts`                |
| Pencocokan (murni)             | `modules/social-video/domain/video-match.ts`                       |
| Judul dan pagar tautan (murni) | `modules/social-video/domain/video-title.ts`                       |
| Layanan rekomendasi + cache    | `modules/social-video/application/video-recommendation.service.ts` |
| Pustaka kosong bawaan          | `modules/social-video/infrastructure/in-memory-video-library.ts`   |
| Label → topik, pagar giliran   | `modules/context/application/video-offer.ts`                       |
| Titik sambung di giliran chat  | `modules/context/application/message.service.ts` (`withVideos`)    |
| Kartu di web                   | `apps/web/src/components/chat/video-cards.tsx`                     |

Arah dependensinya: `context → social-video → ai` (hanya port penyandi teks). `social-video` tidak
tahu apa pun tentang intent atau kebutuhan; aturan atas label hidup di `context`.
