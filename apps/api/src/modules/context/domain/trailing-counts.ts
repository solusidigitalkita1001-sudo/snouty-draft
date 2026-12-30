/**
 * Gaya "kata benda lalu angka" yang berderet: "kamar mandi 3 dapur 1". Angka di tengah menempel ke
 * dua kata benda sekaligus, dan parser jumlah membacanya "3 dapur" lalu menambahkan "dapur 1" —
 * empat dapur, dan kamar mandinya hilang (audit live 2026-12-25). Koma cukup untuk memisahkan
 * keduanya, karena parser jumlah tidak pernah menyeberangi koma.
 *
 * Hanya bila deretnya memang bergaya begitu: kata benda berikutnya juga diikuti angka, dan kata
 * benda di depan tidak didahului angkanya sendiri ("2 lantai 3 kamar mandi 1 dapur" tetap utuh).
 */
export function separateTrailingCounts(input: string, nouns: readonly string[]): string {
  const message = floorsInList(input, nouns);
  const noun = `(?:${nouns.join('|')})(?:nya)?`;
  const counted = `${noun}\\s*[:=]?\\s*\\d{1,2}(?![\\d.,]*\\d)`;
  const chained = new RegExp(`(?<!\\d\\s*)\\b(${counted})(?=\\s+${counted})`, 'gi');
  // Tiap koma membuka pemisahan berikutnya: di "lantai 2 kamar mandi 3 dapur 1" kamar mandi baru
  // lepas dari angka 2 setelah komanya ada.
  let text = message;
  for (let next = text.replace(chained, '$1,'); next !== text; next = text.replace(chained, '$1,'))
    text = next;
  if (text === message) return message;
  // "2 lantai kamar mandi 3, …": angka lantainya jangan ikut terbaca jumlah kamar mandi.
  return text.replace(new RegExp(`(\\d\\s*${noun})(?=\\s+${counted},)`, 'gi'), '$1,');
}

const FLOOR_COUNT = String.raw`(?:lantai|lt)\s*(\d{1,2})(?![\d.,]*\d)`;

/**
 * "km 3 dapur 1 lantai 2": di deret berisi sedikitnya dua jumlah lain, "lantai 2" adalah jumlah
 * lantainya, bukan lantai kedua. Ia ditulis ulang menjadi "2 lantai" supaya terbaca parser jumlah.
 * Lantai yang disebut sebagai letak ("di lantai 2") atau lebih dari satu kali dibiarkan.
 */
function floorsInList(message: string, nouns: readonly string[]): string {
  const floors = [...message.matchAll(new RegExp(String.raw`\b${FLOOR_COUNT}`, 'gi'))];
  if (floors.length !== 1) return message;
  const counted = String.raw`(?:${nouns.join('|')})(?:nya)?\s*[:=]?\s*\d{1,2}`;
  const listed = [...message.matchAll(new RegExp(String.raw`\b${counted}\b`, 'gi'))];
  if (listed.length < 3) return message; // dua jumlah lain + lantainya sendiri
  // "3 kamar mandi 2 lantai 1 dapur": angkanya di depan, jadi "lantai 1" bukan jumlah lantai.
  if (/\d\s*$/.test(message.slice(0, listed[0]!.index))) return message;
  const inList = new RegExp(
    String.raw`(^\s*|[,;]\s*|\b${counted}\s+(?:dan\s+)?)${FLOOR_COUNT}(?=\s*(?:$|[,;.]|dan\b|${counted}))`,
    'i',
  );
  return message.replace(inList, (_match, before: string, count: string) => {
    const lead = before.trimEnd();
    const separator = lead === '' ? '' : /[,;]$/.test(lead) ? ' ' : ', ';
    return `${lead}${separator}${count} lantai,`;
  });
}
