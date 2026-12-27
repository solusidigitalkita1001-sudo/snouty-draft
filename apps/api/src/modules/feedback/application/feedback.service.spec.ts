/** P42-48 — hanya pemilik percakapan yang menilai, dan tim membaca tanpa kontak penanyanya. */
import { describe, expect, it, vi } from 'vitest';
import { ConversationNotFoundError } from '../../conversation/domain/conversation.errors.js';
import type { FeedbackRepository } from '../domain/feedback.js';
import { FeedbackService } from './feedback.service.js';

const NOW = new Date('2026-12-27T08:00:00.000Z');
const OWNER = { kind: 'guest', id: 'G'.repeat(26) } as const;
const ID = 'M'.repeat(26);

function setup() {
  const repository = {
    ownerOf: vi.fn(async () => OWNER),
    save: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    forConversation: vi.fn(async () => []),
    listDown: vi.fn(async () => [
      {
        messageId: ID,
        question: 'harga pipa berapa, wa saya 081234567890',
        answer: 'Hubungi distributor.',
        reason: 'incomplete' as const,
        createdAt: NOW,
      },
    ]),
    countSince: vi.fn(async () => ({ up: 3, down: 1 })),
    setHandled: vi.fn(async () => undefined),
  } satisfies FeedbackRepository;
  const conversations = { find: vi.fn(async () => ({}) as never) };
  return { repository, service: new FeedbackService(repository, conversations, () => NOW) };
}

describe('FeedbackService', () => {
  it('balasan milik orang lain dijawab tidak ada, dan tidak ada yang tersimpan', async () => {
    const { service, repository } = setup();
    const other = { kind: 'user', id: OWNER.id } as const;
    const rating = { messageId: ID, rating: 'up', reason: null } as const;
    await expect(service.rate(rating, other)).rejects.toBeInstanceOf(ConversationNotFoundError);
    await expect(service.withdraw(ID, other)).rejects.toBeInstanceOf(ConversationNotFoundError);
    expect(repository.save).not.toHaveBeenCalled();
    expect(repository.remove).not.toHaveBeenCalled();
  });

  it('alasan hanya ikut jempol bawah', async () => {
    const { service, repository } = setup();
    await service.rate({ messageId: ID, rating: 'up', reason: 'wrong' }, OWNER);
    expect(repository.save).toHaveBeenCalledWith(
      { messageId: ID, rating: 'up', reason: null },
      NOW,
    );
  });

  it('laporan tim: nomor telepon penanya tidak ikut', async () => {
    const { service } = setup();
    const report = await service.report(30, 'open');
    expect(report).toMatchObject({ days: 30, up: 3, down: 1 });
    expect(report.items[0]!.question).toContain('harga pipa berapa');
    expect(report.items[0]!.question).not.toContain('081234567890');
  });
});
