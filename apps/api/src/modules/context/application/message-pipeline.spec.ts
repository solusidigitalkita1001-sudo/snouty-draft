/**
 * P4-10a — bentuk event SSE sesuai kontrak; edit inline nol panggilan LLM (§9 #9);
 * ekstraksi gagal → klarifikasi, bukan giliran jatuh.
 */
import { describe, expect, it, vi } from 'vitest';

// Diet panggilan model (2026-10-07): semua saklar baku nonaktif, persis seperti produksi.
vi.mock('../../../config/env.js', () => ({
  loadEnv: () => ({
    LLM_CHAT_REPLY: false,
    LLM_STRUCTURED_RETRY: false,
    LLM_SOLUTION_PROSE: false,
  }),
}));
import type { AiService } from '../../ai/domain/ai.port.js';
import { AiOutputInvalidError, LlmUnavailableError } from '../../ai/domain/ai.errors.js';
import type { Extraction } from '../../ai/domain/extraction-schema.js';
import { mergeRequirement } from '../domain/context-merger.js';
import { withCompleteness } from '../domain/completeness.js';
import { emptyRequirementState } from '../domain/requirement-state.factory.js';
import { applyTechnicalFacts } from '../domain/technical.js';
import { applyEdit, runUnderstanding, type PipelineInput } from './message-pipeline.js';
import { understood } from '../../understanding/testing/understood.js';
import type { RoutingDecision } from './intent-router.js';

const T0 = '2026-01-01T00:00:00.000Z';

const extractDecision: RoutingDecision = {
  intent: 'REQUIREMENT_STATEMENT',
  confidence: 0.9,
  shouldExtract: true,
  mutatesState: false,
};

function aiExtracting(extraction: Extraction): AiService {
  return {
    extract: vi.fn(() => Promise.resolve(extraction)),
    classifyIntent: vi.fn(),
    titleFor: vi.fn(),
    writeProse: vi.fn(() => Promise.resolve(null)),
  } as unknown as AiService;
}

function input(over: Partial<PipelineInput> = {}): PipelineInput {
  return {
    messageId: '01JBMESSAGE00000000000000AB',
    message: 'rumah 2 lantai, 3 kamar mandi',
    decision: extractDecision,
    state: emptyRequirementState(T0),
    now: T0,
    ...over,
  };
}

describe('runUnderstanding — diet panggilan model (2026-10-07)', () => {
  it('≥ 2 data inti terbaca kode → model ekstraksi TIDAK dipanggil, fakta teks tetap tercatat', async () => {
    const ai = aiExtracting({ building: { floors: 9 } });
    const { events } = await runUnderstanding(
      ai,
      input({
        message: 'masjid 2 lantai, 2 kamar mandi, 4 wastafel, 1 dapur, air dari toren di atap',
      }),
    );
    expect(ai.extract).not.toHaveBeenCalled();
    const updated = events.find((e) => e.type === 'requirement.updated') as {
      state: ReturnType<typeof emptyRequirementState>;
    };
    expect(updated.state.building.type.value).toBe('place_of_worship');
    expect(updated.state.building.floors.value).toBe(2);
    expect(updated.state.fixtures.bathrooms.value).toBe(2);
    expect(updated.state.fixtures.basins.value).toBe(4);
    expect(updated.state.fixtures.kitchens.value).toBe(1);
    expect(updated.state.water.source.value).toBe('rooftop_tank');
  });

  it('< 2 data inti terbaca kode dan jenis bangunan tak disebut → model ekstraksi dipanggil', async () => {
    const ai = aiExtracting({ building: { floors: 2 } });
    await runUnderstanding(ai, input({ message: 'mau bikin instalasi airnya, bantu ya' }));
    expect(ai.extract).toHaveBeenCalledTimes(1);
  });

  // Produksi 2026-10-26: pesan pembuka kos memakai 16,4 detik di model ekstraksi dan tetap tidak
  // menemukan kamar mandinya. Parser nilai yang menemukannya; sisanya ditanya kartu klarifikasi.
  it('jenis bangunan yang tersurat di pesan pertama: tanpa model, kamar mandinya terbaca', async () => {
    const ai = aiExtracting({ building: { floors: 9 } });
    const { events } = await runUnderstanding(
      ai,
      input({
        message: 'mau bangun kos 4 lantai, tiap lantai 6 kamar, tiap kamar ada kamar mandi sendiri',
      }),
    );
    expect(ai.extract).not.toHaveBeenCalled();
    const updated = events.find((e) => e.type === 'requirement.updated') as {
      state: ReturnType<typeof emptyRequirementState>;
    };
    expect(updated.state.building.type.value).toBe('boarding_house');
    expect(updated.state.building.floors.value).toBe(4);
    expect(updated.state.fixtures.bathrooms.value).toBe(24);
  });

  it('rumah yang sudah tercatat: lanjutan satu angka pun tanpa model (P31-07)', async () => {
    const ai = aiExtracting({ building: { floors: 9 } });
    const house = mergeRequirement(
      emptyRequirementState(T0),
      [
        { path: 'building.type', value: 'residential', source: 'user_stated' },
        { path: 'building.floors', value: 2, source: 'user_stated' },
      ],
      T0,
    ).state;
    const { events } = await runUnderstanding(
      ai,
      input({ message: 'kamar mandi 3', state: house }),
    );
    expect(ai.extract).not.toHaveBeenCalled();
    const updated = events.find((e) => e.type === 'requirement.updated') as {
      state: ReturnType<typeof emptyRequirementState>;
    };
    expect(updated.state.fixtures.bathrooms.value).toBe(3);
    expect(updated.state.building.floors.value).toBe(2);
  });

  // Produksi 2026-10-26: di percakapan ruko 3 lantai, "udah, itung aja" memakai 13,5 detik di
  // model ekstraksi untuk kalimat tanpa satu angka pun, lalu mengulang pertanyaan yang sama.
  it('kebutuhan yang sudah tercatat: "udah, itung aja" tanpa model, lalu dihitung dengan anggapan', async () => {
    const ai = aiExtracting({ building: { floors: 9 } });
    const ruko = mergeRequirement(
      emptyRequirementState(T0),
      [
        { path: 'building.type', value: 'light_commercial', source: 'user_stated' },
        { path: 'building.floors', value: 3, source: 'user_stated' },
        { path: 'fixtures.bathrooms', value: 3, source: 'user_stated' },
        { path: 'water.source', value: 'rooftop_tank', source: 'user_stated' },
      ],
      T0,
    ).state;
    const { events } = await runUnderstanding(
      ai,
      input({
        message: 'udah, itung aja',
        state: withCompleteness(ruko),
        understanding: understood('udah, itung aja', { intent: 'follow_up_continue' }),
      }),
    );

    expect(ai.extract).not.toHaveBeenCalled();
    const updated = events.find((e) => e.type === 'requirement.updated') as {
      state: ReturnType<typeof emptyRequirementState>;
    };
    expect(updated.state.water.installationType.value).toBe('clean_water');
    expect(updated.state.water.installationType.provenance).toBe('ASSUMED');
    expect(updated.state.missingInformation).toEqual([]);
    const cards = events.filter((e) => e.type === 'card') as Array<{
      card: { kind: string; questions?: ReadonlyArray<{ id: string }> };
    }>;
    const asked = cards.flatMap((c) => c.card.questions?.map((q) => q.id) ?? []);
    expect(asked).not.toContain('water.installationType');
    expect(cards.map((c) => c.card)).toContainEqual(
      expect.objectContaining({ kind: 'cta', action: 'ANALYZE', auto: true }),
    );
  });

  // Produksi 2026-10-27: masjid dengan 20 keran wudhu dan 6 toilet menjawab "airnya dari toren
  // di atas, itung aja" dengan pertanyaan jenis instalasi yang sama — pesannya membawa nilai,
  // jadi intentnya pernyataan kebutuhan dan permintaan menghitungnya tidak terbaca.
  it('pesan bernilai yang sekaligus meminta dihitung: dianggap, lalu dihitung di giliran itu', async () => {
    const ai = aiExtracting({});
    const mosque = mergeRequirement(
      emptyRequirementState(T0),
      [
        { path: 'building.type', value: 'place_of_worship', source: 'user_stated' },
        { path: 'building.floors', value: 2, source: 'user_stated' },
        { path: 'fixtures.bathrooms', value: 6, source: 'user_stated' },
        { path: 'fixtures.wudhuTaps', value: 20, source: 'user_stated' },
      ],
      T0,
    ).state;
    const { events } = await runUnderstanding(
      ai,
      input({
        message: 'airnya dari toren di atas, itung aja',
        state: withCompleteness(mosque),
        understanding: understood('airnya dari toren di atas, itung aja', {
          intent: 'requirement_building',
          computeRequest: 'compute',
        }),
      }),
    );

    const updated = events.find((e) => e.type === 'requirement.updated') as {
      state: ReturnType<typeof emptyRequirementState>;
    };
    expect(updated.state.water.source.value).toBe('rooftop_tank');
    expect(updated.state.water.installationType.value).toBe('clean_water');
    expect(updated.state.water.installationType.provenance).toBe('ASSUMED');
    expect(updated.state.missingInformation).toEqual([]);
    const cards = events.filter((e) => e.type === 'card') as Array<{
      card: { kind: string; questions?: ReadonlyArray<{ id: string }> };
    }>;
    expect(cards.flatMap((c) => c.card.questions?.map((q) => q.id) ?? [])).not.toContain(
      'water.installationType',
    );
    expect(cards.map((c) => c.card)).toContainEqual(
      expect.objectContaining({ kind: 'cta', action: 'ANALYZE', auto: true }),
    );
  });

  // Produksi 2026-11-02: "masjid 2 lantai, tempat wudhu 20 kran, 4 toilet" lalu "torennya di atap"
  // — tanpa kata "itung aja" — masih dijawab pertanyaan jenis instalasi, padahal jawabannya punya
  // anggapan. Pemilik 2026-11-02: tempat ibadah, gedung publik, ruko, dan kos ikut aturan rumah.
  it('bangunan selain rumah: lantai disebut, anggapan jalan tanpa harus diminta menghitung', async () => {
    const ai = aiExtracting({});
    const mosque = mergeRequirement(
      emptyRequirementState(T0),
      [
        { path: 'building.type', value: 'place_of_worship', source: 'user_stated' },
        { path: 'building.floors', value: 2, source: 'user_stated' },
        { path: 'fixtures.bathrooms', value: 4, source: 'user_stated' },
        { path: 'fixtures.wudhuTaps', value: 20, source: 'user_stated' },
      ],
      T0,
    ).state;
    const { events } = await runUnderstanding(
      ai,
      input({
        message: 'torennya di atap',
        state: withCompleteness(mosque),
        understanding: understood('torennya di atap', { intent: 'requirement_building' }),
      }),
    );

    const updated = events.find((e) => e.type === 'requirement.updated') as {
      state: ReturnType<typeof emptyRequirementState>;
    };
    expect(updated.state.water.source.value).toBe('rooftop_tank');
    expect(updated.state.water.installationType).toMatchObject({
      value: 'clean_water',
      provenance: 'ASSUMED',
    });
    expect(updated.state.missingInformation).toEqual([]);
    const cards = events.filter((e) => e.type === 'card') as Array<{
      card: { kind: string; questions?: ReadonlyArray<{ id: string }> };
    }>;
    expect(cards.flatMap((c) => c.card.questions?.map((q) => q.id) ?? [])).not.toContain(
      'water.installationType',
    );
    expect(cards.map((c) => c.card)).toContainEqual(
      expect.objectContaining({ kind: 'cta', action: 'ANALYZE' }),
    );
  });

  // Produksi 2026-10-27: drainase air hujan yang luas tangkapannya sudah disebut menjawab "itung
  // aja" dengan daftar empat angka — intensitas hujan, panjang jalur, kemiringan, koefisien
  // limpasan — padahal keempatnya punya anggapan di registry.
  it('"itung aja" di kasus teknis: yang punya anggapan diisi, lalu dihitung di giliran itu', async () => {
    const ai = aiExtracting({});
    const opening = 'gudang baru 40 x 60 meter, mau pasang pipa air hujan dari atap';
    const first = await runUnderstanding(
      ai,
      input({
        message: opening,
        understanding: understood(opening, {
          intent: 'requirement_technical',
          useCase: 'stormwater',
        }),
      }),
    );
    const opened = (first.nextState.useCase as { parameters: Record<string, { value: unknown }> })
      .parameters;
    expect(opened['catchment_area']?.value).toBe(0.24);

    const next = await runUnderstanding(
      ai,
      input({
        message: 'itung aja',
        state: first.nextState,
        understanding: understood('itung aja', { computeRequest: 'compute' }),
      }),
    );
    const after = (
      next.nextState.useCase as {
        parameters: Record<string, { value: unknown; origin: string }>;
      }
    ).parameters;
    expect(after['rainfall_intensity']).toMatchObject({ value: 'Belum tahu', origin: 'assumed' });
    expect(after['catchment_area']?.value).toBe(0.24);
    const text = (next.events.find((e) => e.type === 'token') as { text: string }).text;
    expect(text).toContain('saya hitung sekarang');
    expect(text).not.toContain('Tekan **Susun rekomendasi**');
    const cards = next.events.filter((e) => e.type === 'card') as {
      card: { kind: string; action?: string; auto?: boolean };
    }[];
    expect(cards.map((c) => c.card)).toContainEqual(
      expect.objectContaining({ kind: 'cta', action: 'ANALYZE', auto: true }),
    );
  });

  it('rumah tinggal → model TIDAK dipanggil; pompa dan jalur dari teks (pemilik 2026-10-21, SC-04)', async () => {
    const ai = aiExtracting({ building: { floors: 2 } });
    const { events } = await runUnderstanding(
      ai,
      input({
        message: 'Air rumah gue pakai booster pump. Jalur utama kira-kira 20 meter.',
      }),
    );
    expect(ai.extract).not.toHaveBeenCalled();
    const updated = events.find((e) => e.type === 'requirement.updated') as {
      state: ReturnType<typeof emptyRequirementState>;
    };
    expect(updated.state.building.type.value).toBe('residential');
    expect(updated.state.building.floors.value).toBeNull();
    expect(updated.state.water.boosterPump.value).toBe(true);
    expect(updated.state.building.dimensions.value).toEqual({ mainRunMeters: 20 });
  });
});

describe('runUnderstanding — bentuk event SSE', () => {
  it('data tidak lengkap (lantai belum disebut): start → stage active → requirement.updated → stage done → card clarification → end', async () => {
    // Model menyebut 2 lantai, tetapi pesannya tidak — pagar grounding membuangnya; tanpa lantai
    // tidak ada anggapan (pemilik 2026-10-20), jadi yang kurang ditanyakan.
    const ai = aiExtracting({ building: { floors: 2 }, fixtures: { bathrooms: 3 } });
    const { events } = await runUnderstanding(ai, input({ message: 'rumah 3 kamar mandi' }));

    // 'token' sebelum 'card': satu kalimat pengantar (checkpoint Fase 15), kartunya tetap.
    expect(events.map((e) => e.type)).toEqual([
      'message.start',
      'stage',
      'requirement.updated',
      'stage',
      'token',
      'card',
      'message.end',
    ]);
    const active = events[1] as { stage: string; status: string };
    expect(active).toMatchObject({ stage: 'UNDERSTANDING', status: 'active' });
    const done = events[3] as { status: string; detail: string };
    expect(done.status).toBe('done');
    expect(done.detail).toBe('1 DATA'); // kamar mandi (jenis rumah bukan data inti)
    const card = events[5] as { card: { kind: string } };
    expect(card.card.kind).toBe('clarification');
  });

  it('pertanyaan rekomendasi bahan: dijawab apa yang menentukan + aturan praktis, lalu klarifikasi — bukan perbandingan ulang', async () => {
    const ai = aiExtracting({ building: { type: 'residential', floors: 2 } });
    const { events } = await runUnderstanding(
      ai,
      input({
        message: 'lebih bagus PVC atau HDPE buat rumah 2 lantai?',
        // Bentuk "minta rekomendasi" datang dari pemahaman (data); bahannya dari kosakata.
        understanding: understood('lebih bagus PVC atau HDPE buat rumah 2 lantai?', {
          intent: 'advice_request',
        }),
      }),
    );

    expect(events.map((e) => e.type)).toEqual([
      'message.start',
      'stage',
      'requirement.updated',
      'stage',
      'token',
      'card',
      'card',
      'message.end',
    ]);
    const text = (events[4] as { text: string }).text;
    expect(text).toContain(
      'Untuk rumah tinggal 2 lantai, pilihan bahan **tidak ditentukan dari jumlah lantai saja**',
    );
    expect(text).toContain('- **PVC (uPVC)** biasanya lebih cocok untuk instalasi tetap');
    expect(text).toContain('- **HDPE** biasanya lebih cocok untuk jalur panjang');
    expect(text).toContain('Keduanya bisa dipakai di bagian yang berbeda');
    expect(text).not.toContain('Singkatnya'); // bukan perbandingan definisi
    // Lantai disebut → dihitung langsung dengan anggapan (pemilik 2026-10-20): pertanyaan
    // konfirmasi anggapan, lalu ANALYZE yang dijalankan klien.
    const cards = events.filter((e) => e.type === 'card') as { card: Record<string, unknown> }[];
    expect(cards.map((c) => c.card['kind'])).toEqual(['clarification', 'cta']);
    expect(cards[1]!.card).toMatchObject({ action: 'ANALYZE', auto: true });
  });

  it('giliran teknis kedua ("debitnya 200 liter per detik") tidak mengulang kalimat pembuka kasus', async () => {
    const ai = aiExtracting({});
    const first = await runUnderstanding(
      ai,
      input({
        message: 'mau pasang gorong-gorong lewat jalan desa lebar 6 meter',
        understanding: understood('mau pasang gorong-gorong lewat jalan desa lebar 6 meter', {
          intent: 'requirement_technical',
          useCase: 'culvert',
        }),
      }),
    );
    const firstText = (first.events.find((e) => e.type === 'token') as { text: string }).text;
    expect(firstText).toMatch(/^Oke, gorong-gorong/);
    const second = await runUnderstanding(
      ai,
      input({ message: 'debitnya 200 liter per detik', state: first.nextState }),
    );
    const secondText = (second.events.find((e) => e.type === 'token') as { text: string }).text;
    expect(secondText).not.toContain('Oke, gorong-gorong');
    expect(secondText).toMatch(/^Yang sudah saya catat: /);
    expect(secondText).toContain('200');
  });

  it('jalur kasus teknis ("gorong-gorong … jalan 6 m, truk"): parameter universal tercatat, pertanyaan registry, nol ekstraksi', async () => {
    const ai = aiExtracting({});
    const { events, nextState, changed } = await runUnderstanding(
      ai,
      input({
        message: 'mau pasang gorong-gorong melintasi jalan desa, lebar jalan 6 m, dilewati truk',
        understanding: understood(
          'mau pasang gorong-gorong melintasi jalan desa, lebar jalan 6 m, dilewati truk',
          { intent: 'requirement_technical', useCase: 'culvert' },
        ),
      }),
    );
    expect((ai.extract as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(0);
    // Angka inti (debit, kemiringan) kini ditanya di kartu isian, bukan teks (P22-10).
    expect(events.map((e) => e.type)).toEqual([
      'message.start',
      'requirement.updated',
      'token',
      'card',
      'message.end',
    ]);
    const text = (events[2] as { text: string }).text;
    expect(text).toContain('Oke, gorong-gorong');
    expect(text).toContain('lebar jalan 6 m');
    expect(text).toContain('pilih jawabannya di bawah');
    expect(nextState.useCase).toMatchObject({ kind: 'technical', caseId: 'culvert' });
    const params = (nextState.useCase as { parameters: Record<string, { value: unknown }> })
      .parameters;
    expect(params['road_width']?.value).toBe(6);
    expect(params['traffic_load']?.value).toBe('Truk / berat');
    expect(changed).toBe(true);

    // Lanjutan: angka yang ditanya dijawab dengan kalimat; kasusnya tetap gorong-gorong.
    const next = await runUnderstanding(
      ai,
      input({ message: 'debitnya kira-kira 20 l/s, kemiringan 1%', state: nextState }),
    );
    const after = (next.nextState.useCase as { parameters: Record<string, { value: unknown }> })
      .parameters;
    expect(after['design_flow']?.value).toBe(20);
    expect(after['slope']?.value).toBe(1);
    expect(after['road_width']?.value).toBe(6);
    // Semua parameter kritis ada dan kalkulator gorong-gorong tersedia (Fase 4) → CTA analisis.
    // Pertanyaan penyempurna (isian) dan CTA tampil bersama, seperti alur rumah (P22-10).
    const cards = next.events
      .filter((e): e is Extract<typeof e, { type: 'card' }> => e.type === 'card')
      .map((e) => e.card);
    expect(cards).toContainEqual({ kind: 'cta', action: 'ANALYZE' });
  });

  it('jalur irigasi ("irigasi sawah 1 hektar"): arahan + kartu pertanyaan IRIGASI, nol ekstraksi, luas tercatat', async () => {
    const ai = aiExtracting({});
    const { events, nextState, changed } = await runUnderstanding(
      ai,
      input({
        message:
          'untuk bikin irigasi sawah dengan luas 1 hektar itu yang dibutuhin apa aja product nya?',
        understanding: understood(
          'untuk bikin irigasi sawah dengan luas 1 hektar itu yang dibutuhin apa aja product nya?',
          { intent: 'requirement_irrigation', useCase: 'irrigation' },
        ),
      }),
    );
    expect((ai.extract as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(0);
    expect(events.map((e) => e.type)).toEqual([
      'message.start',
      'requirement.updated',
      'token',
      'card',
      'message.end',
    ]);
    const text = (events[2] as { text: string }).text;
    expect(text).toContain('Untuk irigasi lahan 1 ha');
    expect(text).toContain('**Jalur utama dari sumber ke lahan**');
    expect(text).not.toMatch(/\d+\s*(bar|mm|inci)/); // tanpa angka teknik
    const card = (events[3] as { card: { kind: string; questions?: { id: string }[] } }).card;
    expect(card.kind).toBe('clarification');
    expect(card.questions?.map((q) => q.id)).toEqual([
      'irrigation.source',
      'irrigation.method',
      'irrigation.distance',
      'irrigation.elevation',
    ]);
    expect(nextState.useCase).toEqual({
      kind: 'irrigation',
      answers: { 'irrigation.areaHa': '1 ha' },
    });
    expect(nextState.building.floors.value).toBeNull();
    expect(changed).toBe(true);
  });

  it('guna di luar cakupan ("air panas boiler"): kartu validasi teknis, TANPA ekstraksi dan tanpa klarifikasi kamar mandi', async () => {
    const ai = aiExtracting({});
    const { events, changed } = await runUnderstanding(
      ai,
      input({
        message: 'pipa buat jalur air panas boiler hotel butuh apa?',
        // Nama fluidanya dikenali kosakata (understood membacanya dari vocabulary.json).
        understanding: understood('pipa buat jalur air panas boiler hotel butuh apa?', {
          intent: 'requirement_building',
        }),
      }),
    );
    expect((ai.extract as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(0);
    // Kartunya didahului satu kalimat: kartu sendirian tanpa sepatah kata di gelembungnya terbaca
    // sebagai balasan hampa (produksi 12 Nov 2026, pertanyaan air laut).
    expect(events.map((e) => e.type)).toEqual(['message.start', 'token', 'card', 'message.end']);
    expect((events[1] as { text: string }).text).toContain('tim teknis Pralon');
    const card = (events[2] as { card: { kind: string; reasons?: string[] } }).card;
    expect(card.kind).toBe('unsupported');
    expect(card.reasons?.[0]).toContain('perlu pilihan pipa dan perhitungan tersendiri');
    expect(changed).toBe(false);
  });

  it('fluida di luar cakupan yang hanya DITANYAKAN ("pipa buat air laut tahan ngga?") tidak diserahkan: ia pertanyaan bahan, bukan kebutuhan', async () => {
    const ai = aiExtracting({});
    const { events } = await runUnderstanding(
      ai,
      input({
        message: 'pipa buat air laut di tambak udang tahan ngga?',
        understanding: understood('pipa buat air laut di tambak udang tahan ngga?', {
          intent: 'use_question',
          knowledgeTopics: ['air laut'],
        }),
      }),
    );
    // Yang tidak boleh terjadi: kartu penyerahan sebagai SATU-SATUNYA isi giliran — di produksi
    // 12 Nov 2026 pertanyaan ini dijawab kartu `unsupported` dengan prosa kosong.
    const kinds = events.map((e) => e.type);
    expect(kinds).not.toEqual(['message.start', 'card', 'message.end']);
    expect(kinds).toContain('token');
    const spoken = events
      .filter((e): e is { type: 'token'; text: string } => e.type === 'token')
      .map((e) => e.text)
      .join('');
    expect(spoken.trim()).not.toBe('');
  });

  it('kasus pemilik "tambak lele 4 x 4 meter, produknya apa aja": jalur kolam, dimensi tercatat, CTA analisis — bukan kartu di luar cakupan', async () => {
    const ai = aiExtracting({});
    const { events, nextState } = await runUnderstanding(
      ai,
      input({
        message: 'gw pengen bikin tambak lele 4 x 4 meter, produk nya apa aja',
        understanding: understood('gw pengen bikin tambak lele 4 x 4 meter, produk nya apa aja', {
          intent: 'requirement_technical',
          useCase: 'fish_pond',
        }),
      }),
    );
    expect((ai.extract as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(0);
    expect(nextState.useCase).toMatchObject({ kind: 'technical', caseId: 'fish_pond' });
    const params = (nextState.useCase as { parameters: Record<string, { value: unknown }> })
      .parameters;
    expect(params['pond_length']?.value).toBe(4);
    expect(params['pond_width']?.value).toBe(4);
    const text = (events.find((e) => e.type === 'token') as { text: string }).text;
    expect(text).toContain('Oke, kolam/tambak');
    expect(text).toContain('Susun rekomendasi');
    expect(text).not.toContain('di luar cakupan');
    // Kartu terakhir adalah tindak lanjut; pertanyaan berpilihan (bila ada) tampil sebelumnya.
    const cards = events.filter((e) => e.type === 'card') as {
      card: { kind: string; action?: string };
    }[];
    expect(cards[cards.length - 1]!.card).toEqual({ kind: 'cta', action: 'ANALYZE' });
  });

  it('kasus pemilik "gedung 100 x 30, 12 lantai": dihitung sebagai gedung bertingkat — luas tercatat, CTA analisis, bukan kartu tim teknis', async () => {
    const message = 'oi gw mau bikin gedung dengan luas 100 x 30 12 lantai, apa aja yang dibutuhin';
    const { events, nextState } = await runUnderstanding(
      aiExtracting({}),
      input({ message, understanding: understood(message, { intent: 'requirement_building' }) }),
    );
    expect(nextState.useCase).toMatchObject({
      kind: 'technical',
      caseId: 'multistorey_building_water',
    });
    const params = (nextState.useCase as { parameters: Record<string, { value: unknown }> })
      .parameters;
    expect(params['building_floors']?.value).toBe(12);
    expect(params['floor_area']?.value).toBe(3000);
    const text = (events.find((e) => e.type === 'token') as { text: string }).text;
    expect(text).toContain('gedung bertingkat');
    expect(text).toContain('Susun rekomendasi');
    // Kartu terakhir adalah tindak lanjut; pertanyaan berpilihan (bila ada) tampil sebelumnya.
    const cards = events.filter((e) => e.type === 'card') as {
      card: { kind: string; action?: string };
    }[];
    expect(cards[cards.length - 1]!.card).toEqual({ kind: 'cta', action: 'ANALYZE' });
  });

  it('gedung 8 lantai tanpa luas atau penghuni: ditanya jumlah penghuni, bukan diserahkan', async () => {
    const message = 'gedung kantor 8 lantai';
    const { events } = await runUnderstanding(
      aiExtracting({}),
      input({ message, understanding: understood(message, { intent: 'requirement_building' }) }),
    );
    const card = (
      events.find((e) => e.type === 'card') as unknown as {
        card: { kind: string; questions: { id: string; options: string[] }[] };
      }
    ).card;
    // Pertanyaan angka tampil dengan pilihan cepat; tinggi bangunan dihitung dari jumlah lantai.
    expect(card.kind).toBe('clarification');
    const byId = Object.fromEntries(card.questions.map((q) => [q.id, q.options]));
    expect(byId['number_of_occupants']).toContain('300 orang');
    expect(byId['bathrooms_per_floor']).toContain('4');
    expect(Object.keys(byId)).toContain('basins_per_floor');
  });

  it('sink `emit` menerima setiap event saat terjadi, urutannya sama dengan array hasil (P14-07)', async () => {
    const seen: string[] = [];
    const { events } = await runUnderstanding(
      aiExtracting({ building: { floors: 2 }, fixtures: { bathrooms: 3 } }),
      input({ emit: (e) => seen.push(e.type) }),
    );
    expect(seen).toEqual(events.map((e) => e.type));
    expect(seen[0]).toBe('message.start');
    expect(seen).toContain('stage');
    expect(seen[seen.length - 1]).toBe('message.end');
  });

  it('rumah 2 lantai tanpa kamar mandi: "sudah saya catat", anggapan tertulis, langsung dihitung (pemilik 2026-10-20)', async () => {
    const ai = aiExtracting({ building: { floors: 2 }, fixtures: { bathrooms: 3 } });
    const { events } = await runUnderstanding(
      ai,
      input({ message: 'pakai pvc buat rumah 2 lantai' }),
    );
    const tokens = events.filter((e) => e.type === 'token') as { text: string }[];
    expect(tokens).toHaveLength(1);
    // Pesannya hanya menyebut lantai; kamar mandi dari model dibuang pagar grounding.
    expect(tokens[0]!.text).toMatch(/^Oke, sudah saya catat: .*2 lantai/);
    expect(tokens[0]!.text).not.toMatch(/sudah saya catat:[^.]*kamar mandi/);
    // Wastafel dan dapur ikut disebut: keduanya dipakai hitungan tanpa pernah ditanya (smoke
    // test 13 Nov 2026, temuan 8).
    expect(tokens[0]!.text).toContain(
      'Yang belum disebut saya anggap dulu 1 kamar mandi per lantai (2 kamar mandi), air dari toren atap tanpa pompa pendorong, air bersih saja, 1 wastafel per kamar mandi, dan 1 dapur.',
    );
    expect(tokens[0]!.text).toContain('saya hitung sekarang');
    // Teks sebelum kartu — pengantar, bukan penutup.
    expect(events.findIndex((e) => e.type === 'token')).toBeLessThan(
      events.findIndex((e) => e.type === 'card'),
    );
  });

  // Produksi 2026-11-04: "rumah 3 lantai perlu pompa dorong ngga?" dijawab anggapan "air dari
  // toren atap TANPA POMPA PENDORONG" — anggapan yang memutuskan sendiri pertanyaannya.
  it('pompanya yang ditanya: anggapan sumber air tidak ikut memutuskan pompanya', async () => {
    const ai = aiExtracting({ building: { floors: 3 } });
    const { events } = await runUnderstanding(
      ai,
      input({
        message: 'rumah 3 lantai perlu pompa dorong ngga?',
        understanding: understood('rumah 3 lantai perlu pompa dorong ngga?', {
          intent: 'requirement_building',
          knowledgeTopics: ['pompa'],
        }),
      }),
    );
    const text = (events.find((e) => e.type === 'token') as { text: string }).text;
    expect(text).not.toContain('tanpa pompa pendorong');
    expect(text).toContain('perlu-tidaknya pompa pendorong keluar dari hitungannya');
  });

  it('en: pengantar yang sama dalam bahasa Inggris; lengkap → langsung dihitung', async () => {
    const ai = aiExtracting({
      building: { floors: 2 },
      fixtures: { bathrooms: 3 },
      water: { source: 'rooftop_tank', installationType: 'clean_water' },
    });
    const { events } = await runUnderstanding(
      ai,
      input({
        message: 'a 2-storey house with 3 bathrooms, rooftop tank, clean water',
        locale: 'en',
      }),
    );
    const token = events.find((e) => e.type === 'token') as { text: string };
    expect(token.text).toMatch(/^Okay, I have noted: .*rooftop tank/);
    expect(token.text).toContain('I am working out the pipe sizes and the product list now.');
    // Jumlah wastafel dan dapur tidak disebut pengguna, dan hitungan memakai anggapannya —
    // kalimatnya menyebut keduanya, tidak lebih (smoke test 13 Nov 2026, temuan 8).
    expect(token.text).toContain(
      'Until you tell me otherwise I am taking 1 wash basin per bathroom and 1 kitchen.',
    );
  });

  it('data inti lengkap: kartu CTA ANALYZE, bukan klarifikasi', async () => {
    const ai = aiExtracting({
      building: { floors: 2 },
      fixtures: { bathrooms: 3 },
      water: { source: 'rooftop_tank', installationType: 'clean_water' },
    });
    const { events, nextState } = await runUnderstanding(
      ai,
      input({ message: 'rumah 2 lantai, 3 kamar mandi, toren atap, air bersih' }),
    );
    const cards = events
      .filter((e) => e.type === 'card')
      .map(
        (e) =>
          (
            e as unknown as {
              card: { kind: string; action?: string; questions?: { id: string }[] };
            }
          ).card,
      );
    // Pertanyaan penyempurna (ukuran rumah, dapur, wastafel, keran tambahan) di samping tombol,
    // lalu CTA. P33-04: keran luar dan keran lantai atas ikut sejak masukan sales 2026-11-03.
    expect(cards.map((c) => c.kind)).toEqual(['clarification', 'cta']);
    expect(cards[0]!.questions!.map((q) => q.id)).toEqual([
      'building.dimensions',
      'fixtures.kitchens',
      'fixtures.basins',
      'fixtures.outdoorTaps',
      'fixtures.upperFloorTaps',
    ]);
    expect(cards[1]!.action).toBe('ANALYZE');
    expect(nextState.missingInformation).toEqual([]);
  });

  it('jalur utama tersurat ("toren ke kamar mandi ±15 meter") tercatat tanpa model, dipakai hitungan', async () => {
    const ai = aiExtracting({});
    const { nextState } = await runUnderstanding(
      ai,
      input({
        message:
          'Gue butuh pipa air bersih buat rumah 2 lantai. Dari toren ke kamar mandi ±15 meter.',
      }),
    );
    expect(ai.extract).not.toHaveBeenCalled();
    expect(nextState.building.dimensions.value).toEqual({ mainRunMeters: 15 });
    expect(nextState.fixtures.bathrooms).toMatchObject({ value: 2, provenance: 'ASSUMED' });
    expect(nextState.water.source).toMatchObject({ value: 'rooftop_tank', provenance: 'ASSUMED' });
  });

  it('model kehabisan waktu (LlmUnavailableError) pada pesan masjid 2 lantai → fakta teks tetap dicatat, pengantar + klarifikasi, bukan galat', async () => {
    const ai = {
      extract: vi.fn(() => Promise.reject(new LlmUnavailableError(null))),
      classifyIntent: vi.fn(),
      titleFor: vi.fn(),
      writeProse: vi.fn(() => Promise.resolve(null)),
    } as unknown as AiService;
    const message =
      'saya mau bangun masjid 2 lantai, besarnya itu 200 meter persegi, ada 2 tempat wudhu buat pria dan wanita, ada 2 kamar mandi juga, karena kebutuhan air di masjid itu lumayan banyak, rencana aku mau pasang 2 toren supaya bs mengcover kebutuhan airnya.. kira2 rekomendasi solusi untuk pipa air nya ini gmn dan butuh berapa banyak?';
    const { events, nextState } = await runUnderstanding(ai, input({ message }));
    expect(events.map((e) => e.type)).not.toContain('error');
    expect(nextState.building.floors.value).toBe(2);
    expect(nextState.fixtures.bathrooms.value).toBe(2);
    expect(nextState.building.type.value).toBe('place_of_worship');
    // "2 tempat wudhu" = dua deret keran, bukan dua keran dan bukan wastafel.
    expect(nextState.fixtures.wudhuAreas?.value).toBe(2);
    expect(nextState.fixtures.basins.value).toBeNull();
    const token = events.find((e) => e.type === 'token') as { text: string };
    expect(token.text).toMatch(/^Oke, sudah saya catat: .*2 lantai.*2 kamar mandi/);
    expect(events.some((e) => e.type === 'card')).toBe(true);
  });

  it('ekstraksi tidak valid → stage failed + klarifikasi, giliran tidak jatuh', async () => {
    const ai = {
      extract: vi.fn(() => Promise.reject(new AiOutputInvalidError('extraction', 'x'))),
      classifyIntent: vi.fn(),
      titleFor: vi.fn(),
      writeProse: vi.fn(() => Promise.resolve(null)),
    } as unknown as AiService;

    // Pesan memuat fakta yang terbaca kode ("rumah 2 lantai, 3 kamar mandi"): model gagal tidak
    // membuat giliran gagal — fakta dari teks dipakai, kartu klarifikasi untuk sisanya.
    const { events, changed } = await runUnderstanding(ai, input());
    const types = events.map((e) => e.type);
    expect(types).toContain('message.end'); // tidak melempar
    expect(types).not.toContain('error');
    const updated = events.find((e) => e.type === 'requirement.updated') as
      { state: { building: { floors: { value: unknown } } } } | undefined;
    expect(updated?.state.building.floors.value).toBe(2);
    expect(changed).toBe(true);
    expect(events.some((e) => e.type === 'card')).toBe(true);

    // Pesan tanpa fakta yang terbaca kode: tahap gagal, tetapi TETAP ada kartu klarifikasi —
    // `missingInformation` state awal kosong, jadi dihitung dulu (produksi 2026-10-07: layar kosong).
    const bare = await runUnderstanding(ai, input({ message: 'tolong bantu saya' }));
    const failed = bare.events.find(
      (e) => e.type === 'stage' && (e as { status: string }).status === 'failed',
    );
    expect(failed).toBeDefined();
    expect(bare.events.some((e) => e.type === 'card')).toBe(true);
    expect(bare.changed).toBe(false);
    // Kartu tidak pernah sendirian: produksi 2026-12-22 membalas gelembung kosong.
    const lead = bare.events.find((e) => e.type === 'token') as { text: string } | undefined;
    expect(lead?.text.trim().length).toBeGreaterThan(0);
  });

  it('intent yang tidak mengekstrak: dibalas satu kalimat tetap, tanpa menyentuh ekstraksi', async () => {
    const ai = aiExtracting({});
    const decision: RoutingDecision = {
      intent: 'EXPLANATION_REQUEST',
      confidence: 0.9,
      shouldExtract: false,
      mutatesState: false,
    };
    const { events, changed } = await runUnderstanding(ai, input({ decision }));
    expect(events.map((e) => e.type)).toEqual(['message.start', 'token', 'message.end']);
    expect(changed).toBe(false);
    expect((ai.extract as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(0);
  });

  it('permintaan penjelasan TIDAK ditulis ulang model — teks tetap yang menunjuk ke solusi', async () => {
    const decision: RoutingDecision = {
      intent: 'EXPLANATION_REQUEST',
      confidence: 0.9,
      shouldExtract: false,
      mutatesState: false,
    };
    let writerCalls = 0;
    const writer = {
      write: () => {
        writerCalls += 1;
        return Promise.resolve({ text: 'alasan karangan model', source: 'llm' as const });
      },
    };
    const { events } = await runUnderstanding(
      aiExtracting({}),
      input({ message: 'kenapa pakai 1 inci?', decision }),
      writer as never,
    );
    const text = events.find((e) => e.type === 'token') as { text: string } | undefined;
    expect(writerCalls).toBe(0);
    // Kebutuhan masih kosong: belum ada solusi untuk dibuka, dan yang ditunggu disebut namanya —
    // menyuruh menekan tombol yang belum ada adalah jalan buntu (P32-43).
    expect(text?.text).toContain('Untuk menghitungnya saya masih perlu');
    expect(text?.text).toContain('jumlah lantai');

    // Satu data inti yang masih ditunggu: itu yang disebut, bukan tombol yang belum ada (P32-43,
    // kasus masjid di produksi 2026-11-02).
    const mosque = withCompleteness(
      mergeRequirement(
        emptyRequirementState(T0),
        [
          { path: 'building.type', value: 'place_of_worship', source: 'user_stated' },
          { path: 'building.floors', value: 2, source: 'user_stated' },
          { path: 'fixtures.bathrooms', value: 4, source: 'user_stated' },
          { path: 'water.source', value: 'rooftop_tank', source: 'user_stated' },
        ],
        T0,
      ).state,
    );
    const mosqueTurn = await runUnderstanding(
      aiExtracting({}),
      input({ message: 'jadi pipa utamanya berapa?', decision, state: mosque }),
    );
    const mosqueText = mosqueTurn.events.find((e) => e.type === 'token') as { text: string };
    expect(mosqueText.text).toContain('jenis instalasi');
    expect(mosqueText.text).not.toContain('Susun rekomendasi');

    const complete = withCompleteness(
      mergeRequirement(
        emptyRequirementState(T0),
        [
          { path: 'building.type', value: 'house', source: 'user_stated' },
          { path: 'building.floors', value: 2, source: 'user_stated' },
          { path: 'fixtures.bathrooms', value: 2, source: 'user_stated' },
          { path: 'water.source', value: 'rooftop_tank', source: 'user_stated' },
          { path: 'water.installationType', value: 'clean_water', source: 'user_stated' },
        ],
        T0,
      ).state,
    );
    const after = await runUnderstanding(
      aiExtracting({}),
      input({ message: 'kenapa pakai 1 inci?', decision, state: complete }),
    );
    const afterText = after.events.find((e) => e.type === 'token') as { text: string };
    // Kebutuhan lengkap tetapi tombol hitungnya belum ditekan: tidak ada angka 1 inci di mana pun,
    // jadi yang dikatakan adalah kapan ukurannya dihitung — bukan "dasarnya ada di solusi" yang
    // menunjuk solusi yang belum ada, dan bukan 27 detik karangan model (produksi 2026-10-26).
    expect(afterText.text).toContain(
      'Ukurannya baru dihitung setelah Anda menekan **Susun rekomendasi**',
    );
  });

  it('sapaan / di luar topik: dibalas sapaan yang mengarahkan, bukan formulir klarifikasi', async () => {
    const decision: RoutingDecision = {
      intent: 'OUT_OF_SCOPE',
      confidence: 0.9,
      shouldExtract: false,
      mutatesState: false,
    };
    const { events } = await runUnderstanding(aiExtracting({}), input({ decision }));
    const text = events.find((e) => e.type === 'token') as { text: string } | undefined;
    expect(text?.text).toContain('Halo! Saya SNOUTY');
    expect(events.some((e) => e.type === 'card')).toBe(false);
  });

  it('pesan pertama yang tidak terbaca dikatakan tidak terbaca, bukan dibalas perkenalan', async () => {
    const decision: RoutingDecision = {
      intent: 'OUT_OF_SCOPE',
      confidence: 0.5,
      shouldExtract: false,
      mutatesState: false,
    };
    const { events } = await runUnderstanding(aiExtracting({}), input({ decision }));
    const text = events.find((e) => e.type === 'token') as { text: string } | undefined;
    expect(text?.text).not.toContain('Halo! Saya SNOUTY');
    expect(text?.text).toContain('belum menangkap');
  });

  it('sapaan kedua ("hai" lalu "gw mau nanya2 nih"): tidak memperkenalkan diri lagi, mengajak bertanya', async () => {
    const decision: RoutingDecision = {
      intent: 'OUT_OF_SCOPE',
      confidence: 0.9,
      shouldExtract: false,
      mutatesState: false,
    };
    const { events } = await runUnderstanding(
      aiExtracting({}),
      input({
        message: 'gw mau nanya2 nih',
        understanding: understood('gw mau nanya2 nih', { intent: 'greeting' }),
        decision,
        recentTurns: [
          { role: 'user', text: 'hai' },
          {
            role: 'assistant',
            text: 'Halo! Saya SNOUTY, asisten perencanaan pipa air bersih Pralon.',
          },
        ],
      }),
    );
    const text = events.find((e) => e.type === 'token') as { text: string };
    expect(text.text).not.toContain('Halo! Saya SNOUTY');
    expect(text.text).toContain('Boleh, tanyakan saja');

    // Sapaan ketiga tepat setelah ajakan itu: kalimat pendek, bukan ajakan yang sama lagi.
    const third = await runUnderstanding(
      aiExtracting({}),
      input({
        message: 'halo',
        understanding: understood('halo', { intent: 'greeting' }),
        decision,
        recentTurns: [{ role: 'assistant', text: text.text }],
      }),
    );
    const thirdText = third.events.find((e) => e.type === 'token') as { text: string };
    expect(thirdText.text).toBe('Saya di sini — silakan langsung tulis pertanyaannya.');
  });

  it('pembuka tanpa fakta ("mau nanya2 dong") berlabel REQUIREMENT_STATEMENT: dijawab ajakan bertanya, bukan formulir klarifikasi', async () => {
    // Keluaran asli qwen2.5 7B di produksi: label pernyataan kebutuhan, ekstraksi kerangka kosong.
    const ai = aiExtracting({ building: {}, fixtures: {}, water: {} });
    const { events, changed } = await runUnderstanding(
      ai,
      input({ message: 'mau nanya2 dong', decision: extractDecision }),
    );
    const text = events.find((e) => e.type === 'token') as { text: string } | undefined;
    expect(text?.text).toContain('Boleh, tanyakan saja');
    expect(events.some((e) => e.type === 'card')).toBe(false);
    expect(events.some((e) => e.type === 'requirement.updated')).toBe(false);
    expect(changed).toBe(false);
  });

  it('model mengembalikan {} tetapi teksnya memuat fakta ("rumah 2 lantai, tidak ada dapur") → bukan pembuka', async () => {
    const { events, changed } = await runUnderstanding(
      aiExtracting({}),
      input({ message: 'rumah 2 lantai, 2 kamar mandi, tidak ada dapur' }),
    );
    const updated = events.find((e) => e.type === 'requirement.updated') as
      | {
          state: {
            fixtures: { kitchens: { value: unknown } };
            building: { floors: { value: unknown } };
          };
        }
      | undefined;
    expect(updated?.state.building.floors.value).toBe(2);
    expect(updated?.state.fixtures.kitchens.value).toBe(0);
    expect(changed).toBe(true);
    expect(events.some((e) => e.type === 'card')).toBe(true);
  });

  it('jawaban klarifikasi yang kosong TIDAK dianggap pembuka: jalur biasa tetap berjalan', async () => {
    const decision: RoutingDecision = {
      intent: 'CLARIFICATION_ANSWER',
      confidence: 0.9,
      shouldExtract: true,
      mutatesState: true,
    };
    const { events } = await runUnderstanding(
      aiExtracting({}),
      input({ message: 'belum tahu', decision }),
    );
    expect(events.some((e) => e.type === 'card')).toBe(true);
  });

  it('model ragu (CLARIFICATION_NEEDED): bertanya balik, tidak mengubah state', async () => {
    const decision: RoutingDecision = {
      intent: 'CLARIFICATION_NEEDED',
      confidence: 0.3,
      shouldExtract: false,
      mutatesState: false,
    };
    const { events, changed } = await runUnderstanding(aiExtracting({}), input({ decision }));
    const text = events.find((e) => e.type === 'token') as { text: string } | undefined;
    expect(text?.text).toContain('belum menangkap maksudnya');
    expect(changed).toBe(false);
  });

  /**
   * P28-02 — giliran yang kehabisan waktu bukan pertanyaan yang tidak terbaca. Menyuruh pengguna
   * memperjelas kalimat yang sudah jelas membuatnya menulis ulang hal yang sama lalu gagal lagi.
   */
  it('model tidak menjawab: mengatakan gilirannya kehabisan waktu, bukan "belum menangkap maksudnya"', async () => {
    const decision: RoutingDecision = {
      intent: 'CLARIFICATION_NEEDED',
      confidence: 0,
      shouldExtract: false,
      mutatesState: false,
      modelUnavailable: true,
    };
    const { events, changed } = await runUnderstanding(aiExtracting({}), input({ decision }));
    const text = events.find((e) => e.type === 'token') as { text: string } | undefined;
    expect(text?.text).toContain('kehabisan waktu');
    expect(text?.text).not.toContain('belum menangkap maksudnya');
    expect(changed).toBe(false);
  });
});

describe('applyEdit — nol panggilan LLM (§9 #9)', () => {
  it('menggabungkan edit sebagai user_edited tanpa menyentuh AiService', () => {
    const base = withCompleteness(
      mergeRequirement(
        emptyRequirementState(T0),
        [{ path: 'fixtures.bathrooms', value: 3, source: 'user_stated' }],
        T0,
      ).state,
    );
    const { state, changed } = applyEdit(base, [{ path: 'fixtures.bathrooms', value: 4 }], T0);
    expect(state.fixtures.bathrooms.value).toBe(4);
    expect(state.fixtures.bathrooms.source).toBe('user_edited');
    expect(changed).toBe(true);
    // Tidak ada parameter AiService sama sekali — jaminan struktural, bukan janji.
    expect(applyEdit.length).toBe(3);
  });
});

describe('gerbang kebijakan di pipeline (P5-05)', () => {
  it('pertanyaan kompetitor (pemilik 2026-10-12, b): keunggulan Pralon bersumber + tim teknis, tanpa ekstraksi', async () => {
    const ai = aiExtracting({ building: { floors: 2 } });
    const decision: RoutingDecision = {
      intent: 'COMPETITOR_QUESTION',
      confidence: 0.95,
      shouldExtract: true, // sengaja true: kebijakan harus menang lebih dulu
      mutatesState: false,
    };
    const { events, changed } = await runUnderstanding(ai, input({ decision }));

    const card = events.find((e) => e.type === 'card') as { card: { kind: string } };
    expect(card.card).toEqual({ kind: 'cta', action: 'CONTACT_TECHNICAL' });
    const text = (events.find((e) => e.type === 'token') as { text: string }).text;
    expect(text).toContain('Merek lain tidak bisa saya nilai');
    // Isinya dari profil terverifikasi: ragam produk, sertifikasi (SNI), kontrol mutu.
    expect(text).toContain('**Ragam produk**');
    expect(text).toContain('SNI');
    expect(text).toContain('**Kontrol mutu**');
    expect((ai.extract as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(0);
    expect(changed).toBe(false);
    // Tidak ada kartu produk, tak peduli apa pun kata modelnya.
    expect(JSON.stringify(events)).not.toContain('"product"');
  });

  // Produksi 2026-10-27: "sekolah 3 lantai, 24 toilet, airnya dari pdam" dijanjikan dihitung,
  // lalu Susun rekomendasi berhenti dengan galat layanan — beban alatnya 156 unit, di luar
  // kurva debit puncak. Yang benar: diserahkan ke tim teknis, dengan angkanya disebut.
  it('beban alat di atas kurva debit puncak: tim teknis, bukan janji menghitung', async () => {
    const ai = aiExtracting({
      building: { type: 'public_building', floors: 3 },
      fixtures: { bathrooms: 30 },
      water: { source: 'municipal', installationType: 'clean_water' },
    });
    const { events } = await runUnderstanding(
      ai,
      input({ message: 'sekolah 3 lantai, 30 toilet, airnya dari pdam' }),
    );
    const card = events.find((e) => e.type === 'card') as {
      card: { kind: string; reasons?: readonly string[] };
    };
    expect(card.card.kind).toBe('unsupported');
    expect(card.card.reasons?.[0]).toContain('105 unit');
    const text = events
      .filter((e) => e.type === 'token')
      .map((e) => (e as { text: string }).text)
      .join('');
    expect(text).not.toContain('saya hitung sekarang');
    // Sekolah dengan toilet sedikit tetap dihitung seperti biasa.
    const small = await runUnderstanding(
      aiExtracting({
        building: { type: 'public_building', floors: 3 },
        fixtures: { bathrooms: 4 },
        water: { source: 'municipal', installationType: 'clean_water' },
      }),
      input({ message: 'sekolah 3 lantai, 4 toilet, airnya dari pdam' }),
    );
    const smallCard = small.events.find((e) => e.type === 'card') as { card: { kind: string } };
    expect(smallCard.card.kind).not.toBe('unsupported');
  });

  it('di luar jangkauan hitungan: kartu unsupported dengan kebutuhan terkumpul, bukan CTA analisis', async () => {
    const ai = aiExtracting({
      building: { type: 'industrial', floors: 2 },
      fixtures: { bathrooms: 30 },
      water: { source: 'pump', installationType: 'clean_water' },
    });
    const { events } = await runUnderstanding(
      ai,
      input({ message: 'pabrik 2 lantai, 30 kamar mandi, pompa, air bersih' }),
    );

    const card = events.find((e) => e.type === 'card') as {
      card: { kind: string; slaHours?: number; captured?: readonly unknown[] };
    };
    expect(card.card.kind).toBe('unsupported');
    expect(card.card.slaHours).toBe(24);
    // Kebutuhan dibawa serta supaya tidak diulang ke tim teknis.
    expect((card.card.captured ?? []).length).toBeGreaterThan(0);
    // Bahasa pengguna, bukan path/enum: "Tipe bangunan: Industri", bukan "building.type: industrial".
    expect(card.card.captured).toContainEqual({ label: 'Tipe bangunan', value: 'Industri' });
    expect(card.card.captured).toContainEqual({ label: 'Jumlah lantai', value: '2 lantai' });
    expect(card.card.captured).toContainEqual({ label: 'Sumber air', value: 'Pompa' });
  });

  it('industri dengan alat saniter biasa: dihitung seperti bangunan lain (pemilik 2026-11-04)', async () => {
    const ai = aiExtracting({
      building: { type: 'industrial', floors: 1 },
      fixtures: { bathrooms: 2 },
      water: { source: 'municipal', installationType: 'clean_water' },
    });
    const { events } = await runUnderstanding(
      ai,
      input({ message: 'gudang 1 lantai cuma ada 2 toilet, air bersih dari pdam' }),
    );

    const cards = events.filter((e) => e.type === 'card') as { card: { kind: string } }[];
    expect(cards.map((c) => c.card.kind)).not.toContain('unsupported');
    expect(cards[cards.length - 1]!.card).toMatchObject({ kind: 'cta', action: 'ANALYZE' });
  });

  it('pembuangan dengan data inti lengkap: CTA analisis, bukan kartu tim teknis (laporan pemilik 2026-10-12)', async () => {
    const ai = aiExtracting({
      building: { floors: 2 },
      fixtures: { bathrooms: 2 },
      water: { source: 'municipal', installationType: 'drainage' },
    });
    const { events } = await runUnderstanding(
      ai,
      input({ message: 'rumah 2 lantai, 2 kamar mandi, PDAM, saluran pembuangan' }),
    );
    const kinds = events
      .filter((e) => e.type === 'card')
      .map((e) => (e as unknown as { card: { kind: string } }).card.kind);
    expect(kinds).toContain('cta');
  });

  it('air bersih rumah tinggal lengkap: tetap CTA analisis', async () => {
    const ai = aiExtracting({
      building: { type: 'residential', floors: 2 },
      fixtures: { bathrooms: 3 },
      water: { source: 'rooftop_tank', installationType: 'clean_water' },
    });
    const { events } = await runUnderstanding(
      ai,
      input({ message: 'rumah 2 lantai, 3 kamar mandi, toren atap, air bersih' }),
    );
    const kinds = events
      .filter((e) => e.type === 'card')
      .map((e) => (e as unknown as { card: { kind: string } }).card.kind);
    expect(kinds).toContain('cta');
  });
});

/**
 * P16-12 — mutasi RELATIF jumlah: arah dari pemahaman (data), angka dari teks, dihitung atas state.
 * Verifikasi live 2026-10-08: "tambah satu kamar mandi" atas 3 kamar mandi sempat menjadi 1.
 */
describe('runUnderstanding — mutasi relatif (P16-12)', () => {
  const mutation: RoutingDecision = {
    intent: 'REQUIREMENT_MUTATION',
    confidence: 0.9,
    shouldExtract: true,
    mutatesState: true,
  };
  const withBathrooms = (n: number) =>
    withCompleteness(
      mergeRequirement(
        emptyRequirementState(T0),
        [
          { path: 'building.floors', value: 2, source: 'user_stated' },
          { path: 'fixtures.bathrooms', value: n, source: 'user_stated' },
        ],
        T0,
      ).state,
    );

  it('"tambah satu kamar mandi" atas 3 → 4, tanpa memanggil model', async () => {
    const ai = aiExtracting({ fixtures: { bathrooms: 1 } });
    const { nextState } = await runUnderstanding(
      ai,
      input({
        message: 'tambah satu kamar mandi',
        decision: mutation,
        state: withBathrooms(3),
        understanding: understood('tambah satu kamar mandi', {
          intent: 'requirement_mutation',
          mutationOp: 'add',
        }),
      }),
    );
    expect(nextState.fixtures.bathrooms.value).toBe(4);
    expect(ai.extract).not.toHaveBeenCalled();
  });

  // Produksi 2026-11-04: "rumah lama mau ganti pipa yang lama 1/2 inch, sekarang 2 kamar mandi
  // tambah 1" tercatat 1 kamar mandi. Totalnya sudah terbaca dari kalimatnya sendiri (2 + 1 = 3);
  // angka yang tidak tersurat bukan delta.
  it('jumlah yang totalnya dihitung dari kalimat itu sendiri tidak diubah menjadi delta', async () => {
    const message = 'rumah lama mau ganti pipa yang lama 1/2 inch, sekarang 2 kamar mandi tambah 1';
    const { nextState } = await runUnderstanding(
      aiExtracting({}),
      input({
        message,
        decision: mutation,
        state: emptyRequirementState(T0),
        understanding: understood(message, {
          intent: 'requirement_building',
          mutationOp: 'add',
        }),
      }),
    );
    expect(nextState.fixtures.bathrooms.value).toBe(3);
    expect(nextState.water.existingMainSize?.value).toBe('1/2"');
  });

  // Produksi 2026-11-04, pesan yang sama: balasannya hanya "saya masih perlu sumber air, jenis
  // instalasi dan jumlah lantai" — pipa lama 1/2" dan kamar mandinya seolah tidak terbaca.
  it('permintaan hitung yang masih menunggu data tetap menyebut yang baru tercatat', async () => {
    const message = 'rumah lama mau ganti pipa yang lama 1/2 inch, sekarang 2 kamar mandi tambah 1';
    const { events } = await runUnderstanding(
      aiExtracting({}),
      input({
        message,
        decision: mutation,
        state: emptyRequirementState(T0),
        understanding: understood(message, {
          intent: 'requirement_building',
          mutationOp: 'add',
          computeRequest: 'compute',
        }),
      }),
    );
    const text = (events.find((e) => e.type === 'token') as { text: string }).text;
    expect(text).toContain('pipa utama lama 1/2"');
    expect(text).toContain('3 kamar mandi');
    expect(text).toContain('masih perlu');
  });

  it('balasan ubahan hanya menyebut yang berubah, bukan mengulang semua kebutuhan', async () => {
    const { events } = await runUnderstanding(
      aiExtracting({}),
      input({
        message: 'tambah satu kamar mandi',
        decision: mutation,
        state: withBathrooms(3),
        understanding: understood('tambah satu kamar mandi', {
          intent: 'requirement_mutation',
          mutationOp: 'add',
        }),
      }),
    );
    const token = events.find((e) => e.type === 'token') as { text: string };
    expect(token.text).toMatch(/^Oke, sudah saya ubah: 4 kamar mandi./);
    expect(token.text).not.toContain('2 lantai');
  });

  it('"tambah kamar mandi" tanpa angka = +1; "kurangi 2 kamar mandi" = −2, tidak di bawah nol', async () => {
    const plus = await runUnderstanding(
      aiExtracting({}),
      input({
        message: 'tambah kamar mandi',
        decision: mutation,
        state: withBathrooms(3),
        understanding: understood('tambah kamar mandi', {
          intent: 'requirement_mutation',
          mutationOp: 'add',
        }),
      }),
    );
    expect(plus.nextState.fixtures.bathrooms.value).toBe(4);
    const minus = await runUnderstanding(
      aiExtracting({}),
      input({
        message: 'kurangi 2 kamar mandi',
        decision: mutation,
        state: withBathrooms(1),
        understanding: understood('kurangi 2 kamar mandi', {
          intent: 'requirement_mutation',
          mutationOp: 'remove',
        }),
      }),
    );
    expect(minus.nextState.fixtures.bathrooms.value).toBe(0);
  });

  it('tanpa arah mutasi ("kamar mandinya jadi 4") nilainya absolut, dan field lain tidak tersentuh', async () => {
    const { nextState } = await runUnderstanding(
      // Angka SESUDAH kata benda dibaca model (parser teks hanya membaca "4 kamar mandi").
      aiExtracting({ fixtures: { bathrooms: 4 } }),
      input({
        message: 'kamar mandinya jadi 4',
        decision: mutation,
        state: withBathrooms(3),
        understanding: understood('kamar mandinya jadi 4', { intent: 'requirement_mutation' }),
      }),
    );
    expect(nextState.fixtures.bathrooms.value).toBe(4);
    expect(nextState.building.floors.value).toBe(2);
  });

  // Produksi 2026-11-02: rumah 2 lantai 2 kamar mandi, lalu "mau nambah 1 kamar mandi di lantai
  // 2" — kamar mandinya benar jadi 3, tetapi lantainya ikut naik jadi 3, karena setiap kata benda
  // jumlah yang disebut dihitung relatif. Lantai di kalimat itu letaknya.
  it('"nambah 1 kamar mandi di lantai 2" tidak menambah lantai', async () => {
    const { nextState } = await runUnderstanding(
      aiExtracting({}),
      input({
        message: 'mau nambah 1 kamar mandi di lantai 2',
        decision: mutation,
        state: withBathrooms(2),
        understanding: understood('mau nambah 1 kamar mandi di lantai 2', {
          intent: 'requirement_mutation',
          mutationOp: 'add',
        }),
      }),
    );
    expect(nextState.fixtures.bathrooms.value).toBe(3);
    expect(nextState.building.floors.value).toBe(2);
  });
});

describe('kalimat "sudah saya catat" (review putaran 3, 3e)', () => {
  it('PDAM tetap huruf besar; jenis instalasi memakai label panel', async () => {
    const { understoodReply } = await import('./message-pipeline.js');
    const now = '2026-10-13T00:00:00.000Z';
    const state = withCompleteness(
      mergeRequirement(
        emptyRequirementState(now),
        [
          { path: 'water.source', value: 'municipal', source: 'user_stated' },
          { path: 'water.installationType', value: 'both', source: 'user_stated' },
        ],
        now,
      ).state,
    );
    const text = understoodReply(state, 'clarification', 'id')!;
    expect(text).toContain('PDAM');
    expect(text).not.toContain('pdam');
    expect(text).toContain('air bersih + pembuangan');
  });
});

describe('kalimat "sudah saya catat" — muka air sumur berlabel (review putaran 4, 6a)', () => {
  it('"…, dan muka air sumur ±10 m", bukan "…, dan 10 m"', async () => {
    const { understoodReply } = await import('./message-pipeline.js');
    const now = '2026-10-14T00:00:00.000Z';
    const state = withCompleteness(
      mergeRequirement(
        emptyRequirementState(now),
        [
          { path: 'water.source', value: 'pump', source: 'user_stated' },
          { path: 'water.wellDepthM', value: 10, source: 'user_stated' },
        ],
        now,
      ).state,
    );
    expect(understoodReply(state, 'cta', 'id')).toContain('muka air sumur ±10 m');
    expect(understoodReply(state, 'cta', 'en')).toContain('well water level of about 10 m');
  });
});

describe('isyarat irigasi di tengah kasus teknis berjalan (P31-13)', () => {
  const well = applyTechnicalFacts(
    emptyRequirementState(T0),
    'well_distribution',
    'sumur bor kedalaman 60 meter, rumah 2 lantai',
  ).state;

  it('"pompanya apa" tidak membajak kasus sumur: jawabannya tetap soal sumur', async () => {
    const { events, nextState } = await runUnderstanding(
      aiExtracting({}),
      input({
        message: 'pompanya apa',
        state: well,
        // Pemahaman memang membaca "pompa" sebagai isyarat irigasi; kasus berjalan menang.
        understanding: understood('pompanya apa', {
          intent: 'explanation_request',
          useCase: 'irrigation',
        }),
      }),
    );
    expect((nextState.useCase as { kind: string; caseId?: string }).kind).toBe('technical');
    expect((nextState.useCase as { caseId: string }).caseId).toBe('well_distribution');
    const text = (events.find((e) => e.type === 'token') as { text: string }).text;
    expect(text).not.toContain('Untuk irigasi');
  });

  it('kebutuhan irigasi yang tersurat tetap boleh berganti jalur', async () => {
    const { nextState } = await runUnderstanding(
      aiExtracting({}),
      input({
        message: 'sekarang mau irigasi sawah 2 hektar',
        state: well,
        understanding: understood('sekarang mau irigasi sawah 2 hektar', {
          intent: 'requirement_irrigation',
          useCase: 'irrigation',
        }),
      }),
    );
    expect((nextState.useCase as { kind: string }).kind).toBe('irrigation');
  });
});

describe('kalimat "sudah saya catat" — ukuran bangunan ikut disebut (P31-22)', () => {
  it('"bangunan 10 × 12 m" dan ukuran tanah tercatat di kalimatnya', async () => {
    const { understoodReply } = await import('./message-pipeline.js');
    const now = '2026-10-26T00:00:00.000Z';
    const state = withCompleteness(
      mergeRequirement(
        emptyRequirementState(now),
        [
          { path: 'building.type', value: 'residential', source: 'user_stated' },
          { path: 'building.floors', value: 2, source: 'user_stated' },
          {
            path: 'building.dimensions',
            value: { lengthM: 10, widthM: 12, landAreaM2: 200 },
            source: 'user_stated',
          },
        ],
        now,
      ).state,
    );
    expect(understoodReply(state, 'cta', 'id')).toContain('bangunan 10 × 12 m');
    expect(understoodReply(state, 'cta', 'id')).toContain('tanah 200 m²');
    expect(understoodReply(state, 'cta', 'en')).toContain('10 × 12 m footprint');
  });
});

describe('label gedung bertingkat untuk bangunan rendah (P31-23)', () => {
  const message =
    'i need pipes for a 3 storey office, 6 bathrooms per floor, water from the city main';

  it('3 lantai tidak membuka kasus gedung bertingkat — dihitung jalur bangunan', async () => {
    const { nextState } = await runUnderstanding(
      aiExtracting({}),
      input({
        message,
        locale: 'en',
        understanding: understood(message, {
          intent: 'requirement_building',
          useCase: 'multistorey_building_water',
        }),
      }),
    );
    expect(nextState.useCase).toBeUndefined();
    expect(nextState.building.floors.value).toBe(3);
  });

  it('di atas batas hitung rumah kasusnya tetap terbuka', async () => {
    const tall = 'gedung kantor 9 lantai, 6 kamar mandi per lantai';
    const { nextState } = await runUnderstanding(
      aiExtracting({}),
      input({
        message: tall,
        understanding: understood(tall, {
          intent: 'requirement_building',
          useCase: 'multistorey_building_water',
        }),
      }),
    );
    expect((nextState.useCase as { kind: string; caseId: string }).caseId).toBe(
      'multistorey_building_water',
    );
  });
});

describe('kasus yang sudah diserahkan ke tim teknis (P31-26)', () => {
  const factory = mergeRequirement(
    emptyRequirementState(T0),
    [
      { path: 'building.type', value: 'industrial', source: 'user_stated' },
      { path: 'building.floors', value: 2, source: 'user_stated' },
      { path: 'fixtures.bathrooms', value: 30, source: 'user_stated' },
      { path: 'water.source', value: 'pump', source: 'user_stated' },
      { path: 'water.installationType', value: 'clean_water', source: 'user_stated' },
    ],
    T0,
  ).state;

  it('data lanjutan dicatat tanpa model dan tanpa mengulang kalimat penyerahan', async () => {
    const ai = aiExtracting({ building: { floors: 9 } });
    const { events } = await runUnderstanding(
      ai,
      input({ message: 'panjang jalurnya 150 meter', state: factory }),
    );

    expect((ai.extract as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(0);
    const text = (events.find((e) => e.type === 'token') as { text: string }).text;
    expect(text).toContain('150 m');
    expect(text).toContain('tim teknis Pralon');
    expect(text).not.toContain('Yang ini perlu dihitung');
    expect(text).not.toContain('hitungannya pas');
  });

  it('giliran pertama tetap mengatakan kasusnya diserahkan', async () => {
    const ai = aiExtracting({
      building: { type: 'industrial', floors: 2 },
      fixtures: { bathrooms: 30 },
      water: { source: 'pump', installationType: 'clean_water' },
    });
    const { events } = await runUnderstanding(
      ai,
      input({ message: 'pabrik 2 lantai, 30 kamar mandi, pompa, air bersih' }),
    );

    const text = (events.find((e) => e.type === 'token') as { text: string }).text;
    expect(text).toContain('tim teknis Pralon');
  });
});

describe('giliran yang tidak mengubah kebutuhan (P31-27)', () => {
  const house = mergeRequirement(
    emptyRequirementState(T0),
    [
      { path: 'building.type', value: 'residential', source: 'user_stated' },
      { path: 'building.floors', value: 2, source: 'user_stated' },
      { path: 'fixtures.bathrooms', value: 3, source: 'user_stated' },
      { path: 'water.source', value: 'rooftop_tank', source: 'user_stated' },
      { path: 'water.installationType', value: 'clean_water', source: 'user_stated' },
    ],
    T0,
  ).state;

  it('ringkasan kebutuhan yang sama persis tidak dikirim dua kali', async () => {
    const first = await runUnderstanding(aiExtracting({}), input({ message: 'oke', state: house }));
    const said = (first.events.find((e) => e.type === 'token') as { text: string }).text;

    const again = await runUnderstanding(
      aiExtracting({}),
      input({
        // P33-01: 'air kotor dan air bekas dipisah' kini MENGUBAH kebutuhan — sisi buangan
        // yang disebut ikut tercatat. Giliran yang benar-benar tidak mengubah apa pun dipakai
        // di sini supaya yang diuji tetap pengulangan ringkasannya.
        message: 'nanti saya kirim denahnya ya',
        state: house,
        recentTurns: [{ role: 'assistant', text: said }],
      }),
    );
    const text = (again.events.find((e) => e.type === 'token') as { text: string }).text;
    expect(text).not.toBe(said);
    expect(text).toContain('Ada yang mau diubah');
  });

  it('"itungin aja" menghitung di giliran ini, bukan menunjuk tombolnya', async () => {
    const { events } = await runUnderstanding(
      aiExtracting({}),
      input({
        message: 'itungin aja',
        state: house,
        understanding: understood('itungin aja', { intent: 'follow_up_continue' }),
      }),
    );
    const cards = events.filter((e) => e.type === 'card') as {
      card: { kind: string; action?: string; auto?: boolean };
    }[];
    const cta = cards.find((e) => e.card.kind === 'cta');
    expect(cta?.card.auto).toBe(true);
    const text = (events.find((e) => e.type === 'token') as { text: string }).text;
    expect(text).toContain('saya hitung sekarang');
    expect(text).not.toContain('Tekan');
  });
});

describe('kasus irigasi yang sudah berjalan (P31-31)', () => {
  it('arahan bahan tidak diulang, dan jawaban berikutnya hanya kalimat penutupnya', async () => {
    const first = await runUnderstanding(
      aiExtracting({}),
      input({
        message: 'sawah saya 2 hektar, mau irigasi tetes dari sumur bor',
        understanding: understood('sawah saya 2 hektar, mau irigasi tetes dari sumur bor', {
          intent: 'requirement_irrigation',
          useCase: 'irrigation',
        }),
      }),
    );
    const opening = (first.events.find((e) => e.type === 'token') as { text: string }).text;
    expect(opening).toContain('**Jalur utama dari sumber ke lahan**');

    const next = await runUnderstanding(
      aiExtracting({}),
      input({
        message: 'jaraknya dari sumur ke sawah 200 meter',
        state: first.nextState,
        recentTurns: [{ role: 'assistant', text: opening }],
        understanding: understood('jaraknya dari sumur ke sawah 200 meter', {
          intent: 'requirement_irrigation',
          useCase: 'irrigation',
        }),
      }),
    );
    const text = (next.events.find((e) => e.type === 'token') as { text: string }).text;
    // Di produksi 2026-10-26 blok empat paragraf yang sama persis keluar tiga giliran berturut-turut.
    expect(text).not.toContain('**Jalur utama dari sumber ke lahan**');
    expect(text).not.toBe(opening);
    // Data yang baru masuk disebut balik, supaya jelas angkanya tercatat.
    expect(text).toContain('sudah saya catat');
    expect(text).toContain('200 m');
    expect(next.nextState.useCase).toMatchObject({
      kind: 'irrigation',
      answers: { 'irrigation.distance': '200 m' },
    });
  });
});

describe('jenis bangunan sudah tercatat (P31-34)', () => {
  it('pesan lanjutan yang nilainya terbaca kode tidak memanggil model ekstraksi', async () => {
    const kos = mergeRequirement(
      emptyRequirementState(T0),
      [
        { path: 'building.type', value: 'boarding_house', source: 'user_stated' },
        { path: 'building.floors', value: 4, source: 'user_stated' },
        { path: 'fixtures.bathrooms', value: 32, source: 'user_stated' },
      ],
      T0,
    ).state;
    const ai = aiExtracting({ water: { source: 'rooftop_tank' } });
    const { events } = await runUnderstanding(
      ai,
      input({ message: 'airnya dari sumur bor pakai pompa, torennya di atas', state: kos }),
    );

    // Di produksi 2026-10-26 pesan ini memakai 90,5 detik di model ekstraksi untuk nilai yang
    // sudah dibaca parser nilai.
    expect((ai.extract as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(0);
    const text = (events.find((e) => e.type === 'token') as { text: string }).text;
    expect(text).toContain('toren atap');
  });
});

/**
 * P32-50 — pekerjaan pembuangan saja tidak punya sumber air (produksi 2026-11-02: "mau bikin
 * saluran air kotor rumah 2 lantai" dijawab dengan anggapan toren atap tanpa pompa pendorong).
 */
describe('pembuangan saja: sumber air tidak dianggap', () => {
  it('anggapannya kamar mandi saja, dan hitungannya tetap jalan', async () => {
    const ai = aiExtracting({});
    const state = withCompleteness(
      mergeRequirement(
        emptyRequirementState(T0),
        [
          { path: 'building.type', value: 'residential', source: 'user_stated' },
          { path: 'water.installationType', value: 'drainage', source: 'user_stated' },
        ],
        T0,
      ).state,
    );
    const { events } = await runUnderstanding(
      ai,
      input({
        message: '2 lantai',
        state,
        understanding: understood('2 lantai', { intent: 'requirement_building' }),
      }),
    );
    const updated = events.find((e) => e.type === 'requirement.updated') as {
      state: ReturnType<typeof emptyRequirementState>;
    };
    expect(updated.state.building.floors.value).toBe(2);
    expect(updated.state.water.source.value).toBeNull();
    expect(updated.state.fixtures.bathrooms).toMatchObject({ value: 2, provenance: 'ASSUMED' });
    expect(updated.state.missingInformation).toEqual([]);
    const text = (events.find((e) => e.type === 'token') as { text: string } | undefined)?.text;
    expect(text).toContain('kamar mandi');
    expect(text).not.toContain('toren');
  });
});

/**
 * P32-56 — pertanyaan di kasus irigasi yang belum lengkap menyebut data yang ditunggu. Produksi
 * 2026-11-02: "pipa utamanya ukuran berapa dan butuh berapa batang?" dijawab "Supaya saya bisa
 * menghitung debit, ukuran pipa, dan daftar produknya, saya perlu beberapa hal di bawah ini" —
 * kalimat yang sama untuk giliran ketiga berturut-turut, padahal yang tersisa hanya satu data.
 */
describe('kasus irigasi yang belum lengkap (P32-56)', () => {
  const askIrrigation = (message: string, over: Partial<PipelineInput> = {}) =>
    runUnderstanding(
      aiExtracting({}),
      input({
        message,
        understanding: understood(message, {
          intent: 'requirement_irrigation',
          useCase: 'irrigation',
        }),
        ...over,
      }),
    );

  it('kalimat penutupnya menyebut data yang masih ditunggu, bukan "beberapa hal di bawah ini"', async () => {
    const first = await askIrrigation('mau pasang irigasi sprinkler buat kebun sawit 5 hektar');
    const opening = (first.events.find((e) => e.type === 'token') as { text: string }).text;
    // Empat yang kurang disebut namanya, dan jumlahnya sama dengan pertanyaan di kartunya.
    expect(opening).toContain('saya masih perlu sumber air');
    expect(opening).toContain('dan beda tinggi');
    expect(opening).not.toContain('beberapa hal di bawah ini');

    const second = await askIrrigation('sumbernya dari sungai, jaraknya 400 meter, pakai pompa', {
      state: first.nextState,
      recentTurns: [{ role: 'assistant', text: opening }],
    });
    const noted = (second.events.find((e) => e.type === 'token') as { text: string }).text;
    expect(noted).toContain('400 m');

    const third = await askIrrigation('pipa utamanya ukuran berapa dan butuh berapa batang?', {
      state: second.nextState,
      recentTurns: [{ role: 'assistant', text: noted }],
    });
    const text = (third.events.find((e) => e.type === 'token') as { text: string }).text;
    // Tinggal beda tingginya; yang sudah dijawab tidak ditagih lagi.
    expect(text).toContain('saya masih perlu beda tinggi');
    expect(text).not.toContain('sumber air');
    expect(text).not.toContain('jarak sumber ke lahan');
  });
});

/**
 * P32-61 — pertanyaan dagang kedua berturut-turut. Produksi 2026-11-03: "ada stok di surabaya?"
 * lalu "minimal order berapa?" dijawab "Itu yang saya jelaskan di jawaban sebelumnya. … ada angka
 * dari lapangan yang mau dipakai?" — kalimat milik jawaban teknik, untuk pertanyaan pesanan.
 */
const FIXED_ANSWER_DECISION: RoutingDecision = {
  intent: 'OUT_OF_SCOPE',
  confidence: 1,
  shouldExtract: false,
  mutatesState: false,
};

describe('pertanyaan dagang berturut-turut (P32-61)', () => {
  it('jawaban kedua tetap tentang pesanan, bukan tawaran angka lapangan', async () => {
    const commercial = understood('ada stok di surabaya?', { intent: 'commercial_question' });
    const first = await runUnderstanding(
      aiExtracting({}),
      input({
        message: 'ada stok di surabaya?',
        understanding: commercial,
        decision: FIXED_ANSWER_DECISION,
      }),
    );
    const said = (first.events.find((e) => e.type === 'token') as { text: string }).text;
    expect(said).toContain('tim Pralon');

    const second = await runUnderstanding(
      aiExtracting({}),
      input({
        message: 'minimal order berapa?',
        understanding: understood('minimal order berapa?', { intent: 'commercial_question' }),
        decision: FIXED_ANSWER_DECISION,
        recentTurns: [{ role: 'assistant', text: said }],
      }),
    );
    const text = (second.events.find((e) => e.type === 'token') as { text: string }).text;
    expect(text).not.toBe(said);
    expect(text).not.toContain('angka dari lapangan');
    expect(text).toContain('tim Pralon');
    // Kartunya tetap: yang menghubungkan ke tim sales adalah kartu, bukan kalimat.
    expect(second.events.some((e) => e.type === 'card' && e.card.kind === 'cta')).toBe(true);
  });
});

// Produksi 2026-11-03: rumah 2 lantai dengan 3 kamar mandi, lalu "yang lantai 2 ada 2 kamar
// mandi" — angkanya turun jadi 2 dan yang diucapkan "Kebutuhan Anda tetap tercatat".
describe('keterangan satu lantai (P33-05)', () => {
  const house = () =>
    withCompleteness(
      mergeRequirement(
        emptyRequirementState(T0),
        [
          { path: 'building.type', value: 'residential', source: 'user_stated' },
          { path: 'building.floors', value: 2, source: 'user_stated' },
          { path: 'fixtures.bathrooms', value: 3, source: 'user_stated' },
          { path: 'water.source', value: 'municipal', source: 'user_stated' },
        ],
        T0,
      ).state,
    );

  it('totalnya utuh dan alasannya diucapkan', async () => {
    const ai = aiExtracting({});
    const { events } = await runUnderstanding(
      ai,
      input({ message: 'yang lantai 2 ada 2 kamar mandi', state: house() }),
    );
    const updated = events.find((e) => e.type === 'requirement.updated') as {
      state: ReturnType<typeof emptyRequirementState>;
    };
    expect(updated.state.fixtures.bathrooms.value).toBe(3);
    const said = events
      .filter((e): e is { type: 'token'; text: string } => e.type === 'token')
      .map((e) => e.text)
      .join(' ');
    expect(said).toContain('3 kamar mandi untuk seluruh bangunan');
    expect(said).toContain('2 di lantai itu');
    expect(said).not.toContain('masih sama seperti di panel');
  });
});

// Produksi 2026-11-03: "oke lanjut" atas rumah yang hitungannya memang berjalan dijawab
// "Kebutuhan Anda tetap tercatat" — pengguna menyuruh maju, dijawab seolah tidak berkata apa-apa.
describe('permintaan melanjutkan (P33-11)', () => {
  const house = () =>
    withCompleteness(
      mergeRequirement(
        emptyRequirementState(T0),
        [
          { path: 'building.type', value: 'residential', source: 'user_stated' },
          { path: 'building.floors', value: 2, source: 'user_stated' },
          { path: 'fixtures.bathrooms', value: 3, source: 'user_stated' },
          { path: 'water.source', value: 'municipal', source: 'user_stated' },
        ],
        T0,
      ).state,
    );
  const spokenFor = async (
    recentTurns: readonly { role: 'user' | 'assistant'; text: string }[],
  ) => {
    const { events } = await runUnderstanding(
      aiExtracting({}),
      input({
        message: 'oke lanjut',
        state: house(),
        recentTurns,
        understanding: understood('oke lanjut', { intent: 'follow_up_continue' }),
      }),
    );
    return events
      .filter((e): e is { type: 'token'; text: string } => e.type === 'token')
      .map((e) => e.text)
      .join(' ');
  };

  it('ringkasan yang sama persis tidak diulang, dan hitungan yang berjalan diucapkan', async () => {
    const first = await spokenFor([]);
    expect(first).toContain('hitung sekarang');
    const again = await spokenFor([{ role: 'assistant', text: first.trim() }]);
    expect(again).not.toContain('masih sama seperti di panel');
    expect(again).toContain('hitung sekarang');
    expect(again.trim().length).toBeLessThan(first.trim().length);
  });
});

// Probe v7, produksi 2026-12-14: pesan PERTAMA yang tidak menghasilkan satu nilai pun dijawab "Kebutuhan Anda tetap tercatat seperti di panel".
// Panelnya kosong; yang ditanya ukuran pipa, jadi yang diucapkan apa yang masih diperlukan.
describe('pesan pertama yang tidak menghasilkan satu nilai pun (probe v7)', () => {
  it('menyebut data yang diperlukan, bukan "masih sama seperti di panel"', async () => {
    const message = 'gw mau psg pipa air bru brp inch';
    // Model mengembalikan angka yang tidak ada di kalimatnya; pagar ekstraksi membuangnya, jadi
    // yang tersisa nol nilai walau ekstraksinya tidak kosong.
    const { events } = await runUnderstanding(
      aiExtracting({ fixtures: { bathrooms: 5 } }),
      input({
        message,
        understanding: understood(message, { intent: 'requirement_building' }),
      }),
    );
    const said = events
      .filter((e): e is { type: 'token'; text: string } => e.type === 'token')
      .map((e) => e.text)
      .join(' ');
    expect(said).not.toContain('masih sama seperti di panel');
    expect(said).toContain('jumlah lantai');
  });
});

describe('lanjutan yang mengganti pokok kasus teknis (OQ-108)', () => {
  const well = applyTechnicalFacts(
    emptyRequirementState(T0),
    'well_distribution',
    'pipa buat sumur bor 20 meter pakai apa?',
  ).state;
  const koi = 'kalau airnya buat kolam ikan koi?';
  const asksAboutPond = understood(koi, { intent: 'requirement_technical', useCase: 'fish_pond' });

  it('ditanyakan lewat kartu pilihan: kasus sumur tetap, daftar data sumur tidak diulang', async () => {
    const { events, nextState, changed } = await runUnderstanding(
      aiExtracting({}),
      input({ message: koi, state: well, understanding: asksAboutPond }),
    );
    expect((nextState.useCase as { caseId: string }).caseId).toBe('well_distribution');
    expect(changed).toBe(true);
    const cards = events.filter((e) => e.type === 'card').map((e) => (e as { card: unknown }).card);
    expect(cards).toEqual([
      {
        kind: 'clarification',
        questions: [
          expect.objectContaining({
            id: 'case_switch',
            options: ['well_distribution', 'fish_pond'],
            optionLabels: ['Sumur dan distribusi', 'Kolam / tambak ikan'],
          }),
        ],
      },
    ]);
    const text = (events.find((e) => e.type === 'token') as { text: string }).text;
    expect(text).toContain('saya pastikan dulu');
  });

  it('kasus itu disebut lagi tanpa menjawab kartunya: giliran ini membuka kasus kolam', async () => {
    const offered = (
      await runUnderstanding(
        aiExtracting({}),
        input({ message: koi, state: well, understanding: asksAboutPond }),
      )
    ).nextState;
    const again = 'kolam ikan koi 4 x 6 meter';
    const { nextState, changed } = await runUnderstanding(
      aiExtracting({}),
      input({
        message: again,
        state: offered,
        understanding: understood(again, { intent: 'requirement_technical', useCase: 'fish_pond' }),
      }),
    );
    expect((nextState.useCase as { caseId: string }).caseId).toBe('fish_pond');
    expect(changed).toBe(true);
  });
});
