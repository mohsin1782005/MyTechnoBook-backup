import { Module } from '@nestjs/common';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { AccountingModule } from '../accounting/accounting.module';
import { CustomersModule } from '../customers/customers.module';
import { LoyaltyModule } from '../loyalty/loyalty.module';
import { GiftCardsModule } from '../gift-cards/gift-cards.module';
import { AuthModule } from '../auth/auth.module';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { CurrencyRatesModule } from '../currency-rates/currency-rates.module';

@Module({
  imports: [
    AccountingModule,
    CustomersModule,
    LoyaltyModule,
    GiftCardsModule,
    AuthModule,
    AuditLogModule,
    CurrencyRatesModule,
  ],
  controllers: [OrdersController],
  providers: [OrdersService],
  // Milestone 5: AiDashboardModule reuses getSalesSummary/getTopProducts/
  // getRevenueByBranch/getSalesByCashier directly instead of the chatbot
  // making HTTP calls to its own API - same cross-module pattern as
  // InventoryModule exporting InventoryService for ProductsModule.
  exports: [OrdersService],
})
export class OrdersModule {}
