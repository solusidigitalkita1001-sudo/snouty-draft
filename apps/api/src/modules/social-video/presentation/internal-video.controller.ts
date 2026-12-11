/**
 * Layar "Video" back-office (P41-02): antrean video Instagram Pralon dan keputusan atasnya.
 *
 * Memeriksa dan memberi tag adalah pekerjaan `catalog_admin` (yang mengenal keluarga produk) dan
 * `admin`. Menarik sekarang hanya `admin`: itu memanggil layanan luar, dan satu tombol yang bisa
 * ditekan siapa pun adalah cara termudah menghabiskan batas laju akun.
 */
import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { Audited, USER_AUDIT } from '../../../shared/audit/audited.js';
import { INTERNAL_ROLES } from '../../../shared/auth/roles.js';
import { RequestValidationError, UnauthenticatedError } from '../../../shared/http/api-errors.js';
import {
  InternalRoleGuard,
  RequiresRole,
  type WithInternalActor,
} from '../../../shared/http/internal-role.guard.js';
import { SocialVideoReviewService } from '../application/social-video-review.service.js';
import { SocialVideoSyncService } from '../application/social-video-sync.service.js';
import { VIDEO_STATUSES, VIDEO_TOPICS, type ReviewProblem } from '../domain/social-video.js';

const BoardQuery = z.object({ status: z.enum(VIDEO_STATUSES).default('pending') }).strict();
const IdParam = z.object({ id: z.string().length(26) }).strict();
const ReviewDto = z
  .object({
    status: z.enum(VIDEO_STATUSES),
    families: z.array(z.string().min(1).max(80)).max(20),
    topics: z.array(z.enum(VIDEO_TOPICS)).max(VIDEO_TOPICS.length),
  })
  .strict();

/** Keputusan yang ditolak aturan pustaka; `details.reason` dipakai layar untuk menjelaskannya. */
export class VideoReviewRejectedError extends Error {
  readonly code = 'VALIDATION_FAILED' as const;
  readonly details: Readonly<Record<string, unknown>>;

  constructor(reason: ReviewProblem) {
    super('Ada isian yang belum sesuai.');
    this.name = 'VideoReviewRejectedError';
    this.details = { reason };
  }
}

@Controller('internal/videos')
@UseGuards(InternalRoleGuard)
export class InternalVideoController {
  constructor(
    private readonly review: SocialVideoReviewService,
    private readonly sync: SocialVideoSyncService,
  ) {}

  @Get()
  @RequiresRole(INTERNAL_ROLES.admin, INTERNAL_ROLES.catalogAdmin)
  async board(@Query() query: unknown) {
    return this.review.board(parse(BoardQuery, query).status);
  }

  @Audited(USER_AUDIT.videoReview)
  @Post(':id/review')
  @HttpCode(204)
  @RequiresRole(INTERNAL_ROLES.admin, INTERNAL_ROLES.catalogAdmin)
  async decide(
    @Param() params: unknown,
    @Body() body: unknown,
    @Req() request: WithInternalActor,
  ): Promise<void> {
    const actor = request.internalActor;
    if (actor === undefined) throw new UnauthenticatedError();
    const { id } = parse(IdParam, params);
    const outcome = await this.review.review(id, parse(ReviewDto, body), actor.id);
    if (outcome === 'not_found') throw new NotFoundException();
    if (outcome !== 'saved') throw new VideoReviewRejectedError(outcome);
  }

  /**
   * Menarik daftar video sekarang dan menjawab dengan hasilnya. Sampul dan saran tag menyusul
   * di latar — menunggunya di sini berarti menahan permintaan selama penyandi bekerja.
   */
  @Audited(USER_AUDIT.videoSync)
  @Post('sync')
  @RequiresRole(INTERNAL_ROLES.admin)
  async syncNow() {
    const outcome = await this.sync.sync();
    if (outcome.kind === 'ok') void this.sync.enrich();
    return outcome;
  }
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value ?? {});
  if (!result.success) {
    throw new RequestValidationError(result.error.issues.map((i) => i.path.join('.') || 'body'));
  }
  return result.data;
}
