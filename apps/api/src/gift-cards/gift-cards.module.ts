import { Module } from '@nestjs/common';
import { GiftCardsController } from './gift-cards.controller';
import { GiftCardsService } from './gift-cards.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  // Section 5.1: AuthModule for the shared requireStepUpForCashier() check
  // on the standalone redeem endpoint.
  imports: [AuthModule],
  controllers: [GiftCardsController],
  providers: [GiftCardsService],
  exports: [GiftCardsService],
})
export class GiftCardsModule {}
