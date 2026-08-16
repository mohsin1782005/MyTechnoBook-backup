import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogService } from '../audit-log/audit-log.service';

// Tax build (Tier 1): brings TaxRate to life - it existed in the schema
// since Milestone 3 but had no module at all until now.
//
// deleteTaxRate (added after the initial build, per explicit client
// request): a real hard delete, but ONLY if the rate has never been
// referenced by a real OrderItem/ReturnItem - checked explicitly up front
// so the rejection message is clear ("used on N sales/returns, deactivate
// instead") rather than an opaque FK-violation. The schema's onDelete:
// Restrict on both FKs is a second, redundant backstop (belt-and-suspenders
// against a sale slipping in between the check and the delete), caught
// below and turned into the same clear message rather than a raw P2003.
// A rate that HAS been used stays deactivate-only, same as before.
@Injectable()
export class TaxRatesService {
  constructor(
    private prisma: PrismaService,
    private auditLogService: AuditLogService,
  ) {}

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

  async deleteTaxRate(tenantId: string, id: string, deletedBy: string) {
    const rate = await this.getTaxRateById(tenantId, id);

    const [orderUsage, returnUsage] = await Promise.all([
      this.prisma.orderItem.count({ where: { taxRateId: id } }),
      this.prisma.returnItem.count({ where: { taxRateId: id } }),
    ]);
    const usageCount = orderUsage + returnUsage;
    if (usageCount > 0) {
      throw new BadRequestException(
        `This tax rate has been used on ${usageCount} order/return line${usageCount === 1 ? '' : 's'} and can't be deleted - deactivate it instead so past records stay intact.`,
      );
    }

    try {
      await this.prisma.taxRate.delete({ where: { id } });
    } catch (err) {
      // Belt-and-suspenders: a sale could theoretically reference this rate
      // in the gap between the count check above and this delete. Same
      // clear message as the explicit check, not a raw FK-violation.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        throw new BadRequestException(
          "This tax rate has just been used on a sale or return and can't be deleted - deactivate it instead so past records stay intact.",
        );
      }
      throw err;
    }

    // Audit-trail expansion (Tier 2/3 #2): a real, permanent destruction of
    // tax configuration - worth a trail same as PRODUCT_DELETED.
    await this.auditLogService.log({
      tenantId,
      userId: deletedBy,
      action: 'TAX_RATE_DELETED',
      tableName: 'tax_rates',
      recordId: id,
      oldData: { name: rate.name, rate: rate.rate },
    });

    return { deleted: true };
  }
}
