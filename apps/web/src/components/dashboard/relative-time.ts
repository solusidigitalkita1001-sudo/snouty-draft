/**
 * "3 hari lalu" untuk kolom aktivitas. Tanggal mentah memaksa pembaca menghitung sendiri seberapa
 * basi sebuah prospek; yang ditanyakan sales adalah "kapan terakhir", bukan "tanggal berapa".
 */
const STEPS: readonly (readonly [Intl.RelativeTimeFormatUnit, number])[] = [
  ['year', 365 * 24 * 60],
  ['month', 30 * 24 * 60],
  ['week', 7 * 24 * 60],
  ['day', 24 * 60],
  ['hour', 60],
  ['minute', 1],
];

export function relativeTime(iso: string, now: Date, locale: string): string {
  const minutes = Math.round((new Date(iso).getTime() - now.getTime()) / 60_000);
  const format = new Intl.RelativeTimeFormat(locale === 'en' ? 'en' : 'id', { numeric: 'auto' });
  for (const [unit, size] of STEPS) {
    if (Math.abs(minutes) >= size) return format.format(Math.trunc(minutes / size), unit);
  }
  return format.format(0, 'minute');
}
