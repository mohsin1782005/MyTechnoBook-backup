import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

// Tax build (Tier 1): brings TaxRate to life - it existed in the schema
// since Milestone 3 but had no module at all until now. Deliberately no
// hard delete anywhere (isActive-only, same pattern as Promotions
// deactivate) - a rate referenced by even one historical OrderItem/
// ReturnItem must never disappear (the schema's onDelete: Restrict on both
// FKs backs this up at the DB level too, so a delete endpoint would just
// fail unpredictably depending on whether the rate had ever been used).
@Injectable()
export class TaxRatesService {
  constructor(private prisma: PrismaService) {}

  async createTaxRate(tenantId: string, name: string, rate: number) {
    if (!name?.trim()) {
      throw new BadRequestException('Name is required');
    }
    if (rate === undefined || rate === null || rate < 0 || rate > 100) {
      throw new BadRequestException('Rate must be between 0 and 100');
    }

    return this.prisma.taxRate.create({
      data: { tenantId, name: name.trim(), rate },
    });
  }

  async getTaxRates(tenantId: string, activeOnly?: boolean) {
    return this.prisma.taxRate.findMany({
      where: { tenantId, ...(activeOnly && { isActive: true }) },
      orderBy: { name: 'asc' },
    });
  }

  async getTaxRateById(tenantId: string, id: string) {
    const rate = await this.prisma.taxRate.findFirst({ where: { id, tenantId } });
    if (!rate) {
      throw new NotFoundException('Tax rate not found');
    }
    return rate;
  }

  // Editing an existing rate's percentage only affects future sales -
  // OrderItem.taxAmount/taxRateId is a snapshot taken at sale time (see
  // orders.service.ts), never recalculated live, so past receipts and
  // journal entries are never silently rewritten by a rate change here.
  async updateTaxRate(
    tenantId: string,
    id: string,
    data: { name?: string; rate?: number; isActive?: boolean },
  ) {
    await this.getTaxRateById(tenantId, id);
    if (data.rate !== undefined && (data.rate < 0 || data.rate > 100)) {
      throw new BadRequestException('Rate must be between 0 and 100');
    }
    return this.prisma.taxRate.update({
      where: { id },
      data: {
        ...(data.name !== undefined && { name: data.name.trim() }),
        ...(data.rate !== undefined && { rate: data.rate }),
        ...(data.isActive !== undefined && { isActive: data.isActive }),
      },
    });
  }
}
