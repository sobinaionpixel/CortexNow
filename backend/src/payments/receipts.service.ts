import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class ReceiptsService {
  constructor(private readonly prisma: PrismaService) {}

  async list() {
    const receipts = await this.prisma.receipt.findMany({
      include: { tenant: true, items: { include: { invoice: true } } },
      orderBy: { issuedAt: 'desc' },
    });

    return receipts.map((r) => ({
      id: r.id,
      receiptNumber: r.receiptNumber,
      originalReceiptNumber: r.originalReceiptNumber ?? null,
      schoolName: r.tenant?.name ?? '—',
      amountReceived: r.amountReceived,
      receiptDate: r.receiptDate,
      invoiceNumbers: r.items.map((i) => i.invoice.invoiceNumber).join(', '),
      issuedAt: r.issuedAt,
    }));
  }

  async getById(id: string) {
    const r = await this.prisma.receipt.findUnique({
      where: { id },
      include: { tenant: true, payment: true, issuedBy: true, items: { include: { invoice: true } } },
    });
    if (!r) throw new NotFoundException('Receipt not found.');

    return {
      id: r.id,
      receiptNumber: r.receiptNumber,
      originalReceiptNumber: r.originalReceiptNumber ?? null,
      schoolName: r.tenant?.name ?? '—',
      amountReceived: r.amountReceived,
      receiptDate: r.receiptDate,
      issuedBy: r.issuedBy.name,
      transactionRef: r.payment.transactionRef,
      paymentDate: r.payment.paymentDate,
      items: r.items.map((i) => ({
        invoiceNumber: i.invoice.invoiceNumber,
        amount: i.amount,
        balanceAfter: i.balanceAfter,
      })),
    };
  }

  async updateNumber(id: string, receiptNumber: string) {
    const num = receiptNumber?.trim();
    if (!num) throw new BadRequestException('Receipt number is required.');

    const receipt = await this.prisma.receipt.findUnique({ where: { id } });
    if (!receipt) throw new NotFoundException('Receipt not found.');

    if (num !== receipt.receiptNumber) {
      const taken = await this.prisma.receipt.findFirst({ where: { receiptNumber: num, id: { not: id } } });
      if (taken) throw new BadRequestException(`Receipt number "${num}" is already in use.`);
    }

    await this.prisma.receipt.update({
      where: { id },
      data: {
        receiptNumber: num,
        originalReceiptNumber: receipt.originalReceiptNumber ?? receipt.receiptNumber,
      },
    });

    return this.getById(id);
  }
}
