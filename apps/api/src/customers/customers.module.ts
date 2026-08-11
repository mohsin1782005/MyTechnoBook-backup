import { Module } from '@nestjs/common';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';
import { AccountingModule } from '../accounting/accounting.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  // Section 5.1: AuthModule for the shared requireStepUpForCashier() check
  // on recordCreditSale.
  imports: [AccountingModule, AuthModule],
  controllers: [CustomersController],
  providers: [CustomersService],
  exports: [CustomersService],
})
export class CustomersModule {}
