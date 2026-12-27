/**
 * Jawaban pengetahuan dari DATA (daftar FAQ pemilik 2026-10-09): fakta bersumber per topik + data
 * katalog yang dihitung saat itu. Angka katalog berubah bila katalognya berubah — tidak ada
 * jawaban per pertanyaan.
 */
import { describe, expect, it, vi } from 'vitest';
import type { AiService } from '../../ai/domain/ai.port.js';
import { TEST_LEXICON, understood } from '../../understanding/testing/understood.js';
import { factTopics } from '../infrastructure/knowledge-facts.js';
import { answersFromKnowledge, asksSolutionQuantity } from './intent-router.js';
import {
  answerableTopics,
  knowledgeAnswer,
  statesRouteLength,
  type KnowledgeCatalog,
} from './knowledge-answer.js';

const NAMES: Record<string, string[]> = {
  'PVC AW': ['Pipa (TS End) Putih AW 1/2" x 4 Meter', 'Pipa (Bell End ) Abu AW 3 " x 5.8 Meter'],
  'PVC D': ['Pipa (Plain End) Abu D 1 1/2" x 4 Meter'],
  HDPE: [
    'Pipa HDPE PE 100 PN-8 160 mm x 9 Meter',
    'Pipa HDPE PE 100 PN-16 63 mm x 6 Meter',
    'Pipa HDPE Gas SDR-11 110 mm x 100 Meter Kuning',
  ],
  MDPE: ['Pipa MDPE SDR-11 110 mm x 100 Meter Kuning', 'Pipa MDPE SDR-11 20 mm x 100 Meter Kuning'],
  'FITTING PVC': ['Faucet Socket Abu Ts 1/2"', 'Faucet Socket Abu Ts 2"', 'Elbow Abu Ts 3"'],
  'PVC HIC': [
    'Pipa High Impact Conduit 20mm x 2.88 Meter',
    'Pipa High Impact Conduit 32mm x 2.88 Meter',
  ],
};
const catalog: KnowledgeCatalog = {
  familyCounts: async () =>
    Object.entries(NAMES).map(([family, n]) => ({ family, count: n.length })),
  productNamesInFamily: async (family) => NAMES[family] ?? [],
};

describe('knowledgeAnswer', () => {
  it('jumlah batang dihitung dari panjang jalur di pesan dan panjang batang katalog', async () => {
    const a = await knowledgeAnswer(
      ['jumlah batang'],
      'jalur 27 meter butuh berapa batang?',
      catalog,
      'id',
    );
    expect(a!.text).toContain(
      '**PVC AW** untuk 27 m: batang 4 m → 7 batang; batang 5,8 m → 5 batang',
    );
    expect(a!.text).toContain('**PVC D** untuk 27 m: batang 4 m → 7 batang');
  });

  it('pipa gas: fakta + produk gas di katalog (MDPE, HDPE gas saja)', async () => {
    const a = await knowledgeAnswer(['pipa gas'], 'pipa buat jalur gas rumah?', catalog, 'id');
    expect(a!.text).toContain('MDPE atau HDPE gas');
    // Dua keluarga → tabel berdampingan (pemilik 2026-10-20: "bisa disusun lebih rapi").
    expect(a!.text).toMatch(/\| \| \*\*(MDPE|HDPE)\*\* \| \*\*(MDPE|HDPE)\*\* \|/);
    expect(a!.text).toMatch(/\| Ukuran \| .*20 mm–110 mm/);
    expect(a!.text).not.toContain('produk ·');
  });

  it('tekanan kerja: tanpa angka per kelas PVC, kelas tekanan HDPE dari nama produk', async () => {
    const a = await knowledgeAnswer(
      ['tekanan kerja'],
      'tekanan kerja pipa aw berapa?',
      catalog,
      'id',
    );
    expect(a!.text).toContain('tim teknis Pralon bisa memberikan angkanya');
    expect(a!.text).toContain('Di katalog Pralon yang aktif:\n\n| | **HDPE** |');
    expect(a!.text).toContain('| Ukuran | 63 mm–160 mm |');
    expect(a!.text).toContain('| Kelas | PN-8, PN-16, SDR-11 |');
  });

  it('tekanan kerja untuk satu ukuran: kelas yang ada di ukuran itu (produksi 2026-11-04)', async () => {
    const a = await knowledgeAnswer(
      ['tekanan kerja'],
      'kelas tekanan buat 110 mm apa?',
      catalog,
      'id',
    );
    expect(a!.text).toContain('110 mm');
    // Kelas PN-8 ada di 63 mm, bukan di 110 mm: baris kelasnya ikut ukuran yang ditanya.
    expect(a!.text).not.toContain('PN-8');
  });

  it('conduit: fakta + HIC dengan panjang batang dari katalog', async () => {
    const a = await knowledgeAnswer(['conduit'], 'conduit itu apa?', catalog, 'id');
    expect(a!.text).toContain('bukan pipa air');
    expect(a!.text).toContain('panjang 2,88 m');
  });

  it('aplikasi: jenis produk HDPE dari nama produk katalog', async () => {
    const a = await knowledgeAnswer(['aplikasi'], 'hdpe dipakai buat apa saja?', catalog, 'id');
    expect(a!.text).toContain('**HDPE** — 3 produk · ukuran 63 mm–160 mm · jenis: ');
    expect(a!.text).toContain('Pipa HDPE Gas');
  });

  it('beda AW sama D: tabel kelas lalu katalog kedua kelas, tanpa kalimat pengisi (pemilik 2026-10-20)', async () => {
    const a = await knowledgeAnswer(
      ['kelas pvc'],
      'perbedaan pipa AW sama D apa ?',
      catalog,
      'id',
      ['pvc aw', 'pvc d'],
    );
    expect(a!.text).toMatch(/^PVC AW dan PVC D sama-sama uPVC; bedanya di tebal dinding/);
    // Sifat tiap kelas dalam prosa (P27-13, pemilik 2026-10-23: "terlalu text book"); yang tetap
    // tabel hanyalah data katalog, yang memang berkolom.
    expect(a!.text).toContain('**PVC AW** dindingnya lebih tebal');
    expect(a!.text).toContain('dipakai untuk air bersih bertekanan');
    expect(a!.text).toContain('dipakai untuk pembuangan dan ventilasi');
    expect(a!.text).not.toContain('| Aspek |');
    expect(a!.text).not.toMatch(/mahal|murah|harga/i);
    // Satu kelas saja tetap paragraf konsep.
    const one = await knowledgeAnswer(['kelas pvc'], 'pipa aw itu apa?', catalog, 'id', ['pvc aw']);
    expect(one!.text).toMatch(/^AW, D, dan C adalah kelas pipa PVC Pralon/);
    const en = await knowledgeAnswer(['kelas pvc'], 'difference between AW and D?', catalog, 'en', [
      'pvc aw',
      'pvc d',
    ]);
    expect(en!.text).toContain('**PVC AW** has the thicker wall');
    expect(en!.text).not.toContain('| Aspect |');
    // Ukuran dan panjang katalog jadi baris tabel yang sama, bukan daftar kedua.
    expect(a!.text).toContain('| Ukuran | 1/2"–3" | 1 1/2" |');
    expect(a!.text).toContain('| Panjang batang | 4 m, 5,8 m | 4 m |');
    expect(a!.text).not.toContain('Di katalog Pralon yang aktif');
    expect(a!.text).not.toMatch(/JIS|PIPPO|tercatat di katalog/);
  });

  it('PVC ke galvanis: lewat ulir, Faucet Socket dari katalog dengan namanya sendiri (audit 2026-10-20)', async () => {
    const a = await knowledgeAnswer(
      ['sambungan transisi'],
      'nyambungin pipa pvc ke pipa galvanis lama gimana?',
      catalog,
      'id',
      ['pvc', 'galvanis'],
    );
    expect(a!.text).toMatch(/^Pipa PVC tidak bisa dilem ke pipa galvanis/);
    expect(a!.text).toContain('- **Faucet Socket** — 2 produk · ukuran 1/2"–2"');
    expect(a!.text).not.toContain('FITTING PVC');
  });

  it('subjek percakapan hanya mempersempit katalog: "panjang per batangnya?" setelah HDPE', async () => {
    const a = await knowledgeAnswer(
      ['panjang batang'],
      'panjang per batangnya?',
      catalog,
      'id',
      [],
      ['hdpe'],
    );
    expect(a!.text).toContain('**HDPE**');
    expect(a!.text).not.toContain('PVC AW');
  });

  it('panjang yang banyak (batang dan gulungan HDPE) ditulis rentang, bukan 100 angka', async () => {
    const many: KnowledgeCatalog = {
      familyCounts: async () => [{ family: 'HDPE', count: 12 }],
      productNamesInFamily: async () =>
        [6, 9, 12, 50, 100, 150, 200, 250, 300, 350, 400].map(
          (m) => `Pipa HDPE PE 100 PN-10 63 mm x ${m} Meter`,
        ),
    };
    const a = await knowledgeAnswer(
      ['panjang batang'],
      'panjang per batangnya?',
      many,
      'id',
      [],
      ['hdpe'],
    );
    expect(a!.text).toContain('panjang 6–400 m');
    expect(a!.text).not.toContain('150 m');
  });

  it('lebih dari empat keluarga: keluarga jadi baris supaya muat di ponsel (uji sales 2026-10-20)', async () => {
    const families = ['PVC AW', 'PVC D', 'PVC C', 'PVC VP', 'PVC VU'];
    const wide: KnowledgeCatalog = {
      familyCounts: async () => families.map((family) => ({ family, count: 1 })),
      productNamesInFamily: async (family) => [`Pipa ${family.slice(4)} 1/2" x 4 Meter`],
    };
    const a = await knowledgeAnswer(['panjang batang'], 'panjang batang pipa berapa?', wide, 'id');
    expect(a!.text).toContain('| | Ukuran | Panjang batang |');
    expect(a!.text).toContain('| **PVC VU** | 1/2" | 4 m |');
  });

  it('hitung batang hanya dari panjang yang lazim, bukan potongan 1 m', async () => {
    const rods: KnowledgeCatalog = {
      familyCounts: async () => [{ family: 'PVC AW', count: 11 }],
      productNamesInFamily: async () => [
        'Pipa AW 1/2" x 1 Meter',
        ...Array.from({ length: 10 }, (_, i) => `Pipa AW ${i + 1}" x 4 Meter`),
      ],
    };
    const a = await knowledgeAnswer(
      ['jumlah batang'],
      'jalur 27 meter butuh berapa batang?',
      rods,
      'id',
    );
    expect(a!.text).toContain('batang 4 m → 7 batang');
    expect(a!.text).not.toContain('27 batang');
  });

  // Produksi 2026-11-02: "how many 4 metre lengths do i need?" dijawab "for 4 m: 4 m pipe → 1
  // pipes" — panjang batang yang disebut dipakai sebagai panjang jalur, dan jamaknya pun salah.
  it('panjang batang yang disebut bukan panjang jalur; jalurnya ditanyakan', async () => {
    const en = await knowledgeAnswer(
      ['jumlah batang'],
      'how many 4 metre lengths do i need?',
      catalog,
      'en',
    );
    expect(en!.text).toContain('How long is the route in metres?');
    expect(en!.text).not.toContain('1 pipes');
    const id = await knowledgeAnswer(
      ['jumlah batang'],
      'butuh berapa batang pipa 4 meter?',
      catalog,
      'id',
    );
    expect(id!.text).toContain('Jalurnya berapa meter?');
  });

  it('panjang batang bersama panjang jalur tetap dihitung, dan satu batang bukan "1 pipes"', async () => {
    const a = await knowledgeAnswer(
      ['jumlah batang'],
      'pipa 4 meter untuk jalur 30 meter butuh berapa?',
      catalog,
      'id',
    );
    expect(a!.text).toContain('**PVC AW** untuk 30 m: batang 4 m → 8 batang');
    const one = await knowledgeAnswer(
      ['jumlah batang'],
      'route is 3 m, how many pipes?',
      catalog,
      'en',
    );
    expect(one!.text).toContain('→ 1 pipe;');
  });

  it('topik tanpa fakta maupun konsep → null', async () => {
    expect(await knowledgeAnswer([], 'halo', catalog, 'id')).toBeNull();
  });

  it('bahasa Inggris memakai teks Inggris', async () => {
    const a = await knowledgeAnswer(['umur pakai'], 'how long does hdpe last?', catalog, 'en');
    expect(a!.text).toContain('official service-life figure');
  });
});

describe('answersFromKnowledge', () => {
  it('topik bersumber menang atas intent ragu; kebutuhan bangunan tetap kebutuhan kecuali hitung batang', () => {
    expect(factTopics().has('pipa gas')).toBe(true);
    expect(answersFromKnowledge(understood('pipa gas?', { knowledgeTopics: ['pipa gas'] }))).toBe(
      true,
    );
    expect(
      answersFromKnowledge(
        understood('rumah 2 lantai pakai air panas', {
          intent: 'requirement_building',
          knowledgeTopics: ['air panas'],
        }),
      ),
    ).toBe(false);
    expect(
      answersFromKnowledge(
        understood('27 meter butuh berapa batang', {
          intent: 'requirement_building',
          knowledgeTopics: ['jumlah batang'],
        }),
      ),
    ).toBe(true);
    // Topik yang jawabannya konsep di kode (penyimpanan, cara menyambung, istilah dimensi) ikut
    // lewat jalur pengetahuan sejak P32-58: dulu hanya fakta data yang dihitung, jadi sepuluh topik
    // yang punya jawaban tetap jatuh ke model ketika intent-nya ragu.
    expect(
      answersFromKnowledge(understood('pipa pvc disimpan', { knowledgeTopics: ['penyimpanan'] })),
    ).toBe(true);
  });

  /**
   * P32-58 — "how do i join them?" sesudah PVC AW dan PVC D dibandingkan: topiknya dikenali penuh
   * (sambungan lem 1,000) tetapi intent-nya ragu, dan karena topik itu tidak punya fakta di
   * `data/knowledge`, gilirannya jatuh ke model: 26,8 detik lalu kalimat di luar topik, padahal
   * urutan menyambung TS End ada lengkap di konsep (produksi 2026-11-02).
   */
  it('topik yang jawabannya konsep ikut dijawab dari pengetahuan walau intent ragu (P32-58)', async () => {
    const { CONCEPTS } = await import('./pipe-knowledge.js');
    const conceptOnly = CONCEPTS.map((c) => c.topic).filter((t) => !factTopics().has(t));
    expect(conceptOnly).toContain('sambungan lem');
    for (const topic of conceptOnly) {
      expect(answerableTopics().has(topic), topic).toBe(true);
      expect(
        answersFromKnowledge(understood('how do i join them?', { knowledgeTopics: [topic] })),
        topic,
      ).toBe(true);
    }
  });

  it('data pipa lama menang atas topik hitungan (P31-29)', () => {
    // Produksi 2026-10-26: di percakapan renovasi, pesan ini dijawab cara menghitung jumlah batang
    // dan ukuran pipa lama (3/4") serta jenis pekerjaannya (renovasi) hilang tanpa jejak.
    expect(
      answersFromKnowledge(
        understood('pipa lamanya 3/4 inci, panjangnya sekitar 40 meter', {
          intent: 'requirement_building',
          knowledgeTopics: ['jumlah batang', 'panjang batang'],
        }),
      ),
    ).toBe(false);
    // Pertanyaan hitungan yang hanya menyebut panjang jalurnya tetap pengetahuan.
    expect(
      answersFromKnowledge(
        understood('butuh berapa batang pipa 4 meter untuk jalur 30 meter?', {
          intent: 'requirement_building',
          knowledgeTopics: ['jumlah batang'],
        }),
      ),
    ).toBe(true);
  });
});

describe('nilai tekanan di pesan', () => {
  it('bahan + "8-12 bar" dijawab dari pengetahuan tekanan kerja; tanpa bahan tidak', () => {
    const msg = 'lebih baik pipa HDPE atau uPVC untuk tekanan 8-12 bar?';
    expect(
      answersFromKnowledge(
        understood(msg, { intent: 'advice_request', families: ['hdpe', 'pvc'] }),
      ),
    ).toBe(true);
    expect(
      answersFromKnowledge(
        understood('pompa saya 8 bar', { intent: 'advice_request', families: [] }),
      ),
    ).toBe(false);
  });
});

describe('tes FAQ sales 2026-10-12', () => {
  it('DE-07: subjek HDPE — fakta kegunaan uPVC tidak dipakai, kegunaan HDPE dari jenis katalog', async () => {
    const a = await knowledgeAnswer(
      ['aplikasi'],
      'selain air minum, kegunaan pipa hdpe apa?',
      catalog,
      'id',
      ['hdpe'],
    );
    expect(a!.text.startsWith('Selain air minum dan air bersih, pipa HDPE Pralon')).toBe(true);
    expect(a!.text).toContain('jalur gas');
    expect(a!.text).not.toContain('uPVC dipakai untuk');
  });

  it('pertanyaan kesetaraan ukuran: jawabannya di depan tabelnya (produksi 2026-11-04)', async () => {
    const a = await knowledgeAnswer(
      ['ukuran inci'],
      'pipa 160 mm itu sama dengan 6 inch ya?',
      catalog,
      'id',
    );
    expect(a!.text.startsWith('Tidak persis: pipa 6 inci berdiameter luar 165 mm')).toBe(true);
    // Tabel diameter luarnya tetap ikut sebagai dasarnya.
    expect(a!.text).toContain('Ukuran inci pada pipa PVC adalah ukuran nominal');
  });

  it('pesan menyebut Pralon: jawaban isi katalog dijawab lebih dulu (produksi 2026-11-04)', async () => {
    const asked = await knowledgeAnswer(
      ['air panas'],
      'pipa air panas buat water heater pralon ada?',
      catalog,
      'id',
      [],
      [],
      true,
    );
    expect(asked!.text.split('\n')[0]).toContain('tidak termasuk produk Pralon');
    // Pertanyaan pelajaran tetap dibuka bahannya, bukan katalognya.
    const learned = await knowledgeAnswer(
      ['air panas'],
      'air panas pakai pipa apa?',
      catalog,
      'id',
    );
    expect(learned!.text.split('\n')[0]).toContain('PPR');
    // Topik yang faktanya bukan jawaban isi katalog tidak ikut berubah urutan.
    const dimensions = await knowledgeAnswer(
      ['istilah dimensi'],
      'od dan id pipa pralon itu apa?',
      catalog,
      'id',
      [],
      [],
      true,
    );
    expect(dimensions!.text.split('\n')[0]).not.toContain('tidak termasuk produk Pralon');
  });

  it('nama produk yang tidak ada di katalog: dikatakan tidak ada, lalu jalur sumurnya ditawarkan (pemilik 2026-11-04)', async () => {
    const a = await knowledgeAnswer(['pipa casing'], 'pralon ada pipa casing?', catalog, 'id', []);
    expect(a!.text).toContain('tidak ada produk yang bernama pipa casing');
    expect(a!.text).toContain('pipa dari pompa ke tandon');
    // Tidak pernah menyebut pipa Pralon mana yang jadi casing — itu belum ada pernyataan resminya.
    expect(a!.gaps.map((g) => g.topic)).toContain('pipa casing');
  });

  it('DE-11: kalimat pertama menjawab langsung bila bahannya disebut; batas suhu → data belum ada', async () => {
    const a = await knowledgeAnswer(
      ['air panas'],
      'pipa pvc bisa buat air panas pengganti ppr?',
      catalog,
      'id',
      ['pvc', 'ppr'],
    );
    // Pembukanya menjawab "boleh?" maupun "kenapa?" — tanpa verdict "Tidak —" yang menjawab
    // pertanyaan yang tidak diajukan (P33-14).
    expect(a!.text.split('\n')[0]).toBe(
      'Pipa PVC tidak dipakai untuk jalur air panas: panas membuat pipanya melunak dan sambungan lemnya melemah.',
    );
    expect(a!.gaps).toEqual([{ topic: 'air panas', gap: 'batas suhu operasi resmi' }]);
    // Paragraf konsepnya tidak mengulang kalimat pembukanya (2026-11-04): alasan "melunak dan
    // sambungan lemnya melemah" muncul sekali saja dalam satu jawaban.
    expect(a!.text.match(/sambungan lemnya melemah/g)).toHaveLength(1);
    expect(a!.text).toContain('bahan yang lazim adalah **PPR**');
  });

  it('DE-11b: tanpa bahan yang disebut, paragraf air panas tetap menyebut PVC dan HDPE', async () => {
    const a = await knowledgeAnswer(['air panas'], 'air panas pakai pipa apa?', catalog, 'id');
    expect(a!.text).toContain('PVC tidak untuk air panas');
    expect(a!.text).toContain('HDPE pun dirancang untuk air dingin');
  });

  it('DE-01: 8–12 bar — kelas HDPE di atas 12 bar dengan selisihnya; PVC tanpa angka → tim teknis', async () => {
    const a = await knowledgeAnswer(
      ['tekanan kerja'],
      'HDPE atau uPVC untuk tekanan 8-12 bar?',
      catalog,
      'id',
      ['hdpe', 'pvc'],
    );
    expect(a!.text).toContain('Untuk tekanan 8–12 bar');
    expect(a!.text).toContain('lonjakan tekanan (water hammer)');
    expect(a!.text).toContain(
      '**HDPE** di katalog Pralon yang kelasnya di atas 12 bar: PN-16 (selisih 4 bar)',
    );
    expect(a!.text).not.toContain('PN-8');
    expect(a!.text).toContain('mengikuti angka tekanan kerja resmi di spesifikasi produk Pralon');
    // Paragraf umum tekanan kerja tidak ditumpuk di atas jawaban bernilai.
    expect(a!.text).not.toContain('Kelas pipa PVC menandai fungsinya');
    expect(a!.gaps.map((g) => g.gap)).toEqual(['tekanan kerja resmi tiap kelas PVC']);
  });

  it('DE-01: kelas yang selisihnya lebih tipis dari ayunan tekanan ditandai', async () => {
    // Katalog dengan PN-12.5: selisihnya 0,5 bar, lebih kecil dari ayunan 8–12 bar = 4 bar.
    const withTight: KnowledgeCatalog = {
      ...catalog,
      productNamesInFamily: async (family) =>
        family === 'HDPE'
          ? [...NAMES['HDPE']!, 'Pipa HDPE PE 100 PN-12.5 160 mm x 6 Meter']
          : (NAMES[family] ?? []),
    };
    const a = await knowledgeAnswer(
      ['tekanan kerja'],
      'HDPE untuk tekanan 8-12 bar?',
      withTight,
      'id',
      ['hdpe'],
    );
    expect(a!.text).toContain('PN-12.5 (selisih 0,5 bar)');
    expect(a!.text).toContain(
      'Selisih PN-12.5 lebih kecil dari ayunan tekanan 4 bar yang Anda sebutkan',
    );
    expect(a!.gaps.map((g) => g.gap)).toContain('ruang lonjakan minimum di atas tekanan kerja');
  });

  it('DE-01: kelas dengan selisih selebar ayunan tekanan tidak ditandai', async () => {
    const a = await knowledgeAnswer(
      ['tekanan kerja'],
      'HDPE untuk tekanan 8-12 bar?',
      catalog,
      'id',
      ['hdpe'],
    );
    expect(a!.text).toContain('PN-16 (selisih 4 bar)');
    expect(a!.text).not.toContain('ruangnya untuk lonjakan tipis');
    expect(a!.gaps.map((g) => g.gap)).not.toContain('ruang lonjakan minimum di atas tekanan kerja');
  });

  it('pressureRange membaca rentang dan nilai tunggal', async () => {
    const { pressureRange } = await import('./knowledge-answer.js');
    expect(pressureRange('antara 8-12 bar')).toEqual({ min: 8, max: 12 });
    expect(pressureRange('tekanan 10 bar')).toEqual({ min: 10, max: 10 });
    expect(pressureRange('8 sampai 12,5 bar')).toEqual({ min: 8, max: 12.5 });
    expect(pressureRange('panjang 12 m')).toBeNull();
  });

  it('DE-02: umur pakai — jujur dan ditandai data belum ada', async () => {
    const a = await knowledgeAnswer(['umur pakai'], 'berapa daya tahan pipa hdpe?', catalog, 'id', [
      'hdpe',
    ]);
    expect(a!.text).toContain('bisa diminta ke tim teknis Pralon');
    expect(a!.text).not.toMatch(/data saya/);
    expect(a!.gaps).toEqual([{ topic: 'umur pakai', gap: 'umur pakai resmi' }]);
  });

  it('DE-08 / DE-12: fakta baru fungsi vs bahan dan jenis pipa baru', async () => {
    const f = await knowledgeAnswer(
      ['fungsi vs bahan'],
      'bedanya pipa drainase dan upvc?',
      catalog,
      'id',
    );
    expect(f!.text).toContain('drainase adalah fungsinya');
    const n = await knowledgeAnswer(
      ['jenis pipa baru'],
      'pipa terbaru setelah hdpe?',
      catalog,
      'id',
    );
    // P28-06: dulu jawabannya "tidak ada jenis yang lebih baru" lalu melempar ke tim teknis —
    // mencampur "tidak ada di katalog Pralon" dengan "tidak ada di industri", dan memakai
    // eskalasi sebagai pengganti jawaban yang sebenarnya ada.
    expect(n!.text).toMatch(/PP-R|PE-X|PE-RT/);
    expect(n!.text).toContain('bukan produk Pralon');
    expect(n!.text).toMatch(/lebih baru tidak otomatis lebih baik/i);
    expect(n!.text).not.toMatch(/data saya/i);
    expect(n!.gaps).toHaveLength(0);
  });

  it('bahan di luar katalog dijawab sebagai konteks industri, bukan rekomendasi (P28-06)', async () => {
    const b = await knowledgeAnswer(
      ['bahan di luar katalog'],
      'selain pvc dan hdpe ada bahan pipa apa lagi?',
      catalog,
      'id',
    );
    expect(b!.text).toMatch(/ductile iron|GRP|tembaga/);
    expect(b!.text).toContain('Yang direkomendasikan di sini tetap produk Pralon');
    expect(b!.gaps).toHaveLength(0);
  });

  it('PVC-O dijelaskan beserta standarnya dan dinyatakan bukan produk Pralon (P30-02)', async () => {
    const a = await knowledgeAnswer(
      ['bahan di luar katalog'],
      'apa itu pipa pvc-o?',
      catalog,
      'id',
    );
    expect(a!.text).toContain('ISO 16422');
    expect(a!.text).toMatch(/molekulnya diorientasikan/);
    expect(a!.text).toContain('tidak dibuat Pralon');
  });

  it('arti SDR ikut dijawab, bukan hanya arahnya (P30-02)', async () => {
    const a = await knowledgeAnswer(
      ['tekanan kerja'],
      'beda sdr 11 dan sdr 17 di pipa hdpe apa?',
      catalog,
      'id',
      ['hdpe'],
    );
    expect(a!.text).toContain('perbandingan diameter luar terhadap tebal dinding');
    expect(a!.text).toMatch(/SDR 11 lebih tebal daripada SDR 17/);
  });

  it('pertanyaan tekanan HDPE tidak membawa paragraf kelas PVC maupun gap-nya (P30-05)', async () => {
    const a = await knowledgeAnswer(
      ['tekanan kerja'],
      'beda sdr 11 dan sdr 17 di pipa hdpe apa?',
      catalog,
      'id',
      ['hdpe'],
    );
    expect(a!.text).toContain('perbandingan diameter luar terhadap tebal dinding');
    // Paragraf kelas PVC benar, tetapi tidak ditanya — dan eskalasinya milik paragraf itu.
    expect(a!.text).not.toContain('AW untuk air bersih bertekanan');
    expect(a!.gaps).toHaveLength(0);
    // Kelas tekanan dari katalog tetap ikut: itu memang tentang HDPE.
    expect(a!.text).toMatch(/PN-8|PN-16/);
  });

  it('pertanyaan tekanan PVC tetap mendapat paragrafnya beserta gap tekanan kerja (P30-05)', async () => {
    const a = await knowledgeAnswer(
      ['tekanan kerja'],
      'tekanan kerja pipa aw berapa?',
      catalog,
      'id',
      ['pvc aw'],
    );
    expect(a!.text).toContain('**AW** untuk air bersih bertekanan');
    expect(a!.gaps.map((g) => g.gap)).toContain('tekanan kerja resmi tiap kelas PVC');
  });

  it('pemakaian menyebut batasnya, bukan hanya daftarnya (P30-05)', async () => {
    const upvc = await knowledgeAnswer(
      ['aplikasi'],
      'pipa pvc bisa dipakai buat kolam renang?',
      catalog,
      'id',
      ['pvc'],
    );
    expect(upvc!.text).toContain('Yang bukan tempatnya');
    expect(upvc!.text).toContain('ketahanan kimia');

    const pe = await knowledgeAnswer(
      ['aplikasi'],
      'pipa hdpe bisa dipakai buat air limbah ngga?',
      catalog,
      'id',
      ['hdpe'],
    );
    expect(pe!.text).toContain('air limbah dan drainase termasuk pemakaiannya');
    expect(pe!.text).toContain('bukan tempatnya: air panas');
  });

  it('kedalaman timbunan menyebut angka yang dipakai hitungan beserta statusnya (P30-05)', async () => {
    const a = await knowledgeAnswer(
      ['penimbunan'],
      'kalau pipa dilewati kendaraan, kedalaman timbunannya berapa?',
      catalog,
      'id',
    );
    expect(a!.text).toContain('sekitar 1 m');
    expect(a!.text).toContain('0,6 m');
    expect(a!.text).toContain('belum divalidasi tim teknis Pralon');
    expect(a!.gaps.map((g) => g.topic)).toContain('penimbunan');
  });

  it('pertanyaan kemiringan dijawab angkanya sendiri, bukan dari topik tetangga (P30-03, PP-33)', async () => {
    const a = await knowledgeAnswer(
      ['kemiringan buangan'],
      'kemiringan pipa air kotor berapa persen?',
      catalog,
      'id',
    );
    expect(a!.text).toContain('2 %');
    expect(a!.text).toContain('belum divalidasi');
  });
});

describe('isCaseStatement (MA-06 / MA-07)', () => {
  it('kasus dikenali + kebutuhan + angka → kasus; tanpa angka tetap pengetahuan', async () => {
    const { isCaseStatement } = await import('./intent-router.js');
    const base = { useCase: 'residential_cluster' as const, mentionsRequirement: true };
    expect(isCaseStatement(understood('pipa buat proyek perumahan 50 unit?', base))).toBe(true);
    expect(isCaseStatement(understood('saran pipa sambungan rumah?', base))).toBe(false);
    expect(
      isCaseStatement(
        understood('27 meter butuh berapa batang', { ...base, knowledgeTopics: ['jumlah batang'] }),
      ),
    ).toBe(false);
  });

  // Produksi 2026-11-03: "do you have 6 inch pipe for sewer?" membuka kasus gedung bertingkat dan
  // menanyakan jumlah lantai — yang ditanya ketersediaan satu ukuran pipa.
  it('pertanyaan produk tidak membuka kasus walau membawa angka dan hal kebutuhan', async () => {
    const { isCaseStatement } = await import('./intent-router.js');
    expect(
      isCaseStatement(
        understood('do you have 6 inch pipe for sewer?', {
          intent: 'product_spec',
          useCase: 'multistorey_building_water',
          mentionsRequirement: true,
        }),
      ),
    ).toBe(false);
    expect(
      isCaseStatement(
        understood('ada pipa 6 inci buat saluran air kotor?', {
          intent: 'product_spec',
          useCase: 'sewerage',
          mentionsRequirement: true,
        }),
      ),
    ).toBe(false);
    // Kebutuhan yang memang menyatakan kasusnya tetap kasus.
    expect(
      isCaseStatement(
        understood('gedung 8 lantai, pipa air utama 4 inch', {
          intent: 'requirement_technical',
          useCase: 'multistorey_building_water',
          mentionsRequirement: true,
        }),
      ),
    ).toBe(true);
  });
});

describe('air minum ternak yang menyebut jumlah ekor (P42-44)', () => {
  // Produksi 2026-12-27: "air minum kandang 50 ekor sapi" dijawab pengetahuan umum tentang kandang.
  it.each([
    'air minum kandang 50 ekor sapi',
    'peternakan ayam 2000 ekor, butuh pipa air minum dari toren 60 m',
    'need a water line to troughs for 40 cows, 120 m from the well',
  ])('"%s" membuka kasusnya, bukan pelajaran umum', async (text) => {
    const { isCaseStatement } = await import('./intent-router.js');
    const u = understood(text, {
      intent: 'requirement_technical',
      useCase: 'livestock_water',
      knowledgeTopics: ['kandang ternak'],
      mentionsRequirement: TEST_LEXICON.mentionsRequirementEntity(text),
    });
    expect(isCaseStatement(u)).toBe(true);
    expect(answersFromKnowledge(u)).toBe(false);
    expect(TEST_LEXICON.mentionsOutOfScopeFluid(text)).toBe(false);
  });

  it('limbah peternakan tetap diserahkan ke tim teknis', () => {
    expect(TEST_LEXICON.mentionsOutOfScopeFluid('limbah peternakan sapi 50 ekor')).toBe(true);
  });
});

describe('answersFromKnowledge — pertanyaan bentuk sistem sendiri (P22-02)', () => {
  it('topik fitting di pertanyaan tentang sistem pengguna tidak dijawab pengetahuan umum', () => {
    // Hanya bila sistemnya ada: kebutuhan yang tercatat adalah acuan jawabannya (P32-59).
    expect(
      answersFromKnowledge(
        understood('fitting apa saja yang perlu dibeli?', {
          intent: 'system_layout_question',
          knowledgeTopics: ['kesalahan umum'],
        }),
        true,
      ),
    ).toBe(false);
    // Tanpa kebutuhan apa pun tidak ada sistem untuk diceritakan — jawabannya pengetahuan, bukan
    // ikhtisar katalog setelah 12,9 detik ("nyambungnya gimana?", produksi 2026-11-03).
    expect(
      answersFromKnowledge(
        understood('nyambungnya gimana?', {
          intent: 'system_layout_question',
          knowledgeTopics: ['sambungan lem'],
        }),
      ),
    ).toBe(true);
    expect(
      answersFromKnowledge(
        understood('fitting apa saja?', {
          intent: 'knowledge_question',
          knowledgeTopics: ['kesalahan umum'],
        }),
      ),
    ).toBe(true);
  });
});

/**
 * Cakupan FAQ (P27-10, pemilik 2026-10-23: "matengin lagi mengenai dataset FAQ").
 *
 * Invarian yang dipaku: setiap topik yang bisa dikenali pemahaman HARUS punya jawabannya — fakta
 * bersumber di `data/knowledge/pipe-facts.json` atau konsep di `pipe-knowledge.ts`. Topik yang
 * dikenali tetapi tidak punya jawaban berarti SNOUTY mengangguk lalu diam.
 */
describe('cakupan topik FAQ', () => {
  it('tiap topik yang dikenali punya fakta atau konsep', async () => {
    const { KNOWLEDGE_TOPICS, OWN_CASE_TOPICS } =
      await import('../../understanding/domain/labels.js');
    const { CONCEPTS } = await import('./pipe-knowledge.js');
    const facts = factTopics();
    const concepts = new Set(CONCEPTS.map((c) => c.topic));
    // Topik yang dijawab dari kasus pengguna sendiri tidak punya — dan tidak boleh punya — fakta
    // umum: jawabannya hitungan kasusnya (P32-52).
    const own = new Set<string>(OWN_CASE_TOPICS);
    const orphan = KNOWLEDGE_TOPICS.filter((t) => !facts.has(t) && !concepts.has(t) && !own.has(t));
    expect(orphan).toEqual([]);
  });

  it('tiap topik punya contoh kalimat di katalog pemahaman', async () => {
    const { KNOWLEDGE_TOPICS } = await import('../../understanding/domain/labels.js');
    const { findDataDir } = await import('../../understanding/infrastructure/catalog-files.js');
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const dir = findDataDir();
    expect(dir).not.toBeNull();
    const raw = readFileSync(join(dir!, 'knowledge-topic.json'), 'utf8');
    const labels = (JSON.parse(raw) as { labels: Record<string, readonly string[]> }).labels;
    for (const topic of KNOWLEDGE_TOPICS) {
      expect(labels[topic]?.length ?? 0, topic).toBeGreaterThanOrEqual(5);
    }
  });

  it('topik lapangan yang baru benar-benar menjawab, bukan kalimat kosong', () => {
    for (const topic of [
      'memotong pipa',
      'membersihkan pipa',
      'perbaikan bocor',
      'warna pipa',
      'pipa dicor',
      'pukulan air',
      'kemiringan buangan',
      'bau saluran',
    ] as const) {
      expect(factTopics().has(topic), topic).toBe(true);
    }
  });
});

/**
 * P32-44 — panjang batang yang disebut bukan panjang jalur. Produksi 2026-11-02: "butuh berapa
 * batang pipa 4 meter?" atas solusi yang sudah dihitung dijawab seluruh jalur plus daftar belanja
 * dalam satu paragraf, karena "4 meter" membuatnya terbaca pelajaran umum.
 */
describe('statesRouteLength', () => {
  it('panjang batang tidak terbaca panjang jalur', () => {
    expect(statesRouteLength('butuh berapa batang pipa 4 meter?')).toBe(false);
    expect(statesRouteLength('how many 4 metre lengths do i need?')).toBe(false);
    expect(statesRouteLength('berapa batang kalau pipanya 6 meteran?')).toBe(false);
  });

  it('panjang jalur tetap terbaca', () => {
    expect(statesRouteLength('jalur 30 meter butuh berapa batang?')).toBe(true);
    expect(statesRouteLength('jaraknya 300 meter')).toBe(true);
    expect(statesRouteLength('butuh berapa batang pipa 4 meter untuk jalur 30 meter?')).toBe(true);
  });

  it('pertanyaan jumlah batang atas solusi sendiri tidak hilang karena panjang batangnya', () => {
    const own = understood('butuh berapa batang pipa 4 meter?', {
      intent: 'system_layout_question',
      knowledgeTopics: ['jumlah batang'],
    });
    expect(asksSolutionQuantity(own)).toBe(true);
    const lesson = understood('jalur 30 meter butuh berapa batang?', {
      intent: 'system_layout_question',
      knowledgeTopics: ['jumlah batang'],
    });
    expect(asksSolutionQuantity(lesson)).toBe(false);
  });
});

// Produksi 2026-11-03: "pompa boosternya perlu ngga?" di kasus apartemen 12 lantai dijawab daftar
// data yang masih kurang — label intentnya tidak dikenali, jadi ia ikut lanjutan kasus.
describe('sourcedQuestionOverCase (P33-12)', () => {
  it('pertanyaan bertopik bersumber tanpa nilai: bukan lanjutan kasus, walau intentnya ragu', async () => {
    const { sourcedQuestionOverCase } = await import('./intent-router.js');
    expect(
      sourcedQuestionOverCase(
        understood('pompa boosternya perlu ngga?', { intent: null, knowledgeTopics: ['pompa'] }),
        true,
      ),
    ).toBe(true);
  });

  it('pesan yang membawa nilai tetap lanjutan kebutuhan', async () => {
    const { sourcedQuestionOverCase } = await import('./intent-router.js');
    expect(
      sourcedQuestionOverCase(
        understood('pompanya di sumur, kedalaman muka airnya 12 meter', {
          intent: null,
          knowledgeTopics: ['pompa'],
        }),
        true,
      ),
    ).toBe(false);
  });

  it('jawaban klarifikasi tetap lanjutan kebutuhan', async () => {
    const { sourcedQuestionOverCase } = await import('./intent-router.js');
    expect(
      sourcedQuestionOverCase(
        understood('pompanya ada', { intent: 'clarification_answer', knowledgeTopics: ['pompa'] }),
        true,
      ),
    ).toBe(false);
  });
});

// Produksi 2026-11-03: "kalau hujannya deras banget gimana?" di kasus air hujan dijawab "itu di
// luar yang bisa saya bantu … untuk pengiriman, harga, atau urusan pesanan".
describe('label di luar topik vs topik berfakta (P33-15)', () => {
  it('topik yang punya fakta menolak label di luar topik', async () => {
    const { IntentRouter } = await import('./intent-router.js');
    const ai = { classifyIntent: vi.fn() } as unknown as AiService;
    const routed = await new IntentRouter(ai).route(
      understood('kalau hujannya deras banget gimana?', {
        intent: 'out_of_scope',
        knowledgeTopics: ['intensitas hujan'],
      }),
      true,
    );
    expect(routed.intent).toBe('PRODUCT_LOOKUP');
  });

  it('urusan komersial tetap di luar topik walau menyinggung topik berfakta', async () => {
    const { IntentRouter } = await import('./intent-router.js');
    const ai = { classifyIntent: vi.fn() } as unknown as AiService;
    const routed = await new IntentRouter(ai).route(
      understood('pipa pralon saya pecah baru 2 tahun, garansi gimana', {
        intent: 'commercial_question',
        knowledgeTopics: ['umur pakai'],
      }),
      false,
    );
    expect(routed.intent).toBe('OUT_OF_SCOPE');
  });
});
