import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AccountingService } from '../accounting/accounting.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { Prisma } from '@prisma/client';
import { TRANSACTION_OPTIONS } from '../common/prisma-transaction.constants';
import { parseCsvBuffer } from '../common/csv-parse-buffer.util';

type PrismaTx = Prisma.TransactionClient;

// UI-HIGH-02: same page-size convention as products.service.ts's
// DEFAULT_PAGE_SIZE/MAX_PAGE_SIZE.
const CUSTOMERS_DEFAULT_PAGE_SIZE = 50;
const CUSTOMERS_MAX_PAGE_SIZE = 100;

// Tier 4 #3: a safety backstop, not a real limit - see csv-parse-buffer.util.ts's
// comment for why this is synchronous (no BullMQ job) in the first place.
const CUSTOMERS_IMPORT_MAX_ROWS = 5000;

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

  // Tier 4 #3: bulk onboarding equivalent of createCustomer above - same
  // validation (name required, creditLimit >= 0), just run once per CSV row
  // instead of once per form submission. Deliberately no dedup against
  // existing customers or against other rows in the same file: Customer has
  // no unique constraint on name/phone/idNumber (see schema.prisma), and two
  // genuinely different customers legitimately sharing a name is a real
  // scenario in retail - inventing a dedup heuristic here risks silently
  // dropping a real customer that createCustomer's own one-at-a-time path
  // would never have rejected. This is "Add Customer, N times, from a
  // file", not a smarter import.
  async importCustomersCsv(tenantId: string, fileBuffer: Buffer, createdBy: string) {
    const rows = await parseCsvBuffer(fileBuffer);
    if (rows.length === 0) {
      throw new BadRequestException('This CSV file has no data rows');
    }
    if (rows.length > CUSTOMERS_IMPORT_MAX_ROWS) {
      throw new BadRequestException(
        `This file has ${rows.length} rows - customer import supports up to ${CUSTOMERS_IMPORT_MAX_ROWS} rows per file. Split it into smaller files and import each separately.`,
      );
    }

    let createdCount = 0;
    const errors: { row: number; reason: string }[] = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowNumber = i + 2; // header is row 1 in the source file

      const name = (row.name || row.Name || row.NAME || '').trim();
      if (!name) {
        errors.push({ row: rowNumber, reason: 'Missing name' });
        continue;
      }

      const creditLimitRaw =
        row.creditLimit ?? row.CreditLimit ?? row.credit_limit ?? row.CREDITLIMIT;
      let creditLimit = 0;
      if (creditLimitRaw !== undefined && String(creditLimitRaw).trim() !== '') {
        const parsed = Number(creditLimitRaw);
        if (Number.isNaN(parsed) || parsed < 0) {
          errors.push({ row: rowNumber, reason: 'creditLimit must be a non-negative number' });
          continue;
        }
        creditLimit = parsed;
      }

      try {
        await this.prisma.customer.create({
          data: {
            tenantId,
            name,
            phone: (row.phone || row.Phone || '').trim() || undefined,
            idNumber: (row.idNumber || row.IdNumber || row.id_number || '').trim() || undefined,
            address: (row.address || row.Address || '').trim() || undefined,
            creditLimit,
          },
        });
        createdCount += 1;
      } catch {
        errors.push({ row: rowNumber, reason: 'Could not create this row' });
      }
    }

    // One batch-level audit entry, not one per row - matches the "coarse but
    // high-impact action" logging OPENING_BALANCE_RECORDED already uses,
    // since a single import call can create hundreds of records at once.
    // No single record it's "about", so recordId is a fresh marker, not a
    // real customer id - same pattern as opening-balances.service.ts's use
    // of randomUUID() for its own batch-level journal entry.
    await this.auditLogService.log({
      tenantId,
      userId: createdBy,
      action: 'CUSTOMERS_IMPORTED',
      tableName: 'customers',
      recordId: randomUUID(),
      newData: { rows: rows.length, createdCount, errorCount: errors.length },
    });

    // Full error list, not just a count - unlike the 9,924-row product
    // catalog import, this file is realistically small enough that "why did
    // row 47 fail" is a question worth answering inline rather than making
    // the business re-derive it by diffing the file against what landed.
    return { createdCount, errorCount: errors.length, errors };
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

    // Period-locking build (Tier 2/3 #3): asOfDate previously only
    // decorated the note text - the entry's actual createdAt always stayed
    // "now", silently mismatching the accompanying journal entry once that
    // one started honoring asOfDate for real (see
    // opening-balances.service.ts). Parsed defensively - an invalid string
    // falls back to "now" rather than writing a garbage date, since this
    // runs deep inside an already-validated call chain (the caller is
    // ADMIN-only and ISO-formatted by the frontend's date input).
    const parsedAsOfDate = asOfDate ? new Date(asOfDate) : undefined;
    const entryDate = parsedAsOfDate && !Number.isNaN(parsedAsOfDate.getTime()) ? parsedAsOfDate : undefined;

    // Guard found while wiring this up: this ledger's runningBalance is
    // immutable and append-only (see the schema's own comment on
    // CustomerLedgerEntry) - every entry's stored balance assumes it's
    // chronologically last. Backdating this one to BEFORE an entry that
    // already exists would insert it into the middle of that chain
    // without recomputing anything after it, silently corrupting every
    // later balance. Safe (and the actual intended use, per the client's
    // "existing AR/AP balances on day one" migration scenario) as long as
    // this really is the earliest entry for this customer - i.e. normal,
    // pre-any-other-activity opening-balance setup.
    if (latestEntry && entryDate && entryDate < latestEntry.createdAt) {
      throw new BadRequestException(
        `Cannot backdate this opening balance before ${latestEntry.createdAt.toISOString().slice(0, 10)} - this customer already has a ledger entry on or after that date, and inserting an earlier one would corrupt the running balance.`,
      );
    }

    return tx.customerLedgerEntry.create({
      data: {
        tenantId,
        customerId,
        direction: 'DEBIT',
        amount,
        runningBalance: currentBalance + amount,
        note: `Opening balance${asOfDate ? ` as of ${asOfDate}` : ''}`,
        createdBy,
        ...(entryDate && { createdAt: entryDate }),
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
