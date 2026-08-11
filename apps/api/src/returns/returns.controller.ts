import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  Query,
  Request,
} from '@nestjs/common';
import { ReturnsService } from './returns.service';
import { AuthService } from '../auth/auth.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('returns')
export class ReturnsController {
  constructor(
    private returnsService: ReturnsService,
    private authService: AuthService,
  ) {}

  @Post()
  @Roles('CASHIER', 'ADMIN', 'MANAGER')
  async createReturn(
    @Request() req: any,
    @Body()
    body: {
      orderId: string;
      reason: string;
      items: { productId: string; quantity: number }[];
    },
  ) {
    return this.returnsService.createReturn(
      req.user.tenantId,
      body.orderId,
      body.reason,
      req.user.id,
      body.items,
    );
  }

  @Get()
  @Roles('ADMIN', 'MANAGER')
  async getReturns(
    @Request() req: any,
    @Query('branchId') branchId?: string,
    @Query('status') status?: string,
  ) {
    return this.returnsService.getReturns(req.user.tenantId, branchId, status);
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getReturnById(@Request() req: any, @Param('id') id: string) {
    return this.returnsService.getReturnById(req.user.tenantId, id);
  }

  @Post(':id/approve')
  @Roles('ADMIN', 'MANAGER')
  async approveReturn(@Request() req: any, @Param('id') id: string) {
    return this.returnsService.approveReturn(req.user.tenantId, id);
  }

  @Post(':id/reject')
  @Roles('ADMIN', 'MANAGER')
  async rejectReturn(@Request() req: any, @Param('id') id: string) {
    return this.returnsService.rejectReturn(req.user.tenantId, id);
  }

  // Section 5.2: a Manager can create, approve, AND complete the same
  // return alone - restocking, reversing revenue, and refunding a credit
  // customer with zero second-person involvement. Completion (the step
  // that actually moves money/stock) now needs Admin approval; approve/
  // reject (above) stay ungated - they're a checkpoint, not the point
  // where anything irreversible happens.
  @Post(':id/complete')
  @Roles('ADMIN', 'MANAGER')
  async completeReturn(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body?: { adminStepUp?: { email?: string; password?: string } },
  ) {
    await this.authService.requireStepUpForManager(
      req.user.role,
      req.user.tenantId,
      body?.adminStepUp,
    );
    return this.returnsService.completeReturn(
      req.user.tenantId,
      id,
      req.user.id,
    );
  }
}
