import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  Query,
  Request,
} from '@nestjs/common';
import { QuotationsService } from './quotations.service';
import { AuthService } from '../auth/auth.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('quotations')
export class QuotationsController {
  constructor(
    private quotationsService: QuotationsService,
    private authService: AuthService,
  ) {}

  @Post()
  @Roles('CASHIER', 'ADMIN', 'MANAGER')
  async createQuotation(
    @Request() req: any,
    @Body()
    body: {
      branchId: string;
      customerId?: string;
      items: { productId: string; quantity: number; unitPrice: number }[];
    },
  ) {
    return this.quotationsService.createQuotation(
      req.user.tenantId,
      body.branchId,
      req.user.id,
      body.customerId,
      body.items,
    );
  }

  // Section 14.1: CASHIER added - previously ADMIN/MANAGER-only, which left a
  // Cashier no way to find their own past unconverted draft quotations again.
  // Scoped to their own quotations only (see the service); ADMIN/MANAGER
  // behavior is unchanged (createdBy stays undefined for them, same full
  // branch/tenant view as before).
  @Get()
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getQuotations(
    @Request() req: any,
    @Query('branchId') branchId?: string,
    @Query('status') status?: string,
  ) {
    return this.quotationsService.getQuotations(
      req.user.tenantId,
      branchId,
      status,
      req.user.role === 'CASHIER' ? req.user.id : undefined,
    );
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getQuotationById(@Request() req: any, @Param('id') id: string) {
    return this.quotationsService.getQuotationById(req.user.tenantId, id);
  }

  // Section 5.1: convertToOrder creates the Order via its own code path in
  // quotations.service.ts, not orders.service.ts's createOrder - so it
  // never went through that method's CREDIT step-up check at all. Gated
  // here the same way: only when a CASHIER converts to a CREDIT sale, same
  // condition createOrder itself uses. (This endpoint has no gift-card/
  // loyalty-redemption params to gate - convertToOrder doesn't support
  // either.) The missing accounting/ledger/loyalty integration on this same
  // path is a separate, bigger bug - logged under Section 10, not fixed here.
  @Post(':id/convert')
  @Roles('CASHIER', 'ADMIN', 'MANAGER')
  async convertToOrder(
    @Request() req: any,
    @Param('id') id: string,
    @Body()
    body: {
      tillId: string;
      paymentMethod: string;
      managerStepUp?: { email?: string; password?: string };
    },
  ) {
    if (req.user.role === 'CASHIER' && body.paymentMethod === 'CREDIT') {
      await this.authService.requireStepUpForCashier(
        req.user.role,
        req.user.tenantId,
        body.managerStepUp,
      );
    }
    return this.quotationsService.convertToOrder(
      req.user.tenantId,
      id,
      body.tillId,
      req.user.id,
      body.paymentMethod,
    );
  }
}
