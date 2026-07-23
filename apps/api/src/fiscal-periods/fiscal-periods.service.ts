import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class FiscalPeriodsService {
  constructor(private prisma: PrismaService) {}

  async createPeriod(tenantId: string, name: string, startDate: string, endDate: string) {
    const start = new Date(startDate);
    const end = new Date(endDate);

    if (start >= end) {
      throw new BadRequestException('startDate must be before endDate');
    }

    const overlapping = await this.prisma.fiscalPeriod.findFirst({
      where: {
        tenantId,
        startDate: { lt: end },
        endDate: { gt: start },
      },
    });
    if (overlapping) {
      throw new BadRequestException(`This period overlaps with existing period "${overlapping.name}"`);
    }

    return this.prisma.fiscalPeriod.create({
      data: { tenantId, name, startDate: start, endDate: end },
    });
  }

  async getPeriods(tenantId: string) {
    return this.prisma.fiscalPeriod.findMany({
      where: { tenantId },
      orderBy: { startDate: 'desc' },
    });
  }

  async getPeriodById(tenantId: string, id: string) {
    return this.getPeriodOrThrow(tenantId, id);
  }

  async closePeriod(tenantId: string, id: string, closedBy: string) {
    const period = await this.getPeriodOrThrow(tenantId, id);

    if (period.isClosed) {
      throw new BadRequestException('This period is already closed');
    }

    return this.prisma.fiscalPeriod.update({
      where: { id },
      data: { isClosed: true, closedAt: new Date(), closedBy },
    });
  }

  async reopenPeriod(tenantId: string, id: string) {
    const period = await this.getPeriodOrThrow(tenantId, id);

    if (!period.isClosed) {
      throw new BadRequestException('This period is not closed');
    }

    return this.prisma.fiscalPeriod.update({
      where: { id },
      data: { isClosed: false, closedAt: null, closedBy: null },
    });
  }

  private async getPeriodOrThrow(tenantId: string, id: string) {
    const period = await this.prisma.fiscalPeriod.findFirst({ where: { id, tenantId } });
    if (!period) {
      throw new NotFoundException('Fiscal period not found');
    }
    return period;
  }
}
