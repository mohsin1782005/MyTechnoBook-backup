import { Module } from '@nestjs/common';
import { ProductSerialsController } from './product-serials.controller';
import { ProductSerialsService } from './product-serials.service';

@Module({
  controllers: [ProductSerialsController],
  providers: [ProductSerialsService],
})
export class ProductSerialsModule {}
