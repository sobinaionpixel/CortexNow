import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, Logger, NotFoundException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { GatewayPaymentAttempt, Invoice, PaymentGateway, Tenant, TenantContact } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { PaymentsService } from '../payments/payments.service.js';
import { round2 } from '../common/validation.js';
import { PaymentGatewaysService } from './payment-gateways.service.js';
import { getAdapter } from './gateway-registry.js';
import { backendPublicUrl, frontendUrl } from './urls.js';
import type { CheckoutState, CreateCheckoutInput } from './gateway-adapter.js';
import { backgroundJobsEnabled } from '../common/urls.js';

const PAYABLE_STATUSES = new Set(['ISSUED', 'PARTIALLY_PAID', 'OVERDUE']);

/** Smallest part payment taken online, in rupees (gateways refuse less than ₹1). */
export const MIN_PART_PAYMENT = 1;

/**
 * The part-payment amount a customer asked for, or null for the whole balance.
 * Only rupees with at most two decimals are accepted; the upper limit (the
 * balance due) is checked against the invoice inside the checkout transaction.
 */
export function parseRequestedAmount(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  const amount =
    typeof value === 'number' ? value : typeof value === 'string' && /^\d+(\.\d{1,2})?$/.test(value.trim()) ? Number(value) : NaN;
  const hasAtMostTwoDecimals = Math.abs(amount * 100 - Math.round(amount * 100)) < 1e-6;
  if (!Number.isFinite(amount) || !hasAtMostTwoDecimals) {
    throw new BadRequestException('Enter the amount in rupees, with at most two decimals.');
  }
  if (amount < MIN_PART_PAYMENT) {
    throw new BadRequestException(`The amount must be at least ₹${MIN_PART_PAYMENT.toFixed(2)}.`);
  }
  return round2(amount);
}
/** How long a checkout link stays valid. Razorpay needs at least 15 minutes. */
const CHECKOUT_LIFETIME_MS = 60 * 60_000;
/** An existing link is reused only if it has at least this long left. */
const REUSE_MARGIN_MS = 10 * 60_000;
/** A PROCESSING attempt older than this is assumed interrupted and retried. */
const STUCK_AFTER_MS = 2 * 60_000;
/** How often open checkouts are checked with the gateway in the background. */
const SWEEP_EVERY_MS = 2 * 60_000;
/** Open checkouts checked per sweep, oldest check first, to stay well inside gateway rate limits. */
const SWEEP_BATCH = 25;
/** A checkout still unpaid this long after its link expired is closed as EXPIRED. */
const EXPIRE_GRACE_MS = 24 * 60 * 60_000;

export type CheckoutOutcome =
  | { status: 'PAID'; receiptNumber: string | null; amountPaid: number | null }
  | { status: 'PENDING' }
  | { status: 'NEEDS_REVIEW'; message: string }
  | { status: 'EXPIRED' | 'FAILED'; message: string };


@Injectable()
export class GatewayCheckoutService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(GatewayCheckoutService.name);
  private sweepTimer: NodeJS.Timeout | undefined;
  private sweeping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateways: PaymentGatewaysService,
    private readonly payments: PaymentsService,
  ) {}

  onModuleInit() {
    if (!backgroundJobsEnabled()) return;
    this.sweepTimer = setInterval(() => void this.sweepOpenCheckouts(), SWEEP_EVERY_MS);
    this.sweepTimer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.sweepTimer);
  }

  /**
   * Catches payments that finished without the customer coming back to the
   * pay page and without a webhook (none can reach a local server, and a
   * webhook may not be set up). Also closes checkouts long past expiry.
   */
  async sweepOpenCheckouts(now = new Date()) {
    if (this.sweeping) return { checked: 0, paid: 0, expired: 0 };
    this.sweeping = true;
    let checked = 0;
    let paid = 0;
    let expired = 0;
    try {
      const open = await this.prisma.gatewayPaymentAttempt.findMany({
        where: { status: { in: ['CREATED', 'PROCESSING'] } },
        orderBy: { updatedAt: 'asc' },
        take: SWEEP_BATCH,
        select: { id: true, status: true, expiresAt: true },
      });
      for (const attempt of open) {
        checked++;
        const outcome = await this.reconcile(attempt.id).catch((error: unknown) => {
          this.logger.warn(`Background check of payment ${attempt.id} failed: ${error instanceof Error ? error.message : error}`);
          return null;
        });
        if (outcome?.status === 'PAID') paid++;
        if (outcome?.status === 'PENDING' && attempt.status === 'CREATED' && attempt.expiresAt.getTime() + EXPIRE_GRACE_MS < now.getTime()) {
          const closed = await this.prisma.gatewayPaymentAttempt.updateMany({
            where: { id: attempt.id, status: 'CREATED' },
            data: { status: 'EXPIRED', failureReason: 'The payment link expired without a payment.' },
          });
          expired += closed.count;
        } else if (outcome?.status === 'PENDING') {
          // Move it to the back of the queue so every open checkout gets its turn.
          await this.prisma.gatewayPaymentAttempt.updateMany({ where: { id: attempt.id, status: 'CREATED' }, data: { updatedAt: now } });
        }
      }
      if (paid || expired) this.logger.log(`Background payment check: ${paid} paid, ${expired} expired.`);
    } catch (error) {
      this.logger.warn(`Background payment check failed: ${error instanceof Error ? error.message : error}`);
    } finally {
      this.sweeping = false;
    }
    return { checked, paid, expired };
  }

  /**
   * Returns the gateway page to send the customer to. Without `requestedAmount`
   * the checkout is for the invoice's whole balance; with it, for that part
   * payment, which must be at least MIN_PART_PAYMENT and at most the balance
   * as the server reads it now. Repeated clicks or refreshes for the same
   * amount reuse the open link instead of creating more.
   */
  async startCheckout(invoiceId: string, requestedAmount?: unknown): Promise<{ checkoutUrl: string }> {
    const requested = parseRequestedAmount(requestedAmount);
    const gateway = await this.gateways.getActive();
    if (!gateway) throw new BadRequestException('Online payment is not available for this invoice.');
    const adapter = getAdapter(gateway.provider);
    const credentials = this.gateways.credentials(gateway);

    return this.prisma.$transaction(
      async (tx) => {
        // Serialises checkouts for one invoice (double clicks, two tabs).
        await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invoiceId} FOR UPDATE`;
        const invoice = await tx.invoice.findUnique({
          where: { id: invoiceId },
          include: { tenant: { include: { contacts: true } } },
        });
        if (!invoice) throw new NotFoundException('Invoice not found.');
        const balance = round2(Number(invoice.balanceDue));
        if (!PAYABLE_STATUSES.has(invoice.status) || balance <= 0) {
          throw new BadRequestException('This invoice has nothing to pay.');
        }
        if (requested !== null && requested > balance) {
          throw new BadRequestException(`The amount cannot be more than the balance due (₹${balance.toFixed(2)}).`);
        }
        const amount = requested ?? balance;

        const open = await tx.gatewayPaymentAttempt.findFirst({
          where: {
            invoiceId,
            gatewayId: gateway.id,
            status: 'CREATED',
            amount,
            expiresAt: { gt: new Date(Date.now() + REUSE_MARGIN_MS) },
          },
          orderBy: { createdAt: 'desc' },
        });
        if (open) return { checkoutUrl: open.checkoutUrl };

        const attemptId = randomUUID();
        const expiresAt = new Date(Date.now() + CHECKOUT_LIFETIME_MS);

        let created;
        try {
          created = await adapter.createCheckout(credentials, this.checkoutInput(invoice, gateway, attemptId, amount, expiresAt));
        } catch (error) {
          this.logger.warn(`Could not start ${gateway.provider} checkout: ${error instanceof Error ? error.message : error}`);
          throw new BadRequestException('Online payment is unavailable right now. Please try again shortly.');
        }

        await tx.gatewayPaymentAttempt.create({
          data: {
            id: attemptId,
            gatewayId: gateway.id,
            invoiceId,
            amount,
            gatewayOrderId: created.gatewayOrderId,
            checkoutUrl: created.checkoutUrl,
            expiresAt,
          },
        });
        return { checkoutUrl: created.checkoutUrl };
      },
      { timeout: 30_000 },
    );
  }

  /** What a gateway is told about a checkout. Built the same way whenever it is needed again. */
  private checkoutInput(
    invoice: Invoice & { tenant: (Tenant & { contacts: TenantContact[] }) | null },
    gateway: PaymentGateway,
    attemptId: string,
    amount: number,
    expiresAt: Date,
  ): CreateCheckoutInput {
    const contact = invoice.tenant?.contacts.find((c) => c.receivesInvoices && c.isActive) ?? invoice.tenant?.contacts[0] ?? null;
    const invoiceId = invoice.id;
    return {
      amount,
      currency: 'INR',
      referenceId: attemptId,
      description: `Invoice ${invoice.invoiceNumber ?? ''} — ${invoice.billingPeriod}`.trim(),
      customer: {
        name: invoice.tenant?.name ?? invoice.billToNameSnapshot,
        email: contact?.email ?? null,
        phone: contact?.phone ?? null,
      },
      payPageUrl: `${frontendUrl()}/pay/${invoiceId}`,
      postReturnUrl: `${backendPublicUrl()}/public/payment-gateways/${gateway.provider.toLowerCase()}/return/${invoiceId}`,
      formRedirectUrl: `${backendPublicUrl()}/public/checkout/${attemptId}/redirect`,
      returnUrl: `${frontendUrl()}/pay/${invoiceId}?gateway_return=1`,
      cancelUrl: `${frontendUrl()}/pay/${invoiceId}?gateway_cancel=1`,
      expiresAt,
      notes: { invoiceId, invoiceNumber: invoice.invoiceNumber ?? '', attemptId },
    };
  }

  /**
   * For gateways whose checkout starts with a form POST from the browser
   * (PayU): the form for an open checkout. Its amount is the one fixed when the
   * checkout was created; null when the checkout is no longer open.
   */
  async checkoutForm(attemptId: string) {
    const attempt = await this.prisma.gatewayPaymentAttempt.findUnique({
      where: { id: attemptId },
      include: { gateway: true, invoice: { include: { tenant: { include: { contacts: true } } } } },
    });
    if (!attempt || attempt.status !== 'CREATED' || attempt.expiresAt.getTime() < Date.now()) return null;
    // A checkout opened before another payment was recorded may now ask for more than is due:
    // it must not be sent to the gateway (the customer starts a new one for the current balance).
    const balance = round2(Number(attempt.invoice.balanceDue));
    if (!PAYABLE_STATUSES.has(attempt.invoice.status) || Number(attempt.amount) > balance) return null;
    const adapter = getAdapter(attempt.gateway.provider);
    if (!adapter.checkoutForm) return null;
    const input = this.checkoutInput(attempt.invoice, attempt.gateway, attempt.id, Number(attempt.amount), attempt.expiresAt);
    return { form: adapter.checkoutForm(this.gateways.credentials(attempt.gateway), input), invoiceId: attempt.invoiceId, gateway: adapter.meta.label };
  }

  /**
   * Called by the pay page when the customer comes back from the gateway.
   * The return parameters name the checkout (each provider uses its own
   * parameter); without them it checks the invoice's most recent checkout.
   * Either way the gateway is then asked directly whether it was paid.
   */
  async confirmReturn(invoiceId: string, params: Record<string, string>): Promise<CheckoutOutcome> {
    const values = Object.values(params).filter((v) => v.length > 0 && v.length <= 100);
    let attempt: (GatewayPaymentAttempt & { gateway: PaymentGateway }) | null = null;

    if (values.length > 0) {
      attempt = await this.prisma.gatewayPaymentAttempt.findFirst({
        where: { invoiceId, gatewayOrderId: { in: values } },
        include: { gateway: true },
      });
      if (!attempt) throw new NotFoundException('Payment not found for this invoice.');
      const matches = getAdapter(attempt.gateway.provider).matchesReturn(
        this.gateways.credentials(attempt.gateway),
        params,
        attempt.gatewayOrderId,
      );
      if (!matches) throw new BadRequestException('The payment confirmation could not be verified.');
    } else {
      attempt = await this.prisma.gatewayPaymentAttempt.findFirst({
        where: { invoiceId, status: { in: ['CREATED', 'PROCESSING', 'PAID', 'NEEDS_REVIEW'] } },
        orderBy: { createdAt: 'desc' },
        include: { gateway: true },
      });
      if (!attempt) return { status: 'PENDING' };
    }
    return this.reconcile(attempt.id);
  }

  /** Asks the gateway about one checkout and applies the payment if it was paid. */
  async reconcile(attemptId: string): Promise<CheckoutOutcome> {
    const attempt = await this.prisma.gatewayPaymentAttempt.findUnique({
      where: { id: attemptId },
      include: { gateway: true, payment: { include: { receipts: { take: 1 } } } },
    });
    if (!attempt) throw new NotFoundException('Payment not found.');

    if (attempt.status === 'PAID') {
      return {
        status: 'PAID',
        receiptNumber: attempt.payment?.receipts[0]?.receiptNumber ?? null,
        amountPaid: attempt.amountPaid === null ? null : Number(attempt.amountPaid),
      };
    }
    if (attempt.status === 'NEEDS_REVIEW') return { status: 'NEEDS_REVIEW', message: this.reviewMessage() };
    if (attempt.status === 'EXPIRED' || attempt.status === 'FAILED') {
      return { status: attempt.status, message: attempt.failureReason ?? 'This payment was not completed.' };
    }
    if (attempt.status === 'PROCESSING' && attempt.updatedAt.getTime() > Date.now() - STUCK_AFTER_MS) {
      return { status: 'PENDING' };
    }

    let state: CheckoutState;
    try {
      state = await getAdapter(attempt.gateway.provider).getCheckoutState(this.gateways.credentials(attempt.gateway), attempt.gatewayOrderId);
    } catch (error) {
      this.logger.warn(`Could not check ${attempt.gateway.provider} payment ${attempt.gatewayOrderId}: ${error instanceof Error ? error.message : error}`);
      return { status: 'PENDING' };
    }

    if (state.status === 'PENDING') return { status: 'PENDING' };
    if (state.status !== 'PAID') {
      await this.prisma.gatewayPaymentAttempt.updateMany({
        where: { id: attempt.id, status: 'CREATED' },
        data: { status: state.status, failureReason: state.reason },
      });
      return { status: state.status, message: state.reason };
    }
    const paid = state;

    // Paid. Claim the attempt so a webhook and the return page never both apply it.
    const claimed = await this.prisma.gatewayPaymentAttempt.updateMany({
      where: { id: attempt.id, status: attempt.status, updatedAt: attempt.updatedAt },
      data: {
        status: 'PROCESSING',
        gatewayPaymentId: paid.gatewayPaymentId,
        amountPaid: paid.amountPaid,
        method: paid.method,
        paidAt: attempt.paidAt ?? new Date(),
      },
    });
    if (claimed.count === 0) return { status: 'PENDING' };

    try {
      const result = await this.payments.recordGatewayPayment({
        invoiceId: attempt.invoiceId,
        amount: paid.amountPaid,
        gatewayPaymentId: paid.gatewayPaymentId,
        gatewayLabel: getAdapter(attempt.gateway.provider).meta.label,
        method: paid.method,
      });
      await this.prisma.gatewayPaymentAttempt.update({
        where: { id: attempt.id },
        data: { status: 'PAID', paymentId: result.paymentId, failureReason: null },
      });
      // The receipt is emailed by PaymentsService when the payment is approved.
      return { status: 'PAID', receiptNumber: result.receiptNumber, amountPaid: paid.amountPaid };
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Could not apply the payment.';
      this.logger.error(`Gateway payment ${paid.gatewayPaymentId} needs review: ${reason}`);
      const payment = await this.prisma.payment.findFirst({ where: { transactionRef: paid.gatewayPaymentId } });
      await this.prisma.gatewayPaymentAttempt.update({
        where: { id: attempt.id },
        data: { status: 'NEEDS_REVIEW', failureReason: reason.slice(0, 500), paymentId: payment?.id ?? null },
      });
      return { status: 'NEEDS_REVIEW', message: this.reviewMessage() };
    }
  }

  /** Stores the event first, then applies it; a repeated event is acknowledged and skipped. */
  async handleWebhook(providerSlug: string, rawBody: Buffer | undefined, headers: Record<string, string | undefined>) {
    const provider = providerSlug.toUpperCase();
    const adapter = getAdapter(provider);
    if (!rawBody?.length) throw new BadRequestException('Empty webhook body.');

    const candidates = await this.prisma.paymentGateway.findMany({ where: { provider, webhookSecretEnc: { not: null } } });
    let gateway: PaymentGateway | null = null;
    let event = null;
    for (const candidate of candidates) {
      event = await adapter.parseWebhook(this.gateways.credentials(candidate), rawBody, headers);
      if (event) {
        gateway = candidate;
        break;
      }
    }
    if (!event || !gateway) throw new BadRequestException('Invalid webhook signature.');

    let stored;
    try {
      stored = await this.prisma.gatewayWebhookEvent.create({
        data: {
          gatewayId: gateway.id,
          provider,
          providerEventId: event.eventId.slice(0, 150),
          eventType: event.eventType.slice(0, 80),
          signatureValid: true,
          payload: event.payload as object,
        },
      });
    } catch {
      return { received: true, duplicate: true };
    }

    let processingError: string | null = null;
    if (event.gatewayOrderId) {
      const attempt = await this.prisma.gatewayPaymentAttempt.findUnique({ where: { gatewayOrderId: event.gatewayOrderId } });
      if (attempt) {
        try {
          await this.reconcile(attempt.id);
        } catch (error) {
          processingError = error instanceof Error ? error.message : 'Processing failed.';
        }
      }
    }
    await this.prisma.gatewayWebhookEvent.update({
      where: { id: stored.id },
      data: { processedAt: new Date(), processingError: processingError?.slice(0, 1000) ?? null },
    });
    return { received: true };
  }

  /** Admin action: re-check a checkout with the gateway (e.g. when no webhook arrived). */
  async recheck(attemptId: string) {
    return this.reconcile(attemptId);
  }

  private reviewMessage() {
    return 'Your payment was received. We are confirming it and will email your receipt shortly.';
  }
}
