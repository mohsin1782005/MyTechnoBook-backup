import { Module } from '@nestjs/common';
import { SuppliersController } from './suppliers.controller';
import { SuppliersService } from './suppliers.service';
import { AccountingModule } from '../accounting/accounting.module';
import { AuthModule } from '../auth/auth.module';
import { AuditLogModule } from '../audit-log/audit-log.module';

@Module({
  // Section 5.2: AuthModule for the shared requireStepUpForManager() check
  // on recordPayment. Tier 4 #3: AuditLogModule for the same batch-level
  // import logging customers.service.ts already added for its own bulk
  // import.
  imports: [AccountingModule, AuthModule, AuditLogModule],
  controllers: [SuppliersController],
  providers: [SuppliersService],
  exports: [SuppliersService],
})
export class SuppliersModule {}
