import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { AdminModule } from './admin/admin.module';
import { BranchesModule } from './branches/branches.module';
import { StaffModule } from './staff/staff.module';
import { ProductsModule } from './products/products.module';
import { InventoryModule } from './inventory/inventory.module';
import { OrdersModule } from './orders/orders.module';
import { QuotationsModule } from './quotations/quotations.module';
import { StockTransfersModule } from './stock-transfers/stock-transfers.module';
import { CustomersModule } from './customers/customers.module';
import { AccountingModule } from './accounting/accounting.module';
import { SuppliersModule } from './suppliers/suppliers.module';
import { PurchaseOrdersModule } from './purchase-orders/purchase-orders.module';
import { ReturnsModule } from './returns/returns.module';
import { UnitsOfMeasureModule } from './units-of-measure/units-of-measure.module';
import { LoyaltyModule } from './loyalty/loyalty.module';
import { ProductSerialsModule } from './product-serials/product-serials.module';
import { ProductBatchesModule } from './product-batches/product-batches.module';
import { ChequesModule } from './cheques/cheques.module';
import { PromotionsModule } from './promotions/promotions.module';
import { GiftCardsModule } from './gift-cards/gift-cards.module';
import { FixedAssetsModule } from './fixed-assets/fixed-assets.module';
import { FiscalPeriodsModule } from './fiscal-periods/fiscal-periods.module';
import { BankReconciliationModule } from './bank-reconciliation/bank-reconciliation.module';
import { BudgetsModule } from './budgets/budgets.module';
import { RecurringTransactionsModule } from './recurring-transactions/recurring-transactions.module';
import { AuditLogModule } from './audit-log/audit-log.module';
import { AiDashboardModule } from './ai-dashboard/ai-dashboard.module';
import { TaxRatesModule } from './tax-rates/tax-rates.module';
import { OpeningBalancesModule } from './opening-balances/opening-balances.module';
import { CurrencyRatesModule } from './currency-rates/currency-rates.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    // HIGH-01: a sane app-wide default (100 req/min/IP) so nothing was
    // unthrottled before; auth.controller.ts layers a much tighter
    // 5-req/60s limit on login/register specifically via @Throttle().
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60_000,
        limit: 100,
      },
    ]),
    PrismaModule,
    AuthModule,
    AdminModule,
    BranchesModule,
    StaffModule,
    ProductsModule,
    InventoryModule,
    OrdersModule,
    QuotationsModule,
    StockTransfersModule,
    CustomersModule,
    AccountingModule,
    SuppliersModule,
    PurchaseOrdersModule,
    ReturnsModule,
    UnitsOfMeasureModule,
    LoyaltyModule,
    ProductSerialsModule,
    ProductBatchesModule,
    ChequesModule,
    PromotionsModule,
    GiftCardsModule,
    FixedAssetsModule,
    FiscalPeriodsModule,
    BankReconciliationModule,
    BudgetsModule,
    RecurringTransactionsModule,
    AuditLogModule,
    AiDashboardModule,
    TaxRatesModule,
    CurrencyRatesModule,
    OpeningBalancesModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}