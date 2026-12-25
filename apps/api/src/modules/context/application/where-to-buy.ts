/**
 * "Belinya di mana kalau di Bekasi?" — audit live 2026-12-25: dijawab kalimat penawaran yang sama
 * sekali tidak menyebut tempat beli. Nama toko hanya dari daftar resmi Pralon; tanpa itu dikatakan
 * apa adanya dan pertanyaannya diteruskan ke tim Pralon.
 */
import { DEFAULT_LOCALE, type Locale } from '@snouty/shared-types';
import {
  distributors as officialDistributors,
  placeNamedIn,
  type Distributor,
} from '../infrastructure/distributors.js';

/** Lebih dari ini, daftar tanpa kota menjadi dinding teks: kotanya ditanyakan dulu. */
const MAX_LISTED = 6;

export function whereToBuyReply(
  message: string,
  locale: Locale = DEFAULT_LOCALE,
  distributors: readonly Distributor[] = officialDistributors(),
): string {
  const en = locale === 'en';
  const place = placeNamedIn(message);
  const serving =
    place === null
      ? distributors
      : distributors.filter((d) => d.areas.some((a) => a.toLowerCase() === place.toLowerCase()));

  if (serving.length > 0 && (place !== null || serving.length <= MAX_LISTED)) {
    const rows = serving.map(
      (d) => `- ${[`**${d.name}**`, d.address, d.phone].filter(Boolean).join(', ')}`,
    );
    const lead =
      place === null
        ? en
          ? 'You can buy Pralon pipe here:'
          : 'Pipa Pralon bisa dibeli di sini:'
        : en
          ? `You can buy Pralon pipe in ${place} here:`
          : `Di ${place}, pipa Pralon bisa dibeli di sini:`;
    return `${lead}\n\n${rows.join('\n')}`;
  }
  if (serving.length > 0) {
    return en
      ? 'Which city are you in? I will look up the nearest distributor.'
      : 'Anda di kota mana? Nanti saya carikan distributor yang terdekat.';
  }
  if (place !== null) {
    return en
      ? `I do not have the name of a shop or distributor in ${place}, and I would rather not guess. The Pralon team knows who serves ${place}.\n\nPress the button below and write the pipe and quantity you need, so they can point you to the right place.`
      : `Nama toko atau distributor di ${place} belum saya pegang, dan saya tidak mau asal sebut. Tim Pralon yang tahu siapa yang melayani ${place}.\n\nTekan tombol di bawah, lalu tulis pipa dan jumlah yang dicari supaya langsung diarahkan.`;
  }
  return en
    ? 'The Pralon team can point you to the distributor nearest to you.\n\nPress the button below and write your city, the pipe, and the quantity you need.'
    : 'Tim Pralon bisa mengarahkan ke distributor yang paling dekat dengan Anda.\n\nTekan tombol di bawah, lalu tulis kota, pipa, dan jumlah yang dicari.';
}
