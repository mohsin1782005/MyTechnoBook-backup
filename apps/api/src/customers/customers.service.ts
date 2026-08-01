import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccountingService } from '../accounting/accounting.service';
import { Prisma } from '@prisma/client';
import { TRANSACTION_OPTIONS } from '../common/prisma-transaction.constants';

type PrismaTx = Prisma.TransactionClient;

@Injectable()
export class CustomersService {
  constructor(
    private prisma: PrismaService,
    private accountingService: AccountingService,
  ) {}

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

  async getCustomers(tenantId: string, search?: string) {
    // Safety cap, not real pagination - this endpoint has no page/pageSize contract yet.
    // Revisit with proper pagination if any tenant's customer list approaches this size.
    // A search term narrows the 500-row window rather than being applied client-side,
    // so it still finds a match even in a business with thousands of customers.
    return this.prisma.customer.findMany({
      where: {
        tenantId,
        ...(search && {
          OR: [
            { name: { contains: search, mode: 'insensitive' as const } },
            { phone: { contains: search, mode: 'insensitive' as const } },
          ],
        }),
      },
      orderBy: { name: 'asc' },
      take: 500,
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

  async updateCustomer(
    tenantId: string,
    id: string,
    data: { name?: string; phone?: string; idNumber?: string; creditLimit?: number },
  ) {
    const customer = await this.getCustomerOrThrow(tenantId, id);

    if (data.creditLimit !== undefined && data.creditLimit < 0) {
      throw new BadRequestException('Credit limit cannot be negative');
    }

    return this.prisma.customer.update({
      where: { id: customer.id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.phone !== undefined && { phone: data.phone }),
        ...(data.idNumber !== undefined && { idNumber: data.idNumber }),
        ...(data.creditLimit !== undefined && { creditLimit: data.creditLimit }),
      },
    });
  }

  async recordCreditSale(
    tenantId: string,
    customerId: string,
    amount: number,
    createdBy: string,
    orderId?: string,
    note?: string,
    tx?: PrismaTx,
  ) {
    if (amount <= 0) {
      throw new BadRequestException('Amount must be greater than zero');
    }

    if (tx) {
      return this.writeCreditSale(tx, tenantId, customerId, amount, createdBy, orderId, note);
    }

    return this.prisma.$transaction(
      (innerTx) =>
        this.writeCreditSale(innerTx, tenantId, customerId, amount, createdBy, orderId, note),
      TRANSACTION_OPTIONS,
    );
  }

  private async writeCreditSale(
    tx: PrismaTx,
    tenantId: string,
    customerId: string,
    amount: number,
    createdBy: string,
    orderId: string | undefined,
    note: string | undefined,
  ) {
    const customer = await tx.customer.findFirst({ where: { id: customerId, tenantId } });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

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
  }

  async recordCreditRefund(
    tenantId: string,
    customerId: string,
    amount: number,
    createdBy: string,
    orderId?: string,
    note?: string,
    tx?: PrismaTx,
  ) {
    if (amount <= 0) {
      throw new BadRequestException('Amount must be greater than zero');
    }

    if (tx) {
      return this.writeCreditRefund(tx, tenantId, customerId, amount, createdBy, orderId, note);
    }

    return this.prisma.$transaction(
      (innerTx) =>
        this.writeCreditRefund(innerTx, tenantId, customerId, amount, createdBy, orderId, note),
      TRANSACTION_OPTIONS,
    );
  }

  private async writeCreditRefund(
    tx: PrismaTx,
    tenantId: string,
    customerId: string,
    amount: number,
    createdBy: string,
    orderId: string | undefined,
    note: string | undefined,
  ) {
    const customer = await tx.customer.findFirst({ where: { id: customerId, tenantId } });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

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
        orderId,
        direction: 'CREDIT',
        amount,
        runningBalance: newBalance,
        note,
        createdBy,
      },
    });
  }

  async recordPayment(
    tenantId: string,
    customerId: string,
    amount: number,
    paymentMethod: string,
    createdBy: string,
    note?: string,
    tx?: PrismaTx,
  ) {
    if (amount <= 0) {
      throw new BadRequestException('Amount must be greater than zero');
    }

    if (tx) {
      return this.writePayment(tx, tenantId, customerId, amount, paymentMethod, createdBy, note);
    }

    return this.prisma.$transaction(
      (innerTx) => this.writePayment(innerTx, tenantId, customerId, amount, paymentMethod, createdBy, note),
      TRANSACTION_OPTIONS,
    );
  }

  private async writePayment(
    tx: PrismaTx,
    tenantId: string,
    customerId: string,
    amount: number,
    paymentMethod: string,
    createdBy: string,
    note: string | undefined,
  ) {
    const customer = await tx.customer.findFirst({ where: { id: customerId, tenantId } });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    const latestEntry = await tx.customerLedgerEntry.findFirst({
      where: { tenantId, customerId },
      orderBy: { createdAt: 'desc' },
    });

    const currentBalance = latestEntry ? Number(latestEntry.runningBalance) : 0;
    const newBalance = currentBalance - amount;

    const ledgerEntry = await tx.customerLedgerEntry.create({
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

    const debitAccountCode = paymentMethod === 'CASH' ? '1000' : '1010';

    await this.accountingService.createJournalEntry(
      tenantId,
      'CREDIT_PAYMENT',
      ledgerEntry.id,
      `Credit payment received from customer ${customerId}`,
      createdBy,
      [
        { accountCode: debitAccountCode, direction: 'DEBIT', amount },
        { accountCode: '1020', direction: 'CREDIT', amount },
      ],
      tx,
    );

    return ledgerEntry;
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
