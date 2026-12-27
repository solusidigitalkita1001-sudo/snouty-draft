/**
 * Video Pralon di samping jawaban (P41-03) — di tingkat giliran: ruas mana yang ditemani video,
 * bentuk event yang sampai ke klien, dan ruas mana yang tidak pernah menyentuh rekomendasinya.
 */
import { describe, expect, it, vi } from 'vitest';
import type { AssistantCard, AssistantStreamEvent, VideoCardItem } from '@snouty/shared-types';
import { MessageService } from './message.service.js';
import { IntentRouter } from './intent-router.js';
import { scriptedUnderstanding } from '../../understanding/testing/understood.js';
import type { VideoRequest } from '../../social-video/application/video-recommendation.service.js';

vi.mock('../../../config/env.js', () => ({
  loadEnv: () => ({ LLM_FAQ_REWRITE: false, LLM_CHAT_REPLY: false }),
}));

const ACTOR = { kind: 'guest', id: 'G'.repeat(26), tier: 'guest', roles: [] } as const;
const ID = 'C'.repeat(26);

const VIDEO: VideoCardItem = {
  id: 'v1',
  permalink: 'https://www.instagram.com/reel/v1/',
  thumbnailUrl: null,
  title: 'Cara menyambung pipa dengan lem',
  topic: 'installation',
};

const HOW_TO_JOIN = 'pipa pvc aw disambungnya gimana?';

function turn(videos: readonly VideoCardItem[] = [VIDEO]) {
  const rows: { role: 'user' | 'assistant'; text: string; cards: readonly AssistantCard[] }[] = [];
  const conversations = {
    find: vi.fn(async () => ({ title: 'x', language: 'id' })),
    messages: vi.fn(async () => rows),
    rename: vi.fn(async () => undefined),
    appendUserMessage: vi.fn(async () => ({ id: 'MSG_USER' })),
    tagIntent: vi.fn(async () => undefined),
    markAnswered: vi.fn(async () => undefined),
    projectContext: vi.fn(async () => null),
    adoptLanguage: vi.fn(async () => undefined),
    appendAssistantMessage: vi.fn(
      async (_id: string, text: string, cards: readonly AssistantCard[]) => {
        rows.push({ role: 'assistant', text, cards });
      },
    ),
  };
  const store = {
    current: vi.fn(async () => null),
    append: vi.fn(async (_id: string, state: unknown, trigger: string) => ({ state, trigger })),
  };
  const ai = {
    classifyIntent: vi.fn(async () => ({ intent: 'PRODUCT_LOOKUP', confidence: 0.9 })),
    parseProductQuestion: vi.fn(),
    titleFor: vi.fn(async () => 'x'),
    extract: vi.fn(async () => ({})),
    writeProse: vi.fn(async () => null),
  };
  const catalog = {
    activeVersion: vi.fn(async () => ({ kind: 'sample' })),
    listProducts: vi.fn(async () => ({ items: [] })),
    familyCounts: vi.fn(async () => []),
  };
  const understanding = {
    ...scriptedUnderstanding({
      [HOW_TO_JOIN]: { intent: 'knowledge_question', knowledgeTopics: ['sambungan lem'] },
      halo: { intent: 'greeting' },
      makasih: { intent: 'thanks' },
      'pralon itu perusahaan apa?': { intent: 'company_question' },
      'harga pvc aw berapa?': { intent: 'price_question' },
      'rumah 2 lantai 3 kamar mandi, air dari toren': { intent: 'requirement_building' },
    }),
    questionVector: vi.fn(async () => ({
      encoderId: 'fake-encoder',
      vector: Float32Array.from([1, 0]),
    })),
  };
  const recommender = { recommend: vi.fn(async (_request: VideoRequest) => videos) };
  const service = new MessageService(
    conversations as never,
    store as never,
    new IntentRouter(ai as never),
    catalog as never,
    { answer: vi.fn() } as never,
    null,
    ai as never,
    null,
    null,
    understanding as never,
    null,
    null,
    null,
    null,
    recommender,
  );
  const say = async (text: string) => {
    rows.push({ role: 'user', text, cards: [] });
    const live: AssistantStreamEvent[] = [];
    const events = await service.handle(ID, ACTOR, text, '2026-12-11T00:00:00Z', (e) =>
      live.push(e),
    );
    return { events, live };
  };
  return { say, recommender, conversations, understanding, service };
}

const videoCards = (events: readonly AssistantStreamEvent[]) =>
  events.flatMap((e) => (e.type === 'card' && e.card.kind === 'video' ? [e.card] : []));

describe('giliran chat — video Pralon di samping jawaban', () => {
  it('jawaban cara menyambung membawa satu kartu video, sebelum message.end, dan ikut tersimpan', async () => {
    const { say, recommender, conversations, understanding } = turn();
    const { events } = await say(HOW_TO_JOIN);

    expect(videoCards(events)).toEqual([{ kind: 'video', videos: [VIDEO] }]);
    expect(events.at(-1)?.type).toBe('message.end');
    expect(events.at(-2)).toEqual({ type: 'card', card: { kind: 'video', videos: [VIDEO] } });
    // Jawabannya tetap ada dan tidak memuat apa pun dari videonya — kartu, bukan teks tempelan.
    const text = events.flatMap((e) => (e.type === 'token' ? [e.text] : [])).join('\n');
    expect(text.trim()).not.toBe('');
    expect(text).not.toContain('instagram');
    expect(text).not.toContain(VIDEO.title);

    expect(recommender.recommend).toHaveBeenCalledTimes(1);
    expect(recommender.recommend).toHaveBeenCalledWith({
      ask: { topics: ['installation'], families: ['pvc aw'], shown: [] },
      question: { encoderId: 'fake-encoder', vector: Float32Array.from([1, 0]) },
    });
    expect(understanding.questionVector).toHaveBeenCalledWith(HOW_TO_JOIN);
    const saved = conversations.appendAssistantMessage.mock.calls.at(-1)!;
    expect(saved[2]).toContainEqual({ kind: 'video', videos: [VIDEO] });
  });

  it('video yang sudah ditawarkan di percakapan dikirim sebagai pengecualian pada giliran berikutnya', async () => {
    const { say, recommender } = turn();
    await say(HOW_TO_JOIN);
    await say(HOW_TO_JOIN);
    expect(recommender.recommend.mock.calls[1]?.[0].ask.shown).toEqual(['v1']);
  });

  it('tidak ada video yang pas → event jawaban persis seperti tanpa fitur ini', async () => {
    const withFeature = await turn([]).say(HOW_TO_JOIN);
    expect(videoCards(withFeature.events)).toEqual([]);
    expect(withFeature.events.map((e) => e.type)).not.toContain('error');
  });

  it('rekomendasi yang melempar galat tidak mengubah jawabannya', async () => {
    const t = turn();
    t.recommender.recommend.mockRejectedValueOnce(new Error('boom'));
    const { events } = await t.say(HOW_TO_JOIN);
    expect(videoCards(events)).toEqual([]);
    expect(events.some((e) => e.type === 'token')).toBe(true);
    expect(events.at(-1)?.type).toBe('message.end');
  });

  it.each([
    ['sapaan', 'halo'],
    ['basa-basi', 'makasih'],
    ['pertanyaan perusahaan', 'pralon itu perusahaan apa?'],
    ['pertanyaan harga', 'harga pvc aw berapa?'],
    ['giliran kebutuhan', 'rumah 2 lantai 3 kamar mandi, air dari toren'],
  ])('%s tidak pernah menyentuh rekomendasi video', async (_name, text) => {
    const { say, recommender, understanding } = turn();
    const { events } = await say(text);
    expect(recommender.recommend).not.toHaveBeenCalled();
    expect(understanding.questionVector).not.toHaveBeenCalled();
    expect(videoCards(events)).toEqual([]);
  });

  it('edit kebutuhan dan jawaban kartu klarifikasi tidak punya jalur ke rekomendasi video', async () => {
    const { recommender, service } = turn();
    await service
      .edit(ID, ACTOR, [{ path: 'building.floors', value: 2 }] as never, '2026-12-11T00:00:00Z')
      .catch(() => undefined);
    await service
      .answerClarification(
        ID,
        ACTOR,
        [{ id: 'building.floors', option: '2' }],
        '2026-12-11T00:00:00Z',
      )
      .catch(() => undefined);
    expect(recommender.recommend).not.toHaveBeenCalled();
  });
});
