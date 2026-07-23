import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class CustomersService {
  constructor(private prisma: PrismaService) {}

  async createCustomer(
    tenantId: string,
    name: string,
    phone: string | undefined,
    idNumber: string | undefined,
    creditLimit: number | undefined,
  ) {
    return this.prisma.customer.create({
      data: {
        tenantId,
        name,
        phone,
        idNumber,
        creditLimit: creditLimit ?? 0,
      },
    });
  }

  async getCustomers(tenantId: string) {
    return this.prisma.customer.findMany({
      where: { tenantId },
      orderBy: { name: 'asc' },
    });
  }

  async getCustomerById(tenantId: string, id: string) {
    const customer = await this.getCustomerOrThrow(tenantId, id);

    const latestEntry = await this.prisma.customerLedgerEntry.findFirst({
      where: { tenantId, customerId: id },
      orderBy: { createdAt: 'desc' },
    });

    return {
      ...customer,
      currentBalance: latestEntry ? latestEntry.runningBalance : 0,
    };
  }

  async recordCreditSale(
    tenantId: string,
    customerId: string,
    amount: number,
    createdBy: string,
    orderId?: string,
    note?: string,
  ) {
    if (amount <= 0) {
      throw new BadRequestException('Amount must be greater than zero');
    }

    const customer = await this.getCustomerOrThrow(tenantId, customerId);

    return this.prisma.$transaction(async (tx) => {
      const latestEntry = await tx.customerLedgerEntry.findFirst({
        where: { tenantId, customerId },
        orderBy: { createdAt: 'desc' },
      });

      const currentBalance = latestEntry ? Number(latestEntry.runningBalance) : 0;
      const newBalance = currentBalance + amount;

      if (newBalance > Number(customer.creditLimit)) {
        throw new BadRequestException(
          `Credit sale would exceed customer's credit limit of ${customer.creditLimit}`,
        );
      }

      return tx.customerLedgerEntry.create({
        data: {
          tenantId,
          customerId,
          orderId,
          direction: 'DEBIT',
          amount,
          runningBalance: newBalance,
          note,
          createdBy,
        },
      });
    });
  }

  async recordPayment(
    tenantId: string,
    customerId: string,
    amount: number,
    paymentMethod: string,
    createdBy: string,
    note?: string,
  ) {
    if (amount <= 0) {
      throw new BadRequestException('Amount must be greater than zero');
    }

    await this.getCustomerOrThrow(tenantId, customerId);

    return this.prisma.$transaction(async (tx) => {
      const latestEntry = await tx.customerLedgerEntry.findFirst({
        where: { tenantId, customerId },
        orderBy: { createdAt: 'desc' },
      });

      const currentBalance = latestEntry ? Number(latestEntry.runningBalance) : 0;
      const newBalance = currentBalance - amount;

      return tx.customerLedgerEntry.create({
        data: {
          tenantId,
          customerId,
          direction: 'CREDIT',
          amount,
          runningBalance: newBalance,
          paymentMethod: paymentMethod as any,
          note,
          createdBy,
        },
      });
    });
  }

  async getLedger(tenantId: string, customerId: string) {
    await this.getCustomerOrThrow(tenantId, customerId);

    return this.prisma.customerLedgerEntry.findMany({
      where: { tenantId, customerId },
      include: { order: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async getCustomerOrThrow(tenantId: string, id: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, tenantId },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    return customer;
  }
}
