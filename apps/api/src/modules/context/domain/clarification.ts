/**
 * ClarificationEngine — memilih pertanyaan berikutnya untuk field yang kurang.
 * docs/CONTEXT_ENGINE.md §5. **Fungsi murni, tanpa LLM.**
 *
 * Satu engine melayani dua bentuk desain (OQ-23):
 *   - 1–2 field kurang → satu pertanyaan per giliran + chip (bentuk prototipe).
 *   - ≥ 3 field kurang → kartu hingga 4 pertanyaan bernomor + "lewati, pakai
 *     asumsi standar" (bentuk board layar 03).
 *
 * Aturan keras (SPEC §33d): **tidak pernah menumpahkan kuesioner panjang** —
 * maksimum empat pertanyaan, selalu progresif, selalu menurut urutan prioritas.
 *
 * Catatan: kalimat pertanyaan di sini adalah templat tetap, bukan hasil LLM. Model
 * boleh memperhalus redaksinya nanti, tetapi *pilihan field dan urutannya* adalah
 * aturan bisnis dan wajib hidup di kode (SPEC §5), bukan di prompt.
 */

import { MAX_QUESTIONS as MAX_TECHNICAL_QUESTIONS } from '@snouty/engineering';
import type {
  ClarificationQuestion,
  Dimensions,
  RequirementFieldPath,
  RequirementState,
} from '@snouty/shared-types';
import { DEFAULT_LOCALE, type Locale } from '@snouty/shared-types';
import type { FieldUpdate } from './context-merger.js';
import {
  isParameterKey,
  parameterDefinition,
  parameterLabel,
  parameterOptionLabels,
  unitLabel,
} from '@snouty/engineering';
import { irrigationFieldLabel, isIrrigationField } from './irrigation.js';
import { CASE_SWITCH_ID, caseSwitchAnswerLabel } from './case-switch.js';
import { requirementFieldLabel } from './requirement-labels.js';
import { FLOOR_HEIGHT_RANGE_M } from './completeness.js';

export const MAX_CLARIFICATION_QUESTIONS = 4;

/** Ambang bentuk kartu vs pertanyaan tunggal. */
const CARD_THRESHOLD = 3;

/**
 * Urutan prioritas (ENG-007, masih menunggu validasi domain — OQ-06). Field yang
 * paling menentukan arah solusi ditanya lebih dulu: tanpa sumber air, tidak ada
 * yang bisa dihitung.
 */
export const CLARIFICATION_PRIORITY: readonly RequirementFieldPath[] = [
  'water.workType',
  'water.source',
  'water.installationType',
  'building.floors',
  'fixtures.bathroomsPerRoom',
  'fixtures.bathrooms',
];

interface QuestionTemplate {
  readonly question: string;
  readonly options: readonly string[];
  /** Isian angka bebas sebagai pengganti atau pelengkap pilihan (ukuran, tinggi lantai, jumlah). */
  readonly inputs?: readonly TemplateInput[];
  /** Bentuk nilai isian: objek ukuran (bawaan) atau satu angka (`value=…`). */
  readonly inputValue?: 'dimensions' | 'number';
}

interface TemplateInput {
  readonly key: string;
  readonly unit?: string;
  readonly group: { readonly id: string; readonly en: string };
  readonly label: { readonly id: string; readonly en: string };
  readonly required: boolean;
  readonly min: number;
  readonly max: number;
}

/**
 * Ukuran diisi sendiri, bangunan dan tanah terpisah (permintaan pemilik 2026-10-12). Bangunan
 * wajib dan dipakai menghitung; tanah boleh dikosongkan dan hanya dicatat.
 */
/**
 * Tinggi tiap lantai diisi angka (TC-H-02): rentangnya sama dengan pagar engine ENG-702 dan skema
 * ekstraksi (2–10 m). Ditanyakan bila nilai yang disebut di luar rentang itu.
 */
const FLOOR_HEIGHT_INPUTS: readonly TemplateInput[] = [
  {
    key: 'value',
    unit: 'm',
    group: { id: 'Tinggi tiap lantai', en: 'Floor height' },
    label: { id: 'Tinggi', en: 'Height' },
    required: true,
    min: FLOOR_HEIGHT_RANGE_M.min,
    max: FLOOR_HEIGHT_RANGE_M.max,
  },
];

/**
 * Kedalaman muka air sumur (review putaran 3, 1b): pilihan rentang, atau angka pastinya. Rentang
 * dihitung dengan batas atasnya supaya tinggi angkat pompa tidak kurang (OQ-66).
 */
const WELL_DEPTH_INPUTS: readonly TemplateInput[] = [
  {
    key: 'value',
    unit: 'm',
    group: { id: 'Angka pasti', en: 'Exact depth' },
    label: { id: 'Kedalaman', en: 'Depth' },
    required: true,
    min: 0,
    max: 60,
  },
];

/** Jumlah di atas pilihan yang tersedia diketik sendiri (TC-H-04: 8 wastafel / keran wudhu). */
const countInputs = (more: { id: string; en: string }): readonly TemplateInput[] => [
  {
    key: 'value',
    unit: '',
    group: more,
    label: { id: 'Jumlah', en: 'Number' },
    required: true,
    min: 0,
    max: 500,
  },
];

const DIMENSION_INPUTS: readonly TemplateInput[] = [
  {
    key: 'lengthM',
    group: { id: 'Bangunan', en: 'Building' },
    label: { id: 'Panjang', en: 'Length' },
    required: true,
    min: 2,
    max: 200,
  },
  {
    key: 'widthM',
    group: { id: 'Bangunan', en: 'Building' },
    label: { id: 'Lebar', en: 'Width' },
    required: true,
    min: 2,
    max: 200,
  },
  {
    key: 'landLengthM',
    group: { id: 'Tanah', en: 'Land' },
    label: { id: 'Panjang', en: 'Length' },
    required: false,
    min: 2,
    max: 1000,
  },
  {
    key: 'landWidthM',
    group: { id: 'Tanah', en: 'Land' },
    label: { id: 'Lebar', en: 'Width' },
    required: false,
    min: 2,
    max: 1000,
  },
];

const TEMPLATES: Readonly<Partial<Record<RequirementFieldPath, QuestionTemplate>>> = {
  'water.source': {
    question: 'Sumber airnya dari mana?',
    options: ['Toren atap', 'Toren bawah', 'Pompa', 'PDAM'],
  },
  'water.installationType': {
    question: 'Instalasi ini untuk apa?',
    // Label sama dengan panel dan laporan (review putaran 3, 3e); 'Keduanya' tetap dibaca dari kartu lama.
    options: ['Air bersih', 'Pembuangan', 'Air bersih + pembuangan'],
  },
  'building.floors': {
    question: 'Bangunannya berapa lantai?',
    options: ['1', '2', '3', '4'],
  },
  // Kos yang jumlah kamarnya disebut: satu pertanyaan, dua pilihan. "Di dalam tiap kamar" membuat
  // jumlah kamar mandinya sama dengan jumlah kamarnya; "bersama" membuat jumlahnya tetap ditanya.
  'fixtures.bathroomsPerRoom': {
    question: 'Kamar mandinya di dalam tiap kamar, atau kamar mandi bersama?',
    options: ['Di dalam tiap kamar', 'Kamar mandi bersama'],
  },
  'fixtures.bathrooms': {
    question: 'Ada berapa kamar mandi?',
    options: ['1', '2', '3', '4'],
    inputs: countInputs({ id: 'Lebih dari 4', en: 'More than 4' }),
    inputValue: 'number',
  },
  // Pertanyaan penyempurna (koreksi 2026-10-12): ditanya di samping tombol Susun rekomendasi.
  'building.dimensions': {
    question: 'Berapa ukuran bangunan dan tanahnya (panjang × lebar)?',
    options: [],
    inputs: DIMENSION_INPUTS,
  },
  'fixtures.kitchens': {
    question: 'Ada berapa dapur?',
    options: ['0', '1', '2'],
  },
  'fixtures.basins': {
    // Kamar mandi dan dapur tidak disebut di sini: yang jumlahnya sudah ditulis pengguna terbaca
    // seperti ditanyakan lagi (temuan tim 2026-12-30).
    question: 'Ada berapa wastafel di seluruh bangunan?',
    options: ['0', '1', '2', '3'],
    inputs: countInputs({ id: 'Lebih dari 3', en: 'More than 3' }),
    inputValue: 'number',
  },
  'building.floorHeightM': {
    question: 'Berapa tinggi tiap lantai (antara 2 dan 10 m)?',
    options: [],
    inputs: FLOOR_HEIGHT_INPUTS,
    inputValue: 'number',
  },
  // Titik air yang tidak ikut terhitung dari kamar mandi dan dapur (masukan sales 2026-11-03:
  // "bisa ditambahin pilihan titik air tambahan, kayak keran di luar, atau keran di lantai atas").
  'fixtures.outdoorTaps': {
    question: 'Ada keran di luar rumah (keran taman, cuci kendaraan)?',
    options: ['Tidak ada', '1', '2'],
    inputs: countInputs({ id: 'Jumlah lain', en: 'Other number' }),
    inputValue: 'number',
  },
  'fixtures.upperFloorTaps': {
    question: 'Ada keran tambahan di lantai atas (ruang cuci, balkon)?',
    options: ['Tidak ada', '1', '2'],
    inputs: countInputs({ id: 'Jumlah lain', en: 'Other number' }),
    inputValue: 'number',
  },
  // Tempat ibadah (2026-10-12): keran wudhu dihitung serentak, satu talang per tempat wudhu.
  'fixtures.wudhuTaps': {
    question: 'Ada berapa keran wudhu (semua tempat wudhu)?',
    options: ['4', '6', '8', '10'],
    inputs: countInputs({ id: 'Jumlah lain', en: 'Other number' }),
    inputValue: 'number',
  },
  'fixtures.wudhuAreas': {
    question: 'Keran wudhunya dibagi di berapa tempat?',
    options: ['1', '2', '3'],
    inputs: countInputs({ id: 'Lebih dari 3', en: 'More than 3' }),
    inputValue: 'number',
  },
  'water.wellDepthM': {
    question: 'Muka air sumurnya kira-kira berapa meter di bawah tanah?',
    options: ['< 5 m', '5–9 m', '> 9 m'],
    inputs: WELL_DEPTH_INPUTS,
    inputValue: 'number',
  },
  'fixtures.urinals': {
    question: 'Ada berapa urinoir di toilet pria?',
    options: ['0', '2', '3', '4'],
    inputs: countInputs({ id: 'Jumlah lain', en: 'Other number' }),
    inputValue: 'number',
  },
  // Renovasi (P23-03): jenis pekerjaan dan data pipa lama, hanya ditanya bila relevan.
  'water.workType': {
    question: 'Renovasinya seperti apa?',
    options: ['Ganti semua pipa', 'Ganti sebagian', 'Tambah titik air (perluasan)'],
  },
  'water.existingMainSize': {
    question: 'Pipa utama yang sudah ada ukurannya berapa?',
    options: ['1/2"', '3/4"', '1"', '1 1/4"'],
  },
  'water.existingPipeMaterial': {
    question: 'Pipa lamanya bahan apa?',
    options: ['PVC', 'Galvanis / besi', 'HDPE', 'PPR'],
  },
  'water.existingOutlets': {
    question: 'Berapa titik air yang sudah terpasang sekarang (di luar yang baru)?',
    options: ['2', '4', '6', '8'],
    inputs: countInputs({ id: 'Jumlah lain', en: 'Other number' }),
    inputValue: 'number',
  },
  // Temuan 2 smoke test 13 Nov 2026: satu pekerjaan memotong satu jalur, dan jalur itu menentukan
  // kelas pipanya — sok kelas AW pada jalur air kotor adalah barang yang salah.
  // Tujuan air bekas (smoke test 13 Nov 2026, temuan 10): dulu tidak pernah ditanya, dan teksnya
  // selalu "saluran atau sumur resapan" — padahal resapan adalah tujuan air hujan.
  'water.greyWaterDestination': {
    question: 'Air bekas (kamar mandi, wastafel, dapur) dibuang ke mana?',
    options: ['Saluran kota', 'IPAL / STP', 'Sumur resapan'],
  },
  'water.replacedLine': {
    question: 'Jalur mana yang diganti?',
    options: ['Pipa utama air bersih', 'Cabang air bersih', 'Air kotor', 'Air bekas'],
  },
  'water.replacementLengthM': {
    question: 'Berapa meter pipa yang diganti?',
    options: [],
    inputs: [
      {
        key: 'value',
        unit: 'm',
        group: { id: 'Panjang', en: 'Length' },
        label: { id: 'Yang diganti', en: 'Replaced' },
        required: true,
        min: 0.5,
        max: 10_000,
      },
    ],
    inputValue: 'number',
  },
};

/** Field yang memperbaiki hitungan rumah setelah data inti lengkap, urut pengaruhnya. */
export const HOUSE_REFINEMENT_FIELDS: readonly RequirementFieldPath[] = [
  'building.dimensions',
  'fixtures.kitchens',
  'fixtures.basins',
  'fixtures.outdoorTaps',
  'fixtures.upperFloorTaps',
];

/** Sekolah / klinik: toilet umum tanpa wudhu (pemilik 2026-10-12). */
export const PUBLIC_REFINEMENT_FIELDS: readonly RequirementFieldPath[] = [
  'building.dimensions',
  'fixtures.urinals',
  'fixtures.basins',
];

/** Kantor, ruko, toko: toilet kloset + keran, pantry, urinoir (keputusan pemilik 2026-12-23). */
export const COMMERCIAL_REFINEMENT_FIELDS: readonly RequirementFieldPath[] = [
  'building.dimensions',
  'fixtures.kitchens',
  'fixtures.basins',
  'fixtures.urinals',
];

/** Tempat ibadah: wudhu dan urinoir menggantikan dapur (laporan pemilik 2026-10-12). */
export const WORSHIP_REFINEMENT_FIELDS: readonly RequirementFieldPath[] = [
  'building.dimensions',
  'fixtures.wudhuTaps',
  'fixtures.wudhuAreas',
  'fixtures.urinals',
  'fixtures.basins',
];

/**
 * Dua bahasa (Fase 15): `options` tetap label Indonesia kanonik sebagai PROTOKOL (klien
 * mengirimnya balik apa adanya, `answerToUpdate` membacanya), sedangkan pertanyaan dan label
 * tampilan mengikuti bahasa percakapan lewat `optionLabels`.
 */
const QUESTION_EN: Readonly<Partial<Record<RequirementFieldPath, string>>> = {
  'water.source': 'Where does the water come from?',
  'water.installationType': 'What is this installation for?',
  'building.floors': 'How many floors does the building have?',
  'fixtures.bathrooms': 'How many bathrooms are there?',
  'fixtures.bathroomsPerRoom': 'Does each room have its own bathroom, or are they shared?',
  'building.dimensions': 'What are the building and land sizes (length × width)?',
  'fixtures.kitchens': 'How many kitchens are there?',
  'fixtures.basins': 'How many wash basins are there in the whole building?',
  'building.floorHeightM': 'What is the height of each floor (between 2 and 10 m)?',
  'fixtures.outdoorTaps': 'Are there taps outside the house (garden, vehicle washing)?',
  'fixtures.upperFloorTaps': 'Are there extra taps on the upper floor (laundry area, balcony)?',
  'fixtures.wudhuTaps': 'How many ablution taps are there (all ablution areas)?',
  'fixtures.wudhuAreas': 'How many ablution areas are the taps split over?',
  'fixtures.urinals': 'How many urinals are in the men’s restroom?',
  'water.wellDepthM': 'Roughly how many metres below the ground is the well water level?',
  'water.workType': 'What kind of renovation is it?',
  'water.existingMainSize': 'What size is the existing main pipe?',
  'water.existingPipeMaterial': 'What is the existing pipe made of?',
  'water.replacedLine': 'Which line is being replaced?',
  'water.greyWaterDestination': 'Where does the grey water go (bathrooms, basins, kitchen)?',
  'water.existingOutlets': 'How many water points are already installed (besides the new ones)?',
  'water.replacementLengthM': 'How many metres of pipe are being replaced?',
};

/** Label tampilan Inggris per nilai pilihan kanonik; angka tampil apa adanya. */
const OPTION_LABEL_EN: Readonly<Record<string, string>> = {
  'Toren atap': 'Rooftop tank',
  'Toren bawah': 'Ground tank',
  Pompa: 'Pump',
  PDAM: 'Municipal water',
  'Air bersih': 'Clean water',
  Pembuangan: 'Drainage',
  Keduanya: 'Both',
  'Air bersih + pembuangan': 'Clean water + drainage',
  'Belum tahu': 'Not sure',
  'Ganti semua pipa': 'Replace all pipes',
  'Ganti sebagian': 'Partial replacement',
  'Tambah titik air (perluasan)': 'Add water points (extension)',
  'Galvanis / besi': 'Galvanized / steel',
  'Di dalam tiap kamar': 'One in every room',
  'Kamar mandi bersama': 'Shared bathrooms',
  'Tidak ada': 'None',
};

export function optionLabel(option: string, locale: Locale): string {
  return locale === 'en' ? (OPTION_LABEL_EN[option] ?? option) : option;
}

export type ClarificationForm = 'single' | 'card';

export interface ClarificationPlan {
  readonly form: ClarificationForm;
  readonly questions: readonly ClarificationQuestion[];
  /** Bentuk kartu menawarkan jalan pintas "pakai asumsi standar". */
  readonly allowSkipToDefaults: boolean;
}

/**
 * Menyusun rencana klarifikasi dari daftar field yang kurang. Field diurutkan
 * menurut prioritas (yang di luar prioritas ikut di belakang, stabil), lalu
 * dipotong maksimum empat. Bentuk tunggal hanya memakai field pertama.
 */
/**
 * Field inti yang kartunya bisa dijawab = tepat field yang punya templat pertanyaan. Diturunkan
 * dari `TEMPLATES`, bukan didaftar ulang: daftar kedua yang ditulis tangan selalu tertinggal dari
 * kartunya, dan selisihnya menjadi 400. Tujuan air bekas masuk kartu pembuangan (smoke test
 * 13 Nov 2026, temuan 10) tetapi tidak pernah masuk daftar ini, sehingga SELURUH kartu ditolak —
 * ukuran bangunan di baris yang sama ikut hilang dan bak kontrol tidak pernah terhitung
 * (produksi 2026-11-27). `toQuestion` hanya bisa membuat pertanyaan untuk field bertemplat, jadi
 * kartu dan daftar ini kini mustahil berbeda.
 */
export const CLARIFICATION_FIELD_IDS: readonly RequirementFieldPath[] = Object.keys(
  TEMPLATES,
) as RequirementFieldPath[];
const CORE_CLARIFICATION_IDS: ReadonlySet<string> = new Set<string>(CLARIFICATION_FIELD_IDS);

/**
 * `id` jawaban kartu klarifikasi yang dikenal: field inti bangunan, field irigasi (OQ-47), atau
 * kunci parameter kasus teknis (Fase 14). Satu daftar untuk validasi endpoint, supaya setiap
 * kartu yang dikirim API memang bisa dijawab lewat API.
 */
export function isClarificationAnswerId(id: string): boolean {
  return (
    CORE_CLARIFICATION_IDS.has(id) ||
    isIrrigationField(id) ||
    isParameterKey(id) ||
    id === CASE_SWITCH_ID
  );
}

/**
 * Yang benar-benar DITANYAKAN dari daftar yang kurang. Kos: selama "di dalam tiap kamar atau
 * bersama" belum dijawab, "ada berapa kamar mandi?" tidak ikut — jawaban pertama sudah menentukan
 * jumlahnya, dan dua pertanyaan kamar mandi berdampingan saling membantah (produksi 2026-11-02).
 * Dipakai kartunya dan kalimat yang menyebut apa yang masih ditunggu, supaya keduanya sama.
 */
export function askableMissing(
  missing: readonly RequirementFieldPath[],
): readonly RequirementFieldPath[] {
  return missing.includes('fixtures.bathroomsPerRoom')
    ? missing.filter((path) => path !== 'fixtures.bathrooms')
    : missing;
}

export function planClarification(
  missing: readonly RequirementFieldPath[],
  locale: Locale = DEFAULT_LOCALE,
): ClarificationPlan | null {
  if (missing.length === 0) return null;

  const asked = askableMissing(missing);

  const ordered = orderByPriority(asked);
  const form: ClarificationForm = asked.length >= CARD_THRESHOLD ? 'card' : 'single';
  const selected =
    form === 'single' ? ordered.slice(0, 1) : ordered.slice(0, MAX_CLARIFICATION_QUESTIONS);

  const questions = selected
    .map((path) => toQuestion(path, locale))
    .filter((q): q is ClarificationQuestion => q !== null);

  return {
    form,
    questions,
    allowSkipToDefaults: form === 'card',
  };
}

function orderByPriority(
  missing: readonly RequirementFieldPath[],
): readonly RequirementFieldPath[] {
  const rank = (path: RequirementFieldPath): number => {
    const index = CLARIFICATION_PRIORITY.indexOf(path);
    return index === -1 ? CLARIFICATION_PRIORITY.length : index;
  };
  return [...missing].sort((a, b) => rank(a) - rank(b));
}

/** Label chip yang selalu ada; jawaban ini memakai default (ASSUMED) bila field punya default. */
export const UNKNOWN_OPTION = 'Belum tahu';

/**
 * Nilai di balik tiap label chip — klien hanya tahu labelnya, nilainya urusan domain.
 * Pertanyaan berangka (lantai, kamar mandi) memetakan labelnya sebagai bilangan bulat.
 *
 * Diekspor supaya satu tes bisa memeriksa bahwa setiap nilai enum yang bisa lahir dari sebuah
 * jawaban kartu punya label manusiawi (`requirementValueLabel`) — `municipal_drain` pernah tampil
 * apa adanya di kalimat konfirmasi (produksi 2026-11-27).
 */
export const OPTION_VALUES: Readonly<
  Partial<Record<RequirementFieldPath, Readonly<Record<string, unknown>>>>
> = {
  'water.source': {
    'Toren atap': 'rooftop_tank',
    'Toren bawah': 'ground_tank',
    Pompa: 'pump',
    PDAM: 'municipal',
  },
  'water.installationType': {
    'Air bersih': 'clean_water',
    Pembuangan: 'drainage',
    'Air bersih + pembuangan': 'both',
    Keduanya: 'both',
  },
  // Batas atas rentang (tinggi angkat tidak kurang); "> 9 m" dihitung 10 m — OQ-66.
  'water.wellDepthM': { '< 5 m': 5, '5–9 m': 9, '> 9 m': 10 },
  'water.workType': {
    'Ganti semua pipa': 'replace_all',
    'Ganti sebagian': 'replace_partial',
    'Tambah titik air (perluasan)': 'extend',
  },
  'fixtures.bathroomsPerRoom': { 'Di dalam tiap kamar': true, 'Kamar mandi bersama': false },
  'fixtures.outdoorTaps': { 'Tidak ada': 0 },
  'fixtures.upperFloorTaps': { 'Tidak ada': 0 },
  'water.existingMainSize': { '1/2"': '1/2"', '3/4"': '3/4"', '1"': '1"', '1 1/4"': '1 1/4"' },
  'water.existingPipeMaterial': {
    PVC: 'pvc',
    'Galvanis / besi': 'galvanized',
    HDPE: 'hdpe',
    PPR: 'ppr',
  },
  'water.greyWaterDestination': {
    'Saluran kota': 'municipal_drain',
    'IPAL / STP': 'treatment_plant',
    'Sumur resapan': 'soakaway',
  },
  'water.replacedLine': {
    'Pipa utama air bersih': 'clean_water_main',
    'Cabang air bersih': 'clean_water_branch',
    'Air kotor': 'soil',
    'Air bekas': 'waste',
  },
};

/** Label singkat untuk ringkasan jawaban di gelembung pengguna. */
const ANSWER_LABEL: Readonly<Partial<Record<RequirementFieldPath, string>>> = {
  'water.source': 'Sumber air',
  'water.installationType': 'Instalasi',
  'building.floors': 'Lantai',
  'fixtures.bathrooms': 'Kamar mandi',
  'building.dimensions': 'Ukuran',
  'fixtures.kitchens': 'Dapur',
  'fixtures.basins': 'Wastafel',
  'building.floorHeightM': 'Tinggi tiap lantai',
  'fixtures.wudhuTaps': 'Keran wudhu',
  'fixtures.wudhuAreas': 'Tempat wudhu',
  'fixtures.urinals': 'Urinoir',
  'water.wellDepthM': 'Muka air sumur',
  'water.workType': 'Pekerjaan',
  'water.existingMainSize': 'Pipa lama',
  'water.existingPipeMaterial': 'Bahan pipa lama',
  'water.replacedLine': 'Jalur yang diganti',
  'water.existingOutlets': 'Titik air lama',
  'water.replacementLengthM': 'Yang diganti',
  'water.greyWaterDestination': 'Tujuan air bekas',
};
const ANSWER_LABEL_EN: Readonly<Partial<Record<RequirementFieldPath, string>>> = {
  'water.source': 'Water source',
  'water.installationType': 'Installation',
  'building.floors': 'Floors',
  'fixtures.bathrooms': 'Bathrooms',
  'building.dimensions': 'Size',
  'fixtures.kitchens': 'Kitchens',
  'fixtures.basins': 'Basins',
  'building.floorHeightM': 'Floor height',
  'fixtures.wudhuTaps': 'Ablution taps',
  'fixtures.wudhuAreas': 'Ablution areas',
  'fixtures.urinals': 'Urinals',
  'water.wellDepthM': 'Well water level',
  'water.workType': 'Work',
  'water.existingMainSize': 'Existing pipe',
  'water.existingPipeMaterial': 'Existing material',
  'water.replacedLine': 'Line replaced',
  'water.existingOutlets': 'Existing points',
  'water.replacementLengthM': 'Replaced',
  'water.greyWaterDestination': 'Grey water to',
};

export interface ClarificationAnswer {
  readonly id: string;
  readonly option: string;
}

/**
 * Jawaban chip → pembaruan field, **nol LLM**: labelnya kita yang membuat, jadi nilainya
 * kita yang tahu. "Belum tahu" → default ASSUMED bila ada (`defaultUpdateFor`); field tanpa
 * default (lantai, kamar mandi) tetap kosong dan akan ditanya lagi. Label yang bukan dari
 * templat (klien usang, permintaan dirakit tangan) → `null`, bukan tebakan.
 */
export function answerToUpdate(
  answer: ClarificationAnswer,
  defaultFor: (path: RequirementFieldPath) => FieldUpdate | null,
): FieldUpdate | null {
  const path = answer.id as RequirementFieldPath;
  if (!TEMPLATES[path]) return null;
  if (answer.option === UNKNOWN_OPTION) return defaultFor(path);
  const template = TEMPLATES[path]!;
  if (template.inputs && answer.option.includes('=')) {
    const values = inputValues(answer.option, template.inputs);
    if (values === null) return null;
    const value = template.inputValue === 'number' ? values['value'] : values;
    return value === undefined ? null : { path, value, source: 'user_stated' };
  }
  // Nama lama sebuah pilihan (kartu yang terkirim sebelum labelnya diganti) tetap dikenali.
  const mapped = OPTION_VALUES[path]?.[answer.option];
  if (!TEMPLATES[path]!.options.includes(answer.option) && mapped === undefined) return null;
  const value = mapped ?? (/^\d+$/.test(answer.option) ? Number(answer.option) : null);
  if (value === null) return null;
  return { path, value, source: 'user_stated' };
}

/**
 * Jawaban "di dalam tiap kamar" pada kos yang jumlah kamarnya diketahui: jumlah kamar mandinya
 * adalah jumlah kamarnya. Turunan dari dua hal yang pengguna sendiri sebutkan, jadi ia nilai yang
 * disebut — bukan anggapan (keputusan pemilik 2026-11-02).
 */
export function bathroomsFromRooms(
  state: RequirementState,
  updates: readonly FieldUpdate[],
): readonly FieldUpdate[] {
  const perRoom = updates.find((u) => u.path === 'fixtures.bathroomsPerRoom');
  const rooms = state.building.rooms?.value ?? null;
  if (perRoom?.value !== true || rooms === null) return updates;
  return [...updates, { path: 'fixtures.bathrooms', value: rooms, source: 'user_stated' }];
}

/**
 * `"lengthM=8;widthM=12;landLengthM=10;landWidthM=20"` → nilai field — parser nilai terstruktur.
 * Kunci harus dari isian templat, angka dalam batasnya; kelompok diisi lengkap atau kosong
 * seluruhnya; kelompok wajib harus ada. Selain itu `null`, bukan tebakan.
 */
function inputValues(
  option: string,
  inputs: readonly TemplateInput[],
): Readonly<Record<string, number>> | null {
  const values: Record<string, number> = {};
  for (const part of option.split(';')) {
    const [key, raw] = part.split('=');
    const input = inputs.find((i) => i.key === key?.trim());
    const value = Number((raw ?? '').trim().replace(',', '.'));
    if (!input || raw === undefined || !Number.isFinite(value)) return null;
    if (value < input.min || value > input.max) return null;
    values[input.key] = value;
  }
  const groups = [...new Set(inputs.map((i) => i.group.id))];
  for (const group of groups) {
    const members = inputs.filter((i) => i.group.id === group);
    const filled = members.filter((i) => values[i.key] !== undefined).length;
    if (filled !== 0 && filled !== members.length) return null;
    if (filled === 0 && members.some((i) => i.required)) return null;
  }
  return values;
}

/** "8 × 12 m (bangunan) · 10 × 20 m (tanah)" — jawaban isian untuk gelembung pengguna. */
function inputSummary(template: QuestionTemplate, option: string, locale: Locale): string {
  const en = locale === 'en';
  const n = (x: number) => x.toLocaleString(en ? 'en-US' : 'id-ID', { maximumFractionDigits: 1 });
  if (template.inputValue === 'number') {
    const v = inputValues(option, template.inputs ?? [])?.['value'];
    const unit = template.inputs?.[0]?.unit;
    return v === undefined ? option : `${n(v)}${unit ? ` ${unit}` : ''}`;
  }
  const d = inputValues(option, DIMENSION_INPUTS) as Dimensions | null;
  if (d === null) return option;
  const parts = [`${en ? 'building' : 'bangunan'} ${n(d.lengthM!)} × ${n(d.widthM!)} m`];
  if (d.landLengthM !== undefined && d.landWidthM !== undefined)
    parts.push(`${en ? 'land' : 'tanah'} ${n(d.landLengthM)} × ${n(d.landWidthM)} m`);
  return parts.join(', ');
}

/**
 * Angka yang diketik pengguna di kartu parameter teknis, dari bentuk "<kunci>=<angka>" yang
 * dikirim klien. `null` bila jawabannya bukan isian angka (pilihan, atau "Belum tahu").
 */
function parameterInputValue(key: string, option: string): number | null {
  const pair = option.split(';').find((part) => part.startsWith(`${key}=`));
  if (pair === undefined) return null;
  const value = Number(pair.slice(key.length + 1).replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

/** "Sumber air: Toren atap · Instalasi: Keduanya · Kamar mandi: 3" — gelembung pengguna. */
export function summarizeAnswers(
  answers: readonly ClarificationAnswer[],
  locale: Locale = DEFAULT_LOCALE,
): string {
  const labels = locale === 'en' ? ANSWER_LABEL_EN : ANSWER_LABEL;
  return answers
    .map((a) => {
      // Pilihan lanjut/pindah kasus: gelembungnya nama kasus yang dipilih, bukan ID-nya.
      if (a.id === CASE_SWITCH_ID) return caseSwitchAnswerLabel(a.option, locale) ?? a.option;
      // Kunci parameter kasus teknis → label dan pilihan dari registry (bug "fluid_type: Air
      // limbah" di gelembung pengguna, 2026-10-07); field irigasi → templat per bahasa.
      if (isParameterKey(a.id)) {
        const def = parameterDefinition(a.id);
        const options = def.options ?? [];
        const index = options.indexOf(a.option);
        // Angka inti kasus teknis ditanya sebagai isian, jadi jawabannya datang berbentuk
        // "rainfall_intensity=200" — kunci kodenya, bukan angkanya. Gelembung pengguna pernah
        // berbunyi "Intensitas hujan: rainfall_intensity=200" (produksi 2026-11-27).
        const typed = parameterInputValue(a.id, a.option);
        const display =
          typed !== null
            ? `${typed.toLocaleString(locale === 'en' ? 'en-US' : 'id-ID', { maximumFractionDigits: 1 })}${def.unit ? ` ${unitLabel(def.unit, locale)}` : ''}`
            : index >= 0
              ? (parameterOptionLabels(a.id, locale)?.[index] ?? a.option)
              : a.option;
        return `${parameterLabel(a.id, locale)}: ${optionLabel(display, locale)}`;
      }
      // Kartu kewajaran ukuran (`outlier.*`, review putaran 3) menjawab soal ukuran bangunan.
      const id = (
        a.id.startsWith('outlier.') ? 'building.dimensions' : a.id
      ) as RequirementFieldPath;
      // Label pendek bila ada; bila tidak, label field biasa — tidak pernah path-nya. Gelembung
      // pengguna pernah berbunyi "fixtures.outdoorTaps: Tidak ada" (produksi 2026-11-27): dua
      // pertanyaan keran tambahan (P33-04) masuk kartu tanpa pernah diberi label pendek, dan
      // cadangannya adalah id mentah. `FIELD_LABEL` lengkap untuk setiap field kebutuhan.
      const named = (labels[id] ?? requirementFieldLabel(id, locale)) as string | undefined;
      const label = isIrrigationField(a.id) ? irrigationFieldLabel(a.id, locale) : (named ?? a.id);
      const template = TEMPLATES[id];
      if (template?.inputs && a.option.includes('='))
        return `${label}: ${inputSummary(template, a.option, locale)}`;
      return `${label}: ${optionLabel(a.option, locale)}`;
    })
    .join(' · ');
}

function toQuestion(path: RequirementFieldPath, locale: Locale): ClarificationQuestion | null {
  const template = TEMPLATES[path];
  if (!template) return null;
  return {
    id: path,
    question: locale === 'en' ? (QUESTION_EN[path] ?? template.question) : template.question,
    options: template.options,
    ...(template.inputs
      ? {
          inputs: template.inputs.map((input) => ({
            key: input.key,
            group: locale === 'en' ? input.group.en : input.group.id,
            label: locale === 'en' ? input.label.en : input.label.id,
            unit: input.unit ?? 'm',
            required: input.required,
            min: input.min,
            max: input.max,
          })),
        }
      : {}),
    ...(locale === 'en'
      ? { optionLabels: template.options.map((option) => optionLabel(option, locale)) }
      : {}),
    allowUnknown: true, // "Belum tahu" selalu tersedia — pengguna tidak dipaksa menebak.
  };
}

/**
 * Pertanyaan yang memperbaiki hitungan rumah, ditampilkan di samping tombol Susun rekomendasi
 * setelah data inti lengkap (laporan pemilik 2026-10-12: "kurang parameter luas"). Hanya field
 * yang belum disebut pengguna; "Belum tahu" membiarkan asumsinya berlaku.
 */
export function houseRefinementQuestions(
  isKnown: (path: RequirementFieldPath) => boolean,
  locale: Locale = DEFAULT_LOCALE,
  buildingType: string | null = null,
  waterSource: string | null = null,
  /** Jenis pekerjaan renovasi (P23-03): menentukan data pipa lama mana yang ditanya. */
  workType: string | null = null,
  /**
   * Jenis instalasi: tujuan air bekas hanya ditanya bila pekerjaannya memang menyentuh
   * pembuangan (smoke test 13 Nov 2026, temuan 10).
   */
  installationType: string | null = null,
): readonly ClarificationQuestion[] {
  const base =
    buildingType === 'place_of_worship'
      ? WORSHIP_REFINEMENT_FIELDS
      : buildingType === 'public_building'
        ? PUBLIC_REFINEMENT_FIELDS
        : buildingType === 'light_commercial'
          ? COMMERCIAL_REFINEMENT_FIELDS
          : HOUSE_REFINEMENT_FIELDS;
  // Sumur: kedalaman muka airnya menentukan tinggi angkat dan jenis pompa (review putaran 3, 1b).
  const fields: readonly RequirementFieldPath[] = [
    ...renovationRefinementFields(workType),
    ...base,
    ...(waterSource === 'pump' ? (['water.wellDepthM'] as const) : []),
    ...(installationType === 'drainage' || installationType === 'both'
      ? (['water.greyWaterDestination'] as const)
      : []),
  ];
  return fields
    .filter((path) => !isKnown(path))
    .map((path) => toQuestion(path, locale))
    .filter((q): q is ClarificationQuestion => q !== null);
}

/**
 * Data pipa lama yang relevan per jenis pekerjaan (P23-03) — cermin `renovationParameters` kasus
 * teknis: perluasan butuh ukuran, titik lama, bahan; ganti sebagian butuh panjang dan bahan;
 * ganti semua hanya bahan (sambungan ke sumber). Bangun baru tidak ditanya apa pun.
 */
export function renovationRefinementFields(
  workType: string | null | undefined,
): readonly RequirementFieldPath[] {
  switch (workType) {
    case 'extend':
      return ['water.existingMainSize', 'water.existingOutlets', 'water.existingPipeMaterial'];
    case 'replace_partial':
      // Ukuran pipa lama ikut: segmen penggantinya mengikuti ukuran itu, bukan ukuran hitungan
      // seluruh rumah (smoke test 13 Nov 2026, temuan 1).
      return [
        'water.replacedLine',
        'water.existingMainSize',
        'water.replacementLengthM',
        'water.existingPipeMaterial',
      ];
    case 'replace_all':
      return ['water.existingPipeMaterial'];
    default:
      return [];
  }
}

/**
 * Field inti yang ikut kartu penyempurna sebagai konfirmasi: nilainya sedang berupa anggapan, jadi
 * ia ditanya di depan pertanyaan penyempurna (`technicalQuestionCard`). Satu daftar, dipakai
 * penyusun kartunya dan perhitungan batas jawaban di bawah.
 */
export const CONFIRMABLE_CORE_FIELDS = ['fixtures.bathrooms', 'water.source'] as const;

/** Setiap jenis bangunan dan jenis pekerjaan yang punya kartu penyempurnanya sendiri. */
const CARD_SHAPES = [null, 'place_of_worship', 'public_building', 'light_commercial'].flatMap(
  (buildingType) =>
    [null, 'replace_all', 'replace_partial', 'extend'].map((workType) => ({
      buildingType,
      workType,
    })),
);

/**
 * Jumlah jawaban terbanyak dalam satu kartu yang bisa dikirim API: kartu inti, kartu penyempurna
 * (rumah, tempat ibadah, sekolah — dengan atau tanpa data pipa lama dan kedalaman sumur), atau
 * kartu kasus teknis. Batas endpoint jawaban diturunkan dari sini.
 *
 * Dihitung dengan MEMANGGIL penyusun kartunya, bukan dijumlah tangan: dua kali angka tangan di
 * sini tertinggal dari kartunya dan jawabannya ditolak 400 — kartu tempat ibadah 5 pertanyaan
 * (laporan pemilik 2026-10-12), lalu kartu rumah 7 pertanyaan setelah dua keran tambahan masuk
 * (P33-04) sementara batasnya masih 6 (produksi 2026-11-03: masjid 2 lantai).
 */
export const MAX_ANSWERS_PER_CARD = Math.max(
  MAX_CLARIFICATION_QUESTIONS,
  MAX_TECHNICAL_QUESTIONS,
  ...CARD_SHAPES.map(
    (shape) =>
      CONFIRMABLE_CORE_FIELDS.length +
      // Belum ada satu pun yang diketahui, sumbernya pompa: kartu terpanjang yang mungkin.
      houseRefinementQuestions(
        () => false,
        DEFAULT_LOCALE,
        shape.buildingType,
        'pump',
        shape.workType,
        // Kartu terpanjang yang mungkin: pembuangan ikut, jadi tujuan air bekas ikut ditanya.
        'both',
      ).length,
  ),
);

/** Isian ukuran bangunan/tanah untuk kartu lain (pertanyaan kewajaran, review putaran 3). */
export function dimensionQuestionInputs(
  locale: Locale = DEFAULT_LOCALE,
): NonNullable<ClarificationQuestion['inputs']> {
  return toQuestion('building.dimensions', locale)!.inputs!;
}

/**
 * Isian jumlah lantai untuk kartu kewajaran "rumah tinggal 50 lantai" (smoke test 13 Nov 2026):
 * yang perlu dibetulkan di sana angka lantainya, bukan ukuran bangunannya.
 */
export function floorCountQuestionInputs(
  locale: Locale = DEFAULT_LOCALE,
): NonNullable<ClarificationQuestion['inputs']> {
  const en = locale === 'en';
  return [
    {
      key: 'value',
      unit: '',
      group: en ? 'Number of floors' : 'Jumlah lantai',
      label: en ? 'Floors' : 'Lantai',
      required: true,
      min: 1,
      max: 200,
    },
  ];
}
/** `"lengthM=8;widthM=12;…"` → ukuran, dengan pagar yang sama seperti kartu ukuran; selain itu `null`. */
export function parseDimensionAnswer(option: string): Dimensions | null {
  return option.includes('=') ? (inputValues(option, DIMENSION_INPUTS) as Dimensions | null) : null;
}

/** `"value=50"` → jumlah lantai dari kartu kewajaran; selain itu `null`. */
export function parseFloorCountAnswer(option: string): number | null {
  const value = option.includes('=')
    ? inputValues(option, [
        {
          key: 'value',
          unit: '',
          group: { id: 'Jumlah lantai', en: 'Number of floors' },
          label: { id: 'Lantai', en: 'Floors' },
          required: true,
          min: 1,
          max: 200,
        },
      ])?.['value']
    : undefined;
  return value ?? null;
}
