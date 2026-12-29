/**
 * Jenis pekerjaan yang diubah lewat chat (P42-58): "ganti pipanya sebagian yang sambungannya" atas
 * hitungan bangun baru berarti pekerjaannya mengganti sebagian. Permintaannya dikenali modul
 * `understanding` dari contoh. **Fungsi murni.**
 */
import type { RequirementState, WorkType } from '@snouty/shared-types';
import type { CaseChangeLabel } from '../../understanding/domain/labels.js';
import type { FieldUpdate } from './context-merger.js';

const WORK_TYPE_OF: Readonly<Partial<Record<CaseChangeLabel, WorkType>>> = {
  replace_partial: 'replace_partial',
  replace_all: 'replace_all',
  extend: 'extend',
};

/** Pesannya mengubah jenis pekerjaan sebuah bangunan; yang sudah tercatat sama bukan perubahan. */
export function changesWorkType(state: RequirementState, change: CaseChangeLabel | null): boolean {
  const next = change === null ? undefined : WORK_TYPE_OF[change];
  return (
    next !== undefined &&
    state.useCase === undefined &&
    (state.water.workType?.value ?? null) !== next
  );
}

/** Nilai yang tersurat di pesannya menang; tanpa itu, jenisnya dari permintaan yang dikenali. */
export function workTypeUpdates(
  state: RequirementState,
  change: CaseChangeLabel | null,
  stated: readonly FieldUpdate[],
): readonly FieldUpdate[] {
  if (!changesWorkType(state, change)) return [];
  const already = stated.find((u) => u.path === 'water.workType')?.value;
  if (already !== undefined && already !== 'renovation') return [];
  return [{ path: 'water.workType', value: WORK_TYPE_OF[change!], source: 'user_stated' }];
}
