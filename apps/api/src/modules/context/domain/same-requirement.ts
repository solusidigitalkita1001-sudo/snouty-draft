import { isDeepStrictEqual } from 'node:util';
import type { RequirementState } from '@snouty/shared-types';

/**
 * Apakah dua snapshot memuat kebutuhan yang sama — subjek percakapan dan nomor versi tidak ikut
 * dihitung, keduanya bukan bagian kebutuhan yang dihitung engine. Urutan kunci diabaikan: snapshot
 * dari cache dan dari kolom JSON MySQL menyimpannya berbeda.
 */
export function sameRequirement(a: RequirementState, b: RequirementState): boolean {
  const requirement = ({ subject: _subject, version: _version, ...rest }: RequirementState) =>
    // Lewat JSON supaya kunci bernilai undefined sama dengan kunci yang tidak ada.
    JSON.parse(JSON.stringify(rest)) as unknown;
  return isDeepStrictEqual(requirement(a), requirement(b));
}
