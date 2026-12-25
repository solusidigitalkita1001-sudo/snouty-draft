/**
 * P4-08a — intent router: mutasi memperbarui state, pertanyaan tidak (§9 #10);
 * ragu → bertanya.
 *
 * Sejak P16-11 router membaca HASIL PEMAHAMAN (label dari contoh + kosakata), bukan teks:
 * tes memberi label halus yang akan dihasilkan penyandi (`understood`), dan yang diuji adalah
 * aturan bisnisnya — presedensi, pagar, subjek, kapan model generatif masih ditanya.
 */
import { describe, expect, it } from 'vitest';
import type { AiService, IntentInput } from '../../ai/domain/ai.port.js';
import type { Extraction, IntentClassification } from '../../ai/domain/extraction-schema.js';
import { AiOutputInvalidError } from '../../ai/domain/ai.errors.js';
import { understood } from '../../understanding/testing/understood.js';
import { INTENT_CONFIDENCE_THRESHOLD, IntentRouter } from './intent-router.js';

function aiReturning(result: IntentClassification): AiService {
  return {
    classifyIntent: (_input: IntentInput) => Promise.resolve(result),
    extract: () => Promise.resolve({} as Extraction),
    titleFor: () => Promise.resolve(''),
    parseProductQuestion: () => Promise.resolve({ productQuery: null, aspect: null, size: null }),
    // Jalur prosa tidak dipakai di router intent; fake-nya cukup menolak.
    writeProse: () => Promise.resolve(null),
  };
}

const router = (result: IntentClassification) => new IntentRouter(aiReturning(result));

/** Model yang menghitung berapa kali ia ditanya. */
function countingAi(result: IntentClassification): { ai: AiService; calls: () => number } {
  let calls = 0;
  const ai = aiReturning(result);
  ai.classifyIntent = () => {
    calls += 1;
    return Promise.resolve(result);
  };
  return { ai, calls: () => calls };
}

describe('IntentRouter — presedensi kebutuhan (intent sadar konteks)', () => {
  it('"lebih bagus PVC atau HDPE buat rumah 2 lantai?" (nasihat + kebutuhan) → REQUIREMENT_STATEMENT', async () => {
    const d = await router({ intent: 'PRODUCT_LOOKUP', confidence: 0.85 }).route(
      understood('lebih bagus PVC atau HDPE buat rumah 2 lantai?', { intent: 'advice_request' }),
      false,
    );
    expect(d.intent).toBe('REQUIREMENT_STATEMENT');
    expect(d.shouldExtract).toBe(true);
    expect(d.mutatesState).toBe(false);
  });

  it('model ragu tetapi pesannya membawa kebutuhan → tetap diekstrak, bukan ditanya balik', async () => {
    // Pemahaman tidak mengenali bentuknya (null) → model ditanya; jawabannya ragu, tetapi
    // "rumah", "lantai", "kamar mandi" adalah hal-hal kebutuhan.
    const d = await router({ intent: 'CLARIFICATION_NEEDED', confidence: 0.3 }).route(
      understood('rumah 2 lantai 3 kamar mandi', { intent: null }),
      true,
    );
    expect(d.intent).toBe('REQUIREMENT_STATEMENT');
  });

  it('"rekomendasi produk buat proyek drainase sawah" → kebutuhan (lalu kebijakan cakupan)', async () => {
    const d = await router({ intent: 'PRODUCT_LOOKUP', confidence: 0.85 }).route(
      understood('rekomendasi product buat project drainase sawah', { intent: 'advice_request' }),
      false,
    );
    expect(d.intent).toBe('REQUIREMENT_STATEMENT');
    expect(d.shouldExtract).toBe(true);
  });

  it('label pesaing tanpa merek pesaing di pesan → PRODUCT_LOOKUP (pertanyaan tentang Pralon sendiri)', async () => {
    // Dari pemahaman maupun dari model: Policy 1 hanya untuk pesaing yang benar-benar disebut.
    const d = await router({ intent: 'COMPETITOR_QUESTION', confidence: 0.9 }).route(
      understood('gw mau nanya produk pralon itu yang terkenal apa sih?', {
        intent: 'competitor_question',
      }),
      false,
    );
    expect(d.intent).toBe('PRODUCT_LOOKUP');
    const fromModel = await router({ intent: 'COMPETITOR_QUESTION', confidence: 0.9 }).route(
      understood('gw mau nanya produk pralon itu yang terkenal apa sih?', { intent: null }),
      false,
    );
    expect(fromModel.intent).toBe('PRODUCT_LOOKUP');
    const real = await router({ intent: 'COMPETITOR_QUESTION', confidence: 0.9 }).route(
      understood('lebih bagus Pralon atau Rucika?', { intent: 'competitor_question' }),
      false,
    );
    expect(real.intent).toBe('COMPETITOR_QUESTION');
  });

  it('subjek PERUSAHAAN aktif (Fase 16): lanjutan "boleh"/"semuanya" tidak memanggil model, tetap perusahaan', async () => {
    const company = {
      kind: 'company',
      entity: 'PT Pralon',
      topic: 'company_profile',
      depth: 'standard',
    } as const;
    const { ai, calls } = countingAi({ intent: 'PRODUCT_LOOKUP', confidence: 0.9 });
    const r = new IntentRouter(ai);
    const followUps = [
      understood('boleh', { intent: 'follow_up_continue' }),
      understood('data nya secara lengkap dong', { intent: 'follow_up_more' }),
      understood('semuanya, tolong tampilin', { intent: 'follow_up_more' }),
    ];
    for (const u of followUps) {
      const d = await r.route(u, false, [], company);
      expect(d.intent).toBe('COMPANY_QUESTION');
      expect(d.shouldExtract).toBe(false);
    }
    expect(calls()).toBe(0);
    // Pesan yang menyebut Pralon lagi tanpa produk, dan pemahaman ragu: model bilang produk,
    // presedensi subjek tetap perusahaan.
    const again = await r.route(
      understood('ceritain lebih jauh tentang pralon', { intent: null }),
      false,
      [],
      company,
    );
    expect(again.intent).toBe('COMPANY_QUESTION');
    expect(calls()).toBe(1);
    // TEST E: menyebut produk → pindah ke produk (pergantian topik yang disengaja). Bentuknya
    // dikenali dari contoh (product_concept) — diputuskan di kode, model tidak ditanya.
    const product = await r.route(
      understood('produk HDPE nya gimana?', { intent: 'product_concept' }),
      false,
      [],
      company,
    );
    expect(product.intent).toBe('PRODUCT_LOOKUP');
    // Tanpa subjek, "boleh" tidak punya apa pun untuk dilanjutkan: pembuka, tanpa model.
    const bare = await r.route(understood('boleh', { intent: 'follow_up_continue' }), false, []);
    expect(bare.intent).toBe('CLARIFICATION_NEEDED');
    // Model hanya ditanya sekali: untuk "ceritain lebih jauh tentang pralon" yang tidak dikenali.
    expect(calls()).toBe(1);
  });

  it('subjek PRODUK aktif: "bikinin tabelnya dong" dilanjutkan sebagai PRODUCT_LOOKUP tanpa model; menyebut bahan baru → pertanyaan produk baru', async () => {
    const product = {
      kind: 'product',
      entity: 'hdpe',
      topic: 'comparison',
      depth: 'standard',
    } as const;
    const { ai, calls } = countingAi({ intent: 'PRODUCT_LOOKUP', confidence: 0.9 });
    const r = new IntentRouter(ai);
    const d = await r.route(
      understood('bikinin skema perbedaan nya dalam bentuk table dong biar lebih enak dibaca', {
        intent: 'follow_up_reformat',
        format: 'table',
      }),
      false,
      [],
      product,
    );
    expect(d.intent).toBe('PRODUCT_LOOKUP');
    expect(calls()).toBe(0);
    // Menyebut PVC dan PPR: bukan lanjutan subjek HDPE, melainkan perbandingan baru — dikenali
    // dari contoh, jadi model pun tidak ditanya (dulu: ke model).
    const fresh = await r.route(
      understood('bikinin tabel bedanya PVC sama PPR', {
        intent: 'product_comparison',
        format: 'table',
      }),
      false,
      [],
      product,
    );
    expect(fresh.intent).toBe('PRODUCT_LOOKUP');
    expect(calls()).toBe(0);
  });

  it('COMPANY_QUESTION dari model tanpa Pralon/perusahaan di pesan → OUT_OF_SCOPE (sapaan tetap pembuka)', async () => {
    const d = await router({ intent: 'COMPANY_QUESTION', confidence: 0.9 }).route(
      understood('hi, I want to ask something', { intent: null }),
      false,
    );
    expect(d.intent).toBe('OUT_OF_SCOPE');
    const real = await router({ intent: 'COMPANY_QUESTION', confidence: 0.9 }).route(
      understood('tell me about pralon as a company', { intent: null }),
      false,
    );
    expect(real.intent).toBe('COMPANY_QUESTION');
  });

  it('pertanyaan perusahaan yang dikenali: pasti di kode; "pabrik Pralon di mana?" tetap perusahaan walau "pabrik" kata kebutuhan', async () => {
    const { ai, calls } = countingAi({ intent: 'PRODUCT_LOOKUP', confidence: 0.9 });
    const r = new IntentRouter(ai);
    expect(
      (await r.route(understood('pralon itu apa?', { intent: 'company_question' }), false)).intent,
    ).toBe('COMPANY_QUESTION');
    expect(
      (await r.route(understood('pabrik pralon di mana?', { intent: 'company_question' }), false))
        .intent,
    ).toBe('COMPANY_QUESTION');
    expect(calls()).toBe(0);
    // Bentuk perusahaan tanpa menyebut Pralon tetapi membawa kebutuhan bangunan → kebutuhan.
    const need = await r.route(
      understood('perusahaan mana yang cocok buat rumah 2 lantai saya?', {
        intent: 'company_question',
      }),
      false,
    );
    expect(need.intent).toBe('REQUIREMENT_STATEMENT');
  });

  it('subjek PRODUK: "yang mana buat kamar mandi?" adalah lanjutan pilihan — tanpa model, walau menyebut tempat pakai', async () => {
    const product = {
      kind: 'product',
      entity: 'pvc d dan pvc aw',
      topic: 'comparison',
      depth: 'standard',
    } as const;
    const { ai, calls } = countingAi({ intent: 'REQUIREMENT_STATEMENT', confidence: 0.9 });
    const d = await new IntentRouter(ai).route(
      understood('yang mana buat kamar mandi?', { intent: 'follow_up_choice' }),
      false,
      [],
      product,
    );
    expect(d.intent).toBe('PRODUCT_LOOKUP');
    expect(calls()).toBe(0);
  });

  it('tanpa isyarat kebutuhan, label model dipakai apa adanya', async () => {
    const d = await router({ intent: 'PRODUCT_LOOKUP', confidence: 0.85 }).route(
      understood('apa bedanya pvc sama hdpe?', { intent: null }),
      false,
    );
    expect(d.intent).toBe('PRODUCT_LOOKUP');
  });

  it('jalur cepat (P14-07): pesan pertama berisyarat kebutuhan TIDAK memanggil model', async () => {
    const { ai, calls } = countingAi({ intent: 'OUT_OF_SCOPE', confidence: 1 });
    const d = await new IntentRouter(ai).route(
      understood('rumah 2 lantai, 3 kamar mandi', { intent: null }),
      false,
    );
    expect(d.intent).toBe('REQUIREMENT_STATEMENT');
    expect(d.shouldExtract).toBe(true);
    expect(calls()).toBe(0);
  });

  it('jalur cepat tidak dipakai untuk pertanyaan "kenapa", pesaing, atau bila sudah ada kebutuhan', async () => {
    const { ai, calls } = countingAi({ intent: 'EXPLANATION_REQUEST', confidence: 0.9 });
    const r = new IntentRouter(ai);
    // "kenapa …" yang dikenali: pasti di kode (tanpa model). Sebelum ada kebutuhan, pesan yang
    // membawa hal kebutuhan memulai kasusnya (audit 2026-10-19); setelahnya ia penjelasan.
    expect(
      (
        await r.route(
          understood('kenapa rumah 2 lantai butuh pipa 1 inci?', { intent: 'explanation_request' }),
          false,
        )
      ).intent,
    ).toBe('REQUIREMENT_STATEMENT');
    expect(
      (
        await r.route(
          understood('kenapa rumah 2 lantai butuh pipa 1 inci?', { intent: 'explanation_request' }),
          true,
        )
      ).intent,
    ).toBe('EXPLANATION_REQUEST');
    expect(calls()).toBe(0);
    // Pesaing dan kebutuhan yang sudah ada: ke model. Pertanyaan "kenapa" yang TIDAK dikenali
    // contoh dan menyebut kebutuhan di pesan pertama memakai jalur cepat (dulu dipotong daftar
    // kata tanya di kode; kini kata tanya adalah contoh di data, bukan pola di kode).
    await r.route(understood('rumah 2 lantai pakai Rucika bagus nggak?', { intent: null }), false);
    await r.route(understood('rumah 2 lantai, 3 kamar mandi', { intent: null }), true);
    expect(calls()).toBe(2);
  });

  it('giliran terakhir diteruskan ke klasifikasi model', async () => {
    const seen: IntentInput[] = [];
    const ai = aiReturning({ intent: 'REQUIREMENT_STATEMENT', confidence: 0.9 });
    ai.classifyIntent = (input) => {
      seen.push(input);
      return Promise.resolve({ intent: 'REQUIREMENT_STATEMENT', confidence: 0.9 });
    };
    await new IntentRouter(ai).route(understood('yang mana?', { intent: null }), false, [
      { role: 'user', text: 'hai' },
    ]);
    expect(seen[0]?.message).toBe('yang mana?');
    expect(seen[0]?.recentTurns).toEqual([{ role: 'user', text: 'hai' }]);
  });
});

describe('IntentRouter — intent pasti dari pemahaman (tanpa model)', () => {
  const { ai, calls } = countingAi({ intent: 'OUT_OF_SCOPE', confidence: 0.5 });
  const r = new IntentRouter(ai);

  it('sapaan/sosial → OUT_OF_SCOPE; pesaing → COMPETITOR_QUESTION; produk → PRODUCT_LOOKUP', async () => {
    expect((await r.route(understood('hai', { intent: 'greeting' }), false)).intent).toBe(
      'OUT_OF_SCOPE',
    );
    expect((await r.route(understood('ok makasih', { intent: 'thanks' }), false)).intent).toBe(
      'OUT_OF_SCOPE',
    );
    expect(
      (await r.route(understood('Pralon vs Rucika?', { intent: 'competitor_question' }), false))
        .intent,
    ).toBe('COMPETITOR_QUESTION');
    expect(
      (await r.route(understood('apa itu PPR?', { intent: 'product_concept' }), false)).intent,
    ).toBe('PRODUCT_LOOKUP');
    // Pertanyaan produk yang menyebut pesaing adalah urusan Policy 1.
    expect(
      (
        await r.route(
          understood('ukuran pipa rucika ada apa aja?', { intent: 'product_spec' }),
          false,
        )
      ).intent,
    ).toBe('COMPETITOR_QUESTION');
    expect(calls()).toBe(0);
  });

  it('mutasi dan jawaban klarifikasi hanya bila kebutuhan sudah ada; sebelumnya = pernyataan kebutuhan', async () => {
    const mutation = understood('tambah satu kamar mandi', { intent: 'requirement_mutation' });
    expect((await r.route(mutation, true)).intent).toBe('REQUIREMENT_MUTATION');
    expect((await r.route(mutation, false)).intent).toBe('REQUIREMENT_STATEMENT');
    const answer = understood('dari pdam', { intent: 'clarification_answer' });
    expect((await r.route(answer, true)).intent).toBe('CLARIFICATION_ANSWER');
    expect((await r.route(answer, false)).intent).toBe('REQUIREMENT_STATEMENT');
    expect(calls()).toBe(0);
  });

  it('irigasi dan kasus teknis → REQUIREMENT_STATEMENT tanpa model', async () => {
    expect(
      (
        await r.route(
          understood('irigasi sawah 2 hektar', { intent: 'requirement_irrigation' }),
          false,
        )
      ).intent,
    ).toBe('REQUIREMENT_STATEMENT');
    expect(
      (
        await r.route(
          understood('drainase air hujan komplek 2 hektar', { intent: 'requirement_technical' }),
          false,
        )
      ).intent,
    ).toBe('REQUIREMENT_STATEMENT');
    expect(calls()).toBe(0);
  });
});

describe('IntentRouter', () => {
  it('REQUIREMENT_MUTATION mengekstrak dan memutasi state', async () => {
    const d = await router({ intent: 'REQUIREMENT_MUTATION', confidence: 0.9 }).route(
      understood('tambah 1 kamar mandi', { intent: null }),
      true,
    );
    expect(d.shouldExtract).toBe(true);
    expect(d.mutatesState).toBe(true);
  });

  it('EXPLANATION_REQUEST tidak mengekstrak dan tidak memutasi', async () => {
    const d = await router({ intent: 'EXPLANATION_REQUEST', confidence: 0.95 }).route(
      understood('kenapa ukuran ini?', { intent: null }),
      true,
    );
    expect(d.shouldExtract).toBe(false);
    expect(d.mutatesState).toBe(false);
  });

  it('PRODUCT_LOOKUP tidak mengekstrak kebutuhan (dijawab query MySQL)', async () => {
    const d = await router({ intent: 'PRODUCT_LOOKUP', confidence: 0.9 }).route(
      understood('ada ukuran 3/4 inch?', { intent: null }),
      true,
    );
    expect(d.shouldExtract).toBe(false);
    expect(d.mutatesState).toBe(false);
  });

  it('REQUIREMENT_STATEMENT mengekstrak tetapi tidak dihitung "mutasi" (pernyataan awal)', async () => {
    const d = await router({ intent: 'REQUIREMENT_STATEMENT', confidence: 0.8 }).route(
      understood('rumah 2 lantai', { intent: null }),
      false,
    );
    expect(d.shouldExtract).toBe(true);
    expect(d.mutatesState).toBe(false);
  });

  it('CLARIFICATION_ANSWER mengekstrak dan memutasi', async () => {
    const d = await router({ intent: 'CLARIFICATION_ANSWER', confidence: 0.85 }).route(
      understood('toren atap', { intent: null }),
      true,
    );
    expect(d.shouldExtract).toBe(true);
    expect(d.mutatesState).toBe(true);
  });

  it('keyakinan di bawah ambang → bertanya, bukan menebak', async () => {
    const low = INTENT_CONFIDENCE_THRESHOLD - 0.01;
    const d = await router({ intent: 'REQUIREMENT_MUTATION', confidence: low }).route(
      understood('mungkin tambah?', { intent: null }),
      true,
    );
    expect(d.intent).toBe('CLARIFICATION_NEEDED');
    expect(d.shouldExtract).toBe(false);
    expect(d.mutatesState).toBe(false);
  });

  it('model dibatasi waktunya; lewat batas atau keluaran rusak → bertanya balik, bukan giliran gagal (putaran 4, poin 3)', async () => {
    const seen: IntentInput[] = [];
    const ai = aiReturning({ intent: 'OUT_OF_SCOPE', confidence: 1 });
    ai.classifyIntent = (input) => {
      seen.push(input);
      return Promise.reject(
        new AiOutputInvalidError('intent_classification', 'melewati batas tunggu'),
      );
    };
    const d = await new IntentRouter(ai).route(understood('qwerty', { intent: null }), false);
    expect(seen[0]?.timeoutMs).toBeGreaterThan(0);
    expect(d.intent).toBe('CLARIFICATION_NEEDED');
    expect(d.shouldExtract).toBe(false);
  });
});

describe('IntentRouter — pertanyaan dimensi (P21-09)', () => {
  it('aspek tebal/berat dari contoh → PRODUCT_LOOKUP tanpa model, walau intent ragu', async () => {
    const { ai, calls } = countingAi({ intent: 'OUT_OF_SCOPE', confidence: 1 });
    const d = await new IntentRouter(ai).route(
      understood('pipa aw 1 1/4 tebalnya berapa?', { intent: null, productAspect: 'dimensions' }),
      false,
    );
    expect(d.intent).toBe('PRODUCT_LOOKUP');
    expect(calls()).toBe(0);
  });
});

/**
 * P28-02 — di produksi satu pertanyaan produk yang sepenuhnya jelas dijawab "Maaf, saya belum
 * menangkap maksudnya", semata karena model sedang padat (uji 67 pertanyaan pemilik, 2026-10-23).
 * Dua hal yang diperbaiki: ada bacaan cadangan, dan bila tidak ada pun jawabannya jujur.
 */
describe('IntentRouter — model tidak menjawab (P28-02)', () => {
  /** Model yang selalu kehabisan waktu. */
  function silentAi(): AiService {
    const ai = aiReturning({ intent: 'OUT_OF_SCOPE', confidence: 1 });
    ai.classifyIntent = () =>
      Promise.reject(new AiOutputInvalidError('intent_classification', 'melewati batas tunggu'));
    return ai;
  }

  const ranked = (label: string) => [{ label, score: 0.4, example: 'contoh' }];

  it('label teratas peringkat dipakai sebagai cadangan, bukan menyerah', async () => {
    const d = await new IntentRouter(silentAi()).route(
      understood('fitting elbow 90 derajat 3/4 inch', {
        intent: null,
        intentRanking: ranked('product_spec'),
      }),
      false,
    );
    expect(d.intent).toBe('PRODUCT_LOOKUP');
    expect(d.modelUnavailable).toBeUndefined();
  });

  it('cadangan tidak pernah menyentuh kebutuhan — bacaan lemah tidak boleh mengubah state', async () => {
    const d = await new IntentRouter(silentAi()).route(
      understood('yang itu aja deh', {
        intent: null,
        intentRanking: ranked('clarification_answer'),
      }),
      true,
    );
    expect(d.intent).toBe('CLARIFICATION_NEEDED');
    expect(d.mutatesState).toBe(false);
    expect(d.shouldExtract).toBe(false);
    expect(d.modelUnavailable).toBe(true);
  });

  it('tanpa peringkat sama sekali: ditandai model tidak tersedia, bukan "tidak paham"', async () => {
    const d = await new IntentRouter(silentAi()).route(
      understood('qwerty', { intent: null, intentRanking: [] }),
      false,
    );
    expect(d.intent).toBe('CLARIFICATION_NEEDED');
    expect(d.modelUnavailable).toBe(true);
  });

  it('model yang MENJAWAB dengan keyakinan rendah tetap ragu biasa, bukan model tidak tersedia', async () => {
    const d = await router({ intent: 'PRODUCT_LOOKUP', confidence: 0.2 }).route(
      understood('hmm', { intent: null, intentRanking: ranked('product_spec') }),
      false,
    );
    expect(d.intent).toBe('CLARIFICATION_NEEDED');
    expect(d.modelUnavailable).toBeUndefined();
  });
});

describe('pagar DI LUAR TOPIK atas label model (P30-06)', () => {
  const at = (label: string, score: number) => [{ label, score, example: 'contoh' }];
  const outOfScope: IntentClassification = { intent: 'OUT_OF_SCOPE', confidence: 1 };

  it('pertanyaan pipa yang dilabeli model di luar topik tetap dijawab', async () => {
    const d = await router(outOfScope).route(
      understood('apa itu thrust block dan kapan perlu dipasang?', {
        intent: null,
        intentRanking: at('knowledge_question', 0.57),
      }),
      false,
    );
    expect(d.intent).toBe('PRODUCT_LOOKUP');
  });

  it('peringkat yang memang menunjuk di luar topik tidak diganggu', async () => {
    const d = await router(outOfScope).route(
      understood('cuaca besok gimana?', {
        intent: null,
        intentRanking: at('out_of_scope', 0.7),
      }),
      false,
    );
    expect(d.intent).toBe('OUT_OF_SCOPE');
  });

  it('skor derau tidak dianggap petunjuk domain', async () => {
    const d = await router(outOfScope).route(
      understood('lagi makan apa?', {
        intent: null,
        intentRanking: at('knowledge_question', 0.42),
      }),
      false,
    );
    expect(d.intent).toBe('OUT_OF_SCOPE');
  });

  it('pertanyaan harga di luar pipa tidak ditarik ke jalur harga', async () => {
    const d = await router(outOfScope).route(
      understood('harga tiket pesawat ke jakarta berapa?', {
        intent: null,
        intentRanking: at('price_question', 0.62),
      }),
      false,
    );
    expect(d.intent).toBe('OUT_OF_SCOPE');
  });
});

describe('pertanyaan pengetahuan tak tercakup diputuskan tanpa model (P30-07)', () => {
  it('peringkat contoh yang menunjuk pertanyaan pipa sudah cukup: nol panggilan model', async () => {
    const { ai, calls } = countingAi({ intent: 'OUT_OF_SCOPE', confidence: 1 });
    const d = await new IntentRouter(ai).route(
      understood('apa itu thrust block dan kapan perlu dipasang?', {
        intent: null,
        intentRanking: [{ label: 'knowledge_question', score: 0.57, example: 'contoh' }],
      }),
      false,
    );
    expect(d.intent).toBe('PRODUCT_LOOKUP');
    expect(calls()).toBe(0);
  });

  it('pesan yang menyebut pesaing tetap diputuskan sebagai pertanyaan pesaing', async () => {
    const d = await router({ intent: 'OUT_OF_SCOPE', confidence: 1 }).route(
      understood('thrust block rucika gimana?', {
        intent: null,
        intentRanking: [{ label: 'knowledge_question', score: 0.8, example: 'contoh' }],
      }),
      false,
    );
    expect(d.intent).not.toBe('PRODUCT_LOOKUP');
  });

  it('ragu tetapi menyebut keluarga produknya sendiri: pencarian produk, nol panggilan model (P31-06)', async () => {
    const { ai, calls } = countingAi({ intent: 'OUT_OF_SCOPE', confidence: 1 });
    const d = await new IntentRouter(ai).route(
      understood('Gue butuh fitting elbow 90 derajat buat uPVC 3/4". Ada rekomendasi Pralon?', {
        intent: null,
        families: ['PVC AW'],
      }),
      false,
    );
    expect(d.intent).toBe('PRODUCT_LOOKUP');
    expect(calls()).toBe(0);
  });

  it('ragu, menyebut keluarga, tetapi juga membawa kebutuhan: tetap kebutuhan', async () => {
    const d = await router({ intent: 'OUT_OF_SCOPE', confidence: 1 }).route(
      understood('rumah 2 lantai mau pakai pvc aw', {
        intent: null,
        families: ['PVC AW'],
        mentionsRequirement: true,
      }),
      false,
    );
    expect(d.intent).toBe('REQUIREMENT_STATEMENT');
  });

  it('kebutuhan dengan angka tetap dihitung, bukan ditarik ke jalur pengetahuan', async () => {
    const { ai, calls } = countingAi({ intent: 'OUT_OF_SCOPE', confidence: 1 });
    const d = await new IntentRouter(ai).route(
      understood('sebaiknya pakai pipa apa buat rumah 2 lantai?', {
        intent: null,
        intentRanking: [{ label: 'advice_request', score: 0.7, example: 'contoh' }],
        mentionsRequirement: true,
      }),
      false,
    );
    expect(d.intent).toBe('REQUIREMENT_STATEMENT');
    expect(calls()).toBe(0);
  });
});

/**
 * FAQ MA-07 ("Pipa yg cocok buat proyek perumahan 50 unit?") jatuh ke jawaban pengetahuan setelah
 * satu contoh pertanyaan bentuk sistem ditambahkan: pesan yang menyatakan kasusnya sendiri dengan
 * angkanya adalah kebutuhan, bukan pelajaran umum.
 */
describe('pernyataan kasus bernilai menang atas topik pengetahuan', () => {
  it('"pipa yg cocok buat proyek perumahan 50 unit?" bukan jawaban pengetahuan', async () => {
    const { answersFromKnowledge } = await import('./intent-router.js');
    const { understood } = await import('../../understanding/testing/understood.js');
    const message = 'Pipa yg cocok buat proyek perumahan 50 unit?';
    expect(
      answersFromKnowledge(
        understood(message, {
          intent: 'system_layout_question',
          useCase: 'residential_cluster',
          mentionsRequirement: true,
          knowledgeTopics: ['sambungan rumah', 'pipa pembuangan', 'jumlah batang'],
        }),
      ),
    ).toBe(false);
  });
});

/**
 * P32-30 — pesan renovasi yang labelnya ragu. Produksi 2026-11-02: di percakapan "mau ganti pipa
 * rumah lama", pesan "pipa lamanya galvanis 1/2 inci" dijawab "Soal itu saya belum punya acuan
 * yang bisa saya pegang" dan diserahkan ke tim teknis — padahal ukuran pipa lama, bahannya, dan
 * jenis pekerjaannya sudah terbaca parser nilai.
 */
describe('nilai renovasi yang tersurat menang atas label yang ragu', () => {
  it('"pipa lamanya galvanis 1/2 inci" → pernyataan kebutuhan, bukan lookup produk', async () => {
    const d = await router({ intent: 'PRODUCT_LOOKUP', confidence: 0.8 }).route(
      understood('pipa lamanya galvanis 1/2 inci', { intent: null }),
      true,
    );
    expect(d.intent).toBe('REQUIREMENT_STATEMENT');
    expect(d.shouldExtract).toBe(true);
  });

  it('pertanyaan produk yang menyinggung pipa lama tetap pertanyaan produk', async () => {
    const d = await router({ intent: 'PRODUCT_LOOKUP', confidence: 0.8 }).route(
      understood('fitting buat nyambung pipa lama galvanis ke pvc apa?', {
        intent: 'product_spec',
        productAspect: 'compatible_fittings',
      }),
      true,
    );
    expect(d.intent).toBe('PRODUCT_LOOKUP');
  });
});

/**
 * Putaran keenam uji mandiri (2026-11-04) — tiga pagar presedensi yang ketahuan dari jawaban yang
 * salah arah di produksi.
 */
describe('presedensi putaran keenam', () => {
  it('"pipa pralon udah SNI belum?" → pertanyaan perusahaan, bukan topik standar pralon', async () => {
    const d = await router({ intent: 'PRODUCT_LOOKUP', confidence: 0.8 }).route(
      understood('pipa pralon udah SNI belum?', {
        intent: 'company_question',
        knowledgeTopics: ['standar pralon', 'conduit'],
      }),
      false,
    );
    expect(d.intent).toBe('COMPANY_QUESTION');
  });

  it('pertanyaan tekanan tanpa produk di kasus yang tercatat → pertanyaan kasus', async () => {
    const asked = understood('tekanan di lantai paling atas berapa bar?', {
      intent: 'knowledge_question',
      productAspect: 'pressure_class',
    });
    expect(
      (await router({ intent: 'PRODUCT_LOOKUP', confidence: 0.8 }).route(asked, true)).intent,
    ).toBe('EXPLANATION_REQUEST');
    // Tanpa kasus, pelajaran kelas tekanannya tetap jawaban yang pantas.
    expect(
      (await router({ intent: 'PRODUCT_LOOKUP', confidence: 0.8 }).route(asked, false)).intent,
    ).toBe('PRODUCT_LOOKUP');
  });

  it('"rumah 3 lantai perlu pompa dorong ngga?" → kebutuhan yang dihitung, bukan paragraf pompa', async () => {
    const d = await router({ intent: 'PRODUCT_LOOKUP', confidence: 0.8 }).route(
      understood('rumah 3 lantai perlu pompa dorong ngga?', {
        intent: 'explanation_request',
        knowledgeTopics: ['pompa'],
      }),
      false,
    );
    expect(d.intent).toBe('REQUIREMENT_STATEMENT');
    expect(d.shouldExtract).toBe(true);
  });

  it('"pralon ada pipa casing?" tidak membuka kasus sumur', async () => {
    const d = await router({ intent: 'PRODUCT_LOOKUP', confidence: 0.8 }).route(
      understood('pralon ada pipa casing sumur bor 50 meter?', {
        intent: 'product_range',
        knowledgeTopics: ['pipa casing'],
        useCase: 'well_distribution',
        mentionsRequirement: true,
      }),
      false,
    );
    expect(d.intent).toBe('PRODUCT_LOOKUP');
  });

  it('pertanyaan pompa tanpa satu nilai pun tetap dijawab dari pengetahuan', async () => {
    const d = await router({ intent: 'PRODUCT_LOOKUP', confidence: 0.8 }).route(
      understood('pompa boosternya perlu ngga?', {
        intent: 'explanation_request',
        knowledgeTopics: ['pompa'],
      }),
      true,
    );
    expect(d.intent).toBe('PRODUCT_LOOKUP');
  });
});

describe('IntentRouter — kata yang ditanyakan bukan nilai yang dinyatakan (probe v7, 2026-12-14)', () => {
  it('pertanyaan tentang pompa itu sendiri tidak membuka kasus dengan "sumber air: pompa"', async () => {
    const { ai, calls } = countingAi({ intent: 'REQUIREMENT_STATEMENT', confidence: 0.9 });
    const d = await new IntentRouter(ai).route(
      understood('pipa hisap pompa ukurannya sama dengan pipa keluarnya?', {
        intent: 'use_question',
        knowledgeTopics: ['pompa'],
      }),
      false,
    );
    expect(d.intent).toBe('PRODUCT_LOOKUP');
    expect(d.shouldExtract).toBe(false);
    expect(calls()).toBe(0);
  });

  it('sumber yang disebut bersama topik lain tetap nilai yang dinyatakan', async () => {
    const d = await router({ intent: 'PRODUCT_LOOKUP', confidence: 0.8 }).route(
      understood('airnya dari pompa, pipa pembuangannya pakai apa?', {
        intent: 'use_question',
        knowledgeTopics: ['pipa pembuangan'],
      }),
      false,
    );
    expect(d.intent).toBe('REQUIREMENT_STATEMENT');
  });

  // Probe v8 2026-12-23: keduanya dibalas "sudah saya catat: toren atap" berikut formulir.
  it('toren yang ditanya cukup-tidaknya, dan air lemah di bawah toren, adalah pertanyaan', async () => {
    const { ai, calls } = countingAi({ intent: 'REQUIREMENT_STATEMENT', confidence: 0.9 });
    const tank = await new IntentRouter(ai).route(
      understood('toren 1000 liter cukup ngga buat rumah 6 orang?', {
        intent: 'explanation_request',
        knowledgeTopics: ['ukuran toren'],
      }),
      false,
    );
    expect(tank.intent).toBe('PRODUCT_LOOKUP');
    const weak = await new IntentRouter(ai).route(
      understood('air di lantai 2 kecil banget padahal toren di atap, kenapa ya?', {
        intent: 'knowledge_question',
        knowledgeTopics: ['tekanan rendah'],
        useCase: 'residential_clean_water',
      }),
      false,
    );
    expect(weak.intent).toBe('PRODUCT_LOOKUP');
    expect(calls()).toBe(0);
  });

  // Audit live 2026-12-23 sore: jenis pertanyaannya ragu, topiknya jelas.
  it('topik alat sumber yang jelas menang walau jenis pertanyaannya ragu', async () => {
    const { ai, calls } = countingAi({ intent: 'REQUIREMENT_STATEMENT', confidence: 0.9 });
    const casing = await new IntentRouter(ai).route(
      understood('sumur bor 40 meter, pompa satelit, pipa casingnya pakai apa?', {
        intent: null,
        knowledgeTopics: ['pipa casing'],
        useCase: 'well_distribution',
      }),
      false,
    );
    expect(casing.intent).toBe('PRODUCT_LOOKUP');
    const weak = await new IntentRouter(ai).route(
      understood('shower lantai 3 kecil banget, toren di dak atas, kenapa ya?', {
        intent: null,
        knowledgeTopics: ['tekanan rendah'],
        useCase: 'residential_clean_water',
      }),
      false,
    );
    expect(weak.intent).toBe('PRODUCT_LOOKUP');
    expect(calls()).toBe(0);
  });

  it('pertanyaan toren di kasus yang sudah tercatat tetap lanjutan kasus', async () => {
    const d = await router({ intent: 'REQUIREMENT_STATEMENT', confidence: 0.9 }).route(
      understood('toren 1000 liter cukup ngga buat rumah 6 orang?', {
        intent: 'explanation_request',
        knowledgeTopics: ['ukuran toren'],
      }),
      true,
    );
    expect(d.intent).not.toBe('PRODUCT_LOOKUP');
  });

  it('pernyataan kebutuhan yang menyebut pompa tetap kebutuhan', async () => {
    const d = await router({ intent: 'PRODUCT_LOOKUP', confidence: 0.8 }).route(
      understood('airnya pakai pompa', {
        intent: 'requirement_building',
        knowledgeTopics: ['pompa'],
      }),
      false,
    );
    expect(d.intent).toBe('REQUIREMENT_STATEMENT');
  });

  it('"aw" adalah nama produk, bukan sapaan', async () => {
    const { ai, calls } = countingAi({ intent: 'OUT_OF_SCOPE', confidence: 0.9 });
    const d = await new IntentRouter(ai).route(understood('aw', { intent: 'greeting' }), false);
    expect(d.intent).toBe('PRODUCT_LOOKUP');
    expect(calls()).toBe(0);
    // Sapaan biasa tetap pembuka.
    const hello = await new IntentRouter(ai).route(
      understood('halo', { intent: 'greeting' }),
      false,
    );
    expect(hello.intent).toBe('OUT_OF_SCOPE');
  });

  it('ukuran pipa yang ditanyakan bukan angka proyek: pertanyaan aman-tidaknya dijawab, bukan dihitung', async () => {
    const d = await router({ intent: 'REQUIREMENT_STATEMENT', confidence: 0.9 }).route(
      understood('hidroponik pakai pipa pvc 3 inch aman ngga buat sayurnya?', {
        intent: 'use_question',
        knowledgeTopics: ['air minum'],
        useCase: 'hydroponic',
        mentionsRequirement: true,
      }),
      false,
    );
    expect(d.intent).toBe('PRODUCT_LOOKUP');
  });

  it('angka proyeknya sendiri tetap membuka kasus', async () => {
    const d = await router({ intent: 'PRODUCT_LOOKUP', confidence: 0.8 }).route(
      understood('hidroponik selada 6 talang panjang 4 meter pakai pipa 3 inci, aman?', {
        intent: 'use_question',
        knowledgeTopics: ['air minum'],
        useCase: 'hydroponic',
        mentionsRequirement: true,
      }),
      false,
    );
    expect(d.intent).toBe('REQUIREMENT_STATEMENT');
  });
});
