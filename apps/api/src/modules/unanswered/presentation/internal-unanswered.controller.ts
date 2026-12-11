/**
 * `GET /internal/unanswered` dan `POST /internal/unanswered/handled` — layar "Pertanyaan tak
 * terjawab" (P41-01).
 *
 * Dibuka `admin` dan `domain_expert`: yang pertama memutuskan topik mana yang dikerjakan, yang
 * kedua yang mengisi pengetahuannya. Sales tidak ikut — tidak ada orang di balik baris-baris ini
 * untuk dihubungi, dan memang tidak boleh ada.
 */
import { Body, Controller, Get, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { Audited, USER_AUDIT } from '../../../shared/audit/audited.js';
import { INTERNAL_ROLES } from '../../../shared/auth/roles.js';
import { RequestValidationError } from '../../../shared/http/api-errors.js';
import { InternalRoleGuard, RequiresRole } from '../../../shared/http/internal-role.guard.js';
import { UnansweredService } from '../application/unanswered.service.js';

/** Dua jendela saja: masa simpannya sembilan puluh hari, jadi tidak ada yang lebih panjang. */
const ReportQuery = z
  .object({
    days: z.coerce
      .number()
      .refine((n) => n === 30 || n === 90)
      .default(90),
    view: z.enum(['open', 'handled']).default('open'),
  })
  .strict();

const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;

const HandledDto = z
  .object({
    sentenceIds: z.array(z.string().regex(ULID)).min(1).max(1500),
    handled: z.boolean(),
  })
  .strict();

@Controller('internal/unanswered')
@UseGuards(InternalRoleGuard)
export class InternalUnansweredController {
  constructor(private readonly unanswered: UnansweredService) {}

  @Get()
  @RequiresRole(INTERNAL_ROLES.admin, INTERNAL_ROLES.domainExpert)
  async report(@Query() query: unknown) {
    const { days, view } = parse(ReportQuery, query);
    return this.unanswered.report(days, view);
  }

  @Audited(USER_AUDIT.unansweredHandled)
  @Post('handled')
  @HttpCode(204)
  @RequiresRole(INTERNAL_ROLES.admin, INTERNAL_ROLES.domainExpert)
  async setHandled(@Body() body: unknown): Promise<void> {
    const { sentenceIds, handled } = parse(HandledDto, body);
    await this.unanswered.setHandled(sentenceIds, handled);
  }
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value ?? {});
  if (!result.success) {
    throw new RequestValidationError(result.error.issues.map((i) => i.path.join('.') || 'body'));
  }
  return result.data;
}
