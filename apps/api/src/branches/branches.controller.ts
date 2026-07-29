import { Controller, Get, Request } from '@nestjs/common';
import { BranchesService } from './branches.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('branches')
export class BranchesController {
  constructor(private branchesService: BranchesService) {}

  @Get()
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getBranches(@Request() req: any) {
    return this.branchesService.getBranches(req.user.tenantId);
  }
}
