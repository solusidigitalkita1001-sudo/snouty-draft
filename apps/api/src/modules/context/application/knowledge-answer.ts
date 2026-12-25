/**
 * Jawaban pengetahuan dari DATA: fakta bersumber untuk topik yang dikenali (konsep di
 * `pipe-knowledge.ts` + `data/knowledge/pipe-facts.json`) ditambah data katalog yang dihitung saat
 * itu — jumlah produk dan rentang ukuran per keluarga, panjang per batang, kelas tekanan dari nama
 * produk, jumlah batang dari panjang jalur di pesan. Tidak ada jawaban per pertanyaan; yang
 * berubah mengikuti pesan adalah topik, keluarga, dan angkanya.
 */
import type { Locale } from '@snouty/shared-types';
import { parseSize } from '../domain/size-parser.js';
import { sizeEquivalence } from '../domain/size-equivalence.js';
import { designationsOf } from '../../product-catalog/domain/product-identity.js';
import { productSizeOf, productTypesOf } from '../../product-catalog/domain/product-types.js';
import type { FamilyCount } from '../../product-catalog/domain/catalog.repository.js';
import {
  factTopics,
  knowledgeFacts,
  type CatalogHook,
  type KnowledgeFact,
} from '../infrastructure/knowledge-facts.js';
import {
  compareClasses,
  conceptTopics,
  conceptsFor,
  type ClassTableRow,
} from './pipe-knowledge.js';

/**
 * Topik yang PUNYA jawaban di sini: fakta data atau konsep di kode. Jalur pengetahuan dulu hanya
 * melihat fakta data, jadi sepuluh topik yang jawabannya ada di konsep — cara menyambung dengan
 * lem, istilah dimensi, jenis fitting, kaku vs lentur, dan seterusnya — tidak pernah lewat jalur
 * itu: intent yang ragu membuat gilirannya jatuh ke model. Di produksi 2026-11-02 "how do i join
 * them?" sesudah PVC AW dan PVC D dibandingkan dijawab kalimat di luar topik setelah 26,8 detik,
 * padahal urutan menyambung TS End ada lengkap di konsep (P32-58).
 */
export function answerableTopics(): ReadonlySet<string> {
  return new Set([...factTopics(), ...conceptTopics()]);
}

export interface KnowledgeCatalog {
  familyCounts(): Promise<readonly FamilyCount[]>;
  productNamesInFamily(family: string): Promise<readonly string[]>;
}

export interface KnowledgeAnswer {
  /** Jawaban siap tampil (mode hemat) — sekaligus DATA untuk model (mode kualitas). */
  readonly text: string;
  readonly topics: readonly string[];
  /**
   * Data resmi yang belum ada untuk jawaban ini (`gap` fakta, atau tekanan kerja PVC yang ditanya
   * dengan angka). Pemanggil menawarkan tim teknis dan mencatatnya — bukan angka perkiraan.
   */
  readonly gaps: readonly { readonly topic: string; readonly gap: string }[];
  /** Tindak lanjutnya di tim Pralon: jawabannya membawa tombol menghubungi. */
  readonly contact: boolean;
}

const num = (n: number, locale: Locale) =>
  n.toLocaleString(locale === 'en' ? 'en-US' : 'id-ID', { maximumFractionDigits: 2 });

/** Keluarga yang masih ditulis sebagai kolom tabel; lebih dari ini, keluarga menjadi baris. */
const MAX_FAMILY_COLUMNS = 4;

/**
 * Panjang batang yang dipakai menghitung jumlah batang harus panjang yang LAZIM di keluarga itu:
 * produk potongan 1 m dan 2 m memberi "27 batang" untuk jalur 27 m (uji sales 2026-10-20).
 * Lazim = dipakai sedikitnya sepersepuluh produk keluarga itu.
 */
const COMMON_LENGTH_SHARE = 0.1;

/** Panjang yang masih ditulis satu per satu; lebih dari ini ditulis rentang. */
const MAX_LISTED_LENGTHS = 8;

const LENGTH = /x\s*(\d+(?:[.,]\d+)?)\s*Meter/i;
/** Panjang jalur di pesan ("27 meter", "60 m") — parser nilai, bukan pola pertanyaan. */
const ROUTE = /(\d+(?:[.,]\d+)?)\s*(?:m|meter|metres?|meters?)\b/gi;

const decimal = (raw: string) => Number(raw.replace(',', '.'));

/**
 * `null` bila tidak ada fakta atau konsep untuk topik-topik ini (pemanggil memakai jalur lain).
 * Konsep kode dan fakta data untuk topik yang sama digabung, urut topik terdekat dulu.
 */
export async function knowledgeAnswer(
  topics: readonly string[],
  message: string,
  catalog: KnowledgeCatalog,
  locale: Locale,
  /** Bahan yang disebut pesan (keluarga kanonis kosakata) — subjek yang menentukan fakta. */
  families: readonly string[] = [],
  /**
   * Bahan subjek percakapan saat pesan tidak menyebut bahan ("panjang per batangnya?" setelah HDPE):
   * hanya mempersempit DATA KATALOG. Kalimat pembuka dan pilihan fakta tetap dari pesan — subjek
   * "HDPE vs PVC" tidak boleh membuka "air panas pakai apa?" dengan "Tidak — PVC …".
   */
  subjectFamilies: readonly string[] = [],
  /**
   * Pesan menyebut Pralon sendiri ("pipa air panas pralon ada?"): fakta yang menjawab isi katalog
   * (`catalogAnswer`) dijawab lebih dulu, baru pelajaran bahannya. Tanpa ini jawabannya dibuka
   * paragraf PPR dan baru di kalimat terakhir mengatakan PPR bukan produk Pralon (produksi
   * 2026-11-04).
   */
  brandAsked = false,
): Promise<KnowledgeAnswer | null> {
  const en = locale === 'en';
  const named = families.map((f) => f.toLowerCase());
  const scope = named.length > 0 ? named : subjectFamilies.map((f) => f.toLowerCase());
  // Fakta yang subjeknya bahan lain tidak dipakai bila pesan menyebut bahannya (tes FAQ
  // 2026-10-12: "kegunaan HDPE" dijawab kegunaan uPVC).
  const facts = knowledgeFacts().filter(
    (f) => named.length === 0 || !f.subject || f.subject.some((s) => named.includes(s)),
  );
  const parts: string[] = [];
  const used: string[] = [];
  const gaps: { topic: string; gap: string }[] = [];
  const leads: string[] = [];
  // Ukuran yang tersurat di pertanyaan kesetaraan ("160 mm itu 6 inch ya?"): jawabannya dari
  // tabel ukuran resmi, di depan paragraf tabelnya (P34-17).
  const equivalence = topics.includes('ukuran inci') ? sizeEquivalence(message, locale) : null;
  if (equivalence !== null) leads.push(equivalence);
  // Angka tekanan di pesan ("8-12 bar"): kelas tekanan dipilih dari angkanya, bukan paragraf umum.
  const pressure = topics.includes('tekanan kerja') ? pressureRange(message) : null;
  if (pressure !== null) {
    const fit = await pressureFit(pressure, named, catalog, locale);
    leads.push(fit.text);
    used.push('tekanan kerja');
    gaps.push(...fit.gaps);
  }
  // Kedalaman timbunan yang DISEBUT pengguna dibandingkan dengan timbunan minimum yang dipakai
  // hitungan, bukan dibiarkan dijawab paragraf umum: "ditimbun di tanah sedalam 2 meter, dilewati
  // mobil 15 ton" dijawab paragraf umur pakai yang tidak menyinggung timbunan sama sekali
  // (produksi 2026-11-05).
  const cover = topics.includes('penimbunan') ? coverDepthM(message) : null;
  if (cover !== null) leads.push(coverFit(cover, locale));
  const drop = topics[0] === 'kemiringan buangan' ? drainDrop(message, locale) : null;
  if (drop !== null) leads.push(drop);
  // Topik dengan fakta bersumber dulu (urutan terdekat tetap terjaga di dalamnya), lalu konsep
  // saja; paling banyak dua topik — topik ketiga hampir selalu tempelan.
  const withFacts: ReadonlySet<string> = new Set(facts.map((f) => f.topic));
  const nearest = topics.find((t) => withFacts.has(t));
  const standsAlone = facts.some((f) => f.topic === nearest && f.complete === true);
  const ordered = [
    ...topics.filter((t) => withFacts.has(t)),
    ...topics.filter((t) => !withFacts.has(t)),
  ].slice(0, standsAlone ? 1 : 2);
  for (const topic of ordered) {
    if (pressure !== null && topic === 'tekanan kerja') continue;
    const concepts = conceptsFor([topic]).filter((c) => c.topic === topic);
    const own = facts.filter((f) => f.topic === topic);
    if (concepts.length === 0 && own.length === 0) continue;
    used.push(topic);
    // Jawaban langsung lebih dulu bila pesan menyebut bahan yang punya kalimat pembuka.
    // Fakta yang kalimat pembukanya sudah lengkap tidak membawa paragraf utamanya maupun `gap`-nya
    // (P30-05): paragraf itu membicarakan bahan lain, dan pertanyaannya sudah terjawab.
    const answeredByLead = new Set<KnowledgeFact>();
    // Kalimat pembuka sudah menyebut bahan yang ditanya → paragraf konsepnya memakai versi tanpa
    // sisi negatif per bahan, supaya satu jawaban tidak mengulang kalimat yang sama.
    let led = false;
    for (const f of own) {
      const lead = f.leads?.find((l) => l.families.some((x) => named.includes(x)));
      if (lead) {
        leads.push(en ? lead.textEn : lead.text);
        led = true;
        if (f.leadAnswersFully) answeredByLead.add(f);
      }
      if (f.gap && !answeredByLead.has(f)) gaps.push({ topic, gap: f.gap });
    }
    // Dua kelas PVC disebut ("AW sama D") → satu tabel perbandingan kelas menggantikan paragraf
    // konsepnya, dan ukuran/panjang katalognya menjadi baris tabel itu, bukan daftar kedua di bawahnya
    // (pemilik 2026-10-20: "bisa disusun lebih rapi").
    const classTable =
      topic === 'kelas pvc'
        ? compareClasses(named, locale, await classCatalogRows(own, scope, catalog, locale))
        : null;
    const conceptParts: string[] = [];
    const factParts: string[] = [];
    if (classTable !== null) conceptParts.push(classTable);
    else
      for (const c of concepts) {
        const copy = led && c.whenLed ? c.whenLed : c;
        conceptParts.push(en ? copy.textEn : copy.text);
      }
    for (const f of own) {
      // Data katalognya tetap ikut — kelas tekanan HDPE dari katalog memang menjawab pertanyaan
      // tentang HDPE; yang tidak ikut hanya paragraf tentang bahan lain.
      const sentence = answeredByLead.has(f) ? '' : en ? f.textEn : f.text;
      if (sentence) {
        if (brandAsked && f.catalogAnswer === true) factParts.unshift(sentence);
        else factParts.push(sentence);
      }
      const hook = f.catalog && classTable === null ? forNamed(f.catalog, scope) : null;
      if (hook) {
        const lines = await catalogLines(hook, message, catalog, locale).catch(() => []);
        if (lines.length > 0) factParts.push(lines.join('\n'));
      }
    }
    // Jawaban isi katalog memimpin bila itu yang ditanya; selain itu pelajaran bahannya dulu,
    // lalu faktanya.
    const catalogFirst = brandAsked && own.some((f) => f.catalogAnswer === true);
    parts.push(
      ...(catalogFirst ? [...factParts, ...conceptParts] : [...conceptParts, ...factParts]),
    );
  }
  if (parts.length === 0 && leads.length === 0) return null;
  const contact = facts.some((f) => f.contact === true && used.includes(f.topic));
  return { text: [...leads, ...parts].join('\n\n'), topics: used, gaps, contact };
}

/** Rentang tekanan di pesan ("8-12 bar", "10 bar") — parser nilai bersatuan, bukan pola pertanyaan. */
export function pressureRange(message: string): { min: number; max: number } | null {
  const m = PRESSURE_VALUE.exec(message);
  if (!m) return null;
  const a = decimal(m[1]!);
  const b = m[2] !== undefined ? decimal(m[2]) : a;
  return { min: Math.min(a, b), max: Math.max(a, b) };
}

/**
 * Kedalaman timbunan di pesan ("ditimbun sedalam 2 meter", "cover 0,8 m") — parser nilai bersatuan
 * meter, bukan pola pertanyaan. Dipakai HANYA saat topiknya penimbunan, jadi angka bersatuan meter
 * di kalimat itu adalah kedalamannya; satuan lain di kalimat yang sama ("315 mm", "15 ton") tidak
 * ikut terbaca.
 */
export function coverDepthM(message: string): number | null {
  const m = COVER_DEPTH_VALUE.exec(message);
  return m ? decimal(m[1]!) : null;
}

/** Kemiringan saluran buangan mendatar (ENG-602, IPC Tabel 710.1(1); REQUIRES_DOMAIN_VALIDATION). */
const DRAIN_SLOPE = 0.02;

/** "Jarak 10 meter, miringnya berapa cm?" — beda tinggi kedua ujung jalur, dihitung kode. */
export function drainDrop(message: string, locale: Locale): string | null {
  const run = /(\d+(?:[.,]\d+)?)\s*(?:m|meter|metre|meters|metres)\b/i.exec(message);
  if (!run) return null;
  const metres = decimal(run[1]!);
  const cm = num(Math.round(metres * DRAIN_SLOPE * 1000) / 10, locale);
  return locale === 'en'
    ? `For ${num(metres, locale)} m, the far end should sit about **${cm} cm** lower than the start.`
    : `Untuk ${num(metres, locale)} meter, ujungnya perlu sekitar **${cm} cm** lebih rendah daripada pangkalnya.`;
}

/** Timbunan minimum yang dipakai hitungan di bawah jalan (SEWER_START_DEPTH_1M, REQUIRES_DOMAIN_VALIDATION). */
const ROAD_COVER_MIN_M = 1;

/**
 * Kedalaman yang disebut pengguna diukur terhadap timbunan minimum itu. Yang dikatakan hanya
 * perbandingannya; berapa berat kendaraan yang ditahan pipa pada kedalaman itu tidak dikarang —
 * `gap` fakta penimbunan yang membawanya ke tim teknis Pralon.
 */
function coverFit(depthM: number, locale: Locale): string {
  const en = locale === 'en';
  const stated = num(depthM, locale);
  const min = num(ROAD_COVER_MIN_M, locale);
  // Angkanya disebut sekali di sini; dari mana ia datang dan apa lagi yang menentukan ada di
  // paragraf penimbunan yang menyusul.
  if (depthM >= ROAD_COVER_MIN_M) {
    return en
      ? `The ${stated} m cover you mention is above the ${min} m minimum for routes vehicles drive over.`
      : `Timbunan ${stated} m yang Anda sebutkan sudah di atas minimum ${min} m untuk jalur yang dilewati kendaraan.`;
  }
  return en
    ? `The ${stated} m cover you mention is below the ${min} m minimum for routes vehicles drive over.`
    : `Timbunan ${stated} m yang Anda sebutkan masih di bawah minimum ${min} m untuk jalur yang dilewati kendaraan.`;
}

/**
 * Kelas tekanan untuk angka yang disebut: kelas harus di atas tekanan tertinggi dan menyisakan ruang
 * untuk lonjakan. Kelas HDPE diambil dari nama produk katalog aktif (PN-x), masing-masing dengan
 * selisihnya — tanpa faktor lonjakan karangan. Kelas PVC belum punya angka resmi → tim teknis.
 */
async function pressureFit(
  range: { min: number; max: number },
  named: readonly string[],
  catalog: KnowledgeCatalog,
  locale: Locale,
): Promise<{ text: string; gaps: { topic: string; gap: string }[] }> {
  const en = locale === 'en';
  const span =
    range.min === range.max
      ? num(range.max, locale)
      : `${num(range.min, locale)}–${num(range.max, locale)}`;
  const lines = [
    en
      ? `For ${span} bar, choose a pipe class rated above the highest pressure (${num(range.max, locale)} bar) with room left for pressure surges (water hammer) when a valve closes or a pump stops; how large the surge is depends on the run length and the water velocity.`
      : `Untuk tekanan ${span} bar, pilih kelas pipa yang tekanan kerjanya di atas tekanan tertinggi (${num(range.max, locale)} bar) dan masih menyisakan ruang untuk lonjakan tekanan (water hammer) saat katup ditutup atau pompa berhenti; besar lonjakannya bergantung pada panjang jalur dan kecepatan air.`,
  ];
  const gaps: { topic: string; gap: string }[] = [];
  const anyPvc = named.some((f) => f.startsWith('pvc'));
  const wantsHdpe = named.length === 0 || named.includes('hdpe');
  if (wantsHdpe) {
    const names = await catalog.productNamesInFamily('HDPE').catch(() => [] as string[]);
    // Label kelas ditulis seperti di katalog ("PN-12.5"); selisihnya angka biasa berlocale.
    const above = designationsOf(names)
      .map((label) => ({ label, m: /^PN-(\d+(?:\.\d+)?)$/.exec(label) }))
      .filter((d): d is { label: string; m: RegExpExecArray } => d.m !== null)
      .map((d) => ({ label: d.label, pn: Number(d.m[1]) }))
      .filter((d) => d.pn > range.max);
    if (above.length > 0) {
      const classes = above
        .map((d) =>
          en
            ? `${d.label} (${num(d.pn - range.max, locale)} bar above)`
            : `${d.label} (selisih ${num(d.pn - range.max, locale)} bar)`,
        )
        .join(', ');
      lines.push(
        en
          ? `- **HDPE** classes in the Pralon catalogue above ${num(range.max, locale)} bar: ${classes}.`
          : `- **HDPE** di katalog Pralon yang kelasnya di atas ${num(range.max, locale)} bar: ${classes}.`,
      );
      // Kelas yang selisihnya lebih kecil dari ayunan tekanan yang disebut pengguna sendiri
      // ruangnya tipis untuk lonjakan — kalimat pembuka di atas seolah sudah menyaringnya,
      // padahal daftar ini memuat semuanya (pemilik 2026-10-27). Pembandingnya angka pengguna,
      // bukan faktor lonjakan karangan: Pralon belum punya angka itu, dan ia tercatat sebagai
      // kekurangan pengetahuan.
      const swing = range.max - range.min;
      const tight = above.filter((d) => d.pn - range.max < swing);
      if (tight.length > 0) {
        const list = joinLabels(
          tight.map((d) => d.label),
          locale,
        );
        lines.push(
          en
            ? `- The margin on ${list} is smaller than the ${num(swing, locale)} bar swing you described, so it leaves little room for a surge; whether it is enough is for the Pralon technical team to confirm.`
            : `- Selisih ${list} lebih kecil dari ayunan tekanan ${num(swing, locale)} bar yang Anda sebutkan, jadi ruangnya untuk lonjakan tipis; cukup atau tidak, tim teknis Pralon yang memastikan.`,
        );
        gaps.push({
          topic: 'tekanan kerja',
          gap: 'ruang lonjakan minimum di atas tekanan kerja',
        });
      }
    } else if (names.length > 0) {
      lines.push(
        en
          ? `- **HDPE**: no class in the active Pralon catalogue is rated above ${num(range.max, locale)} bar.`
          : `- **HDPE**: belum ada kelas di katalog Pralon aktif yang di atas ${num(range.max, locale)} bar.`,
      );
      gaps.push({ topic: 'tekanan kerja', gap: `kelas HDPE di atas ${range.max} bar` });
    }
  }
  if (anyPvc || named.length === 0) {
    lines.push(
      en
        ? `- **uPVC**: whether a PVC class suits ${span} bar follows the official working pressure in the Pralon product specification — the Pralon technical team can confirm it.`
        : `- **uPVC**: kecocokan kelas PVC untuk ${span} bar mengikuti angka tekanan kerja resmi di spesifikasi produk Pralon — tim teknis Pralon bisa memastikannya.`,
    );
    gaps.push({ topic: 'tekanan kerja', gap: 'tekanan kerja resmi tiap kelas PVC' });
  }
  return { text: lines.join('\n'), gaps };
}

/** Kata benda batang pipa di sekitar nilai meter — penanda bahwa angkanya panjang satu batang. */
const ROD_AFTER = /^\s*(?:lengths?|rods?|batang|pipes?|pipa)\b/i;
const ROD_BEFORE = /(?:batang|pipa|pipes?|rods?|lengths? of)\s*$/i;
const ASK_ROUTE = 'Jalurnya berapa meter? Dari situ jumlah batangnya saya hitung.';
const ASK_ROUTE_EN = 'How long is the route in metres? With that I can work out the number.';

/**
 * Pesan menyebut panjang JALUR dalam meter — nilai yang menempel kata batang atau pipa ("pipa 4
 * meter") tidak dihitung, karena itu panjang satu batang. Parser nilai: panjang mana yang disebut,
 * bukan apa yang ditanyakan. Tanpa pembeda ini "butuh berapa batang pipa 4 meter?" terbaca
 * pelajaran umum, lalu dijawab seluruh jalur plus daftar belanja (produksi 2026-11-02).
 */
export function statesRouteLength(message: string): boolean {
  return [...message.matchAll(METRES_GLOBAL)].some((m) => !isRodLength(message, m));
}
const METRES_GLOBAL = /\d+(?:[.,]\d+)?\s*(?:m|meter|metre|meters|metres|km)\b/gi;

/** Nilai meter ini panjang satu batang, bukan panjang jalur. */
function isRodLength(message: string, match: RegExpExecArray | RegExpMatchArray): boolean {
  const at = match.index ?? 0;
  return (
    ROD_AFTER.test(message.slice(at + match[0].length)) || ROD_BEFORE.test(message.slice(0, at))
  );
}

async function catalogLines(
  hook: CatalogHook,
  message: string,
  catalog: KnowledgeCatalog,
  locale: Locale,
): Promise<string[]> {
  const en = locale === 'en';
  const header = en ? 'In the active Pralon catalogue:' : 'Di katalog Pralon yang aktif:';
  if (!hook.rods) {
    const entries = await catalogEntries(hook, catalog, locale, message);
    if (entries.length === 0) return [];
    return entries.length >= 2
      ? // Baris kosong: tabel Markdown tidak boleh menempel pada kalimat sebelumnya.
        [header, '', catalogTable(entries, locale)]
      : [header, catalogBullet(entries[0]!, locale)];
  }
  // Panjang jalur = nilai meter TERBESAR di pesan; nilai lain yang lebih kecil adalah panjang batang
  // yang diminta ("pipa 4 meter untuk jalur 30 meter" → jalur 30 m, batang 4 m). Dulu nilai pertama
  // dipakai sebagai jalur dan jawabannya "untuk 4 m: 1 batang" (audit 2026-10-19).
  // Nilai meter yang menempel kata BATANG ("pipa 4 meter", "4 metre lengths") adalah panjang satu
  // batang, bukan jalurnya. "how many 4 metre lengths do i need?" tidak menyebut jalurnya sama
  // sekali, dan dulu 4 m dipakai sebagai jalur: "for 4 m: 4 m pipe → 1 pipes" (produksi
  // 2026-11-02). Tanpa panjang jalur tidak ada jumlah yang bisa dihitung — itu yang ditanyakan.
  const stated = [...message.matchAll(ROUTE)].map((m) => ({
    value: decimal(m[1]!),
    rod: isRodLength(message, m),
  }));
  if (stated.length === 0) return [];
  const route = stated.filter((s) => !s.rod).map((s) => s.value);
  if (route.length === 0) return [en ? ASK_ROUTE_EN : ASK_ROUTE];
  const routeM = Math.max(...route);
  const askedRods = stated.map((s) => s.value).filter((m) => m !== routeM);
  const lines = [header];
  for (const { family, names } of await familyNames(hook, catalog)) {
    const usable = commonLengths(names).filter((l) => l > 0 && l < 50);
    const asked = usable.filter((l) => askedRods.includes(l));
    const options = (asked.length > 0 ? asked : usable).map((l) => {
      const rods = Math.ceil(routeM / l);
      return en
        ? `${num(l, locale)} m pipe → ${rods} ${rods === 1 ? 'pipe' : 'pipes'}`
        : `batang ${num(l, locale)} m → ${rods} batang`;
    });
    if (options.length === 0) continue;
    lines.push(
      en
        ? `- **${family}** for ${num(routeM, locale)} m: ${options.join('; ')}`
        : `- **${family}** untuk ${num(routeM, locale)} m: ${options.join('; ')}`,
    );
  }
  return lines.length > 1 ? lines : [];
}

/** Nama produk per keluarga fakta yang ada di katalog aktif, setelah saringan nama fakta. */
async function familyNames(
  hook: CatalogHook,
  catalog: KnowledgeCatalog,
): Promise<{ family: string; names: readonly string[] }[]> {
  const counts = await catalog.familyCounts();
  const out: { family: string; names: readonly string[] }[] = [];
  for (const family of hook.families ?? []) {
    if (!counts.some((c) => c.family === family)) continue;
    const all = await catalog.productNamesInFamily(family);
    const only = hook.nameIncludes?.[family];
    const names = only ? all.filter((n) => n.toLowerCase().includes(only.toLowerCase())) : all;
    if (names.length > 0) out.push({ family, names });
  }
  return out;
}

/** Panjang yang tertulis di sedikitnya `COMMON_LENGTH_SHARE` nama produk, urut naik. */
function commonLengths(names: readonly string[]): number[] {
  const counts = new Map<number, number>();
  for (const n of names) {
    const raw = LENGTH.exec(n)?.[1];
    if (raw !== undefined) counts.set(decimal(raw), (counts.get(decimal(raw)) ?? 0) + 1);
  }
  const common = [...counts.entries()]
    .filter(([, c]) => c >= names.length * COMMON_LENGTH_SHARE)
    .map(([l]) => l);
  return (common.length > 0 ? common : [...counts.keys()]).sort((a, b) => a - b);
}

function lengthsOf(names: readonly string[]): number[] {
  return [
    ...new Set(
      names
        .map((n) => LENGTH.exec(n)?.[1])
        .filter((l): l is string => l !== undefined)
        .map(decimal),
    ),
  ].sort((a, b) => a - b);
}

/** Ukuran yang tersurat di pesan dalam milimeter; `null` bila pesan tidak menyebut ukuran. */
function statedSizeMm(message: string): number | null {
  const label = parseSize(message);
  if (label === null) return null;
  // Pembaca ukuran produk menuntut spasi di depan angkanya (nama produk selalu punya); label
  // dari parser tidak, jadi spasinya ditambahkan di sini.
  const size = productSizeOf(/mm$/i.test(label) ? ` ${label}` : ` ${label}"`);
  return size?.mm ?? null;
}

/** Ukuran produk sama dengan yang ditanya; toleransi 0,6 mm untuk pembulatan inci. */
function sizeMatches(size: { readonly mm: number } | null, askedMm: number): boolean {
  return size !== null && Math.abs(size.mm - askedMm) < 0.6;
}

/** Ukuran, panjang, kelas, dan jenis per keluarga — dihitung dari nama produk katalog aktif. */
async function catalogEntries(
  hook: CatalogHook,
  catalog: KnowledgeCatalog,
  locale: Locale,
  /** Pesan: ukuran yang tersurat di dalamnya mempersempit baris kelas tekanannya (P34-18). */
  message = '',
): Promise<CatalogEntry[]> {
  const entries: CatalogEntry[] = [];
  // "what pressure class for 110 mm?" dijawab kelas SELURUH keluarga HDPE di produksi 2026-11-04 —
  // 110 mm tidak disebut sama sekali. Kelas yang ada di ukuran itu yang ditanya.
  const askedMm = hook.pressure ? statedSizeMm(message) : null;
  for (const { family, names: all } of await familyNames(hook, catalog)) {
    const scoped =
      askedMm === null ? all : all.filter((n) => sizeMatches(productSizeOf(n), askedMm));
    const names = scoped.length > 0 ? scoped : all;
    const sizes = names
      .map((n) => productSizeOf(n))
      .filter((s): s is NonNullable<typeof s> => s !== null)
      .sort((a, b) => a.mm - b.mm);
    const aspects: Partial<Record<CatalogAspect, string>> = {};
    if (sizes.length > 0) {
      const first = sizes[0]!.label;
      const last = sizes[sizes.length - 1]!.label;
      aspects.sizes = first === last ? first : `${first}–${last}`;
    }
    const lengths = lengthsOf(names);
    if (hook.lengths && lengths.length > 0) {
      // Lebih dari beberapa panjang (HDPE: batang dan gulungan, 100+ angka) dibaca sebagai rentang;
      // daftar lengkapnya bukan jawaban (audit campuran 2026-10-20).
      aspects.lengths =
        lengths.length > MAX_LISTED_LENGTHS
          ? `${num(lengths[0]!, locale)}–${num(lengths[lengths.length - 1]!, locale)} m`
          : lengths.map((l) => `${num(l, locale)} m`).join(', ');
    }
    if (hook.pressure) {
      // Hanya kelas yang tertulis di nama produk keluarga ini, satu penulisan per kelas.
      const classes = designationsOf(names);
      if (classes.length > 0) aspects.classes = classes.join(', ');
    }
    if (hook.types) {
      const types = productTypesOf(names)
        .slice(0, 6)
        .map((t) => t.type);
      if (types.length > 0) aspects.types = types.join(', ');
    }
    entries.push({ family, label: hook.labels?.[family] ?? family, count: names.length, aspects });
  }
  return entries;
}

type CatalogAspect = 'sizes' | 'lengths' | 'classes' | 'types';

interface CatalogEntry {
  readonly family: string;
  /** Nama yang ditampilkan — keluarga katalog, atau label fakta bila saringannya mempersempitnya. */
  readonly label: string;
  readonly count: number;
  readonly aspects: Partial<Record<CatalogAspect, string>>;
}

const ASPECT_LABELS: Record<Locale, Record<CatalogAspect, string>> = {
  id: { sizes: 'Ukuran', lengths: 'Panjang batang', classes: 'Kelas', types: 'Jenis' },
  en: { sizes: 'Sizes', lengths: 'Pipe lengths', classes: 'Classes', types: 'Types' },
};

/** Satu keluarga: satu baris butir. */
function catalogBullet(e: CatalogEntry, locale: Locale): string {
  const en = locale === 'en';
  const labels = ASPECT_LABELS[locale];
  const details = [en ? `${num(e.count, locale)} products` : `${num(e.count, locale)} produk`];
  for (const [aspect, value] of Object.entries(e.aspects) as [CatalogAspect, string][]) {
    details.push(
      aspect === 'types'
        ? `${labels.types.toLowerCase()}: ${value}`
        : `${shortLabel(aspect, locale)} ${value}`,
    );
  }
  return `- **${e.label}** — ${details.join(' · ')}`;
}

function shortLabel(aspect: CatalogAspect, locale: Locale): string {
  if (locale === 'en')
    return { sizes: 'sizes', lengths: 'lengths', classes: 'classes', types: 'types' }[aspect];
  return { sizes: 'ukuran', lengths: 'panjang', classes: 'kelas', types: 'jenis' }[aspect];
}

/**
 * Dua keluarga atau lebih: tabel berdampingan — ukuran dan panjang tiap kelas terbaca sejajar
 * (pemilik 2026-10-20: daftar butir AW/D "bisa disusun lebih rapi"). Jumlah produk tidak ikut:
 * ia hitungan SKU, bukan sesuatu yang dipakai orang untuk memilih pipa.
 */
function catalogTable(entries: readonly CatalogEntry[], locale: Locale): string {
  const labels = ASPECT_LABELS[locale];
  const aspects = (Object.keys(labels) as CatalogAspect[]).filter((a) =>
    entries.some((e) => e.aspects[a] !== undefined),
  );
  const cell = (text: string) => text.replace(/\|/g, '/');
  // Banyak keluarga (panjang batang semua pipa: 9 keluarga) tidak muat sebagai kolom di layar
  // ponsel: keluarga menjadi baris, aspek menjadi kolom.
  if (entries.length > MAX_FAMILY_COLUMNS) {
    return [
      `| | ${aspects.map((a) => labels[a]).join(' | ')} |`,
      `| --- | ${aspects.map(() => '---').join(' | ')} |`,
      ...entries.map(
        (e) => `| **${e.label}** | ${aspects.map((a) => cell(e.aspects[a] ?? '—')).join(' | ')} |`,
      ),
    ].join('\n');
  }
  return [
    `| | ${entries.map((e) => `**${e.label}**`).join(' | ')} |`,
    `| --- | ${entries.map(() => '---').join(' | ')} |`,
    ...aspects.map(
      (a) => `| ${labels[a]} | ${entries.map((e) => cell(e.aspects[a] ?? '—')).join(' | ')} |`,
    ),
  ].join('\n');
}

/** Label kelas dalam satu kalimat: "PN-12.5", "PN-12.5 dan PN-16", "PN-10, PN-12.5, dan PN-16". */
function joinLabels(labels: readonly string[], locale: Locale): string {
  const and = locale === 'en' ? 'and' : 'dan';
  if (labels.length <= 1) return labels[0] ?? '';
  if (labels.length === 2) return `${labels[0]} ${and} ${labels[1]}`;
  return `${labels.slice(0, -1).join(', ')}, ${and} ${labels[labels.length - 1]}`;
}

/** Baris katalog (ukuran, panjang batang) per kelas PVC yang disebut, untuk tabel perbandingan kelas. */
async function classCatalogRows(
  facts: readonly KnowledgeFact[],
  named: readonly string[],
  catalog: KnowledgeCatalog,
  locale: Locale,
): Promise<ClassTableRow[]> {
  const hook = facts
    .map((f) => (f.catalog ? forNamed(f.catalog, named) : null))
    .find((h): h is CatalogHook => h !== null);
  if (!hook) return [];
  const entries = await catalogEntries(hook, catalog, locale).catch(() => [] as CatalogEntry[]);
  const labels = ASPECT_LABELS[locale];
  return (Object.keys(labels) as CatalogAspect[])
    .filter((a) => entries.some((e) => e.aspects[a] !== undefined))
    .map((a) => ({
      label: labels[a],
      byFamily: Object.fromEntries(
        entries.map((e) => [e.family.toLowerCase(), e.aspects[a] ?? '—']),
      ),
    }));
}

/** Nilai tekanan dalam bar di pesan ("10 bar", "8-12 bar") — parser nilai, bukan pola pertanyaan. */
export function mentionsPressure(message: string): boolean {
  return PRESSURE_VALUE.test(message);
}
/**
 * Pesan menyebut TEKANAN sebagai besaran ("berapa bar di keran paling atas?", "tekanannya
 * kurang") — satuan dan nama besaran, bukan pola pertanyaan. Angka tidak wajib: yang ditanya
 * justru angkanya.
 */
export function mentionsPressureQuantity(message: string): boolean {
  return PRESSURE_WORD.test(message);
}
const PRESSURE_WORD = /\bbar\b|\btekanan(?:nya)?\b|\bpressure\b/i;

const PRESSURE_VALUE =
  /(\d+(?:[.,]\d+)?)\s*(?:(?:-|–|sampai|s\/d|hingga)\s*(\d+(?:[.,]\d+)?)\s*)?bar\b/i;

/** Angka bersatuan meter ("2 meter", "0,8 m", "1.2 metres"); mm dan cm tidak ikut. */
const COVER_DEPTH_VALUE = /(\d+(?:[.,]\d+)?)\s*(?:m|meter|metre|metres|meters)\b/i;

/**
 * Data katalog sebuah fakta hanya untuk bahan yang ditanyakan: "pipa pvc aw tahan berapa bar?"
 * tidak ditempeli daftar HDPE dan MDPE (simulasi 2026-10-19). Pesan tanpa bahan memakai semuanya;
 * pesan yang bahannya tidak ada di daftar fakta tidak memakai data katalognya.
 */
function forNamed(hook: CatalogHook, named: readonly string[]): CatalogHook | null {
  if (named.length === 0 || !hook.families) return hook;
  const related = hook.families.filter((family) => {
    const f = family.toLowerCase();
    return named.some((n) => f.includes(n) || n.includes(f));
  });
  return related.length > 0 ? { ...hook, families: related } : null;
}
