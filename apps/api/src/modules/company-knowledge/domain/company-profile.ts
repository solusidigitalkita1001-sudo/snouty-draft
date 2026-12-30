/**
 * Pengetahuan PERUSAHAAN — terpisah dari pengetahuan produk (Fase 16).
 *
 * Pertanyaan "Pralon itu apa?", "company profile PT Pralon", "sejarahnya?" dijawab dari sini,
 * bukan dari katalog produk. Hanya bagian yang TERVERIFIKASI yang pernah ditampilkan; bagian
 * yang belum ada sumbernya disebut sebagai "belum bisa saya verifikasi", tidak dikarang.
 *
 * Sumber bagian hari ini (docs/OPEN_QUESTIONS.md OQ-54): yang bisa dibuktikan dari sistem ini
 * sendiri — nama merek, domain resmi, dan ragam produk dari katalog Pralon yang aktif. Sejarah,
 * pabrik, sertifikasi, visi-misi, kontak menunggu dokumen resmi dari pemilik; isi `SECTIONS`
 * dengan sumbernya, dan tampilan mengikuti.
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
      id: 'Perjalanan Pralon mencakup:\n\n- awal produksi pipa uPVC di Indonesia\n- joint venture\n- mulai memproduksi HDPE\n- ekspansi pabrik\n- produksi conduit, subduct, dan fitting injeksi\n\nTahun dan urutan pastinya ada di profil perusahaan resmi yang bisa dikirimkan tim Pralon.',
      en: "Pralon's journey includes:\n\n- early uPVC pipe production in Indonesia\n- a joint venture\n- the start of HDPE production\n- plant expansion\n- conduit, subduct, and injection-moulded fitting production\n\nExact years and order are in the official company profile, which the Pralon team can send.",
    },
    source: `${KNOWLEDGE_MASTER} §29.2 (menunggu validasi korporat)`,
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
