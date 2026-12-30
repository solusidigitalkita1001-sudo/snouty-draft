/**
 * Ruas pertanyaan produk. Yang dipaku:
 *   - KONSEP dijawab utuh dari pengetahuan umum — tanpa katalog, tanpa model;
 *   - katalog hanya PENDUKUNG jawaban konsep, dan hanya bila otoritatif (`pralon`);
 *   - katalog contoh tidak pernah bocor: tidak ada "CONTOH …", tidak ada klaim tentang Pralon;
 *   - katalog yang gagal dibaca tidak mengubah penjelasan teknik;
 *   - SPESIFIKASI dari katalog aktif lewat `ProductQuestionService`, kalimatnya membawa sumber;
 *   - "A dan B" → dua pencarian; produk `discontinued` tidak dihitung ada;
 *   - parse model gagal → bertanya produk mana, tidak melempar.
 *
 * Pemahaman pesan (P16-11) diberikan eksplisit lewat `understood()`: yang diuji adalah aturan
 * atas pemahaman itu, bukan pengenalan kalimatnya (itu diukur understanding.eval.spec.ts).
 */
import type { AssistantStreamEvent, CatalogVersionKind, Product } from '@snouty/shared-types';
import { describe, expect, it } from 'vitest';
import { simpleAnswerFor } from '../infrastructure/simple-answers.js';
import { AiOutputInvalidError } from '../../ai/domain/ai.errors.js';
import { CatalogUnavailableError } from '../../product-catalog/domain/catalog.errors.js';
import type { ProductAnswer } from '../../product-knowledge/domain/product-answer.js';
import { TEST_LEXICON, understood } from '../../understanding/testing/understood.js';
import type { MessageUnderstanding } from '../../understanding/application/message-understanding.js';
import { FITTING_VS_MATERIAL } from '../domain/subject.js';
import { mergeRequirement } from '../domain/context-merger.js';
import { emptyRequirementState } from '../domain/requirement-state.factory.js';
import { explain } from './pipe-knowledge.js';
import { PRODUCT_ANSWER_COPY } from './product-answer-text.js';
import {
  bestMatch,
  runProductQuestion,
  type ProductQuestionInput,
} from './product-question-pipeline.js';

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
const SAMPLE_AW: Product = { ...AW, sku: 'DEV-AW', name: 'CONTOH Pipa PVC AW' };

function ai(parse: {
  productQuery: string | null;
  aspect: ProductAnswer['aspect'] | null;
  size?: string | null;
}) {
  return {
    parseProductQuestion: async () => ({ size: null, ...parse }),
  } as never;
}
const failingAi = {
  parseProductQuestion: async () => {
    throw new AiOutputInvalidError('product_question', 'rusak');
  },
} as never;

function catalog(byTerm: Record<string, Product[]>, kind: CatalogVersionKind = 'pralon') {
  return {
    async activeVersion() {
      return { id: 'V', label: 'v1', sourceDocument: 'dok', kind, status: 'active' } as never;
    },
    async listProducts({ q }: { q?: string }) {
      return { items: byTerm[q ?? ''] ?? [], nextCursor: null };
    },
    ...summaryOf(Object.values(byTerm).flat()),
  };
}

/** Ringkasan katalog (jumlah per keluarga, nama per keluarga) dari daftar produk uji. */
function summaryOf(items: readonly Product[]) {
  const unique = [...new Map(items.map((p) => [p.id, p])).values()];
  return {
    async familyCounts() {
      const counts = new Map<string, number>();
      for (const p of unique) counts.set(p.family, (counts.get(p.family) ?? 0) + 1);
      return [...counts.entries()].map(([family, count]) => ({ family, count }));
    },
    async productNamesInFamily(family: string) {
      return unique.filter((p) => p.family === family).map((p) => p.name);
    },
    async categoryCounts(family: string) {
      const counts = new Map<string, number>();
      for (const p of unique.filter((x) => x.family === family))
        counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
      return [...counts.entries()].map(([category, count]) => ({ category, count }));
    },
  };
}
const brokenCatalog = {
  async activeVersion(): Promise<never> {
    throw new CatalogUnavailableError();
  },
  async listProducts(): Promise<never> {
    throw new Error('tidak boleh sampai sini');
  },
  async familyCounts(): Promise<never> {
    throw new CatalogUnavailableError();
  },
  async productNamesInFamily(): Promise<never> {
    throw new CatalogUnavailableError();
  },
  async categoryCounts(): Promise<never> {
    throw new CatalogUnavailableError();
  },
};

const questions = (answer: ProductAnswer) => ({
  async answer() {
    return answer;
  },
});
const noQuestions = questions({} as never);

const text = (events: readonly AssistantStreamEvent[]) =>
  events
    .filter((e) => e.type === 'token')
    .map((e) => (e as { text: string }).text)
    .join('');
const cards = (events: readonly AssistantStreamEvent[]) =>
  events.filter((e) => e.type === 'card').map((e) => (e as { card: { kind: string } }).card);

type Labels = Parameters<typeof understood>[1];
/** Masukan ruas: pesan + pemahamannya (label eksplisit, keluarga produk dari kosakata asli). */
function input(
  message: string,
  labels: Labels = {},
  over: Partial<Omit<ProductQuestionInput, 'message' | 'understanding' | 'lexicon'>> = {},
): ProductQuestionInput {
  return {
    messageId: 'm',
    message,
    understanding: understood(message, labels) satisfies MessageUnderstanding,
    lexicon: TEST_LEXICON,
    ...over,
  };
}
const COMPARISON: Labels = { intent: 'product_comparison' };
const CONCEPT: Labels = { intent: 'product_concept' };
const SPEC = (productAspect: NonNullable<MessageUnderstanding['productAspect']>): Labels => ({
  intent: 'product_spec',
  productAspect,
});

describe('runProductQuestion — KONSEP', () => {
  it('"pipa buat air panas pake apa?" saat subjeknya HDPE vs PVC: dijawab topik air panas, bukan perbandingan ulang (live 2026-10-08)', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      brokenCatalog,
      noQuestions,
      input(
        'pipa buat air panas pake apa?',
        { intent: 'use_question', knowledgeTopics: ['air panas'] },
        {
          subject: {
            kind: 'product',
            entity: 'hdpe dan pvc',
            topic: 'comparison',
            depth: 'standard',
          },
        },
      ),
    );
    const out = text(events);
    expect(out).toMatch(/^Untuk air panas, bahan yang lazim adalah \*\*PPR\*\*/);
    expect(out).not.toContain('Singkatnya');
  });

  it('"apa bedanya fitting sama hdpe?" setelah PVC vs HDPE: subjek tidak ditarik masuk — komponen vs bahan, bukan PVC vs HDPE lagi (live 2026-10-08)', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      brokenCatalog,
      noQuestions,
      input(
        'apa bedanya fitting sama hdpe?',
        { ...COMPARISON, knowledgeTopics: ['fitting'] },
        {
          subject: {
            kind: 'product',
            entity: 'pvc dan hdpe',
            topic: 'comparison',
            depth: 'standard',
          },
        },
      ),
    );
    const out = text(events);
    expect(out).toContain('HDPE adalah bahan pipa, sedangkan fitting');
    expect(out).not.toContain('Singkatnya, **PVC');
  });

  it('"apa bedanya fitting sama hdpe?" adalah KONSEP walau model bilang compatible_fittings; produk pendukung = keluarga HDPE, bukan pipa kabel', async () => {
    const telkom: Product = {
      ...AW,
      id: 'T'.repeat(26),
      sku: '__export__.product_product_10197',
      name: 'Pipa HDPE Telkom 40/33 x 182 Meter Orange Garis Biru',
      family: 'PIPA TELKOM',
      category: 'PIPA KABEL',
    };
    const hdpe: Product = {
      ...AW,
      id: 'H'.repeat(26),
      sku: 'HDPE-63',
      name: 'Pipa HDPE PE100 63 mm',
      family: 'HDPE',
      category: 'PIPA AIR BERSIH · HDPE',
    };
    let asked = 0;
    const events = await runProductQuestion(
      ai({ productQuery: 'HDPE', aspect: 'compatible_fittings' }),
      catalog({ hdpe: [telkom, hdpe] }),
      {
        async answer() {
          asked += 1;
          throw new Error('aspek tidak boleh ditanyakan untuk pertanyaan konsep');
        },
      } as never,
      input('apa bedanya fitting sama hdpe ?', { ...COMPARISON, knowledgeTopics: ['fitting'] }),
    );
    const out = text(events);
    expect(asked).toBe(0);
    expect(out).toContain(
      'HDPE adalah bahan pipa, sedangkan fitting adalah komponen penyambungnya',
    );
    expect(out).toContain('Fitting adalah komponen penyambung pipa');
    expect(out).not.toContain('belum tercantum di katalog');
    const productCard = cards(events).find((c) => c.kind === 'product') as
      { kind: 'product'; products: readonly { name: string }[] } | undefined;
    expect(productCard?.products[0]?.name).toBe('Pipa HDPE PE100 63 mm');
  });

  it('"bedanya pipa HDPE sama fitting apaan?" bukan permintaan isi keluarga FITTING HDPE (produksi 2026-11-04)', async () => {
    const pipe: Product = {
      ...AW,
      id: 'H'.repeat(26),
      sku: 'HDPE-63',
      name: 'Pipa HDPE PE100 63 mm',
      family: 'HDPE',
      category: 'PIPA AIR BERSIH · HDPE',
    };
    const fitting: Product = {
      ...AW,
      id: 'F'.repeat(26),
      sku: 'FH-315',
      name: 'Tee (Segmented) PE 315 x 160 mm',
      family: 'FITTING HDPE',
      category: 'FITTING · TEE',
    };
    const events = await runProductQuestion(
      ai({ productQuery: 'HDPE', aspect: null }),
      catalog({ '': [pipe, fitting], hdpe: [pipe] }),
      noQuestions,
      input('bedanya pipa HDPE sama Fitting apaan ?', {
        ...COMPARISON,
        knowledgeTopics: ['fitting'],
      }),
    );
    const out = text(events);
    expect(out).toContain(
      'HDPE adalah bahan pipa, sedangkan fitting adalah komponen penyambungnya',
    );
    // Kata FITTING dan HDPE di satu kalimat sempat terbaca nama keluarga katalog, dan jawabannya
    // jumlah SKU per kategori keluarga itu.
    expect(out).not.toContain('SKU aktif');
    expect(out).not.toContain('kategori katalog');
  });

  it('"bedanya pipa pvc sama fitting pvc apa?": komponen vs bahan, bukan fakta "fungsi vs bahan" soal pipa drainase', async () => {
    const pipe: Product = { ...AW, family: 'PVC AW', category: 'PIPA AIR BERSIH · PVC' };
    const fitting: Product = {
      ...AW,
      id: 'G'.repeat(26),
      sku: 'FP-4',
      name: 'Tee PVC 4"',
      family: 'FITTING PVC',
      category: 'FITTING · TEE',
    };
    const events = await runProductQuestion(
      ai({ productQuery: 'PVC', aspect: null }),
      catalog({ '': [pipe, fitting], pvc: [pipe] }),
      noQuestions,
      // Kedua topik ikut terbaca: yang menentukan jawabannya adalah konsep fitting.
      input('bedanya pipa pvc sama fitting pvc apa?', {
        ...COMPARISON,
        knowledgeTopics: ['fungsi vs bahan', 'fitting'],
      }),
    );
    const out = text(events);
    expect(out).toMatch(/adalah bahan pipa, sedangkan fitting adalah komponen penyambungnya/);
    expect(out).not.toContain('drainase');
    expect(out).not.toContain('SKU aktif');
  });

  it('"apa bedanya fitting pvc dan fitting hdpe?" tetap dijawab dari katalog: dua keluarga fitting', async () => {
    const fittingPvc: Product = {
      ...AW,
      id: 'G'.repeat(26),
      sku: 'FP-4',
      name: 'Tee PVC 4"',
      family: 'FITTING PVC',
      category: 'FITTING · TEE',
    };
    const fittingHdpe: Product = {
      ...AW,
      id: 'F'.repeat(26),
      sku: 'FH-315',
      name: 'Tee (Segmented) PE 315 x 160 mm',
      family: 'FITTING HDPE',
      category: 'FITTING · TEE',
    };
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      catalog({ '': [fittingPvc, fittingHdpe] }),
      noQuestions,
      input('apa bedanya fitting pvc dan fitting hdpe?', COMPARISON),
    );
    const out = text(events);
    expect(out).toContain('cara penyambungannya');
    expect(out).toContain('SKU aktif');
  });

  it('bestMatch: keluarga sama menang atas nama yang kebetulan memuat istilah; pipa menang atas fitting', () => {
    const fitting: Product = {
      ...AW,
      id: 'F'.repeat(26),
      name: 'Tee HDPE 63',
      family: 'FITTING HDPE',
      category: 'FITTING',
    };
    const pipe: Product = {
      ...AW,
      id: 'P'.repeat(26),
      name: 'Pipa HDPE PE100 63 mm',
      family: 'HDPE',
      category: 'PIPA HDPE',
    };
    const cable: Product = {
      ...AW,
      id: 'C'.repeat(26),
      name: 'Pipa HDPE Telkom',
      family: 'PIPA TELKOM',
      category: 'PIPA KABEL',
    };
    expect(bestMatch([cable, fitting, pipe], 'hdpe')?.id).toBe(pipe.id);
    expect(bestMatch([cable, fitting], 'hdpe')?.id).toBe(fitting.id);
    expect(bestMatch([], 'hdpe')).toBeUndefined();
    // Katalog Pralon sungguhan: pipa pelindung kabel Telkom dan pipa air PE 100 ada di keluarga
    // HDPE yang SAMA — pipa air yang mewakili istilah "HDPE".
    const telkomSameFamily: Product = {
      ...pipe,
      id: 'K'.repeat(26),
      name: 'Pipa HDPE Telkom 40/33 x 182 Meter Orange Garis Biru',
    };
    const pe100: Product = {
      ...pipe,
      id: 'E'.repeat(26),
      name: 'Pipa HDPE PE 100 PN-8 63 mm x 75 Meter',
    };
    expect(bestMatch([telkomSameFamily, pe100], 'hdpe')?.id).toBe(pe100.id);
  });

  it('"bikinin skema perbedaannya dalam bentuk table" setelah jawaban fitting vs HDPE → tabel dari jawaban terakhir, bukan "Produk mana"', async () => {
    const previous = explain({
      families: ['hdpe'],
      topics: ['fitting'],
      comparison: true,
      aboutMaterial: true,
    });
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      brokenCatalog,
      noQuestions,
      input(
        'bikinin skema perbedaan nya dalam bentuk table dong biar lebih enak dibaca',
        { intent: 'follow_up_reformat', format: 'table' },
        {
          recentTurns: [
            { role: 'user', text: 'apa bedanya fitting sama hdpe ?' },
            { role: 'assistant', text: previous },
          ],
          // Topik subjek yang disimpan productSubject setelah 'fitting vs HDPE'.
          subject: {
            kind: 'product',
            entity: 'hdpe',
            topic: FITTING_VS_MATERIAL,
            depth: 'standard',
          },
        },
      ),
    );
    const out = text(events);
    expect(out).toContain('| Aspek | **HDPE** | **Fitting** |');
    expect(out).toContain('| Apa itu | bahan pipa');
    expect(out).not.toContain('Produk mana');
    expect(cards(events)).toEqual([]);
  });

  it('"harganya berapa?" (harga nonaktif, OQ-03) → jawaban tetap + CTA, bukan "Produk mana"', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      brokenCatalog,
      noQuestions,
      input(
        'harganya berapa?',
        { intent: 'price_question' },
        {
          subject: {
            kind: 'product',
            entity: 'hdpe',
            topic: 'product_overview',
            depth: 'standard',
          },
        },
      ),
    );
    expect(text(events)).toContain('Soal harga, angkanya tidak saya pegang');
    expect(text(events)).not.toContain('Produk mana');
    expect(cards(events)).toEqual([{ kind: 'cta', action: 'CONTACT_SALES' }]);
  });

  it('"yang mana buat kamar mandi?" setelah PVC D vs AW → lanjutan subjek: kelas AW/D dijelaskan, bukan pembuka', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      brokenCatalog,
      noQuestions,
      input(
        'yang mana buat kamar mandi?',
        { intent: 'follow_up_choice' },
        {
          subject: {
            kind: 'product',
            entity: 'pvc d dan pvc aw',
            topic: 'comparison',
            depth: 'standard',
          },
        },
      ),
    );
    expect(text(events)).toContain('adalah kelas pipa PVC');
    expect(text(events)).not.toContain('Produk mana');
  });

  it('"apa bedanya pvc sama hdpe" dijawab utuh tanpa katalog dan tanpa model', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: 'pvc dan hdpe', aspect: null }),
      brokenCatalog,
      noQuestions,
      input('apa bedanya pvc sama hdpe?', COMPARISON),
    );
    const out = text(events);
    expect(out).toContain('PVC (uPVC) kaku dan dipasok batangan, sedangkan HDPE');
    expect(out).toContain('PVC (uPVC) disambung dengan lem');
    // Katalog gagal dibaca → tidak ada klaim tentang Pralon, hanya ajakan ke tim teknis.
    expect(out).not.toContain('tidak ada di katalog');
    expect(out).toContain('tim teknis Pralon bisa membantu');
    expect(cards(events)).toEqual([{ kind: 'cta', action: 'CONTACT_TECHNICAL' }]);
    expect(events.at(-1)?.type).toBe('message.end');
  });

  it('anti-ulang: penjelasan yang baru diberikan tidak diulang utuh untuk pertanyaan lain; pertanyaan yang sama boleh', async () => {
    const full = await runProductQuestion(
      ai({ productQuery: 'pvc dan hdpe', aspect: null }),
      brokenCatalog,
      noQuestions,
      input('apa bedanya pvc sama hdpe?', COMPARISON),
    );
    const previous = text(full);
    const turns = [
      { role: 'user' as const, text: 'apa bedanya pvc sama hdpe?' },
      { role: 'assistant' as const, text: previous },
    ];

    const other = await runProductQuestion(
      ai({ productQuery: 'pvc dan hdpe', aspect: null }),
      brokenCatalog,
      noQuestions,
      // Pertanyaan lain yang bukan harga — harga punya jawaban tetapnya sendiri (OQ-03).
      input('kalau pvc vs hdpe soal ketahanannya?', COMPARISON, { recentTurns: turns }),
    );
    expect(text(other)).toContain('Seperti tadi: PVC (uPVC) kaku');
    expect(text(other)).not.toContain('| Sambungan |');

    const again = await runProductQuestion(
      ai({ productQuery: 'pvc dan hdpe', aspect: null }),
      brokenCatalog,
      noQuestions,
      input('apa bedanya pvc sama hdpe?', COMPARISON, { recentTurns: turns }),
    );
    expect(text(again)).toContain('PVC (uPVC) disambung dengan lem');
  });

  it('katalog CONTOH tidak pernah bocor: tanpa "CONTOH …", tanpa "tidak ada di katalog Pralon"', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: 'pvc dan hdpe', aspect: null }),
      catalog({ pvc: [SAMPLE_AW] }, 'sample'),
      noQuestions,
      input('apa bedanya pvc sama hdpe?', COMPARISON),
    );
    const out = text(events);
    expect(out).toContain('PVC (uPVC) kaku dan dipasok batangan, sedangkan HDPE');
    expect(out).not.toContain('CONTOH');
    expect(out).not.toContain('tidak ada di katalog');
    expect(cards(events).map((c) => c.kind)).toEqual(['cta']);
  });

  it('katalog Pralon (otoritatif) menjadi pendukung: produk yang ada, yang tidak ada, kartu', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: 'pvc dan hdpe', aspect: null }),
      catalog({ pvc: [AW] }),
      noQuestions,
      input('apa bedanya pvc sama hdpe?', COMPARISON),
    );
    const out = text(events);
    expect(out).toContain('PVC (uPVC) kaku dan dipasok batangan, sedangkan HDPE');
    expect(out).toContain('HDPE tidak ada di katalog Pralon.');
    expect(out).toContain('Contoh produknya di katalog Pralon:');
    expect(out).toContain('Pipa PVC AW:');
    expect(cards(events).map((c) => c.kind)).toEqual(['product', 'cta']);
  });

  it('model merangkai di atas DATA (pengetahuan + katalog); yang tak disebut ditempel', async () => {
    const reply = {
      calls: [] as unknown[],
      async write(input: { facts?: string; systemPrompt?: string }) {
        this.calls.push(input);
        return {
          text: '| Aspek | **PVC** | **HDPE** |\n| --- | --- | --- |\n| Bentuk | kaku, dilem | lentur, dilas |\n| Pasokan | batangan | gulungan |\n| Pakai | bangunan | jalur tanam |',
          source: 'llm' as const,
        };
      },
    };
    const events = await runProductQuestion(
      ai({ productQuery: 'pvc dan hdpe', aspect: null }),
      catalog({ pvc: [AW] }),
      noQuestions,
      input('apa bedanya pvc sama hdpe?', COMPARISON),
      reply as never,
      'PROMPT-FAQ',
    );
    const out = text(events);
    expect(out).toContain('| Bentuk | kaku, dilem | lentur, dilas |');
    expect(out).toContain('Pipa PVC AW:'); // produk tak disebut → ikut
    expect(out).toContain('HDPE tidak ada di katalog'); // katalog tak disinggung → ikut
    const call = reply.calls[0] as { systemPrompt?: string; facts?: string };
    expect(call.systemPrompt).toBe('PROMPT-FAQ');
    expect(call.facts).toContain('PVC (uPVC) kaku dan dipasok batangan, sedangkan HDPE');
    expect(call.facts).toContain('HDPE tidak ada di katalog');
  });

  // Perbandingan biasa kini PROSA, jadi tabel hanya lahir saat pengguna memintanya. Di sanalah
  // pagar ini berlaku: tabel yang diminta tidak boleh diringkas model menjadi satu paragraf.
  it('model yang meringkas DATA bertabel menjadi satu paragraf ditolak → teks deterministik', async () => {
    const reply = {
      write: async () => ({
        text: 'Secara umum PVC kaku dan HDPE lentur; PVC untuk bangunan, HDPE untuk jalur tanam.',
        source: 'llm' as const,
      }),
    };
    const previous = explain({
      families: ['pvc', 'hdpe'],
      topics: [],
      comparison: true,
      aboutMaterial: true,
    });
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      catalog({}, 'sample'),
      noQuestions,
      input(
        'bikinin dalam bentuk table dong',
        { intent: 'follow_up_reformat', format: 'table' },
        {
          recentTurns: [
            { role: 'user', text: 'apa bedanya pvc sama hdpe?' },
            { role: 'assistant', text: previous },
          ],
        },
      ),
      reply as never,
      'PROMPT-FAQ',
    );
    const out = text(events);
    expect(out).toContain('| Bentuk |');
    expect(out).not.toContain('Secara umum PVC kaku dan HDPE lentur;');
  });

  const TABLE_REPLY =
    '| Aspek | **PVC** | **HDPE** |\n| --- | --- | --- |\n| Bentuk | kaku, dilem | lentur, dilas |\n| Pasokan | batangan | gulungan |\n| Pakai | bangunan | jalur tanam |\n\nDi katalog Pralon ada Pipa PVC AW; HDPE tidak ada di katalog.';

  it('yang sudah disebut model tidak diulang di bawahnya', async () => {
    const reply = {
      write: async () => ({
        text: TABLE_REPLY,
        source: 'llm' as const,
      }),
    };
    const events = await runProductQuestion(
      ai({ productQuery: 'pvc dan hdpe', aspect: null }),
      catalog({ pvc: [AW] }),
      noQuestions,
      input('apa bedanya pvc sama hdpe?', COMPARISON),
      reply as never,
      'PROMPT-FAQ',
    );
    expect(text(events)).toBe(TABLE_REPLY);
  });

  it('subjek produk tanpa entitas ("Pralon") tidak dicari ke katalog sebagai keluarga (P31-08)', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      catalog({ 'pvc aw': [AW] }),
      noQuestions,
      input(
        'ada yang lebih murah ga',
        { intent: 'follow_up_choice' },
        {
          subject: {
            kind: 'product',
            entity: 'Pralon',
            topic: 'product_overview',
            depth: 'standard',
          },
        },
      ),
    );
    expect(text(events)).not.toContain('Pralon tidak ada di katalog Pralon');
  });

  it('produk katalog tanpa deskripsi hanya muncul sebagai kartu, bukan prosa di bawah penjelasan', async () => {
    const undescribed: Product = {
      ...AW,
      sku: 'HDPE-20',
      name: 'Pipa HDPE PE 100 PN-12.5 20 mm x 270 Meter',
      family: 'HDPE',
      description: '',
      material: { provenance: 'VERIFIED', value: 'HDPE' },
    };
    const events = await runProductQuestion(
      ai({ productQuery: 'hdpe', aspect: null }),
      catalog({ hdpe: [undescribed] }),
      noQuestions,
      input('pipa HDPE itu cocok diterapin dimana?', CONCEPT),
    );
    // Penjelasannya berdiri sendiri; "Nama. Material HDPE." di bawahnya hanya mengulang kartunya.
    expect(text(events)).not.toContain('Contoh produknya di katalog Pralon');
    expect(text(events)).not.toContain('Material HDPE.');
    expect(cards(events).map((c) => c.kind)).toContain('product');
  });

  it('tanpa aspek dan tanpa bahan yang dikenali: ikhtisar produk Pralon bila ada — tidak bertanya balik', async () => {
    const found = await runProductQuestion(
      ai({ productQuery: 'pvc aw', aspect: null }),
      catalog({ 'pvc aw': [AW] }),
      noQuestions,
      input('apa itu pvc aw?', CONCEPT),
    );
    expect(text(found)).toContain('Pipa PVC AW: Pipa untuk air bersih');

    // Nama yang tidak dikenali kosakata maupun katalog: sejak P30-04 dikatakan apa adanya —
    // dulu dijawab catatan "katalog Pralon belum terpasang" untuk pertanyaan yang bukan tentang
    // katalog. Keduanya tidak bertanya balik, dan yang sekarang tidak menjanjikan apa pun.
    const unknown = await runProductQuestion(
      ai({ productQuery: 'xyz', aspect: null }),
      catalog({}, 'sample'),
      noQuestions,
      input('apa itu xyz?', CONCEPT),
    );
    expect(text(unknown)).not.toContain('Produk mana yang Anda maksud?');
    expect(text(unknown)).toBe(PRODUCT_ANSWER_COPY.noSourcedAnswer);
  });
});

describe('runProductQuestion — nada percakapan', () => {
  it('"HDPE di Pralon ok nggak?" → prosa dua arah + MENGAPA Pralon-nya belum bisa dijawab; penutup tidak diulang', async () => {
    const first = await runProductQuestion(
      ai({ productQuery: 'hdpe', aspect: null }),
      catalog({}, 'sample'),
      noQuestions,
      input('kalo pipa HDPE di Pralon gmn? ok ngga?', CONCEPT),
    );
    const out = text(first);
    expect(out).toMatch(/^HDPE lentur dan ulet/);
    expect(out).toContain('cocok untuk jalur panjang');
    expect(out).toContain('kurang cocok untuk');
    expect(out).toContain('katalog Pralon belum terpasang di sistem ini');
    expect(out).not.toContain('- Bentuk:');
    expect(cards(first)).toEqual([{ kind: 'cta', action: 'CONTACT_TECHNICAL' }]);

    const second = await runProductQuestion(
      ai({ productQuery: 'ppr', aspect: null }),
      catalog({}, 'sample'),
      noQuestions,
      input('kalau PPR di Pralon?', CONCEPT, {
        recentTurns: [
          { role: 'user', text: 'kalo pipa HDPE di Pralon gmn? ok ngga?' },
          { role: 'assistant', text: out },
        ],
      }),
    );
    expect(text(second)).not.toContain('katalog Pralon belum terpasang'); // sudah dibilang tadi
  });
});

describe('runProductQuestion — RAGAM produk ("produk Pralon yang terkenal apa?")', () => {
  it('katalog Pralon: SELURUH keluarga dengan jumlah sebenarnya; jenis per keluarga; tabel tanpa PVC vs HDPE', async () => {
    // Verifikasi 2026-10-09: ikhtisar dulu membaca 50 produk pertama — 8 dari 24 keluarga.
    const D = { ...AW, id: 'B'.repeat(26), sku: 'D', name: 'Pipa PVC D', family: 'PVC D' };
    const hdpe = (id: string, name: string) => ({ ...AW, id, sku: id, name, family: 'HDPE' });
    const items = [
      AW,
      D,
      hdpe('H'.repeat(26), 'Pipa HDPE PE 100 PN-8 160 mm x 9 Meter'),
      hdpe('I'.repeat(26), 'Pipa HDPE PE 100 PN-16 63 mm x 6 Meter'),
      hdpe('J'.repeat(26), 'Pipa HDPE Telkom 40/33 x 182 Meter Orange Garis Biru'),
      {
        ...AW,
        id: 'K'.repeat(26),
        sku: 'FH',
        name: 'Tee (Segmented) PE 315 x 160 mm',
        family: 'FITTING HDPE',
      },
    ];
    const full = { ...catalog({ '': items }) };

    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      full,
      noQuestions,
      input('gw mau nanya produk pralon itu yang terkenal apa sih?', { intent: 'product_range' }),
    );
    const out = text(events);
    expect(out).toContain(
      'Katalog Pralon yang aktif memuat 6 produk dalam 4 keluarga; tiap ukuran dan varian dihitung sendiri.',
    );
    expect(out).toContain('- **PVC** — 2 produk: AW, D');
    expect(out).toContain('- **HDPE** — 3 produk');
    expect(out).toContain('Fitting:\n\n- **FITTING HDPE** — 1 produk');

    // "HDPE di pralon jenisnya apa aja?" — jenis dari nama produk, dengan PN dan jumlahnya.
    const types = await runProductQuestion(
      ai({ productQuery: 'hdpe', aspect: null }),
      full,
      noQuestions,
      // Aspek "ukuran" ikut terbaca dari kata "jenis" (produksi 2026-10-09) — ragam tetap menang.
      input('HDPE di pralon jenis nya apa aja ?', {
        intent: 'product_range',
        productAspect: 'sizes',
      }),
    );
    const typesText = text(types);
    expect(typesText).toContain('keluarga HDPE ada 3 produk, terbagi dalam jenis berikut:');
    expect(typesText).toContain('- **Pipa HDPE PE 100** — PN-8 sampai PN-16, 2 produk');
    expect(typesText).toContain('- **Pipa HDPE Telkom** — 1 produk');
    expect(typesText).toContain('FITTING HDPE ada 1 produk, di antaranya Tee (Segmented) PE.');

    // "boleh" atas tawaran rincian ukuran: ukuran per jenis, bukan penjelasan bahan HDPE
    // (laporan pemilik 2026-10-09). "yang telkom" lalu memilih satu jenis.
    const subject = {
      kind: 'product',
      entity: 'hdpe',
      topic: 'product_overview',
      depth: 'standard',
    } as const;
    const boleh = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      full,
      noQuestions,
      input(
        'boleh',
        { intent: 'follow_up_continue' },
        {
          subject,
          recentTurns: [{ role: 'assistant', text: typesText }],
        },
      ),
    );
    const bolehText = text(boleh);
    expect(bolehText).toContain('Ukuran per jenis di katalog Pralon:');
    expect(bolehText).toContain('- **Pipa HDPE PE 100** — 63 mm dan 160 mm');
    expect(bolehText).not.toContain('lentur dan ulet');

    const telkom = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      full,
      noQuestions,
      input(
        'yang telkom',
        { intent: 'follow_up_choice' },
        {
          subject,
          recentTurns: [{ role: 'assistant', text: bolehText }],
        },
      ),
    );
    expect(text(telkom)).toContain(
      'Pipa HDPE Telkom di katalog Pralon tersedia dalam 1 ukuran:\n\n40/33',
    );

    // "tampilin semua" setelah ringkasan rentang: semua ukuran tiap jenis, bukan ringkasan yang
    // sama lagi (laporan pemilik 2026-10-09).
    const all = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      full,
      noQuestions,
      input(
        'tampilin semua',
        { intent: 'follow_up_more' },
        { subject, recentTurns: [{ role: 'assistant', text: bolehText }] },
      ),
    );
    const allText = text(all);
    expect(allText).toContain('Semua ukuran per jenis di katalog Pralon:');
    expect(allText).toContain('**Pipa HDPE PE 100** (2 ukuran)\n63 mm, 160 mm');
    expect(allText).not.toContain('Ukuran per jenis di katalog Pralon:');

    // "bikinin dalam bentuk table dong" setelah ikhtisar: tabel RAGAM, bukan PVC vs HDPE
    // (laporan pemilik 2026-10-08 — ikhtisar menyebut HDPE dan PVC).
    const table = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      full,
      noQuestions,
      input(
        'bikinin dalam bentuk table dong',
        { intent: 'follow_up_reformat', format: 'table' },
        { recentTurns: [{ role: 'assistant', text: out }] },
      ),
    );
    const tableText = text(table);
    expect(tableText).toContain('| Keluarga | Jumlah produk |');
    expect(tableText).toContain('| HDPE | 3 |');
    expect(tableText).not.toContain('Aspek');
    expect(cards(table)).toEqual([]);

    // "boleh" atas ikhtisar: tanyakan keluarganya (nama dari katalog), bukan ajakan umum; lalu
    // "pvc" memilih keluarga itu (laporan pemilik 2026-10-09).
    const accept = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      full,
      noQuestions,
      input(
        'boleh',
        { intent: 'follow_up_continue' },
        { recentTurns: [{ role: 'assistant', text: out }] },
      ),
    );
    const choice = text(accept);
    expect(choice).toMatch(/^Siap\. Mau saya jelaskan yang mana: PVC, HDPE, dan fitting\?/);
    expect(choice).not.toContain('Boleh, tanyakan saja');

    const pvc = await runProductQuestion(
      ai({ productQuery: 'pvc', aspect: null }),
      full,
      noQuestions,
      input(
        'pvc',
        { intent: 'product_concept' },
        { recentTurns: [{ role: 'assistant', text: choice }] },
      ),
    );
    expect(text(pvc)).toContain('**PVC AW**');
  });

  it('katalog contoh: jujur katalog belum terpasang + ragam bahan umum, tanpa "CONTOH"', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      {
        ...catalog({}, 'sample'),
        listProducts: async () => ({ items: [SAMPLE_AW], nextCursor: null }),
      },
      noQuestions,
      input('produk pralon apa aja?', { intent: 'product_range' }),
    );
    const out = text(events);
    expect(out).toContain('Katalog produk Pralon belum terpasang');
    expect(out).toContain('- **PVC (uPVC)**');
    expect(out).not.toContain('CONTOH');
    expect(cards(events)).toEqual([{ kind: 'cta', action: 'CONTACT_TECHNICAL' }]);
  });
});

describe('runProductQuestion — SPESIFIKASI', () => {
  const STANDARD: ProductAnswer = {
    kind: 'value',
    productId: AW.id,
    aspect: 'standard',
    provenance: 'VERIFIED',
    value: 'SNI 06-0084',
    sourceDocument: 'Katalog 2026',
    sourcePage: 14,
  };

  it('jawaban dari product-knowledge, kalimatnya membawa sumber, tidak pernah lewat model', async () => {
    const reply = {
      write: async () => {
        throw new Error('tidak boleh dipanggil');
      },
    };
    const events = await runProductQuestion(
      ai({ productQuery: 'pvc aw', aspect: 'standard' }),
      catalog({ 'pvc aw': [AW] }),
      questions(STANDARD),
      input('standar pvc aw apa?', SPEC('standard')),
      reply as never,
      'PROMPT-FAQ',
    );
    expect(text(events)).toBe('Standar Pipa PVC AW: SNI 06-0084. Sumber: katalog produk Pralon.');
    expect(cards(events).map((c) => c.kind)).toEqual(['product']);
  });

  it('produk yang tidak ada: klaim "tidak ada di katalog Pralon" hanya atas katalog otoritatif', async () => {
    const pralon = await runProductQuestion(
      ai({ productQuery: 'hdpe', aspect: 'sizes' }),
      catalog({}),
      noQuestions,
      input('ukuran hdpe apa saja?', SPEC('sizes')),
    );
    expect(text(pralon)).toContain('HDPE tidak ada di katalog Pralon.');

    const sample = await runProductQuestion(
      ai({ productQuery: 'hdpe', aspect: 'sizes' }),
      catalog({}, 'sample'),
      noQuestions,
      input('ukuran hdpe apa saja?', SPEC('sizes')),
    );
    expect(text(sample)).toContain('"HDPE" belum ada di data katalog yang terpasang');
    expect(text(sample)).not.toContain('tidak ada di katalog Pralon');
    expect(cards(sample)).toEqual([{ kind: 'cta', action: 'CONTACT_TECHNICAL' }]);
  });

  it('katalog tidak terjangkau → jujur, retry disarankan, tidak melempar', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: 'pvc aw', aspect: 'sizes' }),
      brokenCatalog,
      noQuestions,
      input('ukuran pvc aw?', SPEC('sizes')),
    );
    expect(text(events)).toContain('Katalog Pralon sedang tidak terjangkau');
    expect(events.at(-1)?.type).toBe('message.end');
  });

  it('"A dan B" dengan B tidak ada: B dikatakan tidak ada, A tetap dijawab; discontinued = tidak ada', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: 'pvc aw dan pvc d', aspect: 'standard' }),
      catalog({ 'pvc aw': [AW], 'pvc d': [{ ...AW, id: 'B'.repeat(26), status: 'discontinued' }] }),
      questions(STANDARD),
      input('standar pvc aw dan pvc d?', SPEC('standard')),
    );
    const out = text(events);
    expect(out).toContain('PVC D tidak ada di katalog Pralon.');
    expect(out).toContain('Standar Pipa PVC AW: SNI 06-0084.');
    expect(cards(events).map((c) => c.kind)).toEqual(['cta', 'product']);
  });

  it('data belum cukup → kalimatnya mengakui, plus tawaran tim teknis', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: 'pvc aw', aspect: 'pressure_class' }),
      catalog({ 'pvc aw': [AW] }),
      questions({
        kind: 'insufficientData',
        productId: AW.id,
        aspect: 'pressure_class',
        provenance: 'UNAVAILABLE',
        sourceDocument: 'Katalog 2026',
        sourcePage: 14,
      }),
      input('tekanan kerja pvc aw?', SPEC('pressure_class')),
    );
    expect(text(events)).toContain('belum tercantum di katalog');
    expect(cards(events).map((c) => c.kind)).toEqual(['cta', 'product']);
  });

  it('parse model gagal → dikatakan apa adanya, bukan ikhtisar katalog, tidak melempar', async () => {
    const events = await runProductQuestion(failingAi, catalog({}), noQuestions, input('???'));
    expect(text(events)).toBe(PRODUCT_ANSWER_COPY.noSourcedAnswer);
    expect(events.at(-1)?.type).toBe('message.end');
  });

  it('cairan di luar cakupan → tim teknis, bukan "maksudnya yang mana?" (uji 2026-12-30)', async () => {
    const message = 'pabrik tekstil mau buang limbah proses, pipa apa yang tahan?';
    const events = await runProductQuestion(
      failingAi,
      catalog({}),
      noQuestions,
      input(message, { intent: 'knowledge_question' }),
    );
    expect(text(events)).toContain('yang menghitung tim teknis Pralon');
    expect(cards(events)).toEqual([{ kind: 'cta', action: 'CONTACT_TECHNICAL' }]);
  });
});

describe('runProductQuestion — batas klaim (audit anti-halusinasi 2026-10-09)', () => {
  const hdpe = (n: number, name: string): Product => ({
    ...AW,
    id: `H${String(n).padStart(25, '0')}`,
    sku: `H${n}`,
    name,
    family: 'HDPE',
  });
  const HDPE = [
    hdpe(1, 'Pipa HDPE PE 100 PN-8 160 mm x 6 Meter'),
    hdpe(2, 'Pipa HDPE PE 100 PN-12,5 160 mm x 6 Meter'),
    hdpe(3, 'Pipa HDPE Telkom 40/33 x 182 Meter Orange'),
  ];

  it('"dasar pemilihan HDPE dibanding uPVC" yang terbaca sebagai pipa tanam: perbandingan umum dulu, katalog tanpa daftar kelas yang tidak ditanya', async () => {
    const message = 'Apa yang menjadi dasar pemilihan pipa HDPE dibanding uPVC?';
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      catalog({ hdpe: HDPE }),
      noQuestions,
      input(message, { ...COMPARISON, knowledgeTopics: ['pipa tanam'] }),
    );
    const out = text(events);
    expect(out).toContain('HDPE lentur dan bisa digulung, sedangkan PVC (uPVC)');
    expect(out).toContain('Di katalog Pralon yang aktif:');
    expect(out).toContain('**HDPE** — 3 produk');
    expect(out).not.toMatch(/PN-\d/);
  });

  it('kelas tekanan hanya dari nama yang menuliskannya, satu penulisan dan urut naik', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      catalog({ hdpe: [...HDPE, hdpe(4, 'Pipa HDPE PE 100 PN-12.5 200 mm x 6 Meter')] }),
      noQuestions,
      input('tekanan kerja pipa hdpe berapa?', { knowledgeTopics: ['tekanan kerja'] }),
    );
    expect(text(events)).toContain('kelas PN-8, PN-12.5');
    expect(text(events)).not.toContain('PN-12,5');
  });

  it('tes FAQ 2026-10-12: pertanyaan bukan perbandingan tidak dibuka blok perbandingan bahan; data yang belum ada → tombol tim teknis + log', async () => {
    const gaps: unknown[] = [];
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      catalog({ hdpe: HDPE }),
      noQuestions,
      {
        ...input('Apakah bisa pipa PVC dipakai untuk air panas pengganti PPR?', {
          intent: 'knowledge_question',
          knowledgeTopics: ['air panas'],
          families: ['pvc', 'ppr'],
        }),
        onGap: (gap) => gaps.push(gap),
      },
    );
    const out = text(events);
    expect(out.startsWith('Pipa PVC tidak dipakai untuk jalur air panas')).toBe(true);
    expect(out).not.toContain('Singkatnya');
    expect(cards(events)).toContainEqual({ kind: 'cta', action: 'CONTACT_TECHNICAL' });
    expect(gaps).toEqual([{ topic: 'air panas', gap: 'batas suhu operasi resmi' }]);
  });

  it('tes FAQ 2026-10-12 DE-01: nilai tekanan + dua bahan — kelas di atas tekanan, bukan blok perbandingan', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      catalog({ hdpe: [...HDPE, hdpe(6, 'Pipa HDPE PE 100 PN-16 110 mm x 6 Meter')] }),
      noQuestions,
      input('lebih baik HDPE atau uPVC untuk tekanan 8-12 bar?', {
        intent: 'advice_request',
        families: ['hdpe', 'pvc'],
      }),
    );
    const out = text(events);
    expect(out.startsWith('Untuk tekanan 8–12 bar')).toBe(true);
    expect(out).toContain('PN-12.5 (selisih 0,5 bar), PN-16 (selisih 4 bar)');
    expect(out).not.toContain('Singkatnya');
    expect(cards(events)).toContainEqual({ kind: 'cta', action: 'CONTACT_TECHNICAL' });
  });

  it('keluarga tanpa penanda kelas di nama: tidak ada kelas yang dikarang', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      catalog({ hdpe: [hdpe(5, 'Pipa HDPE Telkom 40/33 x 182 Meter Orange')] }),
      noQuestions,
      input('tekanan kerja pipa hdpe berapa?', { knowledgeTopics: ['tekanan kerja'] }),
    );
    const out = text(events);
    expect(out).toContain('**HDPE** — 1 produk');
    expect(out).not.toMatch(/kelas (PN|SDR)/);
  });
});

describe('runProductQuestion — DIMENSI (P21-08)', () => {
  it('"tebal pipa hdpe 110 sdr 17?" dijawab tabel standar Pralon, tanpa model dan tanpa katalog', async () => {
    const events = await runProductQuestion(
      failingAi,
      brokenCatalog,
      noQuestions,
      input('tebal pipa hdpe 110 sdr 17 berapa?', SPEC('dimensions')),
    );
    const out = text(events);
    expect(out).toContain('tebal dinding 6,6 mm');
    expect(out).toContain('PROD/STD/014');
  });
});

describe('runProductQuestion — dimensi didahulukan dari harga (QA smoke 2026-10-14)', () => {
  it('"tebal pipa d 3 inch berapa?" terbaca harga tetapi beraspek dimensi → tabel PROD/STD-04', async () => {
    const events = await runProductQuestion(
      failingAi,
      brokenCatalog,
      noQuestions,
      input('tebal pipa d 3 inch berapa?', {
        intent: 'price_question',
        productAspect: 'dimensions',
      }),
    );
    const out = text(events);
    expect(out).toContain('tebal dinding 1,5 mm');
    expect(out).not.toContain('Harga');
  });
});

describe('runProductQuestion — ukuran satu keluarga (QA smoke 2026-10-14)', () => {
  it('bahan tanpa kelas dan ukuran yang tidak dibuat: bilang tidak ada, bukan fitting sembarang', async () => {
    const events = await runProductQuestion(
      failingAi,
      catalog({ pvc: [] }),
      noQuestions,
      input('ada pipa pvc ukuran 7 inch?', { ...SPEC('size_availability'), families: ['pvc'] }),
    );
    expect(text(events)).toBe(
      'Pipa 7" tidak dibuat Pralon; ukuran itu tidak ada di tabel ukuran pipa Pralon. Ukuran terdekat 6" dan 8".',
    );
  });

  it('"pipa pvc aw ada ukuran apa saja?" → rentang ukuran keluarga, bukan ukuran satu produk teratas', async () => {
    const pipe = (id: string, size: string): Product => ({
      ...AW,
      id: id.padEnd(26, '0'),
      sku: id,
      name: `Pipa (TS End) Abu AW ${size} x 4 Meter`,
      sizes: [size],
    });
    const items = [pipe('A1', '1/2"'), pipe('A2', '3/4"'), pipe('A3', '4"')];
    const events = await runProductQuestion(
      failingAi,
      catalog({ 'pvc aw': [items[2]!], semua: items }),
      noQuestions,
      input('pipa pvc aw ada ukuran apa saja?', SPEC('sizes')),
    );
    const out = text(events);
    expect(out).toContain('1/2"');
    expect(out).toContain('4"');
  });
});

describe('runProductQuestion — pengetahuan umum pipa (P30-01)', () => {
  /** Penjawab pengetahuan umum palsu; mencatat apa yang ditanyakan padanya. */
  function general(answer: string | null) {
    return {
      asked: [] as string[],
      async answer({ message }: { message: string }) {
        this.asked.push(message);
        return answer;
      },
    };
  }
  /** Pemeta pertanyaan yang GAGAL bila dipanggil — jalur ini tidak boleh membayar model dua kali. */
  const mustNotParse = {
    parseProductQuestion: async () => {
      throw new Error('pemeta pertanyaan tidak boleh dipanggil untuk pengetahuan umum');
    },
  } as never;
  const KNOWLEDGE: Labels = { intent: 'knowledge_question' };

  it('pertanyaan tanpa topik dijawab pengetahuan umum — dan pemeta pertanyaan tidak dipanggil', async () => {
    const knowledge = general('Thrust block adalah blok beton penahan dorongan di belokan.');
    const events = await runProductQuestion(
      mustNotParse,
      catalog({}),
      noQuestions,
      input('apa itu thrust block?', KNOWLEDGE),
      null,
      null,
      knowledge,
    );
    expect(text(events)).toContain('Thrust block adalah blok beton');
    expect(knowledge.asked).toEqual(['apa itu thrust block?']);
    // Jawaban pengetahuan umum berdiri sendiri: tanpa ikhtisar katalog yang tidak ditanya.
    expect(text(events)).not.toContain('keluarga');
  });

  it('topik yang punya fakta bersumber tidak pernah menyentuh jalur ini', async () => {
    const knowledge = general('jawaban model');
    const events = await runProductQuestion(
      failingAi,
      catalog({}),
      noQuestions,
      input('pipa pvc buat air panas bisa?', {
        intent: 'knowledge_question',
        knowledgeTopics: ['air panas'],
      }),
      null,
      null,
      knowledge,
    );
    expect(knowledge.asked).toEqual([]);
    expect(text(events)).not.toContain('jawaban model');
  });

  it('perbandingan, ragam, dan konsep bahan yang dikenali tetap dijawab kode', async () => {
    for (const labels of [COMPARISON, CONCEPT, { intent: 'product_range' } as Labels]) {
      const knowledge = general('jawaban model');
      await runProductQuestion(
        failingAi,
        catalog({ 'pvc aw': [AW] }),
        noQuestions,
        input('pvc dibanding hdpe gimana?', labels),
        null,
        null,
        knowledge,
      );
      expect(knowledge.asked).toEqual([]);
    }
  });

  it('lanjutan atas subjek tidak dijawab pengetahuan umum', async () => {
    const knowledge = general('jawaban model');
    await runProductQuestion(
      failingAi,
      catalog({ 'pvc aw': [AW] }),
      noQuestions,
      input(
        'lebih detail dong',
        { intent: 'follow_up_more' },
        {
          subject: {
            kind: 'product',
            entity: 'pvc aw',
            topic: 'product_overview',
            depth: 'standard',
          },
        },
      ),
      null,
      null,
      knowledge,
    );
    expect(knowledge.asked).toEqual([]);
  });

  it('jawaban yang tidak lolos pagar (atau model mati) dikatakan apa adanya, bukan ikhtisar katalog', async () => {
    const events = await runProductQuestion(
      mustNotParse,
      catalog({ 'pvc aw': [AW] }),
      noQuestions,
      input('apa itu thrust block?', KNOWLEDGE),
      null,
      null,
      general(null),
    );
    expect(text(events)).toBe(PRODUCT_ANSWER_COPY.noSourcedAnswer);
    expect(cards(events)).toEqual([{ kind: 'cta', action: 'CONTACT_TECHNICAL' }]);
  });

  it('tanpa penjawab yang dikonfigurasi pun, pertanyaannya tidak dijawab ikhtisar katalog', async () => {
    const events = await runProductQuestion(
      mustNotParse,
      catalog({ 'pvc aw': [AW] }),
      noQuestions,
      input('jarak klem pipa pvc tegak sebaiknya berapa?', { intent: 'product_spec' }),
    );
    const out = text(events);
    expect(out).toBe(PRODUCT_ANSWER_COPY.noSourcedAnswer);
    expect(out).not.toContain('keluarga');
    expect(cards(events).some((c) => c.kind === 'product')).toBe(false);
  });

  // Produksi 2026-11-02: "4 inci" dijawab "belum punya acuan" — buntu untuk pesan yang jelas
  // kurang lengkap, bukan pesan yang tidak bisa dijawab.
  it('pesan yang isinya hanya ukuran ditanya balik jenis pipanya', async () => {
    const events = await runProductQuestion(
      mustNotParse,
      catalog({ 'pvc aw': [AW] }),
      noQuestions,
      input('4 inci', { intent: 'product_spec' }),
    );
    const out = text(events);
    expect(out).not.toBe(PRODUCT_ANSWER_COPY.noSourcedAnswer);
    expect(out).toMatch(/jenis pipa/i);
    expect(out).toContain('4"');
  });

  it('ragam produk tetap dijawab ikhtisar katalog', async () => {
    const events = await runProductQuestion(
      failingAi,
      catalog({ 'pvc aw': [AW] }),
      noQuestions,
      input('produk Pralon apa aja?', { intent: 'product_range' }),
      null,
      null,
      general('jawaban model'),
    );
    expect(text(events)).not.toBe(PRODUCT_ANSWER_COPY.noSourcedAnswer);
    expect(text(events)).toContain('PVC AW');
  });

  it('pertanyaan pengetahuan yang menyebut toren atau saluran tetap pengetahuan, bukan kebutuhan', async () => {
    const knowledge = general(
      'Aliran kecil walau tandon penuh biasanya soal ketinggian dan ukuran pipa.',
    );
    const events = await runProductQuestion(
      mustNotParse,
      catalog({}),
      noQuestions,
      input('kenapa air keran kecil padahal toren penuh?', KNOWLEDGE),
      null,
      null,
      knowledge,
    );
    expect(knowledge.asked).toEqual(['kenapa air keran kecil padahal toren penuh?']);
    expect(text(events)).toContain('Aliran kecil walau tandon penuh');
  });

  it('konsep bahan yang TIDAK dikenali kosakata dijawab pengetahuan umum', async () => {
    const knowledge = general('Thrust block adalah blok beton penahan dorongan.');
    await runProductQuestion(
      mustNotParse,
      catalog({}),
      noQuestions,
      input('apa itu thrust block?', CONCEPT),
      null,
      null,
      knowledge,
    );
    expect(knowledge.asked).toEqual(['apa itu thrust block?']);
  });

  it('intent di luar daftar izin tidak pernah masuk jalur ini', async () => {
    for (const intent of [
      'clarification_answer',
      'explanation_request',
      'system_layout_question',
    ] as const) {
      const knowledge = general('jawaban model');
      await runProductQuestion(
        ai({ productQuery: null, aspect: null }),
        catalog({}),
        noQuestions,
        input('yang tadi itu gimana?', { intent }),
        null,
        null,
        knowledge,
      );
      expect(knowledge.asked).toEqual([]);
    }
  });
});

describe('runProductQuestion — ukuran terkecil/terbesar dari katalog contoh (P31-01)', () => {
  const pipe = (id: string, size: string): Product => ({
    ...AW,
    id: id.padEnd(26, '0'),
    sku: id,
    name: `Pipa (TS End) Putih AW ${size} x 4 Meter`,
    sizes: [size],
  });
  const items = [pipe('A1', '1/2"'), pipe('A2', '2"'), pipe('A3', '4"')];

  it('"paling kecil" dijawab satu ukuran, bukan seluruh daftar — tanpa perencana', async () => {
    const events = await runProductQuestion(
      failingAi,
      catalog({ 'pvc aw': items, semua: items }),
      noQuestions,
      input('pvc aw paling kecil berapa?', { ...SPEC('sizes'), extreme: 'smallest' }),
    );
    const out = text(events);
    expect(out).toContain('1/2"');
    expect(out).not.toContain('4"');
  });

  it('"paling besar" dijawab ukuran terbesarnya', async () => {
    const events = await runProductQuestion(
      failingAi,
      catalog({ 'pvc aw': items, semua: items }),
      noQuestions,
      input('pvc aw paling besar berapa?', { ...SPEC('sizes'), extreme: 'largest' }),
    );
    const out = text(events);
    expect(out).toContain('4"');
    expect(out).not.toContain('1/2"');
  });

  it('"yang paling besar berapa?" tanpa menyebut keluarganya: ujung keluarga yang dibahas', async () => {
    const events = await runProductQuestion(
      failingAi,
      catalog({ 'pvc aw': items, semua: items }),
      noQuestions,
      input(
        'yang paling besar berapa?',
        { ...SPEC('sizes'), extreme: 'largest', families: [] },
        {
          subject: {
            kind: 'product',
            entity: 'pipa (ts end) putih aw 2" x 4 meter',
            topic: 'spec',
            depth: 'standard',
          },
        },
      ),
    );
    const out = text(events);
    expect(out).toContain('terbesar');
    expect(out).toContain('4"');
    // Bukan ukuran produk yang kebetulan menjadi subjek.
    expect(out).not.toContain('2" x 4 Meter: 2"');
  });

  it('tanpa penanda terkecil/terbesar, daftar ukurannya tetap utuh', async () => {
    const events = await runProductQuestion(
      failingAi,
      catalog({ 'pvc aw': items, semua: items }),
      noQuestions,
      input('pvc aw ada ukuran apa saja?', SPEC('sizes')),
    );
    const out = text(events);
    expect(out).toContain('1/2"');
    expect(out).toContain('4"');
  });
});

describe('topik yang baru saja dijawab (P31-17)', () => {
  /** Versi gampang pokok pompa: jawaban KEDUA untuk pokok yang sama (P42-26). */
  const SIMPLER = simpleAnswerFor(
    understood('pompa', { intent: 'explanation_request', knowledgeTopics: ['pompa'] }),
    'id',
  )!;

  it('pertanyaan kedua tentang pokok yang sama dijawab versi gampangnya', async () => {
    const ask = (message: string, recentTurns: { role: 'assistant'; text: string }[]) =>
      runProductQuestion(
        ai({ productQuery: null, aspect: null }),
        catalog({}),
        noQuestions,
        input(
          message,
          { intent: 'explanation_request', knowledgeTopics: ['pompa'] },
          { recentTurns },
        ),
      );
    const fact = text(await ask('pompanya apa', []));
    const again = await ask('kenapa harus pakai pompa transfer?', [
      { role: 'assistant', text: fact },
    ]);
    expect(text(again)).toBe(SIMPLER);
  });

  it('fakta yang sama tidak dikirim ulang kata demi kata', async () => {
    const first = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      catalog({}),
      noQuestions,
      input('pompanya apa', { intent: 'explanation_request', knowledgeTopics: ['pompa'] }),
    );
    const fact = text(first);
    expect(fact).toContain('Pompa bukan produk Pralon');

    const again = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      catalog({}),
      noQuestions,
      input(
        'kenapa harus pakai pompa transfer?',
        { intent: 'explanation_request', knowledgeTopics: ['pompa'] },
        {
          recentTurns: [
            { role: 'assistant', text: SIMPLER },
            { role: 'assistant', text: fact },
          ],
        },
      ),
    );
    // Tanpa kebutuhan yang tercatat, tawaran "angka dari lapangan" tidak punya tempat (P32-64).
    expect(text(again)).toBe(
      'Yang itu barusan saya jelaskan. Bagian mana yang masih kurang jelas?',
    );
  });

  it('di percakapan yang kebutuhannya tercatat, angka lapangan tetap ditawarkan', async () => {
    const first = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      catalog({}),
      noQuestions,
      input('pompanya apa', { intent: 'explanation_request', knowledgeTopics: ['pompa'] }),
    );
    const fact = text(first);
    const again = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      catalog({}),
      noQuestions,
      input(
        'kenapa harus pakai pompa transfer?',
        { intent: 'explanation_request', knowledgeTopics: ['pompa'] },
        {
          recentTurns: [
            { role: 'assistant', text: SIMPLER },
            { role: 'assistant', text: fact },
          ],
          state: mergeRequirement(
            emptyRequirementState('2026-01-01T00:00:00.000Z'),
            [{ path: 'building.floors', value: 2, source: 'user_stated' }],
            '2026-01-01T00:00:00.000Z',
          ).state,
        },
      ),
    );
    expect(text(again)).toContain('angka dari lapangan');
  });

  /**
   * Produksi 2026-11-05: pertanyaan pipa tertimbun diketik ulang kata demi kata dan dibalas
   * "Itu yang saya jelaskan di jawaban sebelumnya" — menolak menjawab untuk kedua kalinya,
   * lalu "Masih belum menjawab". Pagar ini milik dua pertanyaan BERBEDA.
   */
  it('pertanyaan yang diulang penanyanya mendapat jawabannya, bukan pertanyaan balik', async () => {
    const first = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      catalog({}),
      noQuestions,
      input('pompanya apa', { intent: 'explanation_request', knowledgeTopics: ['pompa'] }),
    );
    const fact = text(first);
    const again = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      catalog({}),
      noQuestions,
      input(
        'pompanya apa',
        { intent: 'explanation_request', knowledgeTopics: ['pompa'] },
        {
          recentTurns: [
            { role: 'user', text: 'pompanya apa' },
            { role: 'assistant', text: fact },
          ],
        },
      ),
    );
    expect(text(again)).toContain('Pompa bukan produk Pralon');
    expect(text(again)).not.toContain('barusan saya jelaskan');
  });
});

/**
 * Produksi 2026-11-05: "Apakah pipa Subduct bisa digunakan untuk mengaliri air" dijawab "belum
 * punya acuan yang bisa saya pegang" — padahal subduct produk Pralon sendiri, dan yang ditanya
 * justru kegunaannya.
 */
describe('subduct (P35-01)', () => {
  it('ditanya apakah bisa mengaliri air: dijawab saluran kabel, bukan "belum punya acuan"', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      catalog({}),
      noQuestions,
      input('Apakah pipa Subduct bisa digunakan untuk mengaliri air', {
        intent: 'use_question',
        knowledgeTopics: ['subduct'],
      }),
    );
    const out = text(events);
    expect(out).toContain('kabel');
    expect(out).toMatch(/AW|PE100/);
    expect(out).not.toContain('belum punya acuan');
  });
});

/**
 * Produksi 2026-11-05: pipa PN 16 tertimbun 2 m yang dilewati mobil 15 ton dijawab paragraf umum
 * umur pakai — timbunannya, yang justru ditanyakan, tidak disinggung sama sekali.
 */
describe('pipa tertimbun yang dilewati kendaraan (P35-02)', () => {
  it('dijawab timbunan dan apa yang menentukannya', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      catalog({}),
      noQuestions,
      input(
        'Kalau pipa pn 16 dia 315 mm, di timbun di tanah sedalam 2 meter, dan di lewati mobil dengan berat 15 ton apakah masih aman dan apakah mempengaruhi umur si pipa?',
        { knowledgeTopics: ['penimbunan'] },
      ),
    );
    const out = text(events);
    // Kedalaman yang DISEBUT pengguna dibandingkan dengan minimumnya, bukan paragraf umum saja.
    expect(out).toContain('Timbunan 2 m');
    expect(out).toContain('sudah di atas minimum 1 m');
    expect(out).toMatch(/pemadatan|pasir/i);
  });

  it('timbunan di bawah minimum dikatakan di bawah minimum', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      catalog({}),
      noQuestions,
      input('pipa ditimbun 0,5 meter di bawah jalan aman ngga?', {
        knowledgeTopics: ['penimbunan'],
      }),
    );
    expect(text(events)).toContain('masih di bawah minimum 1 m');
  });
});

/**
 * Produksi 2026-10-26: "air bekas cucian masuk ke mana" di rumah yang solusinya sudah dihitung
 * dijawab "belum punya acuan", padahal baris air bekas di solusinya menyebut tujuannya.
 */
describe('pertanyaan tanpa fakta pengetahuan pada kasus yang punya solusi (P31-50)', () => {
  it('dijawab dari jalur solusinya', async () => {
    const { runsReply } = await import('./solution-facts.js');
    const text = runsReply(
      {
        recommendation: {
          systemLines: [
            {
              role: 'branch',
              name: 'Pipa air bekas PVC D',
              size: '2½"',
              path: 'Floor drain, wastafel, dapur → saluran atau sumur resapan',
            },
          ],
        } as never,
        stale: false,
      },
      'id',
    );
    expect(text).toContain('sumur resapan');
  });
});

/** Pertanyaan tentang pembuangan tidak perlu membacakan jalur air bersih (P31-50). */
describe('jalur solusi yang dibacakan dipilih sesuai topiknya', () => {
  it('topik pembuangan → baris buangan saja', async () => {
    const { runsReply } = await import('./solution-facts.js');
    const solution = {
      recommendation: {
        systemLines: [
          { role: 'main', name: 'Pipa distribusi utama', size: '1¼"', path: 'Sumber → titik air' },
          {
            role: 'branch',
            name: 'Pipa air bekas PVC D',
            size: '2½"',
            path: 'Floor drain, wastafel → sumur resapan',
          },
        ],
      } as never,
      stale: false,
    };
    const text = runsReply(solution, 'id', true)!;
    expect(text).toContain('sumur resapan');
    expect(text).not.toContain('distribusi utama');
  });
});

/**
 * P32-27 — pertanyaan ukuran tanpa menyebut produk apa pun, atas solusi yang sudah dihitung.
 * Produksi 2026-11-02: "sekarang ukurannya jadi apa?" dijawab ikhtisar seluruh katalog Pralon
 * (7.664 produk dalam 24 keluarga) setelah 13,8 detik, padahal jalur solusinya sudah berisi
 * ukuran tiap pipanya.
 */
describe('runProductQuestion — ukuran milik solusi sendiri', () => {
  const solution = {
    recommendation: {
      systemLines: [
        {
          name: 'Pipa distribusi utama',
          path: 'Sumber → titik air tertinggi',
          size: '1¼"',
          reason: '',
          role: 'main',
          provenance: 'ASSUMED',
          traceIds: [],
        },
      ],
      bom: [],
    } as unknown as NonNullable<ProductQuestionInput['solution']>['recommendation'],
    stale: false,
  };

  it('dijawab jalur solusinya, bukan ikhtisar katalog', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: 'sizes' }),
      catalog({ 'pvc aw': [AW] }),
      noQuestions,
      input('sekarang ukurannya jadi apa?', SPEC('sizes'), { solution }),
    );
    const out = text(events);
    expect(out).toContain('pipa distribusi utama 1¼"');
    expect(out).not.toContain('keluarga');
  });

  it('solusi usang atau belum ada: ikhtisar katalog seperti sebelumnya', async () => {
    const stale = await runProductQuestion(
      ai({ productQuery: null, aspect: 'sizes' }),
      catalog({ 'pvc aw': [AW] }),
      noQuestions,
      input('sekarang ukurannya jadi apa?', SPEC('sizes'), {
        solution: { ...solution, stale: true },
      }),
    );
    expect(text(stale)).not.toContain('pipa distribusi utama');
  });

  it('keluarga yang disebut tetap dijawab dari katalog', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: 'pvc aw', aspect: 'sizes' }),
      catalog({ 'pvc aw': [AW] }),
      noQuestions,
      input('pipa pvc aw ukurannya apa aja?', SPEC('sizes'), { solution }),
    );
    expect(text(events)).not.toContain('pipa distribusi utama');
  });
});

/**
 * P32-37 — pertanyaan tekanan atas solusi sendiri sampai ke jalur pengetahuan dan dijawab seluruh
 * jalur solusinya. Produksi 2026-11-02: "tekanannya cukup ga buat shower lantai 3?" dibacakan
 * lima baris jalur, dan angka bar yang sudah dihitung tidak disebut sama sekali.
 */
describe('runProductQuestion — tekanan milik solusi sendiri', () => {
  const solution = {
    recommendation: {
      systemLines: [
        {
          name: 'Pipa distribusi utama',
          path: 'Sumber → titik air tertinggi',
          size: '1¼"',
          reason: '',
          role: 'main',
          provenance: 'ASSUMED',
          traceIds: [],
        },
        {
          name: 'Tekanan yang dibutuhkan di meteran PDAM',
          path: 'Sumber air',
          size: '2,01 bar',
          reason: 'Tinggi angkat total 20,54 m = beda tinggi 9 m + sisa tekanan di ujung 10,2 m.',
          role: 'fitting',
          provenance: 'ASSUMED',
          traceIds: [],
        },
      ],
      bom: [],
    } as unknown as NonNullable<ProductQuestionInput['solution']>['recommendation'],
    stale: false,
  };
  const KNOWLEDGE: Labels = { intent: 'knowledge_question' };

  it('dijawab baris tekanannya, bukan semua jalur', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      catalog({}),
      noQuestions,
      input('tekanannya cukup ga buat shower lantai 3?', KNOWLEDGE, { solution }),
    );
    const out = text(events);
    expect(out).toContain('2,01 bar');
    expect(out).not.toContain('distribusi utama');
  });

  it('pertanyaan lain atas solusi yang sama tetap dijawab jalurnya', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      catalog({}),
      noQuestions,
      input('air bekas cucian masuk ke mana?', KNOWLEDGE, { solution }),
    );
    expect(text(events)).toContain('distribusi utama');
  });
});

/**
 * P32-39 — "ukurannya ada apa aja?" / "what sizes do you have in that class?" sesudah dua kelas
 * dibicarakan. Produksi 2026-11-02: yang pertama dijawab ikhtisar seluruh katalog (7.664 produk
 * dalam 24 keluarga), yang kedua ukuran dua produk contoh yang kebetulan sama-sama 4".
 */
describe('runProductQuestion — ukuran kelas yang sedang dibicarakan', () => {
  const pipe = (family: string, label: string, id: string, size: string): Product => ({
    ...AW,
    family,
    id: id.padEnd(26, '0'),
    sku: id,
    name: `Pipa (TS End) ${label} ${size} x 4 Meter`,
    sizes: [size],
  });
  const items = [
    pipe('PVC AW', 'Abu AW', 'A1', '1/2"'),
    pipe('PVC AW', 'Abu AW', 'A2', '4"'),
    pipe('PVC D', 'Abu D', 'D1', '3"'),
    pipe('PVC D', 'Abu D', 'D2', '4"'),
  ];
  const subject = {
    kind: 'product',
    entity: 'pvc aw dan pvc d',
    topic: 'product_overview',
    depth: 'standard',
  } as const;

  it('ukuran tiap kelasnya dari katalog, bukan ukuran dua produk contoh', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: 'sizes' }),
      catalog({ semua: items }),
      noQuestions,
      input('what sizes do you have in that class?', SPEC('sizes'), { subject, locale: 'en' }),
    );
    const out = text(events);
    expect(out).toContain('1/2"');
    expect(out).toContain('3"');
    expect(out).not.toContain('x 4 Meter: 4"');
  });

  // P32-41: dan pemeta pertanyaan tidak dipanggil — di produksi 2026-11-02 ia 9,1 detik untuk
  // pertanyaan yang keluarganya sudah tersurat di pesan pengguna sendiri.
  it('subjeknya sudah berpindah ke kasus: kelasnya dari pesan pengguna sebelumnya', async () => {
    const events = await runProductQuestion(
      {
        parseProductQuestion: async () => {
          throw new Error('pemeta pertanyaan tidak boleh dipanggil');
        },
      } as never,
      catalog({ semua: items }),
      noQuestions,
      input('ukurannya ada apa aja?', SPEC('sizes'), {
        recentTurns: [
          { role: 'user', text: 'apa bedanya pvc aw sama pvc d?' },
          { role: 'assistant', text: 'PVC AW dindingnya lebih tebal.' },
          { role: 'user', text: 'yang mana buat saluran septic tank?' },
          { role: 'assistant', text: 'Oke, saluran gravitasi.' },
        ],
      }),
    );
    const out = text(events);
    expect(out).toContain('1/2"');
    expect(out).not.toContain('keluarga');
  });

  it('kelas yang disebut sendiri di pesannya tetap jalur katalog seperti sebelumnya', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: 'pvc aw', aspect: 'sizes' }),
      catalog({ 'pvc aw': items.slice(0, 2), semua: items }),
      noQuestions,
      input('pipa pvc aw ukurannya apa aja?', SPEC('sizes')),
    );
    const out = text(events);
    expect(out).toContain('1/2"');
    expect(out).not.toContain('3"');
  });
});

/**
 * P32-52 — pertanyaan tentang pipa yang SUDAH terpasang di kasus pengguna dijawab dari hitungannya.
 * Produksi 2026-11-02: "pipa lama saya masih bisa dipakai ngga?" di percakapan renovasi ruko
 * dijawab umur pakai pipa pada umumnya, lalu dilempar ke tim teknis.
 */
describe('runProductQuestion — PIPA LAMA', () => {
  const renovation = mergeRequirement(
    emptyRequirementState('2026-11-02T00:00:00.000Z'),
    [
      { path: 'building.type', value: 'light_commercial', source: 'user_stated' },
      { path: 'water.workType', value: 'extend', source: 'user_stated' },
      { path: 'water.existingMainSize', value: '3"', source: 'user_stated' },
    ],
    '2026-11-02T00:00:00.000Z',
  ).state;

  it('dijawab hasil pemeriksaan kapasitasnya, bukan umur pakai pipa', async () => {
    const events = await runProductQuestion(
      {
        parseProductQuestion: async () => {
          throw new Error('pemeta pertanyaan tidak boleh dipanggil');
        },
      } as never,
      brokenCatalog,
      noQuestions,
      input('pipa lama saya masih bisa dipakai ngga?', { knowledgeTopics: ['pipa lama cukup'] }, {
        state: renovation,
        solution: {
          recommendation: {
            systemLines: [],
            bom: [],
            existingPipe: {
              mode: 'extend',
              size: '3"',
              sufficient: true,
              requiredSize: '2"',
            },
          },
          stale: false,
        },
      } as never),
    );
    const out = text(events);
    expect(out).toContain('Pipa utama lama 3" cukup');
    expect(out).not.toContain('Umur pakai');
    expect(cards(events)).toEqual([]);
  });

  it('tanpa kebutuhan tercatat, jalur pengetahuan tetap seperti sebelumnya', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      brokenCatalog,
      noQuestions,
      input('pipa pvc awet berapa lama?', { knowledgeTopics: ['umur pakai'] }),
    );
    expect(text(events)).toContain('Umur pakai pipa');
  });
});

/**
 * P32-58 — topik yang jawabannya konsep di kode. Produksi 2026-11-02: "how do i join them?"
 * sesudah PVC AW dan PVC D dibandingkan memakai 26,8 detik lalu dijawab kalimat di luar topik,
 * padahal urutan menyambung TS End dengan solvent cement ada lengkap di konsep.
 */
describe('topik konsep tanpa fakta data (P32-58)', () => {
  it('aspek dari kalimat yang ragu tidak menanyakan jenis pipanya', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: 'application' }),
      brokenCatalog,
      noQuestions,
      input('ada aplikasi hp nya ga', { intent: null, productAspect: 'application' }),
    );
    expect(text(events)).not.toContain('berbeda per jenis pipa');
  });

  it('"how do i join them?" dijawab urutan menyambungnya, bukan katalog atau di luar topik', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      brokenCatalog,
      noQuestions,
      input(
        'how do i join them?',
        { knowledgeTopics: ['sambungan lem'] },
        {
          locale: 'en',
          subject: {
            kind: 'product',
            entity: 'pvc aw dan pvc d',
            topic: 'comparison',
            depth: 'standard',
          },
        },
      ),
    );
    const out = text(events);
    expect(out).toContain('Apply solvent cement');
    expect(out).toContain('Let it cure before pressurising');
    // Topiknya saja: tanpa ikhtisar bahan dan tanpa ikhtisar katalog.
    expect(out).not.toContain('products');
  });
});

/**
 * P32-63 — aspek produk tanpa produk apa pun. Produksi 2026-11-03: "nyambungnya gimana?" membawa
 * aspek jenis sambungan dan topik sambungan lem, lalu dijawab ikhtisar 7.664 produk dalam 24
 * keluarga — daftar isi katalog untuk pertanyaan cara memasang.
 */
describe('aspek tanpa produk tetapi bertopik (P32-63)', () => {
  it('"nyambungnya gimana?" dijawab cara menyambungnya, bukan ragam katalog', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      catalog({}),
      noQuestions,
      input('nyambungnya gimana?', {
        intent: 'system_layout_question',
        productAspect: 'joint_type',
        knowledgeTopics: ['sambungan lem'],
      }),
    );
    const out = text(events);
    expect(out).toContain('Oleskan solvent cement');
    expect(out).not.toContain('keluarga');
  });
});

// Produksi 2026-11-03: "what pressure class?" dan "and the length per stick?" di percakapan yang
// belum menyebut satu pun jenis pipa dijawab ikhtisar 7.664 produk, 23 dan 25 detik.
describe('runProductQuestion — aspek tanpa produk apa pun', () => {
  it('tanpa produk, keluarga, dan topik: satu pertanyaan balik, bukan daftar isi katalog', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: null }),
      brokenCatalog,
      noQuestions,
      input('kelas tekanannya apa?', SPEC('pressure_class')),
    );
    const out = text(events);
    expect(out).toBe(PRODUCT_ANSWER_COPY.aspectNeedsProduct('Kelas tekanan'));
  });

  it('keluarga yang disebut pengguna beberapa giliran lalu tetap dipakai', async () => {
    const events = await runProductQuestion(
      ai({ productQuery: null, aspect: 'pressure_class' }),
      brokenCatalog,
      noQuestions,
      input('kelas tekanannya apa?', SPEC('pressure_class'), {
        recentTurns: [{ role: 'user', text: 'pipa hdpe 110 mm ada?' }],
      }),
    );
    expect(text(events)).not.toBe(PRODUCT_ANSWER_COPY.aspectNeedsProduct('Kelas tekanan'));
  });
});
