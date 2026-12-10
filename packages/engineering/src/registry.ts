/**
 * Registry berisi seluruh 14 aturan. docs/ENGINEERING_RULES.md §3.
 *
 * Dibangun saat modul dimuat, sehingga pelanggaran invarian R-1 (aturan tanpa tes)
 * akan menggagalkan impor — bukan menunggu sampai perhitungan berjalan.
 */

import { RuleRegistry, type AnyRule } from './rule.js';
import { GROUP_A } from './rules/group-a-load-sizing.js';
import { GROUP_B } from './rules/group-b-geometry.js';
import { GROUP_C } from './rules/group-c-material.js';
import { GROUP_D } from './rules/group-d-conversation.js';
import { GROUP_E } from './rules/group-e-irrigation.js';
import { GROUP_F } from './rules/group-f-pressurized.js';
import { GROUP_G } from './rules/group-g-pond.js';
import { GROUP_N } from './rules/group-n-hydroponic.js';
import { GROUP_H } from './rules/group-h-gravity.js';
import { GROUP_I } from './rules/group-i-building.js';
import { GROUP_J } from './rules/group-j-waste.js';
import { GROUP_K } from './rules/group-k-house-supply.js';
import { GROUP_L } from './rules/group-l-worship.js';
import { GROUP_M } from './rules/group-m-renovation.js';

/**
 * 14 bangunan (A–D) + 5 irigasi (E) + 6 bertekanan (F) + 4 kolam (G) + 16 gravitasi/jaringan (H) +
 * 6 gedung (I) + 5 pembuangan rumah (J) + 11 air bersih rumah (K) + 3 tempat ibadah (L) + 4 renovasi (M).
 */
export const ALL_RULES: readonly AnyRule[] = [
  ...GROUP_A,
  ...GROUP_B,
  ...GROUP_C,
  ...GROUP_D,
  ...GROUP_E,
  ...GROUP_F,
  ...GROUP_G,
  ...GROUP_N,
  ...GROUP_H,
  ...GROUP_I,
  ...GROUP_J,
  ...GROUP_K,
  ...GROUP_L,
  ...GROUP_M,
] as unknown as readonly AnyRule[];

export const RULE_REGISTRY = new RuleRegistry();
for (const rule of ALL_RULES) {
  RULE_REGISTRY.register(rule);
}

/**
 * Kode plambing yang menjadi sumber angka sebuah aturan, atau null bila dasarnya turunan
 * rumus dan bukan tabel kode (permintaan pemilik 2026-10-27: hitungan teknis menyebut
 * sumbernya). Versi tertinggi: itu yang dipakai hitungan baru.
 */
export function ruleStandard(ruleId: string): string | null {
  return RULE_REGISTRY.latest(ruleId)?.standard ?? null;
}
