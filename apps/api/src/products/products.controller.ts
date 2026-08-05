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
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { ProductsService } from './products.service';
import { Roles } from '../common/decorators/roles.decorator';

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
    @Body() body: {
      name: string;
      sku?: string;
      barcode?: string;
      unitPrice?: number;
      category?: string;
      branchId?: string;
      quantity?: number;
    },
  ) {
    return this.productsService.createProduct(req.user.tenantId, body, req.user.id);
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
    @Body() body: {
      name?: string;
      sku?: string;
      barcode?: string;
      unitPrice?: number;
      category?: string;
      isActive?: boolean;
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
    return this.productsService.bulkDeleteProducts(req.user.tenantId, body.productIds);
  }

  @Delete(':id')
  @Roles('ADMIN', 'MANAGER')
  async deleteProduct(@Request() req: any, @Param('id') id: string) {
    return this.productsService.deleteProduct(req.user.tenantId, id);
  }

  @Post('import')
  @Roles('SUPER_ADMIN', 'ADMIN')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: './uploads',
        filename: (req, file, cb) => {
          cb(null, `${Date.now()}-${file.originalname}`);
        },
      }),
    }),
  )
  async importCsv(
    @Request() req: any,
    @UploadedFile() file: Express.Multer.File,
    @Query('tenantId') tenantId?: string,
  ) {
    const targetTenantId =
      req.user.role === 'SUPER_ADMIN' && tenantId ? tenantId : req.user.tenantId;
    return this.productsService.importCsv(targetTenantId, file.path);
  }

  @Get('import-status/:jobId')
  @Roles('SUPER_ADMIN', 'ADMIN')
  async getImportStatus(@Request() req: any, @Param('jobId') jobId: string) {
    return this.productsService.getImportStatus(
      req.user.tenantId,
      req.user.role === 'SUPER_ADMIN',
      jobId,
    );
  }
}