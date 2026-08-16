import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AccountingService } from '../accounting/accounting.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { Prisma } from '@prisma/client';
import { TRANSACTION_OPTIONS } from '../common/prisma-transaction.constants';

type PrismaTx = Prisma.TransactionClient;

// UI-HIGH-02: same page-size convention as products.service.ts's
// DEFAULT_PAGE_SIZE/MAX_PAGE_SIZE.
const CUSTOMERS_DEFAULT_PAGE_SIZE = 50;
const CUSTOMERS_MAX_PAGE_SIZE = 100;

@Injectable()
export class CustomersService {
  constructor(
    private prisma: PrismaService,
    private accountingService: AccountingService,
    private auditLogService: AuditLogService,
  ) {}

  async createCustomer(
    tenantId: string,
    name: string,
    phone: string | undefined,
    idNumber: string | undefined,
    creditLimit: number | undefined,
    address: string | undefined,
  ) {
    return this.prisma.customer.create({
      data: {
        tenantId,
        name,
        phone,
        idNumber,
        address,
        creditLimit: creditLimit ?? 0,
      },
    });
  }

  // UI-HIGH-02: was a flat take:500 with client-side filtering on top - now
  // real server-side pagination, same {data,total,page,pageSize} envelope
  // convention as GET /products. `search` is still applied in the query
  // itself (not client-side), so it keeps finding matches beyond page 1.
  async getCustomers(
    tenantId: string,
    search?: string,
    page = 1,
    pageSize = CUSTOMERS_DEFAULT_PAGE_SIZE,
  ) {
    const safePageSize = Math.min(Math.max(pageSize, 1), CUSTOMERS_MAX_PAGE_SIZE);
    const safePage = Math.max(page, 1);

    // Section 4.3: idNumber added to the OR so the shared CustomerSelect's
    // "search by name AND customer ID" requirement is actually satisfied
    // server-side, not just name/phone as before.
    const where = {
      tenantId,
      ...(search && {
        OR: [
          { name: { contains: search, mode: 'insensitive' as const } },
          { phone: { contains: search, mode: 'insensitive' as const } },
          { idNumber: { contains: search, mode: 'insensitive' as const } },
        ],
      }),
    };

    const [data, total] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        orderBy: { name: 'asc' },
        skip: (safePage - 1) * safePageSize,
        take: safePageSize,
      }),
      this.prisma.customer.count({ where }),
    ]);

    return { data, total, page: safePage, pageSize: safePageSize };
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
    data: {
      name?: string;
      phone?: string;
      idNumber?: string;
      address?: string;
      creditLimit?: number;
    },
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
        ...(data.address !== undefined && { address: data.address }),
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

  // Manual ledger correction - for fixing a mistyped amount/direction on a past entry.
  // Always append-only, same as everything else here: the original entry is never
  // edited or deleted, this just adds an offsetting entry. No credit-limit check (unlike
  // recordCreditSale) - a correction is fixing what already happened, not extending new
  // credit, so it shouldn't be blocked by the limit that governs new charges. Marked in
  // the note with a "Correction: " prefix (checked by the frontend to badge it distinctly
  // from a real charge/payment) rather than a new schema column, since nothing else here
  // needs to query/filter on it structurally.
  async recordCorrection(
    tenantId: string,
    customerId: string,
    direction: string,
    amount: number,
    createdBy: string,
    note: string,
  ) {
    if (direction !== 'DEBIT' && direction !== 'CREDIT') {
      throw new BadRequestException('direction must be DEBIT or CREDIT');
    }
    if (amount <= 0) {
      throw new BadRequestException('Amount must be greater than zero');
    }
    if (!note?.trim()) {
      throw new BadRequestException('A note explaining the correction is required');
    }

    const entry = await this.prisma.$transaction(
      (tx) =>
        this.writeCorrection(tx, tenantId, customerId, direction, amount, createdBy, note.trim()),
      TRANSACTION_OPTIONS,
    );

    // Audit-trail expansion (Tier 2/3 #2): direct parity with
    // JOURNAL_CORRECTION, which already logs - a manual ledger override is
    // exactly as audit-worthy whether it lands on one customer's ledger or
    // the general ledger.
    await this.auditLogService.log({
      tenantId,
      userId: createdBy,
      action: 'CUSTOMER_LEDGER_CORRECTION',
      tableName: 'customer_ledger_entries',
      recordId: entry.id,
      newData: { customerId, direction, amount, note: note.trim() },
    });

    return entry;
  }

  private async writeCorrection(
    tx: PrismaTx,
    tenantId: string,
    customerId: string,
    direction: 'DEBIT' | 'CREDIT',
    amount: number,
    createdBy: string,
    note: string,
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
    const newBalance = direction === 'DEBIT' ? currentBalance + amount : currentBalance - amount;

    return tx.customerLedgerEntry.create({
      data: {
        tenantId,
        customerId,
        direction,
        amount,
        runningBalance: newBalance,
        note: `Correction: ${note}`,
        createdBy,
      },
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

  // Opening balances build (Tier 1): always called with an external tx from
  // OpeningBalancesService, as one of potentially several ledger writes that
  // must all land atomically alongside the single aggregate journal entry
  // covering every account/customer/supplier balance in that call - unlike
  // recordCreditSale/recordPayment/recordCorrection above, tx isn't
  // optional here since there's no standalone "set one customer's opening
  // balance" endpoint (POST /opening-balances handles both the initial
  // batch setup and adding one more customer discovered later - same
  // endpoint, just a shorter array). DEBIT only - an opening balance is
  // always "this customer owed us this much as of this date", never a
  // credit (a customer with a credit balance at migration time is a real
  // scenario this doesn't model - out of scope for this pass).
  async recordOpeningBalance(
    tenantId: string,
    customerId: string,
    amount: number,
    createdBy: string,
    tx: PrismaTx,
    asOfDate?: string,
  ) {
    if (amount <= 0) {
      throw new BadRequestException('Amount must be greater than zero');
    }
    const customer = await tx.customer.findFirst({ where: { id: customerId, tenantId } });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    const latestEntry = await tx.customerLedgerEntry.findFirst({
      where: { tenantId, customerId },
      orderBy: { createdAt: 'desc' },
    });
    const currentBalance = latestEntry ? Number(latestEntry.runningBalance) : 0;

    return tx.customerLedgerEntry.create({
      data: {
        tenantId,
        customerId,
        direction: 'DEBIT',
        amount,
        runningBalance: currentBalance + amount,
        note: `Opening balance${asOfDate ? ` as of ${asOfDate}` : ''}`,
        createdBy,
      },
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
