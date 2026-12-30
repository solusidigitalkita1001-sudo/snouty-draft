/**
 * MessageService — orkestrasi satu giliran chat. docs/CONTEXT_ENGINE.md §3.
 *
 * Mengikat lapisan domain (routing, understanding) ke persistensi dan menghasilkan
 * daftar event SSE untuk dialirkan controller. Persistensi hidup di sini, bukan di
 * pipeline domain, supaya urutan tulis (pesan pengguna → snapshot → pesan asisten)
 * ada di satu tempat.
 *
 * Tanpa AI (kunci tidak diset), giliran tidak jatuh: ia mengalirkan `error`
 * `LLM_UNAVAILABLE` yang retryable — jujur bahwa pemahaman bahasa sedang tak
 * tersedia, sambil tetap membiarkan jalur edit deterministik bekerja.
 */

import { resultReply } from './result-replies.js';
import { sameRequirement } from '../domain/same-requirement.js';
import { changesRoofTank } from '../domain/tank-change.js';
import { changesWorkType } from '../domain/work-type-change.js';
import { houseMaterialReply } from './case-change-replies.js';
import { confirmOutliers, isOutlierAnswerId, outlierAnswer } from '../domain/plausibility.js';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type {
  AssistantCard,
  AssistantStreamEvent,
  ConversationSubject,
  IrrigationField,
  RequirementFieldPath,
  RequirementState,
} from '@snouty/shared-types';
import { AI_SERVICE, type AiService } from '../../ai/domain/ai.port.js';
import type { CompanyKnowledgeService } from '../../company-knowledge/application/company-knowledge.service.js';
import type { UnderstandingService } from '../../understanding/application/understanding.service.js';
import type { EntityLexicon } from '../../understanding/domain/vocabulary.js';
import {
  unavailableUnderstanding,
  type MessageUnderstanding,
} from '../../understanding/application/message-understanding.js';
import { isFollowUp, isRequirement } from '../../understanding/domain/labels.js';
import { composeCompanyAnswer } from '../../company-knowledge/domain/company-answer.js';
import { SECTIONS } from '../../company-knowledge/domain/company-profile.js';
import { COMPANY_BRAND } from '../../company-knowledge/domain/company-profile.js';
import { runCompanyQuestion } from './company-question-pipeline.js';
import {
  isChoiceFollowUp,
  isFollowUp as isSubjectFollowUp,
  isFormatFollowUp,
  productSubject,
} from '../domain/subject.js';
import { familiesInMessage, previousRange } from './product-range.js';
import {
  extractionToUpdates,
  fixturesOnNamedFloor,
  floorNamedAsPlace,
} from './extraction-to-updates.js';
import { conversationTitle } from '../domain/conversation-title.js';
import { afterFirstClause, isOpenerReply, socialKind, socialReply } from '../domain/social.js';
import { separateQuestions } from './separate-questions.js';
import { languageByVocabulary } from '../infrastructure/language-vocabulary.js';
import { replyLanguageOf } from '../domain/reply-language.js';
import { LlmUnavailableError } from '../../ai/domain/ai.errors.js';
import { productFaqSystemPrompt } from '../../ai/application/prompts.js';
import { DEFAULT_LOCALE, type Locale } from '@snouty/shared-types';
import { loadEnv } from '../../../config/env.js';
import { ConversationService } from '../../conversation/application/conversation.service.js';
import type { ConversationOwner } from '../../conversation/domain/conversation.repository.js';
import { CatalogQueryService } from '../../product-catalog/application/catalog-query.service.js';
import { ProductQuestionService } from '../../product-knowledge/application/product-question.service.js';
import {
  IntentRouter,
  type RoutingDecision,
  answersFromKnowledge,
  asksSolutionQuantity,
  asksGeneralKnowledge,
  isUnread,
  sourcedQuestionOverCase,
  subjectContinuation,
} from './intent-router.js';
import { answerableTopics } from './knowledge-answer.js';
import { pondSupplyQuestion, simpleSolutionReason, solutionReasonReply } from './solution-facts.js';
import { simpleAnswerFor } from '../infrastructure/simple-answers.js';
import {
  caseFromHouseCount,
  applyTechnicalAnswers,
  detectTechnicalCase,
  technicalAnswerValue,
  technicalGuidance,
  typedAnswers,
} from '../domain/technical.js';
import {
  applyEdit,
  endEvent,
  followUpCard,
  materialFitFor,
  optionalQuestionCard,
  runUnderstanding,
  understoodReply,
} from './message-pipeline.js';
import { irrigationGuidance } from './irrigation-guidance.js';
import { executePlan } from './plan-executor.js';
import {
  aspectOfSpokenFamily,
  asksBeforeSolution,
  hasFixedAnswer,
  isConfidentStandalone,
  isStructuredProductFollowUp,
  namesCatalogFamily,
  type TurnPlanner,
} from './turn-planner.js';
import type { FamilyCount } from '../../product-catalog/domain/catalog.repository.js';
import {
  answerToUpdate,
  bathroomsFromRooms,
  summarizeAnswers,
  type ClarificationAnswer,
} from '../domain/clarification.js';
import { applyCaseSwitchAnswer, CASE_SWITCH_ID } from '../domain/case-switch.js';
import { withCompleteness } from '../domain/completeness.js';
import {
  applyIrrigationAnswers,
  irrigationAnswerValue,
  isIrrigationField,
} from '../domain/irrigation.js';
import { mergeRequirement } from '../domain/context-merger.js';
import { defaultUpdateFor } from '../domain/requirement-defaults.js';
import { productQueryOf, runProductQuestion } from './product-question-pipeline.js';
import { ReplyWriter, type ReplyTurn } from './reply-writer.js';
import { shownVideoIds, videoAskFor, withVideoCard, type VideoRecommender } from './video-offer.js';
import type { GeneralKnowledgeWriter } from './general-knowledge.js';
import type { RequirementSnapshotRow } from '../domain/requirement-snapshot.repository.js';
import { RequirementSnapshotStore } from './requirement-snapshot.store.js';
import { emptyRequirementState } from '../domain/requirement-state.factory.js';
import type { ActiveSolution, ActiveSolutionRegistry } from '../domain/active-solution.port.js';
import { ulid } from '../../../shared/ulid.js';
import { stageTimer, type StageTimer } from '../../../shared/logging/stage-timer.js';
import type { EventSink } from '../../../shared/sse/event-stream.js';
import type {
  UnansweredReason,
  UnansweredSentenceRecorder,
} from '../../unanswered/domain/unanswered-sentence.js';
import type { Logger } from 'pino';

/** Skor "bingung" di bawah ini hanya kemiripan lemah, bukan orang yang memang bingung. */
const CLEARLY_CONFUSED_SCORE = 0.75;

/** Pertanyaan hasil yang menyebut sendiri nilainya: "1 inci aja gimana", "perlu pompa ga". */
const NAMES_ITS_VALUE: ReadonlySet<string> = new Set(['try_size', 'pump']);

@Injectable()
export class MessageService {
  constructor(
    private readonly conversations: ConversationService,
    private readonly store: RequirementSnapshotStore,
    private readonly router: IntentRouter,
    private readonly catalog: CatalogQueryService,
    private readonly productQuestions: ProductQuestionService,
    @Optional() private readonly reply: ReplyWriter | null = null,
    @Optional() @Inject(AI_SERVICE) private readonly ai: AiService | null = null,
    /** Log profil latensi per giliran (P14-07); opsional supaya tes lama tidak berubah. */
    @Optional() private readonly logger: Logger | null = null,
    /** Pengetahuan perusahaan (Fase 16); tanpa ini pertanyaan perusahaan dijawab teks tetap. */
    @Optional() private readonly company: CompanyKnowledgeService | null = null,
    /**
     * Pemahaman pesan dari contoh (P16-11). Tanpa ini setiap keputusan makna `null` — jujur:
     * router lalu bertanya ke model generatif, dan tidak ada balasan sosial/lanjutan tanpa model.
     */
    @Optional() private readonly understanding: UnderstandingService | null = null,
    /** Perencana giliran (P16-29); tanpa ini router contoh saja. */
    @Optional() private readonly planner: TurnPlanner | null = null,
    /** Solusi aktif percakapan (P22-04); tanpa ini pertanyaan tentang hasil dijawab dari kebutuhan saja. */
    @Optional() private readonly activeSolution: ActiveSolutionRegistry | null = null,
    /**
     * Pengetahuan umum pipa (P30-01); tanpa ini pertanyaan yang tidak tercakup data tetap
     * ditawarkan ke tim teknis, persis seperti sebelumnya.
     */
    @Optional() private readonly knowledge: GeneralKnowledgeWriter | null = null,
    /**
     * Pencatat kalimat tak terjawab (P41-01). Yang diserahkan kepadanya hanya kalimat, jalur, dan
     * label pemahaman — id percakapan dan aktor berhenti di kelas ini.
     */
    @Optional() private readonly unanswered: UnansweredSentenceRecorder | null = null,
    /**
     * Video Pralon di samping jawaban produk (P41-03); tanpa ini, atau dengan pustaka kosong,
     * jawabannya persis seperti sebelumnya.
     */
    @Optional() private readonly videos: VideoRecommender | null = null,
  ) {}

  /**
   * Rekomendasi terakhir percakapan sebagai fakta jawaban (P22-04). `stale` bila snapshot kebutuhan
   * sudah bukan yang dihitung — modelnya diberi tahu, bukan dibiarkan menyebut angka lama sebagai kini.
   */
  private async solutionFor(
    conversationId: string,
    snapshot: RequirementSnapshotRow | null,
    locale: Locale,
  ): Promise<ActiveSolution | null> {
    const stored = await this.activeSolution?.latestFor(conversationId);
    if (!stored) return null;
    // Hasilnya disimpan dalam satu bahasa; pengguna yang berganti bahasa membacanya di bahasanya.
    const recommendation = (await this.activeSolution?.inLanguage?.(stored, locale)) ?? stored;
    if (snapshot === null || recommendation.snapshotId === snapshot.id) {
      return { recommendation, stale: false };
    }
    // Snapshot baru belum tentu KEBUTUHAN baru: subjek percakapan juga menulis snapshot, sehingga
    // satu pertanyaan produk membuat solusi yang baru dihitung dianggap basi — lalu "kenapa toren
    // harus 0,3 bar" memakai 60 detik di model alih-alih membaca angkanya (produksi 2026-10-26).
    const source = await this.store.byId(recommendation.snapshotId);
    return {
      recommendation,
      stale: source === null || !sameRequirement(source.state, snapshot.state),
    };
  }

  /**
   * Memproses satu pesan pengguna dan mengembalikan event untuk dialirkan.
   * `now` disuntikkan demi determinisme pengujian.
   */
  async handle(
    conversationId: string,
    actor: ConversationOwner,
    text: string,
    now: string,
    emit?: EventSink,
    /** hemat = jawaban dari DATA langsung; kualitas = model merangkai jawaban pengetahuan. */
    mode: 'hemat' | 'kualitas' = 'hemat',
  ): Promise<readonly AssistantStreamEvent[]> {
    // Kepemilikan diperiksa di lapisan application (docs/SECURITY.md §4).
    const row = await this.conversations.find(conversationId, actor);
    const userMessage = await this.conversations.appendUserMessage(conversationId, actor, text);

    // Bahasa balasan dari kalimat pengguna, bukan tombol bahasa (keputusan pemilik 2026-10-19).
    // Pesan yang tidak jelas bahasanya ("ok", "4 inch") tetap di bahasa percakapan.
    const locale =
      languageByVocabulary(text) ??
      replyLanguageOf(text, (t) => this.understanding?.entities.withoutNames(t) ?? t) ??
      row.language;
    if (locale !== row.language) {
      await this.conversations.adoptLanguage(conversationId, actor, locale);
    }

    // Judul dari pesan pertama: potongan pesannya dipasang SEKARANG (instan), lalu model
    // memperhalusnya di latar — judul tidak boleh menahan jawaban (di CPU, satu panggilan
    // judul pernah 57 detik rata-rata). Riwayat memuat ulang setelah giliran selesai, jadi
    // judul model terlihat paling lambat pada pembukaan berikutnya.
    if (row.title === null || row.title === undefined) {
      await this.conversations.rename(conversationId, actor, fallbackTitle(text));
      this.refineTitleInBackground(conversationId, actor, text, locale);
    }

    const messageId = ulid();

    if (!this.ai) return llmUnavailable(messageId);

    // Proyek (P24-02): catatan proyek (lokasi, sumber air, bahan) ikut dipahami pada giliran
    // PERTAMA konsultasi di dalamnya, seperti pengguna menuliskannya di awal cerita. Pesan yang
    // tersimpan tetap kalimat pengguna; grounding tetap berlaku karena catatannya ada di teks.
    const project =
      row.title === null || row.title === undefined
        ? await this.conversations.projectContext(conversationId)
        : null;
    const understoodText = project ? `${project.notes}\n${text}` : text;

    try {
      const events = await this.answer(
        conversationId,
        actor,
        understoodText,
        now,
        messageId,
        emit,
        locale,
        mode,
        userMessage.id,
        text,
      );
      await this.retitle(conversationId, actor, row.title ?? null, locale);
      return events;
    } catch (error) {
      // Model terkonfigurasi tetapi tidak terjangkau (kunci ditolak, limit habis,
      // jaringan): nasibnya sama dengan "tanpa model" — jujur lewat event
      // LLM_UNAVAILABLE yang retryable, bukan 503 generik yang membatalkan giliran.
      if (error instanceof LlmUnavailableError) return llmUnavailable(messageId);
      throw error;
    }
  }

  private async answer(
    conversationId: string,
    actor: ConversationOwner,
    text: string,
    now: string,
    messageId: string,
    emit?: EventSink,
    locale: Locale = DEFAULT_LOCALE,
    mode: 'hemat' | 'kualitas' = 'hemat',
    userMessageId: string | null = null,
    /**
     * Kalimat pengguna apa adanya. `text` bisa diawali catatan proyek (P24-02), dan catatan itu
     * memuat lokasi — yang dicatat sebagai tak terjawab hanya yang ia tulis di giliran ini.
     */
    spoken: string = text,
  ): Promise<readonly AssistantStreamEvent[]> {
    const ai = this.ai!;
    // Instrumentasi tahap (P14-07): waktu per tahap giliran, bukan hanya per panggilan model
    // (`llm_calls`). Dicatat ke log terstruktur supaya profil latensi bisa dibaca dari produksi.
    const timer = stageTimer();
    // Giliran dimulai SEKARANG di mata klien — bukan setelah klasifikasi intent (5–30 s di CPU).
    // Bahasanya ikut supaya antarmuka berpindah ke bahasa pengguna (OQ-73), bukan hanya balasan.
    emit?.({ type: 'message.start', messageId, language: locale });
    const snapshot = await this.store.current(conversationId);
    const state = snapshot?.state ?? emptyRequirementState(now);
    const hasExisting = (snapshot?.state.completeness.filled ?? 0) > 0;
    const solution = await this.solutionFor(conversationId, snapshot ?? null, locale);

    // Satu pemahaman per giliran (P16-11): intent, kedalaman, format, topik, keluarga produk —
    // dari contoh (data) + penyandi teks, puluhan milidetik. Semua keputusan di bawah membacanya.
    const u = await this.understandInContext(conversationId, actor, text, state.subject);
    timer.mark('understand');
    if (userMessageId !== null && u.intent) this.tagIntent(userMessageId, u.intent.label);

    // Pembicaraan tentang hasil hitungan ("yakin cukup?", "masa cuma segini") dijawab dari hasilnya,
    // sebelum pesan sosial: kalimat seperti itu mirip keluhan dan pamitan (P42-36).
    // Jawaban yang diketik atas pertanyaan kasus teknis ("pakai hdpe aja") didahulukan: tanpa ini
    // "pvc aja" terbaca pesan lepas dan "hdpe" dijawab penjelasan produk (produksi 2026-12-27).
    const technicalCase = detectTechnicalCase(null, state);
    // "pakai hdpe aja, harganya berapa?" menunggu jawaban harganya; "udah pvc aja biar murah" hanya
    // terbaca mirip pertanyaan harga, dan tidak punya potongan lain yang menanyakannya.
    const asksPriceToo = u.intent?.label === 'price_question' && /[,;.?!]\s/.test(text.trim());
    const answersCase =
      technicalCase !== null &&
      !asksPriceToo &&
      typedAnswers(state, technicalCase, text, u).length > 0;
    // "Bisa pakai hdpe ngga" dijawab di atas kasusnya. Pertanyaan yang punya fakta bersumbernya
    // sendiri ("pvc bisa dikubur ngga") tetap ke sana.
    const asksMaterial =
      technicalCase !== null &&
      !asksPriceToo &&
      !sourcedQuestionOverCase(u, hasExisting) &&
      materialFitFor(u, technicalCase, locale) !== null;
    // Ubahan atas bangunan yang sudah tercatat — toren dinaikkan, pipanya diganti sebagian, bahannya
    // dipilih — mengubah kebutuhannya. Dulu hanya hasil lamanya yang dibacakan lagi (uji tim
    // 2026-12-28: "masih pakai struktur pipa lamanya").
    const changesBuilding =
      hasExisting &&
      !asksPriceToo &&
      (changesRoofTank(state, u.caseChange, text) ||
        changesWorkType(state, u.caseChange) ||
        houseMaterialReply(state, u, locale) !== null);
    const staysInCase = answersCase || asksMaterial || changesBuilding;
    const aboutResult = staysInCase
      ? null
      : await this.resultAnswer(conversationId, actor, u, text, solution, locale);
    if (aboutResult !== null) {
      const events: AssistantStreamEvent[] = [
        { type: 'message.start', messageId },
        { type: 'token', text: aboutResult },
        endEvent(messageId),
      ];
      for (const event of events.slice(1)) emit?.(event);
      await this.conversations.appendAssistantMessage(
        conversationId,
        aboutResult,
        [],
        null,
        messageId,
      );
      return events;
    }

    // Pesan sosial ("ok makasih", "sip", "bye"): balasan tetap, nol model, nol state.
    const previousReply =
      socialKind(u) === 'confused'
        ? ((await this.conversations.messages(conversationId, actor)).findLast(
            (message) => message.role === 'assistant',
          )?.text ?? null)
        : null;
    const simpler =
      previousReply === null
        ? null
        : await this.simplerAnswer(conversationId, actor, solution, locale, previousReply);
    const social = staysInCase ? null : (simpler ?? socialReply(u, locale, previousReply));
    // Keluhan ("jawab ulang", "dongo"): pertanyaan sebelumnya direncanakan ulang dengan konteks
    // keluhannya — dulu permintaan maaf yang sama diulang (laporan pemilik 2026-10-09). Hanya bila
    // jawabannya BERBEDA dari yang dikeluhkan; selain itu tetap minta diperjelas.
    if (social !== null && u.intent?.label === 'complaint' && this.planner) {
      const again = await this.reanswer(conversationId, actor, state, messageId, locale);
      if (again !== null) {
        for (const event of again.slice(1)) emit?.(event);
        await this.conversations.appendAssistantMessage(
          conversationId,
          textOf(again),
          [],
          null,
          messageId,
        );
        return again;
      }
    }
    if (social !== null) {
      const events: AssistantStreamEvent[] = [
        { type: 'message.start', messageId },
        { type: 'token', text: social },
        endEvent(messageId),
      ];
      for (const event of events.slice(1)) emit?.(event);
      await this.conversations.appendAssistantMessage(conversationId, social, [], null, messageId);
      return events;
    }

    // Giliran terakhir dipakai klasifikasi intent (lanjutan vs pesan lepas), penulis
    // balasan, dan pagar anti-ulang — jadi selalu diambil.
    const history = await this.conversations.messages(conversationId, actor);
    const recentTurns = recentTurnsOf(history);
    const askProduct = (
      message: string,
      understanding: MessageUnderstanding,
      onUnanswered: (reason: UnansweredReason) => void,
    ) =>
      runProductQuestion(
        ai,
        this.catalog,
        this.productQuestions,
        {
          messageId,
          message,
          recentTurns,
          locale,
          understanding,
          lexicon: this.lexicon(),
          solution,
          state,
          ...(state.subject ? { subject: state.subject } : {}),
          // Data resmi yang dicari tetapi belum ada (UNAVAILABLE per topik) — terbaca dari log
          // produksi sebagai bahan OQ-54/55: `grep "data pengetahuan belum ada"`.
          onGap: (gap) =>
            this.logger?.info(
              { conversationId, topic: gap.topic, gap: gap.gap },
              'data pengetahuan belum ada',
            ),
          onUnanswered,
        },
        this.reply,
        // Baku nonaktif: teks deterministiknya utuh; model 7B hampir selalu ditolak pagar
        // struktur — satu menit untuk hasil yang dibuang (env LLM_FAQ_REWRITE).
        mode === 'kualitas' || loadEnv().LLM_FAQ_REWRITE ? productFaqSystemPrompt(locale) : null,
        this.knowledge,
      );

    const questions = await separateQuestions(text, (part) => this.understand(part));
    if (questions !== null) {
      const answers: (readonly AssistantStreamEvent[])[] = [];
      for (const { understanding, kind } of questions) {
        let unanswered: UnansweredReason | undefined;
        if (kind === 'company') {
          const result = await runCompanyQuestion(this.company ?? NO_COMPANY_KNOWLEDGE, {
            messageId,
            understanding,
            subject: undefined,
            locale,
          });
          unanswered = result.unanswered;
          answers.push(result.events);
        } else {
          answers.push(
            await askProduct(understanding.text, understanding, (reason) => {
              unanswered = reason;
            }),
          );
        }
        this.noteAnswer(conversationId, understanding.text, unanswered, understanding);
      }
      const reply = answers.map(textOf).join('\n\n');
      const cards = uniqueCards(answers.flatMap(cardsOf));
      await this.conversations.appendAssistantMessage(
        conversationId,
        reply,
        cards,
        null,
        messageId,
      );
      return [
        { type: 'message.start', messageId },
        { type: 'token', text: reply },
        ...cards.map((card) => ({ type: 'card', card }) as const),
        endEvent(messageId),
      ];
    }
    // Pertanyaan tentang kasus itu sendiri ("kenapa harus pakai pompa transfer?") juga lanjutan:
    // dijawab di atas DATA kasus, bukan lewat perencana ke obrolan umum (uji 2026-10-09: 29 s dan
    // jawaban "kami fokus pada ukuran pipa" padahal pompanya dihitung).
    // Percakapan kasus teknis yang sedang berjalan: jawaban angka ("jaraknya 150 m") adalah
    // lanjutan kebutuhan — tanpa menunggu model menebaknya. Bentuk yang PASTI lain (produk,
    // pesaing, sapaan) tetap lewat router, yang juga memotongnya tanpa model.
    const fine = u.intent?.label;
    // Kasus yang sudah diserahkan ke tim teknis Pralon juga percakapan yang sedang berjalan:
    // "panjang jalurnya 150 meter, dari bak penampung ke 4 mesin" di kasus pabrik lewat perencana
    // ke obrolan umum dan dijawab 37,4 detik prosa ukuran pipa air bersih yang tidak ada
    // hubungannya dengan pertanyaannya (produksi 2026-10-26).
    const handedOff =
      followUpCard(withCompleteness(state), locale)?.kind === 'unsupported' &&
      state.useCase === undefined;
    // Pertanyaan tentang solusi yang SUDAH dihitung (P22-02/04: "toren setinggi apa", "fitting apa saja")
    // dijawab di atas solusinya — bukan diserahkan ke perencana yang bisa memilih jalur kebutuhan.
    const aboutSolution =
      solution !== null &&
      !solution.stale &&
      (fine === 'system_layout_question' ||
        fine === 'explanation_request' ||
        asksSolutionQuantity(u));
    // Kebutuhan yang sedang berjalan: pesan yang tidak dikenali DAN tidak membawa satu nilai pun
    // adalah pertanyaan tentang sistem pengguna sendiri. Dulu ia direncanakan ke obrolan umum lalu
    // ditulis model: "what size pipe do i need" di kantor 3 lantai memakan 49,6 detik dan balik
    // menanyakan sumber air yang baru saja disebut pengguna (produksi 2026-10-26).
    const aboutRequirement =
      !aboutSolution &&
      hasExisting &&
      state.useCase === undefined &&
      fine === undefined &&
      !answersFromKnowledge(u, hasExisting) &&
      !asksGeneralKnowledge(u) &&
      u.families.length === 0 &&
      extractionToUpdates({}, text).length === 0;
    // Alat yang disebut bersama satu lantai di bangunan yang sudah tercatat adalah NILAI — letak
    // alat itu — walau tidak ada satu jumlah pun yang berubah. Di produksi 2026-12-09 "pindahkan
    // dapur ke lantai 2" dijawab ringkasan sistem, lalu "itu yang saya jelaskan sebelumnya".
    const floorsOnRecord = state.building.floors.value;
    const placesFixture =
      state.useCase === undefined &&
      typeof floorsOnRecord === 'number' &&
      floorsOnRecord > 1 &&
      (fixturesOnNamedFloor(text, floorsOnRecord).length > 0 ||
        (u.mutationOp === 'add' && floorNamedAsPlace(text, floorsOnRecord) !== undefined));
    // Pompa dan toren di kasus kolam dijawab dari hitungannya (OQ-105), juga ketika hitungannya
    // belum disusun ulang setelah datanya berubah —
    // bukan penjelasan pompa yang umum, dan bukan daftar data yang sudah tercatat.
    const aboutPondSupply =
      pondSupplyQuestion(
        state.useCase?.kind === 'technical' ? state.useCase.caseId : undefined,
        u.knowledgeTopics,
      ) !== null && extractionToUpdates({}, text).length === 0;
    const continuation =
      placesFixture || staysInCase
        ? ({
            intent: 'REQUIREMENT_STATEMENT',
            confidence: 1,
            shouldExtract: true,
            mutatesState: true,
          } satisfies RoutingDecision)
        : aboutSolution || aboutRequirement || aboutPondSupply
          ? ({
              intent: 'EXPLANATION_REQUEST',
              confidence: 1,
              shouldExtract: false,
              mutatesState: false,
            } satisfies RoutingDecision)
          : // Pertanyaan yang punya FAKTA BERSUMBER tidak ikut lanjutan kasus: "pompanya apa" di kasus
            // sumur dijawab 22,5 detik oleh model, yang balik menanyakan merek pompa dan menyelipkan
            // satu kata Rusia (produksi 2026-10-26). Pesan yang membawa DATA ("bahannya pvc",
            // "jaraknya 150 m") tetap lanjutan kebutuhan — yang dialihkan hanya pertanyaannya.
            (state.useCase?.kind === 'technical' ||
                state.useCase?.kind === 'irrigation' ||
                handedOff) &&
              !sourcedQuestionOverCase(u, hasExisting) &&
              (fine === undefined ||
                isRequirement(fine) ||
                isFollowUp(fine) ||
                CASE_QUESTIONS.has(fine))
            ? ({
                intent: 'REQUIREMENT_STATEMENT',
                confidence: 1,
                shouldExtract: true,
                mutatesState: true,
              } satisfies RoutingDecision)
            : null;
    timer.mark('load');

    // Perencana giliran (P16-29): untuk pesan di tengah percakapan (atau yang tidak dikenali dari
    // contoh), model membaca konteks dan memilih tindakan; kode menjalankannya. Lanjutan teknis
    // yang sudah pasti tidak perlu direncanakan.
    let planned: RoutingDecision | null = null;
    // Kode yang sudah terbukti benar didahulukan; perencana hanya untuk sisanya (uji pemilik
    // 2026-10-09: perencana di depan merusak "boleh"/"tampilin semua" setelah daftar jenis, dan
    // pesan berisi data bangunan dijawab daftar produk).
    const lastAssistant =
      [...recentTurns].reverse().find((t) => t.role === 'assistant')?.text ?? '';
    const listFollowUp =
      previousRange(lastAssistant) !== null &&
      (isSubjectFollowUp(u) ||
        isFormatFollowUp(u) ||
        isChoiceFollowUp(u) ||
        // Ujung ukuran ("yang paling gede berapa?") dibaca kode dari katalog keluarga subjeknya;
        // lewat perencana 3–13 detik dan kadang meleset (audit live 2026-12-25).
        (u.extreme !== null && !u.mentionsRequirement && state.subject?.kind === 'product') ||
        (u.families.length > 0 && u.productAspect === null));
    if (listFollowUp) {
      planned = {
        intent: 'PRODUCT_LOOKUP',
        confidence: 1,
        shouldExtract: false,
        mutatesState: false,
      };
    }
    // Pesan yang membawa nilai kebutuhan terbaca parser nilai adalah giliran kebutuhan, walau kata
    // bendanya bukan bangunan: "pipa lamanya 3/4 inci, panjangnya sekitar 40 meter" lewat perencana
    // selama 10,0 detik untuk sampai ke jalur yang sama (produksi 2026-10-26).
    const statesValues = extractionToUpdates({}, text).length > 0;
    // Topik yang punya fakta bersumber tetap dijawab dari pengetahuan: "apa bedanya pipa drainase
    // dan pipa uPVC?" menyebut jenis jalur (kosakata kebutuhan) dan "drainase" terbaca parser
    // nilai, sehingga pertanyaannya berakhir di jalur kebutuhan — dijawab "Oke, sudah saya catat:
    // pembuangan" setelah 14,7 detik ekstraksi (suite FAQ 16/19, 2026-10-27). Presedensinya sudah
    // ada di answersFromKnowledge: pernyataan kasus bernilai dan topik hitungan yang membawa
    // angkanya sendiri tetap kebutuhan.
    const requirementTurn =
      (u.mentionsRequirement || statesValues) &&
      !answersFromKnowledge(u, hasExisting) &&
      !asksGeneralKnowledge(u) &&
      (u.intent === null ||
        isRequirement(u.intent.label) ||
        u.intent.label === 'clarification_answer');
    if (
      this.planner &&
      continuation === null &&
      planned === null &&
      !requirementTurn &&
      // Topik dengan fakta bersumber dijawab dari pengetahuan, bukan direncanakan model ("apa itu pipa
      // jacking?" dulu jadi daftar jenis katalog; "maksimal suhu berapa?" 26 detik model).
      !answersFromKnowledge(u, hasExisting) &&
      // Pertanyaan pengetahuan pipa yang TIDAK tercakup data juga tidak perlu direncanakan: ruas
      // pertanyaan produk sudah punya jalurnya (P30-01). Dulu "apa itu thrust block dan kapan
      // perlu dipasang?" direncanakan sebagai `case_question` lalu balasannya ditulis model di
      // CPU — 8,7 detik merencanakan plus 54,2 detik menulis, untuk pertanyaan yang jawabannya
      // tidak bergantung pada konteks percakapan sama sekali (produksi 2026-10-26).
      !asksGeneralKnowledge(u) &&
      // Tebal/berat/diameter dalam: tabel standar menjawab langsung (router, P21-09).
      u.productAspect !== 'dimensions' &&
      !isConfidentStandalone(u) &&
      // Sapaan, basa-basi, keluhan, dan di luar topik dijawab teks tetap (P31-18).
      !hasFixedAnswer(u) &&
      !isStructuredProductFollowUp(u, state.subject, text, (f) =>
        this.lexicon().isFittingFamily(f),
      ) &&
      // Pesan yang menyebut sendiri keluarga katalognya dijawab kode dari katalog (P31-02).
      !namesCatalogFamily(u, (f) => this.lexicon().isCatalogFamily(f)) &&
      // Pertanyaan atas solusi yang belum ada dijawab teks tetap yang menyebut data yang ditunggu
      // (P32-43): tidak ada yang bisa direncanakan, dan lewat perencana ia 10,7 detik.
      !asksBeforeSolution(
        u,
        hasExisting,
        solution !== null && solution !== undefined && !solution.stale,
      ) &&
      // Dan aspek produk atas keluarga yang pengguna sendiri sebut beberapa giliran sebelumnya
      // (P32-40): keluarganya dari kosakata, ukurannya dari katalog.
      !aspectOfSpokenFamily(
        u,
        recentTurns
          .filter((t) => t.role === 'user')
          .flatMap((t) => this.lexicon().productFamilies(t.text))
          .filter((f) => this.lexicon().isCatalogFamily(f)),
      ) &&
      // Lanjutan atas subjek aktif ("boleh", "lebih detail dong") diputuskan kode dari subjeknya;
      // lewat perencana dulu ia 10–30 s dan dijawab karangan model (simulasi 2026-10-19).
      subjectContinuation(u, state.subject) === null &&
      (recentTurns.some((t) => t.role === 'assistant') || u.intent === null)
    ) {
      const families = (await this.catalogFamilies()).map((f) => f.family);
      const plan = await this.planner.plan({
        message: text,
        recentTurns,
        families,
        subject: state.subject?.kind === 'product' ? state.subject.entity : null,
        locale,
      });
      timer.mark('plan');
      if (plan !== null) {
        const outcome = await executePlan(plan, {
          catalog: this.catalog,
          reply: this.reply,
          messageId,
          message: text,
          recentTurns,
          state,
          locale,
          hasExisting,
          solution,
          ...(u.intent ? { fineIntent: u.intent.label } : {}),
          named: u.families,
          previousText: [...recentTurns].reverse().find((t) => t.role === 'assistant')?.text ?? '',
          asksAspect: u.productAspect !== null,
        });
        if (outcome.kind === 'answered') {
          const events = await this.withVideos(outcome.events, {
            understanding: u,
            subject: state.subject,
            answeredFamilies: outcome.family === null ? [] : [outcome.family],
            history,
            timer,
          });
          for (const event of events.slice(1)) emit?.(event);
          if (outcome.family !== null) {
            await this.rememberSubject(
              conversationId,
              state,
              productSubject(outcome.family.toLowerCase(), u, state.subject),
            );
          }
          await this.conversations.appendAssistantMessage(
            conversationId,
            textOf(events),
            cardsOf(events),
            null,
            messageId,
          );
          timer.mark('persist');
          this.logTurn(
            conversationId,
            { intent: 'OUT_OF_SCOPE', confidence: 1, shouldExtract: false, mutatesState: false },
            timer,
            plan.action,
          );
          return events;
        }
        if (outcome.kind === 'route') planned = outcome.decision;
      }
    }

    // Pesan yang nilainya sudah terbaca parser nilai tidak perlu dikenali ulang pengklasifikasi
    // maksud: di produksi 2026-10-26 "titik airnya ada 9, panjang pipa yang diganti kira-kira 35
    // meter" di percakapan renovasi ruko memakai 14,5 detik di model untuk angka yang sudah ada
    // di tangan — dan keluarannya jalur yang sama.
    const valuesOnRecord: RoutingDecision | null =
      statesValues && requirementTurn
        ? {
            intent: 'REQUIREMENT_STATEMENT',
            confidence: 1,
            shouldExtract: true,
            mutatesState: false,
          }
        : null;
    const decision =
      continuation ??
      planned ??
      valuesOnRecord ??
      (await this.router.route(u, hasExisting, recentTurns, state.subject));
    timer.mark('route');

    // Pertanyaan perusahaan (Fase 16): ruas sendiri — pengetahuan perusahaan, bukan katalog;
    // subjeknya tersimpan supaya "boleh"/"lengkap dong" berikutnya tetap tentang perusahaan.
    if (decision.intent === 'COMPANY_QUESTION') {
      const result = await runCompanyQuestion(this.company ?? NO_COMPANY_KNOWLEDGE, {
        messageId,
        understanding: u,
        subject: state.subject,
        locale,
      });
      timer.mark('answer');
      this.noteAnswer(conversationId, spoken, result.unanswered, u);
      await this.rememberSubject(conversationId, state, result.subject);
      await this.conversations.appendAssistantMessage(
        conversationId,
        textOf(result.events),
        cardsOf(result.events),
        null,
        messageId,
      );
      timer.mark('persist');
      this.logTurn(conversationId, decision, timer);
      return result.events;
    }

    // Pertanyaan produk: ruas sendiri, nol ekstraksi, jawaban dari katalog.
    if (decision.intent === 'PRODUCT_LOOKUP') {
      let unanswered: UnansweredReason | undefined;
      const answer = await askProduct(text, u, (reason) => {
        unanswered = reason;
      });
      timer.mark('answer');
      this.noteAnswer(conversationId, spoken, unanswered, u);
      // Subjek berganti ke produk yang disebut — pergantian topik yang disengaja pengguna.
      const subject = productSubject(
        // Keluarga katalog yang disebut ("fitting hdpe") lebih tepat dari bahan saja ("hdpe"):
        // lanjutan "kalau ukuran 110 mm?" harus tetap tentang fitting (audit 2026-10-09).
        catalogEntity(text, await this.catalogFamilies()) ?? productQueryOf(u, this.lexicon()),
        u,
        state.subject,
      );
      await this.rememberSubject(conversationId, state, subject);
      const events = await this.withVideos(answer, {
        understanding: u,
        subject: subject ?? state.subject,
        history,
        timer,
      });
      await this.conversations.appendAssistantMessage(
        conversationId,
        textOf(events),
        cardsOf(events),
        null,
        messageId,
      );
      timer.mark('persist');
      this.logTurn(conversationId, decision, timer);
      return events;
    }

    const result = await runUnderstanding(
      ai,
      {
        messageId,
        message: text,
        decision,
        state,
        now,
        recentTurns,
        locale,
        understanding: u,
        solution,
        ...(emit ? { emit: withoutFirstStart(emit) } : {}),
      },
      this.reply,
    );
    timer.mark('answer');
    this.noteUnanswered(spoken, result.unanswered, u);

    if (result.changed) {
      // Kebutuhan yang berubah menjadikan kasusnya subjek aktif: "lanjut" setelah ini berarti
      // melanjutkan kebutuhan, bukan kembali ke pertanyaan perusahaan/produk sebelumnya.
      await this.store.append(
        conversationId,
        { ...result.nextState, subject: caseSubject(result.nextState) },
        result.trigger,
      );
    }

    await this.conversations.appendAssistantMessage(
      conversationId,
      textOf(result.events),
      cardsOf(result.events),
      null,
      messageId,
    );
    timer.mark('persist');
    this.logTurn(conversationId, decision, timer);

    return result.events;
  }

  /**
   * Jawaban produk ditemani video Pralon yang pas (P41-03) — sebagai kartu, sebelum `message.end`.
   *
   * Hanya dua ruas yang memanggil ini: jawaban pertanyaan produk dan jawaban produk dari perencana.
   * Giliran kebutuhan, edit, klarifikasi, sapaan, dan pertanyaan perusahaan tidak pernah sampai ke
   * sini; di dalamnya `videoAskFor` masih menyaring per label sebelum pustaka disentuh.
   */
  private async withVideos(
    events: readonly AssistantStreamEvent[],
    context: {
      readonly understanding: MessageUnderstanding;
      readonly subject: ConversationSubject | null | undefined;
      readonly answeredFamilies?: readonly string[];
      readonly history: readonly { readonly cards: readonly AssistantCard[] }[];
      readonly timer: StageTimer;
    },
  ): Promise<readonly AssistantStreamEvent[]> {
    if (!this.videos) return events;
    const ask = videoAskFor({
      understanding: context.understanding,
      events,
      subject: context.subject,
      answeredFamilies: context.answeredFamilies ?? [],
      isCatalogFamily: (family) => this.lexicon().isCatalogFamily(family),
      shown: shownVideoIds(context.history),
    });
    if (ask === null) return events;
    try {
      const question =
        (await this.understanding?.questionVector?.(context.understanding.text)) ?? null;
      const videos = await this.videos.recommend({ ask, question });
      context.timer.mark('videos');
      return withVideoCard(events, videos);
    } catch (error) {
      // Video adalah pelengkap: galat di sini tidak boleh mengubah jawaban yang sudah benar.
      this.logger?.warn({ err: error }, 'rekomendasi video dilewati');
      return events;
    }
  }

  /** Pemahaman pesan; tanpa layanan pemahaman (tes lama) semua keputusan makna kosong. */
  /**
   * Label pemahaman pesan pengguna sebagai sinyal tahap 5A (P26-02). Di latar: giliran tidak menunggu
   * tulisan ini, dan label yang gagal tertulis tidak sepadan dengan menggagalkan jawaban.
   */
  private tagIntent(messageId: string, label: string): void {
    void this.conversations.tagIntent(messageId, label).catch((error: unknown) => {
      this.logger?.warn({ err: error, messageId }, 'label intent tidak tertulis');
    });
  }

  /**
   * Giliran yang berakhir tanpa jawaban dicatat sebagai kalimat tanpa identitas (P41-01,
   * docs/PRIVACY.md §5). Jalurnya ditetapkan pipeline; di sini hanya diteruskan. Pencatatnya
   * berjalan di latar dan tidak pernah menggagalkan giliran.
   */
  private noteUnanswered(
    sentence: string,
    reason: UnansweredReason | undefined,
    u: MessageUnderstanding,
  ): void {
    if (reason === undefined) return;
    this.unanswered?.record({
      sentence,
      reason,
      intent: u.intent?.label ?? null,
      topic: u.knowledgeTopics[0] ?? u.productAspect ?? u.companyTopic ?? null,
    });
  }

  /**
   * Hasil sebuah pertanyaan produk, perusahaan, atau pengetahuan pipa. `knowledge_gap` tetap
   * terjawab: yang belum ada hanya data resminya. Percakapannya lalu dihitung selesai (P42-53).
   */
  private noteAnswer(
    conversationId: string,
    sentence: string,
    reason: UnansweredReason | undefined,
    u: MessageUnderstanding,
  ): void {
    this.noteUnanswered(sentence, reason, u);
    if (reason !== undefined && reason !== 'knowledge_gap') return;
    void this.conversations.markAnswered(conversationId).catch((error: unknown) => {
      this.logger?.warn({ err: error, conversationId }, 'percakapan terjawab tidak tercatat');
    });
  }

  /**
   * Pesan yang tidak terbaca sendirian ("tanpa motong bisa ga?" sesudah "pipa bocor, benerinnya
   * gimana?") dibaca ulang bersama pertanyaan sebelumnya. Hanya dipakai bila gabungannya menunjuk
   * topik yang punya jawaban; selain itu bacaan aslinya yang berlaku.
   */
  private async understandInContext(
    conversationId: string,
    actor: ConversationOwner,
    text: string,
    subject?: ConversationSubject,
  ): Promise<MessageUnderstanding> {
    const alone = await this.withoutOpening(await this.understand(text));
    const aboutCompany = subject?.kind === 'company' ? await this.asCompanyFollowUp(alone) : null;
    if (aboutCompany !== null) return aboutCompany;
    const opener = socialKind(alone) === 'question_opener';
    if (!opener && !isUnread(alone)) return alone;
    const history = await this.conversations.messages(conversationId, actor);
    if (opener) {
      // Pengguna yang sudah diajak bertanya lalu masih terbaca sebagai pembuka sedang MENGULANG
      // pertanyaannya. Ajakan yang sama dua kali adalah jawaban yang tidak mendengarkan (laporan
      // pemilik 2026-12-25), jadi labelnya dilepas dan pesannya dijawab apa adanya.
      const lastReply = history.findLast((m) => m.role === 'assistant')?.text ?? null;
      return isOpenerReply(lastReply) ? { ...alone, intent: null } : alone;
    }
    const previous = history.filter((m) => m.role === 'user' && m.text !== text).at(-1)?.text;
    if (previous === undefined) return alone;
    const joined = await this.understand(`${previous} ${text}`);
    const topics = joined.knowledgeTopics.filter((t) => answerableTopics().has(t));
    return topics.length === 0
      ? alone
      : { ...alone, intent: joined.intent, knowledgeTopics: topics };
  }

  /**
   * Lanjutan pendek saat yang dibahas perusahaannya: "PT nya jo", "punya siapa?", "kantornya?"
   * tidak menyebut Pralon lagi, jadi sendirian ia tidak terbaca (laporan pemilik 2026-12-30: dijawab
   * "belum punya acuannya"). Dibaca ulang bersama nama yang sedang dibahas; hanya dipakai bila
   * hasilnya memang pertanyaan perusahaan. Pesan yang sudah jelas sendiri tidak disentuh.
   */
  private async asCompanyFollowUp(
    alone: MessageUnderstanding,
  ): Promise<MessageUnderstanding | null> {
    const unsure =
      alone.intent === null ||
      (alone.intent.label === 'confused' &&
        (alone.intentRanking[0]?.score ?? 1) < CLEARLY_CONFUSED_SCORE);
    const ownSubject =
      alone.mentionsOwnBrand ||
      alone.knowledgeTopics.length > 0 ||
      alone.families.length > 0 ||
      alone.productAspect !== null ||
      // "Kantornya?" terbaca jenis bangunan; "kantor 2 lantai" membawa data bangunan sungguhan.
      extractionToUpdates({}, alone.text).some((update) => update.path !== 'building.type');
    if (!unsure || ownSubject) return null;
    const named = await this.understand(`${COMPANY_BRAND} ${alone.text}`);
    if (named.intent?.label !== 'company_question') return null;
    return { ...alone, intent: named.intent, companyTopic: named.companyTopic };
  }

  /**
   * "gw mau nanya. kenapa harus pake produk pralon" dibaca dari pertanyaannya, bukan dari
   * pembukanya: seluruh pesan terbaca sebagai pembuka dan dibalas "Boleh, silakan" (laporan pemilik
   * 2026-12-25). Sisanya hanya dipakai bila ia sendiri terbaca sebagai sesuatu yang berisi.
   */
  private async withoutOpening(whole: MessageUnderstanding): Promise<MessageUnderstanding> {
    const label = whole.intent?.label;
    if (label !== undefined && label !== 'question_opener' && label !== 'greeting') return whole;
    const rest = afterFirstClause(whole.text);
    if (rest === null) return whole;
    if (label === undefined) {
      // Koma juga memisahkan nilai ("rainwater downpipe for a 100 m2 roof, rainfall intensity
      // 120 mm/h"): bagian depannya dilepas hanya bila ia sendiri memang sapaan atau pembuka.
      const opening = whole.text.slice(0, whole.text.lastIndexOf(rest)).trim();
      const head = (await this.understand(opening)).intent?.label;
      if (head !== 'question_opener' && head !== 'greeting') return whole;
    }
    const inner = await this.understand(rest);
    const empty =
      isUnread(inner) || inner.intent?.label === 'greeting' || socialKind(inner) !== null;
    return empty ? whole : { ...inner, text: whole.text };
  }

  private async understand(text: string): Promise<MessageUnderstanding> {
    if (!this.understanding) return unavailableUnderstanding(text);
    const u = await this.understanding.understand(text);
    return u.useCase === null && u.mentionsRequirement
      ? { ...u, useCase: caseFromHouseCount(text) }
      : u;
  }

  /** Kosakata entitas; tanpa layanan pemahaman, kosakata kosong (tidak ada nama yang dikenali). */
  private lexicon(): Pick<
    EntityLexicon,
    'productFamilies' | 'isCatalogFamily' | 'isFittingFamily' | 'aliasesOf' | 'mentionsOwnBrand'
  > {
    return (
      this.understanding?.entities ?? {
        productFamilies: () => [],
        isCatalogFamily: () => true,
        isFittingFamily: () => false,
        aliasesOf: () => [],
        mentionsOwnBrand: () => false,
      }
    );
  }

  /**
   * Menyimpan subjek percakapan bila berubah — snapshot `subject_change` tanpa menyentuh
   * kebutuhan. Subjek yang sama tidak menulis apa pun.
   */
  private async rememberSubject(
    conversationId: string,
    state: RequirementState,
    subject: ConversationSubject | null,
  ): Promise<void> {
    // Subjek yang tidak bisa ditentukan tidak menimpa subjek yang sedang berjalan (P31-11).
    if (subject === null) return;
    if (JSON.stringify(state.subject) === JSON.stringify(subject)) return;
    await this.store.append(conversationId, { ...state, subject }, 'subject_change');
  }

  /** Profil latensi satu giliran: `{ load, route, answer, persist, total }` dalam ms. */
  private logTurn(
    conversationId: string,
    decision: RoutingDecision,
    timer: StageTimer,
    planAction?: string,
  ): void {
    this.logger?.info(
      {
        conversationId,
        intent: decision.intent,
        confidence: decision.confidence,
        ...(planAction ? { plan: planAction } : {}),
        ms: timer.report(),
      },
      'giliran pesan',
    );
  }

  /**
   * Keluarga katalog aktif untuk perencana — di-cache 10 menit (katalog berganti beberapa kali
   * setahun). Katalog tak terbaca → daftar kosong; perencana tetap bisa memilih tindakan non-katalog.
   */
  private familiesCache: { at: number; value: readonly FamilyCount[] } | null = null;

  /**
   * Jawaban dari solusi yang masih berlaku untuk pesan yang membicarakannya; `null` = jalur biasa.
   * Pesan yang membawa nilai kebutuhan ("kalau 2 kamar mandi?") mengubah hitungannya, bukan
   * membicarakannya, kecuali ukuran atau pompa yang memang sedang ditanyakan. Jawaban yang sama tidak dikirim dua kali.
   */
  private async resultAnswer(
    conversationId: string,
    actor: ConversationOwner,
    u: MessageUnderstanding,
    text: string,
    solution: ActiveSolution | null,
    locale: Locale,
  ): Promise<string | null> {
    if (solution === null || solution.stale || u.resultQuestion === null) return null;
    if (u.mentionsCompetitor) return null;
    if (!NAMES_ITS_VALUE.has(u.resultQuestion) && extractionToUpdates({}, text).length > 0) {
      return null;
    }
    const last = (await this.conversations.messages(conversationId, actor)).findLast(
      (message) => message.role === 'assistant',
    )?.text;
    const reply = resultReply(u.resultQuestion, text, solution, locale);
    if (last !== reply) return reply;
    // Hasil yang diminta dijelaskan sekali lagi: dasar hitungannya, bukan teks yang sama.
    return u.resultQuestion === 'overview' ? solutionReasonReply(solution, locale) : null;
  }

  /**
   * "Ga paham, jelasin yang gampang dong": pertanyaan yang baru dijawab dijelaskan ulang dengan
   * bahasa sederhana, dari data atau dari solusinya. `null` bila belum ada versi gampangnya.
   */
  private async simplerAnswer(
    conversationId: string,
    actor: ConversationOwner,
    solution: ActiveSolution | null,
    locale: Locale,
    previousReply: string,
  ): Promise<string | null> {
    // Hanya pertanyaan yang BARU dijawab: sesudah kebingungan kedua, yang ditanya sudah lewat.
    const asked = (await this.recentTurns(conversationId, actor)).findLast(
      (turn) => turn.role === 'user',
    );
    if (asked === undefined) return null;
    const question = await this.understand(asked.text);
    if (socialKind(question) !== null) return null;
    const simple =
      question.reasonRequest === 'reason' && solution !== null && !solution.stale
        ? simpleSolutionReason(solution, locale)
        : simpleAnswerFor(question, locale);
    return simple === previousReply ? null : simple;
  }

  /**
   * Jawab ulang pertanyaan terakhir yang bukan keluhan, lewat perencana. `null` bila tidak ada
   * pertanyaan, rencananya tidak menghasilkan jawaban kode/model, atau jawabannya sama persis
   * dengan yang dikeluhkan — mengulang jawaban yang salah lebih buruk daripada bertanya.
   */
  private async reanswer(
    conversationId: string,
    actor: ConversationOwner,
    state: RequirementState,
    messageId: string,
    locale: Locale,
  ): Promise<readonly AssistantStreamEvent[] | null> {
    if (!this.planner) return null;
    const turns = await this.recentTurns(conversationId, actor);
    const lastAnswer = [...turns].reverse().find((t) => t.role === 'assistant')?.text ?? '';
    let question: string | null = null;
    for (const turn of [...turns].reverse()) {
      if (turn.role !== 'user') continue;
      const understood = await this.understand(turn.text);
      if (socialKind(understood) === null) {
        question = turn.text;
        break;
      }
    }
    if (question === null) return null;
    const u = await this.understand(question);
    const families = (await this.catalogFamilies()).map((f) => f.family);
    const plan = await this.planner.plan({
      message: question,
      recentTurns: turns,
      families,
      subject: state.subject?.kind === 'product' ? state.subject.entity : null,
      locale,
    });
    if (plan === null) return null;
    const outcome = await executePlan(plan, {
      catalog: this.catalog,
      reply: this.reply,
      messageId,
      message: question,
      recentTurns: turns,
      state,
      locale,
      hasExisting: (state.completeness?.filled ?? 0) > 0,
      solution: await this.solutionFor(conversationId, null, locale),
      named: u.families,
      previousText: '',
      asksAspect: u.productAspect !== null,
    });
    if (outcome.kind !== 'answered') return null;
    const text = textOf(outcome.events);
    if (text.trim() === lastAnswer.trim()) return null;
    const lead = locale === 'en' ? 'Sorry, let me answer that again.' : 'Maaf, saya jawab ulang.';
    return [
      { type: 'message.start', messageId },
      { type: 'token', text: `${lead}\n\n${text}` },
      endEvent(messageId),
    ];
  }

  private async catalogFamilies(): Promise<readonly FamilyCount[]> {
    const now = Date.now();
    if (this.familiesCache && now - this.familiesCache.at < 10 * 60_000) {
      return this.familiesCache.value;
    }
    try {
      const value = await this.catalog.familyCounts();
      this.familiesCache = { at: now, value };
      return value;
    } catch {
      return [];
    }
  }

  /**
   * Judul riwayat dari ISI percakapan ("Rumah 3 lantai", "Produk HDPE") begitu isinya ada — dulu
   * judul tetap kalimat pertama, dan riwayat berisi "Hai", "Halo" (laporan pemilik 2026-10-09).
   * Judul tidak pernah menggagalkan giliran.
   */
  private async retitle(
    conversationId: string,
    actor: ConversationOwner,
    before: string | null,
    locale: Locale,
  ): Promise<void> {
    try {
      const snapshot = await this.store.current(conversationId);
      const title = conversationTitle(snapshot?.state ?? null, locale);
      if (title !== null && title !== before) {
        await this.conversations.rename(conversationId, actor, title);
      }
    } catch (error) {
      this.logger?.warn({ conversationId, error }, 'judul percakapan tidak diperbarui');
    }
  }

  /** Judul model menggantikan potongan pesan bila datang; kegagalan apa pun diabaikan. */
  private refineTitleInBackground(
    conversationId: string,
    actor: ConversationOwner,
    firstMessage: string,
    locale: Locale,
  ): void {
    // Judul ditulis model hanya bila diizinkan (`LLM_CHAT_REPLY`): di CPU setiap judul 17 s di
    // antrean model yang sama dengan giliran berikutnya (40 panggilan dalam 6 jam, 2026-10-07).
    // Tanpa itu, judul deterministik dari pesan pertama sudah terpasang sejak percakapan dibuat.
    // Flag sendiri (2026-10-09): dengan balasan percakapan ditulis model, judul ikut antre di CPU
    // yang sama dan menambah ±10 s ke giliran pertama.
    if (!this.ai || !loadEnv().LLM_TITLES) return;
    const ai = this.ai;
    void (async () => {
      try {
        const title = (await ai.titleFor(firstMessage, locale)).trim();
        // Model kecil kadang memuntahkan token lintas aksara ("konsultasi pipaحوا incenter");
        // judul seperti itu lebih buruk daripada potongan pesan — dibuang, bukan dipasang.
        if (isSaneTitle(title)) await this.conversations.rename(conversationId, actor, title);
      } catch {
        // Judul tidak sepadan dengan menggagalkan apa pun — potongan pesan sudah terpasang.
      }
    })();
  }

  /**
   * Edit inline panel kanan (docs/API_CONTRACTS.md §3): **nol panggilan LLM**. Nilai yang
   * diketik pengguna masuk sebagai `user_edited` — presedensi tertinggi — lewat merger yang
   * sama dengan ekstraksi, lalu disimpan sebagai snapshot `user_edit`. Bila tidak ada yang
   * berubah, tidak ada snapshot baru. Hitung ulang solusi bukan urusan rute ini: klien
   * memanggil `/analyze` lagi, karena itulah satu-satunya jalur yang menghasilkan trace.
   */
  async edit(
    conversationId: string,
    actor: ConversationOwner,
    edits: ReadonlyArray<{ readonly path: RequirementFieldPath; readonly value: unknown }>,
    now: string,
  ): Promise<RequirementState> {
    await this.conversations.find(conversationId, actor);
    const snapshot = await this.store.current(conversationId);
    const result = applyEdit(snapshot?.state ?? emptyRequirementState(now), edits, now);
    if (result.changed) await this.store.append(conversationId, result.state, 'user_edit');
    return result.state;
  }

  /**
   * Jawaban kartu klarifikasi — SEMUA pertanyaan dijawab lalu dikirim sekali (keputusan
   * pemilik 2026-10-06: jawaban ditampung, bukan satu giliran per chip). **Nol panggilan
   * LLM**: label chip kita yang membuat, nilainya domain yang tahu (`answerToUpdate`).
   * "Belum tahu" memakai default ASSUMED bila ada. Percakapan tetap koheren: satu gelembung
   * pengguna berisi ringkasan jawaban, satu gelembung asisten berisi kartu lanjutan yang
   * sama seperti setelah ekstraksi (`followUpCard`).
   */
  async answerClarification(
    conversationId: string,
    actor: ConversationOwner,
    answers: readonly ClarificationAnswer[],
    now: string,
  ): Promise<{
    state: RequirementState;
    userText: string;
    card: AssistantCard | null;
    /** Semua kartu giliran ini, berurutan — pertanyaan berpilihan lalu tindak lanjut. */
    cards: readonly AssistantCard[];
    /** Balasan asisten atas jawaban — apa yang tercatat dan apa yang masih ditanya. */
    text: string;
    messageId: string;
  }> {
    const conversation = await this.conversations.find(conversationId, actor);
    const snapshot = await this.store.current(conversationId);
    const state = snapshot?.state ?? emptyRequirementState(now);

    // Jawaban irigasi (`irrigation.*`) masuk ke jalur gunanya; sisanya ke merger kebutuhan.
    const irrigation: Partial<Record<IrrigationField, string>> = {};
    for (const answer of answers) {
      if (!isIrrigationField(answer.id)) continue;
      const value = irrigationAnswerValue(answer.id, answer.option);
      if (value !== null) irrigation[answer.id] = value;
    }
    const applied = applyIrrigationAnswers(state, irrigation);
    const irrigated = Object.keys(irrigation).length > 0 ? applied.state : state;

    // Pilihan lanjut/pindah kasus (OQ-108) lebih dulu: jawaban parameter di kartu yang sama, bila
    // ada, milik kasus yang dipilih.
    const choice = answers.find((answer) => answer.id === CASE_SWITCH_ID);
    const caseChoice = choice
      ? applyCaseSwitchAnswer(irrigated, choice.option)
      : { state: irrigated, changed: false, switched: false };
    const afterIrrigation = caseChoice.state;

    // Jawaban kasus teknis (id = kunci parameter universal) masuk ke parameter kasusnya.
    const technicalAnswers =
      afterIrrigation.useCase?.kind === 'technical'
        ? answers
            .map((answer) => technicalAnswerValue(answer.id, answer.option))
            .filter((value): value is NonNullable<typeof value> => value !== null)
        : [];
    const technical = applyTechnicalAnswers(afterIrrigation, technicalAnswers);
    const base = technical.state;

    // Kartu kewajaran (review putaran 3): "Sudah benar" ditegaskan, ukuran baru menggantikan.
    const outliers = answers
      .map((answer) => outlierAnswer(answer))
      .filter((a): a is NonNullable<typeof a> => a !== null);
    const updates = bathroomsFromRooms(base, [
      ...answers
        .filter((answer) => !isIrrigationField(answer.id))
        .filter((answer) => !isOutlierAnswerId(answer.id))
        .filter((answer) => !technicalAnswers.some((t) => t.key === answer.id))
        .filter((answer) => answer.id !== CASE_SWITCH_ID)
        .map((answer) => answerToUpdate(answer, (path) => defaultUpdateFor(path, state)))
        .filter((update): update is NonNullable<typeof update> => update !== null),
      ...outliers.flatMap((a) => ('update' in a ? [a.update] : [])),
    ]);
    const result = mergeRequirement(base, updates, now);
    const confirmed = confirmOutliers(
      result.state,
      outliers.flatMap((a) => ('confirm' in a ? [a.confirm] : [])),
    );
    const merged = withCompleteness(confirmed.state);
    if (
      result.changed.length > 0 ||
      confirmed.changed ||
      (Object.keys(irrigation).length > 0 && applied.changed) ||
      technical.changed ||
      caseChoice.changed
    ) {
      await this.store.append(conversationId, merged, 'clarification_answer');
    }

    const userText = summarizeAnswers(answers, conversation.language);
    await this.conversations.appendUserMessage(
      conversationId,
      actor,
      userText,
      'clarification_answer',
    );
    const next = followUpCard(merged, conversation.language);
    // Jawaban kartu dihitung seperti jawaban yang diketik (OQ-75). Dulu ukuran dan keran yang
    // dipilih di kartu tercatat, tetapi solusinya tetap yang lama (temuan tim 2026-12-30).
    const computes =
      next?.kind === 'cta' &&
      next.action === 'ANALYZE' &&
      merged.useCase === undefined &&
      (result.changed.length > 0 || confirmed.changed);
    const card: AssistantCard | null = computes ? { ...next, auto: true } : next;
    // Giliran jawaban kartu tidak pernah bisu (laporan pemilik 2026-10-07: kasus teknis yang sisa
    // pertanyaannya angka tidak punya kartu lanjutan → layar diam). Teksnya deterministik.
    // Kasus yang baru dipilih dibuka dengan kalimat pembukanya, seperti giliran pertamanya.
    const text = clarificationReply(merged, card, conversation.language, caseChoice.switched);
    const computed = (await this.activeSolution?.latestFor(conversationId)) ?? null;
    const questions = optionalQuestionCard(
      merged,
      conversation.language,
      computed === null ? null : state,
    );
    const cards = [questions, card].filter((c): c is AssistantCard => c !== null);
    const messageId = ulid();
    await this.conversations.appendAssistantMessage(conversationId, text, cards, null, messageId);
    return { state: merged, userText, card, cards, text, messageId };
  }

  /**
   * State kebutuhan terkini sebuah percakapan — untuk mengisi ulang panel saat riwayat
   * dibuka kembali. Kepemilikan diperiksa lewat `conversations.find` (NOT_FOUND bila
   * bukan milik aktor, sama seperti rute lain).
   */
  async requirement(
    conversationId: string,
    actor: ConversationOwner,
  ): Promise<RequirementState | null> {
    await this.conversations.find(conversationId, actor);
    const snapshot = await this.store.current(conversationId);
    return snapshot?.state ?? null;
  }

  /**
   * Enam giliran terakhir sebelum pesan yang sedang dijawab (pesan itu sendiri sudah
   * tersimpan, jadi dibuang), hanya yang bertext — kartu tanpa teks tidak membantu model.
   */
  private async recentTurns(
    conversationId: string,
    actor: ConversationOwner,
  ): Promise<readonly ReplyTurn[]> {
    return recentTurnsOf(await this.conversations.messages(conversationId, actor));
  }
}

function recentTurnsOf(
  rows: readonly { readonly role: string; readonly text: string }[],
): readonly ReplyTurn[] {
  return rows
    .slice(0, -1)
    .filter((row) => row.text.trim() !== '' && (row.role === 'user' || row.role === 'assistant'))
    .slice(-6)
    .map((row) => ({ role: row.role as ReplyTurn['role'], text: row.text }));
}

/**
 * Judul deterministik dari pesan pertama: klausa pertama (sampai koma/titik/tanda tanya), huruf
 * pertama kapital, maksimal 60 karakter dipotong di batas kata. "saya mau bangun masjid 2 lantai,
 * besarnya…" → "Saya mau bangun masjid 2 lantai".
 */
export function fallbackTitle(firstMessage: string): string {
  const flat = firstMessage.trim().replace(/\s+/g, ' ');
  const clause = flat.split(/[,.;:!?]\s|\s[-–—]\s/)[0] ?? flat;
  const base = clause.length >= 12 ? clause : flat;
  const cut = base.length > 60 ? base.slice(0, 60).replace(/\s+\S*$/, '') : base;
  const trimmed = cut.trim();
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

/** 2–10 kata, aksara Latin saja, tanpa tanda kutip — bentuk yang diminta TITLE_SYSTEM_PROMPT. */
export function isSaneTitle(title: string): boolean {
  if (title.length < 3 || title.length > 80) return false;
  if (!/^[\p{Script=Latin}\p{N}\s,.\-–—/()&]+$/u.test(title)) return false;
  const words = title.split(/\s+/).filter((w) => w.length > 0);
  return words.length >= 2 && words.length <= 10;
}

/**
 * `message.start` sudah dikirim service sebelum routing (supaya klien tahu giliran dimulai
 * sebelum 5–30 detik klasifikasi intent); pipeline tetap menaruhnya di array hasil, tetapi
 * salinannya tidak boleh dikirim dua kali.
 */
function withoutFirstStart(emit: EventSink): EventSink {
  let skipped = false;
  return (event) => {
    if (!skipped && event.type === 'message.start') {
      skipped = true;
      return;
    }
    emit(event);
  };
}

/** Tanpa layanan perusahaan (tes lama, modul belum terpasang): bagian statis saja, tanpa katalog. */
const NO_COMPANY_KNOWLEDGE: Pick<CompanyKnowledgeService, 'answer'> = {
  answer: (question) =>
    Promise.resolve(
      composeCompanyAnswer({
        facts: { sections: SECTIONS, productFamilies: new Map() },
        ...question,
      }),
    ),
};

/**
 * Teks asisten setelah jawaban kartu, per jalur: kasus teknis → data tercatat + pertanyaan
 * tersisa (tanpa kalimat pembuka kasus, sudah disebut); irigasi → arahan irigasi; bangunan →
 * "sudah saya catat …" + langkah berikutnya. Kartu kebijakan membawa teksnya sendiri.
 */
function clarificationReply(
  state: RequirementState,
  card: AssistantCard | null,
  locale: Locale,
  opensCase = false,
): string {
  if (card?.kind === 'unsupported' || card?.kind === 'criteria') return '';
  if (state.useCase?.kind === 'technical')
    return technicalGuidance(state, locale, { withIntro: opensCase });
  if (state.useCase?.kind === 'irrigation')
    return irrigationGuidance(state, locale, { withIntro: false });
  const auto = card?.kind === 'cta' && card.auto === true;
  return understoodReply(state, card?.kind ?? null, locale, undefined, auto) ?? '';
}

/** Subjek KASUS dari kebutuhan yang tercatat: jalur guna khusus bila ada, selain itu bangunan. */
function caseSubject(state: RequirementState): ConversationSubject {
  const entity =
    state.useCase?.kind === 'technical'
      ? state.useCase.caseId
      : state.useCase?.kind === 'irrigation'
        ? 'irrigation'
        : 'building';
  return { kind: 'case', entity, topic: 'requirement', depth: 'standard' };
}

/** Keluarga katalog yang disebut pesan, sebagai entitas subjek ("fitting hdpe"); `null` bila tidak ada. */
function catalogEntity(text: string, families: readonly FamilyCount[]): string | null {
  const named = familiesInMessage(
    text,
    families.map((f) => f.family),
  );
  return named.length > 0 ? named.join(' dan ').toLowerCase() : null;
}

function llmUnavailable(messageId: string): readonly AssistantStreamEvent[] {
  return [
    { type: 'message.start', messageId },
    { type: 'error', code: 'LLM_UNAVAILABLE', retryable: true },
    { type: 'message.end', messageId, usage: { in: 0, out: 0, costUsd: 0 } },
  ];
}

function cardsOf(events: readonly AssistantStreamEvent[]) {
  return events
    .filter((e): e is Extract<AssistantStreamEvent, { type: 'card' }> => e.type === 'card')
    .map((e) => e.card);
}

function textOf(events: readonly AssistantStreamEvent[]): string {
  return joinBlocks(
    events
      .filter((e): e is Extract<AssistantStreamEvent, { type: 'token' }> => e.type === 'token')
      .map((e) => e.text),
  );
}

/**
 * Tiap event `token` adalah satu blok teks utuh, bukan potongan kalimat yang distream — jadi dua
 * blok dalam satu giliran dipisahkan baris kosong. Digabung mentah, jawaban harga dan catatan
 * kebutuhan menempel jadi "…yang Anda butuhkan.Oke, sudah saya catat…" (produksi 2026-10-26).
 */
export function joinBlocks(blocks: readonly string[]): string {
  return blocks.reduce(
    (text, block) => (text === '' || /\n$/.test(text) ? text + block : `${text}\n\n${block}`),
    '',
  );
}

/** Maksud pertanyaan yang, di tengah kasus teknis, menanyakan kasus itu — bukan produk atau harga. */
const CASE_QUESTIONS: ReadonlySet<string> = new Set([
  'explanation_request',
  'system_layout_question',
  'knowledge_question',
  'use_question',
  'advice_request',
]);

/** Dua jawaban bisa membawa tombol yang sama; cukup satu. */
function uniqueCards(cards: readonly AssistantCard[]): AssistantCard[] {
  return [...new Map(cards.map((card) => [JSON.stringify(card), card])).values()];
}
