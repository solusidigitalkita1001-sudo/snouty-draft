/**
 * Jalur KASUS TEKNIS UMUM — fungsi murni, tanpa LLM (Fase 14, brief asisten teknik umum §2–§9).
 *
 * Kasus yang bukan rumah tinggal dan bukan irigasi (keduanya punya jalurnya sendiri): transfer
 * pompa, saluran gravitasi, air hujan, gorong-gorong, sumur, cluster, gedung bertingkat.
 * Alurnya sama seperti dua jalur itu — fakta tersurat dicatat, yang kurang ditanya dengan
 * redaksi bahasa pengguna, maksimum empat — tetapi kosakatanya parameter universal dari
 * `packages/engineering`, sehingga kalkulator fase 3–4 bisa langsung membacanya.
 *
 * Sampai kalkulator sebuah kasus tersedia, muaranya validasi teknis terstruktur: data yang sudah
 * rapi diteruskan ke tim teknis, bukan angka yang dikarang.
 */
import type { MutationOpLabel } from '../../understanding/domain/labels.js';
import {
  activeParameters,
  caseProfile,
  extractTechnicalContext,
  isCaseId,
  isParameterKey,
  parameterDefinition,
  parameterLabel,
  parameterOptionLabels,
  renovationCue,
  resolveMissingParameters,
  unitLabel,
  unknownDefault,
  type CaseId,
  type MissingParameter,
  type ParameterKey,
} from '@snouty/engineering';
import {
  DEFAULT_LOCALE,
  type ClarificationQuestion,
  type KeyValue,
  type Locale,
  type RequirementState,
  type TechnicalParameter,
  type TechnicalUseCase,
} from '@snouty/shared-types';

export const UNKNOWN = 'Belum tahu';

/** Kasus yang dilayani jalur lain — klasifikasi ke sini tidak membuka jalur teknis. */
const OWN_TRACK: readonly CaseId[] = ['residential_clean_water', 'irrigation'];

/** Kasus yang dihitung di jalur teknis umum ini — bukan rumah tinggal, bukan irigasi. */
export function isTechnicalTrackCase(id: string | null): id is CaseId {
  return id !== null && isCaseId(id) && !OWN_TRACK.includes(id);
}

/**
 * Kasus yang sebenarnya BAGIAN dari pekerjaan bangunan yang sedang dibahas: buangannya ke
 * septic tank, air hujan dari atapnya, pompa pendorongnya, sumurnya. Di percakapan yang
 * bangunannya sudah tercatat, menyebut salah satunya bukan proyek baru — jalur bangunan yang
 * menghitungnya. Produksi 2026-10-26: "septic tanknya 8 meter dari rumah" pada instalasi
 * pembuangan rumah 2 lantai membuka kasus saluran gravitasi, lalu menanyakan debit rencana,
 * kemiringan saluran, dan elevasi hulu — empat angka yang tidak dipunyai pemilik rumah,
 * padahal ukuran pipa buangannya dihitung dari jumlah alatnya.
 */
/**
 * Pesan ini menyatakan kasusnya SENDIRI, bukan satu ukuran dari pekerjaan bangunan yang sedang
 * dibahas: dua angka parameter atau lebih. "pipa buangan ke saluran kota 40 meter, beda tinggi
 * 1,5 m" punya panjang dan beda tinggi — saluran gravitasi yang memang bisa dihitung sendiri.
 * "septic tanknya 8 meter dari rumah" hanya punya satu angka; jenis cairannya terbaca dari kata,
 * bukan dari angka, jadi ia tidak ikut dihitung.
 */
export function statesOwnCase(caseId: CaseId, message: string): boolean {
  const figures = extractTechnicalContext(message, caseId).filter(
    (fact) => typeof fact.value === 'number',
  );
  return figures.length >= 2;
}

export const BUILDING_ASPECTS: readonly CaseId[] = [
  'gravity_drainage',
  'stormwater',
  'pump_transfer',
  'well_distribution',
  // Hidroponik yang disebut di rumah yang sudah tercatat adalah satu titik air di rumah itu, kecuali
  // pesannya membawa data raknya sendiri (jumlah dan panjang talang).
  'hydroponic',
];

/**
 * Kasus teknis untuk giliran ini: lanjutan percakapan teknis yang sudah berjalan, atau jenis
 * kasus yang DIKENALI dari pesan (katalog data `use-case`, P16-14 — menggantikan pengklasifikasi
 * regex berbobot). `null` = bukan jalur ini.
 */
export function detectTechnicalCase(
  useCase: string | null,
  state: RequirementState,
): CaseId | null {
  if (state.useCase?.kind === 'technical' && isCaseId(state.useCase.caseId)) {
    return state.useCase.caseId;
  }
  if (useCase === null || !isCaseId(useCase) || OWN_TRACK.includes(useCase)) return null;
  return useCase;
}

/** Dari jumlah ini, rumah-rumahnya dilayani satu jaringan, bukan instalasi di dalam satu rumah. */
const CLUSTER_MIN_HOUSES = 5;
const HOUSE_COUNT = /\b(\d{1,5})\s*(?:unit\s+|buah\s+)?(?:rumah|kavling|kk|houses|homes)\b/i;

/**
 * Kasus untuk pesan yang jenisnya seri di pemeringkat tetapi menyebut banyak rumah. "Perumahan 40
 * rumah, air dari sumur bor 300 meter" seri antara sumur dan perumahan, jatuh ke satu rumah tinggal,
 * dan 40 rumahnya hilang (uji situs 2026-12-30). Yang dibaca nilainya, bukan kalimatnya.
 */
export function caseFromHouseCount(message: string): CaseId | null {
  const houses = Number(HOUSE_COUNT.exec(message)?.[1] ?? 0);
  return houses >= CLUSTER_MIN_HOUSES ? 'residential_cluster' : null;
}

function parametersOf(state: RequirementState): Readonly<Record<string, TechnicalParameter>> {
  return state.useCase?.kind === 'technical' ? state.useCase.parameters : {};
}

/** Data yang digambarkan denah: berubah satu saja, denahnya tidak lagi cocok. */
const LAYOUT_PARAMETERS: readonly ParameterKey[] = [
  'number_of_connections',
  'number_of_units',
  'route_length',
  'number_of_ponds',
  'pond_length',
  'pond_width',
];

function withParameters(
  state: RequirementState,
  caseId: CaseId,
  parameters: Readonly<Record<string, TechnicalParameter>>,
  /** Pesan menyebut renovasi tanpa jenisnya (P23-02); gugur begitu `work_type` tercatat. */
  renovationHinted = state.useCase?.kind === 'technical' && state.useCase.renovationHinted === true,
): RequirementState {
  const hinted = renovationHinted && parameters['work_type'] === undefined;
  // Tawaran pindah kasus milik kasus yang sedang berjalan: ikut selama kasusnya sama, gugur
  // begitu kasusnya berganti.
  const offer =
    state.useCase?.kind === 'technical' && state.useCase.caseId === caseId
      ? state.useCase.switchOffer
      : undefined;
  // Nilai asumsi dan denah yang diatur pengguna ikut selama kasusnya sama. Denah gugur begitu
  // jumlah rumah, ukuran kolam, atau panjang jalurnya berubah: gambarnya tidak lagi menggambarkan kebutuhannya.
  const same =
    state.useCase?.kind === 'technical' && state.useCase.caseId === caseId ? state.useCase : null;
  const unchanged = (key: ParameterKey) => same?.parameters[key]?.value === parameters[key]?.value;
  const layout = LAYOUT_PARAMETERS.every(unchanged) ? same?.siteLayout : undefined;
  const useCase: TechnicalUseCase = {
    kind: 'technical',
    caseId,
    parameters,
    ...(same?.assumptionOverrides ? { assumptionOverrides: same.assumptionOverrides } : {}),
    ...(layout ? { siteLayout: layout } : {}),
    ...(hinted ? { renovationHinted: true } : {}),
    ...(offer ? { switchOffer: offer } : {}),
  };
  return { ...state, useCase };
}

/** Jumlah benda yang bisa ditambah atau dikurangi; ukuran dan jarak selalu nilai barunya. */
const COUNT_PARAMETERS: readonly ParameterKey[] = [
  'number_of_ponds',
  'number_of_units',
  'number_of_connections',
  'number_of_branches',
  'gully_count',
];

/**
 * "Tambah 1 kolam lagi" atas 3 kolam berarti 4 (uji situs 2026-12-30: tercatat 1 kolam). Angka yang
 * disebut sebagai hasil akhirnya ("jadi 5 kolam", "total 5") tetap nilai barunya.
 */
function changedCount(
  fact: { readonly key: ParameterKey; readonly value: number | string | boolean },
  current: TechnicalParameter | undefined,
  message: string,
  op: MutationOpLabel | null,
): number | string | boolean {
  if (op === null || !COUNT_PARAMETERS.includes(fact.key)) return fact.value;
  if (typeof fact.value !== 'number' || typeof current?.value !== 'number') return fact.value;
  if (/\b(?:jadi|menjadi|total(?:nya)?|semuanya|to|becomes?)\s+(?:ada\s+)?\d/i.test(message)) {
    return fact.value;
  }
  return Math.max(1, current.value + (op === 'add' ? fact.value : -fact.value));
}

/** Fakta tersurat di pesan dicatat sebagai `known`; pernyataan terbaru pengguna menang. */
export function applyTechnicalFacts(
  state: RequirementState,
  caseId: CaseId,
  message: string,
  /** Pesan mengganti pilihan bahan untuk pipa BARU: "ganti ke hdpe aja" bukan isyarat renovasi. */
  {
    switchesMaterial = false,
    countChange = null,
  }: {
    readonly switchesMaterial?: boolean;
    /** Arah ubahan jumlah yang dikenali dari contoh: "tambah 1 kolam" atas 3 kolam berarti 4. */
    readonly countChange?: MutationOpLabel | null;
  } = {},
): {
  readonly state: RequirementState;
  readonly changed: boolean;
  readonly captured: readonly ParameterKey[];
} {
  const recordedFloors = parametersOf(state)['building_floors']?.value;
  const facts = extractTechnicalContext(
    message,
    caseId,
    typeof recordedFloors === 'number'
      ? recordedFloors
      : (state.building.floors.value ?? undefined),
  );
  const next: Record<string, TechnicalParameter> = { ...parametersOf(state) };
  let changed = state.useCase?.kind !== 'technical' || state.useCase.caseId !== caseId;
  const captured: ParameterKey[] = [];
  const sameCase = state.useCase?.kind === 'technical' && state.useCase.caseId === caseId;
  for (const stated of facts) {
    const current = next[stated.key];
    const fact = {
      ...stated,
      value: sameCase ? changedCount(stated, current, message, countChange) : stated.value,
    };
    if (current && current.origin === 'known' && current.value === fact.value) continue;
    next[fact.key] = {
      label: parameterDefinition(fact.key).label,
      value: fact.value,
      ...(fact.unit ? { unit: fact.unit } : {}),
      origin: 'known',
      evidence: fact.evidence,
    };
    captured.push(fact.key);
    changed = true;
  }
  const wasHinted = state.useCase?.kind === 'technical' && state.useCase.renovationHinted === true;
  const hinted = wasHinted || (!switchesMaterial && renovationCue(message));
  if (hinted && next['work_type'] === undefined && !wasHinted) changed = true;
  return { state: withParameters(state, caseId, next, hinted), changed, captured };
}

/**
 * Jumlah lantai yang sudah tercatat di kebutuhan bangunan ikut ke kasus gedung bertingkat —
 * "rumah 3 lantai" lalu "jadi 12 lantai" tidak perlu ditanya lantainya lagi.
 */
export function carryBuildingFloors(state: RequirementState, caseId: CaseId): RequirementState {
  const floors = state.building.floors.value;
  if (caseId !== 'multistorey_building_water' || floors === null) return state;
  const current = parametersOf(state);
  if (current['building_floors'] !== undefined) return state;
  return withParameters(state, caseId, {
    ...current,
    building_floors: {
      label: parameterDefinition('building_floors').label,
      value: floors,
      unit: 'lantai',
      origin: 'known',
      evidence: `${floors} lantai`,
    },
  });
}

/** Jawaban kartu/klarifikasi: `UNKNOWN` tercatat sebagai `assumed` supaya tidak ditanya lagi. */
export function applyTechnicalAnswers(
  state: RequirementState,
  answers: ReadonlyArray<{ readonly key: ParameterKey; readonly value: number | string | boolean }>,
): { readonly state: RequirementState; readonly changed: boolean } {
  if (state.useCase?.kind !== 'technical' || !isCaseId(state.useCase.caseId)) {
    return { state, changed: false };
  }
  const next: Record<string, TechnicalParameter> = { ...state.useCase.parameters };
  let changed = false;
  for (const answer of answers) {
    const current = next[answer.key];
    if (answer.value === UNKNOWN && current !== undefined) continue;
    if (current?.value === answer.value) continue;
    const def = parameterDefinition(answer.key);
    next[answer.key] = {
      label: def.label,
      value: answer.value,
      ...(def.unit && typeof answer.value === 'number' ? { unit: def.unit } : {}),
      origin: answer.value === UNKNOWN ? 'assumed' : 'known',
    };
    changed = true;
  }
  return { state: withParameters(state, state.useCase.caseId, next), changed };
}

/** Nilai sah untuk jawaban sebuah parameter dari label pilihan; `null` bila tidak dikenali. */
export function technicalAnswerValue(
  key: string,
  option: string,
): { readonly key: ParameterKey; readonly value: number | string | boolean } | null {
  if (!isParameterKey(key)) return null;
  if (option === UNKNOWN) return { key, value: UNKNOWN };
  const def = parameterDefinition(key);
  if (def.kind === 'boolean') {
    if (/^(ya|yes)$/i.test(option)) return { key, value: true };
    if (/^(tidak|no)$/i.test(option)) return { key, value: false };
    return null;
  }
  if (def.kind === 'number') {
    // Isian kartu dikirim sebagai `kunci=angka` (sama dengan ukuran bangunan); selain itu angka bebas.
    const typed = option.match(/^([a-z_]+)=([-\d.,]+)$/);
    if (typed && typed[1] !== key) return null;
    const raw = typed ? typed[2]! : option;
    const n = Number(raw.replace(/[^\d.,-]/g, '').replace(',', '.'));
    return Number.isFinite(n) ? { key, value: n } : null;
  }
  if (def.kind === 'enum') {
    // Klien mengirim nilai protokol (Indonesia); label Inggris diterima juga agar jawaban yang
    // diketik ulang dalam bahasa percakapan tetap terpetakan ke nilai kanoniknya.
    const options = def.options ?? [];
    const english = parameterOptionLabels(key, 'en') ?? [];
    const index = options.findIndex(
      (o, i) =>
        normalize(o) === normalize(option) ||
        (english[i] !== undefined && normalize(english[i]) === normalize(option)),
    );
    return index >= 0 ? { key, value: options[index]! } : null;
  }
  return option.trim() ? { key, value: option.trim() } : null;
}

/** Bahan pilihan pengguna (keluarga kosakata) → nilai parameter `material`. Kelas PVC tetap PVC. */
function materialOption(family: string): string | null {
  switch (family.split(' ')[0]) {
    case 'pvc':
      return 'PVC (uPVC)';
    case 'hdpe':
      return 'HDPE';
    case 'ppr':
      return 'PPR';
    case 'galvanis':
      return 'Galvanis';
    default:
      return null;
  }
}

/**
 * Jawaban yang DIKETIK, bukan dipilih di kartu (P42-45): label pilihan apa adanya ("PVC (uPVC)",
 * "Sumur"), nama bahan saja selagi bahannya ditanya ("hdpe"), atau kalimat yang memilih bahan
 * ("pakai hdpe aja"). Kosong bila tidak ada, atau bila dua pertanyaan punya label yang sama.
 */
export function typedAnswers(
  state: RequirementState,
  caseId: CaseId,
  message: string,
  understanding: {
    readonly chosenMaterial: string | null;
    readonly onlyNames: boolean;
    readonly families: readonly string[];
  } | null,
): ReadonlyArray<{ readonly key: ParameterKey; readonly value: number | string | boolean }> {
  const asked = technicalMissing(state).filter((m) => parameterDefinition(m.key).kind === 'enum');
  const picked = asked
    .map((m) => technicalAnswerValue(m.key, message.trim()))
    .filter((answer) => answer !== null && answer.value !== UNKNOWN);
  if (picked.length > 0) return picked.length === 1 ? [picked[0]!] : [];
  if (understanding === null || !activeParameters(caseProfile(caseId)).includes('material')) {
    return [];
  }
  const named =
    understanding.onlyNames &&
    understanding.families.length === 1 &&
    asked.some((m) => m.key === 'material')
      ? understanding.families[0]!
      : null;
  const family = understanding.chosenMaterial ?? named;
  const value = family === null ? null : materialOption(family);
  return value === null ? [] : [{ key: 'material', value }];
}

function normalize(label: string): string {
  return label
    .toLowerCase()
    .replace(/[–—‒−-]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function sets(state: RequirementState): { known: Set<string>; assumed: Set<string> } {
  const known = new Set<string>();
  const assumed = new Set<string>();
  const caseId = state.useCase?.kind === 'technical' ? state.useCase.caseId : null;
  for (const [key, p] of Object.entries(parametersOf(state))) {
    if (p.origin === 'known') {
      known.add(key);
      continue;
    }
    // "Belum tahu" pada parameter KRITIS hanya terpenuhi bila kasusnya punya asumsi registry untuk
    // menggantinya; tanpa itu hitungannya memang tidak bisa dibuat dan parameter tetap ditanya
    // (simulasi 2026-10-19: "Datanya sudah cukup" lalu analisis gagal "layanan tidak tersedia").
    if (p.value === UNKNOWN && caseId !== null && isUnresolvedUnknown(caseId, key)) continue;
    assumed.add(key);
  }
  return { known, assumed };
}

/** Parameter kritis yang dijawab "Belum tahu" dan tidak punya asumsi pengganti di profil kasus. */
function isUnresolvedUnknown(caseId: string, key: string): boolean {
  if (!isCaseId(caseId) || !isParameterKey(key)) return false;
  return caseProfile(caseId).critical.includes(key) && unknownDefault(caseId, key) === undefined;
}

/** Label parameter kritis yang sudah dijawab "Belum tahu" tetapi tetap dibutuhkan hitungannya. */
export function unresolvedUnknowns(
  state: RequirementState,
  locale: Locale = DEFAULT_LOCALE,
): readonly string[] {
  if (state.useCase?.kind !== 'technical') return [];
  const caseId = state.useCase.caseId;
  return Object.entries(state.useCase.parameters)
    .filter(([key, p]) => p.value === UNKNOWN && isUnresolvedUnknown(caseId, key))
    .map(([key, p]) => (isParameterKey(key) ? parameterLabel(key, locale) : p.label).toLowerCase());
}

/**
 * Permintaan menghitung ("udah, itung aja") di kasus teknis: parameter yang belum diketahui dan
 * PUNYA anggapan — bukan kritis, atau kritis dengan asumsi registry — dicatat "Belum tahu"
 * sehingga hitungannya jalan dengan anggapan bertanda, seperti permintaan menghitung di jalur
 * bangunan (P31-52). Parameter kritis tanpa anggapan tetap ditanya: tanpa angkanya hitungannya
 * memang tidak ada. Produksi 2026-10-27: "itung aja" pada drainase air hujan yang luas
 * tangkapannya sudah disebut dijawab daftar empat angka — intensitas hujan, panjang jalur,
 * kemiringan, koefisien limpasan — padahal keempatnya punya anggapan.
 */
export function assumeTechnicalUnknowns(state: RequirementState): {
  readonly state: RequirementState;
  readonly changed: boolean;
} {
  if (state.useCase?.kind !== 'technical' || !isCaseId(state.useCase.caseId)) {
    return { state, changed: false };
  }
  const caseId = state.useCase.caseId;
  const answers = technicalMissing(state)
    .filter((p) => !isUnresolvedUnknown(caseId, p.key))
    .map((p) => ({ key: p.key, value: UNKNOWN }));
  return applyTechnicalAnswers(state, answers);
}

/** Parameter yang masih perlu ditanya, urut dampak — maksimum empat (brief §8). */
export function technicalMissing(state: RequirementState): readonly MissingParameter[] {
  if (state.useCase?.kind !== 'technical' || !isCaseId(state.useCase.caseId)) return [];
  const profile = caseProfile(state.useCase.caseId);
  const workType = state.useCase.parameters['work_type']?.value;
  return resolveMissingParameters({
    profile,
    ...sets(state),
    workType: typeof workType === 'string' ? workType : null,
    renovationHinted: state.useCase.renovationHinted === true,
  });
}

/** Lengkap = tidak ada parameter KRITIS yang masih belum diketahui/diasumsikan. */
export function isTechnicalComplete(state: RequirementState): boolean {
  return (
    state.useCase?.kind === 'technical' &&
    !technicalMissing(state).some((m) => m.importance === 'critical')
  );
}

/**
 * Pertanyaan berpilihan (enum/boolean) menjadi kartu klarifikasi; pertanyaan angka ditanya di
 * teks — pengguna menjawabnya dengan kalimat biasa dan ekstraktor membacanya.
 */
export function planTechnicalClarification(
  state: RequirementState,
  locale: Locale = DEFAULT_LOCALE,
): {
  readonly card: readonly ClarificationQuestion[];
  readonly text: readonly MissingParameter[];
} {
  const card: ClarificationQuestion[] = [];
  const text: MissingParameter[] = [];
  for (const m of technicalMissing(state)) {
    const def = parameterDefinition(m.key);
    const question = locale === 'en' ? m.questionEn : m.question;
    if (def.kind === 'enum' && def.options) {
      // `options` tetap nilai protokol Indonesia; label tampilannya mengikuti bahasa percakapan.
      const optionLabels = parameterOptionLabels(m.key, locale);
      card.push({
        id: m.key,
        question,
        options: def.options,
        ...(locale === 'en' && optionLabels ? { optionLabels } : {}),
        allowUnknown: true,
      });
    } else if (def.kind === 'boolean') {
      card.push({
        id: m.key,
        question,
        options: ['Ya', 'Tidak'],
        ...(locale === 'en' ? { optionLabels: ['Yes', 'No'] } : {}),
        allowUnknown: true,
      });
    } else {
      // Angka dengan pilihan cepat ("kasih gw pilihan", pemilik 2026-10-09) tampil di kartu;
      // pengguna tetap boleh mengetik angka lain. Tanpa pilihan → ditanya di teks.
      const options = numberSuggestions(state, m.key) ?? def.suggestions;
      if (options && options.length > 0) {
        card.push({ id: m.key, question, options, allowUnknown: true });
      } else if (def.kind === 'number') {
        // Angka inti ditanya di kartu sebagai isian (pemilik 2026-10-16: alur kasus teknis harus seperti
        // rumah — data inti di kartu, bukan teks yang diulang sementara kartu menanyakan hal sekunder).
        const label = locale === 'en' ? def.labelEn : def.label;
        const range = numberRange(def.unit);
        card.push({
          id: m.key,
          question,
          options: [],
          allowUnknown: true,
          inputs: [
            {
              key: m.key,
              group: label,
              label,
              unit: def.unit ? unitLabel(def.unit, locale) : '',
              required: m.importance === 'critical',
              min: range.min,
              max: range.max,
            },
          ],
        });
      } else {
        text.push(m);
      }
    }
  }
  return { card, text };
}

/** Batas isian angka per satuan — pagar masukan, bukan kriteria teknik. */
function numberRange(unit: string | undefined): { readonly min: number; readonly max: number } {
  switch (unit) {
    case 'm':
      return { min: 0.1, max: 100_000 };
    case 'l/s':
      return { min: 0.01, max: 100_000 };
    case 'ha':
      return { min: 0.01, max: 100_000 };
    case 'mm/jam':
      return { min: 1, max: 500 };
    case '%':
      return { min: 0.01, max: 100 };
    case 'bar':
      return { min: 0.1, max: 50 };
    case 'jam':
      return { min: 0.1, max: 24 };
    default:
      return { min: 1, max: 5_000_000 };
  }
}

/**
 * Pilihan yang dihitung dari data kasus — tinggi bangunan dari jumlah lantai × tinggi lantai yang
 * lazim (3,5 / 4 / 4,5 m), sehingga pilihannya masuk akal untuk gedung ini, bukan angka tetap.
 */
function numberSuggestions(state: RequirementState, key: ParameterKey): readonly string[] | null {
  if (key !== 'building_height') return null;
  const floors = parametersOf(state)['building_floors']?.value;
  if (typeof floors !== 'number' || floors <= 0) return null;
  return [3.5, 4, 4.5].map(
    (h) => `${String(Math.round(floors * h * 10) / 10).replace('.', ',')} m`,
  );
}

/**
 * Label parameter dalam bahasa percakapan. Label yang tersimpan di state selalu Indonesia
 * (ditulis saat fakta dicatat); bahasa dipilih saat ditampilkan, bukan saat disimpan, supaya
 * percakapan yang berganti bahasa tidak membawa label campuran.
 */
export function technicalParameterLabel(
  key: string,
  p: TechnicalParameter,
  locale: Locale = DEFAULT_LOCALE,
): string {
  return isParameterKey(key) ? parameterLabel(key, locale) : p.label;
}

/**
 * Nilai parameter untuk ditampilkan. Nilai enum tersimpan sebagai nilai protokol Indonesia
 * ("Sumur"); bila `key` diberikan, bahasa Inggris memakai label pilihan dari registry ("Well").
 */
export function formatTechnicalValue(
  p: TechnicalParameter,
  locale: Locale = DEFAULT_LOCALE,
  key?: string,
): string {
  if (typeof p.value === 'boolean') {
    return locale === 'en' ? (p.value ? 'Yes' : 'No') : p.value ? 'Ya' : 'Tidak';
  }
  if (typeof p.value === 'number') {
    const format = (x: number) =>
      x.toLocaleString(locale === 'en' ? 'en-US' : 'id-ID', { maximumFractionDigits: 2 });
    // Luas di bawah satu hektar (atap, halaman) dibaca dalam m²: "150 m²", bukan "0,02 ha" yang
    // sudah terbulatkan (audit 2026-10-19: talang atap 150 m2 tercatat 0,02 ha).
    if (p.unit === 'ha' && p.value < 1) return `${format(p.value * 10_000)} m²`;
    // Beda tinggi negatif berarti sumbernya di atas — airnya turun sendiri. Angka bertanda minus
    // adalah cara kode menyimpannya, bukan cara orang membacanya: "tinggi statis -40 m" terbaca
    // di layar sebagai salah ketik (produksi 2026-11-27). Barisnya menyebut arahnya; jejak
    // perhitungan tetap memakai tanda, karena di sana ia memang suku penjumlahan.
    if (key === 'static_head' && p.value < 0) {
      return locale === 'en'
        ? `${format(-p.value)} m downhill from the source`
        : `${format(-p.value)} m turun dari sumber`;
    }
    const n = format(p.value);
    if (!p.unit) return n;
    return p.unit === '%' ? `${n}%` : `${n} ${unitLabel(p.unit, locale)}`;
  }
  if (locale === 'en' && key !== undefined && isParameterKey(key)) {
    const options = parameterDefinition(key).options ?? [];
    const labels = parameterOptionLabels(key, locale) ?? [];
    const index = options.indexOf(p.value);
    if (index >= 0 && labels[index] !== undefined) return labels[index];
  }
  return p.value;
}

/** Baris "yang sudah saya catat" untuk kartu validasi teknis dan panel. */
export function technicalCaptured(
  state: RequirementState,
  locale: Locale = DEFAULT_LOCALE,
): readonly KeyValue[] {
  return Object.entries(parametersOf(state))
    .filter(([, p]) => p.value !== UNKNOWN)
    .map(([key, p]) => ({
      label: technicalParameterLabel(key, p, locale),
      value: formatTechnicalValue(p, locale, key),
    }));
}

/**
 * Jaringan cluster: jumlah kamar mandi disebut balik beserta perannya (keputusan pemilik
 * 2026-11-04). Sejak 2026-12-26 ia masuk hitungan debit bersamaan (ENG-420), jadi yang perlu jelas
 * adalah apakah angkanya dibaca per rumah atau untuk seluruh cluster — aturan yang sama dengan
 * `networkInputFrom`.
 */
function clusterFixtureBasis(state: RequirementState, locale: Locale): string | null {
  if (state.useCase?.kind !== 'technical' || state.useCase.caseId !== 'residential_cluster') {
    return null;
  }
  // Di jalur kasus teknis jumlah kamar mandi tinggal sebagai parameter kasus, bukan di
  // `fixtures` — keduanya dibaca supaya kalimatnya muncul dari mana pun angkanya datang.
  const parameter = parametersOf(state)['bathrooms']?.value;
  const bathrooms = typeof parameter === 'number' ? parameter : state.fixtures.bathrooms.value;
  if (typeof bathrooms !== 'number') return null;
  const houses = parametersOf(state)['number_of_connections']?.value;
  const total = typeof houses === 'number' && houses > 1 && bathrooms >= houses;
  return locale === 'en'
    ? `I take the ${bathrooms} bathrooms as ${total ? 'the total for all houses' : 'the number in each house'}; together with the number of houses they set how much water is drawn at once.`
    : `${bathrooms} kamar mandi itu saya anggap ${total ? 'jumlah untuk semua rumah' : 'jumlah di tiap rumah'}; bersama jumlah rumahnya, itu yang menentukan berapa air yang dipakai bersamaan.`;
}

/**
 * Balasan giliran: nama kasus, data yang diketahui, dan — bila masih kurang — pertanyaan dalam
 * bahasa pengguna. Tanpa angka teknik: belum ada yang dihitung di tahap ini.
 */
export function technicalGuidance(
  state: RequirementState,
  locale: Locale = DEFAULT_LOCALE,
  /** `withIntro: false` untuk giliran lanjutan (jawaban kartu): kasusnya sudah disebut sebelumnya. */
  options: { readonly withIntro?: boolean; readonly computing?: boolean } = {},
): string {
  if (state.useCase?.kind !== 'technical' || !isCaseId(state.useCase.caseId)) return '';
  const profile = caseProfile(state.useCase.caseId);
  const known = technicalCaptured(state, locale);
  const copy = GUIDANCE_COPY[locale];
  // Redaksi seperti teknisi yang membalas sendiri: tanpa judul bagian, tanpa penomoran, tanpa
  // kalimat tentang "data"/"asumsi" sebagai konsep — cukup apa yang dicatat dan apa yang ditanya.
  const lines: string[] =
    options.withIntro === false ? [] : [(locale === 'en' ? INTRO_EN : INTRO)[state.useCase.caseId]];
  if (known.length > 0) {
    lines.push(
      '',
      copy.captured(
        joinNatural(
          known.map((r) => capturedPhrase(r.label, r.value)),
          locale,
        ),
      ),
    );
  }
  const fixtureBasis = clusterFixtureBasis(state, locale);
  if (fixtureBasis !== null) lines.push('', fixtureBasis);
  const stillNeeded = unresolvedUnknowns(state, locale);
  if (stillNeeded.length > 0) lines.push('', copy.stillNeeded(joinNatural(stillNeeded, locale)));
  // Kasus yang kalkulatornya belum ada: kartu gilirannya penyerahan, jadi pertanyaan berpilihan
  // tidak pernah tampil — dan kalimat "pilih jawabannya di bawah" menunjuk tombol yang tidak ada
  // (produksi 2026-11-02, kolam renang 8 × 4 m). Angka tambahan tetap diterima sebagai tulisan.
  if (profile.calculatorStatus !== 'available') {
    lines.push('', isTechnicalComplete(state) ? copy.readyForTeam : copy.moreForTeam);
    return lines.join('\n').replace(/^\n+/, '');
  }
  const { text, card } = planTechnicalClarification(state, locale);
  // Pertanyaan pilihan tampil sebagai kartu di bawah teks; mengulangnya di sini membuat
  // pengguna membaca pertanyaan yang sama dua kali (audit keterbacaan 2026-10-08).
  const missing = text.map((m) => (locale === 'en' ? m.questionEn : m.question));
  if (missing.length > 0 || card.length > 0) {
    // Semua pertanyaan punya pilihan → kalimat pengantar menunjuk kartunya, bukan daftar kosong.
    lines.push('', missing.length > 0 ? copy.askIntro : copy.pickIntro);
    for (const question of missing) lines.push(`- ${question}`);
    if (isTechnicalComplete(state) && profile.calculatorStatus === 'available') {
      lines.push('', options.computing === true ? copy.computing : copy.proceedWithDefaults);
    }
  } else if (profile.calculatorStatus === 'available') {
    // Pengguna sendiri yang meminta menghitung: yang dikatakan hasilnya sedang dibuat, bukan
    // tombol untuk membuatnya (P31-62).
    lines.push('', options.computing === true ? copy.computing : copy.readyToCompute);
  } else {
    lines.push('', copy.readyForTeam);
  }
  // Tanpa pembuka, baris kosong pemisah pertama tidak diperlukan.
  return lines.join('\n').replace(/^\n+/, '');
}

/**
 * Balasan langsung untuk pesan lanjutan tanpa data baru dalam kasus teknis ("lu belum nanya kamar
 * mandi", "kasih gw pilihan"): apa yang masih ditanya — dari daftar parameter kasus, bukan dari
 * kalimat pengguna — dan ke mana menjawabnya. Instan; model hanya dipakai untuk pertanyaan yang
 * butuh penjelasan (benchmark 2026-10-09: 9B 20–25 s, 4B 12–14 s dengan kesalahan teknis).
 */
export function technicalNudge(
  state: RequirementState,
  locale: Locale = DEFAULT_LOCALE,
  /** Pesan meminta ISI lebih banyak (daftar barang, rincian) — bukan sekadar mendorong. */
  askedForMore = false,
): string {
  if (state.useCase?.kind !== 'technical' || !isCaseId(state.useCase.caseId)) return '';
  const en = locale === 'en';
  const asked = technicalMissing(state).map((m) => (en ? m.labelEn : m.label).toLowerCase());
  const { card } = planTechnicalClarification(state, locale);
  const ready = isTechnicalComplete(state);
  if (asked.length === 0) return GUIDANCE_COPY[locale].readyToCompute;
  const list = joinNatural(asked, locale);
  const where =
    card.length > 0
      ? en
        ? 'The options are below, or type the numbers directly'
        : 'Pilihannya ada di bawah, atau ketik angkanya langsung'
      : en
        ? 'Just type the numbers'
        : 'Ketik saja angkanya';
  const proceed = ready
    ? en
      ? '; to see the calculation right away, press **Compose recommendation**.'
      : '; kalau mau langsung lihat hitungannya, tekan **Susun rekomendasi**.'
    : '.';
  // "material listnya dong" dijawab kalimat yang sama dengan dorongan biasa, jadi dua
  // pertanyaan berbeda berturut-turut mendapat teks identik (produksi 2026-10-26). Daftar
  // barangnya memang keluar dari hitungan, dan itu yang dikatakan.
  if (askedForMore) {
    return en
      ? `The item list comes out of the calculation, and for that I still need ${list}. ${where}${proceed}`
      : `Daftar barangnya keluar dari hitungannya, dan untuk itu saya masih perlu ${list}. ${where}${proceed}`;
  }
  return en
    ? `Still to settle: ${list}. ${where}${proceed}`
    : `Yang masih saya perlukan: ${list}. ${where}${proceed}`;
}

/**
 * "jumlah sambungan 50 sambungan" → "50 sambungan": bila satuan nilainya sudah menyebut labelnya,
 * nilainya berdiri sendiri (tes FAQ 2026-10-12); selain itu "jarak 150 m".
 */
export function capturedPhrase(label: string, value: string): string {
  const unit = value.trim().split(/\s+/).slice(1).join(' ').toLowerCase();
  // Satuan yang sudah menjadi KATA di labelnya ("10 kolam" untuk "Jumlah kolam") tidak diulang; satuan
  // yang kebetulan substring ("m" di "Kedalaman sumur") bukan alasan membuang labelnya (smoke 2026-10-16).
  const words = label.toLowerCase().split(/[\s/]+/);
  // Nilai pilihan berhuruf kapital di tengah kalimat ("sumber air Sumur") ditulis kecil; singkatan
  // ("PDAM", "HDPE") tetap (audit 2026-10-19).
  const inSentence = /^\p{Lu}\p{Ll}/u.test(value)
    ? value[0]!.toLowerCase() + value.slice(1)
    : value;
  return unit !== '' && words.includes(unit) ? value : `${label.toLowerCase()} ${inSentence}`;
}

interface GuidanceCopy {
  readonly captured: (joined: string) => string;
  readonly pickIntro: string;
  readonly askIntro: string;
  readonly proceedWithDefaults: string;
  readonly readyToCompute: string;
  readonly computing: string;
  readonly readyForTeam: string;
  /** Kasus tanpa kalkulator yang datanya belum lengkap: angka tambahan diterima, tanpa formulir. */
  readonly moreForTeam: string;
  readonly stillNeeded: (labels: string) => string;
}

const GUIDANCE_COPY: Readonly<Record<Locale, GuidanceCopy>> = {
  id: {
    captured: (joined) => `Yang sudah saya catat: ${joined}.`,
    askIntro: 'Biar hitungannya pas, saya perlu tahu ini dulu:',
    pickIntro: 'Biar hitungannya pas, pilih jawabannya di bawah atau ketik saja angkanya.',
    proceedWithDefaults:
      'Mau langsung lihat hasilnya juga bisa, tekan **Susun rekomendasi**. Yang belum disebut saya isi angka perkiraan dulu dan saya tandai di hasilnya.',
    readyToCompute:
      'Datanya sudah cukup. Tekan **Susun rekomendasi** untuk melihat ukuran pipa dan daftar produknya.',
    computing:
      'Yang belum disebut saya pakai angka perkiraan awal dan saya tandai di hasilnya. Ukuran pipa dan daftar produknya saya hitung sekarang.',
    readyForTeam:
      'Datanya sudah cukup; saya teruskan ke tim teknis Pralon untuk dihitung, dan hasilnya dikirim ke Anda.',
    moreForTeam:
      'Kalau ada ukuran atau angka lain yang Anda tahu, tulis saja — ikut saya teruskan.',
    stillNeeded: (labels) =>
      `Ukuran pipanya baru bisa dihitung kalau ${labels} diketahui. Perkiraan kasar pun cukup, nanti saya tandai di hasilnya.`,
  },
  en: {
    captured: (joined) => `What I have noted so far: ${joined}.`,
    askIntro: 'So the calculation fits, please answer a few things:',
    pickIntro: 'So the calculation fits, pick the answers below, or type the numbers directly.',
    proceedWithDefaults:
      'If you want to see the result right away, press **Compose recommendation** — anything not mentioned uses an initial estimate that I mark clearly in the result.',
    readyToCompute:
      'That is enough data. Press **Compose recommendation** to see the pipe sizes and the product list.',
    computing:
      'Anything not mentioned uses an initial estimate that I mark in the result. I am working out the pipe sizes and the product list now.',
    readyForTeam:
      'That is enough data; I will pass it to the Pralon technical team to calculate, and the result will be sent to you.',
    moreForTeam:
      'If you know any other dimensions or figures, just write them — they go along too.',
    stillNeeded: (labels) =>
      `The pipe size can only be worked out once the ${labels} is known. A rough estimate is enough; I will mark it in the result.`,
  },
};

/** Kalimat pembuka per kasus — apa yang akan dihitung, dalam bahasa teknisi, bukan deskripsi profil. */
const INTRO: Readonly<Record<CaseId, string>> = {
  residential_clean_water:
    'Oke, air bersih rumah. Saya hitung ukuran pipa utama, cabang, dan sambungan fixture-nya.',
  multistorey_building_water:
    'Oke, gedung bertingkat. Saya hitung riser, zonasi tekanan, dan kebutuhan pompanya.',
  residential_cluster:
    'Oke, jaringan cluster. Saya hitung kebutuhan puncak dan ukuran pipa distribusinya.',
  irrigation: 'Oke, irigasi. Saya hitung debit, jalur utama, distribusi, dan pompanya.',
  pump_transfer:
    'Oke, transfer air dengan pompa. Saya hitung ukuran pipa, kerugian tekanan, dan titik kerja pompanya.',
  gravity_drainage: 'Oke, saluran gravitasi. Saya hitung diameter dan kemiringan pipanya.',
  stormwater: 'Oke, drainase air hujan. Saya hitung debit limpasan dan ukuran pipanya.',
  culvert:
    'Oke, gorong-gorong. Saya hitung diameter dan kelas pipanya dari debit, kemiringan, dan beban jalan.',
  well_distribution: 'Oke, sumur ke tandon. Saya hitung pipa dan kebutuhan pompanya.',
  fish_pond: 'Oke, kolam/tambak. Saya hitung pipa masuk, pipa kuras, dan fitting-nya.',
  hydroponic:
    'Oke, hidroponik talang pipa. Saya hitung pipa talang, lubang tanam, pipa pasok, dan pipa baliknya.',
  livestock_water:
    'Oke, air minum ternak. Kebutuhan minum per ekor berbeda menurut jenis dan umur ternaknya, jadi pipanya saya hitung dari debit yang Anda sebutkan.',
  // Kelas pipanya sendiri sudah pasti (ENG-013): jalur bertekanan AW, jalur buangan D. Yang
  // belum ada aturannya ukurannya — itu yang dihitung tim teknis.
  swimming_pool:
    'Oke, kolam renang. Hitungan sirkulasi dan filternya belum saya pegang, jadi ukuran kolam yang Anda sebut saya teruskan ke tim teknis Pralon. Jalur bertekanannya kelas AW dan jalur pengurasan kelas D — ukurannya yang mereka hitung.',
  water_supply_network:
    'Oke, jaringan air minum. Saya hitung kebutuhan puncak dari sambungan atau jiwa yang dilayani, lalu ukuran pipa transmisi/distribusinya.',
  sewerage:
    'Oke, jaringan air limbah. Saya hitung debit air limbah dari sambungan rumah, lalu diameter dan kemiringan pipanya.',
};

/** Kalimat pembuka per kasus (Inggris) — kunci sama dengan `INTRO`. */
const INTRO_EN: Readonly<Record<CaseId, string>> = {
  residential_clean_water:
    "Okay, clean water for a house. I'll size the main pipe, the branches, and the fixture connections.",
  multistorey_building_water:
    "Okay, a multi-storey building. I'll work out the risers, pressure zoning, and pump needs.",
  residential_cluster:
    "Okay, a cluster network. I'll work out the peak demand and the distribution pipe sizes.",
  irrigation: "Okay, irrigation. I'll work out the flow, main line, distribution, and the pump.",
  pump_transfer:
    "Okay, pumped water transfer. I'll work out the pipe size, pressure losses, and the pump duty point.",
  gravity_drainage: "Okay, a gravity drain. I'll work out the pipe diameter and slope.",
  stormwater: "Okay, stormwater drainage. I'll work out the runoff flow and the pipe size.",
  culvert:
    "Okay, a culvert. I'll work out the diameter and pipe class from the flow, slope, and road load.",
  well_distribution: "Okay, well to storage tank. I'll work out the pipe and the pump needs.",
  fish_pond: "Okay, a fish pond. I'll work out the inlet pipe, the drain pipe, and the fittings.",
  hydroponic:
    "Okay, pipe-channel hydroponics. I'll work out the channel pipes, the planting holes, and the supply and return pipes.",
  livestock_water:
    "Okay, livestock drinking water. How much each animal drinks depends on the species and age, so I'll size the pipe from the flow you give me.",
  swimming_pool:
    'Okay, a swimming pool. The circulation and filter sizing is not something I hold, so the pool dimensions you gave go to the Pralon technical team. The pressurised line is class AW and the drain is class D — the sizes are what they work out.',
  water_supply_network:
    "Okay, a drinking-water network. I'll work out the peak demand from the connections or people served, then the transmission/distribution pipe size.",
  sewerage:
    "Okay, a sewerage network. I'll work out the wastewater flow from the house connections, then the pipe diameter and slope.",
};

function joinNatural(items: readonly string[], locale: Locale = DEFAULT_LOCALE): string {
  if (items.length <= 1) return items.join('');
  const and = locale === 'en' ? 'and' : 'dan';
  if (items.length === 2) return `${items[0]} ${and} ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, ${and} ${items[items.length - 1]}`;
}
