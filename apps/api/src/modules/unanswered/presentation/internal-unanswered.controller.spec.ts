/**
 * P41-01 — `/internal/unanswered` hanya untuk `admin` dan `domain_expert`, dan masukannya ketat.
 * Guard dan `Reflector` sungguhan atas controller sungguhan: yang diuji adalah metadata peran
 * yang benar-benar terpasang di method-nya.
 */
import { describe, expect, it, vi } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { INTERNAL_ROLES, type InternalRole } from '../../../shared/auth/roles.js';
import { NotEntitledError, RequestValidationError } from '../../../shared/http/api-errors.js';
import { InternalRoleGuard } from '../../../shared/http/internal-role.guard.js';
import type { UnansweredService } from '../application/unanswered.service.js';
import { InternalUnansweredController } from './internal-unanswered.controller.js';

function allows(method: 'report' | 'setHandled', role: InternalRole): boolean {
  const request = { internalActor: { id: 'U'.repeat(26), roles: [role] }, headers: {} };
  const context = {
    getHandler: () => InternalUnansweredController.prototype[method],
    getClass: () => InternalUnansweredController,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  try {
    return new InternalRoleGuard(new Reflector()).canActivate(context);
  } catch (error) {
    if (error instanceof NotEntitledError) return false;
    throw error;
  }
}

function controller() {
  const service = {
    report: vi.fn(async () => ({ groups: [] })),
    setHandled: vi.fn(async () => 2),
  };
  return {
    service,
    controller: new InternalUnansweredController(service as unknown as UnansweredService),
  };
}

const ID = '01JF0000000000000000000000';

describe('InternalUnansweredController — peran', () => {
  it.each(['report', 'setHandled'] as const)('%s: admin dan domain_expert boleh', (method) => {
    expect(allows(method, INTERNAL_ROLES.admin)).toBe(true);
    expect(allows(method, INTERNAL_ROLES.domainExpert)).toBe(true);
  });

  it.each(['report', 'setHandled'] as const)('%s: peran lain ditolak', (method) => {
    for (const role of Object.values(INTERNAL_ROLES)) {
      if (role === INTERNAL_ROLES.admin || role === INTERNAL_ROLES.domainExpert) continue;
      expect(allows(method, role)).toBe(false);
    }
  });
});

describe('InternalUnansweredController — masukan', () => {
  it('tanpa parameter: sembilan puluh hari, yang belum ditangani', async () => {
    const { controller: c, service } = controller();
    await c.report({});
    expect(service.report).toHaveBeenCalledWith(90, 'open');
  });

  it('jendela 30 atau 90 saja; tampilan open atau handled saja; kunci asing ditolak', async () => {
    const { controller: c, service } = controller();
    await c.report({ days: '30', view: 'handled' });
    expect(service.report).toHaveBeenCalledWith(30, 'handled');
    await expect(c.report({ days: '365' })).rejects.toBeInstanceOf(RequestValidationError);
    await expect(c.report({ view: 'all' })).rejects.toBeInstanceOf(RequestValidationError);
    await expect(c.report({ userId: 'x' })).rejects.toBeInstanceOf(RequestValidationError);
  });

  it('menandai: daftar id kalimat dan arah tandanya', async () => {
    const { controller: c, service } = controller();
    await c.setHandled({ sentenceIds: [ID], handled: true });
    expect(service.setHandled).toHaveBeenCalledWith([ID], true);
  });

  it('menandai: daftar kosong, id yang bukan id, atau tanpa arah ditolak', async () => {
    const { controller: c, service } = controller();
    for (const body of [
      { sentenceIds: [], handled: true },
      { sentenceIds: ["x' OR 1=1"], handled: true },
      { sentenceIds: [ID] },
      { sentenceIds: [ID], handled: true, note: 'x' },
      undefined,
    ]) {
      await expect(c.setHandled(body)).rejects.toBeInstanceOf(RequestValidationError);
    }
    expect(service.setHandled).not.toHaveBeenCalled();
  });
});
