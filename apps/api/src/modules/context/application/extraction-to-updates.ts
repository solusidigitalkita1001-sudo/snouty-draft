/**
 * Mengubah keluaran ekstraksi (skema `ai`) menjadi pembaruan field untuk `ContextMerger`.
 *
 * `undefined` = "tidak disebut di pesan ini" dan tidak menghasilkan pembaruan; `null`
 * tidak pernah datang dari skema (`optional`, bukan `nullable`).
 *
 * **Pagar grounding.** Model kecil gemar "melengkapi": dari "Rumah 2 lantai, 3 kamar
 * mandi" ia menulis `floorHeightM: 3` dan `mainRunMeters: 0` — angka yang tidak pernah
 * diucapkan pengguna, lalu masuk state sebagai `user_stated`. Prompt sudah melarangnya,
 * tetapi larangan di prompt dianggap tidak ada (docs/AI_BEHAVIOR.md): field yang hanya
 * bermakna bila pengguna menyebut hal itu dibuang bila pesannya tidak memuat
 * penandanya. Laju halusinasi harus 0% (docs/EVALUATION.md), dan ini salah satu pagarnya.
 */

import type { Extraction } from '../../ai/domain/extraction-schema.js';
import { restoreClippedWords, spellOutKilometres } from '../domain/clipped-words.js';
import { separateTrailingCounts } from '../domain/trailing-counts.js';
import type { FieldUpdate } from '../domain/context-merger.js';
import {
  PipeSize,
  type Dimensions,
  type FloorPlacementKind,
  type RequirementFieldPath,
  type RequirementState,
  type WorkType,
} from '@snouty/shared-types';
import { readField } from '../domain/requirement-field.js';
import { floorBreakdown, locatedFixtures, locatedFloor } from './floor-breakdown.js';
export { namesAFloor } from './floor-breakdown.js';
import type { NamedFloorMention } from '../domain/floor-placement.js';
import { extractTechnicalContext, WORK_TYPE_MODE, workTypeOf } from '@snouty/engineering';

/** Kosakata renovasi yang tersurat (satu parser dengan kasus teknis) → field rumah. */
const EXISTING_MATERIAL_FIELD: Readonly<Record<string, string>> = {
  PVC: 'pvc',
  'Galvanis / besi': 'galvanized',
  HDPE: 'hdpe',
  PPR: 'ppr',
};
/**
 * "mau tambah 2 titik air" / "add 2 more water points": titik air yang DITAMBAHKAN pada perluasan
 * (P25-06). Parser angka bersatuan (angka + "titik"), seperti pembaca jumlah lain di berkas ini.
 */
const ADDED_OUTLETS =
  /\b(?:tambah(?:kan)?|menambah|nambah|ditambah)\s+(\d{1,3})\s+titik\b|\badd(?:ing)?\s+(\d{1,3})\s+(?:more\s+)?(?:water\s+)?(?:points?|outlets?)\b/i;

function addedOutletsOf(message: string): number | undefined {
  const m = ADDED_OUTLETS.exec(message);
  const n = m ? Number(m[1] ?? m[2]) : NaN;
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

/** "Renovasi" / "pipa lama" tanpa jenis pekerjaan yang tersurat — ditanya, bukan ditebak. */
const RENOVATION_WORD =
  /\brenov|\brehab|pipa lama|pipa (?:yang )?(?:sudah )?(?:ada|terpasang)|instalasi lama|instalasi (?:yang )?(?:sudah )?ada|existing (?:pipe|plumbing|installation)|\bold pipes?\b|re-?pip(?:e|ing)/i;

function obviousRenovation(message: string): {
  readonly workType?: WorkType;
  readonly existingMainSize?: string;
  readonly existingPipeMaterial?: string;
  readonly existingOutlets?: number;
  readonly replacementLengthM?: number;
} {
  const facts = Object.fromEntries(extractTechnicalContext(message).map((f) => [f.key, f.value]));
  const stated = workTypeOf(message);
  const workType: WorkType | undefined = stated
    ? WORK_TYPE_MODE[stated.value]
    : RENOVATION_WORD.test(message)
      ? 'renovation'
      : undefined;
  const size = facts['existing_pipe_size'];
  const material = facts['existing_pipe_material'];
  const outlets = facts['existing_outlets'];
  const length = facts['replacement_length'];
  return {
    ...(workType ? { workType } : {}),
    ...(typeof size === 'string' ? { existingMainSize: size } : {}),
    ...(typeof material === 'string' && EXISTING_MATERIAL_FIELD[material]
      ? { existingPipeMaterial: EXISTING_MATERIAL_FIELD[material]! }
      : {}),
    ...(typeof outlets === 'number' ? { existingOutlets: outlets } : {}),
    ...(typeof length === 'number' ? { replacementLengthM: length } : {}),
  };
}

/** `3/4 inch`, `1\"`, `110 mm` → label `PipeSize`; tidak terbaca → `undefined` (tidak disimpan). */
function canonicalSize(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const text = raw
    .replace(/\b(inch(?:es)?|inci)\b/i, '"')
    .replace(/\s+"/, '"')
    .trim();
  return PipeSize.parse(text)?.label;
}

/** Penanda kata yang harus ada di pesan sebelum field ini dipercaya. */
const GROUNDING: Readonly<Record<string, RegExp>> = {
  // Penanda Indonesia DAN Inggris (Fase 15, P15-03): pemahaman dua bahasa hidup di pola kode.
  'building.floorHeightM': /\b(tinggi|ketinggian|meter|metre|height|\d\s*m\b)/i,
  // "15m": angka berdigit banyak menempel satuan (dulu hanya "5m", uji sales 2026-10-20).
  'building.dimensions': /\b(meter|metre|\d+\s*m\b|panjang|jarak|jalur|length|distance|run)/i,
  'fixtures.outletCount': /\b(titik|outlet|keran|kran|taps?|faucets?|points?)/i,
  'water.boosterPump': /\b(pompa|booster|pendorong|pumps?)/i,
  // Penggantian pipa (P22-03) hanya dipercaya bila penggantiannya memang disebut.
  'water.replaceExisting': /\b(ganti|diganti|mengganti|renov|lama|existing|replac|re-?pip)/i,
  // Kedalaman sumur hanya dipercaya bila sumurnya memang disebut.
  'water.wellDepthM': /\b(sumur|wells?|boreholes?|muka air|water level)/i,
  // Renovasi (P23-03): jenis pekerjaan dan data pipa lama hanya bila pekerjaannya memang disebut.
  'water.workType':
    /\b(renov|rehab|ganti|diganti|mengganti|perluas|tambah|nambah|lama|existing|replac|extend|extension|expan|add(?:ing)?\b|bangun baru|new build)/i,
  'water.existingMainSize': /\b(inch|inci|"|mm|dim|diameter|ukuran|size)/i,
  'water.existingPipeMaterial': /\b(galvanis|galvani[sz]ed|besi|steel|iron|pvc|hdpe|ppr|gip)\b/i,
  'water.existingOutlets': /\b(sudah ada|sudah terpasang|yang ada|lama|existing|sekarang)/i,
  'water.replacementLengthM': /\b(ganti|diganti|mengganti|replac|segmen|segment|bocor|leak)/i,
  // Evaluasi 2026-10-06: dari "Instalasi air bersih untuk rumah baru 1 lantai" model menulis
  // `source: municipal`. Sumber air hanya dipercaya bila pengguna menyebut sumbernya.
  'water.source':
    /\b(toren|tandon|tangki|pompa|pdam|sumur|ledeng|air tanah|sumber|tanks?|rooftop|roof|ground|municipal|mains|city water|wells?|boreholes?|pumps?|source)/i,
  // Klitik "-nya" ikut ("pembuangannya"), sama dengan pembaca nilainya.
  'water.installationType':
    /\b(air bersih|pembuangan|buangan|air kotor|air bekas|limbah|drainase|saluran|keduanya|clean water|potable|drinking water|supply|drainage|waste ?water|grey ?water|sewer|sewage|both)(?:nya)?\b/i,
};

/** Kosakata kamar sewa yang berdiri sendiri ("kosan", "kontrakan") — bukan jenis bangunannya. */
const RENTAL_WORD = /\b(kos|kost|kosan|kos-kosan|indekos|kontrakan|asrama|boarding house)\b/i;

/** Kamar sewa, dan pernyataan bahwa tiap kamar punya kamar mandinya sendiri. */
const ROOM = 'kamar|kamar kos|kamar sewa|kamar tidur|rooms?|bedrooms?';
// Kamar sewa TANPA ikut menangkap "kamar mandi": "10 kamar mandi" bukan 10 kamar.
const ROOM_ONLY = 'kamar kos|kamar sewa|kamar tidur|kamar(?![ ]*mandi)|rooms?|bedrooms?';
const OWN_BATHROOM =
  /kamar mandi(?:nya)? (?:sendiri|dalam|pribadi|masing-masing)|kamar mandi(?:nya)? di dalam|(?:tiap|setiap|masing-masing) kamar (?:ada|punya|dapat) kamar mandi|en-?suite|(?:own|private) bathroom/i;
/** Jumlah unit, lalu kamar mandi untuk TIAP unitnya. */
const BATHROOMS_PER_UNIT =
  /\b(\d{1,3})\s*(?:pintu|petak|unit|kamar(?!\s*mandi)|units?|rooms?)\b\D{0,25}?\b(?:masing[-\s]*masing|tiap|setiap|each|per)\b\D{0,20}?\b(\d{1,2}|satu|one|a)\s*(?:kamar mandi|km|wc|toilets?|bathrooms?)\b/i;
/** Kamar mandi bersama — jawaban sebaliknya, diketik di chat alih-alih dipilih di kartu. */
const SHARED_BATHROOM =
  /kamar mandi(?:nya)? (?:bersama|bareng|umum|luar|di luar|sharing)|shared bathroom|common bathroom/i;

/**
 * Dua ASAL air disebut sekaligus — jaringan kota dan sumur. Satu instalasi punya satu susunan
 * suplai, jadi pesan yang menyebut keduanya sedang menyebut kemungkinan, bukan menyatakan
 * susunannya: "…sistem suplai air (PDAM, sumur bor/pompa pendorong, toren atas) yang perlu
 * disesuaikan" tercatat toren atap + pompa pendorong + pompa transfer, semuanya sebagai ucapan
 * pengguna, di produksi 2026-12-09. Sumber dan pompanya lalu ditanyakan lewat kartu, bukan dipilih
 * dari daftar itu.
 */
function namesCompetingOrigins(message: string): boolean {
  return (
    /\b(pdam|ledeng|pam|municipal|mains|city water|town water)\b/i.test(message) &&
    /\b(sumur|wells?|boreholes?|air tanah|groundwater)\b/i.test(message)
  );
}

/**
 * Kebalikan dari pagar grounding: fakta yang **tersurat** di pesan tetapi dilewatkan model.
 * Model 7B mengembalikan `{}` untuk "lebih bagus PVC atau HDPE buat rumah 2 lantai?" — lalu
 * sistem bertanya "bangunannya berapa lantai?" kepada orang yang baru saja mengatakannya.
 * Hanya tiga hal yang bentuknya tidak bisa salah baca; nilainya dari teks, bukan tebakan,
 * dan hanya dipakai bila model tidak mengisinya.
 */
/**
 * Luas yang disebut untuk SATU lantai: "luas setiap lantai 200 m²", "200 m² per lantai". Dibaca dari
 * teks sebelum angka (di dalam frasa luasnya) atau tepat sesudah satuannya.
 */
const PER_FLOOR_AREA =
  /\b(?:setiap|tiap|per|masing-masing)\s+lantai(?:nya)?\b|\b(?:per|each|every)\s+(?:floor|storey|story)\b/i;
function perFloorArea(before: string, after: string): boolean {
  return (
    PER_FLOOR_AREA.test(before) ||
    new RegExp('^\\s*(?:' + PER_FLOOR_AREA.source + ')', 'i').test(after)
  );
}

/** Kata kerja menaikkan yang masih memegang angka sesudahnya ("naikin torennya jadi 3 meter"). */
const RAISED_BY = /(?:\b(?:di|me)?(?:naik|tinggi)(?:kan|in|i|an)\b|\brais(?:e|ed|ing)\b)[^\d.,;]*$/;

const OBVIOUS = {
  floors: (m: string) =>
    // Jumlah lantai tidak pernah pecahan. "rumah 1,5 lantai" dibaca 5 lantai dan rumahnya
    // dihitung sebagai gedung bertingkat dengan riser dan zonasi tekanan (produksi 2026-11-27):
    // batas kata di belakang koma membuat "5" terlihat seperti angka yang berdiri sendiri. Angka
    // yang menempel pada pemisah desimal tidak diambil, jadi lantainya ditanyakan — bukan
    // ditebak dua, bukan dibaca lima.
    intAfter(
      /(?<![\d.,])(\d{1,2})(?![.,]\d)\s*-?\s*(?:lantai|lt|floors?|stor(?:e)?ys?|stories|levels?)\b/i,
      m,
    ) ??
    // "lantainya jadi 3" (produksi 2026-10-26: perubahan ini hilang, jawabannya tetap 2 lantai).
    // Arah terbalik hanya dipercaya dengan kata perubahan: "lantai 3" tanpa itu berarti lantai
    // ketiga, bukan tiga lantai.
    intAfter(
      /\b(?:lantai|lt|tingkat|floors?|stor(?:e)?ys?|stories|levels?)(?:nya)?\s*(?:jadi|menjadi|diubah\s+jadi|berubah\s+jadi|to)\s*(\d{1,2})(?![.,]\d)\b/i,
      m,
    ) ??
    wordCountOf('lantai|tingkat|floors?|stor(?:e)?ys?|stories', m),
  bathrooms: (m: string) => countOf('kamar mandi|km|toilet|bathrooms?|toilets?|restrooms?', m),
  /**
   * Jumlah kamar sewa, berdiri sendiri: "kos 10 kamar" tidak mengatakan apa pun tentang kamar
   * mandinya. Di produksi 2026-11-02 angka 10 hilang tanpa bekas; keputusan pemilik hari itu
   * adalah mencatatnya lalu bertanya sekali, bukan menganggap satu kamar mandi per kamar.
   */
  rooms: (m: string) => countOf(ROOM_ONLY, m, 3),
  /**
   * Kamar sewa yang masing-masing punya kamar mandi: jumlah kamarnya adalah jumlah kamar mandinya.
   * Produksi 2026-10-26: "kos 4 lantai, tiap lantai 6 kamar, tiap kamar ada kamar mandi sendiri"
   * tercatat tanpa satu kamar mandi pun — 16,4 detik di model ekstraksi, dan tetap kosong.
   */
  /**
   * "kontrakan 5 pintu masing-masing 1 kamar mandi" = 5 kamar mandi. Dulu tercatat 1: angka di
   * depan kamar mandinya dibaca, jumlah pintunya tidak (uji 2026-12-25).
   */
  bathroomsPerUnit: (m: string): number | undefined => {
    const each = BATHROOMS_PER_UNIT.exec(m);
    if (!each) return undefined;
    const per = /^\d+$/.test(each[2]!) ? Number(each[2]) : 1;
    return Number(each[1]) * per;
  },
  roomBathrooms: (m: string, floors: number | undefined): number | undefined => {
    if (!OWN_BATHROOM.test(m)) return undefined;
    const rooms = countOf(ROOM, m, 3);
    if (rooms === undefined) return undefined;
    return mentionsPerFloor(m, ROOM) && floors !== undefined && floors > 1 ? rooms * floors : rooms;
  },
  /**
   * Kamar mandi di dalam tiap kamar, atau bersama — pertanyaan kos yang jawabannya kerap DIKETIK
   * di chat, bukan dipilih di kartunya ("kamar mandinya di dalam tiap kamar"). Di produksi
   * 2026-11-02 jawaban itu tidak terbaca sama sekali, dan pertanyaannya ditanyakan lagi.
   */
  bathroomsPerRoom: (m: string): boolean | undefined =>
    OWN_BATHROOM.test(m) ? true : SHARED_BATHROOM.test(m) ? false : undefined,
  // Jumlah wastafel/dapur/titik air yang tersurat juga dibaca kode (diet panggilan model,
  // 2026-10-07): bila model dilewati, "4 wastafel, 1 dapur" tetap tercatat.
  basins: (m: string) =>
    countOf('wastafel|washtafel|westafel|bak cuci|basins?|sinks?|washbasins?', m, 3),
  /**
   * Keran wudhu — field sendiri (tempat ibadah, 2026-10-12), bukan wastafel. Di kalimat yang
   * memang bicara wudhu, keran telanjang adalah keran wudhu: "tempat wudhunya 20 kran" tercatat
   * 20 TEMPAT wudhu (20 talang pembuangan) dan 20 titik air biasa di produksi 2026-10-27.
   */
  wudhuTaps: (m: string) =>
    countOf(WUDHU, m, 3) ?? (mentionsWudhu(m) ? countOf(TAP, m, 3) : undefined),
  wudhuAreas: (m: string) => countOf(WUDHU_AREA, m, 3),
  urinals: (m: string) => countOf(URINAL, m, 3),
  /**
   * Jumlah titik air tersurat ("10 titik air", "6 keran"). Keran wudhu punya field sendiri, jadi
   * pesan yang menyebutnya tidak dibaca di sini. Dulu hanya dari model (diet rumah, 2026-10-21).
   */
  outlets: (m: string) => (mentionsWudhu(m) ? undefined : countOf(`titik(?: air)?|${TAP}`, m, 3)),
  /** Titik air yang disebut per jalur, dijumlahkan (`repeatedTotal`). */
  outletsPerRun: (m: string) =>
    mentionsWudhu(m) ? undefined : repeatedTotal(`titik(?: air)?|${TAP}`, m),
  /**
   * Keran luar dan keran lantai atas (P33-04). Disebut tanpa angka berarti satu: "ada keran taman
   * di luar juga" menyebut keberadaannya, dan nol bukan bacaan yang jujur untuk kalimat itu.
   * Peniadaan ("tidak ada keran di luar") tetap dibaca nol oleh pembaca peniadaan di bawah.
   */
  outdoorTaps: (m: string) => tapCount(OUTDOOR_TAP, m),
  upperFloorTaps: (m: string) => tapCount(UPPER_TAP, m),
  /** Alat rumah tangga: disebut tanpa angka berarti satu, sama seperti keran yang letaknya tersurat. */
  washingMachines: (m: string) => tapCount(WASHER, m),
  waterHeaters: (m: string) => tapCount(WATER_HEATER, m),
  balconyFloorDrains: (m: string) => tapCount(BALCONY_DRAIN, m),
  /**
   * Kedalaman sumur / muka air tersurat ("sumur bor 25 m", "muka airnya 8 meter") — parser nilai
   * bersatuan, batas yang sama dengan skema model (0–60 m). Dulu hanya dari model.
   *
   * Tiga bentuk. Kata benda sumbernya tepat sebelum angka ("sumur bor 25 m"); kata KEDALAMAN yang
   * boleh terpisah koma dan kata pengisi ("deep well, about 30 m" — di produksi 2026-10-26 angka
   * itu tercatat sebagai panjang jalur utama); dan kata kedalaman di BELAKANG angkanya ("30
   * metres deep", "30 m dalamnya"), yang dulu tidak terbaca sama sekali.
   */
  wellDepth: (m: string): number | undefined => {
    const NUM = String.raw`(\d+(?:[.,]\d+)?)\s*(?:m|meter|metre|meters|metres)\b`;
    const DEPTH_NOUN = String.raw`kedalaman|dalamnya|sedalam|muka air(?:nya)?|water level|deep|depth`;
    const DEPTH_WORD = String.raw`${DEPTH_NOUN}|dalam`;
    const FILLER = String.raw`[^\d;.]{0,20}?`;
    // "dalam" telanjang lebih sering kata depan: "panjang pipa (dalam batang standar 4 meter)"
    // tercatat muka air sumur ±4 m di produksi 2026-12-09. Ia hanya kedalaman bila angkanya
    // langsung menyusul, paling jauh diselingi kata kira-kira.
    const ABOUT = String.raw`\s*(?:sekitar|kira-kira|kurang lebih|±|~)?\s*`;
    const match =
      new RegExp(
        String.raw`\b(?:sumur(?:\s*bor)?|wells?|boreholes?)\b[^\d.,;]{0,20}?` + NUM,
        'i',
      ).exec(m) ??
      new RegExp(String.raw`\b(?:${DEPTH_NOUN})\b` + FILLER + NUM, 'i').exec(m) ??
      new RegExp(String.raw`\bdalam\b` + ABOUT + NUM, 'i').exec(m) ??
      new RegExp(NUM + String.raw`[\s,]*(?:${DEPTH_WORD})\b`, 'i').exec(m);
    if (!match) return undefined;
    const value = Number(match[1]!.replace(',', '.'));
    return value >= 0 && value <= 60 ? value : undefined;
  },
  kitchens: (m: string) => countOf(KITCHEN, m),
  /**
   * Tinggi tiap lantai ("tinggi lantai 4 m", "tinggi tiap lantai 3,8 meter", "floor height 4 m")
   * — parser nilai bersatuan seperti lantai dan ukuran: yang dibaca hanya angka bermeter yang
   * terikat ke frasa benda "tinggi … lantai" / "floor height". Nilai apa pun dikembalikan; pagar
   * 2–10 m ada di kelengkapan, supaya nilai di luar rentang ditanyakan balik, bukan dibuang (TC-H-02).
   * "Plafon" tidak dibaca: tinggi plafon bukan tinggi antar lantai.
   */
  floorHeight: (m: string): number | undefined => {
    const match =
      /\b(?:tinggi|ketinggian)\s+(?:tiap|per|setiap|masing-masing|antar)?\s*lantai(?:nya)?\s*(?:[:=]|adalah|sekitar|kira-kira|±)?\s*(\d+(?:[.,]\d+)?)\s*(?:m\b|meter|metre)/i.exec(
        m,
      ) ??
      /\b(?:floor(?:-to-floor)?|storey|story)\s+height\s*(?:of|is|=|:)?\s*(\d+(?:[.,]\d+)?)\s*(?:m\b|meters?|metres?)/i.exec(
        m,
      );
    if (!match) return undefined;
    const value = Number(match[1]!.replace(',', '.'));
    return Number.isFinite(value) && value > 0 ? value : undefined;
  },
  installationType: (m: string): NonNullable<Extraction['water']>['installationType'] => {
    // Irigasi/pertanian BUKAN "drainage": ia di luar cakupan dan ditangani kebijakan guna
    // (policy/scope.ts `useCasePolicy`, isyarat dari pemahaman) sebelum ekstraksi.
    // Klitik "-nya" ikut ("hitung pipa pembuangannya juga" dulu tidak terbaca — simulasi 2026-10-19).
    // Sisi buangan punya banyak nama di lapangan — "air buangan", "air kotor", "air bekas" —
    // dan sales memakainya sesering "pembuangan" (masukan 2026-11-03: permintaan menghitung
    // kebutuhan air buangan tetap dihitung sebagai air bersih).
    const drainage =
      /\b(drainase|pembuangan|buangan|air kotor|air bekas|septic ?tank|limbah|drainage|waste ?water|grey ?water|black ?water|foul water|sewer|sewage|soil pipe)(?:nya)?\b/i.test(
        m,
      );
    // Sumber air (PDAM, toren, sumur) hanya bermakna untuk air bersih: pembuangan yang disebut bersama
    // sumbernya berarti keduanya dihitung, bukan pembuangan saja.
    const clean =
      /\b(air bersih|clean water|potable water|drinking water)\b/i.test(m) ||
      OBVIOUS.source(m) !== undefined;
    if (drainage && clean) return 'both';
    if (drainage) return 'drainage';
    if (clean) return 'clean_water';
    return undefined;
  },
  // Produksi 2026-10-07: "toren di atap" → model menulis `ground_tank`. Letak toren tersurat
  // di teks mengalahkan tebakan model; tanpa penanda letak, nilai model yang dipakai.
  source: (m: string): NonNullable<Extraction['water']>['source'] => {
    if (namesCompetingOrigins(m)) return undefined;
    // Klitik "-nya" ikut: "torennya pindah ke bawah" (audit live 2026-10-08).
    const tank = /\b(toren|tandon|tangki|tanks?)(?:nya)?\b/i.test(m);
    if (
      tank &&
      // "toren atas" / "tandonnya atas" tanpa "di" (verifikasi live P16-14) juga letak di atas.
      /\b(atap|di atas|atas|lantai atas|atas rumah|rooftop|roof|tower|menara|overhead|elevated)\b/i.test(
        m,
      )
    )
      return 'rooftop_tank';
    if (tank && /\b(bawah|tanah|ground|di bawah|lantai dasar|underground|basement)\b/i.test(m))
      return 'ground_tank';
    if (/\b(pdam|ledeng|pam\b|municipal|mains|city water|town water)/i.test(m)) return 'municipal';
    return undefined;
  },
  /**
   * PDAM → tandon bawah → pompa transfer → toren atap (smoke test 13 Nov 2026, temuan 9): pompa
   * DI ANTARA kedua tangki, bukan pompa pendorong jalur (`boosterPump`) dan bukan pompa sumur
   * (`pumpSource`). Yang dibaca: namanya ("pompa transfer"), atau air yang dipompa ke toren atas.
   */
  transferPump: (m: string): boolean | undefined => {
    if (namesCompetingOrigins(m)) return undefined;
    if (/\b(pompa transfer|transfer pump)\b/i.test(m)) return true;
    return /\b(?:di)?pompa\w*\b[^.;]{0,40}\b(?:toren|tandon|tangki|tank)\w*\b[^.;]{0,20}\b(?:atas|atap|rooftop|roof)\b/i.test(
      m,
    )
      ? true
      : undefined;
  },
  /**
   * Tujuan air bekas yang tersurat (temuan 10) — nilai enum, bukan tebakan: resapan hanya bila
   * pengguna memang menyebutnya, dan IPAL/STP terpisah dari saluran kota.
   */
  greyWaterDestination: (
    m: string,
  ): NonNullable<Extraction['water']>['greyWaterDestination'] | undefined => {
    if (/\b(sumur resapan|resapan|soak ?away|soak pit|infiltration)\b/i.test(m)) return 'soakaway';
    if (/\b(ipal|stp\b|sewage treatment|water treatment|pengolahan air limbah)\b/i.test(m))
      return 'treatment_plant';
    if (
      /\b(saluran kota|saluran umum|riol|gorong-gorong|drainase kota|sewer|municipal drain)\b/i.test(
        m,
      )
    )
      return 'municipal_drain';
    return undefined;
  },
  groundTankL: (m: string) => litresFor(GROUND_TANK, m),
  roofTankL: (m: string) => litresFor(ROOF_TANK, m),
  // Cadangan bila model dilewati (diet 2026-10-07): sumur atau pompa yang disebut sebagai sumber,
  // bukan pompa pendorong ("pompa booster/pendorong/dorong" adalah `boosterPump`).
  pumpSource: (m: string): NonNullable<Extraction['water']>['source'] => {
    if (namesCompetingOrigins(m)) return undefined;
    if (/\b(toren|tandon|tangki|tanks?)(?:nya)?\b/i.test(m)) return undefined;
    // Sumur resapan MENERIMA air bekas (`greyWaterDestination`); ia bukan sumber air. Di produksi
    // 2026-12-14 "sumur resapan di halaman rumah pipa masuknya pakai apa?" dijawab "sudah saya
    // catat: rumah tinggal, pompa, dan air bekas ke sumur resapan".
    const text = m.replace(/\b(?:sumur resapan|soak ?away|soak pit|infiltration wells?)\b/gi, ' ');
    if (/\b(sumur|wells?|borehole|jet pump|pompa air|pompa sumur)\b/i.test(text)) return 'pump';
    if (/\b(?<!booster )(pompa|pumps?)\b(?!\s*(booster|pendorong|dorong))/i.test(text))
      return 'pump';
    return undefined;
  },
  /**
   * Pompa pendorong yang tersurat ("pakai booster pump", "pompa pendorong") — nilai enum, bukan
   * tebakan. Dulu hanya dari model, dan hilang saat model dilewati (uji sales 2026-10-20, SC-04).
   * Peniadaan di depannya ("tanpa pompa booster") berarti `false`.
   */
  boosterPump: (m: string): boolean | undefined => {
    const named =
      /\b(booster(?:\s*pumps?)?|pompa\s*(?:booster|pendorong|dorong|tekan)|pressure pumps?)\b/i;
    if (!named.test(m) || namesCompetingOrigins(m)) return undefined;
    return !/\b(tanpa|tidak pakai|tidak ada|nggak pakai|gak pakai|ga pakai|no|without)\s+(?:a\s+)?(booster|pompa|pressure)/i.test(
      m,
    );
  },
  /**
   * Ukuran bangunan dan tanah ("rumah 8 x 15", "10x8", "tanah 10x20 m", "luas bangunan 120 m2",
   * "LT 200 m2") — parser nilai bersatuan. Pasangan "N x M" pertama adalah bangunan, kecuali kata
   * benda terakhir sebelum angkanya (dalam klausa yang sama) tanah/lahan/kavling → ukuran tanah,
   * atau ruangan ("kamar mandi 2x3") → bukan ukuran rumah (review putaran 3, 3a).
   */
  /**
   * Panjang jalur utama tersurat ("dari toren ke kamar mandi ±15 meter", "jalur utama 8 meter"):
   * parser nilai bersatuan. Hanya bila ada TEPAT SATU panjang meter di pesan — ukuran rumah
   * ("10x12 m"), panjang batang ("x 4 meter"), kedalaman/tinggi bukan jalur. Dulu angka ini hanya
   * dari model, dan hilang saat model dilewati (uji sales 2026-10-20).
   */
  mainRun: (m: string): number | undefined => {
    const found = [
      ...m.matchAll(
        // "200 m²" bukan 200 m jalur: ² dan ³ bukan huruf, jadi `\b` sesudah "m" lolos — luas
        // dan volume dikecualikan tersurat (produksi 2026-12-22, gedung kantor 200 m² per lantai).
        /(?<![\dx×.,]\s?)(\d+(?:[.,]\d+)?)\s*(?:m|meter|metre|meters|metres)\b(?![²³]|\s*(?:[x×]|persegi|kubik|square|cubic))/gi,
      ),
    ].filter((match) => {
      const before = m.slice(Math.max(0, match.index - 24), match.index).toLowerCase();
      // "toren 10 kubik di atas tower 9 meter" tercatat sebagai jalur utama ±9 m di produksi
      // 2026-10-26: tiang dan menara toren adalah KETINGGIAN, bukan panjang jalur.
      // Angka yang sudah terbaca sebagai kedalaman sumur bukan panjang jalur, di mana pun kata
      // kedalamannya berdiri ("water comes from a deep well, about 30 m" tercatat jalur utama
      // ±30 m di produksi 2026-10-26).
      if (Number(match[1]!.replace(',', '.')) === OBVIOUS.wellDepth(m)) return false;
      // "naikin torennya jadi 3 meter" mengatur ketinggian: tercatat jalur utama ±3 m di produksi
      // 2026-12-28.
      if (RAISED_BY.test(before)) return false;
      // Panjang batang boleh diselingi satu kata sifat: "batang standar 4 meter" tercatat jalur
      // utama ±4 m di produksi 2026-12-09.
      return !/(dalam|kedalaman|tinggi|setinggi|muka air|sumur|bor|batang(?:\s+[a-z]+)?|tower|menara|tiang|pipa\s*$|deep|depth|high|height)\s*,?\s*(?:sekitar|kira-kira|kurang lebih|about|approximately|roughly)?\s*[±~]?\s*$/.test(
        before,
      );
    });
    if (found.length !== 1) return undefined;
    const value = Number(found[0]![1]!.replace(',', '.'));
    return value >= 1 && value <= 300 ? value : undefined;
  },
  plan: (m: string): Dimensions | undefined => {
    const decimal = (s: string) => Number(s.replace(',', '.'));
    const out: Record<string, number> = {};
    const sides = /(\d+(?:[.,]\d+)?)\s*(?:m\s*)?[x×]\s*(\d+(?:[.,]\d+)?)\s*(?:m\b|meter|metre)?/gi;
    const owner =
      /\b(?:(tanah|lahan|kavling|kaveling|plot|land|lt)|(kamar|km|wc|toilet|dapur|ruang|ruangan|bathroom|kitchen|room)|(rumah|bangunan|denah|house|building))(?:nya)?\b/gi;
    let from = 0;
    for (const match of m.matchAll(sides)) {
      // Klausa sebelum angka: dari pasangan sebelumnya atau tanda baca terakhir.
      const before = m.slice(from, match.index);
      from = match.index + match[0].length;
      const clause = before.split(/[,;\n]|\.\s/).at(-1) ?? '';
      // "4 km 10x8": ruangan yang didahului angka adalah jumlah, bukan pemilik ukuran.
      const nouns = [...clause.matchAll(owner)].filter(
        (n) => n[2] === undefined || !/\d\s*$/.test(clause.slice(0, n.index)),
      );
      const last = nouns.at(-1);
      if (last?.[2] !== undefined) continue; // ukuran ruangan
      const land = last?.[1] !== undefined;
      const lengthM = decimal(match[1]!);
      const widthM = decimal(match[2]!);
      const max = land ? 1000 : 200;
      if (lengthM < 2 || widthM < 2 || lengthM > max || widthM > max) continue;
      const [l, w] = land ? ['landLengthM', 'landWidthM'] : ['lengthM', 'widthM'];
      if (out[l] === undefined) Object.assign(out, { [l]: lengthM, [w]: widthM });
    }
    const isLand = (noun: string) =>
      /^(?:lahan|lahannya|tanah|tanahnya|kavling|kaveling|plot|land|lt)$/i.test(noun);
    const area =
      /\b(luas|luasnya|area|lt|lb)\b\s*(tanah|tanahnya|lahan|bangunan|bangunannya|rumah|land|building)?[^\d\n]{0,25}(\d+(?:[.,]\d+)?)\s*(?:m2|m²|meter persegi|square met(?:er|re)s?|sqm)/gi;
    for (const match of m.matchAll(area)) {
      const areaM2 = decimal(match[3]!);
      if (areaM2 < 10 || areaM2 > 100_000) continue;
      const land = isLand(match[1]!) || isLand(match[2] ?? '');
      const key = land
        ? 'landAreaM2'
        : perFloorArea(match[0], m.slice(match.index + match[0].length))
          ? 'floorAreaM2'
          : 'areaM2';
      // Luas bangunan hanya bila sisi bangunan tidak disebut — sisi lebih tepat.
      if (
        out[key] === undefined &&
        (land || out['lengthM'] === undefined) &&
        !(key === 'areaM2' && out['floorAreaM2'] !== undefined)
      )
        out[key] = areaM2;
    }
    // Luas tanpa kata "luas": satuan m² tidak bisa jadi apa pun selain luas. "gudang 1 lantai
    // 2000 m2 cuma ada 2 toilet" dijawab dengan menanyakan panjang × lebar bangunannya (produksi
    // 2026-11-04) — ukuran yang baru saja disebut. Ukuran RUANGAN tetap tidak ikut.
    // Luas bangunan tanpa kata "luas" hanya dari pesan yang memang tentang bangunan:
    // "sawah 10000 m2 mau diairi" bukan luas bangunan. Luas TANAH tetap dari kata bendanya.
    const aboutBuilding =
      OBVIOUS.type(m) !== undefined || /\b(?:lantai|tingkat|floors?|stor(?:e)?y)\b/i.test(m);
    const bareArea = /(\d+(?:[.,]\d+)?)\s*(?:m2|m²|meter persegi|square met(?:er|re)s?|sqm)\b/gi;
    for (const match of m.matchAll(bareArea)) {
      const areaM2 = decimal(match[1]!);
      if (areaM2 < 10 || areaM2 > 100_000) continue;
      const clause = (
        m
          .slice(0, match.index)
          .split(/[,;\n]|\.\s/)
          .at(-1) ?? ''
      ).trim();
      const last = [...clause.matchAll(owner)].at(-1);
      if (last?.[2] !== undefined) continue;
      const key =
        last?.[1] !== undefined
          ? 'landAreaM2'
          : perFloorArea(clause, m.slice(match.index + match[0].length))
            ? 'floorAreaM2'
            : 'areaM2';
      if (
        out[key] === undefined &&
        out[key === 'areaM2' ? 'floorAreaM2' : key] === undefined &&
        (key === 'landAreaM2' || (aboutBuilding && out['lengthM'] === undefined))
      ) {
        out[key] = areaM2;
      }
    }
    return Object.keys(out).length > 0 ? (out as Dimensions) : undefined;
  },
  type: (m: string): NonNullable<Extraction['building']>['type'] => {
    if (
      /\b(kos|kost|kos-kosan|boarding house|dorm(?:itory)?|hostel|hotel|penginapan|losmen|guest ?house)\b/i.test(
        m,
      )
    )
      return 'boarding_house';
    if (/\b(pabrik|industri|gudang|factory|plant|industrial|warehouse)\b/i.test(m))
      return 'industrial';
    // Masjid dan musala: kelompok hitung tempat ibadah (wudhu serentak, toilet umum).
    if (/\b(masjid|mesjid|mushol+a|musholla|musala|surau|langgar|mosque)\b/i.test(m))
      return 'place_of_worship';
    // Sekolah dan klinik: toilet umum tanpa wudhu (pemilik 2026-10-12).
    if (/\b(sekolah|madrasah|pesantren|klinik|puskesmas|school|clinic)\b/i.test(m))
      return 'public_building';
    if (
      /\b(ruko|toko|kantor|perkantoran|kafe|cafe|resto|shophouse|shop|store|office|restaurant|gereja|vihara|pura|church|temple)\b/i.test(
        m,
      )
    )
      return 'light_commercial';
    // "rumah sakit", "rumah makan", "rumah pompa" bukan rumah tinggal.
    if (
      /\b(rumah(?!\s*(?:sakit|ibadah|makan|potong|kaca|pompa|walet))|hunian|house|home|villa|residence|apartment)\b/i.test(
        m,
      )
    )
      return 'residential';
    return undefined;
  },
};

/**
 * Pagar grounding untuk JUMLAH dan JENIS bangunan — ditambah setelah produksi 2026-10-06:
 * dari "mau tanya soal pipa" qwen2.5 7B menulis rumah 2 lantai, 3 kamar mandi, 2 wastafel,
 * 1 dapur (menyalin contoh di prompt), dan semuanya masuk state sebagai VERIFIED. Angka
 * hanya dipercaya bila angkanya sendiri ada di pesan (digit atau kata bilangan); `0` hanya
 * bila pesannya memuat peniadaan; jenis bangunan hanya bila kata bendanya ada.
 */
const NUMBER_WORDS: Readonly<Record<number, string>> = {
  1: 'satu|sebuah|one|a single',
  2: 'dua|two',
  3: 'tiga|three',
  4: 'empat|four',
  5: 'lima|five',
  6: 'enam|six',
  7: 'tujuh|seven',
  8: 'delapan|eight',
  9: 'sembilan|nine',
  10: 'sepuluh|ten',
  11: 'sebelas|eleven',
  12: 'dua belas|twelve',
};

/** Kata benda yang harus berdekatan dengan angkanya — "2 lantai", "lantai dua", "selantai", "2 floors". */
/**
 * Sebutan keran wudhu — kata benda alat, field sendiri (bukan wastafel) sejak kelompok tempat ibadah
 * (2026-10-12). Kamus kata benda, bukan pola pertanyaan pengguna.
 */
const WUDHU = 'keran wudhu|kran wudhu|keran wudu|kran wudu|ablution taps?|wudu taps?|wudhu taps?';
/** Keran tanpa keterangan. Di kalimat wudhu ia keran wudhu; di luar itu titik air biasa. */
const TAP = 'keran|kran|outlets?|taps?|faucets?';
/** Tempat wudhu = satu deret keran dengan satu pembuangan (pemilik 2026-10-12). */
const WUDHU_AREA = 'tempat wudhu|tempat wudu|area wudhu|area wudu|ablution areas?';
const URINAL = 'urinoir|urinoar|urinal|urinals|peturasan';
/**
 * Keran di luar bangunan dan keran tambahan di lantai atas (P33-04). Keduanya keran yang
 * TERSURAT letaknya — keran telanjang tetap titik air biasa.
 */
const OUTDOOR_TAP =
  'keran (?:di )?luar|kran (?:di )?luar|keran taman|kran taman|keran halaman|kran halaman|keran kebun|kran kebun|outdoor taps?|garden taps?|outside taps?|hose ?bibbs?|yard taps?';
const UPPER_TAP =
  'keran (?:di )?(?:lantai )?atas|kran (?:di )?(?:lantai )?atas|keran lantai (?:2|dua|3|tiga)|kran lantai (?:2|dua|3|tiga)|upstairs taps?|upper[- ]floor taps?';
/**
 * Alat yang punya beban sendiri di dua jalur sekaligus (smoke test 13 Nov 2026, temuan 9): mesin
 * cuci menarik air bersih dan membuang lewat standpipe, water heater menarik air bersih.
 */
const WASHER = 'mesin cuci|washing machines?|clothes washers?';
/** Dapur, termasuk yang disebut lewat bak cucinya ("1 tempat cuci piring", produksi 2026-12-09). */
const KITCHEN = 'dapur|kitchens?|pantry|tempat cuci piring';
const WATER_HEATER = 'water heaters?|pemanas air';
/**
 * Floor drain yang disebut LETAKNYA di luar kamar mandi. Floor drain kamar mandi sudah terhitung
 * bersama kamar mandinya, jadi "floor drain" telanjang tidak dibaca di sini — fieldnya tetap bisa
 * diisi di panel.
 */
const BALCONY_DRAIN =
  'floor drain (?:di )?balkon|floor drain (?:di )?ruang cuci|afur balkon|balcony floor drains?|balcony drains?';
/**
 * Kata benda alat yang bisa dihitung — pagar untuk arah "kata benda lalu angka": angka yang
 * ternyata milik kata benda SESUDAHNYA bukan jumlah kata benda sebelumnya. "tempat wudhunya 20
 * kran" berarti 20 keran di tempat wudhu, bukan 20 tempat wudhu (produksi 2026-10-27).
 */
const COUNTED_NOUNS = `kamar mandi|toilets?|bathrooms?|restrooms?|wastafel|bak cuci|basins?|sinks?|dapur|kitchens?|titik(?: air)?|${TAP}|${WUDHU}|${WUDHU_AREA}|${URINAL}`;

export const COUNT_NOUNS: Readonly<Record<string, string>> = {
  'building.floors': 'lantai|lt|tingkat|floors?|stor(?:e)?ys?|stories|levels?',
  'fixtures.bathrooms': 'kamar mandi|km|toilet|wc|bathrooms?|toilets?|restrooms?',
  'fixtures.basins': 'wastafel|washtafel|westafel|basins?|bak cuci|sinks?|washbasins?',
  'fixtures.wudhuTaps': WUDHU,
  'fixtures.wudhuAreas': WUDHU_AREA,
  'fixtures.urinals': URINAL,
  'fixtures.outdoorTaps': OUTDOOR_TAP,
  'fixtures.upperFloorTaps': UPPER_TAP,
  'fixtures.washingMachines': WASHER,
  'fixtures.waterHeaters': WATER_HEATER,
  'fixtures.balconyFloorDrains': BALCONY_DRAIN,
  'fixtures.kitchens': KITCHEN,
  'fixtures.outletCount': 'titik|outlet|keran|kran|outlets?|taps?|faucets?|points?',
  'water.existingOutlets': 'titik|outlet|keran|kran|outlets?|taps?|faucets?|points?',
};

/**
 * Kata benda yang harus ada di pesan supaya sebuah nilai dianggap tersurat (`confirmCount`). Di
 * kalimat yang memang bicara wudhu, keran telanjang ikut menanggung jumlah keran wudhu: "tempat
 * wudhunya 20 kran" tidak menyebut "keran wudhu" sama sekali (produksi 2026-10-27).
 */
function countNounFor(path: string, message: string): string | undefined {
  const noun = COUNT_NOUNS[path];
  if (noun === undefined) return undefined;
  return path === 'fixtures.wudhuTaps' && mentionsWudhu(message) ? `${noun}|${TAP}` : noun;
}

const NEGATION =
  'tidak ada|tanpa|nggak ada|gak ada|ga ada|tidak punya|belum ada|tidak pakai|no|without|none|zero';
// Paling banyak dua kata di antaranya ("3 buah kamar mandi"); tanda hubung dihitung spasi
// ("2-storey", "two-storey"). Titik dua dan sama dengan juga pemisah ("dapur: 1", 2026-10-09).
const GAP = '[\\s:=-]*(?:[a-z]+[\\s:=-]+){0,2}';

/**
 * Angka yang membawa satuan adalah UKURAN, bukan jumlah. "1 kamar mandi … jarak toren ke kamar
 * mandi 6 meter" tercatat 7 kamar mandi di produksi 2026-12-09: enam meternya dibaca enam kamar
 * mandi, lalu dijumlahkan dengan yang satu sebagai "jumlah yang dibagi per posisi".
 */
const NOT_A_MEASURE = String.raw`(?!\s*(?:(?:m|meters?|metres?|cm|mm|inch|inchi|inci|dim|liters?|litres?|ltr|kubik|m2|m3)\b|x\s*\d|["×%²³°]))`;

/**
 * Apakah pesan menyebut `n` buah `noun` — digit atau kata bilangan, sebelum atau sesudah kata
 * bendanya, atau awalan "se-" ("sekamar mandi"). `0` hanya bila ada peniadaan di dekat kata benda.
 * Angka yang jauh dari kata bendanya tidak dihitung: "rumah 2 lantai" bukan bukti untuk 2 wastafel.
 */
export function mentionsCount(message: string, n: number, noun: string): boolean {
  const text = message.toLowerCase();
  if (n === 0) return new RegExp(`\\b(?:${NEGATION})${GAP}(?:${noun})\\b`).test(text);
  const words = NUMBER_WORDS[n];
  const digits = `(?<![\\d.,])${n}(?![\\d.,]*\\d)${NOT_A_MEASURE}`;
  const num = words === undefined ? digits : `(?:${digits}|\\b(?:${words})\\b)`;
  if (new RegExp(`${num}${GAP}(?:${noun})\\b`).test(text)) return true;
  if (new RegExp(`\\b(?:${noun})${GAP}${num}`).test(text)) return true;
  // "sekamar mandi" / "a bathroom" / "one bathroom" = 1.
  return (
    n === 1 &&
    (new RegExp(`\\bse(?:${noun})\\b`).test(text) ||
      // Batas kata di belakang "a"/"an" wajib: tanpa itu "ada dapur" terbaca "a … dapur" = 1.
      new RegExp(`\\b(?:a|an)\\b${GAP}(?:${noun})\\b`).test(text))
  );
}

/**
 * Satuan "per lantai" pada jumlah alat: "6 kamar mandi per lantai" di gedung 3 lantai berarti 18,
 * bukan 6. Pembacaan model sudah boleh mengalikannya (`confirmCount`), tetapi untuk pesan rumah
 * dan bangunan model dilewati — dan parser teks membaca 6 saja, sehingga pipanya dihitung untuk
 * sepertiga beban (produksi 2026-10-26).
 */
const PER_FLOOR =
  'per\\s*lantai|/\\s*lantai|tiap\\s*lantai|setiap\\s*lantai|masing-masing\\s*lantai|per\\s*floor|each\\s*floor|every\\s*floor';

/**
 * Pesannya berlaku untuk TIAP lantai. Satu kata tempat boleh menyela — "di masing teras lantai",
 * "tiap balkon lantai" (chat pelanggan 2026-12-09).
 */
export function saysPerFloor(message: string): boolean {
  return new RegExp(
    `${PER_FLOOR}|\\b(?:tiap|setiap|masing-masing|masing|each|every)\\s+(?:[a-z]+\\s+)?(?:lantai|floor)\\b`,
    'i',
  ).test(message);
}

/** Keran yang disebut dengan angkanya: "tambah 2 keran" → 2; tanpa angka, `undefined`. */
export function tapsMentioned(message: string): number | undefined {
  if (!new RegExp(`\\b(?:${TAP})\\b`, 'i').test(message)) return undefined;
  const counted = new RegExp(`(\\d{1,2})\\s*(?:buah\\s+)?(?:${TAP})\\b`, 'i').exec(message);
  return counted ? Number(counted[1]) : 1;
}
// Penanda per-lantai boleh berdiri SEBELUM kata bendanya dengan angkanya di antara ("tiap lantai
// ada 2 kamar mandi"), jadi celahnya juga menerima angka.
const GAP_WITH_NUMBERS = '[\\s:=-]*(?:[a-z0-9]+[\\s:=-]+){0,3}';

/**
 * Satu lantai yang DISEBUT namanya, dengan penanda letak: "yang lantai 2 ada 2 kamar mandi",
 * "di lantai 3 ada 1 dapur", "on the second floor". Penandanya wajib — tanpa itu "rumah 2 lantai 3
 * kamar mandi" akan terbaca sebagai keterangan per lantai, dan kamar mandinya hilang.
 */
const ONE_FLOOR = [
  '(?:yang|di|pada|untuk|khusus|buat)' + String.raw`\s+lantai\s*\d{1,2}\b`,
  String.raw`lantai\s*\d{1,2}\s*(?:-?nya)?\s*(?:ada|punya|terdapat|berisi)\b`,
  String.raw`on\s+(?:the\s+)?(?:\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|ground|top|upper)\s+floor\b`,
  String.raw`floor\s*\d{1,2}\s+has\b`,
].join('|');

/** Pesan ini menerangkan SATU lantai, bukan seluruh bangunan dan bukan "per lantai". */
export function mentionsOneFloor(message: string, noun: string): boolean {
  const text = message.toLowerCase();
  if (mentionsPerFloor(message, noun)) return false;
  if (!new RegExp(ONE_FLOOR, 'i').test(text)) return false;
  // Dua lantai atau lebih yang disebut satu per satu ("lantai 1 ada 1 kamar mandi, lantai 2 ada
  // 2") adalah rincian SELURUH bangunan: jumlahnya dijumlahkan, bukan dibandingkan dengan total.
  if (floorsNamed(text).size > 1) return false;
  return new RegExp(String.raw`\b(?:${noun})\b`, 'i').test(text);
}

/** Nomor lantai yang disebut namanya di dalam pesan. */
function floorsNamed(text: string): ReadonlySet<number> {
  const named = new Set<number>();
  for (const match of text.matchAll(/(?:lantai|floor)\s*(\d{1,2})\b/gi)) {
    named.add(Number(match[1]));
  }
  return named;
}

/**
 * Anggota daftar lain sesudah kata bendanya: ", 2 pantry, dan 1 area kebersihan". Penanda per
 * lantai di ujung daftar berlaku untuk seluruh daftar (produksi 2026-12-22: "6 toilet, 2 pantry,
 * dan 1 area kebersihan di setiap lantainya" dihitung 6 toilet untuk gedung 3 lantai). Titik dan
 * baris baru menutup daftarnya.
 */
const LIST_TAIL =
  '(?:\\s*(?:,|dan|and|serta|&)\\s*(?:dan\\s+|and\\s+)?\\d{1,3}\\s+(?:[a-z]+\\s*){1,3}?)*';

export function mentionsPerFloor(message: string, noun: string): boolean {
  const text = message.toLowerCase();
  return (
    new RegExp(`(?:${noun})\\b${LIST_TAIL}${GAP}(?:${PER_FLOOR})`).test(text) ||
    new RegExp(`(?:${PER_FLOOR})${GAP_WITH_NUMBERS}(?:${noun})\\b`).test(text)
  );
}

/** Jumlah tersurat dikali lantai bila satuannya per lantai; tanpa penanda itu nilainya apa adanya. */
function timesFloors(
  message: string,
  noun: string,
  value: number | undefined,
  floors: number | undefined,
): number | undefined {
  if (value === undefined || floors === undefined || floors <= 1) return value;
  return mentionsPerFloor(message, noun) ? value * floors : value;
}

/** Berapa kali kata bendanya disebut di pesan, dengan atau tanpa angka. */
function nounMentions(message: string, noun: string): number {
  return (message.toLowerCase().match(new RegExp(`\\b(?:${noun})\\b`, 'g')) ?? []).length;
}

/**
 * Jumlah tiga angka: "hotel 120 kamar mandi" (P42-49). Sebelumnya hanya dua angka yang terbaca, dan
 * bangunannya diam-diam dihitung satu kamar mandi per lantai. Lebih ketat daripada angka kecil:
 * "km" di sini kilometer, dan sesudah kata bendanya angka itu harus menutup daftarnya — "kamar
 * mandi 100 juta" dan "toren 500 liter" bukan jumlah.
 */
function largeCountOf(nouns: string, message: string): number | undefined {
  const named = nouns
    .split('|')
    .filter((noun) => noun !== 'km')
    .join('|');
  return (
    intAfter(new RegExp(`(?<![\\d.,/])(\\d{3})\\s*(?:buah\\s+)?(?:${named})\\b`, 'i'), message) ??
    intAfter(
      new RegExp(
        `\\b(?:${named})(?:nya)?\\s*(?:ada|sebanyak|berjumlah|jadi|menjadi|:|=)?\\s*(\\d{3})(?:\\s*(?:buah|unit))?\\s*(?=$|[,;.\\n](?!\\d))`,
        'i',
      ),
      message,
    )
  );
}

/** Semua angka yang menempel pada kata benda itu, sesuai urutan munculnya. */
export function statedCounts(message: string, noun: string): number[] {
  const out: number[] = [];
  for (let n = 1; n <= 99; n++) {
    if (mentionsCount(message, n, noun)) out.push(n);
  }
  const large = largeCountOf(noun, message);
  if (large !== undefined) out.push(large);
  return out;
}

/** Setiap kemunculan angka `n` menempel persis sesudah kata benda jumlah yang lain. */
function ownedByOtherNounEverywhere(text: string, noun: string, n: number): boolean {
  const num = String.raw`(?<![\d.,])${n}(?![\d.,]*\d)`;
  const others = Object.values(COUNT_NOUNS).filter((other) => other !== noun);
  const places = [...text.matchAll(new RegExp(num, 'g'))];
  if (places.length === 0) return false;
  return places.every((place) => {
    const upTo = text.slice(0, (place.index ?? 0) + place[0].length);
    return others.some((other) =>
      new RegExp(String.raw`(?:${other})\s*(?:ke-?\s*)?${num}$`).test(upTo),
    );
  });
}

/**
 * Apakah angka `n` sebenarnya milik kata benda LAIN: "8 keran wudhu di 2 tempat wudhu" menyebut
 * 8 keran dan 2 tempat, bukan 10 keran. Angka yang menempel di depan kata bendanya sendiri selalu
 * miliknya.
 */
function belongsToOtherNoun(message: string, noun: string, n: number): boolean {
  const text = message.toLowerCase();
  const num = String.raw`(?<![\d.,])${n}(?![\d.,]*\d)`;
  if (new RegExp(String.raw`${num}${GAP}(?:${noun})\b`).test(text)) return false;
  // Angka yang menempel SESUDAH kata benda lain adalah letaknya, bukan jumlah: "1 kamar mandi di
  // lantai 2" menyebut satu kamar mandi di lantai kedua, bukan tiga kamar mandi (produksi
  // 2026-11-02: jumlah lantai rumahnya pun ikut naik). Hanya bila SETIAP kemunculan angkanya
  // begitu — di "atasnya 2 kamar mandi bawahnya 1, dapur 1" angka 1 yang terakhir milik dapur,
  // yang sebelumnya tetap milik kamar mandi.
  if (ownedByOtherNounEverywhere(text, noun, n)) return true;
  return Object.values(COUNT_NOUNS).some(
    (other) => other !== noun && new RegExp(String.raw`${num}${GAP}(?:${other})\b`).test(text),
  );
}

/** Kata yang membetulkan angka sebelumnya — di kalimat begitu dua angka bukan dua bagian. */
const CORRECTION =
  /\bbukan\b|\bmaksud(?:nya)?\b|\bralat\b|\bkoreksi\b|\bsalah\b|\bnot\b|\binstead\b/i;

/**
 * Jumlah yang DIBAGI per posisi dalam satu kalimat ("atasnya ada 2 kamar mandi bawahnya 1"):
 * totalnya adalah jumlah keduanya. Produksi 2026-10-26: pesan itu tercatat 2 kamar mandi dari 3,
 * diam-diam, karena angka tersurat yang pertama dipakai apa adanya dan field-nya lalu dianggap
 * terisi. Tidak dipakai bila kalimatnya memakai satuan "per lantai" (itu pengali, bukan pembagian)
 * atau membetulkan angka sebelumnya — di situ totalnya memang tidak terbaca dari kalimatnya.
 */
function splitCount(message: string, noun: string): number | undefined {
  if (message === '' || noun === '') return undefined;
  if (mentionsPerFloor(message, noun) || CORRECTION.test(message)) return undefined;
  const stated = statedCounts(message, noun).filter((n) => !belongsToOtherNoun(message, noun, n));
  if (stated.length < 2) return undefined;
  return stated.reduce((total, n) => total + n, 0);
}

/** Batas kewajaran jumlah alat dalam satu bangunan — di atas ini angka model tidak dipercaya. */
const PLAUSIBLE_COUNT_MAX = 200;

/**
 * Apakah jumlah dari model bisa DIPERTANGGUNGJAWABKAN oleh pesan ini (P27-02).
 *
 * Pagar lama hanya menerima angka yang tersurat persis ("3 kamar mandi"), lalu diam-diam memakai
 * angka lain yang kebetulan ada di teks. Laporan pemilik 2026-10-23: "user nanya bangun rumah
 * dengan spesifikasi beberapa udah disebutin, tp snouty malah menanyakan ulang". Memang:
 *
 *   "tiap lantai ada 2 kamar mandi" (2 lantai) → model 4, pagar memaksa 2 — salah, diam-diam.
 *   "lantai 1 ada 1 kamar mandi, lantai 2 ada 2 kamar mandi" → model 3, pagar memaksa 1.
 *   "ada dapur dan satu kamar mandi" → model 1 dapur, pagar membuangnya → dapur ditanya lagi.
 *
 * Yang diterima sekarang, semuanya masih berdasar isi pesan:
 *
 *   - angkanya tersurat di dekat kata bendanya (seperti dulu);
 *   - JUMLAH beberapa angka yang tersurat — kalimat yang membagi per lantai atau per ruang;
 *   - angka tersurat DIKALI jumlah lantai — "tiap lantai 2 kamar mandi";
 *   - kata bendanya disebut lebih sering daripada angkanya ditemukan — kalimatnya memang tidak
 *     terbaca parser teks, jadi bacaan model yang dipakai, asal tidak lebih kecil dari yang
 *     tersurat dan masih wajar.
 *
 * Tidak cocok satu pun → `undefined`: field tetap kosong dan DITANYAKAN sekali, bukan diisi angka
 * yang salah. Pesan yang tidak menyebut kata bendanya sama sekali tetap ditolak seperti dulu —
 * itu pagar halusinasinya.
 */
export function confirmCount(
  message: string,
  noun: string,
  value: number,
  floors?: number,
): number | undefined {
  if (message === '') return value;
  if (value === 0) return mentionsCount(message, 0, noun) ? 0 : undefined;
  const stated = statedCounts(message, noun);
  if (stated.includes(value)) return value;
  const sum = stated.reduce((total, n) => total + n, 0);
  if (stated.length > 1 && sum === value) return value;
  if (floors !== undefined && floors > 1 && stated.some((n) => n * floors === value)) return value;
  const mentions = nounMentions(message, noun);
  if (mentions > stated.length && value >= Math.max(1, sum) && value <= PLAUSIBLE_COUNT_MAX) {
    return value;
  }
  return undefined;
}

const TYPE_MARKERS: Readonly<
  Record<NonNullable<NonNullable<Extraction['building']>['type']>, RegExp>
> = {
  residential:
    /\b(rumah|hunian|villa|vila|perumahan|apartemen|apartement|cluster|rumah tinggal|house|home|residence|apartment|flat)\b/i,
  boarding_house:
    /\b(kos|kost|kos-kosan|kosan|asrama|kontrakan|mess|boarding house|dorm(?:itory)?|hostel|hotel|penginapan|losmen|guest ?house)\b/i,
  industrial: /\b(pabrik|industri|gudang|workshop|bengkel|factory|plant|industrial|warehouse)\b/i,
  light_commercial:
    /\b(ruko|toko|kantor|perkantoran|kafe|cafe|resto|restoran|warung|shophouse|shop|store|office|restaurant|gereja|vihara|pura|church|temple)\b/i,
  public_building: /\b(sekolah|madrasah|pesantren|klinik|puskesmas|school|clinic)\b/i,
  place_of_worship: /\b(masjid|mesjid|mushol+a|musholla|musala|surau|langgar|mosque)\b/i,
};

/** `0` bila pesan meniadakan kata benda itu ("tanpa dapur"); selain itu tidak ada tebakan. */
function negatedZero(message: string, noun: string): number | undefined {
  return mentionsCount(message, 0, noun) ? 0 : undefined;
}

/**
 * Jumlah benda yang tersurat, dua urutan: "2 kamar mandi" dan "kamar mandi 2" / "kamar mandinya 4"
 * (uji pemilik 2026-10-09: "ruko 2 lantai, kamar mandi 2" — kamar mandinya tidak tercatat, lalu
 * ditanya lagi). Angka yang diikuti ukuran atau "lantai" ("kamar mandi 2x3 meter", "kamar mandi
 * 2 lantai") bukan jumlah.
 */
function countOf(nouns: string, message: string, digits = 2): number | undefined {
  const large = largeCountOf(nouns, message);
  if (large !== undefined) return large;
  const before = intAfter(
    new RegExp(`\\b(\\d{1,${digits}})\\s*-?\\s*(?:${nouns})\\b`, 'i'),
    message,
  );
  if (before !== undefined) return before;
  return (
    intAfter(
      new RegExp(
        `\\b(?:${nouns})(?:nya)?\\s*(?:ada|sebanyak|berjumlah|jadi|menjadi|:|=)?\\s*(\\d{1,${digits}})\\b(?!\\s*(?:x|×|m\\b|meter|cm|mm|lantai|lt\\b|${COUNTED_NOUNS}|[.,]\\d))`,
        'i',
      ),
      message,
    ) ?? wordCountOf(nouns, message)
  );
}

/**
 * Jumlah yang disebut per JALUR dengan angka yang sama: "ke kamar mandi 6 meter dengan 2 keran,
 * dan ke depan 10 meter dengan 2 keran" adalah empat keran, tercatat dua di produksi 2026-12-09
 * — bagian pertama dipakai sebagai total. Pembaca jumlah yang lain mengumpulkan angka yang
 * BERBEDA, jadi dua kali "2 keran" terlihat seperti satu. Kalimat yang membetulkan angka atau
 * memakai satuan per lantai tidak dijumlah.
 */
function repeatedTotal(nouns: string, message: string): number | undefined {
  if (CORRECTION.test(message) || mentionsPerFloor(message, nouns)) return undefined;
  const counts = [
    ...message.matchAll(new RegExp(`(?<![\\d.,/])(\\d{1,3})\\s*(?:${nouns})\\b`, 'gi')),
  ].map((match) => Number(match[1]));
  if (counts.length < 2) return undefined;
  const total = counts.reduce((sum, n) => sum + n, 0);
  return total > 0 && total <= PLAUSIBLE_COUNT_MAX ? total : undefined;
}

/** Kosakata tiap alat yang letaknya bisa dirinci per lantai (`floorBreakdown`). */
const BREAKDOWN_NOUNS: Readonly<Record<FloorPlacementKind, string>> = {
  bathrooms: COUNT_NOUNS['fixtures.bathrooms']!,
  basins: COUNT_NOUNS['fixtures.basins']!,
  kitchens: KITCHEN,
  taps: 'keran|kran|taps?|faucets?',
  washingMachines: WASHER,
};
const BREAKDOWN_KINDS = Object.keys(BREAKDOWN_NOUNS) as FloorPlacementKind[];
/** Kata benda yang hanya menjadi patokan letak ("di samping kamar mandi") bukan alat yang disebut. */
const LANDMARK =
  'samping|sebelah|dekat|depan|belakang|luar|dalam|next to|beside|near|behind|outside|inside';

/**
 * Jumlah satu jenis alat di dalam satu potong kalimat: semua angka yang menempel dijumlahkan;
 * tanpa angka, alat yang disebut berarti satu — kecuali ia ditiadakan atau hanya patokan letak.
 */
function countInSegment(segment: string, kind: FloorPlacementKind): number {
  const nouns = BREAKDOWN_NOUNS[kind];
  if (kind === 'taps' && mentionsWudhu(segment)) return 0;
  if (mentionsCount(segment, 0, nouns)) return 0;
  const numbered = [
    ...segment.matchAll(
      new RegExp(`(?<![\\d.,/])(\\d{1,2})\\s*(?:buah\\s+)?(?:${nouns})\\b`, 'gi'),
    ),
  ].map((match) => Number(match[1]));
  if (numbered.length > 0) {
    return numbered.reduce((sum, n) => sum + n, largeCountOf(nouns, segment) ?? 0);
  }
  const counted = countOf(nouns, segment);
  if (counted !== undefined) return counted;
  const mentions = segment.match(new RegExp(`\\b(?:${nouns})(?:nya)?\\b`, 'gi'))?.length ?? 0;
  const landmarks =
    segment.match(new RegExp(`\\b(?:${LANDMARK})\\s+(?:${nouns})\\b`, 'gi'))?.length ?? 0;
  return mentions > landmarks ? 1 : 0;
}

/**
 * Rincian per lantai mengganti total yang dibaca dari kalimat utuh, dan menambahkan letaknya.
 * Jenis yang totalnya di rincian lebih KECIL daripada bacaan kalimat utuh dilewati: di "lantai 1
 * ada 1 kamar mandi, lantai 2 ada 2" angka kedua tidak membawa kata bendanya, dan bacaan kalimat
 * utuh (3) yang benar.
 */
function withFloorBreakdown(
  updates: FieldUpdate[],
  message: string,
  floorsStated: number | undefined,
): FieldUpdate[] {
  if (message === '') return updates;
  const breakdown = floorBreakdown(message, floorsStated, BREAKDOWN_KINDS, countInSegment);
  if (breakdown === undefined) return updates;
  const total = (list: readonly number[]) => list.reduce((sum, n) => sum + n, 0);
  const current = (path: FieldUpdate['path']) => updates.find((u) => u.path === path)?.value;
  const totals: Partial<Record<FieldUpdate['path'], number>> = {};
  const placement: Partial<Record<FloorPlacementKind, readonly number[]>> = {};
  const TOTAL_PATH = {
    bathrooms: 'fixtures.bathrooms',
    basins: 'fixtures.basins',
    kitchens: 'fixtures.kitchens',
    washingMachines: 'fixtures.washingMachines',
  } as const;
  for (const kind of BREAKDOWN_KINDS) {
    const perFloor = breakdown.placement[kind];
    if (perFloor === undefined) continue;
    if (kind === 'taps') {
      totals['fixtures.outdoorTaps'] = perFloor[0]!;
      totals['fixtures.upperFloorTaps'] = total(perFloor) - perFloor[0]!;
    } else {
      const whole = current(TOTAL_PATH[kind]);
      if (typeof whole === 'number' && whole > total(perFloor)) continue;
      totals[TOTAL_PATH[kind]] = total(perFloor);
    }
    placement[kind] = perFloor;
  }
  if (Object.keys(placement).length === 0) return updates;
  const replaced = new Set<string>(Object.keys(totals));
  // Keran yang disebut per lantai sudah tercatat dengan letaknya, bukan "jumlah titik air rumah".
  if (placement.taps !== undefined) replaced.add('fixtures.outletCount');
  const out = updates.filter((u) => !replaced.has(u.path));
  for (const [path, value] of Object.entries(totals)) {
    out.push({ path: path as FieldUpdate['path'], value, source: 'user_stated' });
  }
  if (!out.some((u) => u.path === 'building.floors')) {
    out.push({ path: 'building.floors', value: breakdown.floors, source: 'user_stated' });
  }
  out.push({ path: 'fixtures.floorPlacement', value: placement, source: 'user_stated' });
  return out;
}

/**
 * Alat yang disebut menempel pada satu lantai ("pindahkan dapur ke lantai 2", "yang lantai 2 ada 2
 * kamar mandi"). Keran tidak ikut: keran luar dan keran lantai atas membawa letaknya di namanya.
 */
export function fixturesOnNamedFloor(
  message: string,
  floors: number | undefined,
): readonly NamedFloorMention[] {
  const nouns = {
    bathrooms: BREAKDOWN_NOUNS.bathrooms,
    basins: BREAKDOWN_NOUNS.basins,
    kitchens: BREAKDOWN_NOUNS.kitchens,
    washingMachines: BREAKDOWN_NOUNS.washingMachines,
  };
  return locatedFixtures(message, floors, nouns);
}

/** Alat yang letaknya disebut dengan nomor lantai: "wc lantai dua", "keran di lantai 3". */
const FIXTURE_ON_FLOOR = new RegExp(
  String.raw`\b(${Object.values(BREAKDOWN_NOUNS).join('|')}|wc|kloset|shower)(?:nya)?\s+(?:di\s+)?(?:lantai|lt)\s*(?:\d{1,2}|${Object.values(NUMBER_WORDS).join('|')})\b`,
  'gi',
);

/**
 * Pesan tanpa letak alatnya. "ukuran pipa wc lantai dua berapa" menyebut wc yang mana, bukan
 * bangunan berlantai dua, jadi letak itu bukan bukti bahwa pesannya bercerita tentang bangunan.
 */
export function withoutFixtureFloors(message: string): string {
  return message.replace(FIXTURE_ON_FLOOR, '$1');
}

/** Lantai yang disebut sebagai letak, apa pun yang diletakkan di sana. */
export function floorNamedAsPlace(
  message: string,
  floors: number | undefined,
): { readonly level: number; readonly count: number } | undefined {
  return locatedFloor(message, floors);
}

/** Keran berletak: angkanya bila ditulis, satu bila hanya disebut. */
/** Tangki bawah dan toren atas — dua tangki yang volumenya punya artinya masing-masing. */
const GROUND_TANK = 'tandon bawah|tangki bawah|toren bawah|tandon tanam|ground tanks?';
const ROOF_TANK = 'toren atap|toren atas|tandon atas|tangki atas|roof tanks?|toren';

/**
 * Volume tangki yang tersurat ("toren 1000 liter", "tandon bawah 2 kubik") — parser nilai
 * bersatuan, bukan tebakan: angkanya harus berdekatan dengan nama tangkinya, di depan atau di
 * belakang. Kubik dan m³ dibaca 1000 liter.
 */
function litresFor(nouns: string, message: string): number | undefined {
  const VOL = String.raw`(\d+(?:[.,]\d+)?)\s*(liters?|litres?|ltr|l|kubik|m3|m³)\b`;
  const after = new RegExp(String.raw`\b(?:${nouns})\w*\b[^.;]{0,15}?${VOL}`, 'i').exec(message);
  const before = new RegExp(String.raw`${VOL}[^.;]{0,15}?\b(?:${nouns})\w*\b`, 'i').exec(message);
  const hit = after ?? before;
  if (hit === null) return undefined;
  const amount = Number(hit[1]!.replace(',', '.'));
  if (!Number.isFinite(amount)) return undefined;
  const litres = /kubik|m3|m³/i.test(hit[2]!) ? amount * 1000 : amount;
  return litres >= 100 && litres <= 100_000 ? Math.round(litres) : undefined;
}

function tapCount(nouns: string, message: string): number | undefined {
  const counted = countOf(nouns, message);
  if (counted !== undefined) return counted;
  // "tidak ada keran di luar" adalah peniadaan, bukan keberadaan: nolnya dibaca `negatedZero`.
  if (mentionsCount(message, 0, nouns)) return undefined;
  return new RegExp(String.raw`\b(?:${nouns})(?:nya)?\b`, 'i').test(message) ? 1 : undefined;
}

/** Kalimat ini bicara tentang wudhu (klitik "-nya" ikut, seperti pembaca nilai lainnya). */
function mentionsWudhu(message: string): boolean {
  return new RegExp(`\\b(?:${WUDHU}|${WUDHU_AREA})(?:nya)?\\b`, 'i').test(message);
}

/**
 * Jumlah yang ditulis dengan kata bilangan ("dua lantai", "kamar mandinya tiga") — parser nilai,
 * kata bilangannya harus menempel kata bendanya. Dulu hanya model yang membacanya, sehingga pesan
 * rumah tidak bisa melewati model (diet rumah, 2026-10-21). Bilangan besar diperiksa lebih dulu
 * supaya "dua belas" tidak terbaca "dua".
 */
function wordCountOf(nouns: string, message: string): number | undefined {
  for (let n = 12; n >= 1; n--) {
    const words = NUMBER_WORDS[n]!;
    const before = new RegExp(`\\b(?:${words})\\s+(?:buah\\s+)?(?:${nouns})(?:nya)?\\b`, 'i');
    const after = new RegExp(
      `\\b(?:${nouns})(?:nya)?\\s+(?:ada\\s+|sebanyak\\s+|berjumlah\\s+)?(?:${words})\\b(?!\\s*(?:belas|lantai|tingkat|x|×))`,
      'i',
    );
    if (before.test(message) || after.test(message)) return n;
  }
  return undefined;
}

function intAfter(pattern: RegExp, message: string): number | undefined {
  const match = pattern.exec(message);
  if (!match?.[1]) return undefined;
  const n = Number(match[1]);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

/**
 * Pesan menyebut toren tetapi tidak letaknya ("airnya dari sumur bor pakai toren"). Letak toren
 * menentukan tekanan, jadi ia ditanyakan, bukan ditebak — dan pertanyaannya yang diucapkan, bukan
 * "kebutuhan Anda tetap tercatat" (produksi 2026-11-02: jawaban pengguna seolah tidak terbaca).
 */
export function mentionsTankWithoutLocation(message: string): boolean {
  return (
    /\b(toren|tandon|tangki|tanks?)(?:nya)?\b/i.test(message) &&
    OBVIOUS.source(message) === undefined
  );
}

/** Jumlah yang dipertahankan karena pesannya hanya menerangkan satu lantai. */
export interface KeptTotal {
  readonly path: RequirementFieldPath;
  /** Jumlah yang sudah tercatat untuk seluruh bangunan. */
  readonly total: number;
  /** Jumlah yang disebut untuk lantai itu saja. */
  readonly perFloor: number;
}

/**
 * Keterangan SATU lantai tidak menurunkan total yang sudah tercatat (produksi 2026-11-03): rumah
 * 2 lantai dengan 3 kamar mandi lalu "yang lantai 2 ada 2 kamar mandi" menjadi 2 kamar mandi —
 * angka pengguna sendiri turun, tanpa sepatah kata pun. Yang disebut itu bagian dari totalnya,
 * bukan penggantinya; total hanya naik bila bagiannya lebih besar dari yang tercatat.
 */
export function perFloorKeepsTotal(
  state: RequirementState,
  updates: readonly FieldUpdate[],
  message: string,
): { readonly updates: readonly FieldUpdate[]; readonly kept: readonly KeptTotal[] } {
  const kept: KeptTotal[] = [];
  const out = updates.filter((update) => {
    const noun = COUNT_NOUNS[update.path];
    if (noun === undefined || typeof update.value !== 'number') return true;
    if (!mentionsOneFloor(message, noun)) return true;
    const recorded = readField(state, update.path as RequirementFieldPath).value;
    if (typeof recorded !== 'number' || recorded <= update.value) return true;
    kept.push({
      path: update.path as RequirementFieldPath,
      total: recorded,
      perFloor: update.value,
    });
    return false;
  });
  return { updates: out, kept };
}

/**
 * Sisi buangan yang disebut di tengah kasus air bersih MENAMBAH, bukan mengganti. "air kotor dan
 * air bekas dipisah" pada rumah yang air bersihnya sudah tercatat berarti keduanya dihitung —
 * tanpa ini pengguna kehilangan sisi yang sudah ia sebutkan tanpa pernah diberi tahu. Pesan
 * pembuka yang hanya menyebut buangan tetap kasus buangan.
 */
export function drainageJoinsCleanWater(
  state: RequirementState,
  updates: readonly FieldUpdate[],
): readonly FieldUpdate[] {
  const stated = updates.find((u) => u.path === 'water.installationType');
  if (stated?.value !== 'drainage') return updates;
  // Air bersih yang masih anggapan bawaan juga dipertahankan: rumah yang sudah dihitung air
  // bersihnya lalu diminta "tambahkan pipa pembuangan" kehilangan seluruh hitungan air bersihnya
  // (produksi 2026-12-09). Pesan pembuka yang hanya menyebut buangan belum punya anggapan itu.
  const recorded = state.water.installationType;
  if (recorded.value !== 'clean_water') return updates;
  return updates.map((u) => (u === stated ? { ...u, value: 'both' } : u));
}

export function extractionToUpdates(extraction: Extraction, typed = ''): FieldUpdate[] {
  // "rmh 3 lntai" dibaca sebagai "rumah 3 lantai": lihat `restoreClippedWords`.
  const message = separateTrailingCounts(
    spellOutKilometres(restoreClippedWords(typed)),
    Object.values(COUNT_NOUNS),
  );
  const updates: FieldUpdate[] = [];
  // Jumlah lantai dipakai memeriksa kalimat yang membagi per lantai ("tiap lantai 2 kamar mandi").
  const floorsStated = extraction.building?.floors ?? OBVIOUS.floors(message);
  const add = (path: FieldUpdate['path'], value: unknown): void => {
    if (value === undefined) return; // "tidak disebut di pesan ini"
    // Lantai dan ukuran ≤ 0 tidak ada artinya: ditolak, field-nya tetap ditanyakan (review putaran 3).
    if (path === 'building.floors' && typeof value === 'number' && value < 1) return;
    if (path === 'water.wellDepthM' && typeof value === 'number' && value < 0) return;
    const marker = GROUNDING[path];
    if (marker && message !== '' && !marker.test(message)) return; // tidak pernah diucapkan
    const noun = countNounFor(path, message);
    // Kalimat yang membagi jumlahnya per posisi ("atasnya ada 2 kamar mandi bawahnya 1")
    // tercatat sebagai totalnya, bukan bagian pertamanya. Titik air dikecualikan: di kalimat
    // renovasi angkanya milik titik LAMA dan titik TAMBAHAN, yang punya field sendiri.
    const split =
      noun !== undefined &&
      path.startsWith('fixtures.') &&
      path !== 'fixtures.outletCount' &&
      typeof value === 'number'
        ? splitCount(message, noun)
        : undefined;
    const recorded = split ?? value;
    if (message !== '' && noun !== undefined && typeof recorded === 'number') {
      // Jumlah lantai sendiri tidak boleh "dikalikan lantai" — ia yang jadi pengalinya.
      const floors = path === 'building.floors' ? undefined : floorsStated;
      if (confirmCount(message, noun, recorded, floors) === undefined) return;
    }
    if (message !== '' && path === 'building.type' && typeof value === 'string') {
      const typeMarker = TYPE_MARKERS[value as keyof typeof TYPE_MARKERS];
      if (typeMarker !== undefined && !typeMarker.test(message)) return; // bangunan tak disebut
    }
    updates.push({ path, value: recorded, source: 'user_stated' });
  };

  // Jenis yang tersurat di pesan menang atas tebakan model (model bisa memakai kelas lama, mis.
  // sekolah → komersial ringan, yang lalu ditolak penanda dan jenisnya hilang).
  add('building.type', OBVIOUS.type(message) ?? extraction.building?.type);
  // Angka model dipakai bila pesan bisa mempertanggungjawabkannya (`confirmCount`); selain itu
  // angka dari teks (bila ada). "rumah 2 lantai" + model `floors: 3` → 2, bukan 3, bukan kosong.
  const counted = (path: string, model: number | undefined, obvious: number | undefined) =>
    model !== undefined &&
    confirmCount(
      message,
      countNounFor(path, message) ?? '',
      model,
      path === 'building.floors' ? undefined : floorsStated,
    ) !== undefined
      ? model
      : obvious;

  add(
    'building.floors',
    counted('building.floors', extraction.building?.floors, OBVIOUS.floors(message)),
  );
  // Tinggi lantai tersurat dari teks lebih dulu — termasuk nilai di luar 2–10 m, yang skema model
  // buang diam-diam; kelengkapan menahannya dan menanyakannya balik (TC-H-02).
  add('building.floorHeightM', OBVIOUS.floorHeight(message) ?? extraction.building?.floorHeightM);
  // Ukuran rumah dari teks lebih dulu (nilai tersurat); panjang jalur dari model hanya bila
  // ukuran rumah tidak disebut. Keduanya disimpan bersama bila keduanya ada.
  const plan = OBVIOUS.plan(message);
  const renovation = obviousRenovation(message);
  // Satu panjang tidak bisa menjadi dua hal (smoke test 13 Nov 2026, temuan 14): "ganti pipa
  // sepanjang 3 meter" tercatat sebagai panjang yang diganti DAN panjang jalur utama rumah
  // sekaligus — dan 3 m jalur utama untuk sebuah rumah adalah angka yang mustahil. Panjang yang
  // sudah terbaca sebagai panjang yang diganti bukan panjang jalur.
  const replacementLengthM = extraction.water?.replacementLengthM ?? renovation.replacementLengthM;
  const statedRun = extraction.building?.mainRunMeters ?? OBVIOUS.mainRun(message);
  const run = statedRun === replacementLengthM ? undefined : statedRun;
  if (plan !== undefined) {
    updates.push({
      path: 'building.dimensions',
      value:
        run !== undefined && GROUNDING['building.dimensions']!.test(message)
          ? { ...plan, mainRunMeters: run }
          : plan,
      source: 'user_stated',
    });
  } else if (run !== undefined) {
    add('building.dimensions', { mainRunMeters: run });
  }

  // Hasil kali unit × kamar mandi tidak tertulis di pesan, jadi pemeriksa "angkanya tersurat"
  // akan membuangnya; kedua faktornya sendiri tersurat.
  const perUnit = OBVIOUS.bathroomsPerUnit(message);
  if (perUnit !== undefined) {
    updates.push({ path: 'fixtures.bathrooms', value: perUnit, source: 'user_stated' });
  }
  const statedBathrooms = () =>
    counted(
      'fixtures.bathrooms',
      extraction.fixtures?.bathrooms,
      timesFloors(
        message,
        COUNT_NOUNS['fixtures.bathrooms']!,
        OBVIOUS.bathrooms(message),
        floorsStated,
      ) ?? OBVIOUS.roomBathrooms(message, floorsStated),
    );
  if (perUnit === undefined) add('fixtures.bathrooms', statedBathrooms());
  // Kamar sewa hanya dicatat untuk bangunan yang memang punya kamar sewa: "rumah 3 kamar tidur"
  // tidak memunculkan pertanyaan kamar mandi per kamar.
  // Produksi 2026-11-03: "lantai 1 buat jualan, lantai 2 sama 3 kosan 6 kamar" di ruko 3 lantai
  // tidak mencatat apa pun — enam kamarnya hilang karena jenis bangunan yang tercatat komersial
  // ringan dan kalimatnya tidak menulis "kamar kos" persis. Kosakata kos yang tersurat sudah cukup:
  // bangunannya tetap seperti yang tercatat, kamarnya yang dibaca.
  const rental =
    (OBVIOUS.type(message) ?? extraction.building?.type) === 'boarding_house' ||
    /kamar (?:kos|sewa)/i.test(message) ||
    RENTAL_WORD.test(message);
  if (rental) add('building.rooms', OBVIOUS.rooms(message));
  add('fixtures.bathroomsPerRoom', OBVIOUS.bathroomsPerRoom(message));
  // Peniadaan tersurat ("tidak ada dapur") yang dilewatkan model → 0 dari teks (produksi
  // 2026-10-07: model menghilangkan `kitchens` sama sekali, lalu sistem bertanya soal dapur).
  add(
    'fixtures.basins',
    counted(
      'fixtures.basins',
      extraction.fixtures?.basins,
      timesFloors(
        message,
        COUNT_NOUNS['fixtures.basins']!,
        OBVIOUS.basins(message),
        floorsStated,
      ) ?? negatedZero(message, COUNT_NOUNS['fixtures.basins']!),
    ),
  );
  // Keran wudhu tercatat sendiri — dihitung serentak oleh kelompok tempat ibadah.
  add(
    'fixtures.wudhuTaps',
    OBVIOUS.wudhuTaps(message) ?? negatedZero(message, COUNT_NOUNS['fixtures.wudhuTaps']!),
  );
  add('fixtures.wudhuAreas', OBVIOUS.wudhuAreas(message));
  add(
    'fixtures.urinals',
    timesFloors(
      message,
      COUNT_NOUNS['fixtures.urinals']!,
      OBVIOUS.urinals(message),
      floorsStated,
    ) ?? negatedZero(message, COUNT_NOUNS['fixtures.urinals']!),
  );
  add(
    'fixtures.kitchens',
    counted(
      'fixtures.kitchens',
      extraction.fixtures?.kitchens,
      timesFloors(
        message,
        COUNT_NOUNS['fixtures.kitchens']!,
        OBVIOUS.kitchens(message),
        floorsStated,
      ) ?? negatedZero(message, COUNT_NOUNS['fixtures.kitchens']!),
    ),
  );
  // Keran yang letaknya tersurat (P33-04): keran taman dan keran lantai atas punya fieldnya
  // sendiri karena letaknya menentukan lantai dan jalurnya.
  const outdoorTaps =
    OBVIOUS.outdoorTaps(message) ?? negatedZero(message, COUNT_NOUNS['fixtures.outdoorTaps']!);
  const upperFloorTaps =
    OBVIOUS.upperFloorTaps(message) ??
    negatedZero(message, COUNT_NOUNS['fixtures.upperFloorTaps']!);
  add('fixtures.outdoorTaps', outdoorTaps);
  add('fixtures.upperFloorTaps', upperFloorTaps);
  // PDAM → tandon bawah → pompa transfer → toren atap (temuan 9): susunan yang dulu tidak bisa
  // dinyatakan sama sekali. Pembagiannya tetap gravitasi dari toren atap; ketiga nilai ini yang
  // menambahkan tandon bawah dan pompa di antaranya.
  // Dua asal air sekaligus: susunan suplainya belum dinyatakan, jadi bacaan model pun tidak
  // dipakai untuk sumber dan pompanya — keduanya ditanyakan.
  const originOpen = namesCompetingOrigins(message);
  add(
    'water.transferPump',
    originOpen ? undefined : (extraction.water?.transferPump ?? OBVIOUS.transferPump(message)),
  );
  add('water.groundTankL', extraction.water?.groundTankL ?? OBVIOUS.groundTankL(message));
  add('water.roofTankL', extraction.water?.roofTankL ?? OBVIOUS.roofTankL(message));
  // Tujuan air bekas (temuan 10): yang tersurat menang atas tebakan model, seperti letak toren.
  add(
    'water.greyWaterDestination',
    OBVIOUS.greyWaterDestination(message) ?? extraction.water?.greyWaterDestination,
  );
  // Mesin cuci, water heater, floor drain balkon (temuan 9): alat yang disebut tidak boleh hilang
  // dari kebutuhan — mesin cuci dan floor drain membawa beban air bekasnya sendiri.
  add(
    'fixtures.washingMachines',
    extraction.fixtures?.washingMachines ??
      OBVIOUS.washingMachines(message) ??
      negatedZero(message, COUNT_NOUNS['fixtures.washingMachines']!),
  );
  add(
    'fixtures.waterHeaters',
    extraction.fixtures?.waterHeaters ??
      OBVIOUS.waterHeaters(message) ??
      negatedZero(message, COUNT_NOUNS['fixtures.waterHeaters']!),
  );
  add(
    'fixtures.balconyFloorDrains',
    extraction.fixtures?.balconyFloorDrains ??
      OBVIOUS.balconyFloorDrains(message) ??
      negatedZero(message, COUNT_NOUNS['fixtures.balconyFloorDrains']!),
  );
  // "sudah ada 4 titik air" adalah titik air LAMA (P23-05): angka yang sama tidak boleh menjadi
  // jumlah titik air baru (`renovation` dibaca di atas).
  // "tambah 2 titik air" juga bukan jumlah titik air rumah: ia beban baru perluasan (P25-06).
  const added = addedOutletsOf(message);
  // Keran yang sudah tercatat sebagai keran taman atau keran lantai atas bukan jumlah titik air
  // rumah: "2 keran taman di luar" berarti dua keran itu, bukan rumah dengan dua titik air.
  const placedTaps = outdoorTaps !== undefined || upperFloorTaps !== undefined;
  // Di kalimat renovasi dua angka titik air adalah titik LAMA dan titik TAMBAHAN — bukan dua
  // jalur yang dijumlahkan.
  const perRun =
    renovation.existingOutlets === undefined && added === undefined
      ? OBVIOUS.outletsPerRun(message)
      : undefined;
  const outlets = placedTaps
    ? undefined
    : (perRun ?? extraction.fixtures?.outletCount ?? OBVIOUS.outlets(message));
  add(
    'fixtures.outletCount',
    (renovation.existingOutlets !== undefined && outlets === renovation.existingOutlets) ||
      (added !== undefined && outlets === added)
      ? undefined
      : outlets,
  );

  // Toren disebut tanpa letaknya ("mau pasang 2 toren", produksi 2026-10-07): model menebak
  // `ground_tank` dan lolos. Letak toren adalah pertanyaan yang pantas ditanyakan, bukan ditebak —
  // nilai model dibuang, sumber air masuk klarifikasi.
  const tankWithoutLocation = mentionsTankWithoutLocation(message);
  add(
    'water.source',
    OBVIOUS.source(message) ??
      (tankWithoutLocation || originOpen ? undefined : extraction.water?.source) ??
      OBVIOUS.pumpSource(message),
  );
  // Air bersih adalah anggapan bawaan: hanya sisi buangan yang perlu disebut supaya ada. Karena itu
  // sisi buangan yang tersurat menang atas tebakan model, sama seperti letak toren.
  const statedInstallation = OBVIOUS.installationType(message);
  add(
    'water.installationType',
    statedInstallation === 'drainage' || statedInstallation === 'both'
      ? statedInstallation
      : (extraction.water?.installationType ?? statedInstallation),
  );
  add(
    'water.boosterPump',
    originOpen ? undefined : (extraction.water?.boosterPump ?? OBVIOUS.boosterPump(message)),
  );
  add('water.wellDepthM', extraction.water?.wellDepthM ?? OBVIOUS.wellDepth(message));
  add('water.replaceExisting', extraction.water?.replaceExisting);
  // Renovasi (P23-03): ukuran pipa lama dinormalkan ke label kanonik; label yang tidak terbaca
  // dibuang, bukan disimpan sebagai teks bebas.
  // Model yang melewatkannya tidak membuat renovasi hilang: kosakata yang tersurat dibaca kode
  // (pola OBVIOUS); jenis yang tersurat di kalimat menang atas tebakan model yang lebih samar.
  add(
    'water.workType',
    renovation.workType !== undefined && renovation.workType !== 'renovation'
      ? renovation.workType
      : (extraction.water?.workType ?? renovation.workType),
  );
  add(
    'water.existingMainSize',
    canonicalSize(extraction.water?.existingMainSize) ?? renovation.existingMainSize,
  );
  add(
    'water.existingPipeMaterial',
    extraction.water?.existingPipeMaterial ?? renovation.existingPipeMaterial,
  );
  add('water.existingOutlets', extraction.water?.existingOutlets ?? renovation.existingOutlets);
  add('water.addedOutlets', added);
  add(
    'water.replacementLengthM',
    extraction.water?.replacementLengthM ?? renovation.replacementLengthM,
  );
  add('water.replacedLine', extraction.water?.replacedLine);

  return withFloorBreakdown(updates, message, floorsStated);
}
