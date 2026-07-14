import {
  Controller,
  Get,
  Post,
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
  ) {
    return this.productsService.searchProducts(
      req.user.tenantId,
      search,
      barcode,
    );
  }

  @Post('import')
  @Roles('SUPER_ADMIN')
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
    @UploadedFile() file: Express.Multer.File,
    @Query('tenantId') tenantId: string,
  ) {
    return this.productsService.importCsv(tenantId, file.path);
  }

  @Get('import-status/:jobId')
  @Roles('SUPER_ADMIN')
  async getImportStatus(@Param('jobId') jobId: string) {
    return this.productsService.getImportStatus(jobId);
  }
}