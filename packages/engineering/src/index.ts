/**
 * Engineering Rule Engine — TypeScript murni, tanpa I/O, tanpa framework.
 *
 * Paket ini sengaja tidak punya dependensi runtime. Itu yang membuat SPEC §25
 * ("perhitungan teknik tidak pernah memanggil LLM") benar secara struktural: tidak ada
 * apa pun untuk dipanggil. Dijaga `scripts/check-engineering-isolation.mjs`.
 *
 * **Seluruh 14 aturan berstatus `REQUIRES_DOMAIN_VALIDATION`** sampai ahli domain
 * Pralon menandatanganinya (OQ-06). Konsekuensinya nyata, bukan administratif: gerbang
 * provenance menurunkan setiap keluaran menjadi `ASSUMED`, sehingga tidak ada satu pun
 * angka teknik yang tampil "TERVERIFIKASI". Itu perilaku yang benar.
 */

export type { AnyRule, RuleCategory, RuleValidationStatus, RuleVersion, TestCase } from './rule.js';
export {
  localized,
  requireInt,
  requireNumber,
  RuleInputError,
  RuleRegistrationError,
  RuleRegistry,
} from './rule.js';

export { gateEngineProvenance } from './provenance.js';
export type { Provenance } from './provenance.js';

export {
  ENG_001,
  ENG_003,
  ENG_005,
  ENG_010,
  ENG_013,
  GROUP_A,
} from './rules/group-a-load-sizing.js';
export type { FixtureCounts, LoadResult, PressureClass } from './rules/group-a-load-sizing.js';

export { ENG_004, ENG_008, GROUP_B } from './rules/group-b-geometry.js';
export type {
  FloorNode,
  FloorPlacement,
  FloorPlanInput,
  FloorPlanResult,
} from './rules/group-b-geometry.js';

export { ENG_012, ENG_015, GROUP_C, pipeJointsPerRun } from './rules/group-c-material.js';
export type { PipeJointInput, PipeJointResult, PipeRunGroup } from './rules/group-c-material.js';

export { ENG_007, ENG_014, GROUP_D } from './rules/group-d-conversation.js';

export { buildSchematic } from './schematic.js';
export type {
  BuildSchematicInput,
  SchematicFloorShape,
  SchematicNodeShape,
  SchematicSegmentShape,
  SchematicShape,
  TrackedNumber,
} from './schematic.js';

export {
  ENG_101,
  ENG_102,
  ENG_103,
  ENG_104,
  ENG_105,
  GROUP_E,
} from './rules/group-e-irrigation.js';
export type {
  IrrigationBomLine,
  IrrigationMethod,
  SourceElevation,
} from './rules/group-e-irrigation.js';

// ── Fase 1 asisten teknik umum: registry parameter, asumsi, ketergantungan, kesiapan ──
export { DEFAULT_ENGINEERING_LOCALE, unitLabel } from './parameters/locale.js';
export type { EngineeringLocale } from './parameters/locale.js';
export {
  PARAMETERS,
  isParameterKey,
  parameterDefinition,
  parameterLabel,
  parameterOptionLabels,
  parameterQuestion,
  parameterReason,
} from './parameters/registry.js';
export type {
  ParameterDefinition,
  ParameterDomain,
  ParameterImportance,
  ParameterKey,
  ParameterKind,
} from './parameters/registry.js';
export {
  ASSUMPTIONS,
  apply as applyAssumption,
  assumption,
  assumptionCondition,
  assumptionDescription,
  assumptionStandard,
  assumptionReader,
  assumptionsFor,
} from './parameters/assumptions.js';
export type {
  AppliedAssumption,
  AssumptionConfidence,
  AssumptionDefinition,
  AssumptionOverrides,
} from './parameters/assumptions.js';
export {
  DEPENDENCIES,
  improvingInputsFor,
  isCalculatedKey,
  missingInputsFor,
} from './parameters/dependencies.js';
export type { CalculatedKey, Dependency } from './parameters/dependencies.js';
export {
  OUTPUT_LABELS,
  OUTPUT_LABELS_EN,
  OUTPUT_REQUIREMENTS,
  outputLabel,
  resolveReadiness,
} from './parameters/readiness.js';
export type {
  OutputKey,
  OutputRequirement,
  Readiness,
  ReadinessInput,
  ReadinessReport,
} from './parameters/readiness.js';

// ── Fase 2: profil kasus, klasifikasi, ekstraksi konteks teknis, parameter kurang ──
export {
  CASE_PROFILES,
  activeParameters,
  caseProfile,
  caseProfileDescription,
  caseProfileLabel,
  isCaseId,
  unknownDefault,
} from './cases/profiles.js';
export type { CaseId, CaseProfile } from './cases/profiles.js';
export {
  extractTechnicalContext,
  renovationCue,
  spellOutHectares,
  workTypeOf,
} from './cases/extractor.js';
export type { ExtractedParameter } from './cases/extractor.js';
export {
  MAX_QUESTIONS,
  caseReadiness,
  renovationParameters,
  resolveMissingParameters,
} from './cases/missing.js';
export { caseInputIssues, CaseInputInvalidError } from './cases/validation.js';
export {
  houseInputIssues,
  MIN_FLOOR_AREA_PER_BATHROOM_M2,
  type HouseInputFacts,
  type HouseInputIssue,
  type HouseOutlierCode,
} from './house-input-issues.js';
export type { CaseInputIssue } from './cases/validation.js';
export type { CaseReadinessInput, MissingParameter } from './cases/missing.js';

export { HDPE_FROM_METERS, irrigationDutyAssumptionId } from './rules/group-e-irrigation.js';
export {
  HDPE_MM_SIZES,
  PVC_INCH_SIZES,
  PVC_LARGE_SIZES,
  pralonPipeMadeIn,
  sizeTable,
  sizeTableFor,
} from './parameters/size-tables.js';
export type { NominalSize, SizeTableId } from './parameters/size-tables.js';

// ── Fase 3: hidraulik bertekanan ──
export {
  ENG_201,
  ENG_202,
  ENG_203,
  ENG_204,
  ENG_205,
  ENG_206,
  ENG_207,
  ENG_714,
  GROUP_F,
  frictionLossOf,
  tdhOf,
  velocityOf,
} from './rules/group-f-pressurized.js';
export type {
  CandidateStatus,
  FittingMinorLossItem,
  FittingMinorLossResult,
  MinorFitting,
  PipeRatingCheckInput,
  PipeRatingCheckResult,
  PumpDutyResult,
  SizeCandidate,
  SizingResult,
} from './rules/group-f-pressurized.js';
export { ENG_301, ENG_302, ENG_303, ENG_304, GROUP_G } from './rules/group-g-pond.js';
export type { PondBomLine } from './rules/group-g-pond.js';
export { ENG_311, ENG_312, ENG_313, GROUP_N } from './rules/group-n-hydroponic.js';
export type { HydroponicBomLine } from './rules/group-n-hydroponic.js';
export { computeHydroponic, isGullySizeInch } from './compute-hydroponic.js';
export type { HydroponicInput, HydroponicResult } from './compute-hydroponic.js';
export { computePond } from './compute-pond.js';
export type { PondInput, PondResult } from './compute-pond.js';
export { computePressurized } from './compute-pressurized.js';
// ── Fase 4: gravitasi, air hujan, gorong-gorong, jaringan cluster ──
export {
  culvertStructuralNote,
  ENG_401,
  ENG_402,
  ENG_403,
  ENG_404,
  ENG_405,
  GRAVITY_SIZES,
  GROUP_H,
  manningFullFlow,
} from './rules/group-h-gravity.js';
export type { GravityCandidate, GravitySizingResult } from './rules/group-h-gravity.js';
export { GravityInputError, computeGravity } from './compute-gravity.js';
export type {
  GravityInput,
  GravityKind,
  GravityResult,
  SewerDemand,
  StormwaterSplit,
  TrafficLoad,
} from './compute-gravity.js';
export { SEWER_MINIMUM_SIZE } from './compute-gravity.js';
export { HUNTER_TABLE_MAX_WSFU } from './rules/group-k-house-supply.js';
export { AUTOMATIC_SUPPLY_MAX_WSFU, supplyLoadWsfu } from './supply-load.js';
export type { SupplyLoadInput } from './supply-load.js';
export { computeNetwork } from './compute-network.js';
export {
  clusterMainLengthM,
  defaultSitePlan,
  MAX_PLAN_HOUSES,
  MAX_PLAN_POINTS,
  measureSitePlan,
  tapPoint,
  tapSegment,
} from './site-plan.js';
export type { PlanPoint, SitePlanLayout, SitePlanMeasure } from './site-plan.js';
export { isPondPlan, MAX_PLAN_PONDS, measurePondPlan, pondDrainMeters } from './pond-plan.js';
export type { PipeRun, PondPlanLayout, PondPlanMeasure, PondSize } from './pond-plan.js';
export { BuildingOccupancyUnknownError, computeBuildingWater } from './compute-building.js';
export { computeHouseDrainage } from './compute-house-waste.js';
export type {
  FixtureDrain,
  HouseDrainageInput,
  HouseDrainageResult,
} from './compute-house-waste.js';
export {
  DRAIN_SIZES,
  drainLoadSentence,
  ENG_601,
  ENG_602,
  ENG_603,
  ENG_604,
  ENG_606,
  GROUP_J,
} from './rules/group-j-waste.js';
export type {
  DrainLineResult,
  DrainSize,
  DrainageLoadInput,
  DrainageLoadResult,
  GreyWaterDestination,
  GreyWaterOutletResult,
} from './rules/group-j-waste.js';
export { ENG_801, ENG_802, ENG_803, GROUP_L } from './rules/group-l-worship.js';
export { ENG_901, ENG_902, ENG_903, ENG_904, GROUP_M } from './rules/group-m-renovation.js';
export type {
  ExistingMaterial,
  TieInFittingKind,
  TieInMethod,
  TieInResult,
} from './rules/group-m-renovation.js';
export { sizeWithMm } from './size-label.js';
export {
  computeRenovation,
  existingMaterialOf,
  outerDiameterMmOf,
  renovationModeOf,
  WORK_TYPE_MODE,
} from './compute-renovation.js';
export type { RenovationInput, RenovationMode, RenovationResult } from './compute-renovation.js';
export type { WudhuDrainRow, WudhuRow } from './rules/group-l-worship.js';
export { hasStepTitle, ruleStepTitle } from './rules/step-titles.js';
export { stepFormula, stepQualifier } from './rules/step-formulas.js';
export {
  buildingWaterSchematic,
  gravitySchematic,
  irrigationSchematic,
  networkSchematic,
  hydroponicSchematic,
  pondSchematic,
  pressurizedSchematic,
} from './schematic-flow.js';
export type {
  FlowLeavesShape,
  FlowLinkRole,
  FlowLinkShape,
  FlowNodeShape,
  FlowNodeType,
  FlowSchematicShape,
  FlowSitePlanShape,
  PressurizedSchematicInput,
} from './schematic-flow.js';
export type {
  BuildingTraceGroups,
  BuildingWaterInput,
  BuildingWaterResult,
  FloorBranchResult,
} from './compute-building.js';
export {
  ENG_501,
  ENG_502,
  ENG_503,
  ENG_504,
  ENG_505,
  ENG_506,
  GROUP_I,
} from './rules/group-i-building.js';
export type {
  PressureZone,
  PressureZoneKind,
  TankResult,
  ZoningResult,
} from './rules/group-i-building.js';
export type {
  NetworkInput,
  NetworkKind,
  NetworkSegment,
  NetworkResult,
  WaterSupplyPlan,
} from './compute-network.js';
export type { PipeMaterial, PressurizedInput, PressurizedResult } from './compute-pressurized.js';
export {
  barToHeadM,
  headMToBar,
  inchToMm,
  kmToM,
  lminToLs,
  lsToM3h,
  m3hToLs,
  parseInchLabel,
  shown2,
} from './units.js';
export { computeIrrigation } from './compute-irrigation.js';
export type { IrrigationInput, IrrigationResult } from './compute-irrigation.js';

export { computeSolution } from './compute-solution.js';
export type { CalculationTrace, SolutionInput, SolutionResult } from './compute-solution.js';

/** Registry berisi seluruh 14 aturan, siap dipakai dan diperiksa. */
export { RULE_REGISTRY, ALL_RULES, ruleStandard } from './registry.js';
export { outdatedRules, rulesetStamp } from './ruleset.js';
export type { RuleUse } from './ruleset.js';
export { ASSUMPTION_CATEGORIES, assumptionCategory } from './parameters/assumption-category.js';
export type { AssumptionCategory } from './parameters/assumption-category.js';
export { EngineConsistencyError, assertBalanced } from './consistency.js';
export { tankCoverage, TANK_DEMAND_ASSUMPTION } from './tank-coverage.js';
export type { TankCoverage } from './tank-coverage.js';
