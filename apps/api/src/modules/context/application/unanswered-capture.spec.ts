/**
 * P41-01 — giliran yang berakhir tanpa jawaban menandai jalurnya, dan yang sampai ke pencatat
 * hanya kalimat + jalur + label. Yang dipaku di sini:
 *   - tiap ruas menandai jalurnya sendiri (bukan menebak dari teks balasan);
 *   - giliran yang MENJAWAB tidak menandai apa pun;
 *   - pencatat tidak pernah menerima id percakapan, id pesan, atau aktor;
 *   - catatan proyek tidak ikut tercatat — hanya kalimat yang ditulis di giliran itu.
 */
import type { CatalogVersionKind, Product } from '@snouty/shared-types';
import { describe, expect, it, vi } from 'vitest';
import { AiOutputInvalidError } from '../../ai/domain/ai.errors.js';
import type { AiService } from '../../ai/domain/ai.port.js';
import type { ProductAnswer } from '../../product-knowledge/domain/product-answer.js';
import type { UnansweredReason } from '../../unanswered/domain/unanswered-sentence.js';
import {
  TEST_LEXICON,
  scriptedUnderstanding,
  understood,
} from '../../understanding/testing/understood.js';
import { emptyRequirementState } from '../domain/requirement-state.factory.js';
import { runCompanyQuestion } from './company-question-pipeline.js';
import type { RoutingDecision } from './intent-router.js';
import { runUnderstanding, type PipelineInput } from './message-pipeline.js';
import { MessageService } from './message.service.js';
import { runProductQuestion, type ProductQuestionInput } from './product-question-pipeline.js';

vi.mock('../../../config/env.js', () => ({
  loadEnv: () => ({
    LLM_FAQ_REWRITE: false,
    LLM_CHAT_REPLY: false,
    LLM_STRUCTURED_RETRY: false,
    LLM_SOLUTION_PROSE: false,
  }),
}));

const T0 = '2026-12-11T00:00:00.000Z';

const AW: Product = {
  id: 'A'.repeat(26),
  sku: 'AW',
  name: 'Pipa PVC AW',
  family: 'PVC AW',
  category: 'PIPA AIR BERSIH · SNI',
  description: 'Pipa untuk air bersih bertekanan.',
  status: 'active',
  sizes: ['1/2"', '3/4"'],
  material: { provenance: 'VERIFIED', value: 'uPVC' },
  standard: { provenance: 'VERIFIED', value: 'SNI 06-0084' },
  pressureClass: { provenance: 'UNAVAILABLE', value: null },
  rodLength: { provenance: 'VERIFIED', value: '4 m' },
  jointType: { provenance: 'VERIFIED', value: 'Solvent cement' },
  application: { provenance: 'VERIFIED', value: 'Air bersih' },
  sourceDocument: 'Katalog 2026',
  sourcePage: 14,
  catalogVersionId: 'V'.repeat(26),
  imageUrl: null,
};

function catalog(byTerm: Record<string, Product[]>, kind: CatalogVersionKind = 'pralon') {
  const all = Object.values(byTerm).flat();
  return {
    async activeVersion() {
      return { id: 'V', label: 'v1', sourceDocument: 'dok', kind, status: 'active' } as never;
    },
    async listProducts({ q }: { q?: string }) {
      return { items: byTerm[q ?? ''] ?? [], nextCursor: null };
    },
    async familyCounts() {
      return [...new Set(all.map((p) => p.family))].map((family) => ({ family, count: 1 }));
    },
    async productNamesInFamily(family: string) {
      return all.filter((p) => p.family === family).map((p) => p.name);
    },
    async categoryCounts() {
      return [];
    },
  };
}

const parsing = (parse: { productQuery: string | null; aspect: ProductAnswer['aspect'] | null }) =>
  ({ parseProductQuestion: async () => ({ size: null, ...parse }) }) as never;
const answering = (answer: ProductAnswer) => ({ answer: async () => answer });

/** Menjalankan ruas produk dan mengembalikan jalur yang ditandainya (`null` = terjawab). */
async function productExit(
  ai: never,
  cat: ReturnType<typeof catalog>,
  questions: { answer: () => Promise<ProductAnswer> },
  message: string,
  labels: Parameters<typeof understood>[1],
): Promise<UnansweredReason | null> {
  const seen: UnansweredReason[] = [];
  const input: ProductQuestionInput = {
    messageId: 'm',
    message,
    understanding: understood(message, labels),
    lexicon: TEST_LEXICON,
    onUnanswered: (reason) => seen.push(reason),
  };
  await runProductQuestion(ai, cat, questions as never, input);
  expect(seen.length).toBeLessThanOrEqual(1);
  return seen[0] ?? null;
}

describe('ruas pertanyaan produk menandai jalurnya', () => {
  const STANDARD: ProductAnswer = {
    kind: 'value',
    productId: AW.id,
    aspect: 'standard',
    provenance: 'VERIFIED',
    value: 'SNI 06-0084',
    sourceDocument: 'Katalog 2026',
    sourcePage: 14,
  };

  it('spesifikasi yang terjawab dari katalog: tidak ditandai', async () => {
    expect(
      await productExit(
        parsing({ productQuery: 'pvc aw', aspect: 'standard' }),
        catalog({ 'pvc aw': [AW] }),
        answering(STANDARD),
        'standar pvc aw apa?',
        { intent: 'product_spec', productAspect: 'standard' },
      ),
    ).toBeNull();
  });

  it('konsep yang dijelaskan dari katalog: tidak ditandai', async () => {
    expect(
      await productExit(
        parsing({ productQuery: 'pvc aw', aspect: null }),
        catalog({ 'pvc aw': [AW] }),
        answering({} as never),
        'apa itu pvc aw?',
        { intent: 'product_concept' },
      ),
    ).toBeNull();
  });

  it('tidak ada fakta bersumber sama sekali → no_source', async () => {
    expect(
      await productExit(
        parsing({ productQuery: 'xyz', aspect: null }),
        catalog({}, 'sample'),
        answering({} as never),
        'apa itu xyz?',
        { intent: 'product_concept' },
      ),
    ).toBe('no_source');
  });

  it('produk yang tidak ada di katalog Pralon → not_in_catalog', async () => {
    expect(
      await productExit(
        parsing({ productQuery: 'hdpe', aspect: 'sizes' }),
        catalog({}),
        answering({} as never),
        'ukuran hdpe apa saja?',
        { intent: 'product_spec', productAspect: 'sizes' },
      ),
    ).toBe('not_in_catalog');
  });

  it('kolom katalognya kosong → spec_missing', async () => {
    expect(
      await productExit(
        parsing({ productQuery: 'pvc aw', aspect: 'pressure_class' }),
        catalog({ 'pvc aw': [AW] }),
        answering({
          kind: 'insufficientData',
          productId: AW.id,
          aspect: 'pressure_class',
          provenance: 'UNAVAILABLE',
          sourceDocument: 'Katalog 2026',
          sourcePage: 14,
        }),
        'tekanan kerja pvc aw?',
        { intent: 'product_spec', productAspect: 'pressure_class' },
      ),
    ).toBe('spec_missing');
  });

  it('pertanyaan yang tidak terbaca tidak dijawab daftar ragam → no_source', async () => {
    const failing = {
      parseProductQuestion: async () => {
        throw new AiOutputInvalidError('product_question', 'rusak');
      },
    } as never;
    expect(await productExit(failing, catalog({}), answering({} as never), '???', {})).toBe(
      'no_source',
    );
  });

  it('pengetahuan yang data resminya belum ada → knowledge_gap', async () => {
    expect(
      await productExit(
        parsing({ productQuery: null, aspect: null }),
        catalog({}),
        answering({} as never),
        'Apakah bisa pipa PVC dipakai untuk air panas pengganti PPR?',
        { intent: 'knowledge_question', knowledgeTopics: ['air panas'], families: ['pvc', 'ppr'] },
      ),
    ).toBe('knowledge_gap');
  });
});

describe('ruas pemahaman menandai jalurnya', () => {
  const ai = (): AiService =>
    ({
      extract: vi.fn(() => Promise.resolve({ building: {}, fixtures: {}, water: {} })),
      classifyIntent: vi.fn(),
      titleFor: vi.fn(),
      writeProse: vi.fn(() => Promise.resolve(null)),
    }) as unknown as AiService;
  const extract: RoutingDecision = {
    intent: 'REQUIREMENT_STATEMENT',
    confidence: 0.9,
    shouldExtract: true,
    mutatesState: false,
  };
  const input = (message: string, over: Partial<PipelineInput> = {}): PipelineInput => ({
    messageId: '01JBMESSAGE00000000000000AB',
    message,
    decision: extract,
    state: emptyRequirementState(T0),
    now: T0,
    ...over,
  });
  const noExtract = (over: Partial<RoutingDecision>): RoutingDecision => ({
    intent: 'CLARIFICATION_NEEDED',
    confidence: 0.3,
    shouldExtract: false,
    mutatesState: false,
    ...over,
  });

  it('kebutuhan yang terbaca dan tercatat: tidak ditandai', async () => {
    const result = await runUnderstanding(
      ai(),
      input('masjid 2 lantai, 2 kamar mandi, 4 wastafel, 1 dapur, air dari toren di atap'),
    );
    expect(result.changed).toBe(true);
    expect(result.unanswered).toBeUndefined();
  });

  it('maksud yang tidak terbaca → not_understood', async () => {
    const result = await runUnderstanding(ai(), input('asdf', { decision: noExtract({}) }));
    expect(result.unanswered).toBe('not_understood');
  });

  it('giliran yang kehabisan waktu → timed_out', async () => {
    const result = await runUnderstanding(
      ai(),
      input('pipa apa yang cocok?', {
        decision: noExtract({ confidence: 0, modelUnavailable: true }),
      }),
    );
    expect(result.unanswered).toBe('timed_out');
  });

  it('di luar topik → out_of_scope', async () => {
    const message = 'resep nasi goreng dong';
    const result = await runUnderstanding(
      ai(),
      input(message, {
        decision: noExtract({ intent: 'OUT_OF_SCOPE', confidence: 0.9 }),
        understanding: understood(message, { intent: 'out_of_scope' }),
      }),
    );
    expect(result.unanswered).toBe('out_of_scope');
  });

  it('sapaan dan pertanyaan kemampuan bukan pertanyaan yang gagal dijawab', async () => {
    for (const [message, intent] of [
      ['halo', 'greeting'],
      ['kamu bisa apa aja?', 'capability_question'],
    ] as const) {
      const result = await runUnderstanding(
        ai(),
        input(message, {
          decision: noExtract({ intent: 'OUT_OF_SCOPE', confidence: 0.9 }),
          understanding: understood(message, { intent }),
        }),
      );
      expect(result.unanswered).toBeUndefined();
    }
  });

  it('kasus yang diserahkan ke tim teknis → technical_handoff', async () => {
    const message = 'pipa buat jalur air panas boiler hotel butuh apa?';
    const result = await runUnderstanding(
      ai(),
      input(message, { understanding: understood(message, { intent: 'requirement_building' }) }),
    );
    expect(result.unanswered).toBe('technical_handoff');
  });

  it('pembuka: yang menyebut sesuatu dicatat, yang hanya membuka percakapan tidak', async () => {
    const opener = 'mau nanya2 dong';
    const plain = await runUnderstanding(
      ai(),
      input(opener, { understanding: understood(opener) }),
    );
    expect(plain.unanswered).toBeUndefined();

    const named = 'pralon ada yang begituan ga?';
    const withSubject = await runUnderstanding(
      ai(),
      input(named, { understanding: understood(named) }),
    );
    expect(withSubject.unanswered).toBe('not_understood');
  });
});

describe('ruas pertanyaan perusahaan menandai jalurnya', () => {
  const run = (needsTeam: boolean) =>
    runCompanyQuestion({ answer: async () => ({ text: 'jawaban', needsTeam }) } as never, {
      messageId: 'm',
      understanding: understood('visi misi pralon apa?', {
        intent: 'company_question',
        companyTopic: 'vision_mission',
      }),
      subject: undefined,
    });

  it('bagian tanpa sumber → company_unknown; yang terjawab tidak ditandai', async () => {
    expect((await run(true)).unanswered).toBe('company_unknown');
    expect((await run(false)).unanswered).toBeUndefined();
  });
});

describe('MessageService → pencatat', () => {
  const ACTOR = { kind: 'guest', id: 'G'.repeat(26), tier: 'guest', roles: [] } as const;
  const CONVERSATION = 'C'.repeat(26);

  async function service(script: Parameters<typeof scriptedUnderstanding>[0]) {
    const { IntentRouter } = await import('./intent-router.js');
    const conversations = {
      find: vi.fn(async () => ({ title: null, language: 'id' })),
      messages: vi.fn(async () => []),
      rename: vi.fn(async () => undefined),
      appendUserMessage: vi.fn(async () => ({ id: 'MSG_USER' })),
      tagIntent: vi.fn(async () => undefined),
      markAnswered: vi.fn(async () => undefined),
      projectContext: vi.fn(async () => null as { name: string; notes: string } | null),
      adoptLanguage: vi.fn(async () => undefined),
      appendAssistantMessage: vi.fn(async () => undefined),
    };
    const store = { current: vi.fn(async () => null), append: vi.fn(async () => undefined) };
    const ai = {
      classifyIntent: vi.fn(async () => ({ intent: 'PRODUCT_LOOKUP', confidence: 0.9 })),
      parseProductQuestion: vi.fn(async () => ({ productQuery: 'xyz', aspect: null, size: null })),
      titleFor: vi.fn(async () => 'Judul'),
      extract: vi.fn(async () => ({})),
      writeProse: vi.fn(async () => null),
    };
    const record = vi.fn();
    const svc = new MessageService(
      conversations as never,
      store as never,
      new IntentRouter(ai as never),
      catalog({}, 'sample') as never,
      { answer: vi.fn() } as never,
      null,
      ai as never,
      null,
      null,
      scriptedUnderstanding(script) as never,
      null,
      null,
      null,
      { record },
    );
    return { svc, record, conversations };
  }

  it('hanya kalimat, jalur dan label — tanpa id percakapan, id pesan, atau aktor', async () => {
    const { svc, record } = await service({ 'apa itu xyz?': { intent: 'product_concept' } });
    await svc.handle(CONVERSATION, ACTOR, 'apa itu xyz?', T0);
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith({
      sentence: 'apa itu xyz?',
      reason: 'no_source',
      intent: 'product_concept',
      topic: null,
    });
    const passed = JSON.stringify(record.mock.calls);
    expect(passed).not.toContain(CONVERSATION);
    expect(passed).not.toContain(ACTOR.id);
    expect(passed).not.toContain('MSG_USER');
  });

  it('catatan proyek tidak ikut: yang dicatat hanya kalimat giliran ini', async () => {
    const { svc, record, conversations } = await service({});
    conversations.projectContext.mockResolvedValueOnce({
      name: 'Rumah Pak Budi Bekasi',
      notes: 'alamat proyek di Jalan Melati 5',
    });
    await svc.handle(CONVERSATION, ACTOR, 'apa itu xyz?', T0);
    expect(record).toHaveBeenCalled();
    for (const [turn] of record.mock.calls as [{ sentence: string }][]) {
      expect(turn.sentence).toBe('apa itu xyz?');
    }
  });

  it('hanya pertanyaan yang terjawab yang menjadikan percakapannya selesai (P42-53)', async () => {
    const hot = 'Apakah bisa pipa PVC dipakai untuk air panas pengganti PPR?';
    const { svc, conversations } = await service({
      makasih: { intent: 'thanks' },
      'apa itu xyz?': { intent: 'product_concept' },
      [hot]: {
        intent: 'knowledge_question',
        knowledgeTopics: ['air panas'],
        families: ['pvc', 'ppr'],
      },
    });
    await svc.handle(CONVERSATION, ACTOR, 'makasih', T0);
    await svc.handle(CONVERSATION, ACTOR, 'apa itu xyz?', T0);
    expect(conversations.markAnswered).not.toHaveBeenCalled();

    await svc.handle(CONVERSATION, ACTOR, hot, T0);
    expect(conversations.markAnswered).toHaveBeenCalledWith(CONVERSATION);
  });

  it('giliran yang terjawab tidak sampai ke pencatat', async () => {
    const { svc, record } = await service({ makasih: { intent: 'thanks' } });
    await svc.handle(CONVERSATION, ACTOR, 'makasih', T0);
    expect(record).not.toHaveBeenCalled();
  });
});
