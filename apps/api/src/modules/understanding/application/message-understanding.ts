/**
 * Hasil pemahaman satu pesan — SEMUA keputusan bahasa dalam satu objek, dihitung sekali per
 * giliran (satu penyandian), lalu dibaca fungsi-fungsi murni di `context`.
 *
 * `null` berarti "tidak yakin", bukan "tidak". Pemanggil yang memutuskan apa artinya tidak
 * yakin: untuk intent → tanya model generatif; untuk aspek produk → pertanyaan konsep; untuk
 * topik perusahaan → ikhtisar.
 */
import type { LabelScore } from '../domain/classifier.js';
import type {
  CaseChangeLabel,
  CompanyTopicLabel,
  DepthLabel,
  FineIntent,
  FormatLabel,
  KnowledgeTopicLabel,
  MutationOpLabel,
  ProductAspectLabel,
  ReasonRequestLabel,
  ResultQuestionLabel,
  SavingRequestLabel,
  UseCaseLabel,
  ExtremeLabel,
  ClaimCheckLabel,
  ComputeRequestLabel,
} from '../domain/labels.js';

export interface Match<L extends string = string> {
  readonly label: L;
  readonly score: number;
}

export interface MessageUnderstanding {
  readonly text: string;
  /** Penyandi tersedia dan contoh sudah tersandi; bila `false`, semua keputusan makna `null`. */
  readonly available: boolean;
  readonly intent: Match<FineIntent> | null;
  readonly depth: DepthLabel | null;
  readonly format: FormatLabel | null;
  readonly companyTopic: CompanyTopicLabel | null;
  readonly productAspect: ProductAspectLabel | null;
  readonly knowledgeTopics: readonly KnowledgeTopicLabel[];
  /** Arah mutasi kebutuhan (P16-12): tambah/kurangi atas state; `null` = nilai absolut. */
  readonly mutationOp: MutationOpLabel | null;
  /** Ubahan toren atau jenis pekerjaan yang diminta atas kasus yang sedang dihitung (P42-58). */
  readonly caseChange: CaseChangeLabel | null;
  /** Jenis kasus instalasi yang diceritakan (P16-14); `null` = tidak menceritakan instalasi. */
  readonly useCase: UseCaseLabel | null;
  /** Ukuran paling ujung yang diminta (P31-01): terkecil/terbesar; `null` = pertanyaan ukuran biasa. */
  readonly extreme: ExtremeLabel | null;
  /**
   * Pesan meminta hitungannya dibuat sekarang (P31-59) — berdiri sendiri karena pesan yang
   * menyatakan nilai sekaligus memintanya tetap berintent pernyataan kebutuhan.
   */
  readonly computeRequest: ComputeRequestLabel | null;
  /** Klaim ukuran yang diminta dinilai ("bener ga?") — dijawab dengan angka hitungan (P32-10). */
  readonly claimCheck: ClaimCheckLabel | null;
  /** Pesan ini meminta yang murah atau hemat — dijawab apa adanya, tanpa angka (P32-17). */
  readonly savingRequest: SavingRequestLabel | null;
  /** Menanyakan DASAR angka yang sudah dihitung — dijawab dari jejak hitungan (P32-26). */
  readonly reasonRequest: ReasonRequestLabel | null;
  /** Pembicaraan tentang hasil hitungan yang sudah keluar; hanya berarti bila solusinya ada. */
  readonly resultQuestion: ResultQuestionLabel | null;
  /** Bahan pipa yang DIPILIH pesan ini (keluarga kanonis: "hdpe"), bukan sekadar disebut (P42-45). */
  readonly chosenMaterial: string | null;
  /** Bahan yang ditanyakan cocok-tidaknya untuk pekerjaan ini ("bisa pakai hdpe ngga"). */
  readonly askedMaterials: readonly string[];
  /** Isinya nama produk saja ("hdpe"): jawaban bila bahannya sedang ditanya, selain itu pertanyaan. */
  readonly onlyNames: boolean;
  /** Menyebut fluida/kondisi di luar cakupan (air panas, uap, kimia — kosakata). */
  readonly mentionsOutOfScopeFluid: boolean;
  readonly mentionsOutOfScopeSystem: boolean;
  /** Keluarga produk yang disebut (kosakata), kanonis, urut kemunculan. */
  readonly families: readonly string[];
  readonly mentionsCompetitor: boolean;
  readonly mentionsOwnBrand: boolean;
  /** Menyebut bangunan/fixture/sumber air/jenis jalur (kosakata) — isyarat kebutuhan instalasi. */
  readonly mentionsRequirement: boolean;
  /** Peringkat intent lengkap — untuk log "kenapa dikenali begini". */
  readonly intentRanking: readonly LabelScore[];
  /** Lima topik pengetahuan teratas dengan skornya — untuk diagnosis topik yang menang. */
  readonly topicRanking?: readonly LabelScore[];
}

/** Pemahaman kosong (penyandi tidak ada) — hanya kosakata yang terisi. */
export function unavailableUnderstanding(
  text: string,
  lexicon: {
    productFamilies(text: string): readonly string[];
    isOnlyNames(text: string): boolean;
    mentionsCompetitor(text: string): boolean;
    mentionsOwnBrand(text: string): boolean;
    mentionsRequirementEntity(text: string): boolean;
    mentionsOutOfScopeFluid(text: string): boolean;
    mentionsOutOfScopeSystem(text: string): boolean;
  } | null = null,
): MessageUnderstanding {
  return {
    text,
    available: false,
    intent: null,
    depth: null,
    format: null,
    companyTopic: null,
    productAspect: null,
    knowledgeTopics: [],
    mutationOp: null,
    caseChange: null,
    useCase: null,
    extreme: null,
    computeRequest: null,
    claimCheck: null,
    savingRequest: null,
    reasonRequest: null,
    resultQuestion: null,
    chosenMaterial: null,
    askedMaterials: [],
    onlyNames: lexicon?.isOnlyNames(text) ?? false,
    mentionsOutOfScopeFluid: lexicon?.mentionsOutOfScopeFluid(text) ?? false,
    mentionsOutOfScopeSystem: lexicon?.mentionsOutOfScopeSystem(text) ?? false,
    families: lexicon?.productFamilies(text) ?? [],
    mentionsCompetitor: lexicon?.mentionsCompetitor(text) ?? false,
    mentionsOwnBrand: lexicon?.mentionsOwnBrand(text) ?? false,
    mentionsRequirement: lexicon?.mentionsRequirementEntity(text) ?? false,
    intentRanking: [],
  };
}

/** Untuk tes: pemahaman dengan nilai yang ditentukan, sisanya kosong. */
export function understandingOf(
  text: string,
  over: Partial<Omit<MessageUnderstanding, 'text' | 'intent'>> & {
    readonly intent?: FineIntent | Match<FineIntent> | null;
  } = {},
): MessageUnderstanding {
  const { intent, ...rest } = over;
  return {
    ...unavailableUnderstanding(text),
    available: true,
    intent: typeof intent === 'string' ? { label: intent, score: 1 } : (intent ?? null),
    ...rest,
  };
}
