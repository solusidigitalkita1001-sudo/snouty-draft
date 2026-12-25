/**
 * Kata bangunan yang ditulis dengan vokal dibuang — "rmh", "lntai", "kmr mndi" — dikembalikan ke
 * bentuk utuhnya sebelum parser nilai membacanya.
 *
 * Ini bagian dari parser nilai, bukan pemahaman pertanyaan: yang dipulihkan hanya KATA BENDA yang
 * membawa nilai terstruktur (jenis bangunan, lantai, kamar mandi), dan aturannya satu untuk
 * semuanya — huruf mati yang sama, urutan yang sama, hanya vokal yang hilang. Di produksi
 * 2026-12-14 "gw mau psg pipa air rmh bru 3 lntai brp inch" memakai 25 detik di model ekstraksi
 * dan tetap tidak menghasilkan satu nilai pun, padahal isinya rumah tiga lantai.
 *
 * Daftarnya sengaja pendek. Kata yang bentuk pendeknya punya arti lain tidak ikut: "smr" bisa
 * Semarang, "dpr" bukan dapur, dan "lt" bisa lantai maupun liter.
 */
const WORDS: readonly string[] = ['rumah', 'lantai', 'kamar', 'mandi', 'tingkat', 'gedung'];

const VOWELS = /[aiueo]/g;
const skeleton = (word: string): string => word.replace(VOWELS, '');

/** `short` adalah `word` yang kehilangan sebagian hurufnya, urutannya tetap. */
function isSubsequence(short: string, word: string): boolean {
  let at = 0;
  for (const letter of word) if (letter === short[at]) at += 1;
  return at === short.length;
}

const BY_SKELETON: ReadonlyMap<string, string> = new Map(WORDS.map((w) => [skeleton(w), w]));

function restore(token: string): string {
  const lower = token.toLowerCase();
  if (lower.length < 3) return token;
  const word = BY_SKELETON.get(skeleton(lower));
  if (word === undefined || lower.length >= word.length) return token;
  return lower[0] === word[0] && isSubsequence(lower, word) ? word : token;
}

export function restoreClippedWords(message: string): string {
  return message.replace(/\p{L}+/gu, restore);
}

/**
 * "km" dua arti: kamar mandi ("rumah 2 lantai 3 km") dan kilometer ("jaringan air desa 2 km").
 * Satuan panjang menang bila kalimatnya mengukur panjang — kata jarak, jalur, atau jaringan, atau
 * angkanya pecahan ("1,5 km"). Di probe 2026-12-23 "jaringan air desa 2 km, 300 rumah" tercatat
 * sebagai rumah dengan 2 kamar mandi: angka di field yang salah lebih buruk daripada tanpa angka.
 */
const LENGTH_CONTEXT =
  /\b(?:jarak(?:nya)?|panjang(?:nya)?|sepanjang|jalur(?:nya)?|jaringan(?:nya)?|transmisi|induk(?:nya)?|distance|length|long|pipeline|network)\b/i;

export function spellOutKilometres(message: string): string {
  const lengthy = LENGTH_CONTEXT.test(message);
  return message.replace(/(\d+(?:[.,]\d+)?)\s*km\b/gi, (whole, n: string) =>
    lengthy || /[.,]/.test(n) ? `${n} kilometer` : whole,
  );
}
