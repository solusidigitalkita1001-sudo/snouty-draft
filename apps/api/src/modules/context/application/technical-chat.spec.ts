/**
 * Kasus teknis yang sedang berjalan (laporan pemilik 2026-10-09, gedung 12 lantai): pesan tanpa
 * data baru ("lu belum nanya kamar mandi", "kasih gw pilihan") dijawab di atas DATA kasus, bukan
 * template yang sama diulang; pesan yang membawa data tetap memakai panduan deterministik.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../config/env.js', () => ({
  loadEnv: () => ({ LLM_CHAT_REPLY: true, LLM_STRUCTURED_RETRY: false, LLM_SOLUTION_PROSE: false }),
}));
import type { RequirementState } from '@snouty/shared-types';
import { emptyRequirementState } from '../domain/requirement-state.factory.js';
import { applyTechnicalFacts } from '../domain/technical.js';
import { mergeRequirement } from '../domain/context-merger.js';
import { runUnderstanding, type PipelineInput } from './message-pipeline.js';
import type { ReplyWriter } from './reply-writer.js';
import type { RoutingDecision } from './intent-router.js';
import { understood } from '../../understanding/testing/understood.js';
import { extractionToUpdates } from './extraction-to-updates.js';

const T0 = '2026-10-09T00:00:00.000Z';
const decision: RoutingDecision = {
  intent: 'REQUIREMENT_STATEMENT',
  confidence: 0.9,
  shouldExtract: true,
  mutatesState: false,
};
const building: RequirementState = applyTechnicalFacts(
  emptyRequirementState(T0),
  'multistorey_building_water',
  'gedung dengan luas 100 x 30 12 lantai',
).state;

function writer() {
  const write = vi.fn((_input: { facts: string; fallback: string }) =>
    Promise.resolve({ text: 'Betul, kamar mandi per lantai belum saya tanya.', source: 'model' }),
  );
  return { reply: { write } as unknown as ReplyWriter, write };
}
const input = (message: string): PipelineInput => ({
  messageId: '01JBMESSAGE00000000000000AB',
  message,
  decision,
  state: building,
  now: T0,
});

describe('kasus teknis berjalan — pesan tanpa data baru', () => {
  it('"lu belum nanya kamar mandi" / "kasih gw pilihan": balasan langsung dari daftar pertanyaan, tanpa model', async () => {
    for (const message of [
      'oi lu belum nanya nih butuh kamar mandi brp, wastafelnya,dll',
      'kasih gw pilihan',
    ]) {
      const { reply, write } = writer();
      const { events } = await runUnderstanding(
        null,
        { ...input(message), understanding: understood(message, { intent: 'complaint' }) },
        reply,
      );
      expect(write).not.toHaveBeenCalled();
      const token = events.find((e) => e.type === 'token') as { text: string };
      expect(token.text).toBe(
        'Yang masih saya perlukan: kamar mandi/toilet per lantai, wastafel per lantai, tinggi bangunan, dan tekanan yang dibutuhkan. Pilihannya ada di bawah, atau ketik angkanya langsung; kalau mau langsung lihat hitungannya, tekan **Susun rekomendasi**.',
      );
      expect(events.filter((e) => e.type === 'card')).toHaveLength(2);
    }
  });

  it('pertanyaan yang butuh penjelasan tetap dijawab model di atas DATA kasus', async () => {
    const { reply, write } = writer();
    const message = 'kenapa harus pakai pompa transfer?';
    await runUnderstanding(
      null,
      { ...input(message), understanding: understood(message, { intent: 'explanation_request' }) },
      reply,
    );
    expect(write).toHaveBeenCalledOnce();
    const facts = write.mock.calls[0]![0].facts;
    expect(facts).toContain('Air bersih gedung bertingkat');
    expect(facts).toContain('Tiap lantai ada berapa kamar mandi atau toilet?');
  });

  it('pesan yang membawa data tetap memakai panduan, tanpa model', async () => {
    const { reply, write } = writer();
    const { events, nextState } = await runUnderstanding(
      null,
      input('6 toilet per lantai, 4 wastafel per lantai'),
      reply,
    );
    expect(write).not.toHaveBeenCalled();
    const params = (nextState.useCase as { parameters: Record<string, { value: unknown }> })
      .parameters;
    expect(params['bathrooms_per_floor']?.value).toBe(6);
    expect(params['basins_per_floor']?.value).toBe(4);
    const token = events.find((e) => e.type === 'token') as { text: string };
    expect(token.text).toContain('kamar mandi/toilet per lantai 6');
  });
});

describe('pembuka balasan model', () => {
  it('seruan pendek dibuang bila ada DATA; sapaan tanpa DATA dibiarkan', async () => {
    const { withoutOpener } = await import('./reply-writer.js');
    expect(withoutOpener('Benar sekali! supaya rencananya presisi, pilih di bawah.', 'DATA')).toBe(
      'Supaya rencananya presisi, pilih di bawah.',
    );
    expect(withoutOpener('Benar juga! Kamar mandi per lantai belum saya tanya.', 'DATA')).toBe(
      'Kamar mandi per lantai belum saya tanya.',
    );
    expect(withoutOpener('Ukurannya 3/4" untuk cabang.', 'DATA')).toBe(
      'Ukurannya 3/4" untuk cabang.',
    );
    expect(withoutOpener('Halo! Ada yang bisa dibantu?', undefined)).toBe(
      'Halo! Ada yang bisa dibantu?',
    );
  });
});

describe('kartu pertanyaan di samping Susun rekomendasi', () => {
  it('kasus gedung yang sudah bisa dihitung tetap menampilkan pilihan kamar mandi, wastafel, tinggi', async () => {
    const { events } = await runUnderstanding(null, {
      messageId: '01JBMESSAGE00000000000000AB',
      message: 'oi gw mau bikin gedung dengan luas 100 x 30 12 lantai, apa aja yang dibutuhin',
      decision,
      state: emptyRequirementState(T0),
      now: T0,
    });
    const cards = events
      .filter((e) => e.type === 'card')
      .map(
        (e) =>
          (
            e as unknown as {
              card: { kind: string; questions?: { id: string; options: string[] }[] };
            }
          ).card,
      );
    expect(cards.map((c) => c.kind)).toEqual(['clarification', 'cta']);
    const byId = Object.fromEntries(cards[0]!.questions!.map((q) => [q.id, q.options]));
    expect(Object.keys(byId)).toEqual(
      expect.arrayContaining(['bathrooms_per_floor', 'basins_per_floor', 'building_height']),
    );
    expect(byId['building_height']).toEqual(['42 m', '48 m', '54 m']);
    const token = events.find((e) => e.type === 'token') as { text: string };
    expect(token.text).toContain('pilih jawabannya di bawah');
    expect(token.text).not.toMatch(/beberapa hal ini:\n\n/);
  });
});

describe('data kasus yang saling bertentangan', () => {
  it('12 lantai setinggi 10 m: ditanya balik, tanpa tombol Susun rekomendasi', async () => {
    // Tinggi dari kartu pilihan/ketikan → parameter kasus; 10 m untuk 12 lantai = 0,83 m per lantai.
    const tc = building.useCase as { kind: 'technical'; parameters: Record<string, unknown> };
    const state = {
      ...building,
      useCase: {
        ...tc,
        parameters: {
          ...tc.parameters,
          building_height: { label: 'Tinggi bangunan', value: 10, origin: 'known' },
        },
      },
    } as unknown as RequirementState;
    const { events } = await runUnderstanding(null, { ...input('oke'), state });
    const token = events.find((e) => e.type === 'token') as { text: string };
    expect(token.text).toContain('0,83 m per lantai');
    const kinds = events
      .filter((e) => e.type === 'card')
      .map((e) => (e as unknown as { card: { kind: string } }).card.kind);
    expect(kinds).not.toContain('cta');
  });
});

describe('kasus rumah berjalan — pesan tanpa data baru (P31-09)', () => {
  const house = mergeRequirement(
    emptyRequirementState(T0),
    [
      { path: 'building.type', value: 'residential', source: 'user_stated' },
      { path: 'building.floors', value: 2, source: 'user_stated' },
      { path: 'fixtures.bathrooms', value: 3, source: 'user_stated' },
      { path: 'water.source', value: 'municipal', source: 'user_stated' },
    ],
    T0,
  ).state;
  // Ekstraksi memang dilewati untuk rumah (P31-07); yang diuji di sini penulis BALASAN.
  const quietAi = { extract: () => Promise.resolve({}) } as unknown as Parameters<
    typeof runUnderstanding
  >[0];

  it('"oke lanjut" dan "ada yang lebih murah ga" dijawab teks tetap, tanpa model', async () => {
    for (const [message, intent] of [
      ['oke lanjut', 'follow_up_continue'],
      ['ada yang lebih murah ga', 'follow_up_choice'],
    ] as const) {
      const { reply, write } = writer();
      const { events } = await runUnderstanding(
        quietAi,
        { ...input(message), state: house, understanding: understood(message, { intent }) },
        reply,
      );
      expect(write).not.toHaveBeenCalled();
      const token = events.find((e) => e.type === 'token') as { text: string };
      // Jalur biasa menjawabnya dari DATA kasus: yang sudah tercatat, lalu tombol hitungnya.
      expect(token.text).toContain('sudah saya catat');
    }
  });
});

describe('permintaan daftar barang di kasus yang datanya belum lengkap (P31-13)', () => {
  it('"material listnya dong" tidak dijawab kalimat dorongan yang sama', async () => {
    const message = 'material listnya dong';
    const { reply, write } = writer();
    const { events } = await runUnderstanding(
      null,
      { ...input(message), understanding: understood(message, { intent: 'follow_up_more' }) },
      reply,
    );
    expect(write).not.toHaveBeenCalled();
    const token = events.find((e) => e.type === 'token') as { text: string };
    expect(token.text).toContain('Daftar barangnya keluar dari hitungannya');
    expect(token.text).toContain('kamar mandi/toilet per lantai');
  });
});

describe('pertanyaan "bisa apa" (P31-15)', () => {
  it('dijawab teks tetap tentang yang dikerjakan di sini, tanpa model', async () => {
    const message = 'lu bisa ngitung ga sih';
    const { reply, write } = writer();
    const { events } = await runUnderstanding(
      null,
      {
        ...input(message),
        decision: {
          intent: 'OUT_OF_SCOPE',
          confidence: 1,
          shouldExtract: false,
          mutatesState: false,
        },
        understanding: understood(message, { intent: 'capability_question' }),
      },
      reply,
    );
    expect(write).not.toHaveBeenCalled();
    const token = events.find((e) => e.type === 'token') as { text: string };
    expect(token.text).toMatch(/^Bisa\. Yang saya kerjakan di sini/);
    expect(token.text).not.toContain('di luar yang bisa saya bantu');
  });
});

describe('pertanyaan atas solusi yang sudah dihitung (P31-20)', () => {
  const solution = {
    recommendation: {
      headline: 'Air bersih rumah 2 lantai dari toren atap',
      needs: [{ kind: 'rooftop_tank', count: 1 }],
      systemLines: [{ role: 'main', name: 'Pipa utama', size: '1"', path: 'Toren ke riser' }],
      bom: [
        { item: 'Pipa PVC AW', purpose: 'Pipa utama', size: '1"', quantity: 2, unit: 'batang' },
        { item: 'Elbow 90', purpose: 'Elbow', size: '1"', quantity: 6, unit: 'buah' },
      ],
    } as never,
    stale: false,
  };

  it('"fitting apa aja yang perlu dibeli" dijawab dari daftar belanjanya, tanpa model', async () => {
    const message = 'fitting apa aja yang perlu dibeli';
    const { reply, write } = writer();
    const { events } = await runUnderstanding(
      null,
      {
        ...input(message),
        decision: {
          intent: 'EXPLANATION_REQUEST',
          confidence: 1,
          shouldExtract: false,
          mutatesState: false,
        },
        understanding: understood(message, { intent: 'system_layout_question' }),
        solution: solution as never,
      },
      reply,
    );
    expect(write).not.toHaveBeenCalled();
    const token = events.find((e) => e.type === 'token') as { text: string };
    expect(token.text).toContain('elbow 1" 6 buah');
    expect(token.text).toContain('pipa utama 1" 2 batang');
  });
});

describe('daftar belanja tanpa baris pipa dan balasan yang terulang (P31-21)', () => {
  const fittingsOnly = {
    recommendation: {
      headline: 'Air bersih rumah 2 lantai',
      needs: [{ kind: 'rooftop_tank', count: 1 }],
      systemLines: [{ role: 'main', name: 'Pipa utama', size: '1"', path: 'Toren ke riser' }],
      bom: [{ item: 'Elbow 90', purpose: 'Elbow', size: '1"', quantity: 6, unit: 'pcs' }],
    } as never,
    stale: false,
  };
  const layoutTurn = (
    message: string,
    recentTurns: { role: 'user' | 'assistant'; text: string }[],
  ) => ({
    ...input(message),
    decision: {
      intent: 'EXPLANATION_REQUEST' as const,
      confidence: 1,
      shouldExtract: false,
      mutatesState: false,
    },
    understanding: understood(message, { intent: 'system_layout_question' }),
    solution: fittingsOnly as never,
    recentTurns,
  });

  it('jumlah batang yang belum dihitung dikatakan, bukan dibiarkan kosong', async () => {
    const { events } = await runUnderstanding(null, layoutTurn('fitting apa aja', []));
    const token = events.find((e) => e.type === 'token') as { text: string };
    expect(token.text).toContain('Jumlah batang pipanya belum dihitung');
  });

  it('pertanyaan kedua yang jatuh ke teks yang sama tidak mengulangnya', async () => {
    const first = await runUnderstanding(null, layoutTurn('fitting apa aja', []));
    const text = (first.events.find((e) => e.type === 'token') as { text: string }).text;
    const second = await runUnderstanding(
      null,
      layoutTurn('berapa batang pipanya', [
        { role: 'user', text: 'fitting apa aja' },
        { role: 'assistant', text },
      ]),
    );
    const token = second.events.find((e) => e.type === 'token') as { text: string };
    expect(token.text).toMatch(/^Itu yang saya jelaskan di jawaban sebelumnya/);
    expect(second.events.some((e) => e.type === 'card')).toBe(true);
  });
});

describe('daftar belanja solusi berbahasa Inggris (P31-37)', () => {
  const withRods = {
    recommendation: {
      headline: 'Clean water for a 2 storey house',
      needs: [{ kind: 'rooftop_tank', count: 1 }],
      systemLines: [
        { role: 'main', name: 'Main distribution pipe', size: '1"', path: 'Tank to riser' },
      ],
      bom: [
        { item: 'PVC AW pipe', purpose: 'Main line', size: '1"', quantity: 4, unit: 'rods' },
        { item: 'Elbow 90', purpose: 'Main line elbows', size: '1"', quantity: 3, unit: 'pcs' },
      ],
    } as never,
    stale: false,
  };

  it('batang pipa masuk ke daftar pipa, bukan fitting, dan tidak disebut belum dihitung', async () => {
    const { events } = await runUnderstanding(null, {
      ...input('how many pipes do i need'),
      locale: 'en' as const,
      decision: {
        intent: 'EXPLANATION_REQUEST' as const,
        confidence: 1,
        shouldExtract: false,
        mutatesState: false,
      },
      understanding: understood('how many pipes do i need', { intent: 'system_layout_question' }),
      solution: withRods as never,
    });
    const token = events.find((e) => e.type === 'token') as { text: string };
    expect(token.text).toContain('Pipes: main line 1" 4 rods');
    expect(token.text).not.toContain('not counted yet');
  });
});

/**
 * Produksi 2026-10-26: "how many lengths of pipe" di percakapan Inggris yang solusinya sudah
 * dihitung dijawab pelajaran umum panjang batang standar, padahal daftar belanjanya memuat
 * "main line 1¼" 4 rods".
 */
describe('pertanyaan jumlah batang atas solusi sendiri (P31-41)', () => {
  const solution = {
    recommendation: {
      headline: 'Air bersih rumah 2 lantai dari toren atap',
      needs: [{ kind: 'rooftop_tank', count: 1 }],
      systemLines: [{ role: 'main', name: 'Pipa utama', size: '1"', path: 'Toren ke riser' }],
      bom: [
        { item: 'Pipa PVC AW', purpose: 'Pipa utama', size: '1"', quantity: 4, unit: 'batang' },
        { item: 'Elbow 90', purpose: 'Elbow', size: '1"', quantity: 6, unit: 'buah' },
      ],
    } as never,
    stale: false,
  };

  it('dijawab daftar belanjanya, tanpa model', async () => {
    const message = 'butuh berapa batang pipa buat rumah ini';
    const { reply, write } = writer();
    const { events } = await runUnderstanding(
      null,
      {
        ...input(message),
        state: emptyRequirementState(T0),
        decision: {
          intent: 'EXPLANATION_REQUEST',
          confidence: 1,
          shouldExtract: false,
          mutatesState: false,
        },
        understanding: understood(message, { knowledgeTopics: ['jumlah batang'] }),
        solution: solution as never,
      },
      reply,
    );
    expect(write).not.toHaveBeenCalled();
    const token = events.find((e) => e.type === 'token') as { text: string };
    expect(token.text).toContain('pipa utama 1" 4 batang');
  });

  it('pertanyaan yang membawa panjang jalurnya sendiri tetap pengetahuan umum', async () => {
    const message = 'butuh berapa batang pipa untuk jalur 30 meter';
    const { asksSolutionQuantity } = await import('./intent-router.js');
    expect(asksSolutionQuantity(understood(message, { knowledgeTopics: ['jumlah batang'] }))).toBe(
      false,
    );
  });
});

/**
 * Produksi 2026-10-26: di kasus sumur ke tandon, "toren 2000 liter di atap" lalu "ukuran
 * bangunannya 10 x 20 meter" mendapat kalimat "Yang masih saya perlukan: …" yang sama persis dua
 * giliran berturut-turut, tanpa sepatah kata bahwa angkanya tidak dipakai.
 */
describe('angka yang tidak punya parameter di kasus teknis (P31-43)', () => {
  it('kalimat panduan yang sama tidak diulang begitu saja', async () => {
    const well = applyTechnicalFacts(
      emptyRequirementState(T0),
      'well_distribution',
      'airnya dari sumur bor, kedalaman 30 meter',
    ).state;
    const message = 'ukuran bangunannya 10 x 20 meter';
    const first = await runUnderstanding(null, { ...input(message), state: well }, writer().reply);
    const said = (first.events.find((e) => e.type === 'token') as { text: string }).text;
    const again = await runUnderstanding(
      null,
      {
        ...input(message),
        state: first.nextState,
        recentTurns: [{ role: 'assistant', text: said }],
      },
      writer().reply,
    );
    const text = (again.events.find((e) => e.type === 'token') as { text: string }).text;
    expect(text).not.toBe(said);
    expect(text).toContain('tidak punya tempat di hitungan kasus ini');
  });

  it('pesan tanpa angka tidak dijawab "angka itu tidak punya tempat"', async () => {
    const well = applyTechnicalFacts(
      emptyRequirementState(T0),
      'well_distribution',
      'airnya dari sumur bor, kedalaman 30 meter',
    ).state;
    const message = 'saluran air bersihnya mau di atas dan semuanya terhubung';
    const first = await runUnderstanding(null, { ...input(message), state: well }, writer().reply);
    const said = (first.events.find((e) => e.type === 'token') as { text: string }).text;
    const again = await runUnderstanding(
      null,
      {
        ...input(message),
        state: first.nextState,
        recentTurns: [{ role: 'assistant', text: said }],
      },
      writer().reply,
    );
    const text = (again.events.find((e) => e.type === 'token') as { text: string }).text;
    expect(text).not.toContain('tidak punya tempat di hitungan kasus ini');
  });
});

/**
 * Produksi 2026-10-26: di rumah 2 lantai yang solusinya sudah dihitung, "septic tanknya di mana"
 * membuka kasus saluran gravitasi, mencatat "jenis cairan air limbah", dan menanyakan debit
 * rencana serta kemiringan saluran.
 */
describe('pertanyaan tidak membajak percakapan rumah ke kasus teknis (P31-46)', () => {
  const house = mergeRequirement(
    emptyRequirementState(T0),
    [
      { path: 'building.type', value: 'residential', source: 'user_stated' },
      { path: 'building.floors', value: 2, source: 'user_stated' },
      { path: 'fixtures.bathrooms', value: 3, source: 'user_stated' },
    ],
    T0,
  ).state;

  it('"septic tanknya di mana" tidak membuka kasus saluran gravitasi', async () => {
    const message = 'septic tanknya di mana';
    const { nextState } = await runUnderstanding(
      null,
      {
        ...input(message),
        state: house,
        understanding: understood(message, { useCase: 'gravity_drainage' }),
      },
      writer().reply,
    );
    expect(nextState.useCase).toBeUndefined();
  });

  // Produksi 2026-10-26: instalasi pembuangan rumah 2 lantai, lalu "septic tanknya 8 meter dari
  // rumah" → kasus saluran gravitasi yang menanyakan debit rencana, kemiringan saluran, elevasi
  // hulu, dan elevasi hilir. Satu angka adalah ukuran pekerjaan rumahnya, bukan kasus sendiri.
  it('satu angka tentang buangan rumah tetap di jalur bangunan', async () => {
    const message = 'septic tanknya 8 meter dari rumah';
    const { nextState } = await runUnderstanding(
      null,
      {
        ...input(message),
        state: house,
        understanding: understood(message, {
          useCase: 'gravity_drainage',
          mentionsRequirement: true,
        }),
      },
      writer().reply,
    );
    expect(nextState.useCase).toBeUndefined();
  });

  it('pernyataan bernilai tetap membuka kasusnya', async () => {
    const message = 'pipa buangan dari rumah ke saluran kota 40 meter, beda tinggi 1,5 m';
    const { nextState } = await runUnderstanding(
      null,
      {
        ...input(message),
        state: house,
        understanding: understood(message, {
          useCase: 'gravity_drainage',
          mentionsRequirement: true,
        }),
      },
      writer().reply,
    );
    expect(nextState.useCase?.kind).toBe('technical');
  });
});

/** Solusi yang juga menghitung pembuangan menyebut ukuran jalurnya (P31-45). */
describe('ukuran jalur pembuangan di jawaban solusi', () => {
  it('air kotor, air bekas, dan ventilasinya ikut disebut', async () => {
    const { solutionReply } = await import('./solution-facts.js');
    const text = solutionReply(
      {
        recommendation: {
          headline: 'Air bersih dan pembuangan rumah 2 lantai',
          systemLines: [{ role: 'main', name: 'Pipa utama', size: '1"', path: 'Toren ke riser' }],
          needs: [
            { kind: 'drainage', count: 1, soilSize: '4"', wasteSize: '3"', soilVentSize: '2"' },
          ],
          bom: [],
        } as never,
        stale: false,
      },
      'id',
    );
    expect(text).toContain('air kotor 4"');
    expect(text).toContain('air bekas 3"');
    expect(text).toContain('ventilasi air kotor 2"');
  });
});

/**
 * Produksi 2026-10-26: instalasi pembuangan saja, judulnya "Pembuangan: air kotor 4", air bekas
 * 2½"" — lalu balasannya menyebut ukuran yang sama lagi di kalimat berikutnya.
 */
describe('ukuran yang sudah ada di judul tidak diulang', () => {
  it('judul pembuangan: hanya ventilasinya yang ditambahkan', async () => {
    const { solutionReply } = await import('./solution-facts.js');
    const text = solutionReply(
      {
        recommendation: {
          headline: 'Pembuangan: air kotor 4", air bekas 2½"',
          systemLines: [],
          needs: [
            {
              kind: 'drainage',
              count: 1,
              soilSize: '4"',
              wasteSize: '2½"',
              soilVentSize: '2"',
              wasteVentSize: '1¼"',
            },
          ],
          bom: [],
        } as never,
        stale: false,
      },
      'id',
    );
    expect(text.match(/air kotor 4"/g)).toHaveLength(1);
    expect(text.match(/air bekas 2½"/g)).toHaveLength(1);
    // P32-51: yang tersisa memang ventilasinya, jadi kata itu menamai kalimatnya sekali saja —
    // bukan label "Pembuangan" kedua di balasan yang judulnya sudah berbunyi begitu.
    expect(text).toContain('Ventilasinya: air kotor 2", air bekas 1¼"');
    expect(text.match(/Pembuangan/g)).toHaveLength(1);
  });

  // "udah itu aja, itung" atas solusi yang sudah ada dituang seluruh solusinya, sehingga
  // pertanyaan berikutnya terbaca sebagai ulangan dan dijawab "itu yang saya jelaskan tadi".
  it('permintaan menghitung atas solusi yang sudah ada dijawab satu baris, tanpa hitung ulang', async () => {
    const house = mergeRequirement(
      emptyRequirementState(T0),
      extractionToUpdates(
        {},
        'rumah 2 lantai 8x15 meter, 3 kamar mandi, 1 dapur, mau saluran pembuangannya, air dari pdam',
      ),
      T0,
    ).state;
    const message = 'udah itu aja, itung';
    const { events } = await runUnderstanding(
      null,
      {
        ...input(message),
        state: house,
        understanding: understood(message, { intent: 'follow_up_continue' }),
        solution: {
          recommendation: {
            headline: 'Pembuangan: air kotor 4", air bekas 2½"',
            systemLines: [],
            needs: [{ kind: 'drainage', count: 1, soilSize: '4"', wasteSize: '2½"' }],
            bom: [],
          },
          stale: false,
        } as never,
      },
      writer().reply,
    );
    const token = events.find((e) => e.type === 'token') as { text: string };
    expect(token.text).toContain('Sudah saya hitung');
    expect(token.text.length).toBeLessThan(200);
    const cards = events.filter((e) => e.type === 'card') as Array<{
      card: { kind: string; action?: string; auto?: boolean };
    }>;
    expect(cards.map((c) => c.card)).not.toContainEqual(
      expect.objectContaining({ action: 'ANALYZE', auto: true }),
    );
  });
});

/**
 * Produksi 2026-10-26: "septic tanknya di mana" di rumah yang solusinya sudah dihitung dijawab
 * ringkasan kebutuhan plus "Tekan Susun rekomendasi" — tombol untuk hitungan yang sudah ada.
 */
describe('pesan tanpa perubahan atas solusi yang sudah dihitung (P31-49)', () => {
  it('dijawab dari solusinya, bukan dengan tombol hitung', async () => {
    const house = mergeRequirement(
      emptyRequirementState(T0),
      extractionToUpdates(
        {},
        'rumah 2 lantai 8x15 meter, 3 kamar mandi, 1 dapur, mau sekalian saluran pembuangannya, air dari pdam',
      ),
      T0,
    ).state;
    const message = 'septic tanknya di mana';
    const { events } = await runUnderstanding(
      null,
      {
        ...input(message),
        state: house,
        solution: {
          recommendation: {
            headline: 'Air bersih dan pembuangan rumah 2 lantai',
            systemLines: [{ role: 'main', name: 'Pipa utama', size: '1"', path: 'PDAM ke riser' }],
            needs: [{ kind: 'drainage', count: 1, soilSize: '4"', wasteSize: '3"' }],
            bom: [],
          },
          stale: false,
        } as never,
      },
      writer().reply,
    );
    const token = events.find((e) => e.type === 'token') as { text: string };
    expect(token.text).toContain('air kotor 4"');
    expect(token.text).not.toContain('Susun rekomendasi');
  });
});
