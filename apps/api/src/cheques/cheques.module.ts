import { Module } from '@nestjs/common';
import { ChequesController } from './cheques.controller';
import { ChequesService } from './cheques.service';
import { CustomersModule } from '../customers/customers.module';
import { SuppliersModule } from '../suppliers/suppliers.module';

@Module({
  imports: [CustomersModule, SuppliersModule],
  controllers: [ChequesController],
  providers: [ChequesService],
})
export class ChequesModule {}
