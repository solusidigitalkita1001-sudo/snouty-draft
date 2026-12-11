/**
 * Saran tag dari kemiripan makna — fungsi murni atas vektor.
 *
 * Keterangan video dibandingkan dengan (a) contoh keterangan tiap topik, yang hidup sebagai data
 * di `data/social-video/topics.json`, dan (b) teks keluarga produk yang disusun dari katalog.
 * Tidak ada daftar kata atau pola kalimat di kode: menambah contoh mengubah saran tanpa
 * mengubah berkas ini.
 *
 * Hasilnya hanya SARAN. Ia tidak pernah keluar lewat `VideoLibrary`; orang di back-office yang
 * menentukan tag sebenarnya.
 */
import { z } from 'zod';
import { VIDEO_TOPICS, type VideoTags } from './social-video.js';

const Examples = z.array(z.string().trim().min(1)).min(3);

export const TopicDataSchema = z
  .object({
    description: z.string().optional(),
    /** Kemiripan kosinus minimum supaya sebuah topik disarankan. */
    topicThreshold: z.number().min(0).max(1),
    /** Kemiripan kosinus minimum supaya sebuah keluarga produk disarankan. */
    familyThreshold: z.number().min(0).max(1),
    /** Topik lain ikut disarankan hanya bila skornya tidak lebih rendah dari yang teratas dikurangi ini. */
    topicWindow: z.number().min(0).max(1),
    familyWindow: z.number().min(0).max(1),
    /** Paling banyak sekian keluarga per video — video tentang "semua produk" bukan saran yang berguna. */
    maxFamilies: z.number().int().min(1).max(10),
    topics: z.object({ product: Examples, installation: Examples, usage: Examples }).strict(),
    /**
     * Contoh keterangan yang BUKAN tentang produk (ucapan hari raya, kuis, acara). Bila contoh
     * inilah yang paling mirip, video tidak diberi saran apa pun.
     */
    none: Examples,
  })
  .strict();
export type TopicData = z.infer<typeof TopicDataSchema>;

/** Satu teks pembanding beserta tag yang diwakilinya. */
export interface Reference {
  readonly tag: string;
  readonly vector: Float32Array;
}

export type SuggestionRules = Pick<
  TopicData,
  'topicThreshold' | 'topicWindow' | 'familyThreshold' | 'familyWindow' | 'maxFamilies'
>;

/** Tag pembanding untuk contoh negatif; bukan topik, dan tidak pernah disimpan. */
export const NONE_TAG = 'none';

/** Kosinus dua vektor ternormalisasi = hasil kali titik. */
function dot(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < n; i += 1) sum += a[i]! * b[i]!;
  return sum;
}

/** Skor sebuah tag = kemiripan dengan pembandingnya yang TERDEKAT; tertinggi dulu. */
export function scoreTags(
  caption: Float32Array,
  references: readonly Reference[],
): readonly { readonly tag: string; readonly score: number }[] {
  const best = new Map<string, number>();
  for (const reference of references) {
    const score = dot(caption, reference.vector);
    if (score > (best.get(reference.tag) ?? -Infinity)) best.set(reference.tag, score);
  }
  return [...best.entries()]
    .map(([tag, score]) => ({ tag, score }))
    .sort((a, b) => b.score - a.score || a.tag.localeCompare(b.tag));
}

function chosen(
  ranked: readonly { readonly tag: string; readonly score: number }[],
  threshold: number,
  window: number,
  limit: number,
): readonly string[] {
  const floor = Math.max(threshold, (ranked[0]?.score ?? 0) - window);
  return ranked
    .filter((entry) => entry.tag !== NONE_TAG && entry.score >= floor)
    .slice(0, limit)
    .map((entry) => entry.tag);
}

/**
 * `topics` memuat juga pembanding bertanda `NONE_TAG`. Bila itulah yang paling mirip, keterangan
 * ini bukan tentang produk — dan keluarga produk pun tidak disarankan: ucapan hari raya yang
 * menyebut "pipa" tetap bukan video produk.
 */
export function suggestTags(
  caption: Float32Array,
  topics: readonly Reference[],
  families: readonly Reference[],
  rules: SuggestionRules,
): VideoTags {
  const rankedTopics = scoreTags(caption, topics);
  if (rankedTopics[0]?.tag === NONE_TAG) return { topics: [], families: [] };
  const topicTags = chosen(
    rankedTopics,
    rules.topicThreshold,
    rules.topicWindow,
    VIDEO_TOPICS.length,
  );
  const familyTags = chosen(
    scoreTags(caption, families),
    rules.familyThreshold,
    rules.familyWindow,
    rules.maxFamilies,
  );
  return {
    topics: VIDEO_TOPICS.filter((topic) => topicTags.includes(topic)),
    families: [...familyTags].sort(),
  };
}
