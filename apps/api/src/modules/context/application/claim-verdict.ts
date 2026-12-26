/**
 * Klaim ukuran yang diminta dinilai — "tukang saya bilang pipa 1/2 inci cukup buat 3 lantai, bener
 * ga?" (P32-10, keputusan pemilik 2026-11-02: hitung dengan anggapan wajar, lalu jawab klaimnya).
 *
 * Angkanya dari engine, bukan dari model: `computeSolution` dipanggil dengan masukan yang sama
 * dengan layar solusi (`solutionInputFrom`), jadi ukuran yang dikatakan di chat tidak bisa berbeda
 * dari ukuran yang muncul di hitungannya. Anggapan yang dipakai sudah disebut kalimat sebelumnya.
 */
import { computeSolution, PVC_INCH_SIZES } from '@snouty/engineering';
import { DEFAULT_LOCALE, type Locale, type RequirementState } from '@snouty/shared-types';
import { inchValue } from '../domain/inch-value.js';
import { solutionInputFrom } from '../domain/solution-input.js';

/** Ukuran sambungan ke alat (ENG-005) — satu-satunya tempat 1/2" di jalur air bersih rumah. */
const FIXTURE_CONNECTION_SIZE = '1/2"';

/**
 * Jawaban atas klaim ukuran, atau `null` bila kebutuhannya belum bisa dihitung — penilaian tanpa
 * hitungan hanya akan jadi pendapat.
 */
export function claimVerdict(
  state: RequirementState,
  claimedSize: string | null,
  locale: Locale = DEFAULT_LOCALE,
): string | null {
  if (state.useCase !== undefined) return null;
  let main: string;
  let branch: string;
  try {
    const solution = computeSolution(
      solutionInputFrom(state),
      locale === 'en' ? 'en' : 'id',
      state.assumptionOverrides ?? {},
    );
    // Klaim dinilai terhadap kebutuhannya, bukan ukuran lebih besar yang dipilih sendiri (P42-40).
    main = solution.supply.main.calculatedSize;
    branch = solution.branchSize;
  } catch {
    return null;
  }
  const en = locale === 'en';
  const claimed = claimedSize === null ? null : matchedSize(claimedSize);
  const claimedValue = claimed === null ? null : inchValue(claimed);
  const mainValue = inchValue(main);
  if (claimed === null || claimedValue === null || mainValue === null) {
    return en
      ? `That works out to a ${main} main line, with ${branch} branches on each floor.`
      : `Hitungannya: pipa utamanya ${main}, cabang di tiap lantainya ${branch}.`;
  }
  const difference = claimedValue - mainValue;
  if (difference < 0) {
    // Peran "sambungan ke alat" hanya milik ukuran sambungan itu sendiri (ENG-005, 1/2"): untuk
    // klaim 1" kalimat itu salah, dan di produksi 2026-11-02 ia memang terkirim begitu.
    const fixture = inchValue(FIXTURE_CONNECTION_SIZE) === claimedValue;
    const role = en
      ? ` ${claimed} is the size for the connection to a tap or a shower, not for the line coming up from the source.`
      : ` Ukuran ${claimed} tempatnya di sambungan ke keran dan shower, bukan di pipa yang naik dari sumber air.`;
    return en
      ? `That works out to a ${main} main line, so ${claimed} is not enough.${fixture ? role : ''}`
      : `Hitungannya, pipa utamanya ${main} — jadi ${claimed} tidak cukup.${fixture ? role : ''}`;
  }
  if (difference === 0) {
    return en
      ? `That works out to a ${main} main line, so ${claimed} is right.`
      : `Hitungannya, pipa utamanya ${main} — jadi ${claimed} memang pas.`;
  }
  return en
    ? `That works out to a ${main} main line, so ${claimed} is larger than it needs to be — not wrong, just more expensive.`
    : `Hitungannya, pipa utamanya ${main} — jadi ${claimed} lebih besar dari yang dibutuhkan. Tidak salah, hanya lebih mahal.`;
}

/** Ukuran yang disebut pengguna → notasi tabel ukuran ("1 1/4" → `1¼"`); `null` bila bukan inci. */
function matchedSize(size: string): string | null {
  const value = inchValue(size);
  if (value === null) return null;
  return PVC_INCH_SIZES.find((row) => inchValue(row.size) === value)?.size ?? null;
}
