/**
 * Parser nilai terstruktur: SUHU fluida yang tersurat ("suhu 70 °C", "60 derajat", "at 70 degrees C").
 * Angka + satuan, bukan pemahaman pertanyaan; batasnya (≥ 45 °C) aturan kebijakan
 * (`policy/scope.ts`). `null` bila tidak ada suhu.
 *
 * Derajat adalah satuan dua besaran. "elbow/knee 90° dan 45°" terbaca air 90 °C di produksi
 * 2026-12-09, dan permintaan BOQ rumah 2 lantai diserahkan ke tim teknis sebagai air panas. Jadi
 * derajat tanpa skala hanya suhu bila besarannya disebut di dekatnya, atau bila angkanya bukan
 * sudut belokan fitting.
 */
const DEGREES =
  /(\d{2,3}(?:[.,]\d+)?)\s*(?:(°\s*c\b|derajat\s*celsius|degrees?\s*c(?:elsius)?\b|celsius\b|c\b)|°|derajat|degrees?)/gi;

/** Nama besaran suhu — bukti bahwa derajat tanpa skala di dekatnya adalah suhu. */
const TEMPERATURE_QUANTITY =
  /\b(?:suhu|temperatur|temperature|panas|hangat|mendidih|hot|warm|heated|boiling)\w*\b/i;

/** Sejauh ini ke belakang nama besarannya masih milik angkanya ("suhu airnya sekitar 60 derajat"). */
const QUANTITY_REACH = 40;

/**
 * Sudut belokan elbow, knee, dan bend uPVC yang beredar. Angka di luar daftar ini bukan sudut
 * fitting, jadi tetap dibaca suhu: melewatkan air 70° lebih mahal daripada satu penyerahan yang
 * tidak perlu.
 */
const BEND_ANGLES: ReadonlySet<number> = new Set([11.25, 15, 22.5, 30, 45, 87.5, 88, 90, 135]);

export function parseTemperature(text: string): number | null {
  let hottest: number | null = null;
  for (const match of text.matchAll(DEGREES)) {
    const value = Number(match[1]!.replace(',', '.'));
    if (!Number.isFinite(value)) continue;
    const scaled = match[2] !== undefined;
    const before = text.slice(Math.max(0, match.index - QUANTITY_REACH), match.index);
    const isTemperature = scaled || TEMPERATURE_QUANTITY.test(before) || !BEND_ANGLES.has(value);
    // Yang terpanas yang menentukan: "di luar 30 derajat, airnya 70 °C" adalah air 70 °C.
    if (isTemperature && (hottest === null || value > hottest)) hottest = value;
  }
  return hottest;
}
