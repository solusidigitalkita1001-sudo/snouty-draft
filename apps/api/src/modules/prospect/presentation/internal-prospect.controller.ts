/**
 * Dashboard admin (P26-05, docs/PROSPECT_5A.md §4): papan prospek 5A, penugasan ke sales, dan tim sales.
 * `admin` dan `sales_reviewer` melihat semua dan menugaskan; menambah/mencabut anggota tim hanya `admin`.
 */
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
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
import { LeadService } from '../application/lead.service.js';
import { ProspectBoardService } from '../application/prospect-board.service.js';
import { prospectDto } from './prospect.dto.js';
import { PROSPECT_SORTS } from '../domain/prospect-board.js';
import { STAGES } from '../domain/prospect-stage.js';

const IdParam = z.object({ id: z.string().length(26) }).strict();
const BoardQuery = z
  .object({
    stage: z.enum(STAGES).optional(),
    priority: z.enum(['hot', 'warm', 'cold']).optional(),
    scale: z.enum(['house', 'building', 'district']).optional(),
    assignment: z.enum(['assigned', 'unassigned']).optional(),
    q: z.string().max(120).optional(),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(5).max(100).default(10),
    sort: z.enum(PROSPECT_SORTS).default('priority'),
    order: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict();
const AssignDto = z.object({ salesUserId: z.string().length(26) }).strict();
const GrantDto = z.object({ email: z.string().email().max(255) }).strict();

const BOARD_ROLES = [INTERNAL_ROLES.admin, INTERNAL_ROLES.salesReviewer] as const;

@Controller('internal')
@UseGuards(InternalRoleGuard)
export class InternalProspectController {
  constructor(
    private readonly board: ProspectBoardService,
    private readonly leads: LeadService,
  ) {}

  @Get('prospects')
  @RequiresRole(...BOARD_ROLES)
  async list(@Query() query: unknown) {
    const { page, pageSize, sort, order, ...filter } = parse(BoardQuery, query);
    const result = await this.board.board(filter, { page, pageSize, sort, order });
    return {
      funnel: result.funnel,
      priorities: result.priorities,
      matched: result.matched,
      contactable: result.contactable,
      page: result.page,
      pageSize: result.pageSize,
      items: result.items.map(prospectDto),
    };
  }

  @Audited(USER_AUDIT.prospectAssign)
  @Post('prospects/:id/assign')
  @HttpCode(204)
  @RequiresRole(...BOARD_ROLES)
  async assign(
    @Param() params: unknown,
    @Body() body: unknown,
    @Req() req: WithInternalActor,
  ): Promise<void> {
    const { id } = parse(IdParam, params);
    const { salesUserId } = parse(AssignDto, body);
    await this.leads.assign(id, salesUserId, actorId(req));
  }

  @Get('sales-team')
  @RequiresRole(...BOARD_ROLES)
  async team() {
    return { items: await this.board.salesTeam() };
  }

  @Audited(USER_AUDIT.salesGrant)
  @Post('sales-team')
  @HttpCode(204)
  @RequiresRole(INTERNAL_ROLES.admin)
  async grant(@Body() body: unknown, @Req() req: WithInternalActor): Promise<void> {
    const { email } = parse(GrantDto, body);
    await this.board.addSales(email, actorId(req));
  }

  @Audited(USER_AUDIT.salesRevoke)
  @Delete('sales-team/:id')
  @HttpCode(204)
  @RequiresRole(INTERNAL_ROLES.admin)
  async revoke(@Param() params: unknown, @Req() req: WithInternalActor): Promise<void> {
    const { id } = parse(IdParam, params);
    await this.leads.revokeSales(id, actorId(req));
  }
}

function actorId(req: WithInternalActor): string {
  const actor = req.internalActor;
  if (actor === undefined) throw new UnauthenticatedError();
  return actor.id;
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value ?? {});
  if (!result.success) {
    throw new RequestValidationError(result.error.issues.map((i) => i.path.join('.') || 'body'));
  }
  return result.data;
}
