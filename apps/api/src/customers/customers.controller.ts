import { Controller, Post, Get, Patch, Body, Param, Query, Request } from '@nestjs/common';
import { CustomersService } from './customers.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('customers')
export class CustomersController {
  constructor(private customersService: CustomersService) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  async createCustomer(
    @Request() req: any,
    @Body() body: {
      name: string;
      phone?: string;
      idNumber?: string;
      creditLimit?: number;
    },
  ) {
    return this.customersService.createCustomer(
      req.user.tenantId,
      body.name,
      body.phone,
      body.idNumber,
      body.creditLimit,
    );
  }

  @Get()
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getCustomers(
    @Request() req: any,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.customersService.getCustomers(
      req.user.tenantId,
      search,
      page ? Number(page) : undefined,
      pageSize ? Number(pageSize) : undefined,
    );
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getCustomerById(@Request() req: any, @Param('id') id: string) {
    return this.customersService.getCustomerById(req.user.tenantId, id);
  }

  @Patch(':id')
  @Roles('ADMIN', 'MANAGER')
  async updateCustomer(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { name?: string; phone?: string; idNumber?: string; creditLimit?: number },
  ) {
    return this.customersService.updateCustomer(req.user.tenantId, id, body);
  }

  @Post(':id/ledger/credit-sale')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async recordCreditSale(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { amount: number; orderId?: string; note?: string },
  ) {
    return this.customersService.recordCreditSale(
      req.user.tenantId,
      id,
      body.amount,
      req.user.id,
      body.orderId,
      body.note,
    );
  }

  @Post(':id/ledger/payment')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async recordPayment(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { amount: number; paymentMethod: string; note?: string },
  ) {
    return this.customersService.recordPayment(
      req.user.tenantId,
      id,
      body.amount,
      body.paymentMethod,
      req.user.id,
      body.note,
    );
  }

  @Post(':id/ledger/correction')
  @Roles('ADMIN', 'MANAGER')
  async recordCorrection(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { direction: string; amount: number; note: string },
  ) {
    return this.customersService.recordCorrection(
      req.user.tenantId,
      id,
      body.direction,
      body.amount,
      req.user.id,
      body.note,
    );
  }

  @Get(':id/ledger')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async getLedger(@Request() req: any, @Param('id') id: string) {
    return this.customersService.getLedger(req.user.tenantId, id);
  }
}
