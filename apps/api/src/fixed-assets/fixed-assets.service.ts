import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccountingService } from '../accounting/accounting.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { TRANSACTION_OPTIONS } from '../common/prisma-transaction.constants';

@Injectable()
export class FixedAssetsService {
  constructor(
    private prisma: PrismaService,
    private accountingService: AccountingService,
    private auditLogService: AuditLogService,
  ) {}

  async createAsset(
    tenantId: string,
    branchId: string,
    name: string,
    purchasePrice: number,
    purchaseDate: string,
    depreciationMethod: string,
    usefulLifeMonths?: number,
  ) {
    if (purchasePrice <= 0) {
      throw new BadRequestException('purchasePrice must be greater than zero');
    }

    if (depreciationMethod === 'STRAIGHT_LINE' && (!usefulLifeMonths || usefulLifeMonths <= 0)) {
      throw new BadRequestException('usefulLifeMonths is required and must be greater than zero for STRAIGHT_LINE depreciation');
    }

    return this.prisma.fixedAsset.create({
      data: {
        tenantId,
        branchId,
        name,
        purchasePrice,
        purchaseDate: new Date(purchaseDate),
        depreciationMethod: depreciationMethod as any,
        usefulLifeMonths,
        currentValue: purchasePrice,
      },
    });
  }

  async getAssets(tenantId: string, branchId?: string, isActive?: boolean) {
    return this.prisma.fixedAsset.findMany({
      where: {
        tenantId,
        ...(branchId && { branchId }),
        ...(isActive !== undefined && { isActive }),
      },
      orderBy: { purchaseDate: 'desc' },
    });
  }

  async getAssetById(tenantId: string, id: string) {
    return this.getAssetOrThrow(tenantId, id);
  }

  async depreciate(tenantId: string, id: string, processedBy: string) {
    const asset = await this.getAssetOrThrow(tenantId, id);

    if (!asset.isActive) {
      throw new BadRequestException('Cannot depreciate a disposed asset');
    }

    if (asset.depreciationMethod !== 'STRAIGHT_LINE' || !asset.usefulLifeMonths) {
      throw new BadRequestException('This asset has no depreciation schedule (method is NONE or usefulLifeMonths missing)');
    }

    const currentValue = Number(asset.currentValue);
    if (currentValue <= 0) {
      throw new BadRequestException('Asset is already fully depreciated');
    }

    const monthlyDepreciation = Number(asset.purchasePrice) / asset.usefulLifeMonths;
    const amount = Math.min(monthlyDepreciation, currentValue);
    const newValue = currentValue - amount;

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.fixedAsset.update({
        where: { id },
        data: { currentValue: newValue },
      });

      await this.accountingService.createJournalEntry(
        tenantId,
        'DEPRECIATION',
        asset.id,
        `Depreciation for asset ${asset.name}`,
        processedBy,
        [
          { accountCode: '5060', direction: 'DEBIT', amount },
          { accountCode: '1040', direction: 'CREDIT', amount },
        ],
        tx,
        asset.branchId,
      );

      return updated;
    }, TRANSACTION_OPTIONS);
  }

  async disposeAsset(tenantId: string, id: string, disposedBy: string) {
    const asset = await this.getAssetOrThrow(tenantId, id);

    if (!asset.isActive) {
      throw new BadRequestException('Asset is already disposed');
    }

    const updated = await this.prisma.fixedAsset.update({
      where: { id },
      data: { isActive: false },
    });

    // Audit-trail expansion (Tier 2/3 #2): removes an asset from the books
    // - worth a trail same as the other destructive/reversal actions.
    await this.auditLogService.log({
      tenantId,
      userId: disposedBy,
      action: 'FIXED_ASSET_DISPOSED',
      tableName: 'fixed_assets',
      recordId: id,
      oldData: { isActive: true },
      newData: { isActive: false, name: asset.name },
    });

    return updated;
  }

  private async getAssetOrThrow(tenantId: string, id: string) {
    const asset = await this.prisma.fixedAsset.findFirst({ where: { id, tenantId } });
    if (!asset) {
      throw new NotFoundException('Fixed asset not found');
    }
    return asset;
  }
}
