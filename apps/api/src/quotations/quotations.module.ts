import { Module } from '@nestjs/common';
import { QuotationsController } from './quotations.controller';
import { QuotationsService } from './quotations.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  // Section 5.1: AuthModule for the shared requireStepUpForCashier() check
  // on convertToOrder when paymentMethod is CREDIT.
  imports: [AuthModule],
  controllers: [QuotationsController],
  providers: [QuotationsService],
})
export class QuotationsModule {}
