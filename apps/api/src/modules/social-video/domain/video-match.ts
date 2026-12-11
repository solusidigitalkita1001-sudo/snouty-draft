/**
 * Pencocokan video — fungsi murni. docs/VIDEO_RECOMMENDATION.md §2.
 *
 * Yang masuk ke sini sudah TERSTRUKTUR: keluarga produk yang dibicarakan, topik yang diinginkan
 * (diturunkan `context` dari enum pemahaman), dan skor kemiripan pertanyaan–caption dari penyandi
 * teks. Tidak ada satu pun kalimat pengguna yang dibaca di berkas ini — memahami pertanyaan
 * adalah tugas penyandi, bukan daftar frasa (aturan proyek 2026-10-07).
 *
 * Urutan peringkat: tumpang-tindih keluarga → kecocokan topik → kemiripan makna → yang terbaru.
 * Bila tidak ada yang lolos pagar relevansi, hasilnya KOSONG: jawaban tanpa video lebih baik
 * daripada jawaban dengan video yang tidak nyambung.
 */
import type { LibraryVideo, VideoTopic } from './video-library.port.js';

/** Lebih dari dua, kartunya berhenti menjadi pelengkap jawaban dan mulai menjadi galeri. */
export const MAX_RECOMMENDED_VIDEOS = 2;

/**
 * Kemiripan kosinus minimum pertanyaan–caption ketika kemiripan itulah satu-satunya bukti di
 * samping tag (video tanpa tag keluarga, pertanyaan tanpa nama produk, atau video tanpa tag
 * topik).
 *
 * Angkanya diturunkan dari ambang katalog pemahaman yang sudah ditala di repo ini untuk penyandi
 * yang sama (0,65–0,74 untuk pertanyaan ↔ contoh pertanyaan), diturunkan satu langkah karena
 * caption lebih panjang dan bentuknya bukan pertanyaan. Ia BELUM ditala pada caption Pralon yang
 * sebenarnya — pustakanya belum ada saat ini ditulis. Cara menalanya: docs/VIDEO_RECOMMENDATION.md §5.
 */
export const SIMILARITY_BAR = 0.55;

/** Apa yang sedang dibicarakan, dalam bentuk yang bisa dicocokkan dengan tag video. */
export interface VideoAsk {
  /** Keluarga produk yang dibicarakan (kosakata, katalog, atau subjek percakapan). */
  readonly families: readonly string[];
  /** Topik video yang pas untuk pertanyaan ini; kosong berarti tidak ada video yang pas. */
  readonly topics: readonly VideoTopic[];
  /** Video yang sudah ditawarkan di percakapan ini — tidak ditawarkan dua kali. */
  readonly shown?: readonly string[];
}

export interface VideoCandidate {
  readonly video: LibraryVideo;
  /** Kemiripan pertanyaan–caption; `null` bila penyandi tidak tersedia atau caption belum tersandi. */
  readonly similarity: number | null;
}

export interface VideoMatch {
  readonly video: LibraryVideo;
  /** Topik yang membuatnya cocok — itu yang ditulis di kartu. */
  readonly topic: VideoTopic;
  readonly familyOverlap: number;
  readonly topicFit: boolean;
  readonly similarity: number | null;
}

/** Kunci keluarga dibandingkan tanpa peduli huruf besar dan spasi ganda ("PVC  AW" = "pvc aw"). */
function familyKey(family: string): string {
  return family.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * 1 = keluarga yang sama; 0,5 = satu nama memuat seluruh kata nama lainnya ("pvc" ↔ "pvc aw",
 * "fitting pvc" ↔ "pvc") — keluarga yang berkerabat, bukan yang sama; 0 = tidak bersinggungan.
 */
export function familyOverlap(asked: readonly string[], tagged: readonly string[]): number {
  let best = 0;
  for (const a of asked.map(familyKey)) {
    for (const t of tagged.map(familyKey)) {
      if (a === '' || t === '') continue;
      if (a === t) return 1;
      const aWords = a.split(' ');
      const tWords = t.split(' ');
      const within = (inner: readonly string[], outer: readonly string[]) =>
        inner.every((word) => outer.includes(word));
      if (within(aWords, tWords) || within(tWords, aWords)) best = 0.5;
    }
  }
  return best;
}

/**
 * Lolos pagar relevansi atau tidak, per video:
 *
 *   - tag topiknya ada tetapi bukan topik yang diinginkan → tidak;
 *   - pertanyaan DAN video sama-sama menyebut keluarga, tetapi tidak bersinggungan → tidak
 *     (video HDPE untuk pertanyaan PVC adalah video yang salah, semirip apa pun caption-nya);
 *   - keluarga bersinggungan dan topiknya pas → ya, tag staf sudah cukup sebagai bukti;
 *   - selain itu hanya bila kemiripan maknanya melewati `SIMILARITY_BAR`, dan video tanpa tag
 *     topik tetap butuh keluarga yang bersinggungan.
 */
function assess(ask: VideoAsk, candidate: VideoCandidate): VideoMatch | null {
  const { video, similarity } = candidate;
  const fitting = video.topics.filter((topic) => ask.topics.includes(topic));
  const topicFit = fitting.length > 0;
  if (video.topics.length > 0 && !topicFit) return null;

  const overlap = familyOverlap(ask.families, video.families);
  if (ask.families.length > 0 && video.families.length > 0 && overlap === 0) return null;

  const similar = similarity !== null && similarity >= SIMILARITY_BAR;
  const relevant = topicFit ? overlap > 0 || similar : overlap > 0 && similar;
  if (!relevant) return null;

  // Urutan topik yang diinginkan adalah urutan preferensi: yang pertama cocok yang ditulis.
  const topic = ask.topics.find((wanted) => fitting.includes(wanted)) ?? ask.topics[0]!;
  return { video, topic, familyOverlap: overlap, topicFit, similarity };
}

/** Dua angka di belakang koma: selisih di bawah itu adalah derau penyandi, bukan beda relevansi. */
function similarityRank(similarity: number | null): number {
  return similarity === null ? -1 : Math.round(similarity * 100);
}

export function matchVideos(ask: VideoAsk, candidates: readonly VideoCandidate[]): VideoMatch[] {
  if (ask.topics.length === 0) return [];
  const shown = new Set(ask.shown ?? []);
  return candidates
    .filter((candidate) => !shown.has(candidate.video.id))
    .map((candidate) => assess(ask, candidate))
    .filter((match): match is VideoMatch => match !== null)
    .sort(
      (a, b) =>
        b.familyOverlap - a.familyOverlap ||
        Number(b.topicFit) - Number(a.topicFit) ||
        similarityRank(b.similarity) - similarityRank(a.similarity) ||
        b.video.publishedAt.localeCompare(a.video.publishedAt),
    )
    .slice(0, MAX_RECOMMENDED_VIDEOS);
}

/**
 * Video yang masih mungkin lolos sebelum kemiripan dihitung — supaya penyandi tidak dipanggil
 * untuk pustaka yang seluruhnya sudah gugur di tag.
 */
export function plausibleVideos(
  ask: VideoAsk,
  videos: readonly LibraryVideo[],
): readonly LibraryVideo[] {
  if (ask.topics.length === 0) return [];
  const shown = new Set(ask.shown ?? []);
  return videos.filter((video) => {
    if (shown.has(video.id)) return false;
    if (video.topics.length > 0 && !video.topics.some((topic) => ask.topics.includes(topic)))
      return false;
    const overlap = familyOverlap(ask.families, video.families);
    if (ask.families.length > 0 && video.families.length > 0 && overlap === 0) return false;
    return video.topics.length > 0 || overlap > 0;
  });
}
