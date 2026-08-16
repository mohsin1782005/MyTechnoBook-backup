import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccountingService } from '../accounting/accounting.service';
import { Prisma } from '@prisma/client';
import { TRANSACTION_OPTIONS } from '../common/prisma-transaction.constants';

type PrismaTx = Prisma.TransactionClient;

@Injectable()
export class SuppliersService {
  constructor(
    private prisma: PrismaService,
    private accountingService: AccountingService,
  ) {}

  async createSupplier(
    tenantId: string,
    name: string,
    phone?: string,
    email?: string,
    address?: string,
    contactPerson?: string,
    paymentTerms?: string,
  ) {
    return this.prisma.supplier.create({
      data: { tenantId, name, phone, email, address, contactPerson, paymentTerms },
    });
  }

  async getSuppliers(tenantId: string) {
    // Safety cap, not real pagination - this endpoint has no page/pageSize contract yet.
    // Revisit with proper pagination if any tenant's supplier list approaches this size.
    return this.prisma.supplier.findMany({
      where: { tenantId },
      orderBy: { name: 'asc' },
      take: 500,
    });
  }

  async getSupplierById(tenantId: string, id: string) {
    const supplier = await this.getSupplierOrThrow(tenantId, id);

    const latestEntry = await this.prisma.supplierLedgerEntry.findFirst({
      where: { tenantId, supplierId: id },
      orderBy: { createdAt: 'desc' },
    });

    return {
      ...supplier,
      currentBalance: latestEntry ? latestEntry.runningBalance : 0,
    };
  }

  async recordPurchase(
    tenantId: string,
    supplierId: string,
    amount: number,
    createdBy: string,
    purchaseOrderId?: string,
    note?: string,
    tx?: PrismaTx,
    // Section 3.1: the receiving branch, from the purchase order itself -
    // trailing/optional so callers that don't have one (none currently
    // do, but future ones might) are unaffected.
    branchId?: string,
  ) {
    if (amount <= 0) {
      throw new BadRequestException('Amount must be greater than zero');
    }

    if (tx) {
      return this.writePurchase(tx, tenantId, supplierId, amount, createdBy, purchaseOrderId, note, branchId);
    }

    return this.prisma.$transaction(
      (innerTx) =>
        this.writePurchase(innerTx, tenantId, supplierId, amount, createdBy, purchaseOrderId, note, branchId),
      TRANSACTION_OPTIONS,
    );
  }

  private async writePurchase(
    tx: PrismaTx,
    tenantId: string,
    supplierId: string,
    amount: number,
    createdBy: string,
    purchaseOrderId: string | undefined,
    note: string | undefined,
    branchId?: string,
  ) {
    const supplier = await tx.supplier.findFirst({ where: { id: supplierId, tenantId } });
    if (!supplier) {
      throw new NotFoundException('Supplier not found');
    }

    const latestEntry = await tx.supplierLedgerEntry.findFirst({
      where: { tenantId, supplierId },
      orderBy: { createdAt: 'desc' },
    });

    const currentBalance = latestEntry ? Number(latestEntry.runningBalance) : 0;
    const newBalance = currentBalance + amount;

    const ledgerEntry = await tx.supplierLedgerEntry.create({
      data: {
        tenantId,
        supplierId,
        purchaseOrderId,
        direction: 'DEBIT',
        amount,
        runningBalance: newBalance,
        note,
        createdBy,
      },
    });

    await this.accountingService.createJournalEntry(
      tenantId,
      'PURCHASE_ORDER',
      purchaseOrderId ?? ledgerEntry.id,
      `Purchase recorded for supplier ${supplierId}`,
      createdBy,
      [
        { accountCode: '1030', direction: 'DEBIT', amount },
        { accountCode: '2000', direction: 'CREDIT', amount },
      ],
      tx,
      branchId,
    );

    return ledgerEntry;
  }

  async recordPayment(
    tenantId: string,
    supplierId: string,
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
      return this.writePayment(tx, tenantId, supplierId, amount, paymentMethod, createdBy, note);
    }

    return this.prisma.$transaction(
      (innerTx) => this.writePayment(innerTx, tenantId, supplierId, amount, paymentMethod, createdBy, note),
      TRANSACTION_OPTIONS,
    );
  }

  private async writePayment(
    tx: PrismaTx,
    tenantId: string,
    supplierId: string,
    amount: number,
    paymentMethod: string,
    createdBy: string,
    note: string | undefined,
  ) {
    const supplier = await tx.supplier.findFirst({ where: { id: supplierId, tenantId } });
    if (!supplier) {
      throw new NotFoundException('Supplier not found');
    }

    const latestEntry = await tx.supplierLedgerEntry.findFirst({
      where: { tenantId, supplierId },
      orderBy: { createdAt: 'desc' },
    });

    const currentBalance = latestEntry ? Number(latestEntry.runningBalance) : 0;
    const newBalance = currentBalance - amount;

    const ledgerEntry = await tx.supplierLedgerEntry.create({
      data: {
        tenantId,
        supplierId,
        direction: 'CREDIT',
        amount,
        runningBalance: newBalance,
        paymentMethod: paymentMethod as any,
        note,
        createdBy,
      },
    });

    const creditAccountCode = paymentMethod === 'CASH' ? '1000' : '1010';

    await this.accountingService.createJournalEntry(
      tenantId,
      'SUPPLIER_PAYMENT',
      ledgerEntry.id,
      `Payment made to supplier ${supplierId}`,
      createdBy,
      [
        { accountCode: '2000', direction: 'DEBIT', amount },
        { accountCode: creditAccountCode, direction: 'CREDIT', amount },
      ],
      tx,
    );

    return ledgerEntry;
  }

  async getLedger(tenantId: string, supplierId: string) {
    await this.getSupplierOrThrow(tenantId, supplierId);

    return this.prisma.supplierLedgerEntry.findMany({
      where: { tenantId, supplierId },
      orderBy: { createdAt: 'desc' },
    });
  }

  // Opening balances build (Tier 1): mirrors customers.service.ts's
  // recordOpeningBalance - see its comment for why tx is required (not
  // optional) here. DEBIT - for a supplier ledger, DEBIT increases what the
  // business owes them (same convention recordPurchase already uses),
  // which is exactly what "we owed this supplier this much as of this
  // date" means.
  async recordOpeningBalance(
    tenantId: string,
    supplierId: string,
    amount: number,
    createdBy: string,
    tx: PrismaTx,
    asOfDate?: string,
  ) {
    if (amount <= 0) {
      throw new BadRequestException('Amount must be greater than zero');
    }
    const supplier = await tx.supplier.findFirst({ where: { id: supplierId, tenantId } });
    if (!supplier) {
      throw new NotFoundException('Supplier not found');
    }

    const latestEntry = await tx.supplierLedgerEntry.findFirst({
      where: { tenantId, supplierId },
      orderBy: { createdAt: 'desc' },
    });
    const currentBalance = latestEntry ? Number(latestEntry.runningBalance) : 0;

    // Period-locking build (Tier 2/3 #3): same fix as
    // customers.service.ts's recordOpeningBalance - asOfDate now actually
    // backdates the entry, not just the note text.
    const parsedAsOfDate = asOfDate ? new Date(asOfDate) : undefined;
    const entryDate = parsedAsOfDate && !Number.isNaN(parsedAsOfDate.getTime()) ? parsedAsOfDate : undefined;

    // Same running-balance-corruption guard as customers.service.ts's
    // recordOpeningBalance - see its comment for the full reasoning.
    if (latestEntry && entryDate && entryDate < latestEntry.createdAt) {
      throw new BadRequestException(
        `Cannot backdate this opening balance before ${latestEntry.createdAt.toISOString().slice(0, 10)} - this supplier already has a ledger entry on or after that date, and inserting an earlier one would corrupt the running balance.`,
      );
    }

    return tx.supplierLedgerEntry.create({
      data: {
        tenantId,
        supplierId,
        direction: 'DEBIT',
        amount,
        runningBalance: currentBalance + amount,
        note: `Opening balance${asOfDate ? ` as of ${asOfDate}` : ''}`,
        createdBy,
        ...(entryDate && { createdAt: entryDate }),
      },
    });
  }

  private async getSupplierOrThrow(tenantId: string, id: string) {
    const supplier = await this.prisma.supplier.findFirst({ where: { id, tenantId } });
    if (!supplier) {
      throw new NotFoundException('Supplier not found');
    }
    return supplier;
  }
}
