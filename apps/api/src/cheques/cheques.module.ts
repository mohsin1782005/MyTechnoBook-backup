import { Module } from '@nestjs/common';
import { ChequesController } from './cheques.controller';
import { ChequesService } from './cheques.service';
import { CustomersModule } from '../customers/customers.module';
import { SuppliersModule } from '../suppliers/suppliers.module';
import { AuthModule } from '../auth/auth.module';
import { AuditLogModule } from '../audit-log/audit-log.module';

@Module({
  // Section 5.2: AuthModule for the shared requireStepUpForManager() check
  // on clearCheque.
  imports: [CustomersModule, SuppliersModule, AuthModule, AuditLogModule],
  controllers: [ChequesController],
  providers: [ChequesService],
})
export class ChequesModule {}
