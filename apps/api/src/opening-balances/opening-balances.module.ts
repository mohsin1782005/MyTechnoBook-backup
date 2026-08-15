import { Module } from '@nestjs/common';
import { OpeningBalancesController } from './opening-balances.controller';
import { OpeningBalancesService } from './opening-balances.service';
import { AccountingModule } from '../accounting/accounting.module';
import { CustomersModule } from '../customers/customers.module';
import { SuppliersModule } from '../suppliers/suppliers.module';

// A standalone module (not folded into AccountingModule) specifically to
// avoid a circular import: CustomersModule and SuppliersModule both already
// import AccountingModule, so AccountingModule importing them back would
// cycle. This module sits one layer above all three instead, importing
// each one-directionally - same shape as AiDashboardModule importing
// OrdersModule + BranchesModule for its own orchestration.
@Module({
  imports: [AccountingModule, CustomersModule, SuppliersModule],
  controllers: [OpeningBalancesController],
  providers: [OpeningBalancesService],
})
export class OpeningBalancesModule {}
