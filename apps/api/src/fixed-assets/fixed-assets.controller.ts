import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  Query,
  Request,
} from '@nestjs/common';
import { FixedAssetsService } from './fixed-assets.service';
import { AuthService } from '../auth/auth.service';
import { Roles } from '../common/decorators/roles.decorator';

@Controller('fixed-assets')
export class FixedAssetsController {
  constructor(
    private fixedAssetsService: FixedAssetsService,
    private authService: AuthService,
  ) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  async createAsset(
    @Request() req: any,
    @Body()
    body: {
      branchId: string;
      name: string;
      purchasePrice: number;
      purchaseDate: string;
      depreciationMethod: string;
      usefulLifeMonths?: number;
    },
  ) {
    return this.fixedAssetsService.createAsset(
      req.user.tenantId,
      body.branchId,
      body.name,
      body.purchasePrice,
      body.purchaseDate,
      body.depreciationMethod,
      body.usefulLifeMonths,
    );
  }

  @Get()
  @Roles('ADMIN', 'MANAGER')
  async getAssets(
    @Request() req: any,
    @Query('branchId') branchId?: string,
    @Query('isActive') isActive?: string,
  ) {
    return this.fixedAssetsService.getAssets(
      req.user.tenantId,
      branchId,
      isActive !== undefined ? isActive === 'true' : undefined,
    );
  }

  @Get(':id')
  @Roles('ADMIN', 'MANAGER')
  async getAssetById(@Request() req: any, @Param('id') id: string) {
    return this.fixedAssetsService.getAssetById(req.user.tenantId, id);
  }

  @Post(':id/depreciate')
  @Roles('ADMIN', 'MANAGER')
  async depreciate(@Request() req: any, @Param('id') id: string) {
    return this.fixedAssetsService.depreciate(
      req.user.tenantId,
      id,
      req.user.id,
    );
  }

  // Section 5.2: writes off a business asset unilaterally on a Manager's
  // word alone - now needs Admin approval instead.
  @Post(':id/dispose')
  @Roles('ADMIN', 'MANAGER')
  async disposeAsset(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body?: { adminStepUp?: { email?: string; password?: string } },
  ) {
    await this.authService.requireStepUpForManager(
      req.user.role,
      req.user.tenantId,
      body?.adminStepUp,
    );
    return this.fixedAssetsService.disposeAsset(req.user.tenantId, id, req.user.id);
  }
}
