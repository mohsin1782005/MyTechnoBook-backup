import { Module } from '@nestjs/common';
import { ChequesController } from './cheques.controller';
import { ChequesService } from './cheques.service';
import { CustomersModule } from '../customers/customers.module';
import { SuppliersModule } from '../suppliers/suppliers.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  // Section 5.2: AuthModule for the shared requireStepUpForManager() check
  // on clearCheque.
  imports: [CustomersModule, SuppliersModule, AuthModule],
  controllers: [ChequesController],
  providers: [ChequesService],
})
export class ChequesModule {}
