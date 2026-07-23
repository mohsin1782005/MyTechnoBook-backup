import { Module } from '@nestjs/common';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { AccountingModule } from '../accounting/accounting.module';
import { CustomersModule } from '../customers/customers.module';
import { LoyaltyModule } from '../loyalty/loyalty.module';

@Module({
  imports: [AccountingModule, CustomersModule, LoyaltyModule],
  controllers: [OrdersController],
  providers: [OrdersService],
})
export class OrdersModule {}