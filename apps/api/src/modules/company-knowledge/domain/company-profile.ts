/**
 * Pengetahuan PERUSAHAAN — terpisah dari pengetahuan produk (Fase 16).
 *
 * Pertanyaan "Pralon itu apa?", "company profile PT Pralon", "sejarahnya?" dijawab dari sini,
 * bukan dari katalog produk. Hanya bagian yang TERVERIFIKASI yang pernah ditampilkan; bagian
 * yang belum ada sumbernya disebut sebagai "belum bisa saya verifikasi", tidak dikarang.
 *
 * Sumber tiap bagian tercatat di `source` (docs/OPEN_QUESTIONS.md OQ-54): materi internal HRGA, situs
 * resmi, dan dua terbitan yang bisa diperiksa. Tahun yang sumbernya bertentangan tidak ditampilkan.
 */
import type { Locale } from '@snouty/shared-types';

export type CompanySectionId =
  | 'overview'
  | 'business_focus'
  | 'product_categories'
  | 'markets'
  | 'manufacturing'
  | 'certifications'
  | 'quality'
  | 'vision'
  | 'mission'
  | 'distribution'
  | 'contact'
  | 'milestones'
  | 'milestone_details'
  | 'sustainability'
  | 'affiliations'
  | 'ownership'
  | 'website';

export interface Bilingual {
  readonly id: string;
  readonly en: string;
}

export interface CompanySection {
  readonly id: CompanySectionId;
  readonly text: Bilingual;
  /** Dokumen/sumber yang membuktikannya — wajib; bagian tanpa sumber tidak boleh ada. */
  readonly source: string;
}

export const COMPANY_NAME = 'PT Pralon';
export const COMPANY_BRAND = 'Pralon';
export const OFFICIAL_DOMAIN = 'pralon.co.id';

/** Urutan tampil dan label per bagian. */
// Urutan = urutan tampil; kedalaman "standar" membuka tiga bagian pertama, jadi "Pralon itu apa?"
// dijawab ikhtisar → fokus bisnis → ragam produk dari katalog, bukan sejarah lebih dulu.
export const SECTION_LABELS: Readonly<Record<CompanySectionId, Bilingual>> = {
  overview: { id: 'Profil perusahaan', en: 'Company profile' },
  business_focus: { id: 'Fokus bisnis', en: 'Business focus' },
  product_categories: { id: 'Produk dan solusi', en: 'Products and solutions' },
  markets: { id: 'Pasar dan aplikasi', en: 'Markets and applications' },
  manufacturing: { id: 'Pabrik dan fasilitas', en: 'Manufacturing and facilities' },
  quality: { id: 'Komitmen mutu', en: 'Quality commitments' },
  certifications: { id: 'Standar dan sertifikasi', en: 'Standards and certifications' },
  milestones: { id: 'Sejarah', en: 'History' },
  milestone_details: { id: 'Sejarah lengkap', en: 'Detailed history' },
  distribution: { id: 'Distribusi', en: 'Distribution' },
  vision: { id: 'Visi', en: 'Vision' },
  mission: { id: 'Misi', en: 'Mission' },
  sustainability: { id: 'Keberlanjutan', en: 'Sustainability' },
  affiliations: { id: 'Afiliasi', en: 'Affiliations' },
  ownership: { id: 'Kepemilikan', en: 'Ownership' },
  contact: { id: 'Kontak dan kanal resmi', en: 'Contact and official channels' },
  website: { id: 'Situs resmi', en: 'Official website' },
};

export const SECTION_ORDER = Object.keys(SECTION_LABELS) as readonly CompanySectionId[];

/**
 * Bagian statis yang terverifikasi. `product_categories` tidak di sini: ia dibangun dari katalog
 * aktif saat dijawab, supaya selalu sama dengan yang dilihat di pencarian produk.
 */
/**
 * Sumber materi internal (OQ-54, 2026-10-07): "Snouty Product Knowledge Master — uPVC PRALON"
 * v1.0, disusun pemilik bersama HRGA dari deck product knowledge & BIMTEK
 * (`data/company/Snouty_Product_Knowledge_Master.md`). Dokumen itu sendiri menandai sejarah
 * "pelopor/pertama" dan nomor sertifikat sebagai perlu validasi korporat — yang diambil di sini
 * hanya yang disebut konsisten, dan tanpa angka yang ditandai konflik.
 */
const KNOWLEDGE_MASTER = 'Snouty Product Knowledge Master v1.0 (materi internal HRGA, 2026-10)';
/** Situs resmi (halaman About Us), dibaca lewat mesin pencari 2026-12-30: situsnya menolak akses otomatis. */
const OFFICIAL_SITE = 'pralon.co.id/about-us dan pralon.com/about-pralon (2026-12-30)';
const SWA = 'SWA, "Pralon, Pelopor Pipa Paralon di Indonesia" (swa.co.id/read/229920)';
const CAMPUS_REPORT = 'Laporan magang UMN di PT Pralon, Bab II (kc.umn.ac.id/39007)';

export const SECTIONS: readonly CompanySection[] = [
  {
    id: 'overview',
    text: {
      id: 'PT Pralon adalah produsen **sistem perpipaan** di Indonesia, untuk air bersih, air minum, air buangan, dan kebutuhan instalasi lainnya.',
      en: 'PT Pralon is a **piping-system** manufacturer in Indonesia, for clean water, drinking water, drainage, and other installation needs.',
    },
    source: `${KNOWLEDGE_MASTER} §5, §29; katalog produk Pralon aktif (impor ERP 2026-10-06)`,
  },
  {
    id: 'business_focus',
    text: {
      id: 'Produknya:\n\n- **Pipa uPVC PRALON**: standar (kelas AW, D, C), JIS (VP, VU), dan SNI untuk air minum serta air buangan\n- **Pipa uPVC PIPPO**: kelas AW dan D\n- **Pipa HDPE**\n- **Conduit dan subduct**: untuk listrik dan telekomunikasi, termasuk High Impact Conduit (HIC)\n- **Pipa jacking**\n- **Fitting injeksi uPVC** dan **solvent cement**\n\nuPVC adalah PVC tanpa plasticizer: kaku, ringan, tahan karat, licin di bagian dalam, dan tidak menghantarkan listrik.',
      en: 'The products:\n\n- **PRALON uPVC pipe**: standard (classes AW, D, C), JIS (VP, VU), and SNI for drinking water and drainage\n- **PIPPO uPVC pipe**: classes AW and D\n- **HDPE pipe**\n- **Conduit and subduct**: for electrical and telecom lines, including High Impact Conduit (HIC)\n- **Jacking pipe**\n- **Injection-moulded uPVC fittings** and **solvent cement**\n\nuPVC is PVC without plasticizer: rigid, light, rust-free, smooth inside, and it does not conduct electricity.',
    },
    source: `${KNOWLEDGE_MASTER} §3, §5, §6`,
  },
  {
    id: 'markets',
    text: {
      id: 'Pipanya dipakai untuk:\n\n- air bersih dan air minum\n- air buangan, drainase, dan saluran air hujan\n- pertanian dan irigasi\n- bangunan dan perumahan\n- telekomunikasi dan listrik (conduit/subduct)\n- industri',
      en: 'The pipes are used for:\n\n- clean and drinking water\n- drainage, sewerage, and stormwater\n- agriculture and irrigation\n- buildings and housing\n- telecom and electrical lines (conduit/subduct)\n- industry',
    },
    source: `${KNOWLEDGE_MASTER} §25`,
  },
  {
    id: 'manufacturing',
    text: {
      id: 'Pipa uPVC dibuat bertahap:\n\n1. Bahan diperiksa, diformulasikan oleh R&D, ditimbang, lalu dicampur.\n2. Campurannya diekstrusi menjadi pipa.\n3. Pipa melewati vacuum tank, pendinginan spray, marking, haul-off, dan pemotongan.\n4. Ujungnya dibentuk menjadi TS End (sambungan lem) atau Bell End (sambungan rubber ring).\n5. Setiap pipa melewati quality control sebelum masuk gudang.\n\nFittingnya dibuat dengan injection moulding.',
      en: 'uPVC pipe is made in stages:\n\n1. Material is inspected, formulated by R&D, weighed, and mixed.\n2. The mix is extruded into pipe.\n3. The pipe passes a vacuum tank, spray cooling, marking, haul-off, and cutting.\n4. Its end is formed into a TS End (solvent-cement socket) or a Bell End (rubber-ring socket).\n5. Every pipe goes through quality control before storage.\n\nFittings are injection-moulded.',
    },
    source: `${KNOWLEDGE_MASTER} §4, §20.3`,
  },
  {
    id: 'quality',
    text: {
      id: 'Mutunya dijaga dengan:\n\n- **Pemeriksaan visual dan dimensi**: diameter luar, ovalitas, tebal dinding, dan panjang\n- **Uji laboratorium**: hidrostatik/burst, ketahanan methylene chloride, longitudinal reversion, tensile dan elongation, flattening, impact, serta Vicat softening point',
      en: 'Quality is kept through:\n\n- **Visual and dimensional checks**: outside diameter, ovality, wall thickness, and length\n- **Laboratory tests**: hydrostatic/burst, methylene-chloride resistance, longitudinal reversion, tensile and elongation, flattening, impact, and Vicat softening point',
    },
    source: `${KNOWLEDGE_MASTER} §8, §9`,
  },
  {
    id: 'certifications',
    text: {
      id: 'Sertifikasi Pralon mencakup:\n\n- **Manajemen**: ISO 9001, ISO 14001, ISO 45001\n- **Produk**: SNI, TKDN, Green Label Indonesia, SJPH\n- **Bahan**: formulasi Calcium-Zinc (bebas timbal)\n\nNomor sertifikat dan masa berlakunya bisa diminta ke tim Pralon.',
      en: 'Pralon certifications include:\n\n- **Management**: ISO 9001, ISO 14001, ISO 45001\n- **Product**: SNI, TKDN, Green Label Indonesia, SJPH\n- **Material**: Calcium-Zinc (lead-free) formulation\n\nCertificate numbers and validity dates can be requested from the Pralon team.',
    },
    source: `${KNOWLEDGE_MASTER} §29.3 (menunggu Certificate Register resmi)`,
  },
  {
    id: 'milestones',
    text: {
      id: 'Perjalanan Pralon:\n\n- **1963**: pipa PVC merek Pralon mulai diproduksi, dirintis oleh Pandji Wisaksana\n- **1974**: pembangunan pabrik di Cimanggis dimulai\n- **1975**: joint venture dengan Marubeni dan Sekisui dari Jepang\n- **1995**: kerja sama dengan Aronkasei dari Jepang\n\nProduknya lalu berkembang ke pipa HDPE, conduit, subduct, pipa jacking, dan fitting injeksi.',
      en: "Pralon's journey:\n\n- **1963**: PVC pipe under the Pralon name goes into production, started by Pandji Wisaksana\n- **1974**: construction of the Cimanggis plant begins\n- **1975**: joint venture with Marubeni and Sekisui of Japan\n- **1995**: partnership with Aronkasei of Japan\n\nThe range has since grown to HDPE pipe, conduit, subduct, jacking pipe, and injection-moulded fittings.",
    },
    source: `${OFFICIAL_SITE}; ${CAMPUS_REPORT} §2.1; ${KNOWLEDGE_MASTER} §29.2`,
  },
  {
    id: 'milestone_details',
    text: {
      id: 'Penjelasannya satu per satu:\n\n- **1963, awal berdiri**: waktu itu saluran air umumnya memakai pipa besi. Pralon mulai membuat pipa PVC di Indonesia, dan mereknya begitu dikenal sampai orang menyebut pipa plastik sebagai "paralon".\n- **Nama Pralon**: gabungan "Pra" dari Prakarsa dan "lon" dari Eslon, merek pipa Jepang.\n- **1974, Cimanggis**: pabrik baru mulai dibangun di Cimanggis.\n- **1975, Marubeni dan Sekisui**: usaha patungan dengan dua perusahaan Jepang ini meningkatkan mutu produk dan layanan teknisnya.\n- **1995, Aronkasei**: kerja sama dengan perusahaan Jepang ini memperkuat daya saing dan kapasitas untuk memenuhi pasar Indonesia.\n- **Ragam produk**: dari pipa uPVC bertambah ke HDPE, conduit, subduct, pipa jacking, dan fitting injeksi.',
      en: 'One by one:\n\n- **1963, the start**: water lines then were mostly iron pipe. Pralon began making PVC pipe in Indonesia, and the brand became so familiar that Indonesians call plastic pipe "paralon".\n- **The name Pralon**: "Pra" from Prakarsa and "lon" from Eslon, a Japanese pipe brand.\n- **1974, Cimanggis**: construction of a new plant in Cimanggis begins.\n- **1975, Marubeni and Sekisui**: the joint venture with these two Japanese companies raised product quality and technical service.\n- **1995, Aronkasei**: the partnership with this Japanese company strengthened competitiveness and capacity for the Indonesian market.\n- **The range**: from uPVC pipe it grew to HDPE, conduit, subduct, jacking pipe, and injection-moulded fittings.',
    },
    source: `${OFFICIAL_SITE}; ${SWA}; ${CAMPUS_REPORT} §2.1; ${KNOWLEDGE_MASTER} §29.2`,
  },
  {
    id: 'ownership',
    text: {
      id: 'Pralon adalah bagian dari **Argo Manunggal Group**, satu grup dengan Fumira dan Cakratunggal Steel.',
      en: 'Pralon is part of the **Argo Manunggal Group**, alongside Fumira and Cakratunggal Steel.',
    },
    source: SWA,
  },
  {
    id: 'vision',
    text: {
      id: '**Visi** Pralon adalah menjadi perusahaan terdepan dalam penyediaan material bangunan berkualitas tinggi, lewat inovasi berkelanjutan, sumber daya manusia yang andal, dan teknologi terkini.',
      en: "Pralon's **vision** is to be a leading provider of high-quality building materials through continuous innovation, capable people, and the latest technology.",
    },
    source: `${OFFICIAL_SITE}; ${CAMPUS_REPORT} §2.1.1`,
  },
  {
    id: 'mission',
    text: {
      id: '**Misinya**:\n\n- membuat produk bermutu yang mudah didapat, ramah lingkungan, dan sepadan dengan harganya\n- terus berinovasi dalam proses dan teknologi sesuai kebutuhan pasar\n- menjadi tempat kerja yang membanggakan bagi karyawan untuk berkembang\n- menghasilkan pertumbuhan berkelanjutan bagi para pemangku kepentingan\n\nNilai yang dipegang: Passion for Excellence, Respect to Others, Agent of Change, Learning & Growth, Open Minded & Innovative, dan Never Forget Integrity.',
      en: 'The **mission**:\n\n- make quality products that are easy to obtain, environmentally friendly, and good value\n- keep innovating in processes and technology to meet market needs\n- be a workplace employees are proud of and can grow in\n- deliver sustainable growth for stakeholders\n\nIts values: Passion for Excellence, Respect to Others, Agent of Change, Learning & Growth, Open Minded & Innovative, and Never Forget Integrity.',
    },
    source: `${OFFICIAL_SITE}; ${CAMPUS_REPORT} §2.1.1`,
  },
  {
    id: 'contact',
    text: {
      id: 'PT Pralon berkantor pusat di **Synergy Building**, Alam Sutera. Emailnya info@pralon.com.',
      en: 'PT Pralon has its head office at **Synergy Building**, Alam Sutera. The email is info@pralon.com.',
    },
    source: `${KNOWLEDGE_MASTER} §29.1`,
  },
  {
    id: 'website',
    text: {
      id: 'Situs resminya www.pralon.com.',
      en: 'The official website is www.pralon.com.',
    },
    source: `${KNOWLEDGE_MASTER} §29.1; domain layanan ini (ai.pralon.co.id)`,
  },
];

export function sectionLabel(id: CompanySectionId, locale: Locale): string {
  return SECTION_LABELS[id][locale];
}
