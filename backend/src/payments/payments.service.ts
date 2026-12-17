import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { PaymentStatus, VerificationDecision } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { NumberSequenceService } from '../common/number-sequence.service.js';
import { AuditLogService } from '../common/audit-log.service.js';
import { MailService } from '../emails/mail.service.js';
import { EmailTemplateDefinitionsService } from '../emails/email-templates.service.js';
import { ReceiptPdfService } from './receipt-pdf.service.js';
import { calendarDate, isUniqueViolation, optionalText, positiveMoney, round2 } from '../common/validation.js';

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

/** A bank reference compared without regard to spaces or letter case. */
function normaliseRef(ref: string) {
  return ref.replace(/\s+/g, '').toUpperCase();
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sequences: NumberSequenceService,
    private readonly auditLog: AuditLogService,
    private readonly mail: MailService,
    private readonly templateDefinitions: EmailTemplateDefinitionsService,
    private readonly receiptPdf: ReceiptPdfService,
  ) {}

  async list(status?: string) {
    const payments = await this.prisma.payment.findMany({
      where: status ? { status: status as PaymentStatus } : undefined,
      include: { tenant: true, invoice: true },
      orderBy: { submittedAt: 'desc' },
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

  async record(input: RecordPaymentInput, adminId: string) {
    if (!input?.invoiceId || typeof input.invoiceId !== 'string') {
      throw new BadRequestException('Select an invoice.');
    }
    const amount = positiveMoney(input.amountSubmitted, 'Amount');
    const transactionRef = optionalText(input.transactionRef, 'Transaction reference', 100);
    if (!transactionRef) throw new BadRequestException('A transaction reference is required.');
    const paymentDate = calendarDate(input.paymentDate, 'Payment date');
    // One day of slack for time zones ahead of UTC.
    if (paymentDate.getTime() > Date.now() + 86_400_000) {
      throw new BadRequestException('The payment date cannot be in the future.');
    }
    const payerName = optionalText(input.payerName, 'Payer name', 150);
    const payerNote = optionalText(input.payerNote, 'Note', 500);

    const invoice = await this.prisma.invoice.findUnique({ where: { id: input.invoiceId } });
    if (!invoice) throw new NotFoundException('Invoice not found.');
    if (invoice.status === 'CANCELLED' || invoice.status === 'DRAFT') {
      throw new BadRequestException('Payments can only be recorded against an issued invoice.');
    }

    let paymentMethodId: string | null = null;
    if (input.paymentMethodId) {
      const method = await this.prisma.paymentMethod.findFirst({
        where: { id: String(input.paymentMethodId), isActive: true },
      });
      if (!method) throw new BadRequestException('Unknown payment method.');
      paymentMethodId = method.id;
    }

    // Duplicates are flagged for review, not blocked.
    const duplicate = await this.prisma.payment.findFirst({
      where: { transactionRef, status: { in: ['SUBMITTED', 'UNDER_VERIFICATION', 'APPROVED'] } },
    });

    const payment = await this.prisma.payment.create({
      data: {
        billingAccountId: invoice.billingAccountId,
        tenantId: invoice.tenantId,
        invoiceId: invoice.id,
        paymentMethodId,
        status: 'SUBMITTED',
        amountSubmitted: amount,
        paymentDate,
        transactionRef,
        payerName,
        payerNote,
        isDuplicateRef: Boolean(duplicate),
        hasAmountMismatch: amount !== Number(invoice.balanceDue),
      },
    });

    await this.auditLog.record({
      actorId: adminId,
      action: 'PAYMENT_RECORDED',
      entityType: 'Payment',
      entityId: payment.id,
      tenantId: invoice.tenantId,
      after: { invoiceNumber: invoice.invoiceNumber, amount, transactionRef },
    });

    return payment;
  }

  async verify(id: string, decision: VerificationDecision, input: VerifyInput, adminId: string) {
    if (decision !== 'APPROVED' && decision !== 'REJECTED') {
      throw new BadRequestException('Decision must be APPROVED or REJECTED.');
    }

    const payment = await this.prisma.payment.findUnique({
      where: { id },
      include: { tenant: { include: { contacts: true } } },
    });
    if (!payment) throw new NotFoundException('Payment not found.');
    if (payment.status !== 'SUBMITTED' && payment.status !== 'UNDER_VERIFICATION') {
      throw new BadRequestException('This payment has already been decided.');
    }

    const approving = decision === 'APPROVED';
    const invoiceId = payment.invoiceId;
    if (approving && !invoiceId) {
      throw new BadRequestException('This payment has no invoice to allocate against.');
    }
    const verifiedAmount =
      approving && input.verifiedAmount !== undefined
        ? positiveMoney(input.verifiedAmount, 'Verified amount')
        : Number(payment.amountSubmitted);
    const bankCreditDate = input.bankCreditDate ? calendarDate(input.bankCreditDate, 'Bank credit date') : null;
    const bankReference = optionalText(input.bankReference, 'Bank reference', 100);
    const notes = optionalText(input.notes, 'Notes', 500);
    const duplicateMessage =
      'Another payment with this transaction reference is already approved. Reject this one if it is a duplicate.';

    const runDecision = () => this.prisma.$transaction(async (tx) => {
      // The invoice row lock must come first: it makes simultaneous decisions wait for each other.
      if (approving) await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invoiceId} FOR UPDATE`;

      // Only one request can move the payment out of the queue.
      const claimed = await tx.payment.updateMany({
        where: { id, status: { in: ['SUBMITTED', 'UNDER_VERIFICATION'] } },
        data: {
          status: decision,
          amountVerified: approving ? verifiedAmount : null,
          approvedRefKey: approving ? normaliseRef(payment.transactionRef) : null,
        },
      });
      if (claimed.count === 0) throw new BadRequestException('This payment has already been decided.');

      await tx.paymentVerification.create({
        data: {
          paymentId: id,
          decision,
          verifiedAmount: approving ? verifiedAmount : null,
          bankCreditDate,
          bankReference,
          notes,
          reviewedById: adminId,
        },
      });

      let receiptCreated: { id: string; receiptNumber: string; amountReceived: number } | null = null;

      if (approving) {
        const invoice = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId! } });
        if (invoice.status === 'CANCELLED' || invoice.status === 'DRAFT') {
          throw new BadRequestException('This invoice cannot take payments. Reject this payment instead.');
        }
        // Covers payments approved before the unique reference key was filled in.
        const alreadyApproved = await tx.payment.findFirst({
          where: { id: { not: id }, transactionRef: payment.transactionRef, status: 'APPROVED' },
        });
        if (alreadyApproved) throw new BadRequestException(duplicateMessage);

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

        if (allocated > 0) {
          await tx.paymentAllocation.create({
            data: { paymentId: id, invoiceId: invoice.id, amount: allocated, activeKey: `${id}:${invoice.id}` },
          });
        }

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
            activePaymentKey: id,
            // The receipt states what was actually received, including any excess held as credit.
            amountReceived: verifiedAmount,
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

        receiptCreated = { id: receipt.id, receiptNumber: receipt.receiptNumber, amountReceived: verifiedAmount };
      }

      const updatedPayment = await tx.payment.findUnique({ where: { id } });
      return { payment: updatedPayment, receipt: receiptCreated };
    });

    let result: Awaited<ReturnType<typeof runDecision>>;
    try {
      result = await runDecision();
    } catch (error) {
      if (isUniqueViolation(error)) throw new BadRequestException(duplicateMessage);
      throw error;
    }

    await this.auditLog.record({
      actorId: adminId,
      action: decision === 'APPROVED' ? 'PAYMENT_VERIFIED' : 'PAYMENT_REJECTED',
      entityType: 'Payment',
      entityId: id,
      tenantId: payment.tenantId,
      after: { decision, verifiedAmount: approving ? verifiedAmount : null },
      reason: notes,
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

        const pdfAttachment = await this.receiptPdf.generate(result.receipt.id).then(
          ({ filename, buffer }) => [{ filename, content: buffer, contentType: 'application/pdf' }],
          (err) => {
            this.logger.warn(`Receipt PDF generation failed, sending email without attachment: ${err instanceof Error ? err.message : err}`);
            return undefined;
          },
        );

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
          attachments: pdfAttachment,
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
