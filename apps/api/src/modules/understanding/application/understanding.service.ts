/**
 * UnderstandingService — memahami pesan dari CONTOH, bukan dari pola kalimat di kode.
 *
 * Saat boot, semua contoh di katalog data disandikan sekali (vektornya di-cache di berkas,
 * jadi boot berikutnya gratis). Per pesan: satu penyandian, lalu pemeringkat yang belajar dari
 * seluruh contoh di setiap katalog (`trained-ranker.ts`). Di CPU server ini puluhan milidetik — bukan puluhan detik
 * model generatif — dan hasilnya bisa dijelaskan: "dikenali sebagai X karena mirip contoh Y".
 *
 * Yang tidak yakin dibiarkan `null`; pemanggil (router) yang memutuskan apakah model generatif
 * perlu dipanggil. Modul ini tidak tahu apa pun tentang katalog produk, kebutuhan, atau
 * aturan presedensi — itu milik `context`.
 */
import { createHash } from 'node:crypto';
import type { Logger } from 'pino';
import type { TextEncoder } from '../../ai/domain/text-encoder.port.js';
import { maskValues } from '../domain/value-mask.js';
import { examplesOf, type Catalog } from '../domain/catalog.js';
import { decide, type EmbeddedExample, type Verdict } from '../domain/classifier.js';
import type {
  CatalogName,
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
import { TRAINING_SETUP, TrainedRanker } from '../domain/trained-ranker.js';
import type { EntityLexicon } from '../domain/vocabulary.js';
import type { VectorCache } from '../infrastructure/file-vector.cache.js';
import { unavailableUnderstanding, type MessageUnderstanding } from './message-understanding.js';

const QUERY_CACHE_MAX = 500;
/** Jeda sebelum pemanasan yang gagal dicoba lagi — cukup untuk Ollama bangun, tidak membanjirinya. */
const RETRY_MS = 60_000;
/** Batas potongan kalimat; titik dan tanda tanya hanya di akhir kata supaya "1.500" tetap utuh. */
const CLAUSE_END = /(?<=[,;\n])|(?<=[.?!])(?=\s)/;

export class UnderstandingService {
  private readonly rankers = new Map<CatalogName, TrainedRanker>();
  private readonly byName = new Map<CatalogName, Catalog>();
  private readonly queryCache = new Map<string, Float32Array>();
  private readiness: Promise<void>;
  private ready = false;
  /** Pemanasan gagal (Ollama belum siap, batch kehabisan waktu): dicoba lagi, bukan mati seumur proses. */
  private failedAt: number | null = null;

  constructor(
    catalogs: readonly Catalog[],
    private readonly lexicon: EntityLexicon,
    private readonly encoder: TextEncoder | null,
    private readonly cache: VectorCache | null = null,
    private readonly logger: Logger | null = null,
  ) {
    for (const catalog of catalogs) this.byName.set(catalog.name as CatalogName, catalog);
    this.readiness = this.warmUp();
  }

  /** Apakah pemahaman semantik aktif (penyandi ada dan contoh sudah tersandi). */
  get available(): boolean {
    return this.ready;
  }

  /** Kosakata entitas (nama produk, merek, hal-hal kebutuhan) — deterministik, tanpa penyandi. */
  get entities(): EntityLexicon {
    return this.lexicon;
  }

  /** Menunggu penyandian contoh selesai; dipanggil pipeline sebelum pesan pertama. */
  whenReady(): Promise<void> {
    return this.readiness;
  }

  async understand(message: string): Promise<MessageUnderstanding> {
    // Pesan tanpa huruf/angka ("   ?", "👍") tidak mirip apa pun — tanpa ini, vektor dari tanda baca
    // saja "mirip" contoh pendek sembarang (audit live 2026-10-08: "   ?" dijawab kebijakan harga).
    if (!/[\p{L}\p{N}]/u.test(message)) return unavailableUnderstanding(message, this.lexicon);
    await this.readiness;
    if (
      !this.ready &&
      this.encoder &&
      this.failedAt !== null &&
      Date.now() - this.failedAt >= RETRY_MS
    ) {
      this.readiness = this.warmUp();
      await this.readiness;
    }
    if (!this.ready) return unavailableUnderstanding(message, this.lexicon);
    const spelled = this.lexicon.spellOut(message);
    let query: Float32Array;
    let masked: Float32Array;
    try {
      query = await this.encodeQuery(spelled);
      masked = this.anyMasked ? await this.encodeQuery(maskValues(spelled)) : query;
    } catch (error) {
      // Penyandi tumbang di tengah jalan: giliran ini tanpa pemahaman semantik, bukan gagal.
      this.logger?.warn({ err: error }, 'penyandi teks tidak terjangkau');
      return unavailableUnderstanding(message, this.lexicon);
    }

    const material = await this.materialStance(spelled);
    const intent = this.verdict('intent', query);
    const knowledge = this.verdict('knowledge-topic', query);
    return {
      text: message,
      available: true,
      intent: intent.best
        ? { label: intent.best.label as FineIntent, score: intent.best.score }
        : null,
      depth: (this.verdict('depth', query).best?.label as DepthLabel | undefined) ?? null,
      format: (this.verdict('format', query).best?.label as FormatLabel | undefined) ?? null,
      companyTopic:
        (this.verdict('company-topic', query).best?.label as CompanyTopicLabel | undefined) ?? null,
      productAspect:
        (this.verdict('product-aspect', query, masked).best?.label as
          ProductAspectLabel | undefined) ?? null,
      knowledgeTopics: knowledge.matched.map((m) => m.label as KnowledgeTopicLabel),
      mutationOp:
        (this.verdict('mutation-op', query).best?.label as MutationOpLabel | undefined) ?? null,
      caseChange:
        (this.verdict('case-change', query).best?.label as CaseChangeLabel | undefined) ?? null,
      families: this.lexicon.productFamilies(message),
      mentionsCompetitor: this.lexicon.mentionsCompetitor(message),
      mentionsOwnBrand: this.lexicon.mentionsOwnBrand(message),
      mentionsRequirement: this.lexicon.mentionsRequirementEntity(message),
      mentionsOutOfScopeFluid: this.lexicon.mentionsOutOfScopeFluid(message),
      mentionsOutOfScopeSystem: this.lexicon.mentionsOutOfScopeSystem(message),
      useCase: (this.verdict('use-case', query).best?.label as UseCaseLabel | undefined) ?? null,
      // Nilai di pesan ditutupi untuk aspek; untuk terkecil/terbesar justru angkanya yang tidak
      // relevan, jadi kueri biasa yang dipakai.
      extreme: (this.verdict('extreme', query).best?.label as ExtremeLabel | undefined) ?? null,
      computeRequest:
        (this.verdict('compute-request', query).best?.label as ComputeRequestLabel | undefined) ??
        null,
      claimCheck:
        (this.verdict('claim-check', query).best?.label as ClaimCheckLabel | undefined) ?? null,
      savingRequest:
        (this.verdict('saving-request', query).best?.label as SavingRequestLabel | undefined) ??
        null,
      reasonRequest:
        (this.verdict('reason-request', query).best?.label as ReasonRequestLabel | undefined) ??
        null,
      resultQuestion:
        (this.verdict('result-question', query).best?.label as ResultQuestionLabel | undefined) ??
        null,
      ...material,
      onlyNames: this.lexicon.isOnlyNames(message),
      intentRanking: intent.ranked,
      topicRanking: knowledge.ranked.slice(0, 5),
    };
  }

  /** Topik pengetahuan yang disinggung sebuah teks (mis. entitas subjek "pvc d dan pvc aw"). */
  async knowledgeTopics(text: string): Promise<readonly KnowledgeTopicLabel[]> {
    await this.readiness;
    if (!this.ready) return [];
    try {
      const query = await this.encodeQuery(text);
      return this.verdict('knowledge-topic', query).matched.map(
        (m) => m.label as KnowledgeTopicLabel,
      );
    } catch {
      return [];
    }
  }

  /**
   * Vektor sebuah pesan beserta identitas penyandinya — untuk pembanding di luar katalog contoh
   * (caption video, P41-03). Pesan yang baru dipahami sudah ada di cache kueri, jadi ini tidak
   * menyandikan dua kali; `null` bila pemahaman semantik sedang tidak tersedia.
   */
  async questionVector(
    message: string,
  ): Promise<{ readonly encoderId: string; readonly vector: Float32Array } | null> {
    if (!this.ready || !this.encoder) return null;
    try {
      return {
        encoderId: this.encoder.id,
        vector: await this.encodeQuery(this.lexicon.spellOut(message)),
      };
    } catch {
      return null;
    }
  }

  /**
   * Bahan yang dipilih atau ditanyakan pesan ini. Dibaca per potongan kalimat yang menyebut bahan,
   * karena pilihannya sering menumpang pada data lain ("jaraknya 150 m, beda tinggi 10 m, pakai
   * hdpe"). Lebih dari satu bahan yang terpilih berarti pilihannya belum jelas: tidak ada yang dicatat.
   */
  private async materialStance(
    message: string,
  ): Promise<Pick<MessageUnderstanding, 'chosenMaterial' | 'askedMaterials'>> {
    const chosen = new Set<string>();
    const asked = new Set<string>();
    for (const clause of message.split(CLAUSE_END)) {
      const families = this.lexicon.productFamilies(clause);
      if (families.length === 0 || families.some((f) => this.lexicon.isFittingFamily(f))) continue;
      try {
        const vector = await this.encodeQuery(clause.replace(/[,;]\s*$/, ''));
        const label = this.verdict('material-choice', vector).best?.label;
        if (label === 'choose' && families.length === 1) chosen.add(families[0]!);
        if (label === 'ask') families.forEach((f) => asked.add(f));
      } catch {
        return { chosenMaterial: null, askedMaterials: [] };
      }
    }
    return {
      chosenMaterial: chosen.size === 1 ? [...chosen][0]! : null,
      askedMaterials: [...asked],
    };
  }

  private verdict(name: CatalogName, query: Float32Array, masked: Float32Array = query): Verdict {
    const catalog = this.byName.get(name);
    const ranker = this.rankers.get(name);
    if (!catalog || !ranker) return { best: null, matched: [], ranked: [] };
    return decide(catalog, ranker.rank(catalog.maskValues ? masked : query));
  }

  private get anyMasked(): boolean {
    return [...this.byName.values()].some((c) => c.maskValues);
  }

  private async encodeQuery(message: string): Promise<Float32Array> {
    const key = message.trim().toLowerCase();
    const cached = this.queryCache.get(key);
    if (cached) return cached;
    const [vector] = await this.encoder!.encode([key]);
    if (!vector) throw new Error('penyandi tidak mengembalikan vektor');
    if (this.queryCache.size >= QUERY_CACHE_MAX) {
      const oldest = this.queryCache.keys().next().value;
      if (oldest !== undefined) this.queryCache.delete(oldest);
    }
    this.queryCache.set(key, vector);
    return vector;
  }

  private async warmUp(): Promise<void> {
    if (!this.encoder) {
      this.logger?.warn(
        'LLM_MODEL_EMBEDDING tidak diset: pemahaman pertanyaan jatuh ke model generatif',
      );
      return;
    }
    const started = Date.now();
    this.failedAt = null;
    try {
      let flushed = true;
      let exampleCount = 0;
      for (const catalog of this.byName.values()) {
        if (this.rankers.has(catalog.name as CatalogName)) continue; // sudah dari percobaan sebelumnya
        // Contoh ditulis dengan ejaan yang sama dengan kueri, supaya keduanya sebanding.
        const examples = examplesOf(catalog).map((e) => ({
          ...e,
          text: this.lexicon.spellOut(e.text),
        }));
        const vectors = await this.vectorsFor(
          examples.map((e) => (catalog.maskValues ? maskValues(e.text) : e.text.toLowerCase())),
        );
        const embedded: EmbeddedExample[] = examples.map((e, i) => ({ ...e, vector: vectors[i]! }));
        exampleCount += embedded.length;
        this.rankers.set(catalog.name as CatalogName, await this.rankerFor(catalog, embedded));
        // Disimpan per katalog: pemanasan yang gagal di tengah (±7 menit di CPU server) tidak
        // mengulang katalog yang sudah selesai.
        flushed = ((await this.cache?.flush()) ?? true) && flushed;
      }
      // Setelah SEMUA katalog: vektor contoh yang sudah dihapus dari data dibuang dari berkas.
      flushed = ((await this.cache?.prune()) ?? true) && flushed;
      if (!flushed) {
        this.logger?.warn(
          { dir: this.cache?.dir },
          'cache vektor pemahaman tidak bisa ditulis — boot berikutnya menyandikan ulang',
        );
      }
      this.ready = true;
      this.logger?.info(
        {
          encoder: this.encoder.id,
          catalogs: [...this.byName.keys()],
          examples: exampleCount,
          ms: Date.now() - started,
        },
        'contoh pemahaman tersandi',
      );
    } catch (error) {
      this.failedAt = Date.now();
      this.logger?.error(
        { err: error, retryInMs: RETRY_MS },
        'penyandian contoh pemahaman gagal — dicoba lagi pada pesan berikutnya',
      );
    }
  }

  /** Belajar hanya bila contohnya berubah: di CPU server belajar ulang semua katalog ±8 detik. */
  private async rankerFor(
    catalog: Catalog,
    examples: readonly EmbeddedExample[],
  ): Promise<TrainedRanker> {
    if (!this.cache) return TrainedRanker.train(examples);
    const fingerprint = createHash('sha1')
      .update(JSON.stringify([this.encoder!.id, TRAINING_SETUP, catalog.maskValues ?? false]))
      .update(JSON.stringify(examples.map((e) => [e.label, e.text])))
      .digest('hex');
    const stored = this.cache.weights(catalog.name, fingerprint);
    const restored = stored === undefined ? null : TrainedRanker.restore(examples, stored);
    if (restored !== null) return restored;
    const trained = await TrainedRanker.train(examples);
    this.cache.keepWeights(catalog.name, fingerprint, trained.learned);
    return trained;
  }

  private async vectorsFor(texts: readonly string[]): Promise<readonly Float32Array[]> {
    const encoder = this.encoder!;
    const result: (Float32Array | undefined)[] = texts.map((t) => this.cache?.get(encoder.id, t));
    const missing = texts.map((t, i) => ({ t, i })).filter(({ i }) => result[i] === undefined);
    if (missing.length > 0) {
      const fresh = await encoder.encode(missing.map((m) => m.t));
      missing.forEach(({ t, i }, k) => {
        result[i] = fresh[k]!;
        this.cache?.set(encoder.id, t, fresh[k]!);
      });
    }
    return result as Float32Array[];
  }
}
