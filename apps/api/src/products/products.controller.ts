import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Query,
  Param,
  UseInterceptors,
  UploadedFile,
  Request,
  ForbiddenException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { ProductsService } from './products.service';
import { Roles } from '../common/decorators/roles.decorator';
import { BlockedDuringTrial } from '../common/decorators/blocked-during-trial.decorator';

@Controller('products')
export class ProductsController {
  constructor(private productsService: ProductsService) {}

  @Get()
  async searchProducts(
    @Request() req: any,
    @Query('search') search?: string,
    @Query('barcode') barcode?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.productsService.searchProducts(
      req.user.tenantId,
      search,
      barcode,
      page ? parseInt(page, 10) : undefined,
      pageSize ? parseInt(pageSize, 10) : undefined,
      branchId,
    );
  }

  @Post()
  @Roles('ADMIN', 'MANAGER')
  async createProduct(
    @Request() req: any,
    @Body()
    body: {
      name: string;
      sku?: string;
      barcode?: string;
      unitPrice?: number;
      costPrice?: number;
      category?: string;
      branchId?: string;
      quantity?: number;
      taxRateId?: string;
    },
  ) {
    return this.productsService.createProduct(
      req.user.tenantId,
      body,
      req.user.id,
    );
  }

  @Get(':id')
  async getProductById(@Request() req: any, @Param('id') id: string) {
    return this.productsService.getProductById(req.user.tenantId, id);
  }

  @Get(':id/bundle')
  async getProductBundle(@Request() req: any, @Param('id') id: string) {
    return this.productsService.getProductBundle(req.user.tenantId, id);
  }

  @Patch(':id')
  @Roles('ADMIN', 'MANAGER')
  async updateProduct(
    @Request() req: any,
    @Param('id') id: string,
    @Body()
    body: {
      name?: string;
      sku?: string;
      barcode?: string;
      unitPrice?: number;
      costPrice?: number;
      category?: string;
      isActive?: boolean;
      taxRateId?: string | null;
    },
  ) {
    return this.productsService.updateProduct(req.user.tenantId, id, body);
  }

  @Post('bulk-delete')
  @Roles('ADMIN', 'MANAGER')
  async bulkDelete(
    @Request() req: any,
    @Body() body: { productIds: string[] },
  ) {
    return this.productsService.bulkDeleteProducts(
      req.user.tenantId,
      body.productIds,
      req.user.id,
    );
  }

  @Delete(':id')
  @Roles('ADMIN', 'MANAGER')
  async deleteProduct(@Request() req: any, @Param('id') id: string) {
    return this.productsService.deleteProduct(req.user.tenantId, id, req.user.id);
  }

  // Section 6.2: only this action, not the rest of the product catalog -
  // product CRUD stays fully available during a trial, per the roadmap's
  // own "CSV import and Accounting... every other feature is available".
  @Post('import')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  @BlockedDuringTrial('CSV Import')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: './uploads',
        filename: (_req, file, cb) => {
          cb(null, `${Date.now()}-${file.originalname}`);
        },
      }),
    }),
  )
  async importCsv(
    @Request() req: any,
    @UploadedFile() file: Express.Multer.File,
    @Query('tenantId') tenantId?: string,
    @Body('branchId') branchId?: string,
  ) {
    // BranchScopeGuard can't enforce this one: FileInterceptor's multipart parsing runs
    // as a Nest interceptor, and interceptors execute *after* guards, so `branchId`
    // isn't on req.body yet when the guard's canActivate runs for this route - it's
    // invisible to the guard's generic body-branchId check that every other endpoint
    // relies on. Enforced explicitly here instead, now that multer has actually parsed
    // it by the time this handler body runs.
    if (
      branchId &&
      req.user.role === 'MANAGER' &&
      req.user.branchId &&
      branchId !== req.user.branchId
    ) {
      throw new ForbiddenException(
        'You can only import stock for your own branch',
      );
    }

    const targetTenantId =
      req.user.role === 'SUPER_ADMIN' && tenantId
        ? tenantId
        : req.user.tenantId;
    return this.productsService.importCsv(
      targetTenantId,
      file.path,
      branchId,
      req.user.id,
    );
  }

  @Get('import-status/:jobId')
  @Roles('SUPER_ADMIN', 'ADMIN', 'MANAGER')
  async getImportStatus(@Request() req: any, @Param('jobId') jobId: string) {
    return this.productsService.getImportStatus(
      req.user.tenantId,
      req.user.role === 'SUPER_ADMIN',
      jobId,
    );
  }
}
