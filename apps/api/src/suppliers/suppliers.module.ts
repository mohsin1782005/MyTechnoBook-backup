import { Module } from '@nestjs/common';
import { SuppliersController } from './suppliers.controller';
import { SuppliersService } from './suppliers.service';
import { AccountingModule } from '../accounting/accounting.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  // Section 5.2: AuthModule for the shared requireStepUpForManager() check
  // on recordPayment.
  imports: [AccountingModule, AuthModule],
  controllers: [SuppliersController],
  providers: [SuppliersService],
  exports: [SuppliersService],
})
export class SuppliersModule {}
