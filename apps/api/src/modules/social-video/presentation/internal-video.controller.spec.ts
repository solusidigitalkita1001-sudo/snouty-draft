/**
 * P41-02 — pagar rute `/internal/videos`. Peran dibaca dari dekorator yang sebenarnya terpasang
 * dan dijalankan lewat `InternalRoleGuard` yang sebenarnya: rute yang lupa diberi peran, atau
 * diberi peran yang salah, gagal di sini.
 */
import { NotFoundException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { AUDITED } from '../../../shared/audit/audited.js';
import {
  NotEntitledError,
  RequestValidationError,
  UnauthenticatedError,
} from '../../../shared/http/api-errors.js';
import { InternalRoleGuard } from '../../../shared/http/internal-role.guard.js';
import type { SocialVideoReviewService } from '../application/social-video-review.service.js';
import type {
  SocialVideoSyncService,
  SyncOutcome,
} from '../application/social-video-sync.service.js';
import { InternalVideoController, VideoReviewRejectedError } from './internal-video.controller.js';
import { VideoThumbnailController } from './video-thumbnail.controller.js';

const ID = '01V1DE00000000000000000001';

type Handler = 'board' | 'decide' | 'syncNow';

function guardAllows(handler: Handler, roles: readonly string[] | null): boolean {
  const context = {
    getHandler: () => InternalVideoController.prototype[handler],
    getClass: () => InternalVideoController,
    switchToHttp: () => ({
      getRequest: () => (roles === null ? {} : { internalActor: { id: 'U', roles } }),
    }),
  } as unknown as ExecutionContext;
  return new InternalRoleGuard(new Reflector()).canActivate(context);
}

function controllerWith(options: { review?: string; sync?: SyncOutcome } = {}): {
  controller: InternalVideoController;
  calls: { review: unknown[][]; board: unknown[]; sync: number; enrich: number };
} {
  const calls = { review: [] as unknown[][], board: [] as unknown[], sync: 0, enrich: 0 };
  const review = {
    board: async (status: unknown) => {
      calls.board.push(status);
      return { status };
    },
    review: async (...args: unknown[]) => {
      calls.review.push(args);
      return options.review ?? 'saved';
    },
  } as unknown as SocialVideoReviewService;
  const sync = {
    sync: async () => {
      calls.sync += 1;
      return options.sync ?? { kind: 'ok', fetched: 3, added: 1 };
    },
    enrich: async () => {
      calls.enrich += 1;
    },
  } as unknown as SocialVideoSyncService;
  return { controller: new InternalVideoController(review, sync), calls };
}

const admin = { internalActor: { id: 'ADMIN', roles: ['admin'] } };
const decision = { status: 'approved', families: ['PVC AW'], topics: ['installation'] };

describe('pagar peran', () => {
  it.each(['board', 'decide', 'syncNow'] as const)(
    '%s menolak permintaan tanpa akun',
    (handler) => {
      expect(() => guardAllows(handler, null)).toThrow(UnauthenticatedError);
    },
  );

  it.each(['board', 'decide'] as const)('%s terbuka untuk admin dan catalog_admin', (handler) => {
    expect(guardAllows(handler, ['admin'])).toBe(true);
    expect(guardAllows(handler, ['catalog_admin'])).toBe(true);
  });

  it.each(['board', 'decide', 'syncNow'] as const)(
    '%s menolak peran internal lain — peran tidak diwariskan',
    (handler) => {
      for (const role of ['sales', 'sales_reviewer', 'technical_team', 'domain_expert']) {
        expect(() => guardAllows(handler, [role])).toThrow(NotEntitledError);
      }
      expect(() => guardAllows(handler, [])).toThrow(NotEntitledError);
    },
  );

  it('menarik sekarang hanya untuk admin', () => {
    expect(guardAllows('syncNow', ['admin'])).toBe(true);
    expect(() => guardAllows('syncNow', ['catalog_admin'])).toThrow(NotEntitledError);
  });

  it('setiap tulis masuk jejak audit', () => {
    const reflector = new Reflector();
    expect(reflector.get(AUDITED, InternalVideoController.prototype.decide)).toMatchObject({
      action: 'video.review',
    });
    expect(reflector.get(AUDITED, InternalVideoController.prototype.syncNow)).toMatchObject({
      action: 'video.sync',
    });
  });

  it('sampul tidak berada di bawah /internal dan tidak memakai guard peran', () => {
    expect(Reflect.getMetadata('path', VideoThumbnailController)).toBe('videos');
    expect(Reflect.getMetadata('__guards__', VideoThumbnailController)).toBeUndefined();
  });
});

describe('antrean', () => {
  it('tanpa parameter membuka yang menunggu diperiksa', async () => {
    const { controller, calls } = controllerWith();
    await controller.board({});
    expect(calls.board).toEqual(['pending']);
  });

  it('status di luar daftar dan parameter asing ditolak', async () => {
    const { controller } = controllerWith();
    await expect(controller.board({ status: 'deleted' })).rejects.toThrow(RequestValidationError);
    await expect(controller.board({ status: 'pending', limit: '5' })).rejects.toThrow(
      RequestValidationError,
    );
  });
});

describe('keputusan', () => {
  it('meneruskan keputusan beserta siapa yang memutuskan', async () => {
    const { controller, calls } = controllerWith();
    await controller.decide({ id: ID }, decision, admin);
    expect(calls.review).toEqual([[ID, decision, 'ADMIN']]);
  });

  it('tanpa aktor ditolak walau guard terlewati', async () => {
    const { controller, calls } = controllerWith();
    await expect(controller.decide({ id: ID }, decision, {})).rejects.toThrow(UnauthenticatedError);
    expect(calls.review).toEqual([]);
  });

  it.each([
    [{ ...decision, topics: ['harga'] }],
    [{ ...decision, status: 'published' }],
    [{ ...decision, caption: 'ganti keterangan' }],
    [{ status: 'approved' }],
  ])('badan yang tidak sesuai skema ditolak sebelum menyentuh pustaka: %j', async (body) => {
    const { controller, calls } = controllerWith();
    await expect(controller.decide({ id: ID }, body, admin)).rejects.toThrow(
      RequestValidationError,
    );
    expect(calls.review).toEqual([]);
  });

  it('video yang tidak ada → 404', async () => {
    const { controller } = controllerWith({ review: 'not_found' });
    await expect(controller.decide({ id: ID }, decision, admin)).rejects.toThrow(NotFoundException);
  });

  it('keluarga di luar katalog → galat validasi dengan sebabnya', async () => {
    const { controller } = controllerWith({ review: 'unknown_family' });
    const error = await controller.decide({ id: ID }, decision, admin).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(VideoReviewRejectedError);
    expect(error).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: { reason: 'unknown_family' },
    });
  });
});

describe('tarik sekarang', () => {
  it('menjawab hasil penarikan dan melanjutkan sampul serta saran di latar', async () => {
    const { controller, calls } = controllerWith();
    expect(await controller.syncNow()).toEqual({ kind: 'ok', fetched: 3, added: 1 });
    expect(calls.enrich).toBe(1);
  });

  it('tanpa akun tersambung tidak ada yang dilanjutkan', async () => {
    const { controller, calls } = controllerWith({ sync: { kind: 'not_connected' } });
    expect(await controller.syncNow()).toEqual({ kind: 'not_connected' });
    expect(calls.enrich).toBe(0);
  });
});
