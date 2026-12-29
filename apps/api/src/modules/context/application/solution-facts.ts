/**
 * DATA solusi aktif untuk penulis balasan (P22-04): ukuran pipa, kebutuhan pompa, pilihan tinggi
 * toren, dan ringkasan BOQ — semuanya angka hasil engine yang tersimpan di rekomendasi. Model
 * merangkai kalimat; `ReplyWriter` menolak angka yang tidak ada di sini.
 */
import type { Locale, Recommendation, SolutionNeed, TankStandView } from '@snouty/shared-types';
import type { ActiveSolution } from '../domain/active-solution.port.js';

export function solutionFacts(solution: ActiveSolution | null | undefined, locale: Locale): string {
  if (!solution) return '';
  const en = locale === 'en';
  const r = solution.recommendation;
  const num = (n: number) => n.toLocaleString(en ? 'en-US' : 'id-ID', { maximumFractionDigits: 2 });
  const lines: string[] = [];
  lines.push(en ? 'SOLUTION ALREADY CALCULATED:' : 'SOLUSI YANG SUDAH DIHITUNG:');
  if (solution.stale) {
    lines.push(
      en
        ? '- The requirement changed after this calculation; the user should press Compose recommendation again for current figures.'
        : '- Kebutuhan sudah berubah setelah hitungan ini; untuk angka terbaru pengguna perlu menekan Susun rekomendasi lagi.',
    );
  }
  lines.push(`- ${r.headline}`);
  for (const line of r.systemLines) {
    lines.push(`- ${line.name} (${line.path}): ${line.size}`);
  }
  for (const need of r.needs ?? []) lines.push(...needLines(need, locale, num));
  if (r.tankStand) lines.push(...tankStandLines(r.tankStand, locale, num));
  const boq = r.bom.filter((b) => b.quantity > 0);
  if (boq.length > 0) {
    lines.push(en ? 'MATERIAL LIST (BOQ):' : 'DAFTAR MATERIAL (BOQ):');
    for (const b of boq) {
      lines.push(`- ${b.purpose ?? b.item} ${b.size}: ${num(b.quantity)} ${b.unit}`);
    }
  }
  return lines.join('\n');
}

function needLines(need: SolutionNeed, locale: Locale, num: (n: number) => string): string[] {
  const en = locale === 'en';
  switch (need.kind) {
    case 'booster_pump':
      return [
        en
          ? `- Booster pump needed: only ${need.residualBar === undefined ? '?' : num(need.residualBar)} bar at the highest outlet without it${need.minimumStandM === undefined ? '' : `; or raise the tank stand to ${num(need.minimumStandM)} m above the roof`}.`
          : `- Perlu pompa pendorong: tanpa pompa hanya ${need.residualBar === undefined ? '?' : num(need.residualBar)} bar di titik air tertinggi${need.minimumStandM === undefined ? '' : `; atau dudukan toren dinaikkan ke ${num(need.minimumStandM)} m di atas atap`}.`,
      ];
    case 'drainage':
      return [
        en
          ? `- Drainage: soil ${need.soilSize ?? '?'}, waste ${need.wasteSize ?? '?'}, vents ${need.soilVentSize ?? '?'} / ${need.wasteVentSize ?? '?'}.`
          : `- Pembuangan: air kotor ${need.soilSize ?? '?'}, air bekas ${need.wasteSize ?? '?'}, ventilasi ${need.soilVentSize ?? '?'} / ${need.wasteVentSize ?? '?'}.`,
      ];
    case 'well_pump':
      return need.wellDepthM === undefined
        ? []
        : [
            en
              ? `- Well water level ${num(need.wellDepthM)} m${need.deepWell ? ' (beyond a surface pump: jet or submersible pump)' : ''}.`
              : `- Muka air sumur ${num(need.wellDepthM)} m${need.deepWell ? ' (di luar batas pompa sedot biasa: pompa jet atau submersible)' : ''}.`,
          ];
    default:
      return [];
  }
}

function tankStandLines(view: TankStandView, locale: Locale, num: (n: number) => string): string[] {
  const en = locale === 'en';
  const label = (o: TankStandView['options'][number]) =>
    o.kind === 'roof_slab'
      ? en
        ? 'on the roof slab'
        : 'di dak atap'
      : en
        ? `${num(o.supportHeightM)} m tank tower`
        : `tiang toren ${num(o.supportHeightM)} m`;
  const status = (o: TankStandView['options'][number]) =>
    o.comfortable
      ? en
        ? 'strong shower'
        : 'deras di shower'
      : o.meetsMinimum
        ? en
          ? 'enough without a pump'
          : 'cukup tanpa pompa'
        : en
          ? 'not enough, needs a pump'
          : 'kurang, perlu pompa';
  const lines = [
    en
      ? `TANK HEIGHT OPTIONS (gravity only, minimum ${num(view.minimumBar)} bar, strong shower from ${num(view.comfortBar)} bar); pipe from the tank ${view.mainSize}, branches inside ${view.branchSizes.join(' / ')}:`
      : `PILIHAN TINGGI TOREN (gravitasi saja, minimum ${num(view.minimumBar)} bar, deras di shower mulai ${num(view.comfortBar)} bar); pipa dari toren ${view.mainSize}, cabang di dalam rumah ${view.branchSizes.join(' / ')}:`,
  ];
  view.options.forEach((o, i) => {
    lines.push(
      `- ${label(o)}, ${en ? 'water level' : 'muka air'} ${num(o.waterLevelM)} m: ${num(o.residualBar)} bar, ${status(o)}${i === view.recommendedIndex ? (en ? ' (lowest that is enough)' : ' (terendah yang cukup)') : ''}`,
    );
  });
  if (view.recommendedIndex === null) {
    lines.push(
      en
        ? '- None of these supports is enough without a booster pump.'
        : '- Tidak ada dudukan di daftar ini yang cukup tanpa pompa pendorong.',
    );
  }
  return lines;
}

/**
 * Jawaban tetap untuk pertanyaan bentuk sistem (P22-02) — jalur per segmen dan materialnya dari
 * rekomendasi, tanpa model. Dipakai sebagai teks bila model tidak dikonfigurasi atau ditolak pagar.
 */
/**
 * Nama baris atau jalur yang dipakai di tengah kalimat: huruf awalnya kecil, akronim dan merek
 * tetap utuh. Dulu seluruh nama dikecilkan, jadi "meteran PDAM" terbaca "meteran pdam" dan
 * "Pipa PVC AW" jadi "pipa pvc aw" (produksi 2026-11-02).
 */
function inSentence(text: string): string {
  const first = text.split(/\s+/)[0] ?? '';
  if (first.length > 1 && first === first.toUpperCase()) return text;
  return text.charAt(0).toLowerCase() + text.slice(1);
}
/**
 * Peruntukan baris daftar belanja yang diucapkan di kalimat: dua peruntukan satu SKU ditulis
 * berdampingan dengan titik tengah di layar solusi ("Cabang · Sambungan ke alat"), dan di dalam
 * kalimat titik tengah itu terbaca keluaran mesin (produksi 2026-11-02).
 */
function spokenPurpose(text: string, en: boolean): string {
  return text
    .split(' · ')
    .map(inSentence)
    .join(en ? ' and ' : ' dan ');
}

/** Satuan yang menandai baris PIPA di daftar belanja, dua bahasa (P31-37). */
const PIPE_UNITS = new Set(['batang', 'rods', 'meter', 'm']);

/** Baris daftar belanja yang isinya PIPA, bukan fitting — dari satuannya atau peruntukannya. */
export const isPipeRow = (b: Recommendation['bom'][number]): boolean =>
  /^pipa|^pipe/i.test(b.purpose ?? b.item) || PIPE_UNITS.has(b.unit);

/** Baris solusi yang isinya tekanan, bukan diameter. */
const PRESSURE_SIZE = /\bbar\b/i;

/** Kata "ventilasi" di nama jalur buangan, dua bahasa — dipakai menamai kalimatnya sekali saja. */
const VENT_WORD = /\bventilasi\s+|\s+vent\b/i;

/**
 * Tekanan di sumber bukan "jalur": ia tidak punya diameter, dan di tengah daftar jalur ia terbaca
 * seperti ukuran pipa berikutnya. Produksi 2026-11-02, masjid 2 lantai dengan toren atap: "jadi
 * pipa utamanya berapa?" dijawab "… pipa deret wudhu 1½"; tekanan dari toren atap 0,11 bar (sumber
 * air)" — padahal 0,11 bar itu KURANG dan solusinya sendiri sudah meminta pompa pendorong. Jadi
 * tekanannya diucapkan di kalimatnya sendiri, dengan akibatnya.
 */
function pressureNote(solution: ActiveSolution, locale: Locale): string {
  const line = solution.recommendation.systemLines.find((l) => PRESSURE_SIZE.test(l.size));
  if (line === undefined) return '';
  const en = locale === 'en';
  const figure = `${line.name} ${line.size}`;
  const booster = (solution.recommendation.needs ?? []).find((n) => n.kind === 'booster_pump');
  if (booster === undefined) return ` ${figure}.`;
  const stand =
    booster.minimumStandM === undefined
      ? ''
      : en
        ? ` (or the tank stand raised to ${fmt(booster.minimumStandM, en)} m above the roof)`
        : ` (atau dudukan toren dinaikkan ke ${fmt(booster.minimumStandM, en)} m di atas atap)`;
  return en
    ? ` ${figure} at the highest outlet — below what the fixtures need, so the line needs a booster pump${stand}.`
    : ` ${figure} di titik air tertinggi — di bawah kebutuhannya, jadi jalurnya perlu pompa pendorong${stand}.`;
}

function fmt(n: number, en: boolean): string {
  return n.toLocaleString(en ? 'en-US' : 'id-ID', { maximumFractionDigits: 2 });
}

export function layoutReply(solution: ActiveSolution, locale: Locale): string {
  const en = locale === 'en';
  const r = solution.recommendation;
  const num = (n: number) => n.toLocaleString(en ? 'en-US' : 'id-ID', { maximumFractionDigits: 2 });
  const lines = r.systemLines
    .filter((l) => !PRESSURE_SIZE.test(l.size))
    .map((l) => `${inSentence(l.name)} ${l.size} (${inSentence(l.path)})`);
  const pressure = pressureNote(solution, locale);
  const rows = r.bom.filter((b) => b.quantity > 0);
  // Satuan BOM solusi Inggris sudah diterjemahkan ("rods"), dan peruntukannya pun ("Main line"),
  // jadi baris pipa tidak dikenali dari kata "pipa" maupun satuan "batang": daftar belanja Inggris
  // menaruh batang pipa di bawah "Fittings", lalu kalimat "jumlah batangnya belum dihitung" ikut
  // muncul walau batangnya ada di baris yang sama (produksi 2026-10-26).
  const pipes = rows.filter(isPipeRow);
  const fittings = rows.filter((b) => !pipes.includes(b));
  const list = (items: typeof rows) =>
    items.map(
      (b) => `${spokenPurpose(b.purpose ?? b.item, en)} ${b.size} ${num(b.quantity)} ${b.unit}`,
    );
  const stale = solution.stale
    ? en
      ? ' The requirement changed after this calculation; press Compose recommendation again for current figures.'
      : ' Kebutuhan sudah berubah setelah hitungan ini; tekan Susun rekomendasi lagi untuk angka terbaru.'
    : '';
  // Jumlah batang pipa hanya dihitung bila ukuran bangunannya disebut (PIPE_RUN_DEFAULT_20M:
  // jalur 20 m hanya untuk memilih UKURAN, tidak untuk jumlah batang). Tanpa itu daftar belanja
  // berisi fitting saja — dan "berapa batang pipanya" dijawab daftar fitting tanpa sepatah kata
  // tentang pipanya (produksi 2026-10-26).
  const noPipeCount =
    pipes.length === 0
      ? en
        ? ' The number of pipe lengths is not counted yet — that needs the size of the building (length × width); the size of each run is above.'
        : ' Jumlah batang pipanya belum dihitung — itu perlu ukuran bangunannya (panjang × lebar); ukuran tiap jalurnya ada di atas.'
      : '';
  const listed = (title: string, items: readonly string[]) =>
    items.length === 0 ? null : `${title}\n\n${items.map((item) => `- ${item}`).join('\n')}`;
  return [
    en ? 'The installation section is below.' : 'Potongan instalasinya di bawah.',
    listed(en ? 'The runs:' : 'Jalurnya:', lines),
    pressure.trim(),
    listed(en ? 'Pipes:' : 'Pipa:', list(pipes)),
    listed('Fitting' + (en ? 's:' : ':'), list(fittings)),
    noPipeCount.trim(),
    stale.trim(),
  ]
    .filter((part) => part !== null && part !== '')
    .join('\n\n');
}

/**
 * Jawaban untuk "butuh berapa batang pipa": baris PIPA saja. Daftar belanja penuh (jalur, pipa,
 * dan belasan baris fitting) adalah satu paragraf raksasa untuk pertanyaan sependek itu — layar
 * solusi yang memuat daftar lengkapnya (produksi 2026-10-26).
 */
/**
 * Jalur-jalur di solusi pengguna, satu kalimat. Dipakai untuk pertanyaan yang tidak tercakup data
 * pengetahuan tetapi SUDAH terjawab solusinya: "air bekas cucian masuk ke mana" dijawab "belum
 * punya acuan" di produksi 2026-10-26, padahal baris air bekas solusinya menyebut tujuannya.
 */
/** Baris jalur buangan: air kotor, air bekas, dan ventilasinya. */
const DRAINAGE_LINE = /kotor|bekas|ventilasi|buang|soil|waste|vent|drain/i;

export function runsReply(
  solution: ActiveSolution,
  locale: Locale,
  /** Pertanyaannya tentang pembuangan: jalur air bersih tidak ikut dibacakan. */
  drainageOnly = false,
): string | null {
  const all = solution.recommendation.systemLines.filter((l) => !PRESSURE_SIZE.test(l.size));
  const chosen = drainageOnly ? all.filter((l) => DRAINAGE_LINE.test(`${l.name} ${l.path}`)) : all;
  const lines = (chosen.length > 0 ? chosen : all).map(
    (l) => `${inSentence(l.name)} ${l.size} (${inSentence(l.path)})`,
  );
  if (lines.length === 0) return null;
  // Jalur pembuangan tidak punya tekanan sumber; tekanan diucapkan hanya di jawaban air bersih.
  const pressure = drainageOnly ? '' : pressureNote(solution, locale);
  return locale === 'en'
    ? `The runs in your solution: ${lines.join('; ')}.${pressure} The basis of every figure is under "See the working" on the solution screen.`
    : `Jalur di solusi Anda: ${lines.join('; ')}.${pressure} Dasar tiap angka ada di "Lihat cara hitungnya" pada layar solusi.`;
}

/**
 * Batang yang belum bisa dihitung: itu dulu yang dikatakan, lalu data yang ditunggu. Audit live
 * 2026-12-25: jawabannya terkubur di ujung paragraf berisi semua jalur dan belasan fitting.
 */
function rodsUnknownReply(solution: ActiveSolution, locale: Locale): string | null {
  const runs = solution.recommendation.systemLines
    .filter((l) => !PRESSURE_SIZE.test(l.size))
    .map((l) => `- ${l.name}: ${l.size}`);
  if (runs.length === 0) return null;
  return locale === 'en'
    ? `I cannot count the pipe lengths yet because I do not have the size of the building. Tell me its length × width in metres and I will work it out.\n\nThe pipe sizes are already set:\n\n${runs.join('\n')}`
    : `Jumlah batangnya belum bisa saya hitung karena ukuran bangunannya belum ada. Sebutkan panjang × lebarnya dalam meter, nanti langsung saya hitung.\n\nUkuran pipanya sudah ketemu:\n\n${runs.join('\n')}`;
}

export function rodsReply(solution: ActiveSolution, locale: Locale): string | null {
  const en = locale === 'en';
  const r = solution.recommendation;
  const num = (n: number) => n.toLocaleString(en ? 'en-US' : 'id-ID', { maximumFractionDigits: 2 });
  const pipes = r.bom.filter((b) => b.quantity > 0 && isPipeRow(b));
  if (pipes.length === 0) return rodsUnknownReply(solution, locale);
  const list = pipes
    .map((b) => `${spokenPurpose(b.purpose ?? b.item, en)} ${b.size} ${num(b.quantity)} ${b.unit}`)
    .join(', ');
  return en
    ? `Pipes: ${list}. The full product list, with fittings, is on the solution screen.`
    : `Pipanya: ${list}. Daftar lengkapnya, fitting dan semuanya, ada di layar solusi.`;
}

/**
 * Jawaban tetap untuk pertanyaan tentang solusi yang sudah dihitung (P22-04): judul solusi, jalur
 * utama, pompa/tinggi toren bila ada — dari rekomendasi, tanpa model. Dipakai bila model tidak
 * dikonfigurasi, lambat, atau ditolak pagar; dulu teks generik "buka detail teknis".
 */
/**
 * "itung" pada kasus yang solusinya SUDAH dihitung dan masih sesuai: satu baris yang menyebut
 * hasilnya dan di mana angkanya, bukan seluruh solusinya dituang ulang — yang membuat
 * pertanyaan berikutnya ("pipa buangannya ukuran berapa") terbaca sebagai ulangan dan dijawab
 * "itu yang saya jelaskan di jawaban sebelumnya" (produksi 2026-10-26).
 */
export function alreadyComputedReply(solution: ActiveSolution, locale: Locale): string {
  const headline = solution.recommendation.headline.replace(/\.$/, '');
  return locale === 'en'
    ? `Already worked out — ${headline}. The sizes, lengths and product list are on the solution screen.`
    : `Sudah saya hitung — ${headline}. Ukuran, jumlah batang, dan daftar produknya ada di layar solusi.`;
}

export function solutionReply(solution: ActiveSolution, locale: Locale): string {
  const en = locale === 'en';
  const r = solution.recommendation;
  const num = (n: number) => n.toLocaleString(en ? 'en-US' : 'id-ID', { maximumFractionDigits: 2 });
  const parts: string[] = [r.headline.replace(/\.$/, '') + '.'];
  const main = r.systemLines.find((l) => l.role === 'main');
  if (main) {
    parts.push(
      en
        ? `${main.name} ${main.size} (${inSentence(main.path)}).`
        : `${main.name} ${main.size} (${inSentence(main.path)}).`,
    );
  }
  const booster = (r.needs ?? []).find((n) => n.kind === 'booster_pump');
  const stand = r.tankStand;
  // Tiang toren yang tersedia tidak ada yang cukup, tetapi dudukan setinggi ini cukup: yang diucapkan
  // jalan keluarnya, sama dengan yang tertulis di layar solusi (P42-58).
  const raisedStandM = booster?.minimumStandM;
  if (stand) {
    const rec = stand.recommendedIndex === null ? null : stand.options[stand.recommendedIndex];
    const label = (o: NonNullable<typeof rec>) =>
      o.kind === 'roof_slab'
        ? en
          ? 'on the roof slab'
          : 'di dak atap'
        : en
          ? `a ${num(o.supportHeightM)} m tank tower`
          : `tiang toren ${num(o.supportHeightM)} m`;
    const roof = stand.options[0];
    parts.push(
      rec
        ? en
          ? `Without a booster pump the lowest support that still gives ${num(stand.minimumBar)} bar at the highest outlet is ${label(rec)} (water level ${num(rec.waterLevelM)} m, ${num(rec.residualBar)} bar)${roof && roof !== rec ? `; ${label(roof)} gives only ${num(roof.residualBar)} bar` : ''}.`
          : `Tanpa pompa pendorong, dudukan terendah yang masih memberi ${num(stand.minimumBar)} bar di titik air tertinggi adalah ${label(rec)} (muka air ${num(rec.waterLevelM)} m, ${num(rec.residualBar)} bar)${roof && roof !== rec ? `; ${label(roof)} hanya memberi ${num(roof.residualBar)} bar` : ''}.`
        : raisedStandM !== undefined
          ? en
            ? `The highest outlet needs at least ${num(stand.minimumBar)} bar: raise the tank to ${num(raisedStandM)} m above the roof, or fit a booster pump.`
            : `Titik air tertinggi butuh minimal ${num(stand.minimumBar)} bar: naikkan toren sampai ${num(raisedStandM)} m di atas atap, atau pasang pompa pendorong.`
          : en
            ? `None of the tank supports reaches ${num(stand.minimumBar)} bar without a booster pump.`
            : `Tidak ada dudukan toren yang mencapai ${num(stand.minimumBar)} bar tanpa pompa pendorong.`,
    );
    parts.push(
      en
        ? `Pipe from the tank ${stand.mainSize}, branches inside ${stand.branchSizes.join(' / ')}.`
        : `Pipa dari toren ${stand.mainSize}, cabang di dalam rumah ${stand.branchSizes.join(' / ')}.`,
    );
  } else if (booster) {
    parts.push(
      en
        ? `A booster pump is needed${booster.residualBar === undefined ? '' : `: only ${num(booster.residualBar)} bar at the highest outlet without it`}.`
        : `Perlu pompa pendorong${booster.residualBar === undefined ? '' : `: tanpa pompa hanya ${num(booster.residualBar)} bar di titik air tertinggi`}.`,
    );
  }
  // Solusi yang juga menghitung pembuangan menyebut ukuran jalurnya: di produksi 2026-10-26
  // "pipa buangannya ukuran berapa" dijawab ukuran pipa AIR BERSIH saja, padahal jalur air kotor,
  // air bekas, dan ventilasinya sudah dihitung.
  const drainage = (r.needs ?? []).find((n) => n.kind === 'drainage');
  if (drainage) {
    const lines = [
      drainage.soilSize === undefined
        ? null
        : `${en ? 'soil line' : 'air kotor'} ${drainage.soilSize}`,
      drainage.wasteSize === undefined
        ? null
        : `${en ? 'waste line' : 'air bekas'} ${drainage.wasteSize}`,
      drainage.soilVentSize === undefined
        ? null
        : `${en ? 'soil vent' : 'ventilasi air kotor'} ${drainage.soilVentSize}`,
      drainage.wasteVentSize === undefined
        ? null
        : `${en ? 'waste vent' : 'ventilasi air bekas'} ${drainage.wasteVentSize}`,
    ]
      .filter((line): line is string => line !== null)
      // Judul solusi pembuangan sudah menyebut air kotor dan air bekasnya; yang diulang kata
      // demi kata dalam satu balasan terbaca seperti mesin (produksi 2026-10-26).
      .filter((line) => !r.headline.includes(line));
    if (lines.length > 0) {
      // Judul pembuangan sudah berbunyi "Pembuangan: air kotor 4"…", jadi label kedua dengan kata
      // yang sama membuat satu balasan tiga kalimat memakai kata "pembuangan" dua kali, dan apa
      // yang sebenarnya didaftar — ventilasinya — tidak kelihatan (produksi 2026-11-02).
      const vents = lines.every((line) => VENT_WORD.test(line));
      parts.push(
        vents
          ? `${en ? 'Vents' : 'Ventilasinya'}: ${lines.map((line) => line.replace(VENT_WORD, '').trim()).join(', ')}.`
          : `${en ? 'Drainage' : 'Pembuangan'}: ${lines.join(', ')}.`,
      );
    }
  }
  parts.push(
    solution.stale
      ? en
        ? 'The requirement changed after this calculation; press Compose recommendation again for current figures.'
        : 'Kebutuhan sudah berubah setelah hitungan ini; tekan Susun rekomendasi lagi untuk angka terbaru.'
      : en
        ? 'The basis of every figure is under "See the working" on the solution screen.'
        : 'Dasar tiap angka ada di "Lihat cara hitungnya" pada layar solusi.',
  );
  return parts.join(' ');
}

/**
 * "Kenapa ukurannya segitu?" atas solusi yang sudah dihitung: dasarnya dari jejak hitungan engine
 * sendiri — beban alat, debit puncak, jalur dan beda tinggi, lalu ukuran terkecil yang kecepatan
 * air dan kehilangan tekanannya masih dalam batas. Di produksi 2026-11-02 pertanyaan ini mendapat
 * jawaban yang sama persis dengan "ukurannya berapa", lalu dinilai ulangan dan dijawab "itu yang
 * saya jelaskan di jawaban sebelumnya" — dasar yang sudah dihitung tidak pernah sampai ke
 * pengguna. `null` bila solusinya tidak punya jejak (rekomendasi lama).
 */
export function solutionReasonReply(solution: ActiveSolution, locale: Locale): string | null {
  const r = solution.recommendation;
  const line = r.systemLines.find((l) => l.role === 'main') ?? r.systemLines[0];
  const reason = line?.reason.trim() ?? '';
  if (!line || reason === '') return null;
  const en = locale === 'en';
  const head = en ? `${line.name} is ${line.size}.` : `${line.name} ${line.size}.`;
  // Jejak hitungan engine beberapa kalimat penuh angka; sebagai satu paragraf ia tidak terbaca
  // orang awam (audit live 2026-12-25). Artinya dulu, lalu satu kalimat hitungan per poin.
  const steps = reason.split(/(?<=\.)\s+(?=[\p{Lu}\d])/u);
  const plain = simpleSolutionReason(solution, locale);
  const basis =
    steps.length === 1
      ? ` ${reason}`
      : `${plain === null ? '' : ` ${plain}`}\n\n${en ? 'How it was worked out:' : 'Hitungannya:'}\n\n${steps.map((s) => `- ${s}`).join('\n')}\n\n`;
  const tail = solution.stale
    ? en
      ? ' The requirement changed after this calculation; press Compose recommendation again for current figures.'
      : ' Kebutuhan sudah berubah setelah hitungan ini; tekan Susun rekomendasi lagi untuk angka terbaru.'
    : '';
  return `${head}${basis}${tail.trim() === '' ? '' : ` ${tail.trim()}`}`.trim();
}

/**
 * Arti ukuran pipa utama tanpa satu angka pun, untuk orang awam. Hanya untuk jalur air bersih
 * bertekanan yang ukurannya dipilih dengan mencoba beberapa ukuran — kalimat ini menjelaskan cara
 * memilih itu, jadi tidak berlaku untuk pembuangan atau kasus lain.
 */
export function simpleSolutionReason(solution: ActiveSolution, locale: Locale): string | null {
  const line = solution.recommendation.systemLines.find((l) => l.role === 'main');
  if (line === undefined || !TRIED_SIZES.test(line.reason)) return null;
  // Ukuran pilihan pengguna bukan "paling kecil yang sanggup"; yang itu hasil hitungannya.
  if (line.calculatedSize !== undefined) {
    return locale === 'en'
      ? `You chose this size yourself. The calculation needs ${line.calculatedSize}, so there is spare capacity.`
      : `Ukuran ini pilihan Anda sendiri. Hitungannya cukup ${line.calculatedSize}, jadi ada cadangan.`;
  }
  // Jalur pompa atau transfer tidak melayani "alat": yang dibawanya debit yang disebut pengguna.
  const kind = solution.recommendation.kind;
  const fixtures = kind === undefined || kind === 'building';
  const [does, doesEn] = fixtures
    ? ['melayani semua alat', 'serve every fixture']
    : ['membawa airnya', 'carry the flow'];
  return locale === 'en'
    ? `It is the smallest size that can still ${doesEn}. A smaller pipe makes the water run too fast and lose too much pressure on the way; a bigger one also works, but costs more.`
    : `Itu ukuran paling kecil yang masih sanggup ${does}. Kalau lebih kecil, airnya terlalu kencang di dalam pipa dan tekanannya banyak hilang di jalan; kalau lebih besar tetap bisa, tapi pipanya lebih mahal.`;
}

/** Kalimat jejak ENG-501 ("Dicoba 10 ukuran; …"), penanda ukuran yang dipilih dengan mencoba. */
const TRIED_SIZES = /\bDicoba \d+|\b\d+ sizes were tried/;

/**
 * Pertanyaan TEKANAN atas solusi yang sudah dihitung ("berapa bar di keran paling atas?"): baris
 * tekanan solusinya beserta rinciannya — beda tinggi, kehilangan di pipa dan sambungan, sisa
 * tekanan di ujung. Di produksi 2026-11-02 pertanyaan itu dijawab ringkasan ukuran pipa, dan angka
 * barnya tidak disebut sama sekali meski sudah dihitung. `null` bila solusinya tidak punya baris
 * tekanan (ukuran bernilai bar).
 */
export function pressureReply(solution: ActiveSolution, locale: Locale): string | null {
  const lines = solution.recommendation.systemLines.filter((l) => /\bbar\b/i.test(l.size));
  if (lines.length === 0) return null;
  const en = locale === 'en';
  const said = lines.map((l) => `${inSentence(l.name)} ${l.size}`).join('; ');
  const detail = lines.map((l) => l.reason.trim()).find((r) => r !== '') ?? '';
  const head = en ? `In your solution: ${said}.` : `Di solusi Anda: ${said}.`;
  return detail === '' ? head : `${head} ${detail}`;
}

/** Yang ditanyakan tentang pasokan air sebuah kolam. */
export type PondSupplyQuestion = 'pump' | 'tank';

/**
 * Pertanyaan pasokan di kasus kolam yang sudah dihitung (OQ-105, keputusan pemilik 2026-12-10):
 * dijawab dari volume dan debit pengisian yang sudah ada, tanpa aturan teknik baru. Hitungan kolam
 * tidak menentukan pompa maupun ukuran toren, jadi yang dikatakan adalah apa yang menentukannya
 * dan angka mana dari hitungan yang dipakai memilihnya.
 *
 * Di chat pelanggan 2026-12-09 "apakah harus ada penambahan pompa air?" dijawab ringkasan ukuran
 * pipa, dan "toren yang berapa ribu liter?" dijawab daftar data yang sudah tercatat.
 */
export function pondSupplyReply(
  solution: ActiveSolution | null | undefined,
  asks: PondSupplyQuestion,
  locale: Locale,
): string {
  const en = locale === 'en';
  // Dua sorotan pertama solusi kolam: volume air, lalu debit pengisian (`pondHighlights`).
  // Hitungan yang belum ada atau sudah usang (datanya berubah sesudahnya) tidak dikutip angkanya.
  const [volume, flow] =
    solution && !solution.stale ? (solution.recommendation.highlights ?? []) : [];
  if (volume === undefined || flow === undefined) {
    if (asks === 'pump') {
      return en
        ? 'Whether a pump is needed depends on where the water source sits relative to the pond. Mains water or a tank higher than the pond fills it without a pump; a source lower than the pond, such as a well or a ground tank, needs one. The flow the pump has to deliver comes out once the calculation is run.'
        : 'Perlu atau tidaknya pompa ditentukan letak sumber airnya terhadap kolam. PDAM atau toren yang lebih tinggi dari kolam mengisinya tanpa pompa; sumber yang lebih rendah dari kolam, seperti sumur atau bak di tanah, butuh pompa. Debit yang harus dialirkan pompanya keluar begitu hitungannya disusun.';
    }
    return en
      ? "The tank size for filling a pond does not come out of this calculation; Pralon's technical team sets it from how the pond is filled and how often the water is changed. The pond volume and filling flow come out once the calculation is run."
      : 'Ukuran toren untuk mengisi kolam tidak keluar dari hitungan ini; tim teknis Pralon yang menetapkannya dari cara kolamnya diisi dan seberapa sering airnya diganti. Volume kolam dan debit pengisiannya keluar begitu hitungannya disusun.';
  }
  if (asks === 'pump') {
    return en
      ? `Whether a pump is needed depends on where the water source sits relative to the pond. Mains water or a tank higher than the pond fills it without a pump; a source lower than the pond, such as a well or a ground tank, needs one. If a pump is used, it has to deliver ${flow.value}, the filling flow worked out for this ${volume.value} pond.`
      : `Perlu atau tidaknya pompa ditentukan letak sumber airnya terhadap kolam. PDAM atau toren yang lebih tinggi dari kolam mengisinya tanpa pompa; sumber yang lebih rendah dari kolam, seperti sumur atau bak di tanah, butuh pompa. Kalau pompanya dipakai, ia harus sanggup mengalirkan ${flow.value}, yaitu debit pengisian yang dihitung untuk kolam ${volume.value} ini.`;
  }
  return en
    ? `The pond holds ${volume.value} and is filled at ${flow.value}. The tank size for filling it does not come out of this calculation; Pralon's technical team sets it from how the pond is filled and how often the water is changed.`
    : `Kolamnya menampung ${volume.value} dan diisi dengan debit ${flow.value}. Ukuran toren untuk mengisinya tidak keluar dari hitungan ini; tim teknis Pralon yang menetapkannya dari cara kolamnya diisi dan seberapa sering airnya diganti.`;
}

/** Pertanyaan pasokan yang dikenali dari topiknya; `null` bila pesannya bukan tentang itu. */
export function pondSupplyQuestion(
  caseId: string | undefined,
  topics: readonly string[],
): PondSupplyQuestion | null {
  if (caseId !== 'fish_pond') return null;
  if (topics.includes('ukuran toren')) return 'tank';
  return topics.includes('pompa') ? 'pump' : null;
}
