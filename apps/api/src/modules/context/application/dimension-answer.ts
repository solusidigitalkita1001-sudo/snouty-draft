/**
 * "Tebal pipa HDPE 110 SDR 17 berapa?" — tebal dinding, diameter dalam, dan berat per meter dari
 * tabel standar Pralon (P21-08, PRALON AW/D/C sejak P21-09). Nol LLM: angkanya dari dokumen,
 * kalimatnya dari kode, dan dokumennya disebut.
 */

import { PipeSize, type AssistantCard, type Locale } from '@snouty/shared-types';
import {
  classFilterFrom,
  meanInnerMm,
  rowsFor,
  withoutClassTokens,
  type StandardRow,
  type StandardSeries,
} from '../../product-knowledge/domain/pipe-standards.js';
import { parseSize } from '../domain/size-parser.js';

export interface DimensionOutcome {
  readonly text: string;
  readonly cards: readonly AssistantCard[];
}

/** Lebih dari ini baris, daftar terlalu panjang untuk chat — minta kelasnya. */
const MAX_LISTED = 9;

const SERIES_NAME: Readonly<Record<StandardSeries, { id: string; en: string }>> = {
  pralon_upvc: { id: 'pipa PRALON uPVC', en: 'PRALON uPVC pipe' },
  pe100: { id: 'pipa HDPE PE100', en: 'PE100 HDPE pipe' },
  jis_vp: { id: 'pipa uPVC JIS VP', en: 'JIS VP uPVC pipe' },
  jis_vu: { id: 'pipa uPVC JIS VU', en: 'JIS VU uPVC pipe' },
  sni_s: { id: 'pipa uPVC SNI kelas S', en: 'SNI class S uPVC pipe' },
  sni_ab: { id: 'pipa uPVC SNI Kelas A/B', en: 'SNI class A/B uPVC pipe' },
};

export function dimensionAnswer(
  message: string,
  families: readonly string[],
  rows: readonly StandardRow[],
  locale: Locale,
): DimensionOutcome {
  const en = locale === 'en';
  const n = (x: number, digits = 1) =>
    x.toLocaleString(en ? 'en-US' : 'id-ID', { maximumFractionDigits: digits });
  const filter = classFilterFrom(message, families, rows);
  const parsed = parseSize(withoutClassTokens(message));
  // Label kanonik (`1/2"`, `110 mm`) — parser ukuran mengembalikan inci tanpa tanda inci.
  const size = parsed === null ? null : (PipeSize.parse(parsed)?.label ?? parsed);
  const matches = rowsFor(rows, filter, size);
  const seriesOf = [...new Set(matches.map((r) => r.series))];
  const name = (s: StandardSeries) => (en ? SERIES_NAME[s].en : SERIES_NAME[s].id);
  const cite = (list: readonly StandardRow[]) => {
    const docs = [...new Set(list.map((r) => r.document))].join(', ');
    return en ? `Per Pralon standard ${docs}.` : `Mengacu standar Pralon ${docs}.`;
  };

  if (rows.length === 0 || (matches.length === 0 && filter.series === undefined)) {
    return {
      text: en
        ? 'Tell me the pipe type, size and class (for example HDPE 110 mm SDR 17, or VP 1/2") and I will give you the wall thickness and weight.'
        : 'Sebutkan jenis pipa, ukuran, dan kelasnya (misalnya HDPE 110 mm SDR 17, atau VP 1/2") — nanti saya berikan tebal dinding dan beratnya.',
      cards: [],
    };
  }

  if (matches.length === 0) {
    const inSeries = rowsFor(rows, { series: filter.series! }, null);
    const classSizes = filter.classLabel
      ? inSeries.filter((r) => r.classLabel === filter.classLabel)
      : inSeries;
    const classText =
      filter.classLabel === undefined
        ? ''
        : filter.series === 'pralon_upvc'
          ? ` ${en ? 'class' : 'kelas'} ${filter.classLabel}`
          : ` ${filter.classLabel}`;
    const label = `${name(filter.series!)}${classText}`;
    const range =
      classSizes.length > 0
        ? `${classSizes[0]!.size}–${classSizes.at(-1)!.size}`
        : [...new Set(inSeries.map((r) => r.classLabel))].join(', ');
    return {
      text: en
        ? `${label}${size ? ` is not made in ${size}` : ' is not in the Pralon standard'}; it is available in ${range}.`
        : `${capital(label)}${size ? ` tidak dibuat dalam ukuran ${size}` : ' tidak ada di standar Pralon'}; yang tersedia ${range}.`,
      cards: [],
    };
  }

  // Ukuran sama ada di beberapa jenis pipa ("110 mm" — HDPE, SNI S, SNI A/B): tanya jenisnya.
  if (seriesOf.length > 1) {
    const kinds = seriesOf.map(name).join(', ');
    return {
      text: en
        ? `${size ?? 'That size'} comes in several pipe types: ${kinds}. Which one do you mean?`
        : `Ukuran ${size ?? 'itu'} ada di beberapa jenis pipa: ${kinds}. Yang mana yang dimaksud?`,
      cards: [],
    };
  }

  const series = seriesOf[0]!;
  const cls = (r: StandardRow) =>
    r.series === 'pralon_upvc'
      ? `${en ? 'class' : 'kelas'} ${r.classLabel}`
      : `${r.classLabel}${r.pressure ? ` (${r.pressure})` : ''}`;
  const figures = (r: StandardRow) => {
    const weight =
      r.kgPerM === null ? '' : en ? `, ${n(r.kgPerM, 3)} kg/m` : `, berat ${n(r.kgPerM, 3)} kg/m`;
    return en
      ? `outside diameter ${n(r.outerMm)} mm, wall ${n(r.wallMm)} mm (+${n(r.wallToleranceMm)} mm), inside diameter about ${n(meanInnerMm(r))} mm${weight}`
      : `diameter luar ${n(r.outerMm)} mm, tebal dinding ${n(r.wallMm)} mm (+${n(r.wallToleranceMm)} mm), diameter dalam ±${n(meanInnerMm(r))} mm${weight}`;
  };

  if (size === null) {
    const classes = [...new Set(matches.map((r) => r.classLabel))];
    const sizes = matches.filter((r) => r.classLabel === classes[0]);
    return {
      text: en
        ? `Which size? ${capital(name(series))}${filter.classLabel ? ` ${filter.classLabel}` : ''} comes in ${sizes[0]!.size}–${sizes.at(-1)!.size}.`
        : `Ukuran berapa? ${capital(name(series))}${filter.classLabel ? ` ${filter.classLabel}` : ''} tersedia ${sizes[0]!.size}–${sizes.at(-1)!.size}.`,
      cards: [],
    };
  }

  if (matches.length === 1) {
    const r = matches[0]!;
    return {
      // VP/VU: kelasnya sudah nama jenisnya — tidak diulang.
      text: `${capital(name(series))} ${r.size}${series.startsWith('jis') ? '' : ` ${cls(r)}`}: ${figures(r)}. ${cite(matches)}`,
      cards: [],
    };
  }

  if (matches.length > MAX_LISTED) {
    const classes = matches.map((r) => r.classLabel).join(', ');
    return {
      text: en
        ? `${capital(name(series))} ${size} comes in ${classes}. Which class?`
        : `${capital(name(series))} ${size} ada dalam kelas ${classes}. Kelas yang mana?`,
      cards: [],
    };
  }

  return {
    text: `${capital(name(series))} ${size}:\n\n${matches.map((r) => `- **${cls(r)}**: ${figures(r)}`).join('\n')}\n\n${cite(matches)}`,
    cards: [],
  };
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * "Ada pipa 5 inch ga?" tanpa menyebut jenisnya: semua jenis yang dibuat dalam ukuran itu, dari
 * tabel standar. `null` bila tidak satu pun — kalimat ukuran terdekatnya milik pemanggil.
 */
export function typesMadeInSize(
  message: string,
  rows: readonly StandardRow[],
  locale: Locale,
): string | null {
  const parsed = parseSize(withoutClassTokens(message));
  if (parsed === null) return null;
  const size = PipeSize.parse(parsed)?.label ?? parsed;
  // Jenis yang disebut menyaring daftarnya, dan nominal JIS ("VP 50") dibaca sebagai ukurannya.
  const { series: named } = classFilterFrom(message, [], rows);
  const nominal = named === 'jis_vp' || named === 'jis_vu' ? jisInchLabel(size) : null;
  const matches = rowsFor(rows, named === undefined ? {} : { series: named }, nominal ?? size);
  if (matches.length === 0) return null;
  const en = locale === 'en';
  const lines = [...new Set(matches.map((r) => r.series))].map((series) => {
    const classes = [
      ...new Set(matches.filter((r) => r.series === series).map((r) => r.classLabel)),
    ];
    const name = en ? SERIES_NAME[series].en : SERIES_NAME[series].id;
    return `- **${capital(name)}:** ${classes.join(', ')}`;
  });
  if (nominal !== null) {
    const outer = matches[0]!.outerMm.toLocaleString(en ? 'en-US' : 'id-ID');
    const name = en ? SERIES_NAME[named!].en : SERIES_NAME[named!].id;
    return en
      ? `Yes. ${capital(name)} nominal ${size} is the ${nominal} size, with an outside diameter of ${outer} mm.`
      : `Ada. ${capital(name)} nominal ${size} itu ukuran ${nominal}, diameter luarnya ${outer} mm.`;
  }
  return [
    en ? `Yes, ${size} is available in:` : `Ada. Ukuran ${size} tersedia di:`,
    '',
    ...lines,
    '',
    en
      ? 'What will it carry? I can tell you which one fits.'
      : 'Mau dipakai untuk apa? Nanti saya bilang mana yang cocok.',
  ].join('\n');
}

/**
 * Ukuran nominal JIS K 6741 dalam milimeter → label inci di tabel Pralon. Nominal, bukan diameter:
 * VP 50 berdiameter luar 60 mm, jadi ia tidak bisa dicocokkan lewat angka milimeternya.
 */
const JIS_NOMINAL_INCH: Readonly<Record<string, string>> = {
  '13 mm': '1/2"',
  '20 mm': '3/4"',
  '25 mm': '1"',
  '30 mm': '1¼"',
  '40 mm': '1½"',
  '50 mm': '2"',
  '65 mm': '2½"',
  '75 mm': '3"',
  '100 mm': '4"',
  '125 mm': '5"',
  '150 mm': '6"',
  '200 mm': '8"',
  '250 mm': '10"',
  '300 mm': '12"',
};

const jisInchLabel = (size: string): string | null => JIS_NOMINAL_INCH[size] ?? null;
