/**
 * RequirementState — kebutuhan pengguna sebagai state terstruktur, bukan transkrip.
 * docs/CONTEXT_ENGINE.md §2 · docs/DOMAIN_MODEL.md §4.
 *
 * Setiap field adalah `TrackedValue`, tidak pernah skalar telanjang: nilai tanpa
 * asal-usul adalah nilai yang tidak bisa dipertanggungjawabkan saat ditampilkan
 * (SPEC §5 Policy 4). Konteks inilah yang dikirim ke LLM — bukan riwayat chat
 * mentah — sehingga model tidak pernah menebak ulang apa yang sudah diketahui.
 */

import type { TrackedValue } from './provenance.js';

/**
 * Intent satu giliran percakapan. Kosakata tertutup; intent router memetakan
 * pesan bebas ke salah satunya, bukan mengarang nilai sendiri.
 *
 * Dua pembedaan yang menentukan (docs/AI_BEHAVIOR.md):
 *   - `PRODUCT_LOOKUP` dijawab query MySQL, bukan pencarian semantik.
 *   - `REQUIREMENT_MUTATION` mengubah state; `EXPLANATION_REQUEST` tidak. Salah di
 *     sini berarti mengubah kebutuhan pengguna tanpa diminta — maka bila ragu,
 *     sistem bertanya (`CLARIFICATION_NEEDED`), tidak menebak.
 */
export type Intent =
  | 'REQUIREMENT_STATEMENT'
  | 'REQUIREMENT_MUTATION'
  | 'PRODUCT_LOOKUP'
  | 'COMPANY_QUESTION'
  | 'EXPLANATION_REQUEST'
  | 'CLARIFICATION_ANSWER'
  | 'COMPETITOR_QUESTION'
  | 'OUT_OF_SCOPE'
  | 'CLARIFICATION_NEEDED';

/**
 * Subjek percakapan yang sedang aktif (Fase 16). Pesan lanjutan yang tidak berdiri sendiri —
 * "boleh", "lengkap dong", "semuanya", "yang tadi" — diselesaikan terhadap subjek ini, bukan
 * diklasifikasikan ulang seolah pesan lepas. "Pralon" bisa berarti perusahaan, merek, keluarga
 * produk, atau satu produk; begitu pengguna menetapkannya, pengertian itu bertahan sampai
 * pengguna benar-benar berganti topik.
 */
export type SubjectKind = 'company' | 'product' | 'material' | 'case';

/** Kedalaman jawaban yang diminta pengguna, dibaca dari bahasanya ("singkat", "lengkap", "semuanya"). */
export type AnswerDepth = 'brief' | 'standard' | 'detailed' | 'comprehensive';

export interface ConversationSubject {
  readonly kind: SubjectKind;
  /** Nama kanonik entitasnya: "PT Pralon", "PVC AW", "HDPE", atau `CaseId`. */
  readonly entity: string;
  /** Topik di dalam entitas: `company_profile`, `product_overview`, `comparison`, … */
  readonly topic: string;
  readonly depth: AnswerDepth;
}

/**
 * `place_of_worship` (2026-10-12): masjid, musala — dihitung dengan kelompok bangunan ibadah
 * (beban toilet umum, keran wudhu serentak, talang wudhu), bukan dengan rumus rumah.
 * `public_building` (2026-10-12): sekolah, klinik — toilet umum yang sama, tanpa wudhu.
 */
export type BuildingType =
  | 'residential'
  | 'boarding_house'
  | 'light_commercial'
  | 'industrial'
  | 'place_of_worship'
  | 'public_building';
export type WaterSource = 'rooftop_tank' | 'ground_tank' | 'pump' | 'municipal';
export type InstallationType = 'clean_water' | 'drainage' | 'both';

/**
 * Ukuran untuk panjang pipa: jalur utama yang disebut, dan/atau ukuran BANGUNAN (panjang × lebar,
 * m). Bangunan → jalur datar terjauh = panjang + lebar (asumsi tertulis di solusi).
 *
 * Ukuran TANAH dicatat terpisah (permintaan pemilik 2026-10-12: "bedain luas tanah sama luas
 * bangunan") dan tidak dipakai menghitung panjang pipa — pipa mengikuti bangunan, bukan pagar.
 */
export interface Dimensions {
  readonly mainRunMeters?: number;
  /** Panjang × lebar tapak bangunan. */
  readonly lengthM?: number;
  readonly widthM?: number;
  /**
   * Luas bangunan bila hanya luas yang disebut — total semua lantai, seperti lazimnya "LB" di
   * Indonesia; tapak = luas ÷ lantai, dianggap persegi (sisi = √tapak).
   */
  readonly areaM2?: number;
  /**
   * Luas SATU lantai ("luas setiap lantai 200 m²"): tapak = luas ini, tidak dibagi jumlah lantai.
   * Gedung kantor 3 lantai 200 m² per lantai pernah dihitung bertapak 8,2 × 8,2 m (2026-12-22).
   */
  readonly floorAreaM2?: number;
  /** Ukuran tanah: panjang × lebar dan/atau luas. Dicatat, tidak dipakai menghitung pipa. */
  readonly landLengthM?: number;
  readonly landWidthM?: number;
  readonly landAreaM2?: number;
}

export interface BuildingState {
  readonly type: TrackedValue<BuildingType>;
  readonly floors: TrackedValue<number>;
  /** Default 3,5 m → `ASSUMED` (ENG-004). */
  readonly floorHeightM: TrackedValue<number>;
  /** Kosong → BOM menjadi `ESTIMATED`, bukan `VERIFIED`. */
  readonly dimensions: TrackedValue<Dimensions>;
  /**
   * Jumlah kamar sewa (kos) — bukan kamar mandi. "kos 10 kamar" tidak berarti 10 kamar mandi:
   * kamar mandinya bisa di dalam tiap kamar atau bersama, dan itu yang ditanyakan sekali
   * (`fixtures.bathroomsPerRoom`, keputusan pemilik 2026-11-02). Opsional: state yang tersimpan
   * sebelum field ini ada dibaca sebagai kosong.
   */
  readonly rooms?: TrackedValue<number>;
}

export interface FixtureState {
  readonly bathrooms: TrackedValue<number>;
  readonly basins: TrackedValue<number>;
  readonly kitchens: TrackedValue<number>;
  /** Ditanyakan langsung di board layar 03. */
  readonly outletCount: TrackedValue<number>;
  /**
   * Keran wudhu (tempat ibadah, 2026-10-12) — dipakai serentak menjelang salat, bukan wastafel.
   * Opsional: state yang tersimpan sebelum field ini ada tidak memilikinya.
   */
  readonly wudhuTaps?: TrackedValue<number>;
  /**
   * Tempat wudhu — satu deret keran dengan satu talang pembuangan (2026-10-12). Opsional seperti
   * `wudhuTaps`.
   */
  readonly wudhuAreas?: TrackedValue<number>;
  /** Urinoir di toilet pria (tempat ibadah, 2026-10-12). Opsional seperti `wudhuTaps`. */
  readonly urinals?: TrackedValue<number>;
  /**
   * Kos: tiap kamar punya kamar mandi sendiri (true) atau kamar mandinya bersama (false). Jawaban
   * "sendiri" menjadikan jumlah kamar jumlah kamar mandinya; "bersama" membuat jumlah kamar
   * mandinya tetap ditanya, bukan dianggap. Opsional seperti `urinals`.
   */
  readonly bathroomsPerRoom?: TrackedValue<boolean>;
  /**
   * Keran di luar bangunan — keran taman, cuci kendaraan (masukan sales 2026-11-03). Titik air
   * yang nyata tetapi tidak ikut terhitung dari kamar mandi dan dapur. Opsional seperti
   * `urinals`: state yang tersimpan sebelum field ini ada dibaca sebagai kosong.
   */
  readonly outdoorTaps?: TrackedValue<number>;
  /** Keran tambahan di dalam bangunan, mis. ruang cuci di lantai atas. Opsional seperti di atas. */
  readonly upperFloorTaps?: TrackedValue<number>;
  /**
   * Mesin cuci — titik air bersih sekaligus beban air bekas lewat standpipe (smoke test
   * 13 Nov 2026, temuan 9). Opsional seperti di atas.
   */
  readonly washingMachines?: TrackedValue<number>;
  /**
   * Water heater. Dicatat, tetapi jalur air panasnya belum dihitung: sizing air panas menunggu
   * aturan teknik dari Pralon (OQ-99). Opsional seperti di atas.
   */
  readonly waterHeaters?: TrackedValue<number>;
  /** Floor drain di luar kamar mandi — balkon, ruang cuci. Beban air bekas. Opsional. */
  readonly balconyFloorDrains?: TrackedValue<number>;
  /**
   * Letak titik air per lantai yang diatur pengguna dengan menyeretnya di skema (pemilik
   * 2026-12-10). Tanpa ini letaknya sebaran perkiraan (ENG-008). Opsional seperti di atas.
   */
  readonly floorPlacement?: TrackedValue<FloorPlacement>;
}

/** Jenis titik air yang letaknya bisa diatur per lantai. */
export type FloorPlacementKind = 'bathrooms' | 'basins' | 'kitchens' | 'taps' | 'washingMachines';

/** Jumlah per lantai, urut dari lantai 1, untuk tiap jenis yang letaknya diatur pengguna. */
export type FloorPlacement = { readonly [kind in FloorPlacementKind]?: readonly number[] };

export interface WaterState {
  readonly source: TrackedValue<WaterSource>;
  readonly installationType: TrackedValue<InstallationType>;
  /** Ditanyakan langsung di board layar 03. */
  readonly boosterPump: TrackedValue<boolean>;
  /**
   * Kedalaman muka air sumur (m) — hanya sumber pompa sumur (review putaran 3). Opsional: state
   * tersimpan sebelum field ini ada dibaca sebagai kosong.
   */
  readonly wellDepthM?: TrackedValue<number>;
  /**
   * Pekerjaan: pipa yang ada diganti ke Pralon (P22-03, rumah subsidi berpipa murah) — jumlah
   * materialnya sama dengan instalasi baru pada jalur yang sama; yang berubah kata-katanya. Opsional
   * seperti `wellDepthM`.
   */
  readonly replaceExisting?: TrackedValue<boolean>;
  /**
   * Jenis pekerjaan renovasi (P23-03, pemilik 2026-10-19): `renovation` = disebut renovasi tanpa
   * jenisnya → ditanya; selain itu menentukan apa yang dihitung. `replaceExisting: true` lama dibaca
   * sebagai `replace_all`.
   */
  readonly workType?: TrackedValue<WorkType>;
  /** Ukuran pipa utama lama (label ukuran, mis. `3/4"`) — cek kapasitas saat perluasan. */
  readonly existingMainSize?: TrackedValue<string>;
  readonly existingPipeMaterial?: TrackedValue<ExistingPipeMaterial>;
  /** Titik air yang sudah terpasang (di luar yang baru) — beban total saat perluasan. */
  readonly existingOutlets?: TrackedValue<number>;
  /**
   * Perluasan (P25-06, keputusan pemilik 2026-10-19): titik air yang DITAMBAHKAN ("mau tambah 2 titik
   * air"). Bila ada, fixture rumah yang disebut adalah beban lama dan angka ini beban baru.
   */
  readonly addedOutlets?: TrackedValue<number>;
  /** Panjang pipa yang diganti (m) — penggantian sebagian. */
  readonly replacementLengthM?: TrackedValue<number>;
  /**
   * Jalur mana yang dikerjakan pada penggantian sebagian (smoke test 13 Nov 2026, temuan 2). Satu
   * pekerjaan memotong satu jalur: segmen pengganti, keluarga pipa, dan bagian BOQ-nya mengikuti
   * jalur itu — pekerjaan air kotor tidak boleh menghasilkan sok kelas AW.
   */
  readonly replacedLine?: TrackedValue<ReplacedLine>;
  /**
   * PDAM → tandon bawah → pompa transfer → toren atap (smoke test 13 Nov 2026, temuan 9): susunan
   * perumahan yang paling lazim, dan `source` sendiri tidak bisa menyatakannya karena ia hanya
   * memuat satu dari keempatnya. Pembagian airnya tetap gravitasi dari toren atap (`source` =
   * `rooftop_tank`); ketiga field ini yang menambahkan tandon bawah dan pompa di antaranya.
   *
   * Opsional seperti field air lainnya: state yang tersimpan sebelum ada field ini dibaca kosong.
   */
  readonly transferPump?: TrackedValue<boolean>;
  /** Volume tandon bawah (liter) bila disebut. */
  readonly groundTankL?: TrackedValue<number>;
  /** Volume toren atap (liter) bila disebut — menentukan debit pompa transfernya. */
  readonly roofTankL?: TrackedValue<number>;
  /**
   * Ke mana air bekas dibuang (smoke test 13 Nov 2026, temuan 10). Sumur resapan adalah tujuan
   * air hujan, jadi air bekas ke sana hanya atas pilihan pengguna — dan dengan peringatan.
   * Kosong = belum dipilih; dipakai yang paling lazim dan itu tampil sebagai anggapan.
   */
  readonly greyWaterDestination?: TrackedValue<GreyWaterDestination>;
}

/** Tujuan air bekas: saluran kota, IPAL/STP, atau sumur resapan (temuan 10). */
export type GreyWaterDestination = 'municipal_drain' | 'treatment_plant' | 'soakaway';

export type ReplacedLine = 'clean_water_main' | 'clean_water_branch' | 'soil' | 'waste';
export type WorkType = 'new' | 'replace_all' | 'replace_partial' | 'extend' | 'renovation';
/**
 * Bahan pipa lama. `unknown` adalah jawaban yang sah, bukan ketiadaan data: pengguna yang tidak
 * tahu bahan pipa rumahnya tetap bisa dihitung, dan sambungannya memakai kopling yang cocok untuk
 * bahan apa pun (ENG-902 `unknown`) alih-alih sok lem yang belum pasti pas.
 */
export type ExistingPipeMaterial = 'pvc' | 'galvanized' | 'hdpe' | 'ppr' | 'unknown';

/** Jalur bidang yang bisa dirujuk klarifikasi dan daftar informasi kurang. */
export type RequirementFieldPath =
  | 'building.type'
  | 'building.floors'
  | 'building.floorHeightM'
  | 'building.dimensions'
  | 'building.rooms'
  | 'fixtures.bathrooms'
  | 'fixtures.basins'
  | 'fixtures.kitchens'
  | 'fixtures.outletCount'
  | 'fixtures.wudhuTaps'
  | 'fixtures.wudhuAreas'
  | 'fixtures.urinals'
  | 'fixtures.bathroomsPerRoom'
  | 'fixtures.outdoorTaps'
  | 'fixtures.upperFloorTaps'
  | 'fixtures.washingMachines'
  | 'fixtures.waterHeaters'
  | 'fixtures.balconyFloorDrains'
  | 'fixtures.floorPlacement'
  | 'water.source'
  | 'water.installationType'
  | 'water.boosterPump'
  | 'water.wellDepthM'
  | 'water.replaceExisting'
  | 'water.workType'
  | 'water.existingMainSize'
  | 'water.existingPipeMaterial'
  | 'water.existingOutlets'
  | 'water.addedOutlets'
  | 'water.replacementLengthM'
  | 'water.replacedLine'
  | 'water.transferPump'
  | 'water.groundTankL'
  | 'water.roofTankL'
  | 'water.greyWaterDestination';

/**
 * Empat field inti yang menggerakkan meter "KELENGKAPAN DATA" dan menahan
 * rekomendasi (docs/CONTEXT_ENGINE.md §5). Field lain memperkaya hasil tetapi
 * tidak menahannya — angka 4 di sini satu sumber, bukan tersebar di kode.
 */
export const CORE_REQUIREMENT_FIELDS = [
  'water.source',
  'water.installationType',
  'building.floors',
  'fixtures.bathrooms',
] as const satisfies readonly RequirementFieldPath[];

export interface RequirementCompleteness {
  readonly filled: number;
  /** Data inti pekerjaan ini: 4, atau 3 untuk pekerjaan pembuangan saja (tanpa sumber air). */
  readonly required: 3 | 4;
}

/**
 * Jalur guna IRIGASI (keputusan pemilik 2026-10-06, OQ-47): kebutuhannya dikumpulkan dengan
 * kartu klarifikasi khusus, diberi arahan produk umum, lalu diteruskan ke tim teknis secara
 * terstruktur. Sizing otomatisnya menunggu aturan teknik irigasi dari Pralon — field-nya
 * sengaja terpisah dari field bangunan supaya mesin teknik tidak pernah menghitung dari
 * data yang bukan bangunan.
 */
export type IrrigationField =
  | 'irrigation.source'
  | 'irrigation.areaHa'
  | 'irrigation.method'
  | 'irrigation.distance'
  | 'irrigation.elevation'
  | 'irrigation.pump';

export interface IrrigationUseCase {
  readonly kind: 'irrigation';
  /** Jawaban apa adanya (label pilihan atau nilai yang disebut), `undefined` = belum ditanya/dijawab. */
  readonly answers: Readonly<Partial<Record<IrrigationField, string>>>;
}

/**
 * Jalur KASUS TEKNIS UMUM (Fase 14 — asisten teknik perpipaan umum): transfer pompa, saluran
 * gravitasi, air hujan, gorong-gorong, sumur, cluster, gedung bertingkat. Nilai disimpan
 * dengan kunci parameter universal (`packages/engineering` ParameterRegistry) — bukan field
 * bangunan — dan membawa asal-usulnya: `known` disebut/dipilih pengguna, `assumed` diisi.
 */
export interface TechnicalParameter {
  /** Label bahasa pengguna dari registry, disalin supaya klien tidak perlu registry. */
  readonly label: string;
  readonly value: number | string | boolean;
  readonly unit?: string;
  readonly origin: 'known' | 'assumed';
  /** Potongan kalimat pengguna yang menjadi dasarnya. */
  readonly evidence?: string;
}

export interface TechnicalUseCase {
  readonly kind: 'technical';
  /** `CaseId` profil kasus di `packages/engineering`; string supaya tipe ini tidak bergantung ke sana. */
  readonly caseId: string;
  readonly parameters: Readonly<Record<string, TechnicalParameter>>;
  /**
   * Nilai asumsi registry yang diganti pengguna ("Perbaiki asumsi ini"), per ID asumsi —
   * mis. `{ DEMAND_LPCD_150: 200 }`. Dipakai engine menggantikan nilai bakunya.
   */
  readonly assumptionOverrides?: Readonly<Record<string, number>>;
  /**
   * Denah cluster yang diatur pengguna, dalam meter: jalur pipa utama (titik pertama = sumber) dan
   * titik tiap rumah. Gugur bila jumlah rumah atau panjang jalurnya diubah lewat jalan lain.
   */
  readonly siteLayout?: {
    readonly main: readonly { readonly x: number; readonly y: number }[];
    readonly houses: readonly { readonly x: number; readonly y: number }[];
    /** Hanya kolam: garis saluran buang; `houses` berisi titik tengah kolamnya. */
    readonly channel?: readonly { readonly x: number; readonly y: number }[];
    /** Panjang jalur sebelum denahnya diatur; kosong bila tidak pernah disebut (kolam). */
    readonly statedRouteLengthM?: number;
  };
  /**
   * Pesan menyebut pekerjaan di instalasi yang ada ("renovasi", "pipa lama") tanpa jenisnya
   * (P23-01) — jenis pekerjaannya ditanya, bukan ditebak. Hilang setelah `work_type` tercatat.
   */
  readonly renovationHinted?: true;
  /**
   * Pesan yang dikenali sebagai kasus LAIN selagi kasus ini belum dihitung (OQ-108): kasusnya
   * tidak berganti diam-diam, pengguna yang memilih. `evidence` adalah kalimat yang memicunya,
   * supaya nilainya ikut terbaca bila ia memilih pindah. `declined` = sudah memilih lanjut, jadi
   * kasus yang sama tidak ditawarkan dua kali.
   */
  readonly switchOffer?: CaseSwitchOffer;
}

export interface CaseSwitchOffer {
  readonly caseId: string;
  readonly evidence: string;
  readonly declined?: true;
}

export type UseCaseState = IrrigationUseCase | TechnicalUseCase;

export interface RequirementState {
  readonly version: number;
  readonly intent: Intent;
  readonly building: BuildingState;
  readonly fixtures: FixtureState;
  readonly water: WaterState;
  /** Turunan, tidak disimpan — dihitung dari state (docs/CONTEXT_ENGINE.md §2). */
  readonly missingInformation: readonly RequirementFieldPath[];
  readonly completeness: RequirementCompleteness;
  /** Jalur guna khusus (irigasi); tidak ada = jalur bangunan biasa. */
  readonly useCase?: UseCaseState;
  /** Subjek percakapan aktif (Fase 16); tidak ada = belum ada topik yang ditetapkan. */
  readonly subject?: ConversationSubject;
  /**
   * Nilai pengganti asumsi angka untuk jalur bangunan (pemilik 2026-10-12: jarak keran wudhu 0,8 m
   * bisa diubah setelah hitungan selesai), per ID asumsi registry. Kasus teknis menyimpannya di
   * `useCase.assumptionOverrides`.
   */
  readonly assumptionOverrides?: Readonly<Record<string, number>>;
  /**
   * Masalah kewajaran masukan yang sudah ditegaskan pengguna ("sudah benar", review putaran 3):
   * tidak ditanyakan lagi, dan laporan mencatatnya sebagai data yang perlu diverifikasi.
   */
  readonly confirmedOutliers?: readonly string[];
  /**
   * Ukuran pipa utama yang dipilih pengguna di layar solusi (P42-40). `caseId` mengikat pilihan ke
   * kasusnya (`null` = bangunan): 4" untuk pipa sumur tidak ikut ke rumah yang dibahas berikutnya.
   */
  readonly chosenMainSize?: { readonly size: string; readonly caseId: string | null };
}

/** Pemicu sebuah snapshot terbentuk (kolom `requirement_snapshots.trigger`). */
export type SnapshotTrigger =
  'extraction' | 'clarification_answer' | 'user_edit' | 'default_applied' | 'subject_change';
