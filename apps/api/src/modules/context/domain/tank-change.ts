/**
 * Ubahan toren atap yang diketik di chat (P42-58): "naikin torennya jadi 3 meter", "torennya
 * pindahin ke lantai 3". Bahwa pesannya MEMINTA perubahan dikenali modul `understanding` dari
 * contoh; di sini hanya angkanya yang dibaca dan diterjemahkan ke dudukan di atas atap — asumsi
 * `TANK_STAND_1M`, nilai yang sama dengan yang bisa diubah di layar solusi. **Fungsi murni.**
 */
import { assumption } from '@snouty/engineering';
import type { RequirementState } from '@snouty/shared-types';
import type { CaseChangeLabel } from '../../understanding/domain/labels.js';
import { floorNamedAsPlace } from '../application/extraction-to-updates.js';

const STAND_ID = 'TANK_STAND_1M';
/** Batas dudukan yang masih dihitung engine (ENG-703, ENG-711). */
const MAX_STAND_M = 15;
/** Lantai yang disebut dibaca apa adanya, juga bila melebihi lantai bangunannya. */
const ANY_FLOOR = 99;

export type TankChange =
  | {
      readonly kind: 'moved';
      readonly state: RequirementState;
      readonly standM: number;
      readonly previousM: number;
      readonly fromGroundM: number;
    }
  | {
      readonly kind: 'trial';
      /** Kasus dengan tinggi yang ditanyakan — untuk dihitung, tidak untuk disimpan. */
      readonly state: RequirementState;
      readonly standM: number;
    }
  | { readonly kind: 'same'; readonly standM: number }
  | { readonly kind: 'height_missing' }
  | { readonly kind: 'out_of_range'; readonly maxM: number }
  | { readonly kind: 'on_roof_slab'; readonly level: number; readonly standM: number }
  | { readonly kind: 'inside_building'; readonly level: number }
  | { readonly kind: 'above_building'; readonly level: number; readonly floors: number };

const TANK_CHANGES: ReadonlySet<CaseChangeLabel> = new Set([
  'tank_set',
  'tank_raise',
  'tank_lower',
  'tank_floor',
  'tank_what_if',
]);

/** Ubahan toren yang berlaku untuk kasus ini: bangunan dengan toren atap. */
export function changesRoofTank(
  state: RequirementState,
  change: CaseChangeLabel | null,
  message: string,
): boolean {
  return (
    change !== null &&
    TANK_CHANGES.has(change) &&
    state.useCase === undefined &&
    state.water.source.value === 'rooftop_tank' &&
    typeof state.building.floors.value === 'number' &&
    // Pertanyaan tanpa tinggi dan tanpa lantai tidak punya apa pun untuk disimulasikan.
    (change !== 'tank_what_if' ||
      metresIn(message) !== null ||
      floorNamedAsPlace(message, ANY_FLOOR) !== undefined)
  );
}

/** Panjang bersatuan meter atau sentimeter di pesan; `null` bila tidak ada. */
function metresIn(message: string): number | null {
  const hit = /(\d+(?:[.,]\d+)?)\s*(meters?|metres?|mtr|m|cm)\b/i.exec(message);
  if (hit === null) return null;
  const amount = Number(hit[1]!.replace(',', '.'));
  return hit[2]!.toLowerCase() === 'cm' ? amount / 100 : amount;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function tankChangeOf(
  state: RequirementState,
  change: CaseChangeLabel | null,
  message: string,
): TankChange | null {
  if (!changesRoofTank(state, change, message)) return null;
  const floors = state.building.floors.value!;
  const standM = state.assumptionOverrides?.[STAND_ID] ?? (assumption(STAND_ID).value as number);

  const asks = change === 'tank_what_if';
  if (change === 'tank_floor' || (asks && metresIn(message) === null)) {
    const level = floorNamedAsPlace(message, ANY_FLOOR)?.level;
    if (level === undefined) return { kind: 'height_missing' };
    if (level <= floors) return { kind: 'inside_building', level };
    return level === floors + 1
      ? { kind: 'on_roof_slab', level, standM }
      : { kind: 'above_building', level, floors };
  }

  const metres = metresIn(message);
  if (metres === null) return { kind: 'height_missing' };
  const floorHeightM =
    state.building.floorHeightM.value ?? (assumption('FLOOR_HEIGHT_3_5M').value as number);
  const roofM = floors * floorHeightM;
  const next =
    change === 'tank_raise'
      ? standM + metres
      : change === 'tank_lower'
        ? standM - metres
        : // Lebih tinggi dari atapnya sendiri: tinggi dari tanah, bukan tiang setinggi rumah.
          metres > roofM
          ? metres - roofM
          : metres;
  if (!(next > 0 && next <= MAX_STAND_M)) return { kind: 'out_of_range', maxM: MAX_STAND_M };
  const stand = round2(next);
  if (stand === standM) return { kind: 'same', standM };
  const raised: RequirementState = {
    ...state,
    assumptionOverrides: { ...state.assumptionOverrides, [STAND_ID]: stand },
  };
  if (asks) return { kind: 'trial', state: raised, standM: stand };
  return {
    kind: 'moved',
    state: raised,
    standM: stand,
    previousM: standM,
    fromGroundM: round2(roofM + stand),
  };
}
