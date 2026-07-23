import { Controller, Post, Get, Body, Param, Query, Request } from '@nestjs/common';
import { StockTransfersService } from './stock-transfers.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('stock-transfers')
export class StockTransfersController {
  constructor(private stockTransfersService: StockTransfersService) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  async initiateTransfer(
    @Request() req: any,
    @Body() body: {
      fromBranchId: string;
      toBranchId: string;
      productId: string;
      quantity: number;
    },
  ) {
    return this.stockTransfersService.initiateTransfer(
      req.user.tenantId,
      body.fromBranchId,
      body.toBranchId,
      body.productId,
      body.quantity,
      req.user.id,
    );
  }

  @Get()
  @Roles('ADMIN', 'MANAGER')
  async getTransfers(
    @Request() req: any,
    @Query('branchId') branchId?: string,
    @Query('status') status?: string,
  ) {
    return this.stockTransfersService.getTransfers(req.user.tenantId, branchId, status);
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER')
  async getTransferById(@Request() req: any, @Param('id') id: string) {
    return this.stockTransfersService.getTransferById(req.user.tenantId, id);
  }

  @Post(':id/dispatch')
  @Roles('ADMIN', 'MANAGER')
  async dispatchTransfer(@Request() req: any, @Param('id') id: string) {
    return this.stockTransfersService.dispatchTransfer(req.user.tenantId, id, req.user.id);
  }

  @Post(':id/receive')
  @Roles('ADMIN', 'MANAGER')
  async receiveTransfer(@Request() req: any, @Param('id') id: string) {
    return this.stockTransfersService.receiveTransfer(req.user.tenantId, id, req.user.id);
  }

  @Post(':id/cancel')
  @Roles('ADMIN', 'MANAGER')
  async cancelTransfer(@Request() req: any, @Param('id') id: string) {
    return this.stockTransfersService.cancelTransfer(req.user.tenantId, id, req.user.id);
  }
}
