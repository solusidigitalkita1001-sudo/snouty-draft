/**
 * `/internal/feedback` — layar "Penilaian jawaban" (P42-48). Perannya sama dengan pertanyaan tak
 * terjawab: yang memutuskan perbaikannya dan yang mengisi pengetahuannya. Tidak ada nama penanya.
 */
import { Body, Controller, Get, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { Audited, USER_AUDIT } from '../../../shared/audit/audited.js';
import { INTERNAL_ROLES } from '../../../shared/auth/roles.js';
import { RequestValidationError } from '../../../shared/http/api-errors.js';
import { InternalRoleGuard, RequiresRole } from '../../../shared/http/internal-role.guard.js';
import { FeedbackService, type FeedbackReport } from '../application/feedback.service.js';

const ReportQuery = z
  .object({
    days: z.coerce
      .number()
      .refine((n) => n === 30 || n === 90)
      .default(90),
    view: z.enum(['open', 'handled']).default('open'),
  })
  .strict();
const HandledDto = z.object({ messageId: z.string().length(26), handled: z.boolean() }).strict();

@Controller('internal/feedback')
@UseGuards(InternalRoleGuard)
export class InternalFeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Get()
  @RequiresRole(INTERNAL_ROLES.admin, INTERNAL_ROLES.domainExpert)
  async report(@Query() query: unknown): Promise<FeedbackReport> {
    const { days, view } = parse(ReportQuery, query);
    return this.feedback.report(days, view);
  }

  @Audited(USER_AUDIT.feedbackHandled)
  @Post('handled')
  @HttpCode(204)
  @RequiresRole(INTERNAL_ROLES.admin, INTERNAL_ROLES.domainExpert)
  async setHandled(@Body() body: unknown): Promise<void> {
    const { messageId, handled } = parse(HandledDto, body);
    await this.feedback.setHandled(messageId, handled);
  }
}

function parse<S extends z.ZodTypeAny>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value ?? {});
  if (!result.success) {
    throw new RequestValidationError(result.error.issues.map((i) => i.path.join('.') || 'body'));
  }
  return result.data;
}
