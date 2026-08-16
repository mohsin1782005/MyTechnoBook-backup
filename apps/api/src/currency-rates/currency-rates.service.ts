import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

// Multi-currency build (Tier 2/3 #4): per-tenant list of alternate
// currencies accepted as CASH at POS checkout, each with an admin-set
// exchange rate against the tenant's own base currency (Tenant.currency)
// - see the TenantCurrencyRate schema comment for the full scope
// reasoning (this is CASH-tendering support only, not a multi-currency
// ledger). Upsert-shaped create (same currencyCode twice updates the
// existing row's rate rather than erroring) since "the rate changed
// today" is the normal, expected admin action here, not an edge case.
@Injectable()
export class CurrencyRatesService {
  constructor(private prisma: PrismaService) {}

  async setRate(tenantId: string, currencyCode: string, rateToBase: number) {
    const code = currencyCode?.trim().toUpperCase();
    if (!code) {
      throw new BadRequestException('currencyCode is required');
    }
    const known = (Intl as any).supportedValuesOf?.('currency') as string[] | undefined;
    if (known && !known.includes(code)) {
      throw new BadRequestException(`"${currencyCode}" is not a recognized currency code`);
    }
    if (!rateToBase || rateToBase <= 0) {
      throw new BadRequestException('rateToBase must be greater than zero');
    }

    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (tenant && code === tenant.currency) {
      throw new BadRequestException(
        `${code} is this business's own base currency - it needs no rate against itself`,
      );
    }

    return this.prisma.tenantCurrencyRate.upsert({
      where: { tenantId_currencyCode: { tenantId, currencyCode: code } },
      create: { tenantId, currencyCode: code, rateToBase, isActive: true },
      update: { rateToBase, isActive: true },
    });
  }

  async getRates(tenantId: string, activeOnly?: boolean) {
    return this.prisma.tenantCurrencyRate.findMany({
      where: { tenantId, ...(activeOnly && { isActive: true }) },
      orderBy: { currencyCode: 'asc' },
    });
  }

  async setActive(tenantId: string, id: string, isActive: boolean) {
    const rate = await this.prisma.tenantCurrencyRate.findFirst({ where: { id, tenantId } });
    if (!rate) {
      throw new NotFoundException('Currency rate not found');
    }
    return this.prisma.tenantCurrencyRate.update({ where: { id }, data: { isActive } });
  }

  // Called by orders.service.ts's createOrder - not exposed as its own
  // endpoint. Throws (not just returns null) so a checkout naming an
  // unconfigured or deactivated currency fails clearly rather than
  // silently falling back to the base currency.
  async getActiveRateOrThrow(tenantId: string, currencyCode: string) {
    const rate = await this.prisma.tenantCurrencyRate.findFirst({
      where: { tenantId, currencyCode: currencyCode.toUpperCase(), isActive: true },
    });
    if (!rate) {
      throw new BadRequestException(
        `${currencyCode} is not a currency this business currently accepts at checkout - it may be unconfigured or deactivated.`,
      );
    }
    return rate;
  }
}
