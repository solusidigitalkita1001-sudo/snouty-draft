/**
 * AnalysisService — menjalankan sisa pipeline setelah data inti lengkap.
 * docs/API_CONTRACTS.md §3 (lima tahap) · docs/CONTEXT_ENGINE.md §3.
 *
 * Empat tahap terakhir dipancarkan di sini, dan masing-masing menandai **batas nyata**:
 * `ANALYZING_INSTALLATION` saat aturan teknik selesai dievaluasi, `MATCHING_PRODUCTS`
 * saat pencocokan katalog selesai, `COMPOSING` saat rekomendasi dirakit dan disimpan,
 * `PREPARING_SCHEMATIC` saat topologi terbentuk. Tidak ada timer — kalau sebuah tahap
 * tidak punya pekerjaan nyata, ia tidak dipancarkan.
 *
 * Katalog adalah sumber kebenaran produk: versi aktif dibaca sekali dan **dibekukan**
 * ke dalam rekomendasi, sehingga promosi katalog setelahnya tidak mengubah arti laporan
 * yang sudah jadi.
 */

import { Inject, Injectable } from '@nestjs/common';
import type {
  AssistantStreamEvent,
  Assumption,
  MainSizeChoices,
  ScenarioComparison,
  BomSystem,
  Locale,
  Recommendation,
  RequirementState,
} from '@snouty/shared-types';
import {
  DEFAULT_LOCALE,
  PipeSize,
  type Product,
  type SelectedProduct,
  type SystemRole,
} from '@snouty/shared-types';
import {
  buildSchematic,
  computeIrrigation,
  computeGravity,
  computeHouseDrainage,
  computeBuildingWater,
  computeNetwork,
  computeRenovation,
  computeHydroponic,
  computePond,
  computePressurized,
  computeSolution,
  type BuildingWaterInput,
  type CalculationTrace,
  type FlowSchematicShape,
  type HydroponicInput,
  type GravityInput,
  type HouseDrainageResult,
  type NetworkInput,
  type PondInput,
  CaseInputInvalidError,
} from '@snouty/engineering';
import { floorHeightOutOfRange } from '../../context/domain/completeness.js';
import { outlierAssumptions } from '../../context/domain/plausibility.js';
import { planOf, solutionInputFrom } from '../../context/domain/solution-input.js';
import {
  appliedAssumptionsToView,
  engineeringStateFrom,
  irrigationFieldFor,
} from '../domain/engineering-state.js';
import { irrigationInputFrom } from '../domain/irrigation-input.js';
import {
  buildingAssumptions,
  buildingBomItems,
  buildingHighlights,
  buildingProse,
  buildingStats,
  buildingSystemLines,
  buildingWaterInputFrom,
  familyOf,
} from '../domain/building-water-view.js';
import { stockLengthOf, type StockLength } from '../domain/pipe-quantity.js';
import { DRAINAGE_FAMILY, withHouseDrainage } from '../domain/house-drainage-view.js';
import { mergeBomBySku } from '../domain/bom-merge.js';
import { needsFrom } from '../domain/solution-needs.js';
import { tankStandViewFrom } from '../domain/tank-stand-view.js';
import {
  existingPipeFamilyOf,
  renovationFactsFrom,
  withRenovation,
  type RenovationContext,
  type RenovationFacts,
} from '../domain/renovation-view.js';
import { extensionOnly } from '../domain/extension-view.js';
import {
  waterSupplyBomItems,
  waterSupplyHighlights,
  waterSupplyProse,
  waterSupplySystemLines,
} from '../domain/water-supply-view.js';
import { compareScenarios } from '../domain/scenarios.js';
import { firstSentences } from '../domain/summary-length.js';
import {
  drainFittingNeeds,
  fittingBomRows,
  inspectionChamberRows,
  fittingKey,
  pendingNeeds,
  pendingRows,
  stopValveRow,
  socketNeeds,
  socketRows,
  type SocketNeed,
  type PendingNeed,
  supplyFittingNeeds,
  type FittingNeed,
} from '../domain/fitting-bom.js';
import {
  gravityAssumptionsFrom,
  gravityBomItemsFrom,
  gravityOverCapacity,
  gravityHighlights,
  gravityLegacyStats,
  gravityPlanFrom,
  gravityProse,
  gravitySystemLinesFrom,
  networkInputFrom,
  type GravityPlan,
} from '../domain/gravity-view.js';
import {
  pressurizedAssumptionsFrom,
  pressurizedBomItemsFrom,
  pressurizedHighlights,
  pressurizedLegacyStats,
  pressurizedPlanFrom,
  pressurizedProse,
  pressurizedSystemLinesFrom,
  type PressurizedPlan,
} from '../domain/pressurized-view.js';
import {
  hydroponicAssumptionsFrom,
  hydroponicBomItemsFrom,
  hydroponicHighlights,
  hydroponicInputFrom,
  hydroponicLegacyStats,
  hydroponicProse,
  hydroponicSystemLinesFrom,
} from '../domain/hydroponic-view.js';
import {
  pondAssumptionsFrom,
  pondBomItemsFrom,
  pondHighlights,
  pondInputFrom,
  pondLegacyStats,
  pondProse,
  pondSystemLinesFrom,
} from '../domain/pond-view.js';
import {
  irrigationAssumptionsFrom,
  irrigationBomItemsFrom,
  irrigationProse,
  irrigationStatsFrom,
  irrigationSystemLinesFrom,
  legacyStatsFrom,
} from '../domain/irrigation-view.js';
import {
  CATALOG_REPOSITORY,
  type CatalogRepository,
} from '../../product-catalog/domain/catalog.repository.js';
import { ConversationService } from '../../conversation/application/conversation.service.js';
import type { CatalogQueryService } from '../../product-catalog/application/catalog-query.service.js';
import { CatalogUnavailableError as CatalogReadUnavailableError } from '../../product-catalog/domain/catalog.errors.js';
import { ulid } from '../../../shared/ulid.js';
import {
  NO_SIGNATURES,
  signedOverall,
  signedProvenance,
  signedStatusFrom,
  type RuleDecisionSource,
  type SignedStatusLookup,
} from '../domain/signed-rules.js';
import {
  assembleRecommendation,
  withPrintedMaterialCount,
  type ProseWriter,
} from './recommendation-assembler.js';
import {
  fittingRequirement,
  matchProducts,
  pipeRequirement,
  requirementsFrom,
  type RoleRequirement,
} from '../domain/product-matcher.js';
import type { IdentifiedTrace, TeeBom } from '../domain/solution-view.js';
import { composeResponse } from '../domain/response-composer.js';
import { flowSchematicFor, networkFamilyOf, networkSourceOf } from '../domain/flow-schematic.js';
import {
  clusterBomItems,
  clusterHighlights,
  clusterProse,
  clusterStats,
  clusterSystemLines,
  clusterTeeSize,
} from '../domain/cluster-view.js';
import { fittingKindOf } from '../../product-catalog/domain/product-types.js';
import {
  SiteLayoutRejectedError,
  withSiteLayout,
  type ArrangedLayout,
} from '../domain/site-layout.js';
import { mainSizeChoices } from '../domain/main-size.js';
import { withCalculationSteps } from '../domain/calculation-steps.js';
import {
  AssumptionValueRejectedError,
  overridesOf,
  withAssumptionOverride,
  withAssumptionSources,
  withEditableAssumptions,
} from '../domain/assumption-overrides.js';
import { streamedEvents, type EventSink } from '../../../shared/sse/event-stream.js';
import {
  RECOMMENDATION_REPOSITORY,
  type RecommendationRepository,
} from '../domain/recommendation.repository.js';

/**
 * Membentuk topologi skema dari state + hasil engine. Diekspor karena **tidak disimpan**:
 * skema diturunkan deterministik, jadi endpoint skema membentuknya ulang dari snapshot
 * yang tersimpan alih-alih menyalinnya ke basis data. Itu juga yang membuat skenario
 * "bagaimana kalau" hanya perhitungan ulang (docs/SCHEMATIC_ENGINE.md §1, §6).
 */
export function schematicFor(
  state: RequirementState,
  catalogVersionLabel: string,
  now: string,
  signedStatus: SignedStatusLookup = NO_SIGNATURES,
): ReturnType<typeof buildSchematic> {
  // Hasil engine yang sama dengan layar solusi dan laporan: asumsi yang diganti pengguna ikut,
  // ukuran cabang dari engine (dulu tetap 3/4").
  const solution = computeSolution(solutionInputFrom(state), undefined, overridesOf(state));
  return buildSchematic({
    floors: state.building.floors.value ?? 1,
    floorHeightM: solution.floorHeightM,
    /**
     * Asumsi bila pengguna **tidak menyatakannya**, bukan hanya bila default sudah
     * ditulis ke state. Keduanya berbeda: field yang belum pernah disentuh bernilai
     * `null` dengan source `inferred`, lalu engine memakai ENG-004 — tetap asumsi.
     * Memeriksa `=== 'default_applied'` saja membuat blok judul gambar menulis
     * "3,50 M" tanpa "· ASUMSI", yakni berbohong tentang asal angkanya.
     */
    floorHeightIsDefault: state.building.floorHeightM.value === null,
    waterSource: (state.water.source.value ?? 'rooftop_tank') as 'rooftop_tank',
    branchSize: solution.branchSize,
    mainSize: solution.mainSize,
    fixtureSize: solution.fixtureConnectionSize,
    floorsPlan: solution.floorsPlan,
    // Tempat ibadah: deret keran wudhu dan urinoir di lantai dasar.
    ...(solution.wudhu
      ? { wudhuRows: solution.wudhu.rows.map((r) => ({ taps: r.taps, size: r.size })) }
      : {}),
    ...(isPublicRestroom(state) ? { urinals: state.fixtures.urinals?.value ?? 0 } : {}),
    /**
     * Status gambar setelah tanda tangan ahli dibaca (P31-87). Tanpa ini gambarnya
     * mewarisi status yang tertulis di kode engine, jadi ia tetap berbunyi asumsi
     * walau baris yang memakai aturan yang sama sudah naik ke estimasi.
     */
    provenance: signedOverall(solution, signedStatus),
    catalogVersionLabel,
    now,
  });
}

/** Tempat ibadah dan sekolah/klinik: toilet umum (urinoir, tanpa dapur kecuali disebut). */
function isPublicRestroom(state: RequirementState): boolean {
  const type = state.building.type.value;
  return type === 'place_of_worship' || type === 'public_building' || type === 'light_commercial';
}

/**
 * Peruntukan tiap produk dalam bahasa percakapan (TC-H-05/06): satu SKU bisa punya beberapa
 * peruntukan, dan `role` saja tidak membedakan pipa utama air bersih dari jalur air kotor.
 */
/** Peruntukan + sistem tiap produk rumah; sistem membagi BOQ dan tab Produk (DD-01). */
const PURPOSE = {
  main: { id: 'Pipa utama', en: 'Main line', system: 'clean_water' },
  riser: { id: 'Riser', en: 'Riser', system: 'clean_water' },
  branch: { id: 'Cabang', en: 'Branch', system: 'clean_water' },
  fixture: { id: 'Sambungan ke alat', en: 'Fixture connection', system: 'clean_water' },
  fitting: { id: 'Sambungan', en: 'Fitting', system: 'clean_water' },
  teeJoint: { id: 'Sambungan cabang', en: 'Branch take-off', system: 'clean_water' },
  tankFill: { id: 'Pengisi toren', en: 'Tank fill', system: 'clean_water' },
  soil: { id: 'Air kotor', en: 'Soil line', system: 'soil' },
  waste: { id: 'Air bekas', en: 'Waste line', system: 'waste' },
  soilJoint: { id: 'Sambungan air kotor', en: 'Soil line junction', system: 'soil' },
  soilVent: { id: 'Ventilasi air kotor', en: 'Soil vent', system: 'soil' },
  wasteVent: { id: 'Ventilasi air bekas', en: 'Waste vent', system: 'waste' },
  wudhuRow: { id: 'Deret wudhu', en: 'Ablution row', system: 'clean_water' },
  wudhuTrough: { id: 'Talang wudhu', en: 'Ablution trough', system: 'waste' },
} as const satisfies Record<string, { id: string; en: string; system: BomSystem }>;

function withPurpose(
  product: SelectedProduct,
  purpose: { readonly id: string; readonly en: string; readonly system: BomSystem },
  locale: Locale,
): SelectedProduct {
  return {
    ...product,
    purpose: locale === 'en' ? purpose.en : purpose.id,
    system: purpose.system,
  };
}

function pendingKey(need: PendingNeed): string {
  return `${need.system}|${need.kind ?? ''}|${need.size}`;
}

function socketKey(need: SocketNeed): string {
  return `${need.system}|${need.size}`;
}

/** Satu produk per SKU dari peta fitting (beberapa jenis/ukuran bisa jatuh ke SKU yang sama). */
function uniqueProducts(fitted: ReadonlyMap<string, SelectedProduct>): readonly SelectedProduct[] {
  const seen = new Set<string>();
  return [...fitted.values()].filter((p) => !seen.has(p.productId) && seen.add(p.productId));
}

/** Fitting cabang terpilih: produk untuk kartu, baris material untuk BOM. */
interface TeeFitting {
  readonly product: SelectedProduct;
  readonly bom: TeeBom;
}

/** Keluarga produk per peran. Nilai sementara sampai katalog nyata ada (OQ-07). */
const PIPE_FAMILY = 'PVC AW';

export class CatalogUnavailableError extends Error {
  constructor() {
    super('tidak ada versi katalog aktif');
    this.name = 'CatalogUnavailableError';
  }
}

@Injectable()
export class AnalysisService {
  constructor(
    @Inject(CATALOG_REPOSITORY) private readonly catalog: CatalogRepository,
    @Inject(RECOMMENDATION_REPOSITORY) private readonly repository: RecommendationRepository,
    private readonly conversations: ConversationService,
    private readonly prose: ProseWriter | null = null,
    private readonly catalogQuery: Pick<
      CatalogQueryService,
      'activeVersion' | 'listProducts' | 'candidatesFor'
    >,
    /**
     * Tanda tangan ahli pipa Pralon atas aturan hitung (P31-83). Opsional supaya tes yang
     * sudah ada tetap berjalan tanpanya; tanpa tanda tangan, provenance jatuh ke apa yang
     * sudah diberikan engine — yaitu asumsi.
     */
    private readonly ruleDecisions: RuleDecisionSource | null = null,
  ) {}

  /**
   * Memberi tiap jejak hitung sebuah id, dan menaikkan provenance-nya bila aturannya sudah
   * ditandatangani. Satu-satunya tempat jejak engine menjadi jejak yang disimpan dan
   * ditampilkan, jadi tidak ada jalur yang melewatinya (P31-83).
   */
  private async identify(traces: readonly CalculationTrace[]): Promise<readonly IdentifiedTrace[]> {
    const signed = await this.signatures();
    return traces.map((trace) => ({
      ...trace,
      id: ulid(),
      provenance: signedProvenance(trace, signed),
    }));
  }

  /** Tanda tangan yang berlaku saat ini; tanpa sumbernya, tidak ada yang naik. */
  private async signatures(): Promise<SignedStatusLookup> {
    return signedStatusFrom((await this.ruleDecisions?.decisions()) ?? []);
  }

  /**
   * Topologi skema untuk sebuah rekomendasi. Label versi katalog **dicari**, bukan
   * memakai id-nya: blok judul gambar berbunyi "KATALOG v2.4" (docs/SCHEMATIC_ENGINE.md
   * §2), dan ULID di tempat itu tidak berarti apa pun bagi orang yang membaca gambarnya.
   */
  /**
   * Skema rekomendasi: kasus teknis dan irigasi → skema aliran dari hitungan kasusnya; bangunan →
   * skema lantai per lantai. Keduanya dibentuk ulang dari snapshot, tidak disimpan.
   */
  /**
   * "Coba ubah" (P17-08): bandingkan hasil sekarang dengan skenario, dihitung ulang engine dari
   * kebutuhan tersimpan. Hanya jalur bangunan dengan air bersih; selain itu `null`.
   */
  scenariosFor(state: RequirementState): ScenarioComparison | null {
    if (state.useCase !== undefined) return null;
    if (state.water.installationType.value === 'drainage') return null;
    return compareScenarios(solutionInputFrom(state), overridesOf(state));
  }

  /** Ukuran pipa utama yang bisa dipilih, dihitung ulang tanpa menyimpan (P42-40). */
  mainSizesFor(state: RequirementState): MainSizeChoices | null {
    return mainSizeChoices(state);
  }

  async schematicForRecommendation(
    state: RequirementState,
    catalogVersionId: string,
    now: string,
    locale: Locale = DEFAULT_LOCALE,
  ): Promise<ReturnType<typeof buildSchematic> | FlowSchematicShape> {
    const version = await this.catalog.findVersionById(catalogVersionId);
    const label = version?.label ?? 'TIDAK DIKETAHUI';
    const signed = await this.signatures();
    return (
      flowSchematicFor(state, label, locale, signed) ?? schematicFor(state, label, now, signed)
    );
  }

  /** Rekomendasi yang sama dibentuk ulang di bahasa lain; tidak ada yang disimpan (P42-46). */
  async rewordedIn(
    recommendation: Recommendation,
    state: RequirementState,
    requirementAssumptions: readonly Assumption[],
    locale: Locale,
  ): Promise<Recommendation | null> {
    let reworded: Recommendation | null = null;
    const unsaved: Pick<RecommendationRepository, 'save'> = {
      save: async (result) => {
        reworded = result;
      },
    };
    const preview = new AnalysisService(
      this.catalog,
      unsaved as RecommendationRepository,
      { markSolutionReady: async () => undefined } as unknown as ConversationService,
      null,
      this.catalogQuery,
      this.ruleDecisions,
    );
    await preview.run(
      recommendation.conversationId,
      recommendation.snapshotId,
      state,
      requirementAssumptions,
      recommendation.createdAt,
      undefined,
      locale,
    );
    return reworded;
  }

  /**
   * Menjalankan analisis dan mengembalikan event untuk dialirkan. Melempar
   * `CatalogUnavailableError` bila tidak ada katalog aktif — pemanggil menerjemahkannya
   * menjadi `error CATALOG_UNAVAILABLE` yang retryable, bukan menyembunyikan kegagalan.
   */
  async run(
    conversationId: string,
    snapshotId: string,
    state: RequirementState,
    requirementAssumptions: readonly Assumption[],
    now: string,
    emit?: EventSink,
    /** Bahasa percakapan (Fase 15): prosa model dan seluruh teks tampilan solusi. */
    locale: Locale = DEFAULT_LOCALE,
  ): Promise<readonly AssistantStreamEvent[]> {
    const events = streamedEvents(emit);
    // Angka di luar kewajaran yang tetap dihitung dicatat untuk diverifikasi (review putaran 3).
    requirementAssumptions = [...outlierAssumptions(state, locale), ...requirementAssumptions];

    // Jalur irigasi (OQ-47): mesin Kelompok E, perakitan sendiri, tanpa skema bangunan.
    if (state.useCase?.kind === 'irrigation') {
      return this.runIrrigation(
        conversationId,
        snapshotId,
        state,
        requirementAssumptions,
        now,
        emit,
        locale,
      );
    }
    // Kasus teknis umum (Fase 14) yang kalkulatornya ada: kolam/tambak (Kelompok G).
    if (state.useCase?.kind === 'technical') {
      const hydroponic = hydroponicInputFrom(state);
      if (hydroponic !== null)
        return this.runHydroponic(conversationId, snapshotId, state, hydroponic, now, emit, locale);
      const pondInput = pondInputFrom(state);
      if (pondInput !== null)
        return this.runPond(conversationId, snapshotId, state, pondInput, now, emit, locale);
      const plan = pressurizedPlanFrom(state);
      if (plan !== null)
        return this.runPressurized(conversationId, snapshotId, state, plan, now, emit, locale);
      const gravity = gravityPlanFrom(state);
      if (gravity !== null)
        return this.runGravity(conversationId, snapshotId, state, gravity, now, emit, locale);
      const network = networkInputFrom(state);
      if (network !== null)
        return this.runNetwork(conversationId, snapshotId, state, network, now, emit, locale);
      const building = buildingWaterInputFrom(state);
      if (building !== null)
        return this.runBuildingWater(
          conversationId,
          snapshotId,
          state,
          building,
          now,
          emit,
          locale,
        );
      throw new TechnicalCaseNotComputableError(state.useCase.caseId);
    }

    // Tinggi lantai yang disebut di luar 2–10 m tidak dihitung dan tidak diganti 3,5 m (TC-H-02):
    // pertanyaannya sudah diajukan di chat; analisis menolak sampai nilainya dikoreksi.
    const badFloorHeight = floorHeightOutOfRange(state);
    if (badFloorHeight !== null) {
      throw new CaseInputInvalidError([
        {
          parameter: 'building_height',
          message: `Tinggi tiap lantai ${badFloorHeight} m di luar rentang 2–10 m yang bisa dihitung.`,
          messageEn: `A floor height of ${badFloorHeight} m is outside the 2–10 m range that can be calculated.`,
        },
      ]);
    }

    // Data inti rumah yang belum diketahui tidak diganti nol: dulu "kamar mandi: Belum tahu" dihitung
    // 0 kamar mandi dan solusinya "1 titik air" (simulasi 2026-10-19). Nol yang DISEBUT tetap sah.
    const missingCore = [
      ...(state.building.floors.value === null
        ? [
            {
              parameter: 'building_floors' as const,
              id: 'jumlah lantai',
              en: 'the number of floors',
            },
          ]
        : []),
      // Tempat ibadah dan toilet umum dihitung dari kran wudhu/alat, bukan kamar mandi.
      ...(state.fixtures.bathrooms.value === null &&
      state.building.type.value !== 'place_of_worship' &&
      state.building.type.value !== 'public_building'
        ? [
            {
              parameter: 'bathrooms' as const,
              id: 'jumlah kamar mandi',
              en: 'the number of bathrooms',
            },
          ]
        : []),
    ];
    if (missingCore.length > 0) {
      throw new CaseInputInvalidError(
        missingCore.map((m) => ({
          parameter: m.parameter,
          message: `Ukuran pipanya baru bisa dihitung kalau ${m.id} diketahui.`,
          messageEn: `The pipe size can only be worked out once ${m.en} is known.`,
        })),
      );
    }

    // --- Tahap 2: aturan teknik ---
    events.push({ type: 'stage', stage: 'ANALYZING_INSTALLATION', status: 'active' });
    const solution = computeSolution(solutionInputFrom(state), locale, overridesOf(state));
    const traces: readonly IdentifiedTrace[] = await this.identify(solution.traces);
    events.push({
      type: 'stage',
      stage: 'ANALYZING_INSTALLATION',
      status: 'done',
      detail: `RISER + ${state.building.floors.value ?? 1} LANTAI`,
    });

    // --- Tahap 3: pencocokan katalog ---
    // Lewat `CatalogQueryService`, bukan repository: di sanalah pagar "katalog contoh
    // bukan katalog Pralon" (0013) hidup, dan rekomendasi tidak boleh melewatinya.
    events.push({ type: 'stage', stage: 'MATCHING_PRODUCTS', status: 'active' });
    let version;
    try {
      version = await this.catalogQuery.activeVersion();
    } catch (error) {
      events.push({ type: 'stage', stage: 'MATCHING_PRODUCTS', status: 'failed' });
      if (error instanceof CatalogReadUnavailableError) throw new CatalogUnavailableError();
      throw error;
    }

    const pipes = await this.matchRoles(
      requirementsFrom({
        mainSize: solution.mainSize,
        branchSizes: solution.branchGroups.map((g) => g.size),
        fixtureSize: solution.fixtureConnectionSize,
        pipeFamily: PIPE_FAMILY,
      }),
    );
    // Sambungan cabang ke pipa utama, per ukuran cabang (temuan laporan 0009).
    const tees = new Map<string, readonly TeeFitting[]>();
    for (const group of solution.branchGroups) {
      tees.set(group.size, await this.matchTee(solution.mainSize, group.size, PIPE_FAMILY));
    }
    const teeProducts = [...tees.values()]
      .flat()
      .map((t) => withPurpose(t.product, PURPOSE.teeJoint, locale));
    // Pipa pengisi toren: produk PVC AW seukuran asumsinya (ENG-706) — ikut daftar produk.
    const fillMatch = solution.tankFill
      ? await this.matchRoles([pipeRequirement('main', solution.tankFill.size, PIPE_FAMILY)])
      : null;
    // Pipa deret wudhu per ukuran (ENG-802) — produk PVC AW seperti cabang.
    const wudhuMatches = new Map<string, Awaited<ReturnType<typeof this.matchRoles>>>();
    for (const size of new Set(solution.wudhu?.rows.map((r) => r.size) ?? [])) {
      wudhuMatches.set(size, await this.matchRoles([pipeRequirement('branch', size, PIPE_FAMILY)]));
    }
    const match = {
      ...pipes,
      products: [
        ...pipes.products.map((p) => withPurpose(p, PURPOSE[p.role], locale)),
        ...teeProducts.filter(
          (p, i) => teeProducts.findIndex((q) => q.productId === p.productId) === i,
        ),
        ...(fillMatch?.products ?? []).map((p) => withPurpose(p, PURPOSE.tankFill, locale)),
        ...[...wudhuMatches.values()]
          .flatMap((m) => m.products)
          .map((p) => withPurpose(p, PURPOSE.wudhuRow, locale)),
      ],
    };
    events.push({
      type: 'stage',
      stage: 'MATCHING_PRODUCTS',
      status: 'done',
      detail: `${match.products.length} PRODUK`,
    });

    // --- Tahap 4: perakitan + penyimpanan ---
    events.push({ type: 'stage', stage: 'COMPOSING', status: 'active' });
    const assembled = await assembleRecommendation(
      {
        recommendationId: ulid(),
        conversationId,
        snapshotId,
        catalogVersionId: version.id,
        solution,
        traces,
        products: match.products,
        requirementAssumptions,
        mainStock: match.stockFor('main'),
        houseStocks: {
          branch: match.stockFor('branch'),
          branchFor: (size) => match.stockForSize('branch', size),
          fixture: match.stockFor('fixture'),
          teeFor: (branchSize) => (tees.get(branchSize) ?? []).map((t) => t.bom),
          fill: fillMatch?.stockFor('main') ?? null,
          wudhuFor: (size) => wudhuMatches.get(size)?.stockFor('branch') ?? null,
        },
        now,
        locale,
        replaceExisting:
          state.water.replaceExisting?.value === true ||
          state.water.workType?.value === 'replace_all',
      },
      this.prose,
    );
    // Pembuangan ("Pembuangan" atau "Keduanya") dihitung juga, bukan diteruskan ke tim teknis
    // (laporan pemilik 2026-10-12). Hanya pembuangan → jalur air bersih tidak ditampilkan.
    const installation = state.water.installationType.value;
    let recommendation = assembled.recommendation;
    let allTraces = traces;
    // Fitting air bersih (ENG-708, P18-01): baris BOQ + produk Pralon per jenis dan ukuran.
    if (installation !== 'drainage') {
      const needs = supplyFittingNeeds(solution);
      const fitted = await this.matchFittings(needs, PIPE_FAMILY, locale);
      // Sok antar batang pipa (masukan Leo 2026-10-22): jumlahnya dari sambungan tiap jalur,
      // jadi barisnya tidak lagi "dihitung saat pemasangan".
      const sockets = socketNeeds(recommendation.bom);
      const socketFitted = await this.matchSockets(sockets, PIPE_FAMILY, locale);
      // Dop dan stop kran air bersih punya angka sejak keputusan pemilik 2026-11-24 (ENG-715),
      // jadi barisnya tidak diulang tanpa angka. Yang tetap menyusul hanya lem.
      const pending = pendingNeeds(
        [{ system: 'clean_water', size: solution.mainSize }],
        sockets.map((need) => need.system),
        ['clean_water'],
      );
      const pendingFitted = await this.matchPending(pending, PIPE_FAMILY, locale);
      recommendation = {
        ...recommendation,
        bom: [
          ...recommendation.bom,
          ...fittingBomRows(needs, traces, locale, (n) => fitted.get(fittingKey(n))?.productId),
          ...socketRows(sockets, locale, (n) => socketFitted.get(socketKey(n))?.productId),
          stopValveRow(solution, traces, locale),
          ...pendingRows(pending, locale, (n) => pendingFitted.get(pendingKey(n))?.productId),
        ],
        products: [
          ...recommendation.products,
          ...[
            ...uniqueProducts(fitted),
            ...uniqueProducts(socketFitted),
            ...uniqueProducts(pendingFitted),
          ].filter((p, i, all) => all.findIndex((q) => q.productId === p.productId) === i),
        ],
      };
    }
    let drainageResult: HouseDrainageResult | null = null;
    if (installation === 'drainage' || installation === 'both') {
      const drainage = computeHouseDrainage(
        {
          bathrooms: state.fixtures.bathrooms.value ?? 0,
          basins: solution.floorsPlan.reduce((n, f) => n + f.basins, 0),
          // Sama dengan sisi air bersih: dapur yang belum disebut dianggap satu (HOUSE_KITCHEN_1);
          // tempat ibadah tanpa dapur (WORSHIP_KITCHEN_0).
          kitchens: state.fixtures.kitchens.value ?? (isPublicRestroom(state) ? 0 : 1),
          // Tempat ibadah: urinoir ke air kotor, satu talang per deret wudhu ke air bekas.
          ...(isPublicRestroom(state)
            ? {
                urinals: state.fixtures.urinals?.value ?? 0,
                wudhuRowFlowsLs: solution.wudhu?.rows.map((r) => r.flowLs) ?? [],
              }
            : {}),
          // Tujuan air bekas yang dipilih pengguna (temuan 10); kosong = yang paling lazim, dan itu
          // tampil sebagai anggapan, bukan diam-diam.
          greyWaterDestination: state.water.greyWaterDestination?.value ?? null,
          // Mesin cuci dan floor drain balkon: beban air bekas, sebarannya sama dengan sisi air
          // bersih (smoke test 13 Nov 2026, temuan 9).
          washingMachines: solution.floorsPlan.reduce((n, f) => n + (f.washingMachines ?? 0), 0),
          balconyFloorDrains: solution.floorsPlan.reduce(
            (n, f) => n + (f.balconyFloorDrains ?? 0),
            0,
          ),
          // Ukuran rumah → perkiraan panjang tiap jalur (ENG-603, P16-60); sisi terpanjang.
          layout: houseLayout(state, solution),
          // Sebaran lantai yang sama dengan air bersih — cabang per lantai dan pipa tegak (ENG-604).
          floors: solution.floorsPlan.map((f) => ({
            bathrooms: f.bathrooms,
            basins: f.basins,
            kitchens: f.kitchens,
            ...(f.washingMachines !== undefined ? { washingMachines: f.washingMachines } : {}),
            ...(f.balconyFloorDrains !== undefined
              ? { balconyFloorDrains: f.balconyFloorDrains }
              : {}),
          })),
        },
        locale,
        overridesOf(state),
      );
      const drainageTraces: readonly IdentifiedTrace[] = await this.identify(drainage.traces);
      const drainageMatch = await this.matchRoles([
        ...(drainage.soil ? [pipeRequirement('main', drainage.soil.size, DRAINAGE_FAMILY)] : []),
        ...(drainage.waste
          ? [pipeRequirement('branch', drainage.waste.size, DRAINAGE_FAMILY)]
          : []),
        ...(drainage.soil
          ? [fittingRequirement(drainage.soil.size, DRAINAGE_FAMILY, 'branch_y')]
          : []),
      ]);
      // Pipa ventilasi: produk PVC D seukuran ventilasinya, hanya bila panjangnya dihitung — ikut
      // daftar produk supaya tab Produk dan material berisi SKU yang sama (TC-H-05).
      const ventMatch = async (size: string | undefined) =>
        size !== undefined && drainage.lengths !== null
          ? await this.matchRoles([pipeRequirement('main', size, DRAINAGE_FAMILY)])
          : null;
      const troughMatches = new Map<string, Awaited<ReturnType<typeof this.matchRoles>>>();
      for (const size of new Set(drainage.wudhuTroughs.map((t) => t.size))) {
        troughMatches.set(
          size,
          await this.matchRoles([pipeRequirement('branch', size, DRAINAGE_FAMILY)]),
        );
      }
      const soilVent = await ventMatch(drainage.soil?.ventSize);
      const wasteVent = await ventMatch(drainage.waste?.ventSize);
      const drainProducts = [
        ...drainageMatch.products.map((p) =>
          withPurpose(
            p,
            p.role === 'fitting'
              ? PURPOSE.soilJoint
              : p.role === 'main'
                ? PURPOSE.soil
                : PURPOSE.waste,
            locale,
          ),
        ),
        ...(soilVent?.products ?? []).map((p) => withPurpose(p, PURPOSE.soilVent, locale)),
        ...(wasteVent?.products ?? []).map((p) => withPurpose(p, PURPOSE.wasteVent, locale)),
        ...[...troughMatches.values()]
          .flatMap((m) => m.products)
          .map((p) => withPurpose(p, PURPOSE.wudhuTrough, locale)),
      ];
      recommendation = withHouseDrainage(
        recommendation,
        drainage,
        drainageTraces,
        drainProducts,
        installation === 'drainage',
        locale,
        {
          soil: drainageMatch.stockFor('main'),
          waste: drainageMatch.stockFor('branch'),
          soilVent: soilVent?.stockFor('main') ?? null,
          wasteVent: wasteVent?.stockFor('main') ?? null,
          troughFor: (size) => troughMatches.get(size)?.stockFor('branch') ?? null,
          troughLengthsM: solution.wudhu?.rows.map((r) => r.lengthM) ?? [],
          allowancePct: solution.cuttingAllowancePct,
        },
      );
      allTraces = [...traces, ...drainageTraces];
      drainageResult = drainage;
      // Fitting pembuangan (ENG-605, P18-01). Y-branch air kotor dari pencocokan di atas tidak
      // diulang: baris BOQ-nya kini punya jumlah.
      const drainNeeds = drainFittingNeeds(drainage);
      const drainFitted = await this.matchFittings(drainNeeds, DRAINAGE_FAMILY, locale);
      // Sok pembuangan dihitung dari sambungan antar batang (masukan Leo 2026-10-22); dop dan lem
      // tetap menyusul (review putaran 3, 4f).
      const drainSockets = socketNeeds(recommendation.bom).filter(
        (need) => need.system === 'soil' || need.system === 'waste',
      );
      const drainSocketFitted = await this.matchSockets(drainSockets, DRAINAGE_FAMILY, locale);
      const drainPending = pendingNeeds(
        [
          ...(drainage.soil ? [{ system: 'soil' as const, size: drainage.soil.size }] : []),
          ...(drainage.waste ? [{ system: 'waste' as const, size: drainage.waste.size }] : []),
        ],
        drainSockets.map((need) => need.system),
      );
      const drainPendingFitted = await this.matchPending(drainPending, DRAINAGE_FAMILY, locale);
      recommendation = {
        ...recommendation,
        bom: [
          ...recommendation.bom,
          ...fittingBomRows(
            drainNeeds,
            drainageTraces,
            locale,
            (n) => drainFitted.get(fittingKey(n))?.productId,
          ),
          ...socketRows(
            drainSockets,
            locale,
            (n) => drainSocketFitted.get(socketKey(n))?.productId,
          ),
          // Bak kontrol (ENG-607, keputusan pemilik 2026-11-24): berjumlah, tanpa SKU — pekerjaan
          // pasangan di lapangan, bukan barang katalog.
          ...inspectionChamberRows(drainage, drainageTraces, locale),
          ...pendingRows(
            drainPending,
            locale,
            (n) => drainPendingFitted.get(pendingKey(n))?.productId,
          ),
        ],
        products: [
          ...recommendation.products,
          ...[
            ...uniqueProducts(drainFitted),
            ...uniqueProducts(drainSocketFitted),
            ...uniqueProducts(drainPendingFitted),
          ].filter(
            (p, i, all) =>
              !recommendation.products.some((q) => q.productId === p.productId) &&
              all.findIndex((q) => q.productId === p.productId) === i,
          ),
        ],
      };
    }
    const tankStand = tankStandViewFrom(solution);
    // Jumlah produk di ringkasan = daftar SKU yang sama dengan tab Produk dan material (TC-H-05).
    recommendation = withPrintedMaterialCount({
      ...recommendation,
      bom: mergeBomBySku(recommendation.bom, locale),
      needs: needsFrom(solutionInputFrom(state), solution, drainageResult),
      // Pilihan dudukan toren (P22-04) — hanya ada bila sumbernya toren atap.
      ...(tankStand ? { tankStand } : {}),
    });
    // Perluasan dengan titik air tambahan yang disebut (P25-06, keputusan pemilik 2026-10-19): rumah
    // yang disebut = beban lama, tambahan = beban baru, material hanya untuk titik baru.
    const added = state.water.addedOutlets?.value ?? null;
    const extension = added !== null && added > 0 && renovationFactsFrom(state)?.mode === 'extend';
    if (extension)
      recommendation = extensionOnly(recommendation, added, solution.outletCount, locale);
    const renovationState: RequirementState = extension
      ? {
          ...state,
          water: {
            ...state.water,
            existingOutlets: {
              value: solution.outletCount,
              provenance: 'ESTIMATED',
              source: 'inferred',
              reason: 'fixture rumah yang disebut',
              updatedAt: now,
            },
          },
        }
      : state;
    // Jalur yang dikerjakan menentukan konteks renovasinya (temuan 2 smoke test 13 Nov 2026):
    // potongan pada jalur air kotor memakai pipa pembuangan dan masuk bagian air kotor di BOQ,
    // bukan kelas AW di bagian air bersih. Tanpa jalur yang disebut, pekerjaan air bersih.
    const replacedLine = state.water.replacedLine?.value ?? null;
    const drainLine =
      replacedLine === 'soil'
        ? drainageResult?.soil
        : replacedLine === 'waste'
          ? drainageResult?.waste
          : null;
    const renovationLine =
      drainLine && (replacedLine === 'soil' || replacedLine === 'waste')
        ? {
            newMainSize: drainLine.size,
            branchSize: drainLine.size,
            family: DRAINAGE_FAMILY,
            system: replacedLine,
          }
        : {
            newMainSize: solution.mainSize,
            // Titik tambahan disambung lewat cabang seukuran sambungan alat (1/2"), bukan cabang
            // terbesar rumah.
            branchSize: extension ? solution.fixtureConnectionSize : solution.branchSize,
            family: PIPE_FAMILY,
            system: 'clean_water' as const,
          };
    // Renovasi (P23-02): perluasan mengecek pipa utama lama terhadap beban total — titik air lama
    // (atau tambahan) dihitung 1 WSFU (setara wastafel) karena jenisnya tidak ditanya.
    const renovated = await this.renovate(renovationState, recommendation, allTraces, locale, {
      ...renovationLine,
      // Porsi segmen dihitung terhadap panjang jalur YANG DIGANTI: 3 m dari jalur air kotor,
      // bukan dari jalur air bersih yang panjangnya lain.
      routeLengthM:
        replacedLine === 'soil'
          ? (drainageResult?.lengths?.soilNetM ?? null)
          : replacedLine === 'waste'
            ? (drainageResult?.lengths?.wasteNetM ?? null)
            : solution.mainRunNetM,
      newLoad: extension ? added : solution.outletCount,
      loadUnit: 'titik',
      sizeForTotal: (existing) =>
        computeSolution(
          {
            ...solutionInputFrom(state),
            basins: (state.fixtures.basins.value ?? 0) + (extension ? added : existing),
          },
          locale,
          overridesOf(state),
        ).mainSize,
      extraAssumptionIds: [
        extension ? 'RENOV_ADDED_OUTLET_1_WSFU' : 'RENOV_EXISTING_OUTLET_1_WSFU',
      ],
    });
    recommendation = renovated.recommendation;
    allTraces = renovated.traces;
    await this.repository.save(saveReady(state, recommendation, allTraces, locale), allTraces, {
      proseSource: assembled.proseSource,
    });
    // Status percakapan menyusul solusinya: header layar dan daftar riwayat keduanya
    // membaca kolom ini, jadi membiarkannya `IN_PROGRESS` akan membuat riwayat
    // berbohong tentang konsultasi yang sudah selesai.
    await this.conversations.markSolutionReady(conversationId);
    events.push({ type: 'stage', stage: 'COMPOSING', status: 'done' });

    // --- Tahap 5: topologi skema ---
    // Dibentuk deterministik dari state + hasil engine (Fase 9). Karena sumbernya sama
    // dengan tabel sistem dan BOM, gambar tidak bisa bertentangan dengan keduanya.
    const schematic = schematicFor(state, version.label, now, await this.signatures());

    events.push({
      type: 'stage',
      stage: 'PREPARING_SCHEMATIC',
      status: 'done',
      detail: `${schematic.floors.length} LANTAI`,
    });

    events.push({ type: 'solution.ready', recommendationId: recommendation.id });
    return events;
  }

  /**
   * Irigasi: engine Kelompok E (semua `REQUIRES_DOMAIN_VALIDATION` → ASSUMED), pencocokan
   * produk per peran (jalur utama HDPE/PVC AW, distribusi PVC AW, fitting), prosa deterministik.
   * Tahap skema ditandai selesai tanpa gambar — skema irigasi belum didesain.
   */
  private async runIrrigation(
    conversationId: string,
    snapshotId: string,
    state: RequirementState,
    requirementAssumptions: readonly Assumption[],
    now: string,
    emit?: EventSink,
    locale: Locale = DEFAULT_LOCALE,
  ): Promise<readonly AssistantStreamEvent[]> {
    const events = streamedEvents(emit);

    events.push({ type: 'stage', stage: 'ANALYZING_INSTALLATION', status: 'active' });
    const { input, assumptions: inputAssumptions } = irrigationInputFrom(state);
    const result = computeIrrigation(input, locale);
    let traces: readonly IdentifiedTrace[] = await this.identify(result.traces);
    events.push({
      type: 'stage',
      stage: 'ANALYZING_INSTALLATION',
      status: 'done',
      detail: `IRIGASI ${input.areaHa} HA`,
    });

    events.push({ type: 'stage', stage: 'MATCHING_PRODUCTS', status: 'active' });
    let version;
    try {
      version = await this.catalogQuery.activeVersion();
    } catch (error) {
      events.push({ type: 'stage', stage: 'MATCHING_PRODUCTS', status: 'failed' });
      if (error instanceof CatalogReadUnavailableError) throw new CatalogUnavailableError();
      throw error;
    }
    const match = await this.matchRoles([
      pipeRequirement('main', result.mainSize, result.mainFamily),
      pipeRequirement('branch', result.distributionSize, result.distributionFamily),
      fittingRequirement(result.distributionSize, result.distributionFamily),
    ]);
    events.push({
      type: 'stage',
      stage: 'MATCHING_PRODUCTS',
      status: 'done',
      detail: `${match.products.length} PRODUK`,
    });

    events.push({ type: 'stage', stage: 'COMPOSING', status: 'active' });
    const stats = irrigationStatsFrom(result, input.areaHa, match.products.length);
    const prose = irrigationProse(stats, result, locale);
    let recommendation: Recommendation = {
      id: ulid(),
      conversationId,
      snapshotId,
      catalogVersionId: version.id,
      kind: 'irrigation',
      headline: prose.headline,
      body: prose.body,
      stats: legacyStatsFrom(result, match.products.length),
      irrigationStats: stats,
      systemLines: irrigationSystemLinesFrom(result, traces, locale),
      products: match.products,
      bom: irrigationBomItemsFrom(result, traces, locale),
      assumptions: irrigationAssumptionsFrom(
        traces,
        [
          ...appliedAssumptionsToView(
            engineeringStateFrom(state).appliedAssumptions,
            irrigationFieldFor,
            'ENG-101',
            locale,
          ),
          ...inputAssumptions,
          ...requirementAssumptions,
        ],
        locale,
      ),
      overallProvenance: result.overallProvenance,
      createdAt: now,
    };
    const renovated = await this.renovate(state, recommendation, traces, locale, {
      newMainSize: result.mainSize,
      routeLengthM: input.mainRunMeters,
      family: result.mainFamily,
    });
    recommendation = renovated.recommendation;
    traces = renovated.traces;
    await this.repository.save(saveReady(state, recommendation, traces, locale), traces, {
      proseSource: 'template',
    });
    await this.conversations.markSolutionReady(conversationId);
    events.push({ type: 'stage', stage: 'COMPOSING', status: 'done' });

    events.push({
      type: 'stage',
      stage: 'PREPARING_SCHEMATIC',
      status: 'done',
      detail: 'SKEMA ALIRAN SIAP',
    });
    events.push({ type: 'solution.ready', recommendationId: recommendation.id });
    return events;
  }

  /**
   * Kolam/tambak: engine Kelompok G (semua `REQUIRES_DOMAIN_VALIDATION` → ASSUMED), pencocokan
   * produk per peran (pipa masuk PVC AW, pipa kuras PVC D, fitting), prosa deterministik.
   */
  /**
   * Transfer pompa / sumur → tandon: engine Kelompok F (sizing multi-kriteria + titik kerja
   * pompa), produk per peran (pipa utama sesuai keluarga, alternatif, fitting), prosa deterministik.
   */
  private async runPressurized(
    conversationId: string,
    snapshotId: string,
    state: RequirementState,
    plan: PressurizedPlan,
    now: string,
    emit?: EventSink,
    locale: Locale = DEFAULT_LOCALE,
  ): Promise<readonly AssistantStreamEvent[]> {
    const events = streamedEvents(emit);

    events.push({ type: 'stage', stage: 'ANALYZING_INSTALLATION', status: 'active' });
    const result = computePressurized(plan.input, locale, overridesOf(state));
    let traces: readonly IdentifiedTrace[] = await this.identify(result.traces);
    events.push({
      type: 'stage',
      stage: 'ANALYZING_INSTALLATION',
      status: 'done',
      detail: `${plan.input.designFlowLs} L/S · ${plan.input.routeLengthM} M`,
    });

    events.push({ type: 'stage', stage: 'MATCHING_PRODUCTS', status: 'active' });
    let version;
    try {
      version = await this.catalogQuery.activeVersion();
    } catch (error) {
      events.push({ type: 'stage', stage: 'MATCHING_PRODUCTS', status: 'failed' });
      if (error instanceof CatalogReadUnavailableError) throw new CatalogUnavailableError();
      throw error;
    }
    // Ukuran alternatif tidak dicarikan produk: tanpa jumlah ia tercetak di daftar belanja seolah
    // perlu ikut dibeli. Yang mau memakainya memilih ukurannya di layar solusi (P42-40).
    const match = await this.matchRoles([
      pipeRequirement('main', result.recommendedSize, plan.family),
      fittingRequirement(result.recommendedSize, plan.family),
    ]);
    events.push({
      type: 'stage',
      stage: 'MATCHING_PRODUCTS',
      status: 'done',
      detail: `${match.products.length} PRODUK`,
    });

    events.push({ type: 'stage', stage: 'COMPOSING', status: 'active' });
    const prose = pressurizedProse(result, plan.family, plan.input, locale);
    let recommendation: Recommendation = {
      id: ulid(),
      conversationId,
      snapshotId,
      catalogVersionId: version.id,
      kind: 'technical',
      headline: prose.headline,
      body: prose.body,
      stats: pressurizedLegacyStats(result, match.products.length),
      highlights: pressurizedHighlights(result, plan.family, match.products.length, locale),
      composition: composeResponse({
        state,
        traces,
        pressurized: result,
        appliedAssumptionIds: [...result.appliedAssumptionIds, ...plan.extraAssumptionIds],
        locale,
      }),
      systemLines: pressurizedSystemLinesFrom(result, plan.family, traces, locale),
      products: match.products,
      bom: pressurizedBomItemsFrom(
        result,
        plan.family,
        plan.input.routeLengthM,
        traces,
        locale,
        match.stockFor('main'),
      ),
      assumptions: pressurizedAssumptionsFrom(result, plan.extraAssumptionIds, traces, locale),
      overallProvenance: result.overallProvenance,
      createdAt: now,
    };
    const renovated = await this.renovate(state, recommendation, traces, locale, {
      newMainSize: result.recommendedSize,
      routeLengthM: plan.input.routeLengthM,
      family: plan.family,
    });
    recommendation = renovated.recommendation;
    traces = renovated.traces;
    await this.repository.save(saveReady(state, recommendation, traces, locale), traces, {
      proseSource: 'template',
    });
    await this.conversations.markSolutionReady(conversationId);
    events.push({ type: 'stage', stage: 'COMPOSING', status: 'done' });
    events.push({
      type: 'stage',
      stage: 'PREPARING_SCHEMATIC',
      status: 'done',
      detail: 'SKEMA ALIRAN SIAP',
    });
    events.push({ type: 'solution.ready', recommendationId: recommendation.id });
    return events;
  }

  /** Drainase / air hujan / gorong-gorong: engine Kelompok H, produk PVC D + fitting, prosa deterministik. */
  private async runGravity(
    conversationId: string,
    snapshotId: string,
    state: RequirementState,
    plan: GravityPlan,
    now: string,
    emit?: EventSink,
    locale: Locale = DEFAULT_LOCALE,
  ): Promise<readonly AssistantStreamEvent[]> {
    const events = streamedEvents(emit);
    events.push({ type: 'stage', stage: 'ANALYZING_INSTALLATION', status: 'active' });
    const result = computeGravity(plan.input, locale, overridesOf(state));
    let traces: readonly IdentifiedTrace[] = await this.identify(result.traces);
    events.push({
      type: 'stage',
      stage: 'ANALYZING_INSTALLATION',
      status: 'done',
      detail: `${result.designFlowLs} L/S · ${result.slopePercent} %`,
    });

    const { version } = await this.catalogForMatching(events);
    const match = await this.matchRoles([
      pipeRequirement('main', result.recommendedSize, 'PVC D'),
      fittingRequirement(result.recommendedSize, 'PVC D'),
    ]);
    events.push({
      type: 'stage',
      stage: 'MATCHING_PRODUCTS',
      status: 'done',
      detail: `${match.products.length} PRODUK`,
    });

    events.push({ type: 'stage', stage: 'COMPOSING', status: 'active' });
    const prose = gravityProse(result, locale);
    // Daftar materialnya dikosongkan di `gravityBomItemsFrom` bila tidak ada ukuran yang lolos
    // (OQ-104); daftar produk dan hitungannya ikut, supaya tab produk tidak menawarkan pipa yang
    // judulnya sendiri sudah menyatakan tidak cukup.
    const sizedProducts = gravityOverCapacity(result) ? [] : match.products;
    let recommendation: Recommendation = {
      id: ulid(),
      conversationId,
      snapshotId,
      catalogVersionId: version.id,
      kind: 'technical',
      headline: prose.headline,
      body: prose.body,
      stats: gravityLegacyStats(result, sizedProducts.length),
      highlights: gravityHighlights(result, sizedProducts.length, locale),
      composition: composeResponse({
        state,
        traces,
        gravity: result,
        appliedAssumptionIds: result.appliedAssumptionIds,
        locale,
      }),
      systemLines: gravitySystemLinesFrom(result, traces, locale),
      products: sizedProducts,
      bom: gravityBomItemsFrom(result, plan.pipeLengthM, traces, locale, match.stockFor('main')),
      assumptions: gravityAssumptionsFrom(result, traces, locale),
      overallProvenance: result.overallProvenance,
      createdAt: now,
    };
    const renovated = await this.renovate(state, recommendation, traces, locale, {
      newMainSize: result.recommendedSize,
      routeLengthM: plan.pipeLengthM,
      family: 'PVC D',
      newLoad: result.sewer?.connections ?? null,
      loadUnit: 'sambungan',
      // Air limbah: pipa lama dicek dengan sambungan lama + baru lewat aturan yang sama.
      sizeForTotal:
        result.kind === 'sewer'
          ? (_existing, total) =>
              computeGravity(
                { ...sewerBaseInput(plan.input), connections: total },
                locale,
                overridesOf(state),
              ).recommendedSize
          : null,
    });
    recommendation = renovated.recommendation;
    traces = renovated.traces;
    await this.repository.save(saveReady(state, recommendation, traces, locale), traces, {
      proseSource: 'template',
    });
    await this.conversations.markSolutionReady(conversationId);
    events.push({ type: 'stage', stage: 'COMPOSING', status: 'done' });
    events.push({
      type: 'stage',
      stage: 'PREPARING_SCHEMATIC',
      status: 'done',
      detail: 'SKEMA ALIRAN SIAP',
    });
    events.push({ type: 'solution.ready', recommendationId: recommendation.id });
    return events;
  }

  /** Cluster perumahan: kebutuhan puncak (ENG-405) lalu jalur bertekanan (Kelompok F). */
  private async runNetwork(
    conversationId: string,
    snapshotId: string,
    state: RequirementState,
    input: NetworkInput,
    now: string,
    emit?: EventSink,
    locale: Locale = DEFAULT_LOCALE,
  ): Promise<readonly AssistantStreamEvent[]> {
    const events = streamedEvents(emit);
    events.push({ type: 'stage', stage: 'ANALYZING_INSTALLATION', status: 'active' });
    // Keluarga dulu: HDPE dijual dalam mm, jadi engine harus memilih ukuran dari tabel mm.
    // Bahan pilihan pengguna menang atas aturan panjang (audit PDAM 2026-10-16).
    const family = networkFamilyOf(input);
    const result = computeNetwork(
      { ...input, material: family === 'HDPE' ? 'HDPE' : 'PVC' },
      locale,
      overridesOf(state),
    );
    let traces: readonly IdentifiedTrace[] = await this.identify(result.traces);
    // Asumsi panjang jalur hanya bila keluarganya memang dipilih aturan itu, bukan oleh pengguna.
    const extra = family === 'HDPE' && input.material === undefined ? ['HDPE_MAIN_FROM_200M'] : [];
    events.push({
      type: 'stage',
      stage: 'ANALYZING_INSTALLATION',
      status: 'done',
      detail: `${result.connections} UNIT · ${result.peakFlowLs} L/S`,
    });

    const { version } = await this.catalogForMatching(events);
    const supply = result.supply;
    const cluster = result.cluster;
    const connectionSize = cluster?.connection.size ?? result.recommendedSize;
    // Jaringan air minum: kelas PN dari ENG-411 ikut memilih pipa (PN-8 tidak boleh terpilih untuk
    // jaringan yang butuh PN 20); fitting hanya yang terhitung (tee, reducer), bukan peran generik
    // yang bisa terisi barang sembarang seukuran (tur 2026-10-16: "HDPE Pejal 90 mm").
    const pipeOptions =
      supply && supply.pressureClass.pn !== null ? { minimumPn: supply.pressureClass.pn } : {};
    const roles = supply
      ? [pipeRequirement('main', result.recommendedSize, family, pipeOptions)]
      : [
          pipeRequirement('main', result.recommendedSize, family),
          pipeRequirement('branch', connectionSize, family),
          fittingRequirement(result.recommendedSize, family, 'tee', connectionSize),
          fittingRequirement(connectionSize, family, 'elbow'),
          ...(cluster && cluster.counts.mainElbows > 0 && connectionSize !== result.recommendedSize
            ? [fittingRequirement(result.recommendedSize, family, 'elbow')]
            : []),
          fittingRequirement(result.recommendedSize, family, 'cap'),
        ];
    if (supply?.topology.branch) {
      // Jaringan air minum: pipa cabang, tee percabangan, reducer bila ukurannya turun (audit PDAM 2026-10-16).
      const b = supply.topology.branch;
      roles.push(pipeRequirement('branch', b.size, family, pipeOptions));
      roles.push(
        fittingRequirement(
          result.recommendedSize,
          family,
          'tee',
          b.size === result.recommendedSize ? undefined : b.size,
        ),
      );
      if (b.size !== result.recommendedSize) {
        roles.push(fittingRequirement(result.recommendedSize, family, 'reducer', b.size));
      }
    }
    const match = await this.matchRoles(roles);
    events.push({
      type: 'stage',
      stage: 'MATCHING_PRODUCTS',
      status: 'done',
      detail: `${match.products.length} PRODUK`,
    });

    events.push({ type: 'stage', stage: 'COMPOSING', status: 'active' });
    const prose = supply
      ? waterSupplyProse(result, family, locale)
      : clusterProse(result, family, { municipal: networkSourceOf(state) === 'PDAM' }, locale);
    // Hanya produk yang ukurannya memang ada; "ukuran perlu dikonfirmasi" bukan barang yang dihitung.
    const fittingId = (kind: string, size: string) =>
      match.products.find(
        (pr) =>
          pr.role === 'fitting' &&
          pr.matchState === 'VERIFIED_SELECTED' &&
          pr.size === size &&
          fittingKindOf(pr.name ?? '') === kind,
      )?.productId;
    const teeId = match.products.find(
      (pr) => pr.role === 'fitting' && /tee/i.test(pr.name ?? ''),
    )?.productId;
    const reducerId = match.products.find(
      (pr) => pr.role === 'fitting' && /reducer|sok reducer/i.test(pr.name ?? ''),
    )?.productId;
    let recommendation: Recommendation = {
      id: ulid(),
      conversationId,
      snapshotId,
      catalogVersionId: version.id,
      kind: 'technical',
      headline: prose.headline,
      body: prose.body,
      stats: supply
        ? pressurizedLegacyStats(result, match.products.length)
        : clusterStats(result, match.products.length),
      highlights: supply
        ? waterSupplyHighlights(result, family, match.products.length, locale)
        : clusterHighlights(result, family, match.products.length, locale),
      composition: composeResponse({
        state,
        traces,
        pressurized: result,
        appliedAssumptionIds: [...result.appliedAssumptionIds, ...extra],
        locale,
      }),
      systemLines: supply
        ? waterSupplySystemLines(result, family, traces, locale)
        : clusterSystemLines(result, family, traces, locale),
      products: match.products,
      bom: supply
        ? waterSupplyBomItems(
            result,
            family,
            traces,
            locale,
            { trunk: match.stockFor('main'), branch: match.stockFor('branch') },
            { ...(teeId ? { tee: teeId } : {}), ...(reducerId ? { reducer: reducerId } : {}) },
          )
        : clusterBomItems(
            result,
            family,
            traces,
            locale,
            { main: match.stockFor('main'), connection: match.stockFor('branch') },
            productIdsOf({
              tee: fittingId('tee', clusterTeeSize(result)),
              elbow: fittingId('elbow', connectionSize),
              mainElbow: fittingId('elbow', result.recommendedSize),
              cap: fittingId('cap', result.recommendedSize),
            }),
          ),
      assumptions: pressurizedAssumptionsFrom(result, extra, traces, locale),
      overallProvenance: result.overallProvenance,
      createdAt: now,
    };
    if (cluster) {
      // Sok antar batang, dari panjang tiap jalur — sama seperti air bersih rumah.
      const sockets = socketNeeds(recommendation.bom);
      const fitted = await this.matchSockets(sockets, family, locale);
      recommendation = {
        ...recommendation,
        bom: [
          ...recommendation.bom,
          ...socketRows(sockets, locale, (n) => fitted.get(socketKey(n))?.productId),
        ],
        products: [
          ...recommendation.products,
          ...uniqueProducts(fitted).filter(
            (socket) => !recommendation.products.some((pr) => pr.productId === socket.productId),
          ),
        ],
      };
    }
    const renovated = await this.renovate(state, recommendation, traces, locale, {
      newMainSize: result.recommendedSize,
      branchSize: supply?.topology.branch?.size ?? null,
      routeLengthM: input.routeLengthM,
      family,
      newLoad: result.connections,
      loadUnit: 'sambungan',
      sizeForTotal: (_existing, total) =>
        computeNetwork(
          {
            ...networkBaseInput(input),
            connections: total,
            material: family === 'HDPE' ? 'HDPE' : 'PVC',
          },
          locale,
          overridesOf(state),
        ).recommendedSize,
    });
    recommendation = renovated.recommendation;
    traces = renovated.traces;
    await this.repository.save(saveReady(state, recommendation, traces, locale), traces, {
      proseSource: 'template',
    });
    await this.conversations.markSolutionReady(conversationId);
    events.push({ type: 'stage', stage: 'COMPOSING', status: 'done' });
    events.push({
      type: 'stage',
      stage: 'PREPARING_SCHEMATIC',
      status: 'done',
      detail: 'SKEMA ALIRAN SIAP',
    });
    events.push({ type: 'solution.ready', recommendationId: recommendation.id });
    return events;
  }

  /**
   * Gedung bertingkat: kebutuhan, zona, pompa transfer, riser (Kelompok I + F), lalu produk dari
   * master katalog per peran — transfer (main), riser, fitting riser.
   */
  private async runBuildingWater(
    conversationId: string,
    snapshotId: string,
    state: RequirementState,
    input: BuildingWaterInput,
    now: string,
    emit?: EventSink,
    locale: Locale = DEFAULT_LOCALE,
  ): Promise<readonly AssistantStreamEvent[]> {
    const events = streamedEvents(emit);
    events.push({ type: 'stage', stage: 'ANALYZING_INSTALLATION', status: 'active' });
    const result = computeBuildingWater(input, locale, overridesOf(state));
    let traces: readonly IdentifiedTrace[] = await this.identify(result.traces);
    events.push({
      type: 'stage',
      stage: 'ANALYZING_INSTALLATION',
      status: 'done',
      detail: `${input.floors} LANTAI · ${result.demand.peakMinuteLs} L/S`,
    });

    const { version } = await this.catalogForMatching(events);
    const transferFamily = familyOf(result.transferMaterial);
    const riserFamily = familyOf(result.riserMaterial);
    const match = await this.matchRoles([
      pipeRequirement('main', result.transfer.recommendedSize, transferFamily),
      pipeRequirement('riser', result.riser.recommendedSize, riserFamily),
      fittingRequirement(result.riser.recommendedSize, riserFamily),
      ...(result.floorBranch !== null
        ? [
            pipeRequirement('branch', result.floorBranch.header.recommendedSize, riserFamily),
            pipeRequirement('fixture', result.floorBranch.fixtureConnectionSize, riserFamily),
          ]
        : []),
    ]);
    events.push({
      type: 'stage',
      stage: 'MATCHING_PRODUCTS',
      status: 'done',
      detail: `${match.products.length} PRODUK`,
    });

    events.push({ type: 'stage', stage: 'COMPOSING', status: 'active' });
    const prose = buildingProse(result, input.floors, locale);
    let recommendation: Recommendation = {
      id: ulid(),
      conversationId,
      snapshotId,
      catalogVersionId: version.id,
      kind: 'technical',
      headline: prose.headline,
      body: prose.body,
      stats: buildingStats(result, match.products.length),
      highlights: buildingHighlights(result, match.products.length, locale),
      composition: composeResponse({
        state,
        traces,
        pressurized: result.riser,
        appliedAssumptionIds: result.appliedAssumptionIds,
        locale,
      }),
      systemLines: buildingSystemLines(result, traces, locale),
      products: match.products,
      bom: buildingBomItems(result, input, traces, locale, match.stockFor),
      assumptions: buildingAssumptions(result, traces, locale),
      overallProvenance: result.overallProvenance,
      createdAt: now,
    };
    const renovated = await this.renovate(state, recommendation, traces, locale, {
      newMainSize: result.transfer.recommendedSize,
      routeLengthM: input.horizontalRunM ?? null,
      family: transferFamily,
    });
    recommendation = renovated.recommendation;
    traces = renovated.traces;
    await this.repository.save(saveReady(state, recommendation, traces, locale), traces, {
      proseSource: 'template',
    });
    await this.conversations.markSolutionReady(conversationId);
    events.push({ type: 'stage', stage: 'COMPOSING', status: 'done' });
    events.push({
      type: 'stage',
      stage: 'PREPARING_SCHEMATIC',
      status: 'done',
      detail: 'SKEMA ALIRAN SIAP',
    });
    events.push({ type: 'solution.ready', recommendationId: recommendation.id });
    return events;
  }

  /** Versi katalog aktif + halaman produk untuk pencocokan; gagal → `CatalogUnavailableError`. */
  private async catalogForMatching(events: AssistantStreamEvent[]) {
    events.push({ type: 'stage', stage: 'MATCHING_PRODUCTS', status: 'active' });
    let version;
    try {
      version = await this.catalogQuery.activeVersion();
    } catch (error) {
      events.push({ type: 'stage', stage: 'MATCHING_PRODUCTS', status: 'failed' });
      if (error instanceof CatalogReadUnavailableError) throw new CatalogUnavailableError();
      throw error;
    }
    return { version };
  }

  /**
   * Fitting tempat cabang keluar dari pipa utama (temuan laporan 0009): ukuran sama → tee sama sisi;
   * berbeda → tee reduksi (utama × cabang) bila ada di katalog, selain itu tee sama sisi + reducer
   * (utama × cabang). Kedua ukuran fitting harus persis; yang tidak ada dibiarkan kosong.
   */
  /**
   * Produk Pralon untuk tiap jenis dan ukuran fitting yang dihitung (P18-01). Ukuran yang tidak
   * ada di katalog tidak diberi produk pengganti — barisnya tetap berjumlah, tanpa nama.
   */
  private async matchFittings(
    needs: readonly FittingNeed[],
    family: string,
    locale: Locale,
  ): Promise<ReadonlyMap<string, SelectedProduct>> {
    const out = new Map<string, SelectedProduct>();
    for (const need of needs) {
      const key = fittingKey(need);
      if (out.has(key)) continue;
      const found = await this.matchRoles([
        fittingRequirement(need.size, family, need.kind, need.branchSize),
      ]);
      const product = found.products[0];
      if (product) {
        out.set(key, {
          ...product,
          purpose: locale === 'en' ? need.purpose.en : need.purpose.id,
          system: need.system,
        });
      }
    }
    return out;
  }

  /** Produk sok Pralon per ukuran jalur — jumlahnya dari sambungan antar batang (ENG-015). */
  private async matchSockets(
    needs: readonly SocketNeed[],
    family: string,
    locale: Locale,
  ): Promise<ReadonlyMap<string, SelectedProduct>> {
    const out = new Map<string, SelectedProduct>();
    for (const need of needs) {
      if (out.has(socketKey(need))) continue;
      const found = await this.matchRoles([fittingRequirement(need.size, family, 'socket')]);
      const product = found.products[0];
      if (product) {
        out.set(socketKey(need), {
          ...product,
          purpose: locale === 'en' ? 'Socket' : 'Sok',
          system: need.system,
        });
      }
    }
    return out;
  }

  /** Produk untuk dop yang jumlahnya dihitung saat pemasangan; stop kran dan lem tanpa SKU. */
  private async matchPending(
    needs: readonly PendingNeed[],
    family: string,
    locale: Locale,
  ): Promise<ReadonlyMap<string, SelectedProduct>> {
    const out = new Map<string, SelectedProduct>();
    for (const need of needs) {
      if (need.kind === null || out.has(pendingKey(need))) continue;
      const found = await this.matchRoles([fittingRequirement(need.size, family, need.kind)]);
      const product = found.products[0];
      if (product) {
        out.set(pendingKey(need), {
          ...product,
          purpose: locale === 'en' ? need.item.en : need.item.id,
          system: need.system,
        });
      }
    }
    return out;
  }

  private async matchTee(
    mainSize: string,
    branchSize: string,
    family: string,
  ): Promise<readonly TeeFitting[]> {
    const pick = async (
      kind: 'tee' | 'reducer',
      branch: string,
      label: TeeFitting['bom']['kind'],
    ) => {
      const found = await this.matchRoles([fittingRequirement(mainSize, family, kind, branch)]);
      const product = found.products[0];
      return product
        ? [{ product, bom: { productId: product.productId, kind: label, size: product.size } }]
        : [];
    };
    if (mainSize === branchSize) return pick('tee', mainSize, 'tee');
    const reducing = await pick('tee', branchSize, 'reducing_tee');
    if (reducing.length > 0) return reducing;
    return [
      ...(await pick('tee', mainSize, 'tee')),
      ...(await pick('reducer', branchSize, 'reducer')),
    ];
  }

  /**
   * Kandidat per peran dari repository (keluarga + ukuran bersatuan + status aktif), lalu matcher
   * murni memilih. Menggantikan jendela 50 produk pertama yang membuat semua peran kosong di katalog
   * Pralon (docs/MATCHER_V2_PROPOSAL.md §4).
   */
  /**
   * Lapisan renovasi (P23-02) untuk rekomendasi kasus mana pun: fakta dari state, fitting sambungan
   * dari katalog (tee/sok drat/sok seukuran), lalu tampilan dari engine. Bangun baru → apa adanya.
   */
  private async renovate(
    state: RequirementState,
    recommendation: Recommendation,
    traces: readonly IdentifiedTrace[],
    locale: Locale,
    ctx: Omit<RenovationContext, 'productFor'>,
  ): Promise<{ recommendation: Recommendation; traces: readonly IdentifiedTrace[] }> {
    const facts: RenovationFacts | null = renovationFactsFrom(state);
    if (facts === null) return { recommendation, traces };
    const products = new Map<string, string>();
    const keyOf = (kind: string, size: string, branch?: string) =>
      `${kind}|${size}|${branch ?? ''}`;
    const wanted: {
      kind: 'tee' | 'faucet_socket' | 'socket' | 'transition_coupling' | 'reducer' | 'pipe';
      size: string;
      branch?: string;
    }[] = [];
    if (facts.mode === 'extend' && facts.existingSize !== null) {
      const branch = ctx.branchSize ?? ctx.newMainSize;
      wanted.push({
        kind: 'tee',
        size: facts.existingSize,
        ...(branch !== facts.existingSize ? { branch } : {}),
      });
      wanted.push({ kind: 'faucet_socket', size: facts.existingSize });
    }
    // Penggantian sebagian: segmen dan penyambungnya mengikuti pipa LAMA, bukan ukuran hitungan.
    // Sebelum smoke test 13 Nov 2026 jalur ini hanya mencari sok di ukuran baru, jadi potongan
    // pada pipa HDPE 25 mm menghasilkan "Sok PVC AW 1 inci".
    //
    // Fitting mana yang dibutuhkan DITANYAKAN ke engine (ENG-902), tidak ditebak ulang di sini:
    // memetakan bahan → fitting di dua tempat adalah cara pemetaan itu mulai berbeda.
    const segmentSize = facts.mode === 'replace_partial' ? facts.existingSize : null;
    let segmentStock: StockLength | null = null;
    if (facts.mode === 'replace_partial') {
      const planned = computeRenovation({
        mode: 'replace_partial',
        newMainSize: ctx.newMainSize,
        existingSize: facts.existingSize,
        existingMaterial: facts.existingMaterial,
        replacementLengthM: facts.replacementLengthM,
        routeLengthM: ctx.routeLengthM ?? null,
      });
      for (const joint of planned.tieIn?.fittings ?? [{ kind: 'socket', size: ctx.newMainSize }]) {
        wanted.push({ kind: joint.kind, size: joint.size });
      }
      if (segmentSize !== null) wanted.push({ kind: 'pipe', size: segmentSize });
    }
    // Keluarga pipa lama dari bahannya: segmen dan penyambungnya dicari di sana, bukan di
    // keluarga sistem yang baru dihitung.
    const existingFamily = existingPipeFamilyOf(facts.existingMaterial, ctx.family);
    for (const w of wanted) {
      // Kopling transisi PE tidak punya jenis fitting di katalog: tidak dicari, barisnya memang
      // tampil tanpa SKU sebagai produk setara.
      if (w.kind === 'transition_coupling') continue;
      const family = existingFamily ?? ctx.family;
      const found = await this.matchRoles([
        w.kind === 'pipe'
          ? pipeRequirement('main', w.size, family)
          : fittingRequirement(w.size, family, w.kind, w.branch),
      ]);
      const product = found.products[0];
      if (product && product.matchState === 'VERIFIED_SELECTED') {
        products.set(keyOf(w.kind, w.size, w.branch), product.productId);
      }
      // Panjang batang produk segmen: jumlah beli segmen dibagi batang PRODUKNYA sendiri, bukan
      // batang produk ukuran hitungan (temuan 6 smoke test 13 Nov 2026).
      if (w.kind === 'pipe') segmentStock = found.stockFor('main');
    }
    const renovated = withRenovation(
      recommendation,
      facts,
      traces,
      {
        ...ctx,
        ...(existingFamily !== null ? { existingFamily } : {}),
        segmentStock,
        productFor: (kind, size, branch) =>
          products.get(keyOf(kind, size, branch)) ?? products.get(keyOf(kind, size)),
      },
      locale,
      overridesOf(state),
    );
    return { recommendation: renovated.recommendation, traces: renovated.traces };
  }

  private async matchRoles(roles: readonly RoleRequirement[]) {
    const byId = new Map<string, Product>();
    for (const role of roles) {
      const size = PipeSize.parse(role.size);
      const category = role.categoryIncludes ? { categoryIncludes: role.categoryIncludes } : {};
      for (const family of role.families) {
        let found = await this.catalogQuery.candidatesFor({ family, size, ...category });
        // Keluarganya ada tetapi ukuran itu belum tercatat → kandidat tanpa filter ukuran, supaya
        // matcher tetap menampilkan produknya sebagai SIZE_NEEDS_VALIDATION (bukan menghilang).
        if (found.length === 0 && size !== null) {
          found = await this.catalogQuery.candidatesFor({ family, size: null, ...category });
        }
        for (const product of found) byId.set(product.id, product);
        if (found.length > 0) break;
      }
    }
    const match = matchProducts(roles, [...byId.values()]);
    // Panjang batang dari produk yang benar-benar terpilih per peran — dasar jumlah beli di BOM.
    // Hanya produk yang ukurannya memang ada di katalog: produk "ukuran perlu dikonfirmasi" adalah
    // ukuran lain dari keluarga yang sama, dan batangnya tidak boleh menghitung jalur ukuran ini.
    const stockFor = (role: SystemRole): StockLength | null => {
      const selected = match.products.find(
        (p) => p.role === role && p.matchState === 'VERIFIED_SELECTED',
      );
      const product = selected ? byId.get(selected.productId) : undefined;
      return product ? stockLengthOf(product) : null;
    };
    // Peran yang bisa terisi beberapa ukuran (cabang): produk per ukuran.
    const stockForSize = (role: SystemRole, size: string): StockLength | null => {
      const selected = match.products.find(
        (p) => p.role === role && p.size === size && p.matchState === 'VERIFIED_SELECTED',
      );
      const product = selected ? byId.get(selected.productId) : undefined;
      return product ? stockLengthOf(product) : null;
    };
    return { ...match, stockFor, stockForSize };
  }

  private async runPond(
    conversationId: string,
    snapshotId: string,
    state: RequirementState,
    input: PondInput,
    now: string,
    emit?: EventSink,
    locale: Locale = DEFAULT_LOCALE,
  ): Promise<readonly AssistantStreamEvent[]> {
    const events = streamedEvents(emit);

    events.push({ type: 'stage', stage: 'ANALYZING_INSTALLATION', status: 'active' });
    const result = computePond(input, locale, overridesOf(state));
    let traces: readonly IdentifiedTrace[] = await this.identify(result.traces);
    events.push({
      type: 'stage',
      stage: 'ANALYZING_INSTALLATION',
      status: 'done',
      detail: `KOLAM ${result.volumeM3} M³`,
    });

    events.push({ type: 'stage', stage: 'MATCHING_PRODUCTS', status: 'active' });
    let version;
    try {
      version = await this.catalogQuery.activeVersion();
    } catch (error) {
      events.push({ type: 'stage', stage: 'MATCHING_PRODUCTS', status: 'failed' });
      if (error instanceof CatalogReadUnavailableError) throw new CatalogUnavailableError();
      throw error;
    }
    const match = await this.matchRoles([
      pipeRequirement('main', result.inletSize, result.inletFamily),
      pipeRequirement('branch', result.drainSize, result.drainFamily),
      fittingRequirement(result.inletSize, result.inletFamily),
    ]);
    events.push({
      type: 'stage',
      stage: 'MATCHING_PRODUCTS',
      status: 'done',
      detail: `${match.products.length} PRODUK`,
    });

    events.push({ type: 'stage', stage: 'COMPOSING', status: 'active' });
    const prose = pondProse(result, locale);
    let recommendation: Recommendation = {
      id: ulid(),
      conversationId,
      snapshotId,
      catalogVersionId: version.id,
      kind: 'technical',
      headline: prose.headline,
      body: prose.body,
      stats: pondLegacyStats(result, match.products.length),
      highlights: pondHighlights(result, match.products.length, locale),
      // Kolam tidak punya kandidat ukuran (ukuran dari tabel debit) → bagian Opsi kosong.
      composition: composeResponse({
        state,
        traces,
        appliedAssumptionIds: result.appliedAssumptionIds,
        locale,
      }),
      systemLines: pondSystemLinesFrom(result, traces, locale),
      products: match.products,
      bom: pondBomItemsFrom(result, traces, locale),
      assumptions: pondAssumptionsFrom(result, traces, locale),
      overallProvenance: result.overallProvenance,
      createdAt: now,
    };
    const renovated = await this.renovate(state, recommendation, traces, locale, {
      newMainSize: result.inletSize,
      routeLengthM: input.routeLengthM ?? null,
      family: result.inletFamily,
    });
    recommendation = renovated.recommendation;
    traces = renovated.traces;
    await this.repository.save(saveReady(state, recommendation, traces, locale), traces, {
      proseSource: 'template',
    });
    await this.conversations.markSolutionReady(conversationId);
    events.push({ type: 'stage', stage: 'COMPOSING', status: 'done' });
    events.push({
      type: 'stage',
      stage: 'PREPARING_SCHEMATIC',
      status: 'done',
      detail: 'SKEMA ALIRAN SIAP',
    });
    events.push({ type: 'solution.ready', recommendationId: recommendation.id });
    return events;
  }

  private async runHydroponic(
    conversationId: string,
    snapshotId: string,
    state: RequirementState,
    input: HydroponicInput,
    now: string,
    emit?: EventSink,
    locale: Locale = DEFAULT_LOCALE,
  ): Promise<readonly AssistantStreamEvent[]> {
    const events = streamedEvents(emit);

    events.push({ type: 'stage', stage: 'ANALYZING_INSTALLATION', status: 'active' });
    const result = computeHydroponic(input, locale, overridesOf(state));
    let traces: readonly IdentifiedTrace[] = await this.identify(result.traces);
    events.push({
      type: 'stage',
      stage: 'ANALYZING_INSTALLATION',
      status: 'done',
      detail: `${result.totalHoles} LUBANG TANAM`,
    });

    events.push({ type: 'stage', stage: 'MATCHING_PRODUCTS', status: 'active' });
    let version;
    try {
      version = await this.catalogQuery.activeVersion();
    } catch (error) {
      events.push({ type: 'stage', stage: 'MATCHING_PRODUCTS', status: 'failed' });
      if (error instanceof CatalogReadUnavailableError) throw new CatalogUnavailableError();
      throw error;
    }
    const match = await this.matchRoles([
      pipeRequirement('main', result.supplySize, result.pipeFamily),
      pipeRequirement('branch', result.gullySize, result.gullyFamily),
      fittingRequirement(result.supplySize, result.pipeFamily),
    ]);
    events.push({
      type: 'stage',
      stage: 'MATCHING_PRODUCTS',
      status: 'done',
      detail: `${match.products.length} PRODUK`,
    });

    events.push({ type: 'stage', stage: 'COMPOSING', status: 'active' });
    const prose = hydroponicProse(result, locale);
    let recommendation: Recommendation = {
      id: ulid(),
      conversationId,
      snapshotId,
      catalogVersionId: version.id,
      kind: 'technical',
      headline: prose.headline,
      body: prose.body,
      stats: hydroponicLegacyStats(result, match.products.length),
      highlights: hydroponicHighlights(result, match.products.length, locale),
      composition: composeResponse({
        state,
        traces,
        appliedAssumptionIds: result.appliedAssumptionIds,
        locale,
      }),
      systemLines: hydroponicSystemLinesFrom(result, traces, locale),
      products: match.products,
      bom: hydroponicBomItemsFrom(result, traces, locale),
      assumptions: hydroponicAssumptionsFrom(result, locale),
      overallProvenance: result.overallProvenance,
      createdAt: now,
    };
    const renovated = await this.renovate(state, recommendation, traces, locale, {
      newMainSize: result.supplySize,
      routeLengthM: input.routeLengthM,
      family: result.pipeFamily,
    });
    recommendation = renovated.recommendation;
    traces = renovated.traces;
    await this.repository.save(saveReady(state, recommendation, traces, locale), traces, {
      proseSource: 'template',
    });
    await this.conversations.markSolutionReady(conversationId);
    events.push({ type: 'stage', stage: 'COMPOSING', status: 'done' });
    events.push({
      type: 'stage',
      stage: 'PREPARING_SCHEMATIC',
      status: 'done',
      detail: 'SKEMA ALIRAN SIAP',
    });
    events.push({ type: 'solution.ready', recommendationId: recommendation.id });
    return events;
  }
}

/** Kasus teknis yang belum punya kalkulator atau datanya belum cukup — pemanggil menjawab jujur. */
export class TechnicalCaseNotComputableError extends Error {
  constructor(readonly caseId: string) {
    super(`kasus teknis ${caseId} belum bisa dihitung`);
    this.name = 'TechnicalCaseNotComputableError';
  }
}

/**
 * Sisi terpanjang bangunan, lantai, dan halaman — dasar perkiraan panjang jalur pembuangan;
 * `null` tanpa ukuran bangunan. Septic tank dan saluran di depan tanah (ENG-705).
 */
function houseLayout(
  state: RequirementState,
  solution: { readonly floorHeightM: number; readonly yardM: number | null },
): { planLengthM: number; floors: number; floorHeightM: number; yardM: number } | null {
  const floors = state.building.floors.value ?? 1;
  const { planLengthM, planWidthM } = planOf(state.building.dimensions.value, floors);
  if (planLengthM === null || planWidthM === null) return null;
  return {
    planLengthM: Math.max(planLengthM, planWidthM),
    floors,
    floorHeightM: solution.floorHeightM,
    yardM: solution.yardM ?? 0,
  };
}

/**
 * Ganti (atau kembalikan, `value === null`) satu asumsi kasus teknis. Nilainya diuji dengan hitung
 * coba — angka yang membuat aturan di luar batasnya ditolak dengan pesan, bukan disimpan lalu
 * gagal saat Susun rekomendasi.
 */
export function overrideAssumption(
  state: RequirementState,
  assumptionId: string,
  value: number | null,
  locale: Locale,
): RequirementState {
  const next = withAssumptionOverride(state, assumptionId, value);
  try {
    // Jalur bangunan: hitung coba engine rumah/tempat ibadah dengan nilai barunya.
    if (next.useCase === undefined) {
      computeSolution(solutionInputFrom(next), locale, overridesOf(next));
    } else {
      flowSchematicFor(next, 'uji', locale);
    }
  } catch {
    throw new AssumptionValueRejectedError(
      locale === 'en'
        ? 'That value is outside what can be calculated — try a more typical number.'
        : 'Nilai itu di luar batas hitung — coba angka yang lebih wajar.',
    );
  }
  return next;
}

/**
 * Simpan denah cluster atau kolam setelah hitung coba (pola `overrideAssumption`): denah yang membuat hitungan
 * gagal ditolak saat disimpan, bukan saat Susun rekomendasi.
 */
export function arrangeSite(
  state: RequirementState,
  layout: ArrangedLayout | null,
  locale: Locale,
): RequirementState {
  const next = withSiteLayout(state, layout);
  try {
    flowSchematicFor(next, 'uji', locale);
  } catch {
    throw new SiteLayoutRejectedError(
      locale === 'en'
        ? 'That plan is outside what can be calculated. Try shorter distances.'
        : 'Denah itu di luar batas hitung. Coba jarak yang lebih pendek.',
    );
  }
  return next;
}

/** Hanya fitting yang produknya ketemu (exactOptionalPropertyTypes: kunci dihapus, bukan undefined). */
function productIdsOf<K extends string>(
  ids: Readonly<Record<K, string | undefined>>,
): Partial<Record<K, string>> {
  return Object.fromEntries(
    Object.entries(ids).filter(([, productId]) => productId !== undefined),
  ) as Partial<Record<K, string>>;
}

/** Masukan air limbah tanpa sambungan/jiwa/debit — dasar hitung ulang dengan beban total (P23-02). */
function sewerBaseInput(input: GravityInput): GravityInput {
  return withoutKeys(input, ['connections', 'population', 'designFlowLs']);
}

/** Masukan jaringan tanpa sambungan/jiwa — dasar hitung ulang dengan beban total (P23-02). */
function networkBaseInput(input: NetworkInput): NetworkInput {
  return withoutKeys(input, ['connections', 'population']);
}

/** Salinan objek tanpa kunci tertentu — kunci dihapus, bukan diisi `undefined` (exactOptionalPropertyTypes). */
function withoutKeys<T extends object>(input: T, keys: readonly (keyof T)[]): T {
  return Object.fromEntries(
    Object.entries(input).filter(([key]) => !keys.includes(key as keyof T)),
  ) as T;
}

/** Rekomendasi siap simpan: langkah hitung per baris + baris asumsi yang bisa diubah. */
function saveReady(
  state: RequirementState,
  recommendation: Recommendation,
  traces: readonly IdentifiedTrace[],
  locale: Locale,
): Recommendation {
  // Semua jenis kasus melewati sini: satu baris material per produk katalog, ringkasan dua kalimat.
  const merged = {
    ...recommendation,
    body: firstSentences(recommendation.body),
    bom: mergeBomBySku(recommendation.bom, locale),
  };
  return withAssumptionSources(
    withEditableAssumptions(withCalculationSteps(merged, traces, locale), state, locale),
  );
}
