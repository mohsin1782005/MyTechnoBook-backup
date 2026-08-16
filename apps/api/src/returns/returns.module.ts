import { Module } from '@nestjs/common';
import { ReturnsController } from './returns.controller';
import { ReturnsService } from './returns.service';
import { AccountingModule } from '../accounting/accounting.module';
import { CustomersModule } from '../customers/customers.module';
import { AuditLogModule } from '../audit-log/audit-log.module';

// AuthModule was only ever imported here for the Manager->Admin step-up
// check on completeReturn (Section 5.2) - removed by explicit later
// request, so this module no longer needs it.
@Module({
  imports: [AccountingModule, CustomersModule, AuditLogModule],
  controllers: [ReturnsController],
  providers: [ReturnsService],
})
export class ReturnsModule {}
