import { Controller, Get, Post, Body, Param, Query, Request } from '@nestjs/common';
import { InventoryService } from './inventory.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('inventory')
export class InventoryController {
  constructor(private inventoryService: InventoryService) {}

  @Get('product/:productId/branches')
  async getStockAcrossBranches(
    @Request() req: any,
    @Param('productId') productId: string,
  ) {
    return this.inventoryService.getStockAcrossBranches(req.user.tenantId, productId);
  }

  @Get(':branchId')
  async getStock(
    @Request() req: any,
    @Param('branchId') branchId: string,
  ) {
    return this.inventoryService.getStockByBranch(req.user.tenantId, branchId);
  }

  @Get(':branchId/low-stock')
  async getLowStock(
    @Request() req: any,
    @Param('branchId') branchId: string,
    @Query('threshold') threshold?: number,
  ) {
    return this.inventoryService.getLowStock(
      req.user.tenantId, branchId, threshold,
    );
  }

  @Post('adjust')
  @Roles('ADMIN', 'MANAGER')
  async adjustStock(
    @Request() req: any,
    @Body() body: {
      branchId: string;
      productId: string;
      quantity: number;
      movementType: string;
    },
  ) {
    return this.inventoryService.adjustStock(
      req.user.tenantId,
      body.branchId,
      body.productId,
      body.quantity,
      body.movementType,
      req.user.id,
    );
  }

  @Post('transfer')
  @Roles('ADMIN', 'MANAGER')
  async transferStock(
    @Request() req: any,
    @Body() body: {
      fromBranchId: string;
      toBranchId: string;
      productId: string;
      quantity: number;
    },
  ) {
    return this.inventoryService.transferStock(
      req.user.tenantId,
      body.fromBranchId,
      body.toBranchId,
      body.productId,
      body.quantity,
      req.user.id,
    );
  }
}