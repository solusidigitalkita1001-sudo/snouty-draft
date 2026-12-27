/**
 * Hasil hitungan di bahasa lain (P42-46). Rekomendasi disimpan dalam bahasa percakapan saat dihitung;
 * "explain the result" sesudah hitungan berbahasa Indonesia dulu memuat judul dan nama jalur
 * Indonesia di tengah jawaban Inggris. Kalimatnya dibentuk ulang engine dari kebutuhan yang sama,
 * tanpa menyimpan apa pun. Bila angkanya tidak persis sama (aturan atau katalog sudah berganti
 * sejak dihitung), yang tersimpan yang dipakai: jawaban chat tidak boleh berbeda dari layarnya.
 */
import type { Locale, Recommendation, RequirementState } from '@snouty/shared-types';

const CACHE_MAX = 200;

export class SolutionLanguage {
  private readonly cache = new Map<string, Recommendation>();

  constructor(
    private readonly stateOf: (snapshotId: string) => Promise<RequirementState | null>,
    private readonly compute: (
      recommendation: Recommendation,
      state: RequirementState,
      locale: Locale,
    ) => Promise<Recommendation | null>,
    private readonly languageOf: (text: string) => Locale | null,
  ) {}

  async inLanguage(stored: Recommendation, locale: Locale): Promise<Recommendation> {
    if (this.languageOf(`${stored.headline} ${stored.body}`) === locale) return stored;
    const key = `${stored.id}:${locale}`;
    const cached = this.cache.get(key);
    if (cached) return cached;
    let result = stored;
    try {
      const state = await this.stateOf(stored.snapshotId);
      const other = state === null ? null : await this.compute(stored, state, locale);
      if (other !== null && sameFigures(stored, other)) {
        result = { ...other, id: stored.id, createdAt: stored.createdAt };
      }
    } catch {
      // Jawaban dalam bahasa simpanannya lebih baik daripada giliran yang gagal.
      return stored;
    }
    if (this.cache.size >= CACHE_MAX) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, result);
    return result;
  }
}

/** Angka ukuran jalur dan jumlah barang, tanpa tanda pemisah yang berbeda antarbahasa. */
function sameFigures(a: Recommendation, b: Recommendation): boolean {
  const figures = (r: Recommendation) =>
    JSON.stringify([
      r.systemLines.map((l) => l.size.replace(/[^\d¼½¾]/g, '')),
      r.bom.map((row) => row.quantity),
    ]);
  return figures(a) === figures(b);
}
