import { createHash } from 'node:crypto';
import {
  GatewayError,
  gatewayFetch,
  type CheckoutCreated,
  type CheckoutState,
  type CreateCheckoutInput,
  type GatewayCredentials,
  type PaymentGatewayAdapter,
  type ProviderMeta,
  type WebhookEvent,
} from '../gateway-adapter.js';
import { hmacHex, sameSignature } from '../signatures.js';

const API = 'https://api.razorpay.com/v1';

interface RazorpayLink {
  id: string;
  short_url: string;
  status: 'created' | 'partially_paid' | 'paid' | 'expired' | 'cancelled';
  amount: number;
  amount_paid: number;
  payments?: { payment_id: string; amount: number; status: string; method?: string }[] | null;
}

/**
 * Razorpay through hosted Payment Links: the customer pays on Razorpay's page
 * (UPI, cards, net banking, wallets) and is sent back to the pay page.
 * Docs: https://razorpay.com/docs/api/payments/payment-links/
 */
export class RazorpayAdapter implements PaymentGatewayAdapter {
  readonly meta: ProviderMeta = {
    provider: 'RAZORPAY',
    label: 'Razorpay',
    keyIdLabel: 'Key ID',
    keyIdRequired: true,
    keyIdPlaceholder: { TEST: 'rzp_test_…', LIVE: 'rzp_live_…' },
    keySecretLabel: 'Key Secret',
    keySecretPlaceholder: { TEST: '', LIVE: '' },
    webhookSecretLabel: 'Webhook secret',
    webhookEvents: ['payment_link.paid'],
    dashboardUrl: 'https://dashboard.razorpay.com/app/website-app-settings/api-keys',
    notes: 'Best for India: UPI, cards, net banking and wallets in INR.',
  };

  private call<T>(credentials: GatewayCredentials, path: string, init: RequestInit = {}) {
    const auth = Buffer.from(`${credentials.keyId}:${credentials.keySecret}`).toString('base64');
    return gatewayFetch<T>(
      'Razorpay',
      `${API}${path}`,
      { ...init, headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json', ...init.headers } },
      (body, status) => (body as { error?: { description?: string } })?.error?.description ?? `HTTP ${status}`,
    );
  }

  async testCredentials(credentials: GatewayCredentials) {
    const prefix = credentials.mode === 'LIVE' ? 'rzp_live_' : 'rzp_test_';
    if (!credentials.keyId.startsWith(prefix)) {
      throw new GatewayError(`A ${credentials.mode.toLowerCase()} mode Razorpay Key ID starts with "${prefix}".`);
    }
    await this.call(credentials, '/payments?count=1');
  }

  async createCheckout(credentials: GatewayCredentials, input: CreateCheckoutInput): Promise<CheckoutCreated> {
    const customer: Record<string, string> = { name: input.customer.name.slice(0, 100) };
    if (input.customer.email) customer.email = input.customer.email;
    if (input.customer.phone) customer.contact = input.customer.phone;

    const link = await this.call<RazorpayLink>(credentials, '/payment_links', {
      method: 'POST',
      body: JSON.stringify({
        amount: Math.round(input.amount * 100),
        currency: input.currency,
        accept_partial: false,
        reference_id: input.referenceId.slice(0, 40),
        description: input.description.slice(0, 2048),
        customer,
        // CortexNow sends its own emails; Razorpay should not.
        notify: { sms: false, email: false },
        reminder_enable: false,
        callback_url: input.returnUrl,
        callback_method: 'get',
        expire_by: Math.floor(input.expiresAt.getTime() / 1000),
        notes: input.notes,
      }),
    });
    return { gatewayOrderId: link.id, checkoutUrl: link.short_url };
  }

  async getCheckoutState(credentials: GatewayCredentials, gatewayOrderId: string): Promise<CheckoutState> {
    const link = await this.call<RazorpayLink>(credentials, `/payment_links/${encodeURIComponent(gatewayOrderId)}`);
    if (link.status === 'paid') {
      const payment = link.payments?.find((p) => p.status === 'captured') ?? link.payments?.[0];
      if (!payment) return { status: 'PENDING' };
      return { status: 'PAID', gatewayPaymentId: payment.payment_id, amountPaid: link.amount_paid / 100, method: payment.method ?? null };
    }
    if (link.status === 'expired') return { status: 'EXPIRED', reason: 'The payment link expired.' };
    if (link.status === 'cancelled') return { status: 'FAILED', reason: 'The payment link was cancelled.' };
    return { status: 'PENDING' };
  }

  matchesReturn(credentials: GatewayCredentials, params: Record<string, string>, gatewayOrderId: string) {
    if (params.razorpay_payment_link_id !== gatewayOrderId) return false;
    const payload = [
      gatewayOrderId,
      params.razorpay_payment_link_reference_id ?? '',
      params.razorpay_payment_link_status ?? '',
      params.razorpay_payment_id ?? '',
    ].join('|');
    return sameSignature(hmacHex(credentials.keySecret, payload), params.razorpay_signature);
  }

  async parseWebhook(credentials: GatewayCredentials, rawBody: Buffer, headers: Record<string, string | undefined>): Promise<WebhookEvent | null> {
    if (!credentials.webhookSecret) return null;
    if (!sameSignature(hmacHex(credentials.webhookSecret, rawBody), headers['x-razorpay-signature'])) return null;
    const body = JSON.parse(rawBody.toString('utf8')) as { event?: string; payload?: { payment_link?: { entity?: { id?: string } } } };
    return {
      eventId: headers['x-razorpay-event-id'] ?? createHash('sha256').update(rawBody).digest('hex'),
      eventType: body.event ?? 'unknown',
      gatewayOrderId: body.payload?.payment_link?.entity?.id ?? null,
      payload: body,
    };
  }
}
