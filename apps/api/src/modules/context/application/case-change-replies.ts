/**
 * Balasan atas ubahan yang diketik setelah hitungannya ada (P42-58): toren yang dinaikkan atau
 * dipindah, dan bahan pipa yang dipilih untuk sebuah bangunan. Angkanya dari state dan hitungan.
 */
import { computeSolution, type SolutionResult } from '@snouty/engineering';
import type { Locale, RequirementState } from '@snouty/shared-types';
import type { MessageUnderstanding } from '../../understanding/application/message-understanding.js';
import type { ActiveSolution } from '../domain/active-solution.port.js';
import { solutionInputFrom } from '../domain/solution-input.js';
import type { TankChange } from '../domain/tank-change.js';
import { materialFitReply, materialsFor } from './pipe-knowledge.js';

const number = (n: number, locale: Locale) =>
  n.toLocaleString(locale === 'en' ? 'en-US' : 'id-ID', { maximumFractionDigits: 2 });

/** Dudukan yang dibutuhkan supaya titik air tertinggi cukup tekanannya, bila hitungannya menyebutnya. */
function neededStand(solution: ActiveSolution | null, locale: Locale): string {
  const needed = (solution?.recommendation.needs ?? []).find(
    (n) => n.kind === 'booster_pump',
  )?.minimumStandM;
  if (needed === undefined) return '';
  return locale === 'en'
    ? ` For enough pressure without a booster pump it needs ${number(needed, locale)} m above the roof.`
    : ` Supaya tekanannya cukup tanpa pompa pendorong, dudukannya perlu ${number(needed, locale)} m di atas atap.`;
}

function computed(state: RequirementState, locale: Locale): SolutionResult | null {
  try {
    return computeSolution(solutionInputFrom(state), locale, state.assumptionOverrides ?? {});
  } catch {
    return null;
  }
}

/** Simulasi tinggi toren: tekanan dan ukuran pipanya dari engine yang sama dengan layar solusi. */
function trialReply(state: RequirementState, standM: number, locale: Locale): string {
  const en = locale === 'en';
  const height = `${number(standM, locale)} m`;
  const offer = en
    ? `If you want to use it, write "raise the tank to ${height}" and I will recalculate.`
    : `Kalau mau dipakai, tulis "naikin torennya jadi ${height}", nanti saya hitung ulang.`;
  const result = computed(state, locale);
  const bar = result?.supply.gravityResidualBar ?? null;
  if (result === null || bar === null) return offer;
  const pressure = en
    ? `With the tank ${height} above the roof, the highest outlet gets ${number(bar, locale)} bar.`
    : `Kalau torennya ${height} di atas atap, titik air tertinggi dapat ${number(bar, locale)} bar.`;
  const needed = result.supply.gravityRemedy?.minimumStandM;
  const verdict = !result.boosterPumpNeeded
    ? en
      ? `That is enough without a booster pump, with a ${result.mainSize} main pipe.`
      : `Itu cukup tanpa pompa pendorong, dengan pipa utama ${result.mainSize}.`
    : en
      ? `That is still not enough: ${needed === undefined ? 'it needs a booster pump' : `raise it to ${number(needed, locale)} m or fit a booster pump`}.`
      : `Itu masih kurang: ${needed === undefined ? 'perlu pompa pendorong' : `naikkan sampai ${number(needed, locale)} m atau pasang pompa pendorong`}.`;
  return `${pressure} ${verdict}\n\n${offer}`;
}

export function tankChangeReply(
  change: TankChange,
  solution: ActiveSolution | null,
  locale: Locale,
): string {
  const en = locale === 'en';
  const m = (n: number) => `${number(n, locale)} m`;
  switch (change.kind) {
    case 'trial':
      return trialReply(change.state, change.standM, locale);
    case 'moved':
      return en
        ? `Done: the tank now stands ${m(change.standM)} above the roof (it was ${m(change.previousM)}), about ${m(change.fromGroundM)} from the ground. I'm recalculating with that.`
        : `Oke, dudukan torennya jadi ${m(change.standM)} di atas atap (tadinya ${m(change.previousM)}), kira-kira ${m(change.fromGroundM)} dari tanah. Saya hitung ulang dengan tinggi itu.`;
    case 'same':
      return en
        ? `The tank is already calculated at ${m(change.standM)} above the roof, so the result stays the same.${neededStand(solution, locale)}`
        : `Torennya memang sudah dihitung ${m(change.standM)} di atas atap, jadi hasilnya tetap.${neededStand(solution, locale)}`;
    case 'height_missing':
      return en
        ? 'How many metres above the roof should the tank stand?'
        : 'Mau dibuat berapa meter dudukan torennya di atas atap?';
    case 'out_of_range':
      return en
        ? `The tank stand can be calculated from just above the roof up to ${m(change.maxM)}. What height should I use?`
        : `Dudukan toren bisa dihitung mulai dari sedikit di atas atap sampai ${m(change.maxM)}. Mau pakai tinggi berapa?`;
    case 'on_roof_slab':
      return en
        ? `On this building floor ${change.level} is the roof slab, and that is where the tank already is, on a ${m(change.standM)} stand.${neededStand(solution, locale)}`
        : `Lantai ${change.level} di bangunan ini adalah dak atapnya, dan torennya memang dihitung di sana dengan dudukan ${m(change.standM)}.${neededStand(solution, locale)}`;
    case 'inside_building':
      return en
        ? `A tank on floor ${change.level} is too low to feed the top-floor outlets by gravity, so it needs a booster pump. If that is the plan, write "the tank is on the ground" and I will calculate it with a pump.`
        : `Toren di lantai ${change.level} terlalu rendah untuk mengalirkan air sendiri ke lantai teratas, jadi perlu pompa pendorong. Kalau memang mau begitu, tulis "torennya di bawah", nanti saya hitung dengan pompa.`;
    case 'above_building':
      return en
        ? `This building is recorded with ${change.floors} floors, so there is no floor ${change.level} yet. If a floor is being added, tell me the new number of floors; if only the tank goes up, tell me how many metres above the roof.`
        : `Bangunannya tercatat ${change.floors} lantai, jadi belum ada lantai ${change.level}. Kalau lantainya memang ditambah, sebut jumlah lantai barunya; kalau hanya torennya yang naik, sebut berapa meter di atas atap.`;
  }
}

/**
 * "Pakai hdpe aja" untuk sebuah bangunan. Hitungan bangunan memakai PVC (OQ-114), jadi pilihannya
 * dijawab terus terang, bukan dengan nasihat umum yang membuat bahannya terlihat sudah diganti.
 */
export function houseMaterialReply(
  state: RequirementState,
  u: MessageUnderstanding | undefined,
  locale: Locale,
): string | null {
  if (state.useCase !== undefined || state.building.type.value === null) return null;
  const chosen = u?.chosenMaterial ?? null;
  if (chosen === null) return null;
  const [material] = materialsFor([chosen]);
  if (material === undefined || material.family === 'PVC') return null;
  if (material.replacedBy !== undefined) return materialFitReply([material], locale);
  return locale === 'en'
    ? `The pipes for this building are calculated in PVC, and that result stays as it is. ${material.en.label} is at its best for ${material.en.bestFor}, and less suited to ${material.en.notFor}.\n\nIf you still want ${material.en.label}, Pralon's technical team can work it out with you.`
    : `Pipa untuk bangunan ini saya hitung dengan PVC, dan hasilnya tetap itu. ${material.label} paling pas untuk ${material.bestFor}, dan kurang cocok untuk ${material.notFor}.\n\nKalau tetap mau ${material.label}, tim teknis Pralon bisa bantu menghitungkannya.`;
}
