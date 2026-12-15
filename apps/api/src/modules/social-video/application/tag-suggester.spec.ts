/**
 * P41-02 — penyaran tag di atas penyandi teks. Penyandi tiruan memberi vektor per teks yang
 * dikenalnya, supaya tes ini tidak bergantung pada model.
 */
import { describe, expect, it } from 'vitest';
import type { TextEncoder } from '../../ai/domain/text-encoder.port.js';
import type { TopicData } from '../domain/tag-suggestion.js';
import { TagSuggester, familyText } from './tag-suggester.js';

const DATA: TopicData = {
  topicThreshold: 0.6,
  topicWindow: 0.05,
  familyThreshold: 0.6,
  familyWindow: 0.05,
  maxFamilies: 3,
  topics: {
    product: ['produk 1', 'produk 2', 'produk 3'],
    installation: ['pasang 1', 'pasang 2', 'pasang 3'],
    usage: ['pakai 1', 'pakai 2', 'pakai 3'],
  },
  none: ['ucapan 1', 'ucapan 2', 'ucapan 3'],
};

const FAMILIES = [
  { family: 'PVC AW', categories: ['PIPA PVC AW · PLAIN END'] },
  { family: 'FITTING PVC', categories: ['FITTING · TEE', 'FITTING · SOCKET'] },
];

/** Sumbu: produk, pasang, pakai, ucapan, AW, fitting. */
class AxisEncoder implements TextEncoder {
  readonly id = 'axis';
  readonly calls: string[][] = [];

  async encode(texts: readonly string[]): Promise<readonly Float32Array[]> {
    this.calls.push([...texts]);
    return texts.map((text) => {
      const axes = [
        text.startsWith('produk'),
        text.startsWith('pasang') || text.includes('cara pasang'),
        text.startsWith('pakai'),
        text.startsWith('ucapan') || text.includes('selamat'),
        text.includes('PVC AW'),
        text.includes('FITTING'),
      ].map((on): number => (on ? 1 : 0));
      const length = Math.sqrt(axes.reduce((sum, v) => sum + v, 0)) || 1;
      return Float32Array.from(axes.map((v) => v / length));
    });
  }
}

describe('penyaran tag', () => {
  it('menyarankan topik dan keluarga dari keterangan', async () => {
    const suggester = new TagSuggester(new AxisEncoder(), DATA);
    expect(await suggester.suggest('cara pasang pipa PVC AW', FAMILIES)).toEqual({
      topics: ['installation'],
      families: ['PVC AW'],
    });
  });

  it('ucapan hari raya tidak mendapat saran apa pun', async () => {
    const suggester = new TagSuggester(new AxisEncoder(), DATA);
    expect(await suggester.suggest('selamat hari raya', FAMILIES)).toEqual({
      topics: [],
      families: [],
    });
  });

  it('tanpa penyandi tidak ada saran — bukan tebakan', async () => {
    const suggester = new TagSuggester(null, DATA);
    expect(suggester.available).toBe(false);
    expect(await suggester.suggest('cara pasang pipa', FAMILIES)).toBeNull();
  });

  it('keterangan kosong menghasilkan saran kosong tanpa memanggil penyandi', async () => {
    const encoder = new AxisEncoder();
    expect(await new TagSuggester(encoder, DATA).suggest('   ', FAMILIES)).toEqual({
      topics: [],
      families: [],
    });
    expect(encoder.calls).toEqual([]);
  });

  it('contoh topik dan keluarga disandikan sekali, bukan per video', async () => {
    const encoder = new AxisEncoder();
    const suggester = new TagSuggester(encoder, DATA);
    await suggester.suggest('cara pasang pipa', FAMILIES);
    await suggester.suggest('produk baru', FAMILIES);
    // Contoh (12), keluarga (2), lalu satu keterangan per video.
    expect(encoder.calls.map((call) => call.length)).toEqual([12, 2, 1, 1]);
  });

  it('kosakata katalog berubah → keluarga disandikan ulang', async () => {
    const encoder = new AxisEncoder();
    const suggester = new TagSuggester(encoder, DATA);
    await suggester.suggest('produk baru', FAMILIES);
    await suggester.suggest('produk baru', [FAMILIES[0]!]);
    expect(encoder.calls.map((call) => call.length)).toEqual([12, 2, 1, 1, 1]);
  });

  it('keterangan panjang dipotong sebelum disandikan', async () => {
    const encoder = new AxisEncoder();
    await new TagSuggester(encoder, DATA).suggest('produk '.repeat(500), []);
    expect(encoder.calls.at(-1)![0]!.length).toBe(600);
  });

  it('teks pembanding keluarga memuat nama dan kategori resminya', () => {
    expect(familyText(FAMILIES[1]!)).toBe('FITTING PVC: FITTING · TEE, FITTING · SOCKET');
    expect(familyText({ family: 'PVC C', categories: [] })).toBe('PVC C');
  });
});
