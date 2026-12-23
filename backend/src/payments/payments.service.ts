import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { PaymentStatus, VerificationDecision } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { NumberSequenceService } from '../common/number-sequence.service.js';
import { AuditLogService } from '../common/audit-log.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { ReceiptsService } from './receipts.service.js';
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
    private readonly settings: SettingsService,
    private readonly receipts: ReceiptsService,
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
      source: p.source,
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
      source: p.source,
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
    // Compare calendar days in the same time zone used for Indian billing.
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date());
    if (paymentDate.toISOString().slice(0, 10) > today) {
      throw new BadRequestException('The payment date cannot be in the future.');
    }
    const payerName = optionalText(input.payerName, 'Payer name', 150);
    const payerNote = optionalText(input.payerNote, 'Note', 500);

    const invoice = await this.prisma.invoice.findUnique({ where: { id: input.invoiceId } });
    if (!invoice) throw new NotFoundException('Invoice not found.');
    if (invoice.status === 'CANCELLED' || invoice.status === 'DRAFT' || invoice.status === 'PAID' || Number(invoice.balanceDue) <= 0) {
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
        const invoice = await tx.invoice.findUniqueOrThrow({
          where: { id: invoiceId! },
          include: { proforma: { select: { installmentScheduleId: true } } },
        });
        if (invoice.status === 'CANCELLED' || invoice.status === 'DRAFT' || invoice.status === 'PAID' || Number(invoice.balanceDue) <= 0) {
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

        if (invoice.proforma?.installmentScheduleId) {
          await tx.installmentSchedule.update({
            where: { id: invoice.proforma.installmentScheduleId },
            data: {
              paidAmount: newAmountPaid,
              ...(newStatus === 'PAID' ? { status: 'PAID', paidAt: new Date() } : {}),
            },
          });
        }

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

        const appSettings = await this.settings.getRaw();
        const receiptPrefix = appSettings.receiptPrefix?.trim() || 'RCPT';
        const receiptYear = new Date().getUTCFullYear();
        const seqValue = await this.sequences.next('RECEIPT', String(receiptYear), tx);
        const receiptNumber = `${receiptPrefix}-${receiptYear}-${String(seqValue).padStart(4, '0')}`;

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
      this.emailReceipt(result.receipt.id, adminId);
    }

    return result.payment;
  }

  /**
   * Every approved payment's receipt is emailed to the customer straight away,
   * whether the admin approved it or a payment gateway confirmed it. Sending
   * runs in the background: a mail problem never undoes the approval, and the
   * receipt can still be sent again from the Receipts page (the email log
   * records the failure).
   */
  private emailReceipt(receiptId: string, adminId: string) {
    this.receipts
      .sendEmail(receiptId, adminId)
      .catch((error) => this.logger.warn(`Receipt email failed: ${error instanceof Error ? error.message : error}`));
  }

  /**
   * Records money confirmed by a payment gateway and approves it through the
   * same verify() path the admin uses, so the invoice lock, duplicate checks,
   * allocation, excess credit and receipt numbering all stay in one place.
   *
   * Safe to call twice for the same gateway payment: the second call returns
   * the first result. When the invoice can no longer take payments (cancelled
   * or already paid meanwhile) the payment is left SUBMITTED for the admin to
   * review on the Payment Verification page, and the error is rethrown.
   */
  async recordGatewayPayment(input: {
    invoiceId: string;
    amount: number;
    gatewayPaymentId: string;
    gatewayLabel: string;
    method: string | null;
  }): Promise<{ paymentId: string; receiptId: string | null; receiptNumber: string | null }> {
    const amount = round2(input.amount);
    const invoice = await this.prisma.invoice.findUnique({ where: { id: input.invoiceId } });
    if (!invoice) throw new NotFoundException('Invoice not found.');

    // The single Super Admin owns automatic actions in the audit trail.
    const owner = await this.prisma.adminUser.findFirst({
      where: { role: 'SUPER_ADMIN', isActive: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!owner) throw new BadRequestException('No active Super Admin account to record the payment under.');

    let payment = await this.prisma.payment.findFirst({ where: { transactionRef: input.gatewayPaymentId } });
    if (!payment) {
      const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date());
      try {
        payment = await this.prisma.payment.create({
          data: {
            billingAccountId: invoice.billingAccountId,
            tenantId: invoice.tenantId,
            invoiceId: invoice.id,
            status: 'SUBMITTED',
            source: 'GATEWAY',
            amountSubmitted: amount,
            paymentDate: new Date(`${today}T00:00:00.000Z`),
            transactionRef: input.gatewayPaymentId,
            payerNote: `Paid online via ${input.gatewayLabel}${input.method ? ` (${input.method})` : ''}.`,
            hasAmountMismatch: amount !== Number(invoice.balanceDue),
          },
        });
      } catch (error) {
        // A simultaneous call (webhook and return page together) created it first.
        if (!isUniqueViolation(error)) throw error;
        payment = await this.prisma.payment.findFirstOrThrow({ where: { transactionRef: input.gatewayPaymentId } });
      }
      await this.auditLog.record({
        actorId: owner.id,
        action: 'PAYMENT_RECORDED',
        entityType: 'Payment',
        entityId: payment.id,
        tenantId: invoice.tenantId,
        after: { invoiceNumber: invoice.invoiceNumber, amount, transactionRef: input.gatewayPaymentId, source: 'GATEWAY' },
      });
    }

    if (payment.status === 'SUBMITTED' || payment.status === 'UNDER_VERIFICATION') {
      try {
        await this.verify(
          payment.id,
          'APPROVED',
          { verifiedAmount: amount, bankReference: input.gatewayPaymentId, notes: `Confirmed automatically by ${input.gatewayLabel}.` },
          owner.id,
        );
      } catch (error) {
        // A simultaneous call may have approved this gateway payment already: that is success.
        const approved = await this.prisma.payment.findFirst({
          where: { transactionRef: input.gatewayPaymentId, status: 'APPROVED' },
        });
        if (!approved) throw error;
        payment = approved;
      }
    }

    const receipt = await this.prisma.receipt.findFirst({ where: { paymentId: payment.id, voidedAt: null } });
    return { paymentId: payment.id, receiptId: receipt?.id ?? null, receiptNumber: receipt?.receiptNumber ?? null };
  }

  async listPaymentMethods() {
    return this.prisma.paymentMethod.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
    });
  }
}
