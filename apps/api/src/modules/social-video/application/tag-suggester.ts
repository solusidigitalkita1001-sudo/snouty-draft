/**
 * Saran tag untuk video yang baru ditarik (P41-02) — "bagian pembelajaran mesin"-nya.
 *
 * Keterangan video disandikan dengan penyandi teks yang sama dengan pemahaman pertanyaan, lalu
 * dibandingkan dengan contoh topik (data) dan teks keluarga produk (katalog). Keterangan hanya
 * pernah menjadi MASUKAN penyandi: ia tidak disisipkan ke prompt mana pun, jadi kalimat perintah
 * di dalam keterangan tidak punya siapa pun untuk diperintah.
 *
 * Tanpa penyandi (model embedding tidak dikonfigurasi) tidak ada saran; video tetap masuk antrean
 * dan orang memberi tagnya sendiri.
 */
import type { TextEncoder } from '../../ai/domain/text-encoder.port.js';
import type { CatalogFamily } from '../domain/family-vocabulary.port.js';
import type { VideoTags } from '../domain/social-video.js';
import { NONE_TAG, suggestTags, type Reference, type TopicData } from '../domain/tag-suggestion.js';

/** Penyandi membaca ±8 ribu token; awal keterangan sudah memuat isi videonya, sisanya tagar. */
const CAPTION_CHARS = 600;
/** Kategori resmi yang ikut menjelaskan sebuah keluarga; lebih dari ini teksnya jadi daftar SKU. */
const CATEGORIES_PER_FAMILY = 8;

/** Teks pembanding sebuah keluarga: namanya dan kategori resminya, persis dari katalog. */
export function familyText(family: CatalogFamily): string {
  const categories = family.categories.slice(0, CATEGORIES_PER_FAMILY);
  return categories.length > 0 ? `${family.family}: ${categories.join(', ')}` : family.family;
}

export class TagSuggester {
  private topicReferences: readonly Reference[] | null = null;
  private familyReferences: { readonly key: string; readonly references: readonly Reference[] } = {
    key: '',
    references: [],
  };

  constructor(
    private readonly encoder: TextEncoder | null,
    private readonly data: TopicData,
  ) {}

  get available(): boolean {
    return this.encoder !== null;
  }

  /** `null` = tidak bisa menyarankan sekarang (tanpa penyandi, atau keterangannya kosong). */
  async suggest(caption: string, families: readonly CatalogFamily[]): Promise<VideoTags | null> {
    const text = caption.trim().slice(0, CAPTION_CHARS);
    if (this.encoder === null) return null;
    // Video tanpa keterangan tidak punya apa pun untuk dibandingkan: saran kosong, bukan tebakan.
    if (text === '') return { families: [], topics: [] };
    const topics = await this.topics(this.encoder);
    const familyReferences = await this.families(this.encoder, families);
    const [vector] = await this.encoder.encode([text]);
    if (vector === undefined) return null;
    return suggestTags(vector, topics, familyReferences, this.data);
  }

  /** Contoh topik disandikan sekali per proses, dan baru saat pertama kali dibutuhkan. */
  private async topics(encoder: TextEncoder): Promise<readonly Reference[]> {
    if (this.topicReferences !== null) return this.topicReferences;
    const examples = [
      ...Object.entries(this.data.topics).flatMap(([tag, texts]) =>
        texts.map((text) => ({ tag, text })),
      ),
      ...this.data.none.map((text) => ({ tag: NONE_TAG, text })),
    ];
    const vectors = await encoder.encode(examples.map((example) => example.text));
    this.topicReferences = examples.map((example, i) => ({
      tag: example.tag,
      vector: vectors[i]!,
    }));
    return this.topicReferences;
  }

  /** Disandikan ulang hanya bila kosakata katalognya berubah (versi katalog baru dipromosikan). */
  private async families(
    encoder: TextEncoder,
    families: readonly CatalogFamily[],
  ): Promise<readonly Reference[]> {
    const texts = families.map(familyText);
    const key = texts.join('\n');
    if (key === this.familyReferences.key) return this.familyReferences.references;
    const vectors = texts.length > 0 ? await encoder.encode(texts) : [];
    const references = families.map((family, i) => ({ tag: family.family, vector: vectors[i]! }));
    this.familyReferences = { key, references };
    return references;
  }
}
