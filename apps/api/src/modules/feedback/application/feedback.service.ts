/**
 * Jempol per balasan (P42-48). Yang boleh menilai hanya pemilik percakapannya; yang dibaca tim
 * hanya pertanyaan dan jawabannya, dengan kontak diredaksi dan tanpa siapa penanyanya.
 */
import { ConversationNotFoundError } from '../../conversation/domain/conversation.errors.js';
import type { ConversationService } from '../../conversation/application/conversation.service.js';
import type { ConversationOwner } from '../../conversation/domain/conversation.repository.js';
import { redactContact } from '../../unanswered/domain/contact-redaction.js';
import type { FeedbackReason, FeedbackRepository, MessageRating } from '../domain/feedback.js';

const DAY_MS = 86_400_000;
export const FEEDBACK_LIST_LIMIT = 100;

export interface FeedbackReport {
  readonly days: number;
  readonly up: number;
  readonly down: number;
  readonly items: readonly {
    readonly messageId: string;
    readonly question: string | null;
    readonly answer: string;
    readonly reason: FeedbackReason | null;
    readonly createdAt: string;
  }[];
}

export class FeedbackService {
  constructor(
    private readonly repository: FeedbackRepository,
    private readonly conversations: Pick<ConversationService, 'find'>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async rate(rating: MessageRating, actor: ConversationOwner): Promise<void> {
    await this.owned(rating.messageId, actor);
    // Alasan hanya menjelaskan jempol bawah.
    const reason = rating.rating === 'down' ? rating.reason : null;
    await this.repository.save({ ...rating, reason }, this.now());
  }

  async withdraw(messageId: string, actor: ConversationOwner): Promise<void> {
    await this.owned(messageId, actor);
    await this.repository.remove(messageId);
  }

  async forConversation(
    conversationId: string,
    actor: ConversationOwner,
  ): Promise<readonly MessageRating[]> {
    await this.conversations.find(conversationId, actor);
    return this.repository.forConversation(conversationId);
  }

  async report(days: number, view: 'open' | 'handled'): Promise<FeedbackReport> {
    const since = new Date(this.now().getTime() - days * DAY_MS);
    const [counts, entries] = await Promise.all([
      this.repository.countSince(since),
      this.repository.listDown(since, view === 'handled', FEEDBACK_LIST_LIMIT),
    ]);
    return {
      days,
      ...counts,
      items: entries.map((entry) => ({
        messageId: entry.messageId,
        question: entry.question === null ? null : redactContact(entry.question),
        answer: redactContact(entry.answer),
        reason: entry.reason,
        createdAt: entry.createdAt.toISOString(),
      })),
    };
  }

  async setHandled(messageId: string, handled: boolean): Promise<void> {
    await this.repository.setHandled(messageId, handled ? this.now() : null);
  }

  /** Balasan orang lain dijawab "tidak ada", sama seperti percakapannya. */
  private async owned(messageId: string, actor: ConversationOwner): Promise<void> {
    const owner = await this.repository.ownerOf(messageId);
    if (owner === null || owner.kind !== actor.kind || owner.id !== actor.id) {
      throw new ConversationNotFoundError(messageId);
    }
  }
}
