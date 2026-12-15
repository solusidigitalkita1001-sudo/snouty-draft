/**
 * Air minum ternak (OQ-109, keputusan pemilik 2026-12-15): debitnya ditanyakan ke pengguna dan
 * pipanya dihitung dari angka itu. Yang dipaku: tanpa debit kasusnya tidak pernah lengkap — tidak
 * ada anggapan yang menggantikannya — dan jumlah ekor tercatat tanpa ikut menghitung.
 */
import { describe, expect, it } from 'vitest';
import type { TechnicalUseCase } from '@snouty/shared-types';
import { pressurizedPlanFrom } from '../../recommendation/domain/pressurized-view.js';
import { emptyRequirementState } from './requirement-state.factory.js';
import {
  applyTechnicalFacts,
  assumeTechnicalUnknowns,
  detectTechnicalCase,
  isTechnicalComplete,
  technicalGuidance,
  technicalMissing,
} from './technical.js';

const T0 = '2026-01-01T00:00:00.000Z';
const opened = applyTechnicalFacts(
  emptyRequirementState(T0),
  'livestock_water',
  'kandang ayam 3000 ekor pakai nipple minum, pipa airnya ukuran berapa?',
).state;

describe('kasus air minum ternak', () => {
  it('dibuka sebagai kasus teknis sendiri, jumlah ekornya tercatat, debitnya yang pertama ditanya', () => {
    expect(detectTechnicalCase('livestock_water', emptyRequirementState(T0))).toBe(
      'livestock_water',
    );
    const useCase = opened.useCase as TechnicalUseCase;
    expect(useCase.parameters['livestock_count']).toMatchObject({ value: 3000, origin: 'known' });
    expect(technicalMissing(opened)[0]?.key).toBe('design_flow');
    const text = technicalGuidance(opened, 'id');
    expect(text).toContain('air minum ternak');
    expect(text).not.toContain('irigasi');
  });

  it('"itung aja" tidak mengarang debit: tanpa angkanya kasusnya tetap belum lengkap', () => {
    const assumed = assumeTechnicalUnknowns(opened).state;
    expect(isTechnicalComplete(assumed)).toBe(false);
    expect(pressurizedPlanFrom(assumed)).toBeNull();
  });

  it('debit, panjang jalur, dan beda tinggi dari pengguna: jalurnya bisa dihitung', () => {
    const stated = applyTechnicalFacts(
      opened,
      'livestock_water',
      'butuhnya 900 liter per jam, jarak dari toren ke kandang 60 meter, torennya 4 meter lebih tinggi',
    ).state;
    expect(isTechnicalComplete(stated)).toBe(true);
    const plan = pressurizedPlanFrom(stated);
    expect(plan?.input).toMatchObject({ designFlowLs: 0.25, routeLengthM: 60 });
    expect(plan?.extraAssumptionIds).not.toContain('TANK_FILL_FLOW_0_25LS');
  });
});
