/** Angka pemakaian bulanan dibanding targetnya (P42-52). */
import { Module } from '@nestjs/common';
import { InternalRoleGuard } from '../../shared/http/internal-role.guard.js';
import { UsageService } from './application/usage.service.js';
import { USAGE_READER, type UsageReader } from './domain/usage.js';
import { usageReaderProvider } from './infrastructure/mysql-usage.reader.js';
import { InternalUsageController } from './presentation/internal-usage.controller.js';

const usageServiceProvider = {
  provide: UsageService,
  inject: [USAGE_READER],
  useFactory: (reader: UsageReader) => new UsageService(reader),
};

@Module({
  controllers: [InternalUsageController],
  providers: [usageReaderProvider, usageServiceProvider, InternalRoleGuard],
})
export class UsageModule {}
