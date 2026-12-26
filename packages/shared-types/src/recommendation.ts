/**
 * Agregat Recommendation — hasil konsultasi yang bisa dibaca, disimpan, dan diaudit.
 * docs/DOMAIN_MODEL.md §7 · SPEC §8.
 *
 * Dua invarian membentuk tipe-tipe di sini:
 *
 * **REC-1.** `headline` dan `body` adalah prosa LLM yang **hanya menjelaskan** angka
 * yang sudah dihitung. Angka di dalamnya diekstrak dan dicocokkan dengan `stats`,
 * `SystemLine`, dan `BomItem`; yang tidak cocok membuat prosanya dibuang.
 *
 * **T-1.** Setiap nilai teknik yang tampil punya minimal satu trace — karena itu
 * `SystemLine` dan `BomItem` membawa `traceIds`, dan kolom "DASAR PERHITUNGAN"
 * dirender dari trace, bukan dari prosa.
 */

import type { KeyValue } from './assistant-card.js';
import type { Provenance } from './provenance.js';
import type { ProductMatchState } from './catalog.js';
import type { BuildingType } from './requirement.js';

/** Lima statistik di layar 06. */
export interface RecommendationStats {
  readonly outletCount: number;
  readonly mainSize: string;
  readonly branchCount: number;
  readonly fixtureConnectionSize: string;
  readonly productCount: number;
}

/** Peran sebuah baris/segmen dalam sistem — juga menentukan warna bar di UI. */
export type SystemRole = 'main' | 'riser' | 'branch' | 'fixture' | 'fitting';

/**
 * Sistem tempat sebuah baris material atau produk dipakai — membagi BOQ menjadi bagian
 * (DD-01 #8). Ventilasi ikut jalurnya: ventilasi air kotor di `soil`, air bekas di `waste`.
 */
export type BomSystem = 'clean_water' | 'soil' | 'waste';

/** Satu baris tabel "Rekomendasi Sistem" (layar 06). */
/** Satu langkah hitung yang bisa dibaca pengguna — judul + penjelasan aturan, tanpa kode aturan. */
export interface CalculationStep {
  readonly title: string;
  readonly text: string;
  /** Kode plambing sumber angkanya, bila langkah itu mengambil nilai dari tabel kode. */
  readonly source?: string;
}

export interface SystemLine {
  readonly name: string;
  readonly path: string;
  readonly size: string;
  readonly reason: string;
  readonly provenance: Provenance;
  readonly traceIds: readonly string[];
  readonly role: SystemRole;
  /** Ukuran menurut hitungan, hanya bila pengguna memilih yang lebih besar (P42-40). */
  readonly calculatedSize?: string;
  /** Langkah hitung jalur ini, berurutan — panel "detail teknis". Rekomendasi lama tidak punya. */
  readonly steps?: readonly CalculationStep[];
}

/**
 * Pipa lama yang sudah terpasang dan hasil pemeriksaan kapasitasnya (ENG-901), sebagai DATA —
 * supaya "pipa lama saya masih bisa dipakai?" dijawab dari hitungan, bukan diparse dari nama baris
 * sistem (produksi 2026-11-02: pertanyaan itu dijawab umur pakai pipa pada umumnya).
 */
export interface ExistingPipeCheck {
  readonly mode: 'replace_all' | 'replace_partial' | 'extend';
  /** Ukuran pipa lama seperti tercatat; `null` = belum disebut. */
  readonly size: string | null;
  /** `true`/`false` = hasil ENG-901; `null` = tidak diperiksa, alasannya di `uncheckedReason`. */
  readonly sufficient: boolean | null;
  /** Ukuran yang dibutuhkan beban total, bila kapasitasnya diperiksa. */
  readonly requiredSize?: string;
  /** Mengapa kapasitasnya tidak diperiksa — kalimat bahasa pengguna, sudah dipilih pemanggil. */
  readonly uncheckedReason?: string;
}

export interface SelectedProduct {
  readonly productId: string;
  readonly size: string;
  readonly role: SystemRole;
  readonly matchState: ProductMatchState;
  readonly reason: string;
  /**
   * Varian lain yang sama-sama cocok (katalog Pralon: ujung, warna, panjang batang, merek) —
   * ≤ 10, urut kriteria pemilihan yang sama (docs/MATCHER_V2_PROPOSAL.md §1). Kartu menampilkan
   * satu; drawer boleh menampilkan sisanya.
   */
  readonly alternatives?: readonly { readonly productId: string; readonly name: string }[];
  /** Nama katalog produk terpilih — untuk baris material yang jumlahnya menyusul (TC-H-05). */
  readonly name?: string;
  /**
   * Peruntukan dalam bahasa percakapan ("Pipa utama", "Air kotor", "Ventilasi air bekas") — lebih
   * tepat daripada `role`, yang sama untuk pipa utama air bersih dan jalur air kotor (TC-H-05/06).
   */
  readonly purpose?: string;
  /** Sistem tempat produk ini dipakai (DD-01); rekomendasi lama tidak punya. */
  readonly system?: BomSystem;
  /** Keluarga dan kategori katalog ("PVC AW", "FITTING · TEE") — gambar kartu produk (P17-06). */
  readonly family?: string;
  readonly category?: string;
}

/**
 * Satu SKU dalam solusi (TC-H-05): tab Produk, daftar material, ringkasan "Ada N produk Pralon",
 * dan `stats.productCount` diturunkan dari daftar yang sama. Satu SKU bisa melayani beberapa peran
 * (pipa utama + riser); `counted` = punya baris jumlah di material, selain itu jumlahnya menyusul.
 */
export interface SkuLine {
  readonly productId: string;
  readonly name?: string;
  readonly selections: readonly SelectedProduct[];
  readonly counted: boolean;
  readonly kind: 'pipe' | 'fitting';
}

/**
 * Acuan yang dipakai sebuah hitungan, tanpa duplikat, urut kemunculan — dikumpulkan dari sumber
 * tiap langkah dan tiap baris asumsi, ditambah kutipan lain yang sudah dipegang pemanggil (laporan
 * memberi `standard` tiap aturan di halaman dasar perhitungan).
 *
 * Satu daftar menjawab pertanyaan yang tidak terjawab sumber per langkah: pedoman apa saja yang
 * dipakai seluruh hitungan ini (pertanyaan pemilik 2026-11-03). Satu langkah boleh menyebut lebih
 * dari satu dokumen, dipisah titik koma.
 */
export function citedSources(
  of: {
    readonly systemLines: readonly SystemLine[];
    readonly assumptions: readonly Assumption[];
  },
  extra: readonly (string | null | undefined)[] = [],
): readonly string[] {
  const out: string[] = [];
  const add = (value: string | null | undefined): void => {
    if (value === null || value === undefined) return;
    for (const part of value.split(';')) {
      const one = part.trim();
      if (one !== '' && !out.includes(one)) out.push(one);
    }
  };
  for (const line of of.systemLines) for (const step of line.steps ?? []) add(step.source);
  for (const assumption of of.assumptions) add(assumption.source);
  for (const one of extra) add(one);
  return out;
}

export function skuLines(recommendation: {
  readonly products: readonly SelectedProduct[];
  readonly bom: readonly { readonly productId?: string }[];
}): readonly SkuLine[] {
  const counted = new Set(recommendation.bom.map((b) => b.productId).filter(Boolean));
  const order: string[] = [];
  const byId = new Map<string, SelectedProduct[]>();
  for (const product of recommendation.products) {
    if (product.matchState === 'INFORMATION_UNAVAILABLE') continue;
    if (!byId.has(product.productId)) {
      byId.set(product.productId, []);
      order.push(product.productId);
    }
    byId.get(product.productId)!.push(product);
  }
  return order.map((productId) => {
    const selections = byId.get(productId)!;
    const named = selections.find((s) => s.name !== undefined);
    return {
      productId,
      ...(named?.name !== undefined ? { name: named.name } : {}),
      selections,
      counted: counted.has(productId),
      kind: selections.every((s) => s.role === 'fitting') ? 'fitting' : 'pipe',
    };
  });
}

export type BomUnit = 'batang' | 'pcs' | 'kaleng' | 'meter';

/**
 * Dasar perhitungan satu baris BOQ, dari kode yang menghitungnya (bukan dipecah dari kalimat):
 * dari mana panjang/jumlahnya, hitungannya, dan hasilnya.
 */
export interface BomCalc {
  /** "Panjang + lebar bangunan dan beda tinggi ke titik air tertinggi". */
  readonly method: string;
  /** "25,5 m ÷ 4 m = 6,38". */
  readonly working: string;
  /** "7 batang". */
  readonly result: string;
}

/** Statistik layar 06 untuk solusi IRIGASI (OQ-47) — menggantikan lima statistik bangunan. */
export interface IrrigationStats {
  readonly areaHa: number;
  readonly designFlowLs: number;
  readonly mainSize: string;
  readonly pumpRequired: boolean;
  readonly productCount: number;
}

export interface BomItem {
  readonly item: string;
  /**
   * Produk katalog yang dihitung jumlah belinya. Baris dengan produk yang sama digabung
   * (`mergeBomBySku`) — dua peran (mis. transfer + riser) tidak lagi menjadi dua baris SKU sama.
   */
  readonly productId?: string;
  readonly size: string;
  readonly quantity: number;
  readonly unit: BomUnit;
  /** Teks kolom "DASAR PERHITUNGAN" — dari trace aturan, bukan dari prosa LLM. */
  readonly basis: string;
  readonly provenance: Provenance;
  readonly traceIds: readonly string[];
  /** Bagian BOQ (DD-01 #8); rekomendasi lama tidak punya → bagian "Material". */
  readonly system?: BomSystem;
  /** Peruntukan dalam bahasa pengguna ("Pipa utama", "Cabang") — kolom Uraian BOQ. */
  readonly purpose?: string;
  /** Panjang bersih pipa sebelum dibulatkan ke batang — kolom Keterangan BOQ. */
  readonly netLengthM?: number;
  /** Hitungan baris ini dalam tiga bagian — tabel "Dasar perhitungan" (DD-01 #9). */
  readonly calc?: BomCalc;
  /**
   * Barang yang dibutuhkan tetapi jumlahnya belum dihitung (sok, dop, lem — review laporan 0015):
   * tampil di BOQ tanpa angka, `quantity` diabaikan.
   */
  readonly pending?: true;
  /**
   * Apa yang kurang supaya baris ini punya angka, dalam bahasa pengguna. Tanpa ini keterangannya
   * memakai kalimat baku per jenis baris — dan untuk pipa kalimat itu "menunggu ukuran bangunan",
   * yang keliru bila ukurannya sudah disebut dan yang hilang justru hal lain (OQ-98).
   */
  readonly pendingNote?: string;
  /**
   * Lini produk Pralon yang belum ada di data katalog (Solvent Cement — materi perusahaan, keputusan
   * pemilik 2026-10-14): BOQ menyuruh menanyakannya ke Pralon, bukan memakai produk setara.
   */
  readonly askPralon?: true;
  /**
   * Dikerjakan di lapangan, bukan barang yang dibeli (bak kontrol): BOQ tidak menyuruh mencari
   * produk setara, karena tidak ada produk apa pun yang menggantikannya.
   */
  readonly onSite?: true;
  /**
   * Panjang batang dan sisa potong yang dipakai menghitung baris pipa ini — supaya baris ber-SKU
   * sama bisa digabung lalu dibulatkan SEKALI (review putaran 3, 4a), bukan dijumlah per peran.
   */
  readonly rod?: { readonly meters: number; readonly productName: string };
  readonly allowancePct?: number;
  /**
   * Sambungan pipa-ke-pipa di baris ini (ENG-015, masukan Leo 2026-10-22: batang yang disambung
   * butuh sok). Dipakai merakit baris "Sok" dengan angka, bukan "dihitung saat pemasangan".
   */
  readonly joints?: {
    readonly runs: number;
    readonly runLengthM: number;
    readonly sockets: number;
  };
  /** Hanya bila `PRICING_ENABLED` (OQ-03). */
  readonly unitPrice?: number;
  readonly subtotal?: number;
}

export interface Assumption {
  readonly text: string;
  /**
   * Field kebutuhan yang terdampak. Inilah yang membuat "Perbaiki asumsi ini →"
   * bisa membuka field yang tepat alih-alih melempar pengguna ke awal percakapan.
   * Kosong = baris penjelasan cara hitung, bukan asumsi yang bisa diubah (tanpa tombol).
   */
  readonly fieldPath: string;
  readonly ruleId?: string;
  /**
   * Kode atau dokumen yang memberi angka ini, bila ada — dirender di bawah baris asumsinya,
   * sama seperti `source` pada langkah hitungan. Angka yang dasarnya praktik umum atau
   * keputusan pemilik tidak punya ini.
   */
  readonly source?: string;
  /**
   * ID di registry asumsi terpusat (`packages/engineering/src/parameters/assumptions.ts`)
   * bila nilai ini lahir dari sana — supaya asumsi yang sama tampil dengan identitas yang
   * sama di setiap kasus dan bisa diganti nilainya di satu tempat.
   */
  readonly assumptionId?: string;
  /** Nilai angka asumsi saat ini — ada berarti baris ini bisa diganti nilainya di tempat. */
  readonly value?: number;
  readonly unit?: string;
  /** Nilai ini dari pengguna (menggantikan asumsi baku), bukan tebakan sistem. */
  readonly userSet?: boolean;
  /**
   * Masukan di luar kewajaran yang tetap dihitung (review putaran 3, 2): selain di tabel Asumsi,
   * tampil sebagai banner di atas Ringkasan dan di sampul laporan (review putaran 4, 6b).
   */
  readonly needsVerification?: true;
}

/** Status kandidat ukuran — kosakata tertutup dari engine (Kelompok F/H), label di UI. */
export type OptionStatus = 'ok' | 'too_fast' | 'too_slow' | 'high_loss' | 'too_small';

/**
 * Satu kandidat ukuran pipa yang DIPERTIMBANGKAN engine (brief Fase 14 §28 "Opsi"):
 * bukan hanya yang dipilih, supaya tradeoff-nya terlihat. Angka dari engine, catatan dari kode.
 */
export interface SolutionOption {
  readonly size: string;
  readonly status: OptionStatus;
  /** Dipilih sebagai rekomendasi utama. */
  readonly recommended: boolean;
  /** Satu ukuran di atas rekomendasi: kerugian lebih rendah, biaya pipa lebih tinggi. */
  readonly alternative: boolean;
  /** Angka kandidat berlabel bahasa pengguna (kecepatan, kerugian gesek, kapasitas, …). */
  readonly metrics: readonly KeyValue[];
  /** Tradeoff dalam bahasa pengguna — deterministik dari status. */
  readonly note: string;
}

export type OutputReadiness = 'ready' | 'partial' | 'missing_data';

/** Kesiapan satu keluaran (pemilihan bahan, sizing pipa, pompa, …) dari `ReadinessResolver`. */
export interface ReadinessItem {
  readonly output: string;
  readonly label: string;
  readonly readiness: OutputReadiness;
  /** Label parameter wajib yang masih kurang. */
  readonly missing: readonly string[];
  /** Label parameter yang akan memperbaiki hasil. */
  readonly improvable: readonly string[];
}

/**
 * Bagian tetap jawaban teknis (brief §28), diisi dari state dan hasil engine — bukan dari model.
 * Ringkasan = `headline`/`body`, Asumsi = `assumptions`, Produk = `products`; yang di sini adalah
 * bagian yang sebelumnya tidak punya tempat: data diketahui, perhitungan, opsi, kesiapan, data kurang.
 */
export interface ComposedResponse {
  /** Data yang diketahui — parameter dari pengguna (`origin: known`), label + nilai bersatuan. */
  readonly knownData: readonly KeyValue[];
  /** Parameter yang diisi asumsi (`origin: assumed`) — berdampingan dengan asumsi engine. */
  readonly assumedData: readonly KeyValue[];
  /** Perhitungan: satu baris per aturan yang dijalankan, penjelasan dari trace. */
  readonly calculations: readonly KeyValue[];
  readonly options: readonly SolutionOption[];
  readonly readiness: readonly ReadinessItem[];
  /** Data yang masih dibutuhkan: label parameter → pertanyaan bahasa pengguna (maks. 4). */
  readonly missingData: readonly KeyValue[];
}

/**
 * Satu butir kebutuhan di Ringkasan bergambar (DD-01 #1): apa yang dilayani instalasi ini, dari
 * data hitungan engine — bukan dari teks percakapan. Teks dan gambarnya dipilih tampilan.
 */
export type NeedKind =
  | 'building'
  | 'bathroom'
  | 'water_closet'
  | 'basin'
  | 'kitchen'
  | 'urinal'
  | 'wudhu_tap'
  | 'rooftop_tank'
  | 'ground_tank'
  | 'municipal'
  | 'well_pump'
  | 'booster_pump'
  /** Pompa antara tandon bawah dan toren atap (ENG-713, temuan 9). */
  | 'transfer_pump'
  /** Grease trap dapur sebelum jalur air bekas bersama (ENG-606, temuan 10). */
  | 'grease_trap'
  | 'drainage';

export interface SolutionNeed {
  readonly kind: NeedKind;
  readonly count: number;
  /** Sebaran per lantai, lantai teratas lebih dulu (perkiraan engine bila denah belum ada). */
  readonly perFloor?: readonly { readonly floor: number; readonly count: number }[];
  /** Hanya `kind: 'building'`. */
  readonly building?: {
    readonly type: BuildingType;
    readonly floors: number;
    readonly floorHeightM: number;
    readonly lengthM?: number;
    readonly widthM?: number;
    /** Ukuran pipa utama air bersih — denah (P17-07). */
    readonly mainSize?: string;
    /** Cabang air bersih per lantai dengan isinya, dari engine (ENG-707) — denah (P17-07). */
    readonly branches?: readonly NeedBranch[];
  };
  /** `booster_pump`: sisa tekanan di titik air tertinggi tanpa pompa. */
  readonly residualBar?: number;
  /** `booster_pump`: dudukan toren (m di atas atap) yang cukup tanpa pompa — pilihan lainnya. */
  readonly minimumStandM?: number;
  /** `well_pump`: kedalaman muka air sumur yang dihitung; `wellDepthAssumed` bila perkiraan. */
  readonly wellDepthM?: number;
  readonly wellDepthAssumed?: boolean;
  /** `well_pump`: muka air di luar batas sedot pompa biasa → pompa jet / submersible. */
  readonly deepWell?: boolean;
  /**
   * `transfer_pump`: debit dan head minimal pompa tandon bawah → toren atap (ENG-713). Head
   * MINIMAL: margin pompa adalah pilihan pemasang, bukan angka yang dikarang di sini.
   */
  readonly pumpFlowLpm?: number;
  readonly pumpHeadM?: number;
  /**
   * `drainage`: ke mana air bekas dibuang (ENG-606, temuan 10). `greyWaterAssumed` berarti
   * tujuannya belum dipilih pengguna, jadi yang dipakai anggapan.
   */
  readonly greyWaterDestination?: 'municipal_drain' | 'treatment_plant' | 'soakaway';
  readonly greyWaterAssumed?: boolean;
  /** `drainage`: ukuran jalur air kotor dan air bekas, dan ventilasinya. */
  readonly soilSize?: string;
  readonly wasteSize?: string;
  readonly soilVentSize?: string;
  readonly wasteVentSize?: string;
}

/** Satu cabang air bersih di satu lantai: ukurannya dan alat yang dilayaninya. */
export interface NeedBranch {
  readonly floor: number;
  readonly size: string;
  readonly bathrooms: number;
  readonly basins: number;
  readonly kitchens: number;
  readonly urinals: number;
}

/** Satu ukuran pipa utama yang bisa dipilih, dengan akibatnya (P42-40). */
export interface MainSizeOption {
  readonly size: string;
  /** `false` = lebih kecil dari hasil hitungan, jadi tidak bisa dipilih. */
  readonly sufficient: boolean;
  /** Alirannya di bawah batas pembersihan sendiri: kotoran bisa mengendap. */
  readonly slow: boolean;
  readonly velocityMs: number;
  readonly pressureLossM: number;
  /** Toren atap: tekanan di titik air tertinggi dengan ukuran ini; selain itu `null`. */
  readonly residualBar: number | null;
}

export interface MainSizeChoices {
  readonly calculated: string;
  readonly current: string;
  readonly options: readonly MainSizeOption[];
}

export interface Recommendation {
  readonly id: string;
  readonly conversationId: string;
  readonly snapshotId: string;
  /** Dibekukan saat pembuatan — laporan lama tetap menjelaskan katalog yang dipakai. */
  readonly catalogVersionId: string;
  readonly headline: string;
  readonly body: string;
  /** Jalur guna; tidak ada = bangunan (rekomendasi lama). `technical` = kasus teknis umum (Fase 14). */
  readonly kind?: 'building' | 'irrigation' | 'technical';
  readonly stats: RecommendationStats;
  /** Hanya untuk `kind: 'irrigation'`; `stats` tetap terisi demi pembaca lama. */
  readonly irrigationStats?: IrrigationStats;
  /** Statistik ringkasan kasus teknis umum (`kind: 'technical'`), label bahasa pengguna. */
  readonly highlights?: readonly KeyValue[];
  /** Bagian tetap jawaban teknis (Fase 14 §28); hanya `kind: 'technical'`. */
  readonly composition?: ComposedResponse;
  readonly systemLines: readonly SystemLine[];
  /** Pekerjaan di instalasi yang sudah terpasang (P32-52); `undefined` = bangun baru. */
  readonly existingPipe?: ExistingPipeCheck;
  /** Kebutuhan bergambar di Ringkasan (DD-01 #1); hanya solusi bangunan yang dihitung sejak P17-04. */
  readonly needs?: readonly SolutionNeed[];
  /** Pilihan dudukan toren (P22-04); hanya solusi bangunan bersumber toren atap. */
  readonly tankStand?: TankStandView;
  readonly products: readonly SelectedProduct[];
  readonly bom: readonly BomItem[];
  readonly assumptions: readonly Assumption[];
  /** Provenance paling lemah di seluruh isi — satu asumsi membuat solusinya asumsi. */
  readonly overallProvenance: Provenance;
  readonly createdAt: string;
  /**
   * Hanya di respons `GET /recommendations/:id`: dihitung dengan aturan yang sudah diganti atau
   * dihapus. Tidak disimpan — dinilai saat dibaca dari trace-nya.
   */
  readonly outdated?: boolean;
}

/**
 * Pilihan dudukan toren atap (ENG-711, P22-04): dak atap atau tiang toren, dengan tekanan di titik
 * air tertinggi untuk tiap pilihan — jawaban "toren harus setinggi apa supaya deras tanpa pompa".
 * Angka dari engine; tampilan hanya memilih kata dan gambar.
 */
export interface TankStandOption {
  readonly kind: 'roof_slab' | 'tower';
  /** Tinggi dudukan dari tanah (pelat atap atau puncak tiang). */
  readonly supportHeightM: number;
  readonly waterLevelM: number;
  readonly residualBar: number;
  readonly meetsMinimum: boolean;
  readonly comfortable: boolean;
}

export interface TankStandView {
  readonly options: readonly TankStandOption[];
  readonly recommendedIndex: number | null;
  readonly comfortableIndex: number | null;
  readonly minimumBar: number;
  readonly comfortBar: number;
  /** Ukuran pipa utama dari toren dan cabang di dalam rumah — disebut bersama tinggi toren. */
  readonly mainSize: string;
  readonly branchSizes: readonly string[];
}

/** Skenario "Coba ubah" (DD-01, P17-08). */
export type ScenarioId =
  'tank_raised' | 'add_bathroom' | 'municipal' | 'ground_tank' | 'rooftop_tank';

/** Angka engine yang dibandingkan antar skenario. */
export interface ScenarioMetrics {
  readonly outletCount: number;
  readonly mainSize: string;
  readonly velocityMs: number;
  readonly branches: readonly { readonly size: string; readonly count: number }[];
  readonly boosterPumpNeeded: boolean;
  /** Sisa tekanan di titik tertinggi dari toren atap; `null` bila sumbernya bukan toren atap. */
  readonly residualBar: number | null;
  readonly tankFill: {
    readonly netM: number;
    readonly size: string;
    /** Tekanan minimal di meteran supaya toren terisi (ENG-710); rekomendasi lama tidak punya. */
    readonly meterBar?: number;
  } | null;
}

export interface ScenarioComparison {
  readonly base: ScenarioMetrics;
  /** Kenaikan dudukan toren pada skenario `tank_raised` (tinggi satu lantai). */
  readonly raisedByM: number;
  readonly scenarios: readonly { readonly id: ScenarioId; readonly metrics: ScenarioMetrics }[];
}
