/**
 * Model yang terkonfigurasi tetapi tidak terjangkau diperlakukan seperti tanpa model:
 * event LLM_UNAVAILABLE yang retryable, pesan pengguna tetap tersimpan, giliran tidak
 * jatuh menjadi 503. Ditemukan live 2026-10-05 dengan kunci OpenRouter berlimit $0.
 */
import { describe, expect, it, vi } from 'vitest';
import { LlmUnavailableError } from '../../ai/domain/ai.errors.js';
import type { AssistantStreamEvent, RequirementState } from '@snouty/shared-types';
import { MessageService, isSaneTitle, joinBlocks } from './message.service.js';
import { scriptedUnderstanding } from '../../understanding/testing/understood.js';
import { emptyRequirementState } from '../domain/requirement-state.factory.js';
import { applyTechnicalFacts, technicalGuidance } from '../domain/technical.js';
import { caseSwitchFor } from '../domain/case-switch.js';
import { mergeRequirement } from '../domain/context-merger.js';
import { extractionToUpdates } from './extraction-to-updates.js';
import { withCompleteness } from '../domain/completeness.js';

// Ruas produk membaca satu saklar env (LLM_FAQ_REWRITE); tes ini tidak punya .env.
vi.mock('../../../config/env.js', () => ({
  loadEnv: () => ({ LLM_FAQ_REWRITE: false, LLM_CHAT_REPLY: false }),
}));

const ACTOR = { kind: 'guest', id: 'G'.repeat(26), tier: 'guest', roles: [] } as const;

function serviceWith(router: { route: () => Promise<unknown> }) {
  const conversations = {
    find: vi.fn(async () => ({ title: null })),
    messages: vi.fn(async () => []),
    rename: vi.fn(async () => undefined),
    appendUserMessage: vi.fn(async () => ({ id: 'MSG_USER' })),
    tagIntent: vi.fn(async () => undefined),
    markAnswered: vi.fn(async () => undefined),
    projectContext: vi.fn(async () => null),
    adoptLanguage: vi.fn(async () => undefined),
    appendAssistantMessage: vi.fn(async () => undefined),
  };
  const store = { current: vi.fn(async () => null), append: vi.fn(async () => undefined) };
  const ai = {
    classifyIntent: vi.fn(),
    extract: vi.fn(async () => ({})),
    titleFor: vi.fn(async () => 'Rumah 2 lantai'),
  };
  const service = new MessageService(
    conversations as never,
    store as never,
    router as never,
    {} as never,
    {} as never,
    null,
    ai as never,
  );
  return { service, conversations, store, ai };
}

describe('MessageService — judul dari pesan pertama', () => {
  it('percakapan tanpa judul diberi judul dari klausa pertama pesan — model TIDAK dipanggil (diet 2026-10-07)', async () => {
    const { service, conversations, ai } = serviceWith({
      route: () => Promise.reject(new LlmUnavailableError(503)),
    });
    await service.handle(
      'C'.repeat(26),
      ACTOR,
      'rumah 2 lantai 3 kamar mandi, air dari toren',
      'x',
    );
    expect(conversations.rename).toHaveBeenCalledWith(
      'C'.repeat(26),
      ACTOR,
      'Rumah 2 lantai 3 kamar mandi',
    );
    expect(ai.titleFor).not.toHaveBeenCalled();
  });

  it('judul dirapikan dari pesannya; percakapan berjudul tidak diubah', async () => {
    const { service, conversations } = serviceWith({
      route: () => Promise.reject(new LlmUnavailableError(503)),
    });
    await service.handle('C'.repeat(26), ACTOR, '  rumah   2 lantai  ', 'x');
    expect(conversations.rename).toHaveBeenCalledWith('C'.repeat(26), ACTOR, 'Rumah 2 lantai');

    conversations.rename.mockClear();
    conversations.find.mockResolvedValueOnce({ title: 'Sudah ada' } as never);
    await service.handle('C'.repeat(26), ACTOR, 'lanjut', 'x');
    expect(conversations.rename).not.toHaveBeenCalled();
  });
});

describe('isSaneTitle — judul model yang rusak dibuang', () => {
  it('menerima judul Latin 2–10 kata; menolak aksara campur, satu kata, kosong', () => {
    expect(isSaneTitle('Pipa rumah kos 3 lantai')).toBe(true);
    expect(isSaneTitle('Rumah 2 lantai — toren atap')).toBe(true);
    expect(isSaneTitle('konsultasi pipaحوا incenter')).toBe(false);
    expect(isSaneTitle('Pipa')).toBe(false);
    expect(isSaneTitle('')).toBe(false);
    expect(isSaneTitle('a b c d e f g h i j k l')).toBe(false);
  });
});

describe('MessageService.requirement — state untuk membuka kembali riwayat', () => {
  it('memeriksa kepemilikan lalu mengembalikan snapshot terkini (null bila belum ada)', async () => {
    const { service, conversations, store } = serviceWith({ route: () => Promise.resolve({}) });

    expect(await service.requirement('C'.repeat(26), ACTOR)).toBeNull();
    expect(conversations.find).toHaveBeenCalledWith('C'.repeat(26), ACTOR);
    expect(store.current).toHaveBeenCalledWith('C'.repeat(26));
  });
});

describe('MessageService.edit — edit inline tanpa LLM', () => {
  it('menyimpan snapshot user_edit bila ada yang berubah, tanpa menyentuh model', async () => {
    const { service, store } = serviceWith({ route: () => Promise.resolve({}) });

    const state = await service.edit(
      'C'.repeat(26),
      ACTOR,
      [{ path: 'building.floors', value: 3 }],
      '2026-10-05T00:00:00.000Z',
    );

    expect(state.building.floors.value).toBe(3);
    expect(state.building.floors.source).toBe('user_edited');
    expect(store.append).toHaveBeenCalledWith('C'.repeat(26), state, 'user_edit');
  });

  it('memeriksa kepemilikan sebelum menyentuh snapshot', async () => {
    const { service, conversations } = serviceWith({ route: () => Promise.resolve({}) });
    conversations.find.mockRejectedValueOnce(new Error('bukan milik'));

    await expect(
      service.edit('C'.repeat(26), ACTOR, [{ path: 'building.floors', value: 3 }], 'x'),
    ).rejects.toThrow('bukan milik');
  });
});

describe('MessageService.answerClarification — semua jawaban sekaligus, tanpa LLM', () => {
  it('menggabungkan jawaban, menyimpan snapshot clarification_answer, menulis dua pesan, mengembalikan kartu lanjutan', async () => {
    const { service, conversations, store, ai } = serviceWith({
      route: async () => {
        throw new Error('router tidak boleh dipanggil');
      },
    });
    const result = await service.answerClarification(
      'C'.repeat(26),
      ACTOR,
      [
        { id: 'water.source', option: 'Toren atap' },
        { id: 'water.installationType', option: 'Air bersih' },
        { id: 'building.floors', option: '2' },
        { id: 'fixtures.bathrooms', option: '3' },
      ],
      '2026-01-01T00:00:00.000Z',
    );

    expect(ai.classifyIntent).not.toHaveBeenCalled();
    expect(result.userText).toBe(
      'Sumber air: Toren atap · Instalasi: Air bersih · Lantai: 2 · Kamar mandi: 3',
    );
    expect(result.state.water.source.value).toBe('rooftop_tank');
    expect(result.state.building.floors.value).toBe(2);
    expect(result.state.missingInformation).toEqual([]);
    // Lengkap lewat kartu dihitung langsung, sama seperti lengkap lewat pesan.
    expect(result.card).toEqual({ kind: 'cta', action: 'ANALYZE', auto: true });
    expect(result.text).toContain('saya hitung sekarang');
    expect(store.append).toHaveBeenCalledWith('C'.repeat(26), result.state, 'clarification_answer');
    expect(conversations.appendUserMessage).toHaveBeenCalledWith(
      'C'.repeat(26),
      ACTOR,
      result.userText,
      // Label tahap 5A (P26-02): jawaban kartu sudah pasti jawaban klarifikasi.
      'clarification_answer',
    );
    // Jawaban kartu tidak bisu: teks "sudah saya catat" ikut tersimpan bersama kartunya.
    expect(result.text).toMatch(/^Oke, sudah saya catat: .*2 lantai.*3 kamar mandi/);
    // Pertanyaan penyempurna rumah (ukuran, dapur, wastafel) tersimpan bersama CTA.
    expect(result.cards.map((c) => c.kind)).toEqual(['clarification', 'cta']);
    expect(conversations.appendAssistantMessage).toHaveBeenCalledWith(
      'C'.repeat(26),
      result.text,
      result.cards,
      null,
      // Id yang sampai ke layar = id yang tersimpan, supaya balasannya bisa dinilai (P42-48).
      result.messageId,
    );
  });

  it('jawaban penyempurna dihitung ulang; "Belum tahu" yang tidak menambah apa pun tidak', async () => {
    const { service, store } = serviceWith({ route: async () => undefined });
    const now = '2026-12-30T00:00:00.000Z';
    const house = withCompleteness(
      mergeRequirement(
        emptyRequirementState(now),
        extractionToUpdates({}, 'rumah 3 lantai 3 kamar mandi 1 dapur air bersih toren atap'),
        now,
      ).state,
    );
    const answers = [{ id: 'fixtures.outdoorTaps', option: '1' }];
    store.current.mockResolvedValueOnce({ state: house } as never);
    const first = await service.answerClarification('C'.repeat(26), ACTOR, answers, now);
    expect(first.card).toMatchObject({ action: 'ANALYZE', auto: true });

    store.current.mockResolvedValueOnce({ state: first.state } as never);
    const again = await service.answerClarification(
      'C'.repeat(26),
      ACTOR,
      [{ id: 'fixtures.upperFloorTaps', option: 'Belum tahu' }],
      now,
    );
    expect(again.card).toEqual({ kind: 'cta', action: 'ANALYZE' });
  });

  it('jawaban irigasi masuk jalur gunanya: lengkap → kartu handoff dengan data terbaca', async () => {
    const { service, store } = serviceWith({ route: async () => undefined });
    const result = await service.answerClarification(
      'C'.repeat(26),
      ACTOR,
      [
        { id: 'irrigation.source', option: 'Sungai / saluran' },
        { id: 'irrigation.areaHa', option: '1–2 ha' },
        { id: 'irrigation.method', option: 'Tetes' },
        { id: 'irrigation.distance', option: '200–500 m' },
      ],
      '2026-01-01T00:00:00.000Z',
    );
    expect(result.userText).toBe(
      'Sumber air: Sungai / saluran · Luas lahan: 1–2 ha · Jenis irigasi: Tetes · Jarak sumber ke lahan: 200–500 m',
    );
    expect(result.card?.kind).toBe('clarification'); // beda tinggi masih kurang
    expect(store.append).toHaveBeenCalledWith('C'.repeat(26), result.state, 'clarification_answer');

    const done = await service.answerClarification(
      'C'.repeat(26),
      ACTOR,
      [{ id: 'irrigation.elevation', option: 'Lebih rendah' }],
      '2026-01-01T00:00:00.000Z',
    );
    // Store palsu tidak menyimpan state; cukup pastikan jawabannya terbaca dan kartunya kebijakan
    // atau klarifikasi — bukan lemparan.
    expect(['clarification', 'cta']).toContain(done.card?.kind);
  });

  it('pilihan pindah kasus (OQ-108): kasus baru dibuka dengan kalimat pembukanya, gelembung pengguna nama kasusnya', async () => {
    const { service, store } = serviceWith({ route: async () => undefined });
    const well = applyTechnicalFacts(
      emptyRequirementState('2026-01-01T00:00:00.000Z'),
      'well_distribution',
      'pipa buat sumur bor 20 meter pakai apa?',
    ).state;
    const offered = caseSwitchFor(well, 'fish_pond', 'kalau airnya buat kolam ikan koi?', {
      computed: false,
    })!.state;
    store.current.mockResolvedValueOnce({ state: offered } as never);
    const result = await service.answerClarification(
      'C'.repeat(26),
      ACTOR,
      [{ id: 'case_switch', option: 'fish_pond' }],
      '2026-01-01T00:00:00.000Z',
    );
    expect(result.userText).toBe('Kolam / tambak ikan');
    expect((result.state.useCase as { caseId: string }).caseId).toBe('fish_pond');
    expect(result.text).toBe(technicalGuidance(result.state, 'id', { withIntro: true }));
    expect(store.append).toHaveBeenCalledWith('C'.repeat(26), result.state, 'clarification_answer');
  });

  it('"Belum tahu" memakai default ASSUMED bila ada; yang tanpa default ditanya lagi', async () => {
    const { service } = serviceWith({ route: async () => undefined });
    const result = await service.answerClarification(
      'C'.repeat(26),
      ACTOR,
      [
        { id: 'water.source', option: 'Belum tahu' },
        { id: 'building.floors', option: 'Belum tahu' },
      ],
      '2026-01-01T00:00:00.000Z',
    );
    expect(result.state.water.source).toMatchObject({
      value: 'rooftop_tank',
      provenance: 'ASSUMED',
    });
    expect(result.state.building.floors.value).toBeNull();
    expect(result.card?.kind).toBe('clarification');
  });
});

/**
 * Fase 16 — percakapan yang dulu rusak, dimainkan ulang dari awal sampai akhir dengan router
 * ASLI dan model yang selalu menjawab PRODUCT_LOOKUP (perilaku 7B yang memicu bug): subjek
 * perusahaan bertahan melewati "boleh", "lengkap dong", "semuanya"; tidak pernah
 * "Produk mana yang Anda maksud?"; berganti ke produk hanya saat produk disebut.
 */
describe('MessageService — subjek percakapan & pertanyaan perusahaan (Fase 16)', () => {
  async function conversation() {
    const { IntentRouter } = await import('./intent-router.js');
    const snapshots: { state: RequirementState }[] = [];
    const assistant: string[] = [];
    const rows: { role: 'user' | 'assistant'; text: string }[] = [];
    const conversations = {
      find: vi.fn(async () => ({ title: 'x', language: 'id' })),
      // Giliran sebelumnya tersedia sebagai `recentTurns` — seperti di produksi.
      messages: vi.fn(async () => rows),
      rename: vi.fn(async () => undefined),
      appendUserMessage: vi.fn(async () => ({ id: 'MSG_USER' })),
      tagIntent: vi.fn(async () => undefined),
      markAnswered: vi.fn(async () => undefined),
      projectContext: vi.fn(async () => null),
      adoptLanguage: vi.fn(async () => undefined),
      appendAssistantMessage: vi.fn(async (_id: string, text: string) => {
        assistant.push(text);
        rows.push({ role: 'assistant', text });
      }),
    };
    const store = {
      current: vi.fn(async () => snapshots.at(-1) ?? null),
      append: vi.fn(async (_id: string, state: RequirementState, trigger: string) => {
        snapshots.push({ state });
        return { state, trigger };
      }),
    };
    const ai = {
      classifyIntent: vi.fn(async () => ({ intent: 'PRODUCT_LOOKUP', confidence: 0.9 })),
      parseProductQuestion: vi.fn(async () => ({ productQuery: 'HDPE', aspect: null, size: null })),
      titleFor: vi.fn(async () => 'Tentang Pralon'),
      extract: vi.fn(async () => ({})),
      writeProse: vi.fn(async () => null),
    };
    const catalog = {
      activeVersion: vi.fn(async () => ({ kind: 'sample' })),
      listProducts: vi.fn(async () => ({ items: [] })),
    };
    // Pemahaman TERSKRIP (P16-11): label yang akan diberikan penyandi untuk tiap giliran —
    // tes ini menguji orkestrasi subjek/ruas, bukan penyandinya (itu `understanding.eval.spec`).
    const understanding = scriptedUnderstanding({
      'pralon itu apa?': { intent: 'company_question' },
      'PT Pralon yang gw maksud': { intent: 'company_question' },
      'gw pengen tau terkait company profile PT Pralon': {
        intent: 'company_question',
        companyTopic: 'company_profile',
      },
      'Pralon PT nya jo': { intent: 'company_question' },
      'kantornya?': {
        intent: 'confused',
        intentRanking: [{ label: 'confused', score: 0.66, example: '' }],
      },
      'Pralon kantornya?': { intent: 'company_question', companyTopic: 'contact' },
      'Pralon punya siapa?': { intent: 'company_question', companyTopic: 'ownership' },
      'ga ngerti': {
        intent: 'confused',
        intentRanking: [{ label: 'confused', score: 1, example: '' }],
      },
      'Pralon ga ngerti': { intent: 'company_question' },
      boleh: { intent: 'follow_up_continue' },
      'data nya secara lengkap dong': { intent: 'follow_up_more', depth: 'comprehensive' },
      'semuanya, tolong tampilin': { intent: 'follow_up_more', depth: 'comprehensive' },
      'apa bedanya fitting sama hdpe ?': {
        intent: 'product_comparison',
        knowledgeTopics: ['fitting'],
      },
      'bikinin skema perbedaan nya dalam bentuk table dong biar lebih enak dibaca': {
        intent: 'follow_up_reformat',
        format: 'table',
      },
      'coba bandingin sama pipa PVC dalam bentuk table': {
        intent: 'product_comparison',
        format: 'table',
      },
      'terus bedanya sama pipa AW apa dari product2 yang lu jelasin tadi': {
        intent: 'product_comparison',
      },
      'company profile PT Pralon': { intent: 'company_question', companyTopic: 'company_profile' },
      'produk HDPE nya gimana?': { intent: 'product_concept' },
      'lebih detail dong': { intent: 'follow_up_more', depth: 'detailed' },
    });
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
    );
    const say = async (text: string) => {
      rows.push({ role: 'user', text });
      await service.handle('C'.repeat(26), ACTOR, text, '2026-10-07T00:00:00Z');
      return assistant.at(-1) ?? '';
    };
    const subject = () => snapshots.at(-1)?.state.subject;
    return { say, subject, ai, store, conversations };
  }

  it('label pemahaman pesan pengguna tersimpan sebagai sinyal tahap 5A (P26-02)', async () => {
    const { say, conversations } = await conversation();
    await say('pralon itu apa?');
    expect(conversations.tagIntent).toHaveBeenCalledWith('MSG_USER', 'company_question');
  });

  it('percakapan pemilik: "pralon itu apa?" … "semuanya, tolong tampilin" tetap tentang PT Pralon', async () => {
    const { say, subject, ai } = await conversation();

    const first = await say('pralon itu apa?');
    expect(first).toContain('Pralon adalah produsen **sistem perpipaan**');
    expect(first).toContain('Kalau yang Anda maksud produk Pralon tertentu');
    expect(first).not.toContain('Produk mana yang Anda maksud');
    expect(subject()?.kind).toBe('company');

    await say('PT Pralon yang gw maksud');
    expect(subject()).toMatchObject({ kind: 'company', entity: 'PT Pralon' });

    await say('gw pengen tau terkait company profile PT Pralon');
    expect(subject()).toMatchObject({ topic: 'company_profile', depth: 'detailed' });

    // "boleh" menambah bagian yang BELUM diceritakan, sampai situs resmi dan jalan keluar untuk
    // yang belum ada sumbernya — tanpa mengulang ikhtisar (audit keterbacaan 2026-10-08).
    const ok = await say('boleh');
    expect(ok).not.toContain('Produk mana');
    expect(ok).not.toContain('PT Pralon adalah produsen');
    expect(ok).toContain('Situs resminya www.pralon.com.');
    expect(ok).toContain('tim Pralon bisa mengirimkan profil perusahaan resminya');
    expect(ok).not.toMatch(/^\*\*[^*]+\*\*$|^#/m);
    expect(subject()?.depth).toBe('comprehensive');

    // Sudah semuanya: dikatakan begitu, tidak diulang seluruhnya lagi.
    const full = await say('data nya secara lengkap dong');
    expect(full).toMatch(/^Itu sudah semua yang bisa saya ceritakan tentang Pralon./);
    expect(full).not.toContain('Produk mana');

    const all = await say('semuanya, tolong tampilin');
    expect(all).not.toContain('Produk mana');
    expect(all).toContain('Pralon');
    expect(subject()).toMatchObject({
      kind: 'company',
      topic: 'company_profile',
      depth: 'comprehensive',
    });

    // Model (yang selalu bilang PRODUCT_LOOKUP) tidak pernah ditanya untuk semua giliran di atas.
    expect(ai.classifyIntent).not.toHaveBeenCalled();
  });

  it('percakapan pemilik #2: "apa bedanya fitting sama hdpe?" lalu "bikinin … bentuk table" → tabel, bukan "Produk mana"', async () => {
    const { say, subject } = await conversation();
    const first = await say('apa bedanya fitting sama hdpe ?');
    expect(first).toContain('HDPE adalah bahan pipa, sedangkan fitting');
    expect(subject()).toMatchObject({ kind: 'product', entity: 'hdpe' });
    const table = await say(
      'bikinin skema perbedaan nya dalam bentuk table dong biar lebih enak dibaca',
    );
    expect(table).toContain('| Aspek |');
    expect(table).not.toContain('Produk mana');
  });

  it('percakapan pemilik #3: fitting vs HDPE → tabel → "bandingin sama PVC dalam bentuk table" → "bedanya sama pipa AW … yang lu jelasin tadi"', async () => {
    const { say, subject } = await conversation();
    await say('apa bedanya fitting sama hdpe ?');
    const table = await say(
      'bikinin skema perbedaan nya dalam bentuk table dong biar lebih enak dibaca',
    );
    expect(table).toContain('| Aspek | **HDPE** | **Fitting** |');

    const vsPvc = await say('coba bandingin sama pipa PVC dalam bentuk table');
    expect(vsPvc).toContain('| Aspek | **PVC (uPVC)** | **HDPE** |');
    expect(vsPvc).not.toContain('Produk mana');
    expect(subject()).toMatchObject({ kind: 'product', topic: 'comparison' });
    expect(subject()?.entity).toMatch(/pvc/);
    expect(subject()?.entity).toMatch(/hdpe/);

    const vsAw = await say('terus bedanya sama pipa AW apa dari product2 yang lu jelasin tadi');
    expect(vsAw).not.toContain('Produk mana');
    expect(vsAw).toContain('adalah kelas pipa PVC');
    expect(vsAw).toContain('PVC (uPVC) kaku dan dipasok batangan');
    expect(vsAw).toContain('HDPE lentur dan bisa digulung');
  });

  it('TEST E: setelah profil perusahaan, "produk HDPE nya gimana?" berpindah ke subjek produk', async () => {
    const { say, subject } = await conversation();
    await say('company profile PT Pralon');
    const reply = await say('produk HDPE nya gimana?');
    expect(reply).toContain('HDPE');
    expect(subject()).toMatchObject({ kind: 'product', entity: 'hdpe' });
    // Lanjutan setelah itu tentang produk itu — dijawab, bukan "Produk mana yang Anda maksud?".
    const more = await say('lebih detail dong');
    expect(more).toContain('HDPE');
    expect(more).not.toContain('Produk mana');
    expect(subject()).toMatchObject({ kind: 'product', entity: 'hdpe', depth: 'detailed' });
  });

  it('subjek yang sama tidak menulis snapshot baru; subjek baru menulis `subject_change`', async () => {
    const { say, store } = await conversation();
    await say('company profile PT Pralon');
    expect(store.append).toHaveBeenCalledTimes(1);
    expect(store.append.mock.calls[0]![2]).toBe('subject_change');
    await say('company profile PT Pralon');
    expect(store.append).toHaveBeenCalledTimes(1);
  });

  it('"PT nya jo" sesudah ikhtisar: tentang perusahaannya, tanpa mengulang produk (2026-12-30)', async () => {
    const { say, subject } = await conversation();
    await say('pralon itu apa?');
    const about = await say('PT nya jo');
    expect(about).toMatch(/^Perjalanan Pralon/);
    expect(about).toContain('Argo Manunggal Group');
    expect(about).toContain('berkantor pusat di **Synergy Building**');
    expect(about).toContain('ISO 9001');
    expect(about).not.toContain('PT Pralon adalah produsen');
    expect(about).not.toContain('Pipa uPVC PRALON');
    expect(subject()).toMatchObject({ kind: 'company', topic: 'corporate' });
    expect(await say('boleh')).toContain('**Visi** Pralon');
  });

  it('lanjutan tanpa nama Pralon dibaca tentang perusahaannya; yang sudah jelas sendiri tidak', async () => {
    const { say, subject } = await conversation();
    await say('pralon itu apa?');
    expect(await say('kantornya?')).toContain('Synergy Building');
    expect(await say('punya siapa?')).toContain('Argo Manunggal Group');
    // Bingung sungguhan tetap ditanggapi sebagai bingung, bukan dijawab profil perusahaan.
    await say('ga ngerti');
    expect(subject()).toMatchObject({ topic: 'ownership' });
  });
});

describe('MessageService — aliran event (P14-07)', () => {
  it('message.start dikirim SEBELUM routing; tidak ada event ganda; urutan sink = urutan array', async () => {
    let startedBeforeRoute = false;
    const seen: string[] = [];
    const { service } = serviceWith({
      route: () => {
        startedBeforeRoute = seen[0] === 'message.start';
        return Promise.resolve({
          intent: 'OUT_OF_SCOPE',
          confidence: 1,
          shouldExtract: false,
          mutatesState: false,
        });
      },
    });

    const events = await service.handle(
      'C'.repeat(26),
      ACTOR,
      'hai jo',
      '2026-10-05T00:00:00Z',
      (e) => seen.push(e.type),
    );

    expect(startedBeforeRoute).toBe(true);
    expect(seen).toEqual(events.map((e) => e.type));
    expect(seen.filter((t) => t === 'message.start')).toHaveLength(1);
  });

  it('message.start membawa bahasa kalimat pengguna supaya antarmuka ikut berpindah (OQ-73)', async () => {
    const seen: AssistantStreamEvent[] = [];
    const { service } = serviceWith({
      route: () =>
        Promise.resolve({
          intent: 'OUT_OF_SCOPE',
          confidence: 1,
          shouldExtract: false,
          mutatesState: false,
        }),
    });

    await service.handle(
      'C'.repeat(26),
      ACTOR,
      'which pralon pipe should I use for my house water supply?',
      '2026-10-05T00:00:00Z',
      (e) => seen.push(e),
    );

    expect(seen[0]).toMatchObject({ type: 'message.start', language: 'en' });
  });

  it('model tidak terjangkau SETELAH message.start terkirim: sisa event (error, end) tetap sampai lewat array', async () => {
    const seen: string[] = [];
    const { service } = serviceWith({
      route: () => Promise.reject(new LlmUnavailableError(403)),
    });
    const events = await service.handle(
      'C'.repeat(26),
      ACTOR,
      'hai jo',
      '2026-10-05T00:00:00Z',
      (e) => seen.push(e.type),
    );
    // Sink hanya melihat start; controller menulis sisanya dari `events.slice(written)`.
    expect(seen).toEqual(['message.start']);
    expect(events.map((e) => e.type)).toEqual(['message.start', 'error', 'message.end']);
  });
});

describe('MessageService — model tidak terjangkau', () => {
  it('LlmUnavailableError dari router → event LLM_UNAVAILABLE retryable, bukan lemparan', async () => {
    const { service, conversations } = serviceWith({
      route: () => Promise.reject(new LlmUnavailableError(403)),
    });

    const events = await service.handle('C'.repeat(26), ACTOR, 'hai jo', '2026-10-05T00:00:00Z');

    expect(events.map((e) => e.type)).toEqual(['message.start', 'error', 'message.end']);
    expect(events[1]).toMatchObject({ code: 'LLM_UNAVAILABLE', retryable: true });
    // Pesan pengguna tidak hilang — ia sudah tersimpan sebelum model dipanggil.
    expect(conversations.appendUserMessage).toHaveBeenCalledTimes(1);
  });

  it('galat lain tetap dilempar — hanya ketiadaan model yang dijinakkan', async () => {
    const { service } = serviceWith({ route: () => Promise.reject(new Error('rusak')) });

    await expect(
      service.handle('C'.repeat(26), ACTOR, 'hai jo', '2026-10-05T00:00:00Z'),
    ).rejects.toThrow('rusak');
  });
});

/**
 * P16-29 — perencana giliran: di tengah percakapan, model memilih tindakan dan kode menjawabnya;
 * router contoh tidak dipanggil, subjek berpindah ke keluarga yang dibicarakan.
 */
describe('MessageService — perencana giliran (P16-29)', () => {
  it('"paling kecil berapa?" setelah membahas PVC AW → ukuran terkecil dari katalog, tanpa router', async () => {
    const rows: { role: 'user' | 'assistant'; text: string }[] = [
      { role: 'user', text: 'yang AW ukurannya apa aja?' },
      { role: 'assistant', text: 'Ukuran per jenis PVC AW di katalog Pralon: …' },
      { role: 'user', text: 'paling kecil berapa?' },
    ];
    const snapshots: { state: RequirementState }[] = [];
    const conversations = {
      find: vi.fn(async () => ({ title: 'x', language: 'id' })),
      messages: vi.fn(async () => rows),
      rename: vi.fn(async () => undefined),
      appendUserMessage: vi.fn(async () => ({ id: 'MSG_USER' })),
      tagIntent: vi.fn(async () => undefined),
      markAnswered: vi.fn(async () => undefined),
      projectContext: vi.fn(async () => null),
      adoptLanguage: vi.fn(async () => undefined),
      appendAssistantMessage: vi.fn(async () => undefined),
    };
    const store = {
      current: vi.fn(async () => snapshots.at(-1) ?? null),
      append: vi.fn(async (_id: string, state: RequirementState) => {
        snapshots.push({ state });
        return { state };
      }),
    };
    const router = { route: vi.fn() };
    const catalog = {
      activeVersion: vi.fn(async () => ({ kind: 'pralon' })),
      familyCounts: vi.fn(async () => [{ family: 'PVC AW', count: 2 }]),
      productNamesInFamily: vi.fn(async () => [
        'Pipa (TS End) Putih AW 1/2" x 4 Meter',
        'Pipa (TS End) Abu AW 4" x 4 Meter',
      ]),
    };
    const planner = {
      plan: vi.fn(async () => ({
        action: 'product_sizes',
        family: 'PVC AW',
        type: null,
        extreme: 'smallest',
      })),
    };
    const service = new MessageService(
      conversations as never,
      store as never,
      router as never,
      catalog as never,
      {} as never,
      null,
      { writeProse: vi.fn() } as never,
      null,
      null,
      scriptedUnderstanding({ 'paling kecil berapa?': {} }) as never,
      planner as never,
    );
    const events = await service.handle('C'.repeat(26), ACTOR, 'paling kecil berapa?', 'T');
    const text = (events.find((e) => e.type === 'token') as { text: string }).text;
    expect(text).toContain('Ukuran terkecil PVC AW di katalog Pralon adalah 1/2"');
    expect(router.route).not.toHaveBeenCalled();
    expect(planner.plan).toHaveBeenCalledWith(
      expect.objectContaining({ families: ['PVC AW'], message: 'paling kecil berapa?' }),
    );
    expect(snapshots.at(-1)?.state.subject).toMatchObject({ kind: 'product', entity: 'pvc aw' });
    // Judul riwayat dari isi, bukan kalimat pertama (laporan pemilik 2026-10-09).
    expect(conversations.rename).toHaveBeenLastCalledWith('C'.repeat(26), ACTOR, 'Produk PVC AW');
  });
});

describe('MessageService — kode yang terbukti didahulukan dari perencana (uji pemilik 2026-10-09)', () => {
  function setup(
    rows: { role: 'user' | 'assistant'; text: string }[],
    script: Record<string, object>,
    stateOverride?: object,
  ) {
    // Subjek produk HDPE dari giliran sebelumnya — seperti di produksi.
    const state = stateOverride ?? {
      ...emptyRequirementState('T'),
      subject: { kind: 'product', entity: 'hdpe', topic: 'product_overview', depth: 'standard' },
    };
    const conversations = {
      find: vi.fn(async () => ({ title: 'x', language: 'id' })),
      messages: vi.fn(async () => rows),
      rename: vi.fn(async () => undefined),
      appendUserMessage: vi.fn(async () => ({ id: 'MSG_USER' })),
      tagIntent: vi.fn(async () => undefined),
      markAnswered: vi.fn(async () => undefined),
      projectContext: vi.fn(async () => null),
      adoptLanguage: vi.fn(async () => undefined),
      appendAssistantMessage: vi.fn(async () => undefined),
    };
    const store = { current: vi.fn(async () => ({ state })), append: vi.fn(async () => ({})) };
    const router = {
      route: vi.fn(async () => ({
        intent: 'REQUIREMENT_STATEMENT',
        confidence: 0.9,
        shouldExtract: true,
        mutatesState: false,
      })),
    };
    const catalog = {
      activeVersion: vi.fn(async () => ({ kind: 'pralon' })),
      familyCounts: vi.fn(async () => [{ family: 'HDPE', count: 2 }]),
      productNamesInFamily: vi.fn(async () => [
        'Pipa HDPE PE 100 PN-8 160 mm x 9 Meter',
        'Pipa HDPE PE 100 PN-16 63 mm x 6 Meter',
      ]),
      listProducts: vi.fn(async () => ({ items: [], nextCursor: null })),
    };
    const planner = {
      plan: vi.fn(async () => ({ action: 'chat', family: null, type: null, extreme: null })),
    };
    const service = new MessageService(
      conversations as never,
      store as never,
      router as never,
      catalog as never,
      { answer: vi.fn() } as never,
      null,
      { writeProse: vi.fn(), extract: vi.fn(async () => ({})) } as never,
      null,
      null,
      scriptedUnderstanding(script) as never,
      planner as never,
    );
    return { service, planner, router };
  }

  it('"boleh" tepat setelah daftar jenis: rincian ukuran dari kode, perencana tidak dipanggil', async () => {
    const { service, planner } = setup(
      [
        { role: 'user', text: 'HDPE di pralon jenis nya apa aja ?' },
        {
          role: 'assistant',
          text: 'Di katalog Pralon, keluarga HDPE ada 2 produk.\n\nMau saya rinci ukuran untuk salah satu jenisnya?',
        },
        { role: 'user', text: 'boleh' },
      ],
      { boleh: { intent: 'follow_up_continue' } },
    );
    const events = await service.handle('C'.repeat(26), ACTOR, 'boleh', 'T');
    expect(planner.plan).not.toHaveBeenCalled();
    expect(events.some((e) => e.type === 'token')).toBe(true);
  });

  it('pertanyaan pengetahuan tak tercakup tidak lewat perencana (P30-07)', async () => {
    const { service, planner } = setup(
      [{ role: 'user', text: 'apa itu thrust block dan kapan perlu dipasang?' }],
      {
        'apa itu thrust block dan kapan perlu dipasang?': {
          intent: null,
          intentRanking: [{ label: 'knowledge_question', score: 0.57, example: 'contoh' }],
        },
      },
    );
    await service.handle(
      'C'.repeat(26),
      ACTOR,
      'apa itu thrust block dan kapan perlu dipasang?',
      'T',
    );
    // Dulu: perencana 8,7 s memilih `case_question`, lalu balasannya ditulis model 54,2 s lagi —
    // untuk pertanyaan yang jawabannya tidak bergantung pada konteks percakapan sama sekali.
    // Bahwa routernya pun memutuskan tanpa model diuji di `intent-router.spec.ts`.
    expect(planner.plan).not.toHaveBeenCalled();
  });

  // Suite FAQ 16/19 di produksi 2026-10-27: tiga pertanyaan pengetahuan yang menyebut jenis
  // jalur ("drainase", "air bersih") berakhir di jalur kebutuhan — "Oke, sudah saya catat:
  // pembuangan" setelah 14,7 detik ekstraksi — karena kosakata kebutuhan plus intent yang ragu
  // sudah cukup menjadikannya giliran kebutuhan.
  it('pertanyaan pengetahuan yang menyebut jenis jalur tetap dijawab dari pengetahuan', async () => {
    const question = 'Apa bedanya pipa drainase dan pipa uPVC?';
    const { service, router } = setup([{ role: 'user', text: question }], {
      [question]: { intent: null, knowledgeTopics: ['fungsi vs bahan'] },
    });
    await service.handle('C'.repeat(26), ACTOR, question, 'T');
    // Routernya yang memutuskan (dan memilih jalur pengetahuan); yang tidak boleh terjadi adalah
    // kode memutuskannya sebagai pernyataan kebutuhan sebelum router sempat melihatnya.
    expect(router.route).toHaveBeenCalled();
  });

  it('sapaan di tengah percakapan tidak lewat perencana (P31-18)', async () => {
    const { service, planner } = setup(
      [
        { role: 'user', text: 'oi' },
        { role: 'assistant', text: 'Halo! Saya SNOUTY dari Pralon.' },
      ],
      { 'nanya nih': { intent: 'greeting' } },
    );
    await service.handle('C'.repeat(26), ACTOR, 'nanya nih', 'T');
    // Di produksi 2026-10-26 "nanya nih" memakai 8,7 detik di perencana lalu dijawab model:
    // "Nah, ini dia pertanyaan yang ada di kartu bawah tentang kebutuhan perencanaan pipa Anda."
    expect(planner.plan).not.toHaveBeenCalled();
  });

  it('pesan berisi data pipa lama tidak lewat perencana (P31-33)', async () => {
    const house = withCompleteness(
      mergeRequirement(
        emptyRequirementState('T'),
        [
          { path: 'building.type', value: 'residential', source: 'user_stated' },
          { path: 'building.floors', value: 2, source: 'user_stated' },
          { path: 'fixtures.bathrooms', value: 3, source: 'user_stated' },
        ],
        'T',
      ).state,
    );
    const { service, planner } = setup(
      [
        { role: 'user', text: 'rumah lama mau direnovasi, pipa besinya karatan semua' },
        { role: 'assistant', text: 'Oke, sudah saya catat: rumah tinggal, 2 lantai.' },
      ],
      { 'pipa lamanya 3/4 inci, panjangnya sekitar 40 meter': { intent: null } },
      house,
    );
    await service.handle(
      'C'.repeat(26),
      ACTOR,
      'pipa lamanya 3/4 inci, panjangnya sekitar 40 meter',
      'T',
    );
    // Di produksi 2026-10-26 pesan ini memakai 10,0 detik di perencana untuk sampai ke jalur
    // kebutuhan yang sama.
    expect(planner.plan).not.toHaveBeenCalled();
  });

  // Produksi 2026-11-02: "ukurannya ada apa aja?" sesudah PVC AW dan PVC D dibicarakan memakai
  // 4,2 detik di perencana, lalu keluarganya ditebak model — jawabannya ukuran PVC SNI Kelas B,
  // kelas yang tidak pernah disebut siapa pun.
  it('pertanyaan ukuran atas kelas yang sudah disebut pengguna tidak lewat perencana (P32-40)', async () => {
    const { service, planner } = setup(
      [
        { role: 'user', text: 'apa bedanya pvc aw sama pvc d?' },
        { role: 'assistant', text: 'AW dindingnya paling tebal; D untuk pembuangan.' },
        { role: 'user', text: 'ukurannya ada apa aja?' },
      ],
      { 'ukurannya ada apa aja?': { intent: 'product_spec', productAspect: 'sizes' } },
    );
    await service.handle('C'.repeat(26), ACTOR, 'ukurannya ada apa aja?', 'T');
    expect(planner.plan).not.toHaveBeenCalled();
  });

  it('pertanyaan atas kebutuhan yang sedang berjalan tidak lewat perencana (P31-27)', async () => {
    const office = withCompleteness(
      mergeRequirement(
        emptyRequirementState('T'),
        [
          { path: 'building.type', value: 'light_commercial', source: 'user_stated' },
          { path: 'building.floors', value: 3, source: 'user_stated' },
          { path: 'fixtures.bathrooms', value: 18, source: 'user_stated' },
          { path: 'water.source', value: 'pdam', source: 'user_stated' },
        ],
        'T',
      ).state,
    );
    const { service, planner, router } = setup(
      [
        { role: 'user', text: '3 storey office, 6 bathrooms per floor, water from the city main' },
        { role: 'assistant', text: 'Okay, I have noted: light commercial, 3 floors.' },
      ],
      { 'what size pipe do i need': { intent: null } },
      office,
    );
    await service.handle('C'.repeat(26), ACTOR, 'what size pipe do i need', 'T');
    // Di produksi 2026-10-26 pertanyaan ini memakan 49,6 detik dan balik menanyakan sumber air
    // yang baru saja disebut pengguna.
    expect(planner.plan).not.toHaveBeenCalled();
    expect(router.route).not.toHaveBeenCalled();
  });

  // Produksi 2026-11-02, kasus masjid: "jadi pipa utamanya berapa?" memakai 10,7 detik di
  // perencana, lalu dijawab "Ukurannya baru dihitung setelah Anda menekan Susun rekomendasi" —
  // tombol yang belum ada, karena satu data inti masih ditunggu.
  it('pertanyaan ukuran sebelum ada solusi tidak lewat perencana (P32-43)', async () => {
    const mosque = withCompleteness(
      mergeRequirement(
        emptyRequirementState('T'),
        [
          { path: 'building.type', value: 'place_of_worship', source: 'user_stated' },
          { path: 'building.floors', value: 2, source: 'user_stated' },
          { path: 'fixtures.bathrooms', value: 4, source: 'user_stated' },
          { path: 'water.source', value: 'rooftop_tank', source: 'user_stated' },
        ],
        'T',
      ).state,
    );
    const { service, planner } = setup(
      [
        { role: 'user', text: 'masjid 2 lantai, 4 toilet' },
        { role: 'assistant', text: 'Oke, sudah saya catat: tempat ibadah, 2 lantai.' },
      ],
      { 'jadi pipa utamanya berapa?': { intent: 'explanation_request' } },
      mosque,
    );
    await service.handle('C'.repeat(26), ACTOR, 'jadi pipa utamanya berapa?', 'T');
    // Kalimat jawabannya sendiri diuji di `message-pipeline.spec.ts`: di sini routernya ganda.
    expect(planner.plan).not.toHaveBeenCalled();

    // Dan dengan label yang berimbang seperti di produksi (bentuk sistem 0,836 lalu minta
    // penjelasan 0,809): dua label teratas sama-sama tentang kasusnya sendiri.
    const near = setup(
      [
        { role: 'user', text: 'masjid 2 lantai, 4 toilet' },
        { role: 'assistant', text: 'Oke, sudah saya catat: tempat ibadah, 2 lantai.' },
      ],
      {
        'jadi pipa utamanya berapa?': {
          intent: null,
          intentRanking: [
            { label: 'system_layout_question', score: 0.836, example: 'contoh' },
            { label: 'explanation_request', score: 0.809, example: 'contoh' },
          ],
        },
      },
      mosque,
    );
    await near.service.handle('C'.repeat(26), ACTOR, 'jadi pipa utamanya berapa?', 'T');
    expect(near.planner.plan).not.toHaveBeenCalled();
  });

  it('kasus yang sudah diserahkan ke tim teknis tidak lewat perencana (P31-26)', async () => {
    const factory = mergeRequirement(
      emptyRequirementState('T'),
      [
        { path: 'building.type', value: 'industrial', source: 'user_stated' },
        { path: 'building.floors', value: 2, source: 'user_stated' },
        { path: 'water.source', value: 'pump', source: 'user_stated' },
        { path: 'water.installationType', value: 'clean_water', source: 'user_stated' },
      ],
      'T',
    ).state;
    const { service, planner } = setup(
      [
        { role: 'user', text: 'pabrik saya butuh jalur air pendingin mesin' },
        {
          role: 'assistant',
          text: 'Yang ini perlu tim teknis Pralon yang hitung, saya tidak mau asal kasih ukuran.',
        },
      ],
      { 'panjang jalurnya 150 meter': { intent: null } },
      factory,
    );
    await service.handle('C'.repeat(26), ACTOR, 'panjang jalurnya 150 meter', 'T');
    // Di produksi 2026-10-26 pesan ini memakai 9,3 detik di perencana lalu 27 detik menulis prosa
    // ukuran pipa air bersih — untuk kasus pabrik yang sudah ada di tangan tim teknis.
    expect(planner.plan).not.toHaveBeenCalled();
  });

  it('pesan yang menyebut keluarga katalognya sendiri tidak lewat perencana (P31-02)', async () => {
    const { service, planner } = setup(
      [
        { role: 'user', text: 'halo' },
        { role: 'assistant', text: 'Halo! Saya SNOUTY.' },
      ],
      { 'fitting elbow 90 derajat buat uPVC 3/4 ada?': { intent: null } },
    );
    await service.handle('C'.repeat(26), ACTOR, 'fitting elbow 90 derajat buat uPVC 3/4 ada?', 'T');
    // Di produksi 2026-10-26 pertanyaan ini memakan 10,6 detik; 10,2 detiknya menunggu perencana.
    expect(planner.plan).not.toHaveBeenCalled();
  });

  it('pesan berisi data bangunan tidak lewat perencana', async () => {
    const { service, planner, router } = setup(
      [
        { role: 'user', text: 'halo' },
        { role: 'assistant', text: 'Halo! Saya SNOUTY.' },
        { role: 'user', text: 'airnya dari toren bawah, kamar mandinya 4' },
      ],
      {
        'airnya dari toren bawah, kamar mandinya 4': {
          intent: 'requirement_building',
          mentionsRequirement: true,
        },
      },
    );
    await service.handle('C'.repeat(26), ACTOR, 'airnya dari toren bawah, kamar mandinya 4', 'T');
    expect(planner.plan).not.toHaveBeenCalled();
    // Nilainya sudah terbaca parser nilai, jadi pengklasifikasi maksud pun tidak dipanggil
    // (produksi 2026-10-26: 14,5 detik untuk pesan yang angkanya sudah ada di tangan).
    expect(router.route).not.toHaveBeenCalled();
  });

  it('pertanyaan tentang kasus gedung yang berjalan dijawab di jalur kasus, tanpa perencana', async () => {
    const building = {
      ...emptyRequirementState('T'),
      useCase: {
        kind: 'technical',
        caseId: 'multistorey_building_water',
        parameters: {
          building_floors: { label: 'Jumlah lantai', value: 12, origin: 'known' },
          floor_area: { label: 'Luas per lantai', value: 3000, origin: 'known' },
        },
      },
    };
    const question = 'kenapa harus pakai pompa transfer?';
    const { service, planner } = setup(
      [
        { role: 'user', text: 'gedung 100 x 30, 12 lantai' },
        { role: 'assistant', text: 'Oke, gedung bertingkat.' },
        { role: 'user', text: question },
      ],
      { [question]: { intent: 'explanation_request' } },
      building,
    );
    await service.handle('C'.repeat(26), ACTOR, question, 'T');
    expect(planner.plan).not.toHaveBeenCalled();
  });
});

describe('MessageService — catatan proyek (P24-02)', () => {
  it('giliran pertama konsultasi di proyek: catatan ikut dipahami, pesan tersimpan tetap kalimat pengguna', async () => {
    const route = vi.fn(() => Promise.reject(new LlmUnavailableError(503)));
    const { service, conversations, store } = serviceWith({ route });
    conversations.projectContext.mockResolvedValueOnce({
      name: 'Rumah Bekasi',
      notes: 'sumber air PDAM, pakai pipa PVC',
    } as never);
    await service.handle('C'.repeat(26), ACTOR, 'rumah 2 lantai 3 kamar mandi', 'x');
    expect(conversations.appendUserMessage).toHaveBeenCalledWith(
      'C'.repeat(26),
      ACTOR,
      'rumah 2 lantai 3 kamar mandi',
    );
    // Catatan proyek ikut dipahami: sumber airnya tercatat dari catatan, bukan dari pesan.
    expect(JSON.stringify(store.append.mock.calls)).toContain('municipal');
  });

  it('giliran berikutnya (sudah berjudul): catatan tidak dibaca ulang', async () => {
    const route = vi.fn(() => Promise.reject(new LlmUnavailableError(503)));
    const { service, conversations } = serviceWith({ route });
    conversations.find.mockResolvedValueOnce({ title: 'Rumah 2 lantai' } as never);
    await service.handle('C'.repeat(26), ACTOR, 'jadi 3 lantai', 'x');
    expect(conversations.projectContext).not.toHaveBeenCalled();
  });
});

describe('MessageService — bahasa balasan dari kalimat pengguna (P25-01)', () => {
  const unreachable = () => Promise.reject(new LlmUnavailableError(503));

  it('kalimat Inggris di percakapan berbahasa Indonesia: percakapan pindah ke bahasa Inggris', async () => {
    const { service, conversations } = serviceWith({ route: unreachable });
    conversations.find.mockResolvedValueOnce({ title: null, language: 'id' } as never);
    await service.handle('C'.repeat(26), ACTOR, 'what sizes of hdpe pipe do you have?', 'x');
    expect(conversations.adoptLanguage).toHaveBeenCalledWith('C'.repeat(26), ACTOR, 'en');
  });

  it('kalimat Indonesia di percakapan berbahasa Inggris: kembali ke bahasa Indonesia', async () => {
    const { service, conversations } = serviceWith({ route: unreachable });
    conversations.find.mockResolvedValueOnce({ title: 'House', language: 'en' } as never);
    await service.handle('C'.repeat(26), ACTOR, 'ukuran pipa hdpe ada apa aja?', 'x');
    expect(conversations.adoptLanguage).toHaveBeenCalledWith('C'.repeat(26), ACTOR, 'id');
  });

  it('bahasanya sama atau tidak jelas: bahasa percakapan tidak diubah', async () => {
    const { service, conversations } = serviceWith({ route: unreachable });
    conversations.find.mockResolvedValueOnce({ title: 'House', language: 'en' } as never);
    await service.handle('C'.repeat(26), ACTOR, 'ok', 'x');
    conversations.find.mockResolvedValueOnce({ title: 'House', language: 'en' } as never);
    await service.handle('C'.repeat(26), ACTOR, 'can I use PVC for hot water?', 'x');
    expect(conversations.adoptLanguage).not.toHaveBeenCalled();
  });
});

describe('joinBlocks', () => {
  it('memisahkan dua blok teks satu giliran dengan baris kosong', () => {
    const joined = joinBlocks([
      'Soal harga, angkanya tidak saya pegang.',
      'Oke, sudah saya catat: rumah tinggal.',
    ]);
    expect(joined).toBe(
      'Soal harga, angkanya tidak saya pegang.\n\nOke, sudah saya catat: rumah tinggal.',
    );
  });

  it('blok yang sudah berakhir baris baru tidak ditambahi apa pun', () => {
    expect(joinBlocks(['Daftar:\n', '- satu'])).toBe('Daftar:\n- satu');
    expect(joinBlocks([])).toBe('');
    expect(joinBlocks(['satu saja'])).toBe('satu saja');
  });
});

describe('MessageService — pertanyaan bersumber di tengah kasus teknis (P31-16)', () => {
  function setupCase(script: Record<string, object>) {
    const state = {
      ...emptyRequirementState('T'),
      useCase: { kind: 'technical', caseId: 'pump_transfer', parameters: {} },
    };
    const conversations = {
      find: vi.fn(async () => ({ title: 'x', language: 'id' })),
      messages: vi.fn(async () => [{ role: 'user', text: 'pompanya apa' }]),
      rename: vi.fn(async () => undefined),
      appendUserMessage: vi.fn(async () => ({ id: 'MSG_USER' })),
      tagIntent: vi.fn(async () => undefined),
      markAnswered: vi.fn(async () => undefined),
      projectContext: vi.fn(async () => null),
      adoptLanguage: vi.fn(async () => undefined),
      appendAssistantMessage: vi.fn(async () => undefined),
    };
    const store = { current: vi.fn(async () => ({ state })), append: vi.fn(async () => ({})) };
    const router = {
      route: vi.fn(async () => ({
        intent: 'PRODUCT_LOOKUP',
        confidence: 1,
        shouldExtract: false,
        mutatesState: false,
      })),
    };
    const service = new MessageService(
      conversations as never,
      store as never,
      router as never,
      {
        activeVersion: vi.fn(async () => ({ kind: 'pralon' })),
        familyCounts: vi.fn(async () => []),
        listProducts: vi.fn(async () => ({ items: [], nextCursor: null })),
      } as never,
      { answer: vi.fn() } as never,
      null,
      { writeProse: vi.fn(), extract: vi.fn(async () => ({})) } as never,
      null,
      null,
      scriptedUnderstanding(script) as never,
      { plan: vi.fn(async () => null) } as never,
    );
    return { service, router };
  }

  it('"pompanya apa" tidak diperlakukan sebagai jawaban kebutuhan — ia punya fakta bersumber', async () => {
    const { service, router } = setupCase({
      'pompanya apa': { intent: 'explanation_request', knowledgeTopics: ['pompa'] },
    });
    await service.handle('C'.repeat(26), ACTOR, 'pompanya apa', 'T');
    expect(router.route).toHaveBeenCalled();
  });

  it('jawaban yang membawa DATA tetap lanjutan kebutuhan, tanpa router', async () => {
    const { service, router } = setupCase({
      'bahannya pvc': { intent: 'clarification_answer', knowledgeTopics: ['kelas pvc'] },
    });
    await service.handle('C'.repeat(26), ACTOR, 'bahannya pvc', 'T');
    expect(router.route).not.toHaveBeenCalled();
  });
});

/**
 * Produksi 2026-10-26: satu pertanyaan produk di tengah percakapan menulis snapshot
 * `subject_change`, dan sejak itu solusi yang baru dihitung dianggap basi — pertanyaan berikutnya
 * dikirim ke model (12,6 s merencanakan + 48,0 s menulis) alih-alih dibaca dari angkanya.
 */
describe('solusi tetap terpakai setelah subjek percakapan berubah', () => {
  const recommendation = {
    snapshotId: 'S1',
    headline: 'Air bersih rumah 2 lantai dari toren atap',
    needs: [{ kind: 'rooftop_tank', count: 1 }],
    systemLines: [{ role: 'main', name: 'Pipa utama', size: '1"', path: 'Toren ke riser' }],
    bom: [
      { item: 'Pipa PVC AW', purpose: 'Pipa utama', size: '1"', quantity: 2, unit: 'batang' },
      { item: 'Elbow 90', purpose: 'Elbow', size: '1"', quantity: 6, unit: 'buah' },
    ],
  };

  const T = '2026-10-26T00:00:00Z';
  const computed = withCompleteness(
    mergeRequirement(
      emptyRequirementState(T),
      extractionToUpdates({}, 'rumah 2 lantai, 3 kamar mandi, 1 dapur, air dari toren atap'),
      T,
    ).state,
  );

  const ask = async (current: RequirementState) => {
    const { IntentRouter } = await import('./intent-router.js');
    const assistant: string[] = [];
    const conversations = {
      find: vi.fn(async () => ({ title: 'Rumah 2 lantai' })),
      messages: vi.fn(async () => []),
      rename: vi.fn(async () => undefined),
      appendUserMessage: vi.fn(async () => ({ id: 'MSG_USER' })),
      tagIntent: vi.fn(async () => undefined),
      markAnswered: vi.fn(async () => undefined),
      projectContext: vi.fn(async () => null),
      adoptLanguage: vi.fn(async () => undefined),
      appendAssistantMessage: vi.fn(async (_id: string, text: string) => {
        assistant.push(text);
      }),
    };
    const store = {
      current: vi.fn(async () => ({ id: 'S2', state: current })),
      append: vi.fn(async () => ({})),
      byId: vi.fn(async () => ({ id: 'S1', state: computed })),
    };
    const ai = { classifyIntent: vi.fn(), titleFor: vi.fn(async () => 'Rumah 2 lantai') };
    const understanding = scriptedUnderstanding({
      'fitting apa aja yang perlu dibeli': { intent: 'system_layout_question' },
    });
    const service = new MessageService(
      conversations as never,
      store as never,
      new IntentRouter(ai as never),
      {} as never,
      {} as never,
      null,
      ai as never,
      null,
      null,
      understanding as never,
      null,
      { latestFor: vi.fn(async () => recommendation) } as never,
    );
    await service.handle(
      'C'.repeat(26),
      ACTOR,
      'fitting apa aja yang perlu dibeli',
      '2026-10-26T01:00:00Z',
    );
    return { reply: assistant.at(-1) ?? '', store };
  };

  it('subjek baru dengan kebutuhan yang sama: angkanya tetap dibacakan', async () => {
    const { reply, store } = await ask({
      ...computed,
      version: computed.version + 1,
      subject: { kind: 'product', query: 'tee hdpe 63 mm' },
    } as never);
    expect(store.byId).toHaveBeenCalledWith('S1');
    expect(reply).toContain('pipa utama 1" 2 batang');
  });

  it('kebutuhan yang berubah tetap membuat solusinya basi', async () => {
    const changed = withCompleteness(
      mergeRequirement(computed, extractionToUpdates({}, 'lantainya jadi 4'), T).state,
    );
    const { reply } = await ask(changed);
    expect(reply).not.toContain('pipa utama 1" 2 batang');
    expect(reply).toContain('Susun rekomendasi');
  });
});

/** P42-45 — kasus teknis: bahan yang diketik dan "jelasin hasilnya" sampai ke jalurnya. */
describe('kasus teknis: jawaban yang diketik dan penjelasan hasil', () => {
  const T = '2026-12-27T00:00:00Z';
  const livestock = applyTechnicalFacts(
    emptyRequirementState(T),
    'livestock_water',
    'air minum ternak, debit 900 liter per jam, jarak dari sumur 100 m, beda tinggi 4 m',
  ).state;
  const recommendation = {
    kind: 'technical',
    snapshotId: 'S1',
    headline: 'Pipa PVC AW 1/2" untuk 0,25 l/s sejauh 100 m',
    needs: [],
    systemLines: [
      {
        role: 'main',
        name: 'Pipa utama',
        size: '1/2"',
        path: 'Sumber → tujuan',
        reason: 'Dicoba 10 ukuran; 1/2" yang terkecil. Air mengalir 1,2 m/s.',
      },
    ],
    bom: [],
  };

  const talk = async (
    message: string,
    script: Parameters<typeof scriptedUnderstanding>[0],
    { computed = false, lastReply = 'Oke.' } = {},
  ) => {
    const assistant: string[] = [];
    const conversations = {
      find: vi.fn(async () => ({ title: 'Air minum ternak' })),
      messages: vi.fn(async () => [{ role: 'assistant', text: lastReply, cards: [] }]),
      rename: vi.fn(async () => undefined),
      appendUserMessage: vi.fn(async () => ({ id: 'MSG_USER' })),
      tagIntent: vi.fn(async () => undefined),
      markAnswered: vi.fn(async () => undefined),
      projectContext: vi.fn(async () => null),
      adoptLanguage: vi.fn(async () => undefined),
      appendAssistantMessage: vi.fn(async (_id: string, text: string) => {
        assistant.push(text);
      }),
    };
    const store = {
      current: vi.fn(async () => ({ id: 'S1', state: livestock })),
      append: vi.fn(async () => ({})),
    };
    const route = vi.fn(() => Promise.reject(new Error('router tidak boleh dipanggil')));
    const service = new MessageService(
      conversations as never,
      store as never,
      { route } as never,
      {} as never,
      {} as never,
      null,
      {} as never,
      null,
      null,
      scriptedUnderstanding(script) as never,
      null,
      { latestFor: vi.fn(async () => (computed ? recommendation : null)) } as never,
    );
    await service.handle('C'.repeat(26), ACTOR, message, T);
    return { reply: assistant.at(-1) ?? '', store };
  };

  it('bahan yang dipilih tercatat walau kalimatnya mirip pertanyaan produk atau basa-basi', async () => {
    for (const intent of ['product_spec', 'ack', 'price_question'] as const) {
      const { reply, store } = await talk('pvc aja', {
        'pvc aja': { intent, chosenMaterial: 'pvc' },
      });
      expect(reply, intent).toContain('bahan pipa PVC (uPVC)');
      expect(store.append).toHaveBeenCalledOnce();
    }
  });

  it('bahan yang ditanyakan dijawab di atas kasusnya dan tidak dicatat', async () => {
    const { reply, store } = await talk('hdpe bagus ga sih', {
      'hdpe bagus ga sih': { intent: 'product_concept', askedMaterials: ['hdpe'] },
    });
    expect(reply).toMatch(/^Bisa, asal cocok/);
    expect(store.append).not.toHaveBeenCalled();
  });

  it('"jelasin hasilnya" dijawab dari hasilnya; diminta lagi, dasar hitungannya', async () => {
    const script = { 'jelasin hasilnya': { resultQuestion: 'overview' as const } };
    const first = await talk('jelasin hasilnya', script, { computed: true });
    expect(first.reply).toContain('Pipa PVC AW 1/2"');
    expect(first.reply).not.toMatch(/Susun rekomendasi|masih saya perlukan/);
    const again = await talk('jelasin hasilnya', script, {
      computed: true,
      lastReply: first.reply,
    });
    expect(again.reply).toContain('Hitungannya:');
  });
});
