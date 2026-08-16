import {
  Controller,
  Post,
  Get,
  Patch,
  Body,
  Param,
  Query,
  Request,
  BadRequestException,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import {
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  MinLength,
} from 'class-validator';
import { CustomersService } from './customers.service';
import { AuthService } from '../auth/auth.service';
import { Roles } from '../common/decorators/roles.decorator';
import { BlockedDuringTrial } from '../common/decorators/blocked-during-trial.decorator';

// Tier 4 #3: 5MB is generous for a customer list (products' import has no
// cap here since it streams to disk instead of memory - see
// csv-parse-buffer.util.ts's comment for why this one is memory-backed and
// therefore does need one).
const CSV_IMPORT_MAX_FILE_BYTES = 5 * 1024 * 1024;

// MED-01: customer/ledger endpoints are ADMIN/MANAGER/CASHIER-reachable and
// move real money figures, so they're one of the "highest-risk inputs"
// batches called out for this pass alongside auth and staff.
class CreateCustomerDto {
  @IsString()
  @MinLength(1)
  name!: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  idNumber?: string;

  // Section 4.1: optional, additive - never required.
  @IsOptional()
  @IsString()
  address?: string;

  // Previously only checked >= 0 on update, never on create - closes that gap.
  @IsOptional()
  @IsNumber()
  @Min(0)
  creditLimit?: number;
}

class UpdateCustomerDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  idNumber?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  creditLimit?: number;
}

class RecordCreditSaleDto {
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @IsOptional()
  @IsString()
  orderId?: string;

  @IsOptional()
  @IsString()
  note?: string;

  // Section 5.1: required only when the caller is a CASHIER - enforced in
  // requireStepUpForCashier(), not here, since "required" is conditional on
  // the caller's role. Same undecorated-plain-type pattern orders.controller.ts
  // already uses for this exact field (whitelist mode is deliberately off
  // app-wide, so this isn't stripped).
  managerStepUp?: { email?: string; password?: string };
}

class RecordPaymentDto {
  @IsNumber()
  @Min(0.01)
  amount!: number;

  // CREDIT excluded deliberately - that's what accrues the debt via
  // recordCreditSale, not a way to pay it down.
  @IsIn(['CASH', 'CARD', 'BANK'])
  paymentMethod!: string;

  @IsOptional()
  @IsString()
  note?: string;
}

class RecordCorrectionDto {
  @IsIn(['DEBIT', 'CREDIT'])
  direction!: string;

  @IsNumber()
  @Min(0.01)
  amount!: number;

  // Required (unlike the optional note on a real charge/payment) - a
  // correction needs to explain why it exists. Service layer already
  // enforces this too; kept here as well so a bad request is rejected
  // before any business logic runs.
  @IsString()
  @MinLength(1)
  note!: string;
}

@Controller('customers')
export class CustomersController {
  constructor(
    private customersService: CustomersService,
    private authService: AuthService,
  ) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  async createCustomer(@Request() req: any, @Body() body: CreateCustomerDto) {
    return this.customersService.createCustomer(
      req.user.tenantId,
      body.name,
      body.phone,
      body.idNumber,
      body.creditLimit,
      body.address,
    );
  }

  // Tier 4 #3: matches the ADMIN/MANAGER bar on createCustomer above - a
  // bulk import is just createCustomer run many times, so it gets the same
  // access rule. Trial-blocked the same way products' CSV import is
  // (Section 6.2's BlockedDuringTrial), since it's the same category of
  // "full catalog/customer-base onboarding" capability.
  @Post('import')
  @Roles('ADMIN', 'MANAGER')
  @BlockedDuringTrial('Customer Import')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: CSV_IMPORT_MAX_FILE_BYTES },
    }),
  )
  async importCsv(@Request() req: any, @UploadedFile() file: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('No file uploaded');
    }
    if (!file.originalname.toLowerCase().endsWith('.csv')) {
      throw new BadRequestException('Please upload a .csv file');
    }
    return this.customersService.importCustomersCsv(
      req.user.tenantId,
      file.buffer,
      req.user.id,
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
    @Body() body: UpdateCustomerDto,
  ) {
    return this.customersService.updateCustomer(req.user.tenantId, id, body);
  }

  // Section 5.1: a Cashier extending credit directly (not through a POS
  // sale, where paymentMethod CREDIT already requires this) is the exact
  // trust issue Manager step-up exists for - closes that side door.
  @Post(':id/ledger/credit-sale')
  @Roles('ADMIN', 'MANAGER', 'CASHIER')
  async recordCreditSale(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: RecordCreditSaleDto,
  ) {
    await this.authService.requireStepUpForCashier(
      req.user.role,
      req.user.tenantId,
      body.managerStepUp,
    );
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
    @Body() body: RecordPaymentDto,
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
    @Body() body: RecordCorrectionDto,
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
