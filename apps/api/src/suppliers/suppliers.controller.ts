import { Controller, Post, Get, Body, Param, Request } from '@nestjs/common';
import { SuppliersService } from './suppliers.service';
import { AuthService } from '../auth/auth.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('suppliers')
export class SuppliersController {
  constructor(
    private suppliersService: SuppliersService,
    private authService: AuthService,
  ) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  async createSupplier(
    @Request() req: any,
    @Body()
    body: {
      name: string;
      phone?: string;
      email?: string;
      address?: string;
      contactPerson?: string;
      paymentTerms?: string;
    },
  ) {
    return this.suppliersService.createSupplier(
      req.user.tenantId,
      body.name,
      body.phone,
      body.email,
      body.address,
      body.contactPerson,
      body.paymentTerms,
    );
  }

  @Get()
  @Roles('ADMIN', 'MANAGER')
  async getSuppliers(@Request() req: any) {
    return this.suppliersService.getSuppliers(req.user.tenantId);
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER')
  async getSupplierById(@Request() req: any, @Param('id') id: string) {
    return this.suppliersService.getSupplierById(req.user.tenantId, id);
  }

  @Post(':id/ledger/purchase')
  @Roles('ADMIN', 'MANAGER')
  async recordPurchase(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { amount: number; purchaseOrderId?: string; note?: string },
  ) {
    return this.suppliersService.recordPurchase(
      req.user.tenantId,
      id,
      body.amount,
      req.user.id,
      body.purchaseOrderId,
      body.note,
    );
  }

  // Section 5.2: real cash leaving the business to a supplier on a
  // Manager's word alone - now needs Admin approval instead.
  @Post(':id/ledger/payment')
  @Roles('ADMIN', 'MANAGER')
  async recordPayment(
    @Request() req: any,
    @Param('id') id: string,
    @Body()
    body: {
      amount: number;
      paymentMethod: string;
      note?: string;
      adminStepUp?: { email?: string; password?: string };
    },
  ) {
    await this.authService.requireStepUpForManager(
      req.user.role,
      req.user.tenantId,
      body.adminStepUp,
    );
    return this.suppliersService.recordPayment(
      req.user.tenantId,
      id,
      body.amount,
      body.paymentMethod,
      req.user.id,
      body.note,
    );
  }

  @Get(':id/ledger')
  @Roles('ADMIN', 'MANAGER')
  async getLedger(@Request() req: any, @Param('id') id: string) {
    return this.suppliersService.getLedger(req.user.tenantId, id);
  }
}
