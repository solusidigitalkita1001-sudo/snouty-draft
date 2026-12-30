/**
 * Label yang dipahami kode. Ini satu-satunya bagian pemahaman bahasa yang hidup di kode:
 * **perilaku per label** adalah aturan bisnis, **contoh kalimatnya** adalah data
 * (`data/understanding/*.json`). Menambah pemahaman baru = menambah contoh, bukan kode;
 * menambah PERILAKU baru = label baru di sini plus aturan yang menanganinya.
 *
 * Berkas data yang memakai label di luar daftar ini ditolak saat dimuat — supaya tidak ada
 * contoh yang diam-diam tidak pernah berbuah apa pun.
 */

export const FINE_INTENTS = [
  // sosial / pembuka
  'greeting',
  'thanks',
  'ack',
  'bye',
  // keluhan atas jawaban sebelumnya ("dongo", "ga nyambung") — minta maaf, minta diperjelas
  'complaint',
  // "Gw mau nanya-nanya soal pipa": mengumumkan pertanyaan, belum menanyakannya. Bukan pencarian
  // produk — di produksi 2026-12-25 dijawab "saya belum punya acuannya" (laporan pemilik).
  'question_opener',
  // "Hah?", "maksudnya?": jawaban tadi tidak dimengerti. Bukan di luar topik.
  'confused',
  'out_of_scope',
  // "lu bisa ngitung ga sih", "kamu bisa apa aja?": pertanyaan tentang APA YANG BISA dikerjakan
  // SNOUTY. Di luar topik hanya mirip bentuknya — jawabannya kebalikannya, yaitu apa yang memang
  // dikerjakan di sini (P31-15).
  'capability_question',
  // perusahaan & pesaing
  'company_question',
  'competitor_question',
  // produk & pengetahuan
  'product_concept',
  'product_comparison',
  'product_spec',
  'product_range',
  'price_question',
  // Penawaran, stok, pengiriman, minimum order, garansi, klaim: urusan tim Pralon, dan angkanya
  // tidak ada di sini. Dulu pertanyaan garansi jatuh ke umur pakai ("pipa pralon gw pecah baru 2
  // taun, garansi gimana" dijawab kuliah umur pakai) atau ke harga ("garansi pipa pralon berapa
  // lama" dijawab bahwa harga tidak ditampilkan) — keduanya bukan jawaban (produksi 2026-11-02).
  'commercial_question',
  // "Belinya di mana?", "distributor terdekat?": yang dicari tempat, bukan penawaran (P42-24).
  'where_to_buy',
  // Bertanya sedang bicara dengan siapa, dan meminta bicara dengan orang (P42-26).
  'identity_question',
  'human_contact',
  'use_question',
  'knowledge_question',
  'advice_request',
  // kebutuhan
  'requirement_building',
  'requirement_irrigation',
  'requirement_technical',
  'requirement_mutation',
  'clarification_answer',
  'explanation_request',
  // Bentuk sistem pipanya — arah jalur, jumlah pipa, fitting (P22-02): dijawab dari solusi yang
  // sudah dihitung dan disertai gambar potongan instalasi.
  'system_layout_question',
  // lanjutan atas subjek aktif — maknanya hanya relatif terhadap yang sedang dibicarakan;
  // bentuk penyajian yang diminta (tabel/butir/ringkasan) dibaca katalog `format`.
  'follow_up_continue',
  'follow_up_more',
  'follow_up_brief',
  'follow_up_reference',
  'follow_up_choice',
  'follow_up_reformat',
] as const;
export type FineIntent = (typeof FINE_INTENTS)[number];

export const DEPTHS = ['brief', 'detailed', 'comprehensive'] as const;
export type DepthLabel = (typeof DEPTHS)[number];

export const FORMATS = ['table', 'bullets', 'summary'] as const;
export type FormatLabel = (typeof FORMATS)[number];

export const COMPANY_TOPICS = [
  'company_profile',
  'history',
  'products',
  'manufacturing',
  'certifications',
  'vision_mission',
  /** Pemilik atau pemegang saham: belum ada sumbernya, dikatakan apa adanya. */
  'ownership',
  'contact',
] as const;
export type CompanyTopicLabel = (typeof COMPANY_TOPICS)[number];

/** Kosakata tertutup yang sama dengan `product-knowledge/domain/product-aspect.ts`. */
export const PRODUCT_ASPECTS = [
  'sizes',
  'size_availability',
  'compatible_fittings',
  'material',
  'standard',
  'pressure_class',
  'rod_length',
  'joint_type',
  'application',
  // Tebal dinding / diameter dalam / berat per meter — dijawab tabel standar Pralon per kelas
  // (`data/standards`, P21-08), bukan kolom katalog per SKU.
  'dimensions',
] as const;
export type ProductAspectLabel = (typeof PRODUCT_ASPECTS)[number];

/** Topik pengetahuan pipa — `topic` di `context/application/pipe-knowledge.ts`. */
export const KNOWLEDGE_TOPICS = [
  'fitting',
  'upvc',
  'istilah dimensi',
  'sambungan lem',
  'sambungan rubber ring',
  'jenis fitting',
  'penyimpanan',
  'perawatan dan gangguan',
  'proses produksi',
  'uji mutu',
  'penimbunan',
  'uji tekanan lapangan',
  'air panas',
  'kelas pvc',
  'pipa tanam',
  'bertekanan vs gravitasi',
  'kaku vs lentur',
  'vp vu',
  'injection fitting',
  'pipa jacking',
  'conduit',
  'pipa gas',
  'ketahanan kimia',
  'umur pakai',
  'solvent cement',
  'ukuran inci',
  'panjang batang',
  'jumlah batang',
  'tekanan kerja',
  'pippo',
  'sni',
  'jenis ujung',
  'kesalahan umum',
  'sambungan rumah',
  'aplikasi',
  'fungsi vs bahan',
  // Bahan pipa yang ada di industri tetapi bukan produk Pralon (P28-06): dibahas sebagai konteks
  // teknis, tidak pernah direkomendasikan sebagai produk.
  'bahan di luar katalog',
  // Pompa bukan produk Pralon, tetapi pertanyaannya datang terus di kasus sumur, transfer, dan
  // gedung — dijawab dari fakta bersumber: yang keluar dari hitungan adalah debit dan head (P31-14).
  'pompa',
  'ukuran toren',
  'jenis pipa baru',
  'sambungan hdpe',
  'sambungan transisi',
  'standar pralon',
  'pipa pembuangan',
  'air minum',
  'sinar matahari',
  // Pertanyaan lapangan yang sering datang tetapi belum punya topik (P27-10).
  'memotong pipa',
  'membersihkan pipa',
  'perbaikan bocor',
  'warna pipa',
  'pipa dicor',
  'pukulan air',
  'kemiringan buangan',
  // Intensitas hujan yang dipakai hitungan air hujan (P33-15): pertanyaan "kalau hujannya deras
  // banget" punya angkanya sendiri — 150 mm/jam, asumsi bertanda.
  'intensitas hujan',
  'bau saluran',
  // Pipa yang SUDAH terpasang di kasus pengguna: muat atau tidak untuk bebannya, bukan umur
  // pakai pipa pada umumnya — dijawab dari hitungan renovasi, bukan dari pengetahuan (P32-52).
  'pipa lama cukup',
  // Audit live 2026-12-25: "apa bedanya sni sama jis?" dijawab profil perusahaan, dan "beli yang
  // mana buat rumah" dijawab ajakan bertanya sesudah 27 detik.
  'sni vs jis',
  'air pdam kecil',
  'sumur kering',
  'lumut di pipa',
  'jarak air bersih dan kotor',
  'pompa nyala terus',
  'sumur resapan',
  'kloset ke septic tank',
  'septic tank ke resapan',
  'pipa bekas',
  'pipa kolam ikan',
  'air toren panas',
  'lama pemasangan',
  'pipa talang',
  'membongkar sambungan',
  'dua toren',
  'letak meteran',
  'sok dan nepel',
  'kloset goyang',
  'air cucian ke got',
  'cara mengukur pipa',
  'stop kran macet',
  'pipa membeku',
  'keamanan lem',
  'air bau besi',
  'clean out dan floor drain',
  'belanja kamar mandi',
  'nambah keran',
  'lem di pipa basah',
  'tanah miring',
  'rumus hitungan',
  'pipa akuarium',
  'pipa got',
  'shower air panas dingin',
  'air bau kaporit',
  'toren luber',
  'pipa bunyi panas',
  'pipa hitam',
  'bocor di bawah lantai',
  'kemiringan salah pasang',
  'toren tambah lantai',
  'tutup toren',
  'video tutorial',
  'letak stop kran',
  'sedot septic tank',
  'saringan air',
  'referensi proyek',
  'pvc vs besi',
  'tkdn',
  'laporan dan akun',
  'lupa password',
  'tagihan air naik',
  'kamar mandi rembes',
  'pvc atau hdpe lebih murah',
  'pipa freon',
  'pipa kesumbat semen',
  'bak kontrol',
  'pipa kena api',
  'keran netes',
  'sch 40',
  'ventilasi wc',
  'pipa pecah',
  'mengecat pipa',
  'ukuran pipa wc',
  'tutup pipa',
  'pipa pdam',
  'bahasa',
  'kandang ternak',
  'alat pasang pipa',
  'pasang sendiri',
  'urutan pemasangan',
  'air panas lama',
  'ukuran lebih kecil',
  'kebutuhan lem',
  'cari tukang',
  'alasan pilih pralon',
  'jarak klem',
  'pipa melendut',
  'membengkokkan pipa',
  'jenis katup',
  'sambungan drat',
  'seal tape',
  'lem atau karet',
  'saluran lambat',
  'sprinkler taman',
  'tampung air hujan',
  'perlu toren',
  'ukuran cabang',
  'rab',
  'katalog pdf',
  'kerja sama pralon',
  'jam kantor',
  'privasi data',
  'tanggung jawab hitungan',
  'pipa transparan',
  'pralon vs paralon',
  'belokan pipa',
  'tee atau y',
  'udara tekan',
  'pipa untuk rangka',
  'lem pengganti',
  'waktu kering lem',
  'tambal sementara',
  'air keruh',
  'air mati nyala',
  'jarak septic tank',
  'wc mampet',
  'keaslian produk',
  'sambung pipa lama',
  'tinggi toren',
  'pipa rumah',
  // Nama yang dipakai di lapangan tetapi bukan produk Pralon (keputusan pemilik 2026-11-04):
  // dikatakan tidak ada di katalog, lalu jalur sumurnya ditawarkan untuk dihitung.
  'pipa casing',
  // Produk Pralon yang tidak punya keluarga di katalog aktif (produksi 2026-11-05: "apakah pipa
  // Subduct bisa digunakan untuk mengaliri air" dijawab "belum punya acuan"). Topiknya sendiri
  // karena jawabannya bukan jawaban conduit: subduct saluran kabel telekomunikasi, dan yang
  // ditanya orang justru apakah ia boleh dipakai air.
  'subduct',
  // Probe 12 Nov 2026 — empat pemakaian yang ditanyakan orang dan tidak punya topiknya sendiri,
  // jadi pertanyaannya ditarik topik tetangga yang kebetulan dekat:
  // "pipa buat sprinkler pemadam kebakaran pakai pralon yang mana?" dijawab paragraf ketahanan
  // kimia, dan "pipa hidran gedung boleh pvc?" dijawab "belum punya acuan".
  'proteksi kebakaran',
  // "pipa buat air laut di tambak udang tahan ngga?" — kebijakan fluida menyerahkannya ke tim
  // teknis dengan gelembung KOSONG, padahal yang ditanya kecocokan bahan.
  'air laut',
  'grease trap',
  // Kondensat AC: aliran gravitasi berdiameter kecil. Dijawab kartu klarifikasi rumah (14,2 detik).
  'buangan ac',
  // "Air di lantai 2 kecil padahal toren di atap" (probe v8, keputusan pemilik 2026-12-23): dulu
  // dicatat sebagai kebutuhan toren atap berikut formulir; jawabannya fisika tekanan dari beda tinggi.
  'tekanan rendah',
  // "Kenapa ngga pakai 3 inch aja biar deras/hemat?" (probe v8/v9 2026-12-23): dulu dijawab
  // sapaan pembuka atau "ukurannya dihitung nanti".
  'ukuran lebih besar',
  // "Pralon ada kran air ga? sama jual toren juga?" (probe v10 2026-12-25): dulu dijawab kuliah pompa
  // dan air panas; keduanya memang tidak ada di katalog.
  'toren dan keran',
] as const;
export type KnowledgeTopicLabel = (typeof KNOWLEDGE_TOPICS)[number];

/**
 * Topik yang dijawab dari KASUS pengguna, bukan dari pengetahuan umum pipa: pipa yang sudah
 * terpasang diperiksa hitungan renovasi (ENG-901), jadi fakta umum untuknya menjawab pertanyaan
 * yang lain — umur pakai pipa, bukan 'pipa saya muat atau tidak' (P32-52).
 */
export const OWN_CASE_TOPICS: readonly KnowledgeTopicLabel[] = [
  'pipa lama cukup',
  // Ukuran toren dijawab dari kasusnya (kolam: OQ-105); tidak ada fakta umum untuknya.
  'ukuran toren',
];

/**
 * Label CONTOH NEGATIF yang boleh ada di katalog mana pun: kalimat yang TIDAK membawa keputusan
 * katalog itu ("apa bedanya pvc dan hdpe?" bukan permintaan tabel). Bila contoh terdekat sebuah
 * pesan ada di label ini, katalog menjawab "tidak ada" — jadi batas antara ada/tidak ada pun
 * dipelajari dari data, bukan hanya dari ambang.
 */
export const NONE_LABEL = 'none';

/**
 * Arah MUTASI kebutuhan (P16-12): "tambah satu kamar mandi" menambah atas state, "kurangi satu
 * wastafel" mengurangi; tanpa label (atau `none`: "kamar mandinya jadi 4") nilainya absolut.
 */
export const MUTATION_OPS = ['add', 'remove'] as const;
export type MutationOpLabel = (typeof MUTATION_OPS)[number];

/**
 * Jenis KASUS instalasi (P16-14) — sama persis dengan `CaseId` di `packages/engineering`; modul ini
 * tidak boleh mengimpor engineering, jadi daftarnya ditulis ulang dan dijaga tes `context`.
 */
export const USE_CASES = [
  'residential_clean_water',
  'multistorey_building_water',
  'residential_cluster',
  'irrigation',
  'pump_transfer',
  'gravity_drainage',
  'stormwater',
  'culvert',
  'well_distribution',
  'fish_pond',
  'hydroponic',
  'livestock_water',
  'swimming_pool',
  'water_supply_network',
  'sewerage',
] as const;
export type UseCaseLabel = (typeof USE_CASES)[number];

/**
 * Ukuran paling ujung yang diminta pesan (P31-01): "paling kecil berapa?", "yang terbesar ada
 * ukuran apa?". Sebelumnya hanya perencana giliran yang bisa membacanya — satu panggilan model
 * ±10 detik di CPU untuk satu kata. Sebagai katalog contoh, ia dibaca dari data tanpa model
 * generatif, dan bisa ditambah tanpa mengubah kode.
 */
export const EXTREMES = ['smallest', 'largest'] as const;
export type ExtremeLabel = (typeof EXTREMES)[number];

/**
 * Pesan ini meminta hitungannya dibuat sekarang (P31-59). Katalognya sendiri, bukan satu intent:
 * satu pesan bisa sekaligus menyatakan nilai DAN meminta dihitung ("airnya dari toren atas, itung
 * aja"), dan intent pesan itu adalah pernyataan kebutuhan — sehingga permintaan menghitungnya
 * hilang dan jawabannya menanyakan lagi data yang sudah punya anggapan (produksi 2026-10-27).
 */
export const COMPUTE_REQUESTS = ['compute'] as const;
export type ComputeRequestLabel = (typeof COMPUTE_REQUESTS)[number];

/**
 * Pesan ini meminta klaim ukuran yang sudah ada DINILAI (P32-10): "tukang saya bilang pipa 1/2
 * inci cukup buat 3 lantai, bener ga?". Katalognya sendiri karena pesannya sekaligus menyatakan
 * kebutuhan — intentnya pernyataan kebutuhan, sehingga permintaan menilainya hilang dan yang
 * keluar formulir data (produksi 2026-11-02).
 */
export const CLAIM_CHECKS = ['check'] as const;
export type ClaimCheckLabel = (typeof CLAIM_CHECKS)[number];

/**
 * Pesan ini meminta yang murah atau hemat (P32-17). Katalognya sendiri karena pesannya sekaligus
 * menyatakan kebutuhan — di produksi 2026-11-02 "aku mau pipa yang murah aja buat kos 10 kamar"
 * hanya dicatat sebagai kos, dan permintaan murahnya tidak dijawab sama sekali.
 */
export const SAVING_REQUESTS = ['cheaper'] as const;
export type SavingRequestLabel = (typeof SAVING_REQUESTS)[number];

/**
 * Pesan ini menanyakan DASAR angka yang sudah dihitung (P32-26): "kenapa ukurannya segitu?".
 * Katalognya sendiri karena intentnya tetap permintaan penjelasan, dan tanpa pembeda ini
 * jawabannya sama persis dengan pertanyaan "ukurannya berapa" — lalu dinilai ulangan dan
 * dijawab "itu yang saya jelaskan di jawaban sebelumnya" (produksi 2026-11-02).
 */
export const REASON_REQUESTS = ['reason'] as const;
export type ReasonRequestLabel = (typeof REASON_REQUESTS)[number];

/**
 * Yang dibicarakan tentang HASIL hitungan yang baru keluar (P42-36). Dipakai hanya bila
 * percakapannya punya solusi yang masih berlaku; jawabannya dari solusi itu.
 */
export const RESULT_QUESTIONS = [
  'enough',
  'size_doubt',
  'try_size',
  'rods',
  'fittings',
  'pump',
  'pressure',
  'included',
  'overview',
] as const;
export type ResultQuestionLabel = (typeof RESULT_QUESTIONS)[number];

/**
 * Potongan pesan yang MEMILIH bahan pipa yang disebutnya (P42-45): "pakai hdpe aja" memilih, "bisa
 * pakai hdpe ngga" menanyakan kecocokannya. Nama bahannya dari kosakata; katalog ini hanya membedakan keduanya.
 */
export const MATERIAL_CHOICES = ['choose', 'ask'] as const;
export type MaterialChoiceLabel = (typeof MATERIAL_CHOICES)[number];

/**
 * Ubahan atas kasus bangunan yang sedang dihitung (P42-58): tinggi atau letak toren, dan jenis
 * pekerjaan pada pipa yang sudah terpasang. Angkanya dibaca parser nilai; katalog ini hanya
 * mengatakan apa yang diminta berubah.
 */
export const CASE_CHANGES = [
  'tank_set',
  'tank_raise',
  'tank_lower',
  'tank_floor',
  'tank_what_if',
  'replace_partial',
  'replace_all',
  'extend',
] as const;
export type CaseChangeLabel = (typeof CASE_CHANGES)[number];

/** Nama katalog data → label yang sah di dalamnya. */
export const CATALOG_LABELS: Readonly<Record<string, readonly string[]>> = {
  intent: FINE_INTENTS,
  depth: DEPTHS,
  format: FORMATS,
  'company-topic': COMPANY_TOPICS,
  'product-aspect': PRODUCT_ASPECTS,
  'knowledge-topic': KNOWLEDGE_TOPICS,
  'mutation-op': MUTATION_OPS,
  'use-case': USE_CASES,
  extreme: EXTREMES,
  'compute-request': COMPUTE_REQUESTS,
  'claim-check': CLAIM_CHECKS,
  'saving-request': SAVING_REQUESTS,
  'reason-request': REASON_REQUESTS,
  'result-question': RESULT_QUESTIONS,
  'material-choice': MATERIAL_CHOICES,
  'case-change': CASE_CHANGES,
};
export type CatalogName = keyof typeof CATALOG_LABELS;

export function isFollowUp(intent: FineIntent | null | undefined): boolean {
  return intent !== null && intent !== undefined && intent.startsWith('follow_up_');
}

export function isRequirement(intent: FineIntent | null | undefined): boolean {
  return (
    intent === 'requirement_building' ||
    intent === 'requirement_irrigation' ||
    intent === 'requirement_technical' ||
    intent === 'requirement_mutation' ||
    intent === 'clarification_answer'
  );
}

export function isProductQuestion(intent: FineIntent | null | undefined): boolean {
  return (
    intent === 'product_concept' ||
    intent === 'product_comparison' ||
    intent === 'product_spec' ||
    intent === 'product_range' ||
    intent === 'price_question' ||
    intent === 'use_question' ||
    intent === 'knowledge_question' ||
    intent === 'advice_request'
  );
}

/** Pertanyaan tentang bahan/komponen itu sendiri (definisi, perbandingan) — bukan cara/aspek. */
export function isConceptual(intent: FineIntent | null | undefined): boolean {
  return intent === 'product_concept' || intent === 'product_comparison';
}

/** Pesan yang mengantar atau menanggapi percakapan tanpa menyebut apa yang ditanyakan. */
export function isEmptyHanded(
  intent: FineIntent | null | undefined,
): intent is 'question_opener' | 'confused' {
  return intent === 'question_opener' || intent === 'confused';
}

export function isSocial(
  intent: FineIntent | null | undefined,
): intent is 'thanks' | 'ack' | 'bye' | 'complaint' | 'question_opener' | 'confused' {
  return (
    intent === 'thanks' ||
    intent === 'ack' ||
    intent === 'bye' ||
    intent === 'complaint' ||
    isEmptyHanded(intent)
  );
}

/** Lanjutan yang hanya mengubah BENTUK/KEDALAMAN jawaban — bukan memilih di antara pilihan. */
export function isPresentationFollowUp(intent: FineIntent | null | undefined): boolean {
  return (
    intent === 'follow_up_more' ||
    intent === 'follow_up_brief' ||
    intent === 'follow_up_reformat' ||
    intent === 'follow_up_reference'
  );
}
