import { Module } from '@nestjs/common';
import { LoyaltyController } from './loyalty.controller';
import { LoyaltyService } from './loyalty.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  // Section 5.1: AuthModule for the shared requireStepUpForCashier() check
  // on the standalone earn/redeem endpoints. orders.service.ts calls
  // LoyaltyService's earn/redeem methods directly (already step-up-gated at
  // the order level) - this only affects the controller's own HTTP routes.
  imports: [AuthModule],
  controllers: [LoyaltyController],
  providers: [LoyaltyService],
  exports: [LoyaltyService],
})
export class LoyaltyModule {}
