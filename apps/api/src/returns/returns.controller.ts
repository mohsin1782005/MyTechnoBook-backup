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
import { Roles } from '../common/decorators/roles.decorator';

@Controller('returns')
export class ReturnsController {
  constructor(private returnsService: ReturnsService) {}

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

  // Reversal of Section 5.2's step-up on this one action (confirmed
  // deliberate, not an oversight - the rest of the 5.2 step-up ladder is
  // untouched: Order Void, Supplier Payment, Cheque Clear, Fixed Asset
  // Dispose, and PO Receive still require Admin approval for a Manager
  // caller). Both Admin and Manager can complete a return directly now,
  // with no separate approval step - same as approve/reject just above.
  @Post(':id/complete')
  @Roles('ADMIN', 'MANAGER')
  async completeReturn(@Request() req: any, @Param('id') id: string) {
    return this.returnsService.completeReturn(
      req.user.tenantId,
      id,
      req.user.id,
    );
  }
}
