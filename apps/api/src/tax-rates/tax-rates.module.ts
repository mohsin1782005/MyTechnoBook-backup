import { Module } from '@nestjs/common';
import { TaxRatesController } from './tax-rates.controller';
import { TaxRatesService } from './tax-rates.service';
import { AuditLogModule } from '../audit-log/audit-log.module';

@Module({
  imports: [AuditLogModule],
  controllers: [TaxRatesController],
  providers: [TaxRatesService],
  // Tax build (Tier 1): orders.service.ts resolves each item's tax rate via
  // a plain Product.taxRate include (Prisma relation, not this service) -
  // see createOrder - so nothing currently imports this export. Exported
  // anyway, cheap, matches the established cross-module pattern
  // (OrdersModule, BranchesModule) for whatever needs it directly later
  // (e.g. the tax report).
  exports: [TaxRatesService],
})
export class TaxRatesModule {}
