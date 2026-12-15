/**
 * Lanjutan yang mengganti pokok kasus teknis (OQ-108, keputusan pemilik 2026-12-15).
 *
 * Kasus teknis yang sedang berjalan dulu tidak pernah berganti: setelah "pipa buat sumur bor
 * 20 meter pakai apa?", pesan "kalau airnya buat kolam ikan koi?" dijawab daftar data sumur yang
 * masih kurang. Kalimat seperti itu bermakna ganda — air sumurnya dipakai mengisi kolam, atau
 * pengguna pindah ke proyek kolam — jadi yang memutuskan pengguna, lewat kartu pilihan. Berganti
 * diam-diam membuang data yang sudah ia berikan; mengabaikan membuatnya bicara sendiri.
 *
 * Fungsi murni, tanpa LLM. Jenis kasus pesannya datang dari pemahaman (contoh sebagai data);
 * di sini hanya aturannya: kapan ditawarkan, dan apa yang terjadi pada data kasus lama.
 */
import {
  activeParameters,
  caseProfile,
  caseProfileLabel,
  isCaseId,
  type CaseId,
} from '@snouty/engineering';
import {
  DEFAULT_LOCALE,
  type AssistantCard,
  type Locale,
  type RequirementState,
  type TechnicalUseCase,
} from '@snouty/shared-types';
import { applyTechnicalFacts, isTechnicalTrackCase } from './technical.js';

/** `id` pertanyaan di kartu klarifikasi; pilihannya ID kasus. */
export const CASE_SWITCH_ID = 'case_switch';

export type CaseSwitch =
  /** Kasus lain dikenali untuk pertama kali: tanyakan, state hanya mencatat tawarannya. */
  | { readonly kind: 'offer'; readonly state: RequirementState; readonly to: CaseId }
  /** Kasus yang sudah ditawarkan disebut lagi tanpa kartunya dijawab: itu jawabannya. */
  | { readonly kind: 'switch'; readonly state: RequirementState; readonly to: CaseId };

function running(state: RequirementState): (TechnicalUseCase & { caseId: CaseId }) | null {
  const useCase = state.useCase;
  return useCase?.kind === 'technical' && isCaseId(useCase.caseId)
    ? (useCase as TechnicalUseCase & { caseId: CaseId })
    : null;
}

/**
 * Apa yang dilakukan giliran ini terhadap pergantian kasus; `null` = kasus berjalan seperti biasa.
 *
 * - `computed`: kasus yang sudah dihitung tidak ditawari pindah di sini — hasilnya masih dibaca
 *   pengguna, dan pertanyaan tentangnya sering menyebut hal yang mirip kasus lain.
 * - Pesan yang mengisi parameter kasus yang berjalan adalah jawaban atas pertanyaannya, bukan
 *   proyek baru (`answersRunningCase`).
 */
export function caseSwitchFor(
  state: RequirementState,
  recognised: string | null,
  message: string,
  context: { readonly computed: boolean },
): CaseSwitch | null {
  const current = running(state);
  if (current === null || !isTechnicalTrackCase(recognised)) return null;
  if (recognised === current.caseId || context.computed) return null;
  if (answersRunningCase(state, current.caseId, recognised, message)) return null;
  const offer = current.switchOffer;
  if (offer?.caseId === recognised) {
    return offer.declined
      ? null
      : { kind: 'switch', state: switchCase(state, recognised), to: recognised };
  }
  const useCase: TechnicalUseCase = {
    ...current,
    switchOffer: { caseId: recognised, evidence: message },
  };
  return { kind: 'offer', state: { ...state, useCase }, to: recognised };
}

/** Berapa parameter kasus itu yang terbaca dari pesan ini. */
function captures(state: RequirementState, caseId: CaseId, message: string): number {
  const parameters = activeParameters(caseProfile(caseId));
  return applyTechnicalFacts(state, caseId, message).captured.filter((key) =>
    parameters.includes(key),
  ).length;
}

/**
 * Pesan ini menjawab kasus yang berjalan: ia mengisi parameternya, dan tidak bercerita lebih
 * banyak tentang kasus yang lain. "sumurnya kedalaman 30 meter" di kasus kolam mengisi satu
 * parameter di kedua sisi — kasus yang berjalan menang. "kolam koi 4 x 6 meter dalamnya 1 meter"
 * di kasus sumur terbaca sebagai satu kedalaman sumur tetapi tiga ukuran kolam: itu kolamnya.
 */
function answersRunningCase(
  state: RequirementState,
  current: CaseId,
  other: CaseId,
  message: string,
): boolean {
  const here = captures(state, current, message);
  const blank: RequirementState = {
    ...state,
    useCase: { kind: 'technical', caseId: other, parameters: {} },
  };
  return here > 0 && here >= captures(blank, other, message);
}

/**
 * Kasus baru dibuka dengan parameter kosong, lalu kalimat yang memicu tawarannya dibaca sebagai
 * kasus itu — "kolam ikan 5 x 5 meter" tidak perlu diketik ulang setelah memilih pindah.
 * Parameter kasus lama dibuang: namanya sama pun artinya berbeda (debit sumur bukan debit kolam).
 */
function switchCase(state: RequirementState, to: CaseId): RequirementState {
  const evidence = running(state)?.switchOffer?.evidence ?? '';
  const opened: RequirementState = {
    ...state,
    useCase: { kind: 'technical', caseId: to, parameters: {} },
  };
  return applyTechnicalFacts(opened, to, evidence).state;
}

/** Jawaban kartu: ID kasus yang dipilih. Selain kasus yang berjalan atau yang ditawarkan, diabaikan. */
export function applyCaseSwitchAnswer(
  state: RequirementState,
  option: string,
): { readonly state: RequirementState; readonly changed: boolean; readonly switched: boolean } {
  const current = running(state);
  const offer = current?.switchOffer;
  if (!current || !offer || offer.declined) return { state, changed: false, switched: false };
  if (option === offer.caseId && isTechnicalTrackCase(option)) {
    return { state: switchCase(state, option), changed: true, switched: true };
  }
  if (option !== current.caseId) return { state, changed: false, switched: false };
  const useCase: TechnicalUseCase = { ...current, switchOffer: { ...offer, declined: true } };
  return { state: { ...state, useCase }, changed: true, switched: false };
}

/** Kartu pilihan: kasus yang berjalan lebih dulu, lalu kasus yang baru disebut. */
export function caseSwitchCard(
  state: RequirementState,
  locale: Locale = DEFAULT_LOCALE,
): AssistantCard | null {
  const current = running(state);
  const to = current?.switchOffer?.caseId;
  if (!current || to === undefined || !isCaseId(to) || current.switchOffer?.declined) return null;
  const options = [current.caseId, to];
  return {
    kind: 'clarification',
    questions: [
      {
        id: CASE_SWITCH_ID,
        question: locale === 'en' ? 'Which one shall we work on?' : 'Mana yang mau dilanjutkan?',
        options,
        optionLabels: options.map((id) => caseProfileLabel(id, locale)),
        allowUnknown: false,
      },
    ],
  };
}

/** Gelembung di atas kartunya: mengapa ditanya, tanpa mengulang pilihannya. */
export function caseSwitchReply(locale: Locale = DEFAULT_LOCALE): string {
  return locale === 'en'
    ? 'That is sized differently from what we have been working on, so let me check which one you mean.'
    : 'Itu hitungannya berbeda dari yang sedang kita bahas, jadi saya pastikan dulu maksudnya yang mana.';
}

/** Nama kasus yang dipilih, untuk gelembung pengguna; `null` bila bukan ID kasus. */
export function caseSwitchAnswerLabel(
  option: string,
  locale: Locale = DEFAULT_LOCALE,
): string | null {
  return isCaseId(option) ? caseProfileLabel(option, locale) : null;
}
