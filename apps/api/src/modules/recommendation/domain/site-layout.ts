/**
 * Denah cluster yang digeser pengguna (permintaan pemilik 2026-12-26: "skemanya bisa digeser-geser
 * sesuai denah yang dimau"). Denahnya disimpan di kasusnya dan panjang jalur ikut denah itu, jadi
 * gambar, ukuran pipa, dan daftar belanja lahir dari sumber yang sama. **Fungsi murni.**
 */
import { measureSitePlan, type SitePlanLayout } from '@snouty/engineering';
import type { RequirementState, TechnicalUseCase } from '@snouty/shared-types';

export class SiteLayoutRejectedError extends Error {
  readonly code = 'VALIDATION_FAILED' as const;

  constructor(message: string) {
    super(message);
    this.name = 'SiteLayoutRejectedError';
  }
}

const MIN_MAIN_LENGTH_M = 1;

function clusterOf(state: RequirementState): TechnicalUseCase {
  const useCase = state.useCase;
  if (useCase?.kind !== 'technical' || useCase.caseId !== 'residential_cluster') {
    throw new SiteLayoutRejectedError('Denah hanya bisa diatur untuk cluster perumahan.');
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
  layout: SitePlanLayout | null,
): RequirementState {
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
