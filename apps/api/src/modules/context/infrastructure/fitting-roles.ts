/**
 * Beda dua jenis fitting dijawab dari fungsinya (`data/knowledge/fitting-roles.json`). "Bedanya elbow
 * sama tee?" dulu dibalas daftar SKU elbow (uji situs 2026-12-30).
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Locale } from '@snouty/shared-types';
import { z } from 'zod';
import { findDataDir } from '../../understanding/infrastructure/catalog-files.js';

const FileSchema = z.object({
  $comment: z.string().optional(),
  roles: z.record(
    z.string(),
    z
      .object({ name: z.string().min(1), text: z.string().min(1), textEn: z.string().min(1) })
      .strict(),
  ),
});

let cached: z.infer<typeof FileSchema>['roles'] | null = null;

function fittingRoles(): z.infer<typeof FileSchema>['roles'] {
  if (cached !== null) return cached;
  const understanding = findDataDir();
  const file = understanding
    ? join(dirname(understanding), 'knowledge', 'fitting-roles.json')
    : null;
  cached =
    file !== null && existsSync(file)
      ? FileSchema.parse(JSON.parse(readFileSync(file, 'utf8'))).roles
      : {};
  return cached;
}

/** `null` bila kurang dari dua jenis fitting, atau ada keluarga lain di antaranya. */
export function compareFittings(families: readonly string[], locale: Locale): string | null {
  const roles = families.map((family) => fittingRoles()[family]);
  if (roles.length < 2 || roles.some((role) => role === undefined)) return null;
  return roles
    .map((role) => `- **${role!.name}:** ${locale === 'en' ? role!.textEn : role!.text}`)
    .join('\n');
}
