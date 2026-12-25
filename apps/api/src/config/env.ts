import { z } from 'zod';

/**
 * Konfigurasi hanya dari environment, divalidasi saat boot.
 * Proses menolak start bila config wajib hilang — lebih baik gagal keras saat
 * deploy daripada gagal halus saat pengguna pertama datang
 * (docs/ARCHITECTURE.md §10).
 */
/**
 * Baris `NAMA=` yang dibiarkan kosong di berkas env sampai ke sini sebagai string kosong, bukan
 * sebagai "tidak diisi". Untuk integrasi opsional yang contoh env-nya memang dikirim kosong,
 * keduanya harus berarti sama — kalau tidak, menyalin contoh apa adanya menggagalkan boot.
 */
const unsetWhenEmpty = (value: unknown): unknown => (value === '' ? undefined : value);

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3001),

  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_DATABASE: z.string().min(1),
  DB_USERNAME: z.string().min(1),
  DB_PASSWORD: z.string(),
  DB_POOL_MAX: z.coerce.number().int().positive().max(50).default(10),

  // Port baku docker-compose adalah 6380, bukan 6379 — lihat docker-compose.yml.
  REDIS_URL: z.string().min(1).default('redis://127.0.0.1:6380'),

  /**
   * RabbitMQ. Port baku docker-compose adalah 5673, bukan 5672 — host ini menjalankan
   * beberapa layanan sekaligus dan port standar sudah terpakai.
   *
   * Kegagalan antrean tidak menjatuhkan permintaan pengguna (lihat `JobPublisher`), jadi
   * nilai baku yang salah muncul sebagai job yang tidak terkirim dan tercatat — bukan
   * sebagai permintaan yang gagal.
   */
  RABBITMQ_URL: z.string().min(1).default('amqp://guest:guest@127.0.0.1:5673'),

  /**
   * Rahasia JWT tanpa nilai baku, **sengaja**.
   *
   * Nilai baku untuk rahasia adalah nilai baku yang suatu hari berjalan di
   * produksi. Proses menolak start tanpa keduanya, dan itu kegagalan yang benar:
   * lebih baik gagal keras saat deploy daripada menandatangani token dengan
   * rahasia yang sudah ada di repositori mana pun (docs/SECURITY.md §10).
   *
   * Panjang minimum 32 karakter karena rahasia pendek membuat HMAC-nya bisa
   * ditebak, bukan karena angka 32 punya arti khusus.
   */
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),

  /** Detik. Access token berumur pendek; umur panjang membuat pencabutan tak berarti. */
  JWT_ACCESS_TTL: z.coerce.number().int().positive().max(3600).default(900),
  /** Detik. 30 hari — dirotasi setiap pemakaian, jadi umur panjang tidak berarti sesi abadi. */
  JWT_REFRESH_TTL: z.coerce.number().int().positive().default(2_592_000),
  /** Detik. 24 jam, sesuai TTL snapshot kebutuhan di Redis. */
  GUEST_SESSION_TTL: z.coerce.number().int().positive().default(86_400),

  /**
   * Token layanan `apps/worker` untuk rute `/internal/reports/*` (OQ-49). Nilai yang sama
   * dipasang di env worker. Opsional: tanpa ini worker tidak bisa mengambil halaman cetak
   * dan PDF laporan tidak dibuat — tetapi API tetap boot, karena chat dan analisis tidak
   * bergantung padanya. Panjang minimum sama dengan rahasia JWT, alasannya sama.
   */
  WORKER_INTERNAL_TOKEN: z.string().min(32).optional(),

  /**
   * Versi kebijakan privasi yang disimpan di setiap baris consent (SPEC §30b).
   *
   * `v0-draft` adalah usulan default OQ-12: teksnya belum ada, tetapi catatan
   * consent tidak boleh menunggu teks — persetujuan tanpa versi tidak bisa dijawab
   * saat seseorang bertanya "disetujui atas dasar apa?".
   */
  POLICY_VERSION: z.string().min(1).default('v0-draft'),

  /**
   * Integrasi LLM — semuanya OPSIONAL. Tanpa `OPENROUTER_API_KEY`, adapter live
   * tidak terdaftar dan sistem memakai jalur deterministik/klarifikasi; ini yang
   * membuat seluruh Context Engine bisa dikembangkan dan diuji tanpa kunci maupun
   * biaya (docs/AI_BEHAVIOR.md). ID model TIDAK PERNAH ditulis di kode — routing
   * memetakan tingkat ke salah satu dari tiga variabel ini (docs/AI_BEHAVIOR.md).
   */
  /**
   * Harga (OQ-03) — **baku nonaktif**. Saat nonaktif, kolom harga dan blok total tidak
   * dirender sama sekali; menampilkan Rp 0 akan terbaca sebagai "gratis".
   */
  PRICING_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  TAX_RATE_PERCENT: z.coerce.number().int().min(0).max(100).default(11),

  /** Akar penyimpanan berkas (PDF laporan dari worker). Tanpa ini, unduhan menjawab 503. */
  STORAGE_PATH: z.string().min(1).optional(),
  /** Batas ukuran lampiran denah (MB) — selaras dengan `client_max_body_size` Nginx (12m). */
  UPLOAD_MAX_MB: z.coerce.number().int().min(1).max(50).default(10),
  /** Retensi lampiran denah (hari) — OQ-13, docs/SECURITY.md §7. */
  UPLOAD_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(180),
  /**
   * Masa simpan kalimat tak terjawab (hari) — P41-01, docs/PRIVACY.md §5. Paling lama 90: itu
   * janji pemilik (2026-12-11), jadi konfigurasi hanya boleh memendekkannya.
   */
  UNANSWERED_RETENTION_DAYS: z.coerce.number().int().min(1).max(90).default(90),
  OPENROUTER_API_KEY: z.string().min(1).optional(),
  OPENROUTER_BASE_URL: z.string().url().default('https://openrouter.ai/api/v1'),
  /**
   * Basis data geolokasi IP DB-IP Lite (mmdb, CC BY 4.0) untuk wilayah event pasar (P26-07).
   * Opsional: tanpa berkas ini event pasar tetap dicatat, tanpa wilayah.
   */
  GEOIP_DB_PATH: z.string().min(1).optional(),
  /**
   * Akun Instagram resmi Pralon (P41-02, docs/SOCIAL_VIDEO.md §6) — semuanya OPSIONAL. Tanpa
   * token DAN id akun, penarikan video tidak berjalan (dicatat sekali) dan aplikasi berjalan
   * seperti biasa: pustaka video hanya tidak bertambah.
   *
   * Token adalah rahasia: hanya di env, tidak pernah di log, dokumen, atau commit.
   */
  INSTAGRAM_ACCESS_TOKEN: z.preprocess(unsetWhenEmpty, z.string().min(20).optional()),
  /** Id akun Instagram profesional (angka), bukan nama pengguna. */
  INSTAGRAM_ACCOUNT_ID: z.preprocess(
    unsetWhenEmpty,
    z
      .string()
      .regex(/^\d{5,32}$/)
      .optional(),
  ),
  /**
   * Host API beserta versinya. Baku: jalur Facebook Login (`graph.facebook.com`); token dari
   * jalur Instagram Login memakai `https://graph.instagram.com/v27.0`. Hanya dua host Meta itu
   * yang diterima — token tidak boleh bisa dikirim ke alamat lain karena salah isi.
   */
  INSTAGRAM_API_BASE_URL: z.preprocess(
    unsetWhenEmpty,
    z
      .string()
      .regex(/^https:\/\/graph\.(facebook|instagram)\.com\/v\d{1,3}\.\d{1,2}\/?$/)
      .default('https://graph.facebook.com/v27.0'),
  ),
  LLM_MODEL_FAST: z.string().min(1).optional(),
  LLM_MODEL_BALANCED: z.string().min(1).optional(),
  LLM_MODEL_STRONG: z.string().min(1).optional(),
  /**
   * `reasoning_effort` yang dikirim ke endpoint chat. Model "berpikir" (qwen3.5) di Ollama menulis
   * penalaran panjang sebelum menjawab kecuali diberi `none` — di CPU server lebih dari 5 menit
   * untuk satu kalimat (diukur 2026-10-09). Kosong = tidak dikirim (perilaku penyedia).
   */
  LLM_REASONING_EFFORT: z.enum(['none', 'low', 'medium', 'high']).optional(),
  /**
   * Model EMBEDDING untuk pemahaman pertanyaan (modul `understanding`, P16-11): contoh kalimat
   * di `data/understanding/` disandikan dan dibandingkan dengan pesan pengguna. Dilayani endpoint
   * `/embeddings` yang sama basis URL-nya (Ollama: `bge-m3`). Tanpa ini, setiap pesan yang
   * tidak terbaca parser nilai jatuh ke model generatif — jujur, tetapi lambat di CPU.
   */
  LLM_MODEL_EMBEDDING: z.string().min(1).optional(),
  /**
   * Basis URL KHUSUS embedding. Kosong = sama dengan `OPENROUTER_BASE_URL`. Diisi saat model chat
   * pindah ke penyedia hosted (OpenRouter/Groq/Gemini) sementara embedding tetap di Ollama lokal
   * (`http://ollama:11434/v1`): contoh pemahaman tersandi bge-m3, dan penyedia chat belum tentu
   * melayani `/embeddings` dengan model yang sama.
   */
  EMBEDDING_BASE_URL: z.string().url().optional(),
  /** Kunci untuk `EMBEDDING_BASE_URL`; Ollama tidak memerlukannya. */
  EMBEDDING_API_KEY: z.string().min(1).optional(),
  /**
   * Model untuk JAWABAN PENGETAHUAN UMUM pipa (P30-01, keputusan pemilik 2026-10-26): pertanyaan
   * teknik pemipaan yang tidak tercakup fakta bersumber dijawab dari pengetahuan model, dipagari
   * kode. Tanpa ini jalurnya mati dan pertanyaan tak tercakup tetap ditawarkan ke tim teknis —
   * jadi kualitas jawabannya ditentukan model yang diisi di sini, bukan ditebak sistem.
   *
   * Dipisah dari `LLM_MODEL_STRONG` karena jalur inilah satu-satunya yang menuntut pengetahuan
   * teknik luas: ekstraksi dan pemahaman tetap cukup di model lokal yang gratis, sementara jalur
   * ini boleh menunjuk model hosted sendiri lewat `KNOWLEDGE_BASE_URL`.
   */
  LLM_MODEL_KNOWLEDGE: z.string().min(1).optional(),
  /**
   * Basis URL KHUSUS jalur pengetahuan umum. Kosong = sama dengan `OPENROUTER_BASE_URL`. Diisi
   * saat chat sehari-hari tetap di Ollama lokal sementara jalur ini memakai penyedia hosted —
   * persis pola `EMBEDDING_BASE_URL`, dan alasannya sama: satu basis URL tidak bisa melayani
   * keduanya.
   */
  KNOWLEDGE_BASE_URL: z.string().url().optional(),
  /** Kunci untuk `KNOWLEDGE_BASE_URL`; Ollama tidak memerlukannya. */
  KNOWLEDGE_API_KEY: z.string().min(1).optional(),
  /**
   * Batas tunggu jawaban pengetahuan umum. Lewat itu panggilan DIBATALKAN dan pertanyaannya
   * jatuh ke jalur lama (tawaran tim teknis) — lebih baik daripada giliran 71 detik yang
   * pernah terukur di audit 2026-10-26.
   */
  LLM_KNOWLEDGE_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(300_000).default(20_000),
  /** Folder berkas contoh pemahaman; baku: `data/understanding` di akar repo (dicari ke atas). */
  UNDERSTANDING_DATA_DIR: z.string().min(1).optional(),
  /**
   * Folder cache vektor contoh; baku: `<tmp>/snouty-understanding`. Di produksi diarahkan ke volume
   * (compose) supaya rilis berikutnya tidak menyandikan ulang ±1.300 contoh — di CPU server itu
   * ±8 menit, dan selama itu pesan pertama menunggu.
   */
  UNDERSTANDING_CACHE_DIR: z.string().min(1).optional(),
  /**
   * Latensi (2026-10-06, qwen2.5:7b di CPU: 10–60 detik per panggilan).
   * - `LLM_FAQ_REWRITE`: biarkan model merangkai ulang jawaban FAQ produk. Baku nonaktif:
   *   teks deterministiknya sudah utuh, dan model 7B hampir selalu ditolak pagar struktur —
   *   satu menit untuk hasil yang dibuang.
   * - `LLM_REPLY_TIMEOUT_MS`: batas tunggu balasan percakapan (sapaan, komplain); lewat itu
   *   panggilan dibatalkan dan teks tetap dipakai. Pembatalan sungguhan (AbortSignal), supaya
   *   antrean Ollama yang serial tidak tersumbat generasi yang sudah tidak ditunggu.
   */
  LLM_FAQ_REWRITE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  LLM_REPLY_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(300_000).default(10_000),
  /**
   * Diet panggilan model (2026-10-07, qwen2.5:7b di CPU server: 23 tok/s prompt, <1 tok/s
   * jawaban). Semuanya baku nonaktif; nyalakan hanya dengan model yang cepat (GPU/berbayar):
   * - `LLM_CHAT_REPLY`: sapaan/di luar topik/pembuka ditulis model (nonaktif: teks tetap, 0 s).
   * - `LLM_STRUCTURED_RETRY`: percobaan kedua bila JSON terstruktur tidak valid (nonaktif:
   *   langsung fakta tersurat dari teks + klarifikasi).
   * - `LLM_SOLUTION_PROSE`: headline/body solusi bangunan ditulis model (nonaktif: templat).
   */
  /**
   * Model generatif di dalam giliran percakapan (P42-25). Nonaktif: pemahaman hanya dari contoh,
   * tidak ada giliran yang menunggu model. Nyalakan hanya di perangkat keras yang menjawab di
   * bawah beberapa detik; tugas latar (ringkasan lead) tidak terpengaruh.
   */
  LLM_IN_CONVERSATION: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  LLM_CHAT_REPLY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  /**
   * Perencana giliran (P16-29): model membaca percakapan dan memilih tindakan (jenis/ukuran
   * produk, pertanyaan kasus, obrolan, kebutuhan) sebelum router contoh. Nonaktif: router saja.
   */
  LLM_TURN_PLANNER: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  /** Judul percakapan ditulis model (nonaktif: judul deterministik dari pesan pertama). */
  LLM_TITLES: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  LLM_STRUCTURED_RETRY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  LLM_SOLUTION_PROSE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  /**
   * Batas tunggu SETIAP panggilan terstruktur (intent, ekstraksi, parse produk, judul). Diukur
   * 2026-10-06: satu percobaan ulang ekstraksi di laptop yang kehabisan RAM memakan 524 detik.
   * Lewat batas → dibatalkan; giliran jatuh ke jalur jujurnya (LLM_UNAVAILABLE / klarifikasi),
   * bukan menggantung berminit-menit.
   */
  LLM_CALL_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(900_000).default(90_000),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Konfigurasi environment tidak valid:\n${issues}`);
  }
  return parsed.data;
}
