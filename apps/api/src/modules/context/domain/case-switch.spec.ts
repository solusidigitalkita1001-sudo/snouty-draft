/**
 * Lanjutan yang mengganti pokok kasus teknis (OQ-108). Yang dipaku: kasus lain ditawarkan sekali
 * lewat kartu, tidak berganti diam-diam; pilihan pindah membuang parameter kasus lama dan membaca
 * kalimat pemicunya; pilihan lanjut tidak ditanya dua kali.
 */
import { describe, expect, it } from 'vitest';
import type { RequirementState, TechnicalUseCase } from '@snouty/shared-types';
import {
  applyCaseSwitchAnswer,
  CASE_SWITCH_ID,
  caseSwitchCard,
  caseSwitchFor,
} from './case-switch.js';
import { isClarificationAnswerId, summarizeAnswers } from './clarification.js';
import { emptyRequirementState } from './requirement-state.factory.js';
import { applyTechnicalFacts } from './technical.js';

const T0 = '2026-01-01T00:00:00.000Z';
const KOI = 'kalau airnya buat kolam ikan koi?';
const well = applyTechnicalFacts(
  emptyRequirementState(T0),
  'well_distribution',
  'pipa buat sumur bor 20 meter pakai apa?',
).state;
const useCase = (state: RequirementState) => state.useCase as TechnicalUseCase;

describe('caseSwitchFor', () => {
  it('kasus lain di tengah kasus yang belum dihitung: ditawarkan, kasusnya belum berganti', () => {
    const result = caseSwitchFor(well, 'fish_pond', KOI, { computed: false });
    expect(result?.kind).toBe('offer');
    expect(useCase(result!.state).caseId).toBe('well_distribution');
    expect(useCase(result!.state).parameters).toEqual(useCase(well).parameters);
    expect(useCase(result!.state).switchOffer).toEqual({ caseId: 'fish_pond', evidence: KOI });
  });

  it('tidak ditawarkan: kasus yang sama, bukan kasus, kasus berjalur sendiri, atau sudah dihitung', () => {
    expect(caseSwitchFor(well, 'well_distribution', KOI, { computed: false })).toBeNull();
    expect(caseSwitchFor(well, null, KOI, { computed: false })).toBeNull();
    expect(caseSwitchFor(well, 'irrigation', 'pompanya apa', { computed: false })).toBeNull();
    expect(caseSwitchFor(well, 'fish_pond', KOI, { computed: true })).toBeNull();
    expect(
      caseSwitchFor(emptyRequirementState(T0), 'fish_pond', KOI, { computed: false }),
    ).toBeNull();
  });

  it('pesan yang mengisi parameter kasus yang berjalan adalah jawabannya, bukan proyek baru', () => {
    const pond = applyTechnicalFacts(
      emptyRequirementState(T0),
      'fish_pond',
      'kolam lele 5 x 5 meter',
    ).state;
    const message = 'sumurnya kedalaman 30 meter';
    const fills = applyTechnicalFacts(pond, 'fish_pond', message).captured.length > 0;
    expect(fills).toBe(true);
    expect(caseSwitchFor(pond, 'well_distribution', message, { computed: false })).toBeNull();
  });

  it('pesan yang bercerita lebih banyak tentang kasus lain tetap ditawarkan', () => {
    const message = 'kolam ikan koi 4 x 6 meter dalamnya 1 meter';
    expect(caseSwitchFor(well, 'fish_pond', message, { computed: false })?.kind).toBe('offer');
  });

  it('kasus yang ditawarkan disebut lagi tanpa menjawab kartunya: pindah, nilainya ikut terbaca', () => {
    const offered = caseSwitchFor(
      well,
      'fish_pond',
      'kolam ikan koi 4 x 6 meter dalamnya 1 meter',
      {
        computed: false,
      },
    )!.state;
    const again = caseSwitchFor(offered, 'fish_pond', 'iya kolam ikan', { computed: false });
    expect(again?.kind).toBe('switch');
    expect(useCase(again!.state).caseId).toBe('fish_pond');
    expect(useCase(again!.state).switchOffer).toBeUndefined();
    expect(Object.keys(useCase(again!.state).parameters).length).toBeGreaterThan(0);
    expect(useCase(again!.state).parameters['well_depth']).toBeUndefined();
  });

  it('tawaran bertahan saat kasus yang berjalan mencatat fakta baru', () => {
    const offered = caseSwitchFor(well, 'fish_pond', KOI, { computed: false })!.state;
    const next = applyTechnicalFacts(offered, 'well_distribution', 'debitnya 30 liter per menit');
    expect(useCase(next.state).switchOffer?.caseId).toBe('fish_pond');
  });
});

describe('kartu pilihan dan jawabannya', () => {
  const offered = caseSwitchFor(well, 'fish_pond', KOI, { computed: false })!.state;

  it('kartunya: kasus yang berjalan lebih dulu, berlabel nama kasus, tanpa "Belum tahu"', () => {
    const card = caseSwitchCard(offered, 'id');
    expect(card).toEqual({
      kind: 'clarification',
      questions: [
        {
          id: CASE_SWITCH_ID,
          question: 'Mana yang mau dilanjutkan?',
          options: ['well_distribution', 'fish_pond'],
          optionLabels: ['Sumur dan distribusi', 'Kolam / tambak ikan'],
          allowUnknown: false,
        },
      ],
    });
    expect(caseSwitchCard(well, 'id')).toBeNull();
    expect(isClarificationAnswerId(CASE_SWITCH_ID)).toBe(true);
  });

  it('memilih pindah: kasus baru, parameter kasus lama dibuang', () => {
    const result = applyCaseSwitchAnswer(offered, 'fish_pond');
    expect(result.switched).toBe(true);
    expect(useCase(result.state).caseId).toBe('fish_pond');
    expect(useCase(result.state).parameters['well_depth']).toBeUndefined();
  });

  it('memilih lanjut: kasusnya tetap, dan kasus yang sama tidak ditawarkan lagi', () => {
    const result = applyCaseSwitchAnswer(offered, 'well_distribution');
    expect(result).toMatchObject({ changed: true, switched: false });
    expect(useCase(result.state).caseId).toBe('well_distribution');
    expect(caseSwitchCard(result.state, 'id')).toBeNull();
    expect(caseSwitchFor(result.state, 'fish_pond', KOI, { computed: false })).toBeNull();
  });

  it('pilihan di luar dua kasus itu, atau tanpa tawaran, tidak mengubah apa pun', () => {
    expect(applyCaseSwitchAnswer(offered, 'culvert').changed).toBe(false);
    expect(applyCaseSwitchAnswer(well, 'fish_pond').changed).toBe(false);
  });

  it('gelembung pengguna berisi nama kasusnya, bukan ID', () => {
    expect(summarizeAnswers([{ id: CASE_SWITCH_ID, option: 'fish_pond' }], 'id')).toBe(
      'Kolam / tambak ikan',
    );
  });
});
