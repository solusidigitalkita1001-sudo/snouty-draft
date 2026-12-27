/** `/internal/usage` — layar "Target" (P42-52): angka sebulan dibanding target yang disetujui. */
import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { INTERNAL_ROLES } from '../../../shared/auth/roles.js';
import { RequestValidationError } from '../../../shared/http/api-errors.js';
import { InternalRoleGuard, RequiresRole } from '../../../shared/http/internal-role.guard.js';
import { UsageService, type UsageReport } from '../application/usage.service.js';

@Controller('internal/usage')
@UseGuards(InternalRoleGuard)
export class InternalUsageController {
  constructor(private readonly usage: UsageService) {}

  @Get()
  @RequiresRole(INTERNAL_ROLES.admin)
  async report(@Query('month') month?: unknown): Promise<UsageReport> {
    const report =
      month === undefined || typeof month === 'string' ? await this.usage.report(month) : null;
    if (report === null) throw new RequestValidationError(['month']);
    return report;
  }
}
