/** P42-26: pertanyaan sehari-hari dari dua putaran uji 2026-12-25 — aturannya, bukan pengenalannya. */
import { describe, expect, it, vi } from 'vitest';
import { pipeStandardRows } from '../../product-knowledge/infrastructure/pipe-standards.loader.js';
import { understandingOf } from '../../understanding/application/message-understanding.js';
import { understood } from '../../understanding/testing/understood.js';
import { parseSizes } from '../domain/size-parser.js';
import { afterFirstClause, isOpenerReply, socialReply } from '../domain/social.js';
import { knowledgeFacts } from '../infrastructure/knowledge-facts.js';
import { fittingScope } from './catalog-scope.js';
import { typesMadeInSize } from './dimension-answer.js';
import { extractionToUpdates } from './extraction-to-updates.js';
import {
  answersFromKnowledge,
  asksForAnswerFirst,
  asksGeneralKnowledge,
  certainIntent,
  withRequirementPrecedence,
} from './intent-router.js';
import { knowledgeAnswer } from './knowledge-answer.js';

const catalog = { search: vi.fn().mockResolvedValue([]) } as never;
const value = (message: string, path: string) =>
  extractionToUpdates({}, message).find((u) => u.path === path)?.value;

describe('keluhan dijawab dulu, bukan dibalas formulir', () => {
  it('jumlah alat adalah isi hitungan; tanpa jumlah yang ditanya caranya (P42-54)', () => {
    const topic = { intent: null, knowledgeTopics: ['nambah keran'] } as const;
    const counted = understood('tambah 1 keran di taman', { ...topic });
    const asked = understood('mau nambah keran di halaman depan caranya gimana', { ...topic });
    expect(asksForAnswerFirst(counted)).toBe(false);
    expect(asksForAnswerFirst(asked)).toBe(true);
  });

  it('letak alat bukan jumlah lantai bangunannya (P42-57)', () => {
    const asks = (text: string) =>
      asksForAnswerFirst(
        understood(text, { intent: 'requirement_building', knowledgeTopics: ['ukuran pipa wc'] }),
      );
    expect(asks('ukuran pipa wc lantai dua berapa')).toBe(true);
    expect(asks('pipa kamar mandi di lantai tiga ukuran berapa')).toBe(true);
    expect(asks('rumah dua lantai, pipa wc ukuran berapa')).toBe(false);
    expect(asks('rumah 2 lantai 3 kamar mandi, pipa wc ukuran berapa')).toBe(false);
  });

  it('keluhan yang menyebut lantainya tetap dijawab', () => {
    const u = understood('rumah saya tingkat 2, lantai atas shower ga keluar air', {
      intent: 'knowledge_question',
      knowledgeTopics: ['tekanan rendah'],
    });
    expect(certainIntent(u, false)?.intent).toBe('PRODUCT_LOOKUP');
    expect(answersFromKnowledge(u)).toBe(true);
  });

  it('label kebutuhan tanpa satu pun data bangunan tidak menahan jawabannya', () => {
    const u = understood('air wastafel turunnya lambat', {
      intent: 'requirement_mutation',
      knowledgeTopics: ['saluran lambat'],
    });
    expect(certainIntent(u, false)?.intent).toBe('PRODUCT_LOOKUP');
  });

  it('kebutuhan yang membawa data bangunannya tetap dihitung', () => {
    const u = understood('rumah 2 lantai 3 kamar mandi, wc lama mampet mau ganti pipa', {
      intent: 'requirement_building',
      knowledgeTopics: ['wc mampet'],
    });
    expect(certainIntent(u, false)?.intent).not.toBe('PRODUCT_LOOKUP');
  });

  it('pemakaian di luar aliran air tidak pernah menjadi kasus', () => {
    const u = understood('pipa pvc buat rangka rak bisa ga', {
      intent: 'requirement_technical',
      useCase: 'hydroponic',
      knowledgeTopics: ['pipa untuk rangka'],
    });
    expect(certainIntent(u, false)?.intent).toBe('PRODUCT_LOOKUP');
  });
});

describe('pembuka yang menyebut rumah', () => {
  const opener = (text: string, useCase: 'residential_clean_water' | 'fish_pond') =>
    socialReply(understood(text, { intent: 'question_opener', useCase }));

  it('tanpa angka dijawab pembuka, bukan formulir', () => {
    expect(opener('saya mau tanya soal pipa air di rumah', 'residential_clean_water')).toMatch(
      /^Boleh, silakan/,
    );
  });

  it('dengan angka, atau pekerjaan lain yang disebut namanya, tetap jadi kasus', () => {
    expect(opener('mau tanya pipa rumah 2 lantai', 'residential_clean_water')).toBeNull();
    expect(opener('mau tanya pipa buat kolam ikan di rumah', 'fish_pond')).toBeNull();
  });
});

describe('ada ukuran ini?', () => {
  const rows = pipeStandardRows();

  it('menyebut jenis yang dibuat dalam ukuran itu', () => {
    const text = typesMadeInSize('ada pipa 5 inch ga', rows, 'id');
    expect(text).toMatch(/^Ada\. Ukuran 5"/);
    expect(text).toContain('AW');
  });

  it('nominal JIS dibaca sebagai ukurannya, bukan diameter milimeternya', () => {
    expect(typesMadeInSize('pipa jis vp 50 mm ada?', rows, 'id')).toBe(
      'Ada. Pipa uPVC JIS VP nominal 50 mm itu ukuran 2", diameter luarnya 60 mm.',
    );
  });

  it('jenis yang disebut menyaring daftarnya', () => {
    const text = typesMadeInSize('pipa jis vu 3 inch ada?', rows, 'id');
    expect(text).toContain('JIS VU');
    expect(text).not.toContain('PRALON uPVC');
  });

  it('ukuran yang tidak dibuat → null, kalimat ukuran terdekatnya milik pemanggil', () => {
    expect(typesMadeInSize('ada pipa 7 inch?', rows, 'id')).toBeNull();
  });
});

describe('nilai yang dibaca dari kalimat sehari-hari', () => {
  it('kamar mandi per pintu dikalikan jumlah pintunya', () => {
    expect(value('rumah kontrakan 5 pintu masing masing 1 kamar mandi', 'fixtures.bathrooms')).toBe(
      5,
    );
    expect(value('kontrakan 4 petak, tiap petak 2 kamar mandi', 'fixtures.bathrooms')).toBe(8);
    expect(value('rumah 2 lantai 5 kamar mandi', 'fixtures.bathrooms')).toBe(5);
  });

  it('dua ukuran dalam satu kalimat terbaca keduanya', () => {
    expect(parseSizes('tee 4 inch ke 2 inch')).toHaveLength(2);
  });
});

describe('fakta yang utuh sendirian', () => {
  it('hanya memakai topik terdekatnya', async () => {
    const known = await knowledgeAnswer(
      ['wc mampet', 'membersihkan pipa'],
      'wc mampet terus',
      catalog,
      'id',
    );
    expect(known?.topics).toEqual(['wc mampet']);
  });

  it('kemiringan dihitung untuk jarak yang disebut', async () => {
    const known = await knowledgeAnswer(
      ['kemiringan buangan'],
      'pipa wc ke septic tank jarak 10 meter kemiringannya berapa cm',
      catalog,
      'id',
    );
    expect(known?.text).toMatch(/^Untuk 10 meter.*\*\*20 cm\*\*/);
  });

  it('urusan yang ditangani tim Pralon membawa tombol kontak', async () => {
    const ask = (topic: string) => knowledgeAnswer([topic], '-', catalog, 'id');
    expect((await ask('kerja sama pralon'))?.contact).toBe(true);
    expect((await ask('seal tape'))?.contact).toBe(false);
  });

  it('angka yang belum divalidasi mengatakannya kepada pengguna', () => {
    const unvalidated = knowledgeFacts().filter((f) =>
      f.source.includes('REQUIRES_DOMAIN_VALIDATION'),
    );
    expect(unvalidated.length).toBeGreaterThan(0);
    for (const fact of unvalidated) {
      expect(fact.text, fact.topic).toMatch(/belum divalidasi/);
      expect(fact.textEn, fact.topic).toMatch(/(?:not (?:yet )?(?:been )?|neither is )validated/);
    }
  });
});

/** Laporan pemilik 2026-12-25: "kenapa harus pake produk pralon" dua kali dibalas "Boleh, silakan". */
describe('pertanyaan di belakang pembukanya', () => {
  it('sisanya diambil dari tanda bacanya, bukan dari kata pembukanya', () => {
    expect(afterFirstClause('gw mau nanya. kenapa harus pake produk pralon')).toBe(
      'kenapa harus pake produk pralon',
    );
    expect(afterFirstClause('halo kak, mau tanya bedanya aw sama d')).toBe(
      'mau tanya bedanya aw sama d',
    );
    expect(afterFirstClause('gw mau nanya')).toBeNull();
    expect(afterFirstClause('gw mau nanya...')).toBeNull();
  });

  it('ajakan bertanya dikenali di kedua bahasa, balasan lain tidak', () => {
    for (const locale of ['id', 'en'] as const) {
      expect(
        isOpenerReply(socialReply(understood('mau nanya', { intent: 'question_opener' }), locale)),
      ).toBe(true);
    }
    expect(isOpenerReply('Siap.')).toBe(false);
    expect(isOpenerReply(null)).toBe(false);
  });

  it('alasan memilih Pralon punya jawabannya sendiri', async () => {
    const known = await knowledgeAnswer(['alasan pilih pralon'], '-', catalog, 'id');
    expect(known?.text).toMatch(/^Ini alasan orang memilih Pralon/);
    expect(known?.topics).toEqual(['alasan pilih pralon']);
  });
});

describe('fitting untuk satu kelas pipa', () => {
  it('kelas AW dicari di keluarga fitting PVC', () => {
    const families = ['PVC AW', 'FITTING PVC', 'FITTING HDPE'];
    expect(fittingScope([], ['elbow'], ['pvc aw'], families)).toEqual(['FITTING PVC']);
    expect(fittingScope([], ['tee'], ['hdpe'], families)).toEqual(['FITTING HDPE']);
  });
});

describe('pertanyaan tidak dibalas formulir (P42-29)', () => {
  const ranking = (...entries: [string, number][]) =>
    entries.map(([label, score]) => ({ label, score, example: '' }));

  it('keluhan yang ragu dan hanya menyebut keran atau rumah tetap pertanyaan', () => {
    const u = understandingOf('air keran bau kaporit', {
      mentionsRequirement: true,
      intentRanking: ranking(['requirement_building', 0.65], ['knowledge_question', 0.64]),
    });
    expect(certainIntent(u, false)?.intent).toBe('PRODUCT_LOOKUP');
  });

  it('pesan yang membawa angka bangunan tetap kebutuhan', () => {
    const u = understandingOf('rumah 2 lantai airnya kecil', {
      mentionsRequirement: true,
      intentRanking: ranking(['requirement_building', 0.65], ['knowledge_question', 0.64]),
    });
    expect(certainIntent(u, false)?.intent).not.toBe('PRODUCT_LOOKUP');
  });

  it('pertanyaan pasti yang menyebut sumurnya tidak ditarik menjadi formulir', () => {
    const u = understandingOf('sumur gw kering, harus gimana', {
      intent: 'knowledge_question',
      mentionsRequirement: true,
    });
    const lookup = { intent: 'PRODUCT_LOOKUP', confidence: 0.9 } as const;
    expect(withRequirementPrecedence(u, lookup).intent).toBe('PRODUCT_LOOKUP');
  });

  it('bahan yang disebut namanya dijawab jalur bahan walau intentnya ragu', () => {
    const u = understandingOf('pralon jual pipa galvanis?', {
      families: ['galvanis'],
      intentRanking: ranking(['product_concept', 0.836], ['product_range', 0.829]),
    });
    expect(asksGeneralKnowledge(u)).toBe(false);
  });
});
