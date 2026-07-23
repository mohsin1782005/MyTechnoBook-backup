import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CustomersService } from '../customers/customers.service';
import { SuppliersService } from '../suppliers/suppliers.service';
import { TRANSACTION_OPTIONS } from '../common/prisma-transaction.constants';

@Injectable()
export class ChequesService {
  constructor(
    private prisma: PrismaService,
    private customersService: CustomersService,
    private suppliersService: SuppliersService,
  ) {}

  async createCheque(
    tenantId: string,
    chequeNumber: string,
    bankName: string,
    amount: number,
    relatedType: string,
    issuedDate: string,
    createdBy: string,
    customerId?: string,
    supplierId?: string,
  ) {
    if (amount <= 0) {
      throw new BadRequestException('Amount must be greater than zero');
    }

    if (relatedType === 'CUSTOMER_PAYMENT') {
      if (!customerId) {
        throw new BadRequestException('customerId is required for a CUSTOMER_PAYMENT cheque');
      }
      const customer = await this.prisma.customer.findFirst({ where: { id: customerId, tenantId } });
      if (!customer) {
        throw new NotFoundException('Customer not found');
      }
    } else if (relatedType === 'SUPPLIER_PAYMENT') {
      if (!supplierId) {
        throw new BadRequestException('supplierId is required for a SUPPLIER_PAYMENT cheque');
      }
      const supplier = await this.prisma.supplier.findFirst({ where: { id: supplierId, tenantId } });
      if (!supplier) {
        throw new NotFoundException('Supplier not found');
      }
    } else {
      throw new BadRequestException('relatedType must be CUSTOMER_PAYMENT or SUPPLIER_PAYMENT');
    }

    return this.prisma.cheque.create({
      data: {
        tenantId,
        chequeNumber,
        bankName,
        amount,
        status: 'PENDING',
        relatedType: relatedType as any,
        customerId,
        supplierId,
        issuedDate: new Date(issuedDate),
        createdBy,
      },
    });
  }

  async getCheques(tenantId: string, status?: string, relatedType?: string) {
    return this.prisma.cheque.findMany({
      where: {
        tenantId,
        ...(status && { status: status as any }),
        ...(relatedType && { relatedType: relatedType as any }),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getChequeById(tenantId: string, id: string) {
    const cheque = await this.getChequeOrThrow(tenantId, id);
    return cheque;
  }

  async clearCheque(tenantId: string, id: string, processedBy: string) {
    const cheque = await this.getChequeOrThrow(tenantId, id);

    if (cheque.status !== 'PENDING') {
      throw new BadRequestException(`Cheque is already ${cheque.status.toLowerCase()}, cannot clear`);
    }

    return this.prisma.$transaction(async (tx) => {
      const amount = Number(cheque.amount);

      if (cheque.relatedType === 'CUSTOMER_PAYMENT') {
        await this.customersService.recordPayment(
          tenantId,
          cheque.customerId!,
          amount,
          'BANK',
          processedBy,
          `Cheque ${cheque.chequeNumber} cleared`,
          tx,
        );
      } else {
        await this.suppliersService.recordPayment(
          tenantId,
          cheque.supplierId!,
          amount,
          'BANK',
          processedBy,
          `Cheque ${cheque.chequeNumber} cleared`,
          tx,
        );
      }

      return tx.cheque.update({
        where: { id: cheque.id },
        data: { status: 'CLEARED', clearedDate: new Date() },
      });
    }, TRANSACTION_OPTIONS);
  }

  async bounceCheque(tenantId: string, id: string) {
    const cheque = await this.getChequeOrThrow(tenantId, id);

    if (cheque.status !== 'PENDING') {
      throw new BadRequestException(`Cheque is already ${cheque.status.toLowerCase()}, cannot bounce`);
    }

    return this.prisma.cheque.update({
      where: { id },
      data: { status: 'BOUNCED' },
    });
  }

  private async getChequeOrThrow(tenantId: string, id: string) {
    const cheque = await this.prisma.cheque.findFirst({ where: { id, tenantId } });
    if (!cheque) {
      throw new NotFoundException('Cheque not found');
    }
    return cheque;
  }
}
