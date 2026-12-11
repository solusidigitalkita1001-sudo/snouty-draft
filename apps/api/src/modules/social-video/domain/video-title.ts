/**
 * Judul kartu video dari caption, dan pagar tautannya — fungsi murni.
 *
 * Caption adalah teks luar yang tidak tepercaya: ia ditulis untuk Instagram, bukan untuk SNOUTY.
 * Yang diambil hanya baris pertamanya sebagai JUDUL kartu, dan itu pun dengan satu pagar: judul
 * yang memuat angka dibuang. Caption boleh saja berbunyi "tahan sampai sekian bar" — di kartu,
 * angka itu akan tampil di sebelah jawaban teknis tanpa asal-usul, padahal setiap nilai yang
 * ditampilkan SNOUTY wajib membawa provenance. Tanpa judul, klien menulis judul umum per topik.
 */

export const MAX_VIDEO_TITLE_LENGTH = 72;

const LINK = /https?:\/\/\S+/gi;
/** Tagar dan sebutan akun: penanda Instagram, bukan bagian kalimatnya. */
const TAG_OR_MENTION = /[#@][\p{L}\p{N}_.]+/gu;
/** Piktograf beserta perekatnya (pemilih variasi, ZWJ, warna kulit) — sebagai alternatif, bukan satu kelas. */
const EMOJI = /\p{Extended_Pictographic}|\u{FE0F}|\u{200D}|[\u{1F3FB}-\u{1F3FF}]/gu;
const EDGE_NOISE = /^[\s\-–—|•·:,.!]+|[\s\-–—|•·:,]+$/g;

function cleaned(line: string): string {
  return line
    .replace(LINK, ' ')
    .replace(TAG_OR_MENTION, ' ')
    .replace(EMOJI, ' ')
    .replace(/\s+/g, ' ')
    .replace(EDGE_NOISE, '');
}

/** Baris pertama caption yang masih berisi setelah dirapikan; `null` bila tidak layak jadi judul. */
export function videoTitle(caption: string): string | null {
  const first = caption
    .split(/\r?\n/)
    .map(cleaned)
    .find((line) => line !== '');
  if (first === undefined || first.length < 3) return null;
  if (/\p{N}/u.test(first)) return null;
  if (first.length <= MAX_VIDEO_TITLE_LENGTH) return first;
  const cut = first.slice(0, MAX_VIDEO_TITLE_LENGTH).replace(/\s+\S*$/, '');
  return `${cut.replace(EDGE_NOISE, '')}…`;
}

const INSTAGRAM_HOSTS: ReadonlySet<string> = new Set(['instagram.com', 'www.instagram.com']);

/**
 * Kartu video hanya pernah membuka Instagram lewat https. Pustakanya memang hanya berisi video
 * Pralon, tetapi tautan adalah hal terakhir yang boleh dipercaya begitu saja: satu baris yang
 * rusak di pustaka tidak boleh menjadi tautan ke tempat lain di layar pengguna.
 */
export function isInstagramPermalink(permalink: string): boolean {
  try {
    const url = new URL(permalink);
    return url.protocol === 'https:' && INSTAGRAM_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}
