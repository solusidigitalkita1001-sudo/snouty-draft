/**
 * Teks layar konsultasi (layar 02), apa adanya dari desain — satu modul siap i18n.
 *
 * Kalimat batas rekomendasi TIDAK BOLEH diparafrase: ia membawa janji kebijakan
 * ("panduan perencanaan, bukan sertifikasi teknis"), bukan sekadar redaksi
 * (docs/DESIGN_IMPLEMENTATION.md §10).
 */

import { ANALYSIS_STAGE_LABELS, type AnalysisStage } from '@snouty/shared-types';
import type { Locale } from '@snouty/shared-types';
import { pickCopy, type CopyShape } from '../copy';

export const CHAT_COPY = {
  brand: { name: 'SNOUTY', kicker: 'Pralon Assistant' },
  newConversation: 'Konsultasi Baru',
  historyTitle: 'Riwayat',
  collapsePanel: 'Ciutkan panel',
  expandPanel: 'Buka panel kebutuhan & solusi',
  /** Tamu tidak melihat riwayat — ajakan, bukan daftar kosong. */
  historyGuest: 'Daftar akun untuk menyimpan dan membuka kembali konsultasi Anda.',
  historyEmpty: 'Belum ada konsultasi lain.',
  historySearch: 'Cari konsultasi',
  historyNoMatch: 'Tidak ada konsultasi dengan judul itu.',
  rating: {
    up: 'Membantu',
    down: 'Kurang membantu',
    why: 'Apa yang kurang?',
    reasons: {
      wrong: 'Isinya salah',
      off_topic: 'Bukan yang saya tanya',
      incomplete: 'Kurang lengkap',
      unclear: 'Sulit dipahami',
    },
    failed: 'Penilaiannya belum tersimpan. Coba lagi sebentar.',
  },
  deleteConversation: (title: string) => `Hapus percakapan "${title}"`,
  deleted: 'Percakapan dihapus.',
  undo: 'Urungkan',
  deleteFailed: 'Percakapan belum bisa dihapus. Coba lagi sebentar lagi.',
  saveSolution: 'Simpan',
  saveShort: 'Simpan',
  saved: 'Tersimpan',
  saveFailed: 'Konsultasi belum bisa disimpan. Coba lagi sebentar lagi.',
  gate: {
    title: 'Simpan konsultasi ini ke akun Anda',
    body: 'Dengan akun, konsultasi ini tersimpan dan bisa dibuka lagi kapan saja dari riwayat. Percakapan dan kebutuhan yang sudah Anda isi ikut pindah, jadi tidak perlu diulang.',
    register: 'Daftar akun',
    login: 'Masuk',
    later: 'Nanti saja',
  },
  /** Gate untuk "minta dihubungi" (P26-04): sales menghubungi orang yang dikenal. */
  gateContact: {
    title: 'Masuk dulu supaya tim Pralon bisa menghubungi Anda',
    body: 'Tim Pralon menghubungi lewat email atau nomor HP di akun Anda. Percakapan ini ikut pindah, jadi tidak perlu cerita ulang.',
  },
  salesContact: {
    solution: 'Hubungi Pralon',
    solutionShort: 'Hubungi',
    price: 'Minta penawaran tim Pralon',
    sending: 'Mengirim…',
    sent: 'Tim Pralon akan menghubungi Anda',
    failed: 'Belum terkirim, coba lagi',
  },
  /** Teks di samping maskot selama jawaban ditunggu — lihat `thinking-phase.ts`. */
  thinkingPhase: {
    reading: 'Membaca pesan Anda',
    thinking: 'Sedang memikirkannya',
    writing: 'Menulis jawaban',
    almost: 'Sebentar lagi selesai',
  },
  calculating: 'Menghitung ukuran pipa',
  solutionReadyNote: 'Hitungannya sudah jadi.',
  readyToAnalyze: 'Datanya sudah cukup untuk dihitung.',
  toast: {
    title: 'Solusi tersimpan',
    sub: 'Terima kasih! Buka lagi kapan saja dari Riwayat.',
  },
  /** Judul dan sub overlay analisis prototipe, per keadaan. */
  analysis: {
    running: { title: 'Menyusun solusi Anda', sub: 'Biasanya selesai dalam beberapa detik.' },
    done: {
      title: 'Solusi siap!',
      sub: 'Membuka rekomendasi, produk, skema, dan estimasi material.',
    },
    failed: {
      title: 'Gagal menyusun rekomendasi',
      sub: 'Koneksi ke katalog Pralon terputus di tengah analisis. Kebutuhan Anda tetap tersimpan, jadi tidak perlu mengetik ulang.',
    },
    /** Sesi akun berakhir dan tidak bisa dipulihkan otomatis — bukan masalah katalog. */
    sessionExpired:
      'Sesi Anda sudah berakhir. Masuk lagi, lalu tekan Susun rekomendasi — kebutuhan Anda tetap tersimpan.',
  },
  /** Placeholder berbeda antara layar sambutan dan lanjutan percakapan — dari prototipe. */
  composerPlaceholder: 'Contoh: Saya bangun rumah 2 lantai, 3 kamar mandi, toren di atap…',
  /** Di ponsel contoh yang panjang melipat jadi tiga baris dan baris terakhirnya terpotong. */
  composerPlaceholderWelcomeMobile: 'Contoh: rumah 2 lantai, 3 kamar mandi, toren atap',
  composerPlaceholderChat: 'Tulis jawaban atau tambahan detail…',
  composerPlaceholderMobile: 'Tulis jawaban…',

  /** Layar sambutan di dalam ruang konsultasi (prototipe, state `isWelcome`). */
  welcome: {
    /* Teks gelembung dari prototipe (`welcomeBubble`), bukan dari board. */
    bubble: 'Halo! Ceritakan rumahmu, biar aku hitung pipanya.',
    sleepBubble: 'Zzz… ketik saja, aku langsung bangun.',
    headline: 'Ceritakan bangunan Anda, kami hitungkan pipanya.',
  },

  headerTitle: 'Konsultasi',
  headerWelcomeTitle: 'Konsultasi Baru',
  // Badge versi katalog ("KATALOG PRALON · erp-…") dihapus 2026-10-06 atas keputusan pemilik:
  // label impor adalah urusan back-office, bukan teks untuk pengguna.
  /** Teks di bawah meter kelengkapan (salinan desain; dulu literal di komponen). */
  meterNote: {
    complete: 'Data inti sudah lengkap. Nilai yang tidak diberikan tetap ditandai sebagai asumsi.',
    remaining: (missing: number) =>
      `${missing} kelompok data lagi sebelum SNOUTY dapat menyusun rekomendasi.`,
  },
  solutionReady: 'Solusi siap',
  /** Judul percakapan aktif, diturunkan dari kebutuhan (prototipe `titleFrom`). */
  titleFor: (building: string | null, floors: number | null) => {
    if (building === 'industrial') return 'Pabrik — jalur air proses';
    if (building === 'boarding_house') return 'Rumah kos — instalasi air bersih';
    if (building === 'public_building')
      return floors !== null
        ? `Sekolah / klinik ${floors} lantai — konsultasi baru`
        : 'Sekolah / klinik — konsultasi baru';
    if (building === 'place_of_worship')
      return floors !== null
        ? `Tempat ibadah ${floors} lantai — konsultasi baru`
        : 'Tempat ibadah — konsultasi baru';
    // Toko, kantor, masjid, sekolah: bangunan komersial ringan, bukan "Rumah" (laporan pemilik 2026-10-08).
    if (building === 'light_commercial')
      return floors !== null
        ? `Bangunan ${floors} lantai — konsultasi baru`
        : 'Bangunan komersial — konsultasi baru';
    // Jenis belum diketahui → "Bangunan", bukan "Rumah" (laporan pemilik 2026-10-09: gedung 12 lantai).
    if (floors !== null && building === 'residential')
      return `Rumah ${floors} lantai — konsultasi baru`;
    if (floors !== null) return `Bangunan ${floors} lantai — konsultasi baru`;
    return 'Konsultasi baru';
  },

  collapseSidebar: 'Ciutkan sidebar',
  expandSidebar: 'Buka sidebar',
  newShort: 'Baru',
  menu: 'Riwayat',
  menuTitle: 'Riwayat konsultasi',
  /** Tombol tutup drawer sidebar di layar sempit (OQ-51). */
  closeDrawer: 'Tutup menu',
  activeStatus: {
    inProgress: 'Sedang berlangsung',
    ready: 'Solusi siap',
    reopened: 'Dibuka kembali',
  },
  footer: {
    guestName: 'Tamu',
    guestRole: 'Belum masuk',
    login: 'Masuk',
    register: 'Daftar',
    role: 'Pelanggan',
    account: 'Akun',
    dashboard: 'Dashboard prospek',
    myLeads: 'Prospek saya',
  },
  newMessagesBelow: 'Pesan baru ↓',
  closePanel: 'Tutup panel',
  analyzeCta: 'Susun rekomendasi',
  followUps: {
    title: 'Lanjutkan percakapan',
    items: (mainSize: string) => [
      'Kalau kamar mandi saya tambah satu?',
      `Kenapa pakai ukuran ${mainSize} di jalur utama?`,
      'Kalau torennya di lantai 3?',
      'Produknya tersedia ukuran apa saja?',
    ],
  },
  mobileNeeds: (n: number) => `Kebutuhan (${n})`,
  panelEdit: 'Ubah',
  panelDone: 'Selesai',
  panelSaving: 'Menyimpan…',
  panelEditFailed: 'Perubahan belum tersimpan. Coba lagi.',
  mobileSend: '→',

  /** Kartu "Yang sudah saya pahami" — grid 3 kolom, badge hijau jumlah data. */
  understood: {
    title: 'Yang sudah saya pahami',
    readCount: (n: number) => `${n} data terbaca`,
  },

  /** Rail panel terciut: teks vertikal. */
  railLabel: 'Kebutuhan & solusi',
  railUnit: 'Data',
  send: 'Kirim',
  panelTitle: 'Panel Solusi',
  requirementsLabel: 'Kebutuhan Anda',
  completenessLabel: 'Kelengkapan data',
  boundaryTitle: 'Batas rekomendasi',
  // Janji kebijakan — jangan diparafrase.
  boundaryBody:
    'Solusi ini panduan perencanaan, bukan sertifikasi teknis. Untuk pelaksanaan, rencana akhir sebaiknya diperiksa bersama instalatur atau tim teknis Pralon.',
  analysisFooter:
    'SNOUTY hanya mencocokkan dengan katalog Pralon. Nilai yang tidak tersedia ditandai sebagai estimasi.',
  rateLimited: (minutes: number, registeredMax: number | null) =>
    registeredMax !== null
      ? `Batas pesan tamu untuk satu jam sudah tercapai. Coba lagi dalam ±${minutes} menit, atau daftar akun gratis — akun terdaftar bisa mengirim sampai ${registeredMax} pesan per jam.`
      : `Batas pesan untuk satu jam sudah tercapai. Coba lagi dalam ±${minutes} menit.`,
  llmUnavailable:
    'Pemahaman bahasa sedang tidak tersedia. Coba lagi sebentar — percakapan Anda tetap tersimpan.',
  /** Analisis butuh angka yang belum diketahui (P25-05) — bukan gangguan layanan. */
  analysisNeedsData:
    'Hitungannya butuh beberapa angka lagi. Jawab pertanyaan di chat dulu — perkiraan kasar pun cukup.',
  /** Giliran berakhir tanpa teks maupun kartu (tahap gagal di server). */
  emptyReply:
    'Saya belum bisa membaca pesan itu. Coba tulis ulang dengan jumlah lantai, kamar mandi, dan sumber airnya.',
  emptyState: 'Ceritakan kebutuhan Anda seperti berbicara dengan konsultan. Tanpa istilah teknis.',

  /** Layar 08 — kriteria netral saat pertanyaan kompetitor ditolak dibandingkan. */
  criteriaTitle: 'Kriteria yang sebaiknya diperiksa',

  /** Layar 11 — validasi teknis / belum didukung. */
  /** Kartu produk dari jawaban pengetahuan produk — belum ada di desain (OQ-21). */
  productCards: {
    title: 'Produk Pralon terkait',
    open: 'Lihat detail',
  },
  /**
   * Kartu video Instagram Pralon di bawah jawaban (P41-03) — belum ada di desain. Judul umum
   * dipakai bila caption videonya tidak layak jadi judul.
   */
  videoCards: {
    title: 'Video dari Pralon',
    topic: { product: 'Kenal produk', installation: 'Cara pasang', usage: 'Cara pakai' },
    untitled: {
      product: 'Video produk Pralon',
      installation: 'Video pemasangan pipa Pralon',
      usage: 'Video pemakaian pipa Pralon',
    },
    open: 'Tonton di Instagram',
    newTab: 'dibuka di tab baru',
    thumbnailAlt: (title: string) => `Cuplikan video: ${title}`,
  },
  /** Alasan handoff dari kartu CTA jawaban produk (tombol "Kirim ke tim teknis Pralon"). */
  contactTechnicalReason: 'Pertanyaan produk Pralon dari percakapan',
  unsupported: {
    title: 'Kebutuhan ini membutuhkan pengecekan teknis lebih lanjut',
    capturedLabel: 'Yang sudah saya catat',
    sendToTechnical: 'Kirim ke tim teknis Pralon',
    sending: 'Mengirim…',
    sent: 'Sudah dikirim ke tim teknis',
    slaNote: (hours: number) => `Tim teknis Pralon biasanya menanggapi dalam ${hours} jam kerja.`,
  },

  /** Layar 03 — kartu klarifikasi bernomor. */
  clarificationTitle: 'Agar saya tidak menebak',
  /** Label chip "belum tahu"; nilai yang dikirim ke API tetap 'Belum tahu' (protokol). */
  unknownOption: 'Belum tahu',
  skipToDefaults: 'Lewati dan gunakan asumsi standar',
  /** Layar solusi (prototipe `tabDefs`): tab menggantikan aliran chat. */
  solutionTabs: [
    { id: 'ringkasan', label: 'Ringkasan' },
    { id: 'produk', label: 'Produk Pralon' },
    { id: 'skema', label: 'Denah' },
    { id: 'material', label: 'Estimasi Material' },
  ] as const,
  /** Bolak-balik chat ↔ solusi — bukan dari prototipe (di sana lanjutan dirender di layar solusi); minimal. */
  backToChat: '← Percakapan',
  viewSolution: 'Lihat solusi',
  /** Kartu klarifikasi: jawaban ditampung, dikirim sekali (keputusan pemilik 2026-10-06). */
  sendAnswers: 'Kirim jawaban',
  optionalInput: 'boleh dikosongkan',
  /** Tombol yang membuka isian angka pada pertanyaan berpilihan dengan beberapa kelompok isian. */
  enterOwn: 'Isi sendiri',
  clarifyFailed: 'Jawaban belum tersimpan. Coba lagi.',
  /** Tombol overlay analisis — hanya saat gagal (prototipe). */
  analysisRetry: 'Coba lagi',
  analysisBack: 'Kembali ke percakapan',
} as const;

/** Label lima tahap, dirender apa adanya dari `ANALYSIS_STAGE_LABELS`. */
export const STAGE_ORDER: readonly AnalysisStage[] = [
  'UNDERSTANDING',
  'ANALYZING_INSTALLATION',
  'MATCHING_PRODUCTS',
  'COMPOSING',
  'PREPARING_SCHEMATIC',
];

const ANALYSIS_STAGE_LABELS_EN: Record<AnalysisStage, string> = {
  UNDERSTANDING: 'Understanding your needs',
  ANALYZING_INSTALLATION: 'Analyzing the installation',
  MATCHING_PRODUCTS: 'Matching Pralon products',
  COMPOSING: 'Composing the recommendation',
  PREPARING_SCHEMATIC: 'Preparing the schematic',
};

export function stageLabel(stage: AnalysisStage, locale: Locale = 'id'): string {
  return locale === 'en' ? ANALYSIS_STAGE_LABELS_EN[stage] : ANALYSIS_STAGE_LABELS[stage];
}

/** English twin of `CHAT_COPY` — same keys, same shape (enforced by `CopyShape`). */
export const CHAT_COPY_EN: CopyShape<typeof CHAT_COPY> = {
  brand: { name: 'SNOUTY', kicker: 'Pralon Assistant' },
  newConversation: 'New Consultation',
  historyTitle: 'History',
  collapsePanel: 'Collapse panel',
  expandPanel: 'Open needs & solution panel',
  historyGuest: 'Sign up to save and reopen your consultations.',
  historyEmpty: 'No other consultations yet.',
  historySearch: 'Search consultations',
  historyNoMatch: 'No consultation has that title.',
  rating: {
    up: 'Helpful',
    down: 'Not helpful',
    why: 'What was off?',
    reasons: {
      wrong: 'It is wrong',
      off_topic: 'Not what I asked',
      incomplete: 'Incomplete',
      unclear: 'Hard to understand',
    },
    failed: 'Your rating was not saved. Please try again shortly.',
  },
  deleteConversation: (title: string) => `Delete conversation "${title}"`,
  deleted: 'Conversation deleted.',
  undo: 'Undo',
  deleteFailed: "The conversation couldn't be deleted. Try again in a moment.",
  saveSolution: 'Save',
  saveShort: 'Save',
  saved: 'Saved',
  saveFailed: "The consultation couldn't be saved. Try again in a moment.",
  gate: {
    title: 'Save this consultation to your account',
    body: 'With an account, this consultation is saved and can be reopened any time from your history. The conversation and the requirements you have entered move with it, so nothing needs repeating.',
    register: 'Sign up',
    login: 'Log in',
    later: 'Not now',
  },
  gateContact: {
    title: 'Sign in so the Pralon team can reach you',
    body: 'The Pralon team gets in touch by the email or phone number on your account. This conversation moves with you, so nothing needs repeating.',
  },
  salesContact: {
    solution: 'Ask the Pralon team to contact me',
    solutionShort: 'Contact',
    price: 'Ask the Pralon team for a quote',
    sending: 'Sending…',
    sent: 'The Pralon team will contact you',
    failed: 'Not sent, try again',
  },
  thinkingPhase: {
    reading: 'Reading your message',
    thinking: 'Thinking it through',
    writing: 'Writing the answer',
    almost: 'Almost done',
  },
  calculating: 'Calculating pipe sizes',
  solutionReadyNote: 'The calculation is ready.',
  readyToAnalyze: 'There is enough data to calculate.',
  toast: {
    title: 'Solution saved',
    sub: 'Thank you! Reopen it any time from History.',
  },
  analysis: {
    running: { title: 'Putting your solution together', sub: 'Usually done within a few seconds.' },
    done: {
      title: 'Solution ready!',
      sub: 'Opening the recommendation, products, schematic, and material estimate.',
    },
    failed: {
      title: 'Could not compose the recommendation',
      sub: 'The connection to the Pralon catalog dropped during the analysis. Your needs are still saved, so there is no need to retype them.',
    },
    sessionExpired:
      'Your session has ended. Sign in again, then press Compose recommendation — your needs are still saved.',
  },
  composerPlaceholder:
    'Example: I am building a 2-storey house, 3 bathrooms, water tank on the roof…',
  composerPlaceholderWelcomeMobile: 'Example: 2-storey house, 3 bathrooms, roof tank',
  composerPlaceholderChat: 'Type your answer or add details…',
  composerPlaceholderMobile: 'Type your answer…',

  welcome: {
    bubble: "Hi! Tell me about your house, and I'll work out the pipes.",
    sleepBubble: "Zzz… just start typing, I'll wake right up.",
    headline: 'Tell us about your building, we work out the pipes.',
  },

  headerTitle: 'Consultation',
  headerWelcomeTitle: 'New Consultation',
  meterNote: {
    complete: 'Core data is complete. Values you did not provide are still marked as assumptions.',
    remaining: (missing: number) =>
      `${missing} more data group${missing > 1 ? 's' : ''} before SNOUTY can draft a recommendation.`,
  },
  solutionReady: 'Solution ready',
  titleFor: (building: string | null, floors: number | null) => {
    if (building === 'industrial') return 'Factory — process water line';
    if (building === 'boarding_house') return 'Boarding house — clean water installation';
    if (building === 'public_building')
      return floors !== null
        ? `${floors}-storey school / clinic — new consultation`
        : 'School / clinic — new consultation';
    if (building === 'place_of_worship')
      return floors !== null
        ? `${floors}-storey place of worship — new consultation`
        : 'Place of worship — new consultation';
    if (building === 'light_commercial')
      return floors !== null
        ? `${floors}-storey building — new consultation`
        : 'Commercial building — new consultation';
    if (floors !== null) return `${floors}-storey house — new consultation`;
    return 'New consultation';
  },

  collapseSidebar: 'Collapse sidebar',
  expandSidebar: 'Open sidebar',
  newShort: 'New',
  menu: 'History',
  menuTitle: 'Consultation history',
  closeDrawer: 'Close menu',
  activeStatus: {
    inProgress: 'In progress',
    ready: 'Solution ready',
    reopened: 'Reopened',
  },
  footer: {
    guestName: 'Guest',
    guestRole: 'Not signed in',
    login: 'Sign in',
    register: 'Sign up',
    role: 'Customer',
    account: 'Account',
    dashboard: 'Prospect dashboard',
    myLeads: 'My prospects',
  },
  newMessagesBelow: 'New messages ↓',
  closePanel: 'Close panel',
  analyzeCta: 'Compose recommendation',
  followUps: {
    title: 'Continue the conversation',
    items: (mainSize: string) => [
      'What if I add one more bathroom?',
      `Why use ${mainSize} on the main line?`,
      'What if the tank is on the 3rd floor?',
      'What sizes is the product available in?',
    ],
  },
  mobileNeeds: (n: number) => `Needs (${n})`,
  panelEdit: 'Edit',
  panelDone: 'Done',
  panelSaving: 'Saving…',
  panelEditFailed: 'Changes were not saved. Please try again.',
  mobileSend: '→',

  understood: {
    title: "What I've understood so far",
    readCount: (n: number) => `${n} data read`,
  },

  railLabel: 'Needs & solution',
  railUnit: 'Data',
  send: 'Send',
  panelTitle: 'Solution Panel',
  requirementsLabel: 'Your needs',
  completenessLabel: 'Data completeness',
  boundaryTitle: 'Recommendation boundary',
  boundaryBody:
    'This solution is planning guidance, not a technical certification. For implementation, the final plan should be reviewed with an installer or the Pralon technical team.',
  analysisFooter:
    'SNOUTY only matches against the Pralon catalog. Values that are not available are marked as estimates.',
  rateLimited: (minutes: number, registeredMax: number | null) =>
    registeredMax !== null
      ? `The guest message limit for this hour has been reached. Try again in about ${minutes} minutes, or create a free account — registered accounts can send up to ${registeredMax} messages an hour.`
      : `The message limit for this hour has been reached. Try again in about ${minutes} minutes.`,
  llmUnavailable:
    'Language understanding is temporarily unavailable. Please try again shortly — your conversation is still saved.',
  analysisNeedsData:
    'The calculation needs a few more numbers. Answer the questions in the chat first — a rough estimate is enough.',
  emptyReply:
    'I could not read that message. Try again with the number of floors, bathrooms, and the water source.',
  emptyState: 'Describe your needs as if talking to a consultant. No technical terms needed.',

  criteriaTitle: 'Criteria worth checking',

  productCards: {
    title: 'Related Pralon products',
    open: 'View details',
  },
  videoCards: {
    title: 'Videos from Pralon',
    topic: { product: 'About the product', installation: 'How to install', usage: 'How to use' },
    untitled: {
      product: 'Pralon product video',
      installation: 'Pralon pipe installation video',
      usage: 'Pralon pipe usage video',
    },
    open: 'Watch on Instagram',
    newTab: 'opens in a new tab',
    thumbnailAlt: (title: string) => `Video still: ${title}`,
  },
  contactTechnicalReason: 'Pralon product question from the conversation',
  unsupported: {
    title: 'This need requires further technical checking',
    capturedLabel: "WHAT I'VE NOTED",
    sendToTechnical: 'Send to the Pralon technical team',
    sending: 'Sending…',
    sent: 'Sent to the technical team',
    slaNote: (hours: number) =>
      `The Pralon technical team usually responds within ${hours} working hours.`,
  },

  clarificationTitle: "SO I DON'T HAVE TO GUESS",
  unknownOption: 'Not sure',
  skipToDefaults: 'Skip and use standard assumptions',
  solutionTabs: [
    { id: 'ringkasan', label: 'Summary' },
    { id: 'produk', label: 'Pralon Products' },
    { id: 'skema', label: 'Layout' },
    { id: 'material', label: 'Material Estimate' },
  ],
  backToChat: '← Conversation',
  viewSolution: 'View solution',
  sendAnswers: 'Send answers',
  optionalInput: 'can be left empty',
  enterOwn: 'Enter my own',
  clarifyFailed: 'Answers were not saved. Please try again.',
  analysisRetry: 'Try again',
  analysisBack: 'Back to conversation',
};

export function chatCopy(locale: Locale): CopyShape<typeof CHAT_COPY> {
  return pickCopy(locale, CHAT_COPY, CHAT_COPY_EN);
}
