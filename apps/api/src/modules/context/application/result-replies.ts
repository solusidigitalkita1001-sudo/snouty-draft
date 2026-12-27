/**
 * Jawaban atas pesan yang membicarakan HASIL hitungan (P42-36): ragu, menawar ukuran, atau
 * menanyakan satu bagiannya. Semua angkanya dari rekomendasi yang sudah dihitung; tidak ada yang
 * dihitung ulang di sini. Uji live 2026-12-26: "yakin cukup?" mendapat ringkasan yang sama dengan
 * layarnya, "masa cuma segitu batangnya" mendapat "yang itu barusan saya jelaskan", dan "kok
 * banyak banget fittingnya" mendapat daftar jenis fitting.
 *
 * `null` berarti solusinya tidak memuat jawabannya, dan pesannya diteruskan ke jalur biasa.
 */
import type { BomItem, Locale, Recommendation, SystemLine } from '@snouty/shared-types';
import type { ResultQuestionLabel } from '../../understanding/domain/labels.js';
import type { ActiveSolution } from '../domain/active-solution.port.js';
import { parseSize } from '../domain/size-parser.js';
import { inchValue } from '../domain/inch-value.js';
import {
  isPipeRow,
  pressureReply,
  rodsReply,
  simpleSolutionReason,
  solutionReasonReply,
} from './solution-facts.js';

export function resultReply(
  asks: ResultQuestionLabel,
  message: string,
  solution: ActiveSolution,
  locale: Locale,
): string | null {
  const r = solution.recommendation;
  switch (asks) {
    case 'enough':
      return enoughReply(r, locale);
    case 'size_doubt':
      return sizeReply(solution, locale);
    case 'try_size':
      return trySizeReply(solution, parseSize(message), locale);
    case 'rods':
      return rodsBasisReply(solution, locale);
    case 'fittings':
      return fittingsReply(r, locale);
    case 'pump':
      return pumpReply(r, locale);
    case 'pressure':
      return pressureAnswer(solution, locale);
    case 'included':
      return includedReply(r, locale);
    case 'overview':
      return overviewReply(solution, locale);
  }
}

const number = (n: number, locale: Locale): string =>
  n.toLocaleString(locale === 'en' ? 'en-US' : 'id-ID', { maximumFractionDigits: 2 });
const bullets = (items: readonly string[]): string => items.map((item) => `- ${item}`).join('\n');
const paragraphs = (...parts: readonly (string | null)[]): string =>
  parts.filter((part): part is string => part !== null && part !== '').join('\n\n');
const mainLine = (r: Recommendation): SystemLine | undefined =>
  r.systemLines.find((l) => l.role === 'main');
const counted = (r: Recommendation): readonly BomItem[] =>
  r.bom.filter((b) => b.pending !== true && b.quantity > 0);

/** Dua peruntukan satu barang ("Cabang · Sambungan ke alat") dibaca sebagai kalimat. */
const purposeOf = (b: BomItem, locale: Locale): string => {
  const [first = '', ...rest] = (b.purpose ?? b.item).split(' · ');
  return [first, ...rest.map((part) => part.charAt(0).toLowerCase() + part.slice(1))].join(
    locale === 'en' ? ' and ' : ' dan ',
  );
};

/** Kekurangan tekanan dan jalan keluarnya; `null` bila hitungannya tidak meminta pompa pendorong. */
function shortfall(r: Recommendation, locale: Locale): string | null {
  const booster = (r.needs ?? []).find((n) => n.kind === 'booster_pump');
  if (booster === undefined) return null;
  const en = locale === 'en';
  const minimum = r.tankStand?.minimumBar;
  const figure =
    booster.residualBar === undefined
      ? null
      : en
        ? `The highest outlet only gets ${number(booster.residualBar, locale)} bar${minimum === undefined ? '' : `, while it needs at least ${number(minimum, locale)} bar`}.`
        : `Titik air tertinggi hanya dapat ${number(booster.residualBar, locale)} bar${minimum === undefined ? '' : `, padahal butuh minimal ${number(minimum, locale)} bar`}.`;
  const fix =
    booster.minimumStandM === undefined
      ? en
        ? 'Fit a booster pump after the tank.'
        : 'Pasang pompa pendorong setelah toren.'
      : en
        ? `Fit a booster pump, or raise the tank to ${number(booster.minimumStandM, locale)} m above the roof.`
        : `Pasang pompa pendorong, atau naikkan toren sampai ${number(booster.minimumStandM, locale)} m di atas atap.`;
  return [figure, fix].filter((part) => part !== null).join(' ');
}

/** "Jelasin hasilnya": hasilnya dulu, tiap jalur satu poin, lalu arti ukuran pipa utamanya. */
function overviewReply(solution: ActiveSolution, locale: Locale): string | null {
  const r = solution.recommendation;
  if (r.systemLines.length === 0) return null;
  const en = locale === 'en';
  const plain = simpleSolutionReason(solution, locale);
  const main = mainLine(r);
  return paragraphs(
    `${r.headline.replace(/\.$/, '')}.`,
    // Judul yang sudah menyebut satu-satunya jalurnya tidak diulang sebagai daftar satu poin.
    r.systemLines.length === 1
      ? null
      : bullets(r.systemLines.map((l) => `**${l.name}:** ${l.size}`)),
    main === undefined || plain === null
      ? null
      : en
        ? `Why ${main.size} for the main pipe: ${lower(plain)}`
        : `Kenapa pipa utamanya ${main.size}: ${lower(plain)}`,
    shortfall(r, locale),
    en
      ? 'The basis of every figure is under "See the working" on the solution screen.'
      : 'Dasar tiap angka ada di "Lihat cara hitungnya" pada layar solusi.',
  );
}

function enoughReply(r: Recommendation, locale: Locale): string | null {
  const main = mainLine(r);
  // Pekerjaan di pipa lama punya jawabannya sendiri: yang diragukan bisa pipa lamanya.
  if (main === undefined || r.existingPipe !== undefined) return null;
  const en = locale === 'en';
  const short = shortfall(r, locale);
  const building = r.kind === undefined || r.kind === 'building';
  const example = building
    ? en
      ? ', such as the number of bathrooms, the floors, or the pipe length,'
      : ', misalnya jumlah kamar mandi, lantai, atau panjang pipanya'
    : en
      ? ', such as the pipe length or the height difference,'
      : ', misalnya panjang jalur atau beda tingginya';
  return paragraphs(
    en
      ? `For the data you gave me, yes: ${main.name.toLowerCase()} ${main.size} is large enough.${short === null ? '' : ' The water pressure is not there yet, though.'}`
      : `Untuk data yang Anda sebut, cukup: ${lower(main.name)} ${main.size} sanggup melayani semuanya.${short === null ? '' : ' Yang belum cukup tekanan airnya.'}`,
    short,
    en
      ? `If anything differs from the actual site${example} tell me and I will recompute. Have the Pralon technical team check it before you buy, because this is an initial calculation.`
      : `Kalau ada yang beda dengan kondisi aslinya${example}, sebut saja, saya hitung ulang. Sebelum belanja, minta tim teknis Pralon memeriksanya dulu karena ini hitungan awal.`,
  );
}

const lower = (text: string): string => {
  const first = text.split(/\s+/)[0] ?? '';
  return first.length > 1 && first === first.toUpperCase()
    ? text
    : text.charAt(0).toLowerCase() + text.slice(1);
};

function sizeReply(solution: ActiveSolution, locale: Locale): string | null {
  const main = mainLine(solution.recommendation);
  const plain = simpleSolutionReason(solution, locale);
  if (main === undefined || plain === null) return solutionReasonReply(solution, locale);
  return `${main.name} ${main.size}. ${plain}`;
}

/** Ukuran yang ditawar pengguna dibandingkan dengan ukuran pipa utama hasil hitungan. */
function trySizeReply(
  solution: ActiveSolution,
  size: string | null,
  locale: Locale,
): string | null {
  const r = solution.recommendation;
  const main = mainLine(r);
  const wanted = inchValue(size);
  // Yang dibandingkan ukuran hasil hitungan, bukan ukuran lebih besar yang dipilih sendiri.
  const calculated = main?.calculatedSize ?? main?.size ?? null;
  const needed = inchValue(calculated);
  if (main === undefined) return null;
  if (size === null) return sizeReply(solution, locale);
  // Ukuran milimeter dan inci tidak dibandingkan di sini: diameter luarnya beda sistem.
  if (wanted === null || needed === null) return null;
  const en = locale === 'en';
  const label = `${size.replace(/"/g, '')}"`;
  const name = lower(main.name);
  if (wanted === needed) {
    return en
      ? `${label} is exactly what came out for the ${name}.`
      : `Pas, ${label} memang ukuran ${name} di hitungannya.`;
  }
  const elsewhere = r.systemLines
    .filter((l) => l !== main && inchValue(l.size) === wanted)
    .map((l) => l.name.toLowerCase())[0];
  if (wanted < needed) {
    const place =
      elsewhere === undefined
        ? null
        : en
          ? `${label} is already used further along, for the ${elsewhere}.`
          : `Ukuran ${label} tetap terpakai, tapi untuk ${elsewhere}.`;
    // Alasannya hanya milik jalur bertekanan yang ukurannya dipilih dengan mencoba beberapa ukuran.
    const tried = simpleSolutionReason(solution, locale) !== null;
    return paragraphs(
      en
        ? `Not for the ${name}: the calculation needs ${calculated}.${tried ? ` At ${label} the water runs too fast or loses too much pressure when several outlets are open together.` : ''}`
        : `Kalau untuk ${name}, kurang: hitungannya butuh ${calculated}.${tried ? ` Di ${label} airnya terlalu kencang atau tekanannya banyak hilang saat beberapa keran dibuka bareng.` : ''}`,
      place,
    );
  }
  // Pilihannya hanya ada di layar solusi bangunan yang pipa utamanya dihitung baru.
  const pickable =
    (r.kind === undefined || r.kind === 'building') &&
    r.existingPipe === undefined &&
    simpleSolutionReason(solution, locale) !== null;
  const pick = !pickable
    ? ''
    : en
      ? ' You can change the size yourself on the solution screen.'
      : ' Ukurannya bisa Anda ganti sendiri di layar solusi.';
  return en
    ? `You can. ${calculated} is already enough for the ${name}, so ${label} is not wrong, just more expensive. What it adds is spare capacity if you extend later.${pick}`
    : `Bisa. Untuk ${name} ${calculated} sudah cukup, jadi ${label} tidak salah, hanya lebih mahal. Untungnya ada cadangan kalau nanti ditambah.${pick}`;
}

function rodsBasisReply(solution: ActiveSolution, locale: Locale): string | null {
  const pipes = counted(solution.recommendation).filter(isPipeRow);
  if (pipes.length === 0) return rodsReply(solution, locale);
  const en = locale === 'en';
  const allowance = pipes.find((b) => b.allowancePct !== undefined)?.allowancePct;
  return paragraphs(
    en ? 'The count comes from the length of each run:' : 'Jumlahnya dari panjang tiap jalur:',
    bullets(
      pipes.map((b) => {
        const length =
          b.netLengthM === undefined
            ? ''
            : en
              ? ` for ${number(b.netLengthM, locale)} m`
              : ` untuk ${number(b.netLengthM, locale)} m`;
        return `**${purposeOf(b, locale)}** ${b.size}: ${number(b.quantity, locale)} ${b.unit}${length}`;
      }),
    ),
    allowance === undefined
      ? null
      : en
        ? `That includes ${number(allowance, locale)}% for offcuts, rounded up to whole lengths.`
        : `Itu sudah ditambah ${number(allowance, locale)}% untuk sisa potongan, lalu dibulatkan ke batang utuh.`,
    en
      ? 'If the runs on site are longer, tell me the length and I will recompute.'
      : 'Kalau jalur di lapangan lebih panjang, sebut panjangnya, saya hitung ulang.',
  );
}

function fittingsReply(r: Recommendation, locale: Locale): string | null {
  const rows = counted(r).filter((b) => !isPipeRow(b));
  if (rows.length === 0) return null;
  const en = locale === 'en';
  const byPurpose = new Map<string, number>();
  for (const b of rows) {
    const key = purposeOf(b, locale);
    byPurpose.set(key, (byPurpose.get(key) ?? 0) + b.quantity);
  }
  const ranked = [...byPurpose].sort((a, b) => b[1] - a[1]);
  const total = ranked.reduce((sum, [, n]) => sum + n, 0);
  return paragraphs(
    en
      ? `There are ${number(total, locale)} pieces, because every outlet, bend and joint needs its own. What they are for:`
      : `Totalnya ${number(total, locale)} buah, karena tiap titik air, belokan, dan sambungan butuh fittingnya sendiri. Rinciannya:`,
    bullets(ranked.map(([purpose, n]) => `**${purpose}:** ${number(n, locale)}`)),
    en
      ? 'It can come down if the runs are straighter or the outlets sit closer together. Do not leave out the ones at the outlets and branches.'
      : 'Bisa berkurang kalau jalurnya lebih lurus atau titik airnya berdekatan. Yang di titik air dan cabang jangan dikurangi.',
  );
}

function pumpReply(r: Recommendation, locale: Locale): string | null {
  const en = locale === 'en';
  const short = shortfall(r, locale);
  if (short !== null)
    return `${en ? 'Yes, as it stands.' : 'Perlu, untuk kondisi sekarang.'} ${short}`;
  const needs = r.needs ?? [];
  const transfer = needs.find((n) => n.kind === 'transfer_pump');
  if (transfer !== undefined) {
    const duty =
      transfer.pumpFlowLpm === undefined || transfer.pumpHeadM === undefined
        ? ''
        : en
          ? ` It has to deliver at least ${number(transfer.pumpFlowLpm, locale)} litres per minute at a head of ${number(transfer.pumpHeadM, locale)} m.`
          : ` Kemampuannya minimal ${number(transfer.pumpFlowLpm, locale)} liter per menit di head ${number(transfer.pumpHeadM, locale)} m.`;
    return en
      ? `Yes, a transfer pump to lift the water from the ground tank to the roof tank.${duty}`
      : `Perlu, pompa transfer untuk menaikkan air dari tandon bawah ke toren atap.${duty}`;
  }
  const well = needs.find((n) => n.kind === 'well_pump');
  if (well !== undefined) {
    return well.deepWell === true
      ? en
        ? 'Yes. The water level in the well is too deep for an ordinary suction pump, so use a jet pump or a submersible pump.'
        : 'Perlu. Muka air sumurnya terlalu dalam untuk pompa sedot biasa, jadi pakai pompa jet atau pompa celup.'
      : en
        ? 'Yes, a well pump to draw the water up. An ordinary suction pump can still reach this water level.'
        : 'Perlu, pompa sumur untuk menarik airnya. Untuk muka air sedalam ini pompa sedot biasa masih sanggup.';
  }
  if (r.tankStand !== undefined) {
    return en
      ? 'No. The pressure from the roof tank is enough on its own.'
      : 'Tidak perlu. Tekanan dari toren sudah cukup.';
  }
  // Air PDAM: hitungannya tahu tekanan yang dibutuhkan di meteran, bukan yang tersedia di sana.
  const required = r.systemLines.find((l) => /\bbar\b/i.test(l.size));
  if (required === undefined) return null;
  return en
    ? `It depends on the pressure at your meter. If it is at least ${required.size}, you need no pump. If it is lower, store the water in a tank first and pump from there.`
    : `Tergantung tekanan di meteran Anda. Kalau minimal ${required.size}, tidak perlu pompa. Kalau di bawah itu, tampung dulu di toren, lalu dorong pakai pompa.`;
}

function pressureAnswer(solution: ActiveSolution, locale: Locale): string | null {
  const r = solution.recommendation;
  const en = locale === 'en';
  const short = shortfall(r, locale);
  if (short !== null) {
    return `${en ? 'Not yet, it would be weak upstairs.' : 'Belum, airnya bakal lemah di atas.'} ${short}`;
  }
  return pressureReply(solution, locale);
}

function includedReply(r: Recommendation, locale: Locale): string | null {
  const rows = counted(r);
  if (rows.length === 0) return null;
  const en = locale === 'en';
  const names = [...new Set(rows.map((b) => purposeOf(b, locale)))];
  const pending = [...new Set(r.bom.filter((b) => b.pending === true).map((b) => b.item))];
  return paragraphs(
    en ? 'Already in the list:' : 'Yang sudah masuk daftar:',
    bullets(names),
    pending.length === 0
      ? null
      : en
        ? `Not counted yet: ${pending.join(', ')}.`
        : `Yang jumlahnya belum dihitung: ${pending.join(', ')}.`,
    en
      ? 'Sanitary fixtures, pumps, tanks and labour are not included.'
      : 'Alat saniter, pompa, toren, dan ongkos pasang tidak termasuk.',
  );
}
