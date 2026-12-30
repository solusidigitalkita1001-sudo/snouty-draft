/**
 * CaseProfileRegistry (brief §2, §6 — fase 2).
 *
 * Satu profil per jenis kasus perpipaan: parameter yang aktif (diurutkan dari yang paling
 * menentukan), keluaran yang dijanjikan, dan kalkulasi yang dibutuhkan. Profil TIDAK berisi
 * rumus — ia memilih subset dari registry parameter dan menyetel kebutuhan per keluaran.
 *
 * `calculatorStatus: 'pending'` = kasus sudah dikenali dan ditanya dengan benar, tetapi
 * kalkulatornya belum ada (fase 3–4); muaranya validasi teknis terstruktur, bukan angka karangan.
 */

import type { CalculatedKey } from '../parameters/dependencies.js';
import type { EngineeringLocale } from '../parameters/locale.js';
import type { ParameterKey } from '../parameters/registry.js';
import type { OutputKey, OutputRequirement } from '../parameters/readiness.js';

export type CaseId =
  | 'residential_clean_water'
  | 'multistorey_building_water'
  | 'residential_cluster'
  | 'irrigation'
  | 'pump_transfer'
  | 'gravity_drainage'
  | 'stormwater'
  | 'culvert'
  | 'well_distribution'
  | 'fish_pond'
  // Hidroponik talang pipa PVC berlubang (keputusan pemilik 2026-12-10).
  | 'hydroponic'
  // Air minum ternak: jalur dari sumber ke kandang, dihitung dari debit yang disebut pengguna
  // (OQ-109, keputusan pemilik 2026-12-15).
  | 'livestock_water'
  // P32-11: kolam renang — sirkulasi dan filter, bukan isi-kuras seperti kolam ikan.
  | 'swimming_pool'
  // P22-05: proyek jaringan air minum (SPAM) dan jaringan air limbah (sewerage).
  | 'water_supply_network'
  | 'sewerage';

export interface CaseProfile {
  readonly id: CaseId;
  readonly label: string;
  readonly description: string;
  readonly labelEn: string;
  readonly descriptionEn: string;
  /** Urutan = prioritas bertanya bila sama-sama kurang. */
  readonly critical: readonly ParameterKey[];
  readonly important: readonly ParameterKey[];
  readonly optional: readonly ParameterKey[];
  readonly outputs: readonly OutputKey[];
  readonly calculations: readonly CalculatedKey[];
  /** Menimpa kebutuhan baku per keluaran (`OUTPUT_REQUIREMENTS`) untuk kasus ini. */
  readonly outputRequirements?: readonly OutputRequirement[];
  readonly calculatorStatus: 'available' | 'pending';
  /** Pertanyaan khusus kasus ini bila kalimat baku parameternya bisa disalahpahami di sini. */
  readonly questions?: Partial<
    Record<ParameterKey, { readonly question: string; readonly questionEn: string }>
  >;
  /** Parameter yang dianggap terpenuhi bila salah satu penggantinya diketahui. */
  readonly alternatives?: Partial<Record<ParameterKey, readonly ParameterKey[]>>;
  /**
   * Perluasan (P23-01): beban yang sudah dilayani instalasi lama, untuk cek kapasitas pipa lama
   * terhadap beban total. Tanpa ini kapasitasnya tidak dicek dan solusi menyebutkannya.
   */
  readonly existingLoad?: 'existing_outlets' | 'existing_connections';
  /**
   * Asumsi registry yang dipakai bila parameter KRITIS dijawab "Belum tahu" (P25-05). Parameter kritis
   * tanpa entri di sini tetap dianggap belum lengkap: hitungannya memang butuh angka itu, dan tidak ada
   * nilai bersumber untuk menggantinya (simulasi 2026-10-19: "Datanya sudah cukup" lalu analisis gagal).
   */
  readonly unknownDefaults?: Partial<Record<ParameterKey, string>>;
}

export const CASE_PROFILES: readonly CaseProfile[] = [
  {
    id: 'residential_clean_water',
    existingLoad: 'existing_outlets',
    label: 'Air bersih rumah tinggal',
    labelEn: 'Clean water for houses',
    description: 'Distribusi air bersih di rumah/kos/ruko dari toren, pompa, atau PDAM.',
    descriptionEn:
      'Clean water distribution in houses/boarding houses/shophouses from a tank, pump, or municipal supply.',
    critical: ['source_type', 'fluid_type', 'building_floors', 'bathrooms'],
    important: ['basins', 'kitchens', 'number_of_outlets', 'pump_required', 'route_length'],
    optional: ['building_type', 'building_height', 'material', 'installation_method'],
    outputs: ['material_selection', 'pipe_sizing', 'network_layout', 'bom', 'product_matching'],
    calculations: ['design_flow_calc', 'pipe_diameter', 'material_quantity'],
    outputRequirements: [
      {
        output: 'pipe_sizing',
        requires: ['building_floors', 'bathrooms'],
        calculations: [],
        improves: ['basins', 'kitchens', 'number_of_outlets', 'route_length'],
      },
      {
        output: 'material_selection',
        requires: ['fluid_type', 'source_type'],
        calculations: [],
        improves: ['building_floors', 'pump_required'],
      },
      {
        output: 'network_layout',
        requires: ['building_floors'],
        calculations: [],
        improves: ['route_length'],
      },
      {
        output: 'bom',
        requires: ['building_floors', 'bathrooms'],
        calculations: [],
        improves: ['route_length'],
      },
      {
        output: 'product_matching',
        requires: ['fluid_type'],
        calculations: [],
        improves: ['material'],
      },
    ],
    calculatorStatus: 'available',
  },
  {
    id: 'multistorey_building_water',
    existingLoad: 'existing_outlets',
    label: 'Air bersih gedung bertingkat',
    labelEn: 'Clean water for multi-storey buildings',
    description: 'Gedung ≥ 4 lantai: zonasi tekanan, riser, pompa transfer/booster.',
    descriptionEn: 'Buildings of 4+ floors: pressure zoning, risers, transfer/booster pumps.',
    // Penghuni menentukan kebutuhan air; luas per lantai cukup untuk memperkirakannya (ENG-501).
    critical: ['building_floors', 'number_of_occupants'],
    // Titik air per lantai menentukan pipa tiap lantai — ditanya seperti rumah (pemilik 2026-10-09).
    important: [
      'floor_area',
      'bathrooms_per_floor',
      'basins_per_floor',
      'building_height',
      'required_pressure',
      'material',
    ],
    optional: ['building_type', 'route_length', 'source_type'],
    alternatives: { number_of_occupants: ['floor_area'] },
    outputs: [
      'material_selection',
      'pipe_sizing',
      'pump_sizing',
      'network_layout',
      'product_matching',
    ],
    calculations: ['design_flow_calc', 'static_head_calc', 'pipe_diameter', 'pump_duty'],
    // Gedung dihitung dari penghuni dan jumlah lantai; panjang jalur = tinggi gedung bila tak
    // disebut (TRANSFER_ROUTE_VERTICAL) — kebutuhan baku per keluaran tidak berlaku di sini.
    outputRequirements: [
      {
        output: 'material_selection',
        requires: ['building_floors'],
        calculations: [],
        improves: ['building_height', 'required_pressure', 'material', 'route_length'],
      },
      {
        output: 'pipe_sizing',
        requires: ['building_floors', 'number_of_occupants'],
        calculations: [],
        improves: ['building_height', 'required_pressure', 'material', 'route_length'],
      },
      {
        output: 'pump_sizing',
        requires: ['building_floors', 'number_of_occupants'],
        calculations: [],
        improves: ['building_height', 'required_pressure', 'material', 'route_length'],
      },
      {
        output: 'network_layout',
        requires: ['building_floors'],
        calculations: [],
        improves: ['building_height', 'required_pressure', 'material', 'route_length'],
      },
      {
        output: 'product_matching',
        requires: ['building_floors', 'number_of_occupants'],
        calculations: [],
        improves: ['building_height', 'required_pressure', 'material', 'route_length'],
      },
    ],
    calculatorStatus: 'available',
  },
  {
    id: 'residential_cluster',
    existingLoad: 'existing_connections',
    label: 'Jaringan cluster perumahan',
    labelEn: 'Housing cluster network',
    description: 'Distribusi dari reservoir/sumur ke puluhan–ratusan sambungan rumah.',
    descriptionEn: 'Distribution from a reservoir/well to tens to hundreds of house connections.',
    critical: ['number_of_connections', 'route_length', 'static_head'],
    // Pemakaian serentak dan jumlah cabang tidak ditanya: debitnya sudah memperhitungkan rumah yang
    // memakai air bersamaan, dan bentuk jalurnya diatur di denah.
    important: ['source_type', 'bathrooms', 'terrain', 'required_pressure'],
    optional: [
      'simultaneous_usage',
      'number_of_branches',
      'total_area',
      'material',
      'installation_location',
    ],
    questions: {
      route_length: {
        question: 'Pipa utamanya dari sumber air sampai rumah paling ujung kira-kira berapa meter?',
        questionEn: 'Roughly how many metres is the main from the source to the farthest house?',
      },
      bathrooms: {
        question: 'Tiap rumah ada berapa kamar mandi?',
        questionEn: 'How many bathrooms does each house have?',
      },
    },
    outputs: [
      'material_selection',
      'pipe_sizing',
      'pump_sizing',
      'network_layout',
      'bom',
      'product_matching',
    ],
    calculations: ['network_peak_demand', 'pipe_diameter', 'pump_duty', 'material_quantity'],
    calculatorStatus: 'available',
  },
  {
    id: 'irrigation',
    label: 'Irigasi lahan',
    labelEn: 'Land irrigation',
    description: 'Sawah/kebun: debit dari luas dan metode, jalur utama, distribusi, pompa.',
    descriptionEn: 'Paddy/farm: flow from area and method, main route, distribution, pump.',
    critical: [
      'source_type',
      'total_area',
      'irrigation_method',
      'route_length',
      'source_elevation',
    ],
    important: ['pump_required', 'field_length', 'field_width', 'static_head'],
    optional: ['crop_type', 'terrain', 'material', 'operating_hours'],
    outputs: [
      'material_selection',
      'pipe_sizing',
      'pump_sizing',
      'network_layout',
      'bom',
      'product_matching',
    ],
    calculations: ['design_flow_calc', 'pipe_diameter', 'material_quantity'],
    outputRequirements: [
      {
        output: 'material_selection',
        requires: ['route_length'],
        calculations: [],
        improves: ['installation_location', 'exposed_to_sun'],
      },
      {
        output: 'pump_sizing',
        requires: ['irrigation_method', 'source_elevation'],
        calculations: [],
        improves: ['static_head', 'route_length', 'required_pressure'],
      },
      {
        output: 'product_matching',
        requires: ['total_area', 'irrigation_method', 'route_length'],
        calculations: [],
        improves: ['material'],
      },
    ],
    calculatorStatus: 'available',
  },
  {
    id: 'pump_transfer',
    // Pompa mengisi tandon: debit pengisian toren sambungan rumah (registry, keyakinan rendah).
    unknownDefaults: { design_flow: 'TANK_FILL_FLOW_0_25LS' },
    label: 'Transfer air dengan pompa',
    labelEn: 'Pumped water transfer',
    description: 'Memompa dari sumber ke tandon/reservoir/lahan lewat satu jalur panjang.',
    descriptionEn: 'Pumping from a source to a tank/reservoir/field along one long route.',
    // Sumber air tidak dipakai hitungannya, jadi "Belum tahu" tidak boleh menahannya (P42-41).
    critical: ['design_flow', 'route_length', 'static_head'],
    important: ['source_type', 'required_pressure', 'material', 'operating_hours', 'pump_power'],
    optional: ['nominal_diameter', 'terrain', 'installation_location'],
    outputs: ['material_selection', 'pipe_sizing', 'pump_sizing', 'bom', 'product_matching'],
    calculations: [
      'pipe_diameter',
      'friction_loss',
      'total_dynamic_head',
      'pump_duty',
      'material_quantity',
    ],
    calculatorStatus: 'available',
  },
  {
    id: 'gravity_drainage',
    label: 'Saluran gravitasi / drainase',
    labelEn: 'Gravity channel / drainage',
    description: 'Air kotor, limbah, atau drainase lahan mengalir dengan kemiringan.',
    descriptionEn: 'Dirty water, wastewater, or field drainage flowing by slope.',
    critical: ['design_flow', 'route_length'],
    important: [
      'slope',
      'fluid_type',
      'upstream_level',
      'downstream_level',
      'nominal_diameter',
      'pipe_fill_ratio',
    ],
    optional: ['material', 'burial_depth', 'soil_type'],
    outputs: ['material_selection', 'pipe_sizing', 'bom', 'product_matching'],
    calculations: ['gravity_capacity', 'material_quantity'],
    calculatorStatus: 'available',
  },
  {
    id: 'stormwater',
    unknownDefaults: {
      rainfall_intensity: 'RAINFALL_INTENSITY_150MMH',
      downspouts: 'DOWNSPOUT_SPACING_15M',
    },
    questions: {
      route_length: {
        question:
          'Panjang pipa dari talang atau saluran sampai ke pembuangannya kira-kira berapa meter?',
        questionEn: 'About how many metres of pipe run from the gutter or drain to the outfall?',
      },
    },
    label: 'Drainase air hujan',
    labelEn: 'Stormwater drainage',
    description: 'Limpasan hujan dari tangkapan ke saluran/outfall.',
    descriptionEn: 'Rainfall runoff from the catchment to the channel/outfall.',
    critical: ['catchment_area', 'rainfall_intensity'],
    important: [
      'catchment_surface',
      'downspouts',
      'slope',
      'runoff_coefficient',
      'route_length',
      'outfall_condition',
      'return_period',
    ],
    optional: ['material', 'burial_depth'],
    outputs: ['material_selection', 'pipe_sizing', 'bom', 'product_matching'],
    calculations: ['stormwater_discharge', 'gravity_capacity', 'material_quantity'],
    calculatorStatus: 'available',
  },
  {
    id: 'culvert',
    label: 'Gorong-gorong',
    labelEn: 'Culvert',
    description: 'Pipa melintasi jalan/tanggul: hidraulik + beban lalu lintas.',
    descriptionEn: 'Pipe crossing a road/embankment: hydraulics plus traffic load.',
    critical: ['design_flow', 'road_width', 'traffic_load'],
    important: ['slope', 'burial_depth', 'upstream_level', 'downstream_level', 'catchment_area'],
    optional: ['soil_type', 'material'],
    outputs: ['material_selection', 'pipe_sizing', 'product_matching'],
    calculations: ['culvert_size', 'gravity_capacity'],
    calculatorStatus: 'available',
  },
  {
    id: 'fish_pond',
    label: 'Kolam / tambak ikan',
    labelEn: 'Fish pond',
    description: 'Pengisian dan pembuangan kolam lele/nila/udang: pipa masuk, pipa kuras, fitting.',
    descriptionEn:
      'Filling and draining catfish/tilapia/shrimp ponds: inlet pipe, drain pipe, fittings.',
    critical: ['pond_length', 'pond_width'],
    important: ['pond_depth', 'number_of_ponds', 'source_type', 'route_length', 'fill_time_hours'],
    optional: ['static_head', 'material', 'pump_required'],
    outputs: ['pipe_sizing', 'material_selection', 'bom', 'product_matching'],
    calculations: ['design_flow_calc', 'pipe_diameter', 'material_quantity'],
    outputRequirements: [
      {
        output: 'pipe_sizing',
        requires: ['pond_length', 'pond_width'],
        calculations: [],
        improves: ['pond_depth', 'fill_time_hours', 'number_of_ponds'],
      },
      {
        output: 'material_selection',
        requires: [],
        calculations: [],
        improves: ['source_type', 'pump_required'],
      },
      {
        output: 'bom',
        requires: ['pond_length', 'pond_width'],
        calculations: [],
        improves: ['pond_depth', 'number_of_ponds', 'route_length'],
      },
      {
        output: 'product_matching',
        requires: ['pond_length', 'pond_width'],
        calculations: [],
        improves: ['material'],
      },
    ],
    calculatorStatus: 'available',
  },
  {
    id: 'hydroponic',
    label: 'Hidroponik talang pipa',
    labelEn: 'Pipe-channel hydroponics',
    description:
      'Rak hidroponik dari pipa PVC berlubang: pipa talang, lubang tanam, pipa pasok dan pipa balik ke bak nutrisi.',
    descriptionEn:
      'Hydroponic racks made of drilled PVC pipe: channel pipes, planting holes, supply and return pipes to the nutrient reservoir.',
    critical: ['gully_count', 'gully_length', 'reservoir_distance'],
    important: ['gully_size_inch', 'hole_spacing_cm'],
    optional: ['gully_flow_lpm'],
    outputs: ['pipe_sizing', 'bom', 'product_matching'],
    calculations: ['design_flow_calc', 'pipe_diameter', 'material_quantity'],
    outputRequirements: [
      {
        output: 'pipe_sizing',
        requires: ['gully_count'],
        calculations: [],
        improves: ['gully_flow_lpm'],
      },
      {
        output: 'bom',
        requires: ['gully_count', 'gully_length', 'reservoir_distance'],
        calculations: [],
        improves: ['gully_size_inch', 'hole_spacing_cm'],
      },
      {
        output: 'product_matching',
        requires: ['gully_count', 'gully_length', 'reservoir_distance'],
        calculations: [],
        improves: ['gully_size_inch'],
      },
    ],
    calculatorStatus: 'available',
  },
  {
    // Kalkulatornya jalur bertekanan yang sama dengan transfer pompa. Sengaja TANPA
    // `unknownDefaults` untuk debit: kebutuhan minum per ekor tidak ada di data mana pun, jadi
    // angkanya harus dari pengguna — tidak ada nilai yang boleh menggantikannya.
    id: 'livestock_water',
    label: 'Air minum ternak',
    labelEn: 'Livestock drinking water',
    description: 'Jalur air minum dari sumber ke kandang (nipple, tempat minum, palung).',
    descriptionEn: 'Drinking-water line from the source to the barn (nipples, drinkers, troughs).',
    critical: ['design_flow', 'route_length', 'static_head'],
    important: ['source_type', 'material'],
    optional: ['livestock_count', 'required_pressure', 'nominal_diameter'],
    outputs: ['material_selection', 'pipe_sizing', 'bom', 'product_matching'],
    calculations: ['pipe_diameter', 'friction_loss', 'total_dynamic_head', 'material_quantity'],
    calculatorStatus: 'available',
  },
  {
    id: 'swimming_pool',
    label: 'Kolam renang',
    labelEn: 'Swimming pool',
    description:
      'Jalur sirkulasi, filter, dan pengurasan kolam renang: debitnya dari waktu putar air, bukan dari waktu pengisian.',
    descriptionEn:
      'Circulation, filtration, and drain lines for a swimming pool: the flow comes from the turnover period, not from a fill time.',
    critical: ['pond_length', 'pond_width', 'pond_depth'],
    important: ['route_length', 'source_type', 'static_head'],
    optional: ['material', 'pump_required'],
    outputs: ['material_selection', 'pipe_sizing', 'bom', 'product_matching'],
    calculations: ['design_flow_calc', 'pipe_diameter', 'material_quantity'],
    // Waktu putar, filter, dan skimmer belum ada aturannya di registry — sampai ada, hitungannya
    // milik tim teknis Pralon (keputusan pemilik 2026-11-02). Isi-kuras kolam ikan bukan
    // penggantinya: yang menentukan ukuran kolam renang justru sirkulasinya.
    calculatorStatus: 'pending',
  },
  {
    id: 'well_distribution',
    // Pompa mengisi tandon: debit pengisian toren sambungan rumah (registry, keyakinan rendah).
    unknownDefaults: { design_flow: 'TANK_FILL_FLOW_0_25LS' },
    label: 'Sumur dan distribusi',
    labelEn: 'Well and distribution',
    description: 'Sumur bor/submersible ke tandon lalu distribusi.',
    descriptionEn: 'Bored/submersible well to a tank, then distribution.',
    critical: ['well_depth', 'design_flow', 'tank_elevation', 'route_length'],
    important: ['source_flow_capacity', 'pump_power', 'number_of_outlets'],
    optional: ['material', 'operating_hours', 'building_floors'],
    // Toren di atap rumah: tingginya dari jumlah lantai (3,5 m per lantai + dudukan 1 m, asumsi
    // registry yang sama dengan hitungan rumah) — pengguna lebih tahu lantainya daripada elevasinya.
    alternatives: { tank_elevation: ['building_floors'] },
    outputs: ['material_selection', 'pipe_sizing', 'pump_sizing', 'product_matching'],
    calculations: ['static_head_calc', 'pipe_diameter', 'pump_duty'],
    calculatorStatus: 'available',
  },
  {
    id: 'water_supply_network',
    existingLoad: 'existing_connections',
    label: 'Jaringan air minum (SPAM)',
    labelEn: 'Drinking-water network (SPAM)',
    description:
      'Pipa transmisi/distribusi air minum dari reservoir ke ratusan–ribuan sambungan rumah atau jiwa.',
    descriptionEn:
      'Drinking-water transmission/distribution from a reservoir to hundreds to thousands of house connections or people.',
    critical: ['number_of_connections', 'route_length', 'static_head'],
    important: [
      'number_of_branches',
      'source_pressure',
      'source_type',
      'required_pressure',
      'material',
      'terrain',
    ],
    optional: ['number_of_occupants', 'installation_location', 'pressure_class'],
    outputs: [
      'material_selection',
      'pipe_sizing',
      'pump_sizing',
      'network_layout',
      'bom',
      'product_matching',
    ],
    calculations: ['network_peak_demand', 'pipe_diameter', 'pump_duty', 'material_quantity'],
    calculatorStatus: 'available',
    // Jiwa yang dilayani menggantikan jumlah SR (ENG-408).
    alternatives: { number_of_connections: ['number_of_occupants'] },
  },
  {
    id: 'sewerage',
    existingLoad: 'existing_connections',
    label: 'Jaringan air limbah (sewerage)',
    labelEn: 'Sewerage network',
    description: 'Pipa air limbah domestik gravitasi dari sambungan rumah ke IPAL atau pengolahan.',
    descriptionEn: 'Gravity domestic sewer from house connections to a treatment plant.',
    critical: ['number_of_connections', 'route_length'],
    important: ['slope', 'upstream_level', 'downstream_level', 'material', 'burial_depth'],
    optional: ['number_of_occupants', 'design_flow', 'soil_type', 'nominal_diameter'],
    outputs: ['material_selection', 'pipe_sizing', 'bom', 'product_matching'],
    calculations: ['gravity_capacity', 'material_quantity'],
    calculatorStatus: 'available',
    // Jiwa (ENG-408) atau debit rencana yang disebut langsung menggantikan jumlah SR.
    alternatives: { number_of_connections: ['number_of_occupants', 'design_flow'] },
  },
];

const BY_ID: ReadonlyMap<CaseId, CaseProfile> = new Map(CASE_PROFILES.map((p) => [p.id, p]));

export function caseProfile(id: CaseId): CaseProfile {
  const profile = BY_ID.get(id);
  if (!profile) throw new Error(`profil kasus tidak terdaftar: ${id}`);
  return profile;
}

export function caseProfileLabel(id: CaseId, locale: EngineeringLocale): string {
  const p = caseProfile(id);
  return locale === 'en' ? p.labelEn : p.label;
}

export function caseProfileDescription(id: CaseId, locale: EngineeringLocale): string {
  const p = caseProfile(id);
  return locale === 'en' ? p.descriptionEn : p.description;
}

export function isCaseId(id: string): id is CaseId {
  return BY_ID.has(id as CaseId);
}

/** Semua parameter aktif sebuah kasus, urut prioritas. */
export function activeParameters(profile: CaseProfile): readonly ParameterKey[] {
  return [...profile.critical, ...profile.important, ...profile.optional];
}

/** Asumsi registry pengganti "Belum tahu" untuk parameter kritis sebuah kasus, bila ada (P25-05). */
export function unknownDefault(caseId: CaseId, key: ParameterKey): string | undefined {
  return CASE_PROFILES.find((p) => p.id === caseId)?.unknownDefaults?.[key];
}
