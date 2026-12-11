/**
 * Pengelompokan kalimat tak terjawab menurut kemiripan makna — fungsi murni, deterministik.
 *
 * Tidak ada model yang dilatih dan tidak ada model generatif yang dipanggil: vektor kalimat
 * datang dari penyandi teks yang sama dengan modul `understanding`, dan di sini hanya
 * dibandingkan. Caranya pengelompokan serakah berambang:
 *
 *  1. Kalimat yang sama persis (setelah huruf kecil dan tanda baca dibuang) disatukan dulu.
 *  2. Frasa yang paling sering muncul diproses lebih dulu dan menjadi wakil kelompoknya.
 *  3. Tiap frasa berikutnya bergabung dengan wakil yang PALING mirip bila kemiripannya mencapai
 *     ambang; kalau tidak, ia membuka kelompok baru.
 *
 * Urutan pemrosesan ditentukan data (jumlah, lalu tanggal, lalu id), jadi masukan yang sama
 * selalu menghasilkan kelompok yang sama. Kalimat tanpa vektor (penyandi sedang tidak
 * terjangkau) tetap tampil: ia hanya bergabung dengan kalimat yang sama persis.
 */
import type { StoredSentence, UnansweredReason } from './unanswered-sentence.js';

/**
 * Ambang kemiripan kosinus untuk dianggap satu topik. Katalog pemahaman memakai 0,65–0,74
 * untuk "mirip contoh ini"; di sini dipakai ujung atasnya, karena dua kalimat yang salah
 * disatukan menyembunyikan topik kedua di balik topik pertama, sedangkan dua kelompok yang
 * semestinya satu hanya tampil berdampingan.
 */
export const GROUP_SIMILARITY = 0.74;

export interface SentenceWithVector {
  readonly sentence: StoredSentence;
  /** Vektor ternormalisasi (panjang 1), atau `null` bila belum tersandi. */
  readonly vector: Float32Array | null;
}

export interface SentenceGroup {
  /** Id kalimat wakilnya — stabil selama kalimat itu masih tersimpan. */
  readonly id: string;
  readonly representative: string;
  readonly count: number;
  /** Jalur tempat kalimat-kalimatnya berakhir, yang terbanyak dulu. */
  readonly reasons: readonly { readonly reason: UnansweredReason; readonly count: number }[];
  /** Label maksud dan topik yang paling sering dikenali di kelompok ini, bila ada. */
  readonly intent: string | null;
  readonly topic: string | null;
  readonly firstOn: string;
  readonly lastOn: string;
  /** Kalimat anggotanya, terbaru dulu. */
  readonly sentences: readonly StoredSentence[];
}

/** Kunci "kalimat yang sama": huruf kecil, tanpa tanda baca, spasi tunggal. */
export function phraseKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

interface Phrase {
  readonly key: string;
  readonly members: StoredSentence[];
  vector: Float32Array | null;
}

interface Cluster {
  readonly leader: Phrase;
  readonly members: StoredSentence[];
}

export function groupSentences(
  items: readonly SentenceWithVector[],
  threshold: number = GROUP_SIMILARITY,
): readonly SentenceGroup[] {
  const clusters: Cluster[] = [];
  for (const phrase of phrasesOf(items)) {
    const home = nearest(clusters, phrase, threshold);
    if (home === null) clusters.push({ leader: phrase, members: [...phrase.members] });
    else home.members.push(...phrase.members);
  }
  return clusters.map(toGroup).sort(byCountThenRecency);
}

/** Frasa unik, yang paling sering dulu; seri diputus tanggal pertama lalu id — bukan urutan masukan. */
function phrasesOf(items: readonly SentenceWithVector[]): readonly Phrase[] {
  const phrases = new Map<string, Phrase>();
  for (const { sentence, vector } of [...items].sort((a, b) =>
    oldestFirst(a.sentence, b.sentence),
  )) {
    const key = phraseKey(sentence.sentence);
    const phrase = phrases.get(key);
    if (phrase === undefined) phrases.set(key, { key, members: [sentence], vector });
    else {
      phrase.members.push(sentence);
      phrase.vector ??= vector;
    }
  }
  return [...phrases.values()].sort(
    (a, b) => b.members.length - a.members.length || oldestFirst(a.members[0]!, b.members[0]!),
  );
}

function nearest(clusters: readonly Cluster[], phrase: Phrase, threshold: number): Cluster | null {
  if (phrase.vector === null) return null;
  let best: Cluster | null = null;
  let bestScore = threshold;
  for (const cluster of clusters) {
    if (cluster.leader.vector === null) continue;
    const score = cosine(phrase.vector, cluster.leader.vector);
    // `>=` hanya untuk kelompok pertama yang mencapai ambang; sesudahnya harus lebih mirip, jadi
    // seri jatuh ke kelompok yang lebih besar (yang diproses lebih dulu).
    if (best === null ? score >= bestScore : score > bestScore) {
      best = cluster;
      bestScore = score;
    }
  }
  return best;
}

/** Kosinus dua vektor ternormalisasi = hasil kali titik. */
function cosine(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < n; i += 1) sum += a[i]! * b[i]!;
  return sum;
}

function toGroup(cluster: Cluster): SentenceGroup {
  const sentences = [...cluster.members].sort((a, b) => oldestFirst(b, a));
  const days = sentences.map((s) => s.occurredOn).sort();
  const lead = cluster.leader.members[0]!;
  return {
    id: lead.id,
    representative: lead.sentence,
    count: sentences.length,
    reasons: tally(sentences.map((s) => s.reason)).map(([reason, count]) => ({ reason, count })),
    intent: tally(present(sentences.map((s) => s.intent)))[0]?.[0] ?? null,
    topic: tally(present(sentences.map((s) => s.topic)))[0]?.[0] ?? null,
    firstOn: days[0]!,
    lastOn: days[days.length - 1]!,
    sentences,
  };
}

function present(values: readonly (string | null)[]): string[] {
  return values.filter((value): value is string => value !== null);
}

/** Hitungan per nilai, terbanyak dulu; seri diputus abjad supaya urutannya tetap. */
function tally<T extends string>(values: readonly T[]): [T, number][] {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function oldestFirst(a: StoredSentence, b: StoredSentence): number {
  return a.occurredOn.localeCompare(b.occurredOn) || a.id.localeCompare(b.id);
}

function byCountThenRecency(a: SentenceGroup, b: SentenceGroup): number {
  return b.count - a.count || b.lastOn.localeCompare(a.lastOn) || a.id.localeCompare(b.id);
}
