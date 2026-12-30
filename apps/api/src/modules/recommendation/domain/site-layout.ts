/**
 * Denah cluster atau kolam yang digeser pengguna (permintaan pemilik 2026-12-26: "skemanya bisa digeser-geser
 * sesuai denah yang dimau"). Denahnya disimpan di kasusnya dan panjang jalur ikut denah itu, jadi
 * gambar, ukuran pipa, dan daftar belanja lahir dari sumber yang sama. **Fungsi murni.**
 */
import {
  isPondPlan,
  measurePondPlan,
  measureSitePlan,
  type PlanPoint,
  type SitePlanLayout,
} from '@snouty/engineering';
import type { RequirementState, TechnicalUseCase } from '@snouty/shared-types';

export class SiteLayoutRejectedError extends Error {
  readonly code = 'VALIDATION_FAILED' as const;

  constructor(message: string) {
    super(message);
    this.name = 'SiteLayoutRejectedError';
  }
}

const MIN_MAIN_LENGTH_M = 1;

/** Denah kolam membawa garis saluran buangnya; denah cluster tidak. */
export type ArrangedLayout = SitePlanLayout & {
  readonly channel?: readonly PlanPoint[] | undefined;
};

function clusterOf(state: RequirementState): TechnicalUseCase {
  const useCase = state.useCase;
  if (useCase?.kind !== 'technical' || useCase.caseId !== 'residential_cluster') {
    throw new SiteLayoutRejectedError('Denah hanya bisa diatur untuk cluster perumahan dan kolam.');
  }
  return useCase;
}

/** Jumlah rumah yang tercatat; nama parameternya bergantung kata yang dipakai pengguna. */
export function clusterHouses(useCase: TechnicalUseCase): number | null {
  const value = (
    useCase.parameters['number_of_connections'] ?? useCase.parameters['number_of_units']
  )?.value;
  return typeof value === 'number' ? Math.max(1, Math.round(value)) : null;
}

/** State dengan denah baru; `null` mengembalikan denah awal dan panjang jalur yang dulu disebut. */
export function withSiteLayout(
  state: RequirementState,
  layout: ArrangedLayout | null,
): RequirementState {
  if (state.useCase?.kind === 'technical' && state.useCase.caseId === 'fish_pond') {
    return withPondLayout(state, state.useCase, layout);
  }
  const useCase = clusterOf(state);
  const route = useCase.parameters['route_length'];
  if (route === undefined || typeof route.value !== 'number') {
    throw new SiteLayoutRejectedError('Panjang jalurnya belum disebut.');
  }
  const stated = useCase.siteLayout?.statedRouteLengthM ?? route.value;
  const rest = Object.fromEntries(
    Object.entries(useCase).filter(([key]) => key !== 'siteLayout'),
  ) as unknown as Omit<TechnicalUseCase, 'siteLayout'>;
  if (layout === null) {
    return {
      ...state,
      useCase: {
        ...rest,
        parameters: { ...useCase.parameters, route_length: { ...route, value: stated } },
      },
    };
  }
  if (layout.houses.length !== clusterHouses(useCase)) {
    throw new SiteLayoutRejectedError('Jumlah rumah di denah tidak sama dengan kebutuhannya.');
  }
  const { mainLengthM } = measureSitePlan(layout);
  if (mainLengthM < MIN_MAIN_LENGTH_M) {
    throw new SiteLayoutRejectedError('Pipa utamanya terlalu pendek.');
  }
  return {
    ...state,
    useCase: {
      ...rest,
      parameters: { ...useCase.parameters, route_length: { ...route, value: mainLengthM } },
      siteLayout: { main: layout.main, houses: layout.houses, statedRouteLengthM: stated },
    },
  };
}

/**
 * Kolam: jarak sumbernya ikut denah hanya bila memang pernah disebut. Yang belum disebut tetap
 * anggapan, dan anggapan itu gugur di hitungannya begitu denahnya diatur.
 */
function withPondLayout(
  state: RequirementState,
  useCase: TechnicalUseCase,
  layout: ArrangedLayout | null,
): RequirementState {
  const { siteLayout: current, ...rest } = useCase;
  const route = useCase.parameters['route_length'];
  const stated =
    current?.statedRouteLengthM ?? (typeof route?.value === 'number' ? route.value : undefined);
  const parametersWith = (value: number | undefined) =>
    route === undefined || value === undefined
      ? useCase.parameters
      : { ...useCase.parameters, route_length: { ...route, value } };
  if (layout === null) {
    return { ...state, useCase: { ...rest, parameters: parametersWith(stated) } };
  }
  const number = (key: 'number_of_ponds' | 'pond_length' | 'pond_width') => {
    const value = useCase.parameters[key]?.value;
    return typeof value === 'number' ? value : undefined;
  };
  const [lengthM, widthM] = [number('pond_length'), number('pond_width')];
  if (!isPondPlan(layout) || lengthM === undefined || widthM === undefined) {
    throw new SiteLayoutRejectedError('Denah kolamnya belum lengkap.');
  }
  if (layout.houses.length !== Math.max(1, Math.round(number('number_of_ponds') ?? 1))) {
    throw new SiteLayoutRejectedError('Jumlah kolam di denah tidak sama dengan kebutuhannya.');
  }
  // Kedalaman tidak memengaruhi jarak mendatar.
  const measure = measurePondPlan(layout, { lengthM, widthM, depthM: 1 });
  if (measure.mainLengthM < MIN_MAIN_LENGTH_M) {
    throw new SiteLayoutRejectedError('Pipa masuknya terlalu pendek.');
  }
  return {
    ...state,
    useCase: {
      ...rest,
      parameters: parametersWith(Math.max(MIN_MAIN_LENGTH_M, measure.approachM)),
      siteLayout: {
        main: layout.main,
        houses: layout.houses,
        channel: layout.channel,
        ...(stated !== undefined ? { statedRouteLengthM: stated } : {}),
      },
    },
  };
}
