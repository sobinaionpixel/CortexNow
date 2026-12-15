import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { PaymentStatus, VerificationDecision } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { NumberSequenceService } from '../common/number-sequence.service.js';
import { AuditLogService } from '../common/audit-log.service.js';
import { MailService } from '../emails/mail.service.js';
import { EmailTemplateDefinitionsService } from '../emails/email-templates.service.js';

interface RecordPaymentInput {
  invoiceId: string;
  paymentMethodId?: string;
  amountSubmitted: number;
  paymentDate: string;
  transactionRef: string;
  payerName?: string;
  payerNote?: string;
}

interface VerifyInput {
  verifiedAmount?: number;
  bankCreditDate?: string;
  bankReference?: string;
  notes?: string;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequences: NumberSequenceService,
    private readonly auditLog: AuditLogService,
    private readonly mail: MailService,
    private readonly templateDefinitions: EmailTemplateDefinitionsService,
  ) {}

  async list(status?: string) {
    const payments = await this.prisma.payment.findMany({
      where: status ? { status: status as PaymentStatus } : undefined,
      include: { tenant: true, invoice: true },
      orderBy: { submittedAt: 'desc' },
      take: 100,
    });

    return payments.map((p) => ({
      id: p.id,
      schoolName: p.tenant?.name ?? '—',
      invoiceId: p.invoiceId,
      invoiceNumber: p.invoice?.invoiceNumber ?? '—',
      status: p.status,
      amountSubmitted: p.amountSubmitted,
      amountVerified: p.amountVerified,
      transactionRef: p.transactionRef,
      paymentDate: p.paymentDate,
      payerName: p.payerName,
      isDuplicateRef: p.isDuplicateRef,
      submittedAt: p.submittedAt,
    }));
  }

  async getById(id: string) {
    const p = await this.prisma.payment.findUnique({
      where: { id },
      include: {
        tenant: true,
        invoice: true,
        verifications: { include: { reviewedBy: true }, orderBy: { reviewedAt: 'desc' } },
      },
    });
    if (!p) throw new NotFoundException('Payment not found.');

    return {
      id: p.id,
      schoolName: p.tenant?.name ?? '—',
      invoiceId: p.invoiceId,
      invoiceNumber: p.invoice?.invoiceNumber ?? '—',
      invoiceBalanceDue: p.invoice?.balanceDue ?? null,
      status: p.status,
      amountSubmitted: p.amountSubmitted,
      amountVerified: p.amountVerified,
      transactionRef: p.transactionRef,
      paymentDate: p.paymentDate,
      payerName: p.payerName,
      payerNote: p.payerNote,
      isDuplicateRef: p.isDuplicateRef,
      submittedAt: p.submittedAt,
      verifications: p.verifications.map((v) => ({
        id: v.id,
        decision: v.decision,
        verifiedAmount: v.verifiedAmount,
        bankCreditDate: v.bankCreditDate,
        bankReference: v.bankReference,
        notes: v.notes,
        reviewedBy: v.reviewedBy.name,
        reviewedAt: v.reviewedAt,
      })),
    };
  }

  async record(input: RecordPaymentInput) {
    if (!input.invoiceId) throw new BadRequestException('Select an invoice.');
    if (!input.amountSubmitted || input.amountSubmitted <= 0) {
      throw new BadRequestException('Amount must be greater than zero.');
    }
    if (!input.transactionRef?.trim()) throw new BadRequestException('A transaction reference is required.');
    if (!input.paymentDate) throw new BadRequestException('A payment date is required.');

    const invoice = await this.prisma.invoice.findUnique({ where: { id: input.invoiceId } });
    if (!invoice) throw new NotFoundException('Invoice not found.');

    const duplicate = await this.prisma.payment.findFirst({
      where: {
        tenantId: invoice.tenantId,
        transactionRef: input.transactionRef.trim(),
        status: { in: ['SUBMITTED', 'UNDER_VERIFICATION', 'APPROVED'] },
      },
    });

    return this.prisma.payment.create({
      data: {
        billingAccountId: invoice.billingAccountId,
        tenantId: invoice.tenantId,
        invoiceId: invoice.id,
        paymentMethodId: input.paymentMethodId || null,
        status: 'SUBMITTED',
        amountSubmitted: input.amountSubmitted,
        paymentDate: new Date(input.paymentDate),
        transactionRef: input.transactionRef.trim(),
        payerName: input.payerName?.trim() || null,
        payerNote: input.payerNote?.trim() || null,
        isDuplicateRef: Boolean(duplicate),
      },
    });
  }

  async verify(id: string, decision: VerificationDecision, input: VerifyInput, adminId: string) {
    if (decision !== 'APPROVED' && decision !== 'REJECTED') {
      throw new BadRequestException('Decision must be APPROVED or REJECTED.');
    }

    const payment = await this.prisma.payment.findUnique({
      where: { id },
      include: { invoice: true, tenant: { include: { contacts: true } } },
    });
    if (!payment) throw new NotFoundException('Payment not found.');
    if (payment.status !== 'SUBMITTED' && payment.status !== 'UNDER_VERIFICATION') {
      throw new BadRequestException('This payment has already been decided.');
    }

    if (decision === 'APPROVED') {
      if (!payment.invoiceId || !payment.invoice) {
        throw new BadRequestException('This payment has no invoice to allocate against.');
      }
      const alreadyApproved = await this.prisma.payment.findFirst({
        where: { id: { not: id }, tenantId: payment.tenantId, transactionRef: payment.transactionRef, status: 'APPROVED' },
      });
      if (alreadyApproved) {
        throw new BadRequestException(
          'Another payment with this transaction reference is already approved. Reject this one if it is a duplicate.',
        );
      }
    }

    const verifiedAmount = input.verifiedAmount ?? Number(payment.amountSubmitted);

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.paymentVerification.create({
        data: {
          paymentId: id,
          decision,
          verifiedAmount: decision === 'APPROVED' ? verifiedAmount : null,
          bankCreditDate: input.bankCreditDate ? new Date(input.bankCreditDate) : null,
          bankReference: input.bankReference?.trim() || null,
          notes: input.notes?.trim() || null,
          reviewedById: adminId,
        },
      });

      await tx.payment.update({
        where: { id },
        data: { status: decision, amountVerified: decision === 'APPROVED' ? verifiedAmount : null },
      });

      let receiptCreated: { id: string; receiptNumber: string; amountReceived: number } | null = null;

      if (decision === 'APPROVED' && payment.invoice) {
        const invoice = payment.invoice;
        const balanceBefore = Number(invoice.balanceDue);
        const allocated = round2(Math.min(verifiedAmount, balanceBefore));
        const excess = round2(verifiedAmount - allocated);
        const newAmountPaid = round2(Number(invoice.amountPaid) + allocated);
        const newBalanceDue = round2(balanceBefore - allocated);
        const newStatus = newBalanceDue <= 0 ? 'PAID' : 'PARTIALLY_PAID';

        await tx.invoice.update({
          where: { id: invoice.id },
          data: { amountPaid: newAmountPaid, balanceDue: newBalanceDue, status: newStatus },
        });

        await tx.paymentAllocation.create({
          data: { paymentId: id, invoiceId: invoice.id, amount: allocated },
        });

        if (excess > 0) {
          await tx.accountCreditEntry.create({
            data: {
              billingAccountId: invoice.billingAccountId,
              entryType: 'EXCESS_PAYMENT',
              amount: excess,
              paymentId: id,
              invoiceId: invoice.id,
              createdById: adminId,
            },
          });
        }

        const seqValue = await this.sequences.next('RECEIPT', String(new Date().getUTCFullYear()), tx);
        const receiptNumber = `RCPT-${new Date().getUTCFullYear()}-${String(seqValue).padStart(4, '0')}`;

        const receipt = await tx.receipt.create({
          data: {
            receiptNumber,
            billingAccountId: invoice.billingAccountId,
            tenantId: invoice.tenantId,
            paymentId: id,
            amountReceived: allocated,
            receiptDate: new Date(),
            issuedById: adminId,
          },
        });

        await tx.receiptItem.create({
          data: {
            receiptId: receipt.id,
            invoiceId: invoice.id,
            amount: allocated,
            balanceAfter: newBalanceDue,
          },
        });

        receiptCreated = { id: receipt.id, receiptNumber: receipt.receiptNumber, amountReceived: allocated };
      }

      const updatedPayment = await tx.payment.findUnique({ where: { id } });
      return { payment: updatedPayment, receipt: receiptCreated };
    });

    await this.auditLog.record({
      actorId: adminId,
      action: decision === 'APPROVED' ? 'PAYMENT_VERIFIED' : 'PAYMENT_REJECTED',
      entityType: 'Payment',
      entityId: id,
      tenantId: payment.tenantId,
      after: { decision, verifiedAmount: decision === 'APPROVED' ? verifiedAmount : null },
      reason: input.notes?.trim() || null,
    });

    if (result.receipt) {
      await this.auditLog.record({
        actorId: adminId,
        action: 'RECEIPT_GENERATED',
        entityType: 'Receipt',
        entityId: result.receipt.id,
        tenantId: payment.tenantId,
        after: { receiptNumber: result.receipt.receiptNumber, amountReceived: result.receipt.amountReceived },
      });

      const receiptContact =
        payment.tenant?.contacts.find((c) => c.receivesReceipts) ?? payment.tenant?.contacts[0] ?? null;
      if (receiptContact?.email) {
        const receiptVars = {
          receiptNumber: result.receipt.receiptNumber,
          customerName: payment.tenant?.name ?? '—',
          amountReceived: String(result.receipt.amountReceived),
        };
        const receiptTemplated = await this.templateDefinitions.render('RECEIPT_GENERATED', receiptVars);
        await this.mail.send({
          type: 'RECEIPT',
          toEmail: receiptContact.email,
          subject: receiptTemplated?.subject ?? `Payment receipt ${result.receipt.receiptNumber}`,
          body:
            receiptTemplated?.body ??
            `We have received your payment of ₹${result.receipt.amountReceived}. Receipt ${result.receipt.receiptNumber} is attached for your records.`,
          details: [
            { label: 'Receipt number', value: result.receipt.receiptNumber },
            { label: 'Customer', value: payment.tenant?.name ?? '—' },
            { label: 'Amount received', value: `₹${result.receipt.amountReceived}` },
          ],
          tenantId: payment.tenantId,
          receiptId: result.receipt.id,
          dedupeKey: `RECEIPT-${result.receipt.id}`,
        });
      }
    }

    return result.payment;
  }

  async listPaymentMethods() {
    return this.prisma.paymentMethod.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
    });
  }
}
