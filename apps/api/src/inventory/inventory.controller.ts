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

  // Declared before @Get(':branchId') so the literal "branch" segment isn't matched
  // as a branch id (same reason 'product/:productId/branches' sits at the top).
  @Get('branch/:branchId')
  async getStockPaged(
    @Request() req: any,
    @Param('branchId') branchId: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    // Query params are strings; a non-numeric one must fall back to the default
    // rather than reaching Prisma as NaN.
    const toNumber = (v?: string) => {
      if (v === undefined) return undefined;
      const n = Number(v);
      return Number.isFinite(n) ? n : undefined;
    };

    return this.inventoryService.getStockByBranchPaged(
      req.user.tenantId,
      branchId,
      search,
      toNumber(page),
      toNumber(pageSize),
    );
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
    @Query('threshold') threshold?: string,
  ) {
    // Query params always arrive as strings. This was previously typed as `number`,
    // which TypeScript believed but Nest never enforced, so any caller that actually
    // passed ?threshold= sent "10" into a Prisma Int comparison and got a 500.
    const parsed = threshold === undefined ? undefined : Number(threshold);
    return this.inventoryService.getLowStock(
      req.user.tenantId,
      branchId,
      Number.isFinite(parsed) ? parsed : undefined,
    );
  }

  // UI-CRIT-06: inventory valuation report for one branch.
  @Get(':branchId/valuation')
  async getValuation(@Request() req: any, @Param('branchId') branchId: string) {
    return this.inventoryService.getValuation(req.user.tenantId, branchId);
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