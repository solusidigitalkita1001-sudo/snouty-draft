/** Nilai inci sebuah label ukuran: "1 1/4", `1¼"`, "3/4", "2" — `null` untuk mm dan bukan ukuran. */
export function inchValue(size: string | null): number | null {
  if (size === null) return null;
  if (/mm/i.test(size)) return null;
  const plain = size
    .replace(/"/g, '')
    .replace(/¼/g, ' 1/4')
    .replace(/½/g, ' 1/2')
    .replace(/¾/g, ' 3/4')
    .trim();
  const mixed = /^(\d+)\s+(\d+)\s*\/\s*(\d+)$/.exec(plain);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const fraction = /^(\d+)\s*\/\s*(\d+)$/.exec(plain);
  if (fraction) return Number(fraction[1]) / Number(fraction[2]);
  const whole = /^(\d+(?:[.,]\d+)?)$/.exec(plain);
  return whole ? Number(whole[1]!.replace(',', '.')) : null;
}
