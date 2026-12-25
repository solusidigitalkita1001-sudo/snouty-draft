/**
 * Gaya "kata benda lalu angka" yang berderet: "kamar mandi 3 dapur 1". Angka di tengah menempel ke
 * dua kata benda sekaligus, dan parser jumlah membacanya "3 dapur" lalu menambahkan "dapur 1" —
 * empat dapur, dan kamar mandinya hilang (audit live 2026-12-25). Koma cukup untuk memisahkan
 * keduanya, karena parser jumlah tidak pernah menyeberangi koma.
 *
 * Hanya bila deretnya memang bergaya begitu: kata benda berikutnya juga diikuti angka, dan kata
 * benda di depan tidak didahului angkanya sendiri ("2 lantai 3 kamar mandi 1 dapur" tetap utuh).
 */
export function separateTrailingCounts(message: string, nouns: readonly string[]): string {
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
