import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  Request,
  BadRequestException,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { SuppliersService } from './suppliers.service';
import { AuthService } from '../auth/auth.service';
import { Roles } from '../common/decorators/roles.decorator';
import { BlockedDuringTrial } from '../common/decorators/blocked-during-trial.decorator';

// Tier 4 #3: same cap/reasoning as customers.controller.ts's identical constant.
const CSV_IMPORT_MAX_FILE_BYTES = 5 * 1024 * 1024;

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

  // Tier 4 #3: same ADMIN/MANAGER + trial-block pattern as
  // customers.controller.ts's import endpoint.
  @Post('import')
  @Roles('ADMIN', 'MANAGER')
  @BlockedDuringTrial('Supplier Import')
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
    return this.suppliersService.importSuppliersCsv(
      req.user.tenantId,
      file.buffer,
      req.user.id,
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
