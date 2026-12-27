/** Laporan pemilik 2026-12-25: pertanyaan yang diawali "gw mau nanya" dibalas ajakan bertanya. */
import { describe, expect, it, vi } from 'vitest';
import { scriptedUnderstanding, understood } from '../../understanding/testing/understood.js';
import { isOpenerReply } from '../domain/social.js';
import { EXAMPLES_ONLY_AI } from './examples-only-ai.js';
import { IntentRouter } from './intent-router.js';
import { MessageService } from './message.service.js';

vi.mock('../../../config/env.js', () => ({
  loadEnv: () => ({ LLM_FAQ_REWRITE: false, LLM_CHAT_REPLY: false }),
}));

const ACTOR = { kind: 'guest', id: 'G'.repeat(26), tier: 'guest', roles: [] } as const;
const ANSWER = /alasan orang memilih Pralon/;

function chat(intent = 'PRODUCT_LOOKUP') {
  const said: { role: 'user' | 'assistant'; text: string }[] = [];
  const route = vi.fn(async () => ({ intent, confidence: 0.9 }));
  const service = new MessageService(
    {
      find: vi.fn(async () => ({ title: 'x' })),
      messages: vi.fn(async () => [...said]),
      rename: vi.fn(),
      appendUserMessage: vi.fn(async (_c: string, _a: unknown, text: string) => {
        said.push({ role: 'user', text });
        return { id: 'M' };
      }),
      tagIntent: vi.fn(async () => undefined),
      markAnswered: vi.fn(async () => undefined),
      projectContext: vi.fn(async () => null),
      adoptLanguage: vi.fn(),
      appendAssistantMessage: vi.fn(async (_c: string, text: string) => {
        said.push({ role: 'assistant', text });
      }),
    } as never,
    { current: vi.fn(async () => null), append: vi.fn() } as never,
    { route } as never,
    {
      search: vi.fn(async () => []),
      activeVersion: vi.fn(async () => ({ id: 'V', kind: 'demo' })),
      list: vi.fn(async () => ({ items: [], total: 0 })),
    } as never,
    {} as never,
    null,
    EXAMPLES_ONLY_AI,
    null,
    null,
    scriptedUnderstanding({
      'gw mau nanya': { intent: 'question_opener' },
      'gw mau nanya. kenapa harus pake produk pralon': { intent: 'question_opener' },
      'kenapa harus pake produk pralon': {
        intent: 'competitor_question',
        knowledgeTopics: ['alasan pilih pralon'],
      },
      'oi gw kan nanya itu tadi': { intent: 'question_opener' },
      'atap 100 m2, kenapa harus pake produk pralon': {},
      'halo kak, kenapa harus pake produk pralon': {},
      'halo kak,': { intent: 'greeting' },
    }) as never,
  );
  const ask = async (text: string) => {
    await service.handle('C'.repeat(26), ACTOR, text, 'T');
    return said.at(-1)!.text;
  };
  return { ask };
}

describe('pertanyaan yang diawali pembuka', () => {
  it('dijawab pertanyaannya, bukan pembukanya', async () => {
    expect(await chat().ask('gw mau nanya. kenapa harus pake produk pralon')).toMatch(ANSWER);
  });

  it('sapaan di depannya dilepas, tetapi keterangan berkoma tidak', async () => {
    expect(await chat().ask('halo kak, kenapa harus pake produk pralon')).toMatch(ANSWER);
    expect(
      await chat('OUT_OF_SCOPE').ask('atap 100 m2, kenapa harus pake produk pralon'),
    ).not.toMatch(ANSWER);
  });

  it('pembuka saja tetap diajak bertanya, tetapi tidak dua kali berturut-turut', async () => {
    const { ask } = chat('OUT_OF_SCOPE');
    expect(isOpenerReply(await ask('gw mau nanya'))).toBe(true);
    expect(isOpenerReply(await ask('oi gw kan nanya itu tadi'))).toBe(false);
  });

  it('tanda tanya di tengah obrolan tidak dibalas perkenalan', async () => {
    const router = new IntentRouter(EXAMPLES_ONLY_AI);
    const alone = await router.route(understood('??'), false);
    const later = await router.route(understood('??'), false, [
      { role: 'assistant', text: 'Pipanya kelas AW.' },
    ]);
    expect(alone.intent).toBe('OUT_OF_SCOPE');
    expect(later.intent).toBe('CLARIFICATION_NEEDED');
  });
});
