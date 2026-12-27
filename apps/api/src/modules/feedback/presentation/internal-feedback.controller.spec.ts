/** P42-48 — peran yang boleh membuka penilaian jawaban, dan masukan yang ketat. */
import { describe, expect, it, vi } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { INTERNAL_ROLES, type InternalRole } from '../../../shared/auth/roles.js';
import { NotEntitledError, RequestValidationError } from '../../../shared/http/api-errors.js';
import { InternalRoleGuard } from '../../../shared/http/internal-role.guard.js';
import type { FeedbackService } from '../application/feedback.service.js';
import { FeedbackController } from './feedback.controller.js';
import { InternalFeedbackController } from './internal-feedback.controller.js';

function allows(method: 'report' | 'setHandled', role: InternalRole): boolean {
  const request = { internalActor: { id: 'U'.repeat(26), roles: [role] }, headers: {} };
  const context = {
    getHandler: () => InternalFeedbackController.prototype[method],
    getClass: () => InternalFeedbackController,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  try {
    return new InternalRoleGuard(new Reflector()).canActivate(context);
  } catch (error) {
    if (error instanceof NotEntitledError) return false;
    throw error;
  }
}

describe('feedback', () => {
  it.each(['report', 'setHandled'] as const)('%s: hanya admin dan ahli domain', (method) => {
    const allowed = Object.values(INTERNAL_ROLES).filter((role) => allows(method, role));
    expect([...allowed].sort()).toEqual([INTERNAL_ROLES.admin, INTERNAL_ROLES.domainExpert].sort());
  });

  it('nilai dan alasan di luar daftar ditolak', async () => {
    const service = { rate: vi.fn(async () => undefined) } as unknown as FeedbackService;
    const controller = new FeedbackController(service);
    const messageId = 'M'.repeat(26);
    for (const body of [
      { messageId, rating: 'meh' },
      { messageId, rating: 'down', reason: 'teks bebas' },
      { messageId: 'x', rating: 'up' },
    ]) {
      await expect(controller.rate(body, {} as never)).rejects.toBeInstanceOf(
        RequestValidationError,
      );
    }
    expect(service.rate).not.toHaveBeenCalled();
  });
});
