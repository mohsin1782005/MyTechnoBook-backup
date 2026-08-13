import { Module } from '@nestjs/common';
import { BranchesController } from './branches.controller';
import { BranchesService } from './branches.service';

@Module({
  controllers: [BranchesController],
  providers: [BranchesService],
  // Milestone 5: AiDashboardModule needs the tenant's real branch names/ids
  // for classification (resolving a branch mentioned in a question) - same
  // cross-module export pattern as OrdersModule.
  exports: [BranchesService],
})
export class BranchesModule {}
