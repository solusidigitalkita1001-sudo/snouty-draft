import { describe, expect, it } from 'vitest';
import type { AssistantStreamEvent, VideoCardItem } from '@snouty/shared-types';
import { understood } from '../../understanding/testing/understood.js';
import {
  FINE_INTENTS,
  KNOWLEDGE_TOPICS,
  PRODUCT_ASPECTS,
} from '../../understanding/domain/labels.js';
import { shownVideoIds, videoAskFor, wantedVideoTopics, withVideoCard } from './video-offer.js';

const ANSWER: readonly AssistantStreamEvent[] = [
  { type: 'message.start', messageId: 'M' },
  { type: 'token', text: 'Pipa disambung dengan lem setelah ujungnya dibersihkan.' },
  { type: 'message.end', messageId: 'M', usage: { in: 0, out: 0, costUsd: 0 } },
];

const VIDEO: VideoCardItem = {
  id: 'v1',
  permalink: 'https://www.instagram.com/reel/v1/',
  thumbnailUrl: null,
  title: 'Cara menyambung pipa dengan lem',
  topic: 'installation',
};

const offer = (
  u: ReturnType<typeof understood>,
  over: Partial<Parameters<typeof videoAskFor>[0]> = {},
) =>
  videoAskFor({
    understanding: u,
    events: ANSWER,
    subject: null,
    isCatalogFamily: (family) => family !== 'galvanis',
    shown: [],
    ...over,
  });

describe('wantedVideoTopics — tabel label → topik video', () => {
  it('topik pengetahuan pemasangan → installation, apa pun intent produknya', () => {
    expect(
      wantedVideoTopics(
        understood('x', { intent: 'knowledge_question', knowledgeTopics: ['sambungan lem'] }),
      ),
    ).toEqual(['installation']);
    expect(
      wantedVideoTopics(
        understood('x', { intent: 'product_concept', knowledgeTopics: ['memotong pipa'] }),
      ),
    ).toEqual(['installation']);
  });

  it('spesifikasi dan pilihan produk → product; pemakaian → usage', () => {
    expect(wantedVideoTopics(understood('x', { intent: 'product_spec' }))).toEqual(['product']);
    expect(
      wantedVideoTopics(understood('x', { intent: 'product_spec', productAspect: 'sizes' })),
    ).toEqual(['product']);
    expect(wantedVideoTopics(understood('x', { intent: 'use_question' }))).toEqual(['usage']);
    expect(
      wantedVideoTopics(understood('x', { intent: 'product_spec', productAspect: 'application' })),
    ).toEqual(['usage']);
    expect(
      wantedVideoTopics(understood('x', { intent: 'product_spec', productAspect: 'joint_type' })),
    ).toEqual(['installation']);
  });

  it('pertanyaan pengetahuan tanpa topik yang dikenali → tanpa video (tidak ditebak)', () => {
    expect(wantedVideoTopics(understood('x', { intent: 'knowledge_question' }))).toEqual([]);
    expect(wantedVideoTopics(understood('x', {}))).toEqual([]);
  });

  it('topik di luar produk Pralon menutup rekomendasi untuk seluruh pesan', () => {
    expect(
      wantedVideoTopics(
        understood('x', {
          intent: 'knowledge_question',
          knowledgeTopics: ['sambungan lem', 'pompa'],
        }),
      ),
    ).toEqual([]);
    expect(
      wantedVideoTopics(
        understood('x', { intent: 'product_concept', knowledgeTopics: ['bahan di luar katalog'] }),
      ),
    ).toEqual([]);
  });

  it('sapaan, harga, komersial, perusahaan, kebutuhan, dan lanjutan bentuk tidak pernah ditemani video', () => {
    const never = FINE_INTENTS.filter(
      (intent) =>
        wantedVideoTopics(
          understood('x', {
            intent,
            knowledgeTopics: ['sambungan lem'],
            productAspect: 'sizes',
          }),
        ).length === 0,
    );
    expect(never).toEqual([
      'greeting',
      'thanks',
      'ack',
      'bye',
      'complaint',
      'question_opener',
      'confused',
      'out_of_scope',
      'capability_question',
      'company_question',
      'competitor_question',
      'price_question',
      'commercial_question',
      'where_to_buy',
      'identity_question',
      'human_contact',
      'requirement_building',
      'requirement_irrigation',
      'requirement_technical',
      'requirement_mutation',
      'clarification_answer',
      'explanation_request',
      'follow_up_continue',
      'follow_up_more',
      'follow_up_brief',
      'follow_up_reference',
      'follow_up_choice',
      'follow_up_reformat',
    ]);
  });

  it('setiap topik pengetahuan dan setiap aspek punya keputusan (tabelnya lengkap)', () => {
    for (const topic of KNOWLEDGE_TOPICS) {
      const wanted = wantedVideoTopics(
        understood('x', { intent: 'knowledge_question', knowledgeTopics: [topic] }),
      );
      expect(wanted.length, topic).toBeLessThanOrEqual(1);
    }
    for (const aspect of PRODUCT_ASPECTS) {
      expect(
        wantedVideoTopics(understood('x', { intent: 'product_spec', productAspect: aspect })),
        aspect,
      ).toHaveLength(1);
    }
  });
});

describe('videoAskFor — pagar eksekusi selektif', () => {
  const installing = (text: string) =>
    understood(text, { intent: 'knowledge_question', knowledgeTopics: ['sambungan lem'] });

  it('jawaban pemasangan → pertanyaan ke pustaka, dengan keluarga yang disebut pesan', () => {
    expect(offer(installing('pvc aw disambung pakai apa'))).toEqual({
      topics: ['installation'],
      families: ['pvc aw'],
      shown: [],
    });
  });

  it('pesan tanpa nama produk memakai keluarga subjek percakapan', () => {
    const subject = {
      kind: 'product',
      entity: 'pvc aw dan hdpe',
      topic: 'comparison',
      depth: 'standard',
    } as const;
    expect(offer(installing('x'), { subject })?.families).toEqual(['pvc aw', 'hdpe']);
    // Subjek kasus atau perusahaan bukan keluarga produk.
    expect(
      offer(installing('x'), { subject: { ...subject, kind: 'case', entity: 'building' } })
        ?.families,
    ).toEqual([]);
  });

  it('keluarga yang hanya pengetahuan (bukan produk Pralon) tidak dicari videonya', () => {
    expect(offer(installing('galvanis disambung pakai apa'))?.families).toEqual([]);
  });

  it('keluarga katalog yang dijawab ikut dihitung', () => {
    expect(
      offer(understood('x', { intent: 'product_range' }), { answeredFamilies: ['FITTING PVC'] }),
    ).toMatchObject({ topics: ['product'], families: ['FITTING PVC'] });
  });

  it('pesaing dan fluida/sistem di luar cakupan → tanpa video', () => {
    expect(offer(installing('rucika disambung pakai apa'))).toBeNull();
    expect(
      offer({ ...installing('x'), mentionsOutOfScopeFluid: true } as ReturnType<typeof understood>),
    ).toBeNull();
    expect(
      offer({
        ...installing('x'),
        mentionsOutOfScopeSystem: true,
      } as ReturnType<typeof understood>),
    ).toBeNull();
  });

  it('jawaban yang berupa serah-terima, penolakan, atau pertanyaan balik → tanpa video', () => {
    const withCard = (card: Extract<AssistantStreamEvent, { type: 'card' }>['card']) => [
      ...ANSWER.slice(0, 2),
      { type: 'card', card } as const,
      ANSWER[2]!,
    ];
    const u = installing('x');
    expect(offer(u, { events: withCard({ kind: 'cta', action: 'CONTACT_TECHNICAL' }) })).toBeNull();
    expect(offer(u, { events: withCard({ kind: 'criteria', items: [] }) })).toBeNull();
    expect(offer(u, { events: withCard({ kind: 'clarification', questions: [] }) })).toBeNull();
    expect(
      offer(u, {
        events: withCard({ kind: 'unsupported', reasons: [], captured: [], slaHours: 24 }),
      }),
    ).toBeNull();
    // Kartu produk adalah bagian jawaban, bukan penolakan.
    expect(offer(u, { events: withCard({ kind: 'product', products: [] }) })).not.toBeNull();
  });

  it('tanpa teks jawaban → tanpa video', () => {
    expect(offer(installing('x'), { events: [ANSWER[0]!, ANSWER[2]!] })).toBeNull();
  });

  it('sapaan dan giliran kebutuhan → tanpa video', () => {
    expect(offer(understood('halo', { intent: 'greeting' }))).toBeNull();
    expect(
      offer(understood('rumah 2 lantai pakai pvc aw', { intent: 'requirement_building' })),
    ).toBeNull();
  });

  it('video yang sudah ditawarkan ikut dikirim sebagai pengecualian', () => {
    expect(offer(installing('x'), { shown: ['v1'] })?.shown).toEqual(['v1']);
  });
});

describe('withVideoCard', () => {
  it('menyisipkan satu kartu video sebelum message.end — data terstruktur, teks jawaban tidak disentuh', () => {
    const events = withVideoCard(ANSWER, [VIDEO]);
    expect(events.map((e) => e.type)).toEqual(['message.start', 'token', 'card', 'message.end']);
    expect(events[1]).toBe(ANSWER[1]);
    expect(events[2]).toEqual({ type: 'card', card: { kind: 'video', videos: [VIDEO] } });
  });

  it('tanpa video, event jawaban dikembalikan apa adanya', () => {
    expect(withVideoCard(ANSWER, [])).toBe(ANSWER);
  });
});

describe('shownVideoIds', () => {
  it('membaca ID dari kartu video yang tersimpan; pesan tanpa kartu tidak mengganggu', () => {
    expect(
      shownVideoIds([
        { cards: [] },
        { cards: [{ kind: 'video', videos: [VIDEO, { ...VIDEO, id: 'v2' }] }] },
        { cards: [{ kind: 'cta', action: 'ANALYZE' }] },
        {} as never,
      ]),
    ).toEqual(['v1', 'v2']);
  });
});
