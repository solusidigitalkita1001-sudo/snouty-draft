/** Penilaian pengguna atas satu balasan (P42-48). Alasannya kosakata tertutup, bukan teks bebas. */
export const FEEDBACK_RATINGS = ['up', 'down'] as const;
export type FeedbackRating = (typeof FEEDBACK_RATINGS)[number];

export const FEEDBACK_REASONS = ['wrong', 'off_topic', 'incomplete', 'unclear'] as const;
export type FeedbackReason = (typeof FEEDBACK_REASONS)[number];

export interface MessageRating {
  readonly messageId: string;
  readonly rating: FeedbackRating;
  readonly reason: FeedbackReason | null;
}

/** Pemilik balasan yang dinilai; hanya balasan asisten di percakapan yang belum dihapus. */
export interface RatedMessageOwner {
  readonly kind: 'user' | 'guest';
  readonly id: string;
}

export interface FeedbackEntry {
  readonly messageId: string;
  readonly question: string | null;
  readonly answer: string;
  readonly reason: FeedbackReason | null;
  readonly createdAt: Date;
}

export const FEEDBACK_REPOSITORY = Symbol('FEEDBACK_REPOSITORY');

export interface FeedbackRepository {
  ownerOf(messageId: string): Promise<RatedMessageOwner | null>;
  save(rating: MessageRating, now: Date): Promise<void>;
  remove(messageId: string): Promise<void>;
  forConversation(conversationId: string): Promise<readonly MessageRating[]>;
  /** Balasan berjempol bawah beserta pertanyaannya, terbaru dulu. */
  listDown(since: Date, handled: boolean, limit: number): Promise<readonly FeedbackEntry[]>;
  countSince(since: Date): Promise<Readonly<Record<FeedbackRating, number>>>;
  setHandled(messageId: string, handledAt: Date | null): Promise<void>;
}
