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
import { freshTimestamp, hmacHex, parseSignatureHeader, sameSignature } from '../signatures.js';

const API = 'https://api.stripe.com/v1';

interface StripeSession {
  id: string;
  url: string | null;
  status: 'open' | 'complete' | 'expired';
  payment_status: 'paid' | 'unpaid' | 'no_payment_required';
  amount_total: number | null;
  payment_intent: string | { id: string } | null;
  payment_method_types?: string[];
}

/** Stripe's form encoding: nested keys become a[b][c]=value. */
function form(data: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(data).flatMap(([key, value]) => {
    const name = prefix ? `${prefix}[${key}]` : key;
    if (value === undefined || value === null) return [];
    if (typeof value === 'object') return form(value as Record<string, unknown>, name);
    return [`${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`];
  });
}

/**
 * Stripe through hosted Checkout Sessions: the customer pays on Stripe's page
 * and is sent back to the pay page.
 * Docs: https://docs.stripe.com/api/checkout/sessions
 */
export class StripeAdapter implements PaymentGatewayAdapter {
  readonly meta: ProviderMeta = {
    provider: 'STRIPE',
    label: 'Stripe',
    keyIdLabel: 'Publishable key (optional)',
    keyIdRequired: false,
    keyIdPlaceholder: { TEST: 'pk_test_…', LIVE: 'pk_live_…' },
    keySecretLabel: 'Secret key',
    keySecretPlaceholder: { TEST: 'sk_test_…', LIVE: 'sk_live_…' },
    webhookSecretLabel: 'Webhook signing secret',
    webhookEvents: ['checkout.session.completed'],
    dashboardUrl: 'https://dashboard.stripe.com/apikeys',
    notes: 'Cards worldwide. Stripe India accounts have limits on accepting INR from Indian customers; check your account.',
  };

  private call<T>(credentials: GatewayCredentials, path: string, body?: Record<string, unknown>) {
    return gatewayFetch<T>(
      'Stripe',
      `${API}${path}`,
      {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: `Bearer ${credentials.keySecret}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body ? form(body).join('&') : undefined,
      },
      (b, status) => (b as { error?: { message?: string } })?.error?.message ?? `HTTP ${status}`,
    );
  }

  async testCredentials(credentials: GatewayCredentials) {
    const live = credentials.mode === 'LIVE';
    if (!/^(sk|rk)_(test|live)_/.test(credentials.keySecret) || credentials.keySecret.includes('_live_') !== live) {
      throw new GatewayError(`A ${live ? 'live' : 'test'} mode Stripe secret key starts with "sk_${live ? 'live' : 'test'}_".`);
    }
    await this.call(credentials, '/balance');
  }

  async createCheckout(credentials: GatewayCredentials, input: CreateCheckoutInput): Promise<CheckoutCreated> {
    const session = await this.call<StripeSession>(credentials, '/checkout/sessions', {
      mode: 'payment',
      client_reference_id: input.referenceId,
      customer_email: input.customer.email ?? undefined,
      line_items: {
        0: {
          quantity: 1,
          price_data: {
            currency: input.currency.toLowerCase(),
            unit_amount: Math.round(input.amount * 100),
            product_data: { name: input.description.slice(0, 250) },
          },
        },
      },
      // Stripe replaces {CHECKOUT_SESSION_ID} with the session id.
      success_url: `${input.returnUrl}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: input.cancelUrl,
      // Stripe allows 30 minutes to 24 hours.
      expires_at: Math.floor(Math.max(input.expiresAt.getTime(), Date.now() + 31 * 60_000) / 1000),
      metadata: input.notes,
    });
    if (!session.url) throw new GatewayError('Stripe did not return a checkout page.');
    return { gatewayOrderId: session.id, checkoutUrl: session.url };
  }

  async getCheckoutState(credentials: GatewayCredentials, gatewayOrderId: string): Promise<CheckoutState> {
    const s = await this.call<StripeSession>(credentials, `/checkout/sessions/${encodeURIComponent(gatewayOrderId)}`);
    if (s.payment_status === 'paid') {
      const intent = typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id;
      return { status: 'PAID', gatewayPaymentId: intent ?? s.id, amountPaid: (s.amount_total ?? 0) / 100, method: s.payment_method_types?.[0] ?? null };
    }
    if (s.status === 'expired') return { status: 'EXPIRED', reason: 'The checkout session expired.' };
    return { status: 'PENDING' };
  }

  matchesReturn(_credentials: GatewayCredentials, params: Record<string, string>, gatewayOrderId: string) {
    // Stripe does not sign the return URL; the session is confirmed with Stripe afterwards.
    return params.session_id === gatewayOrderId;
  }

  async parseWebhook(credentials: GatewayCredentials, rawBody: Buffer, headers: Record<string, string | undefined>): Promise<WebhookEvent | null> {
    if (!credentials.webhookSecret) return null;
    const sig = parseSignatureHeader(headers['stripe-signature'], ',');
    const ts = sig.t?.[0];
    if (!freshTimestamp(ts)) return null;
    const expected = hmacHex(credentials.webhookSecret, `${ts}.${rawBody.toString('utf8')}`);
    if (!(sig.v1 ?? []).some((v) => sameSignature(expected, v))) return null;
    const body = JSON.parse(rawBody.toString('utf8')) as { id: string; type: string; data?: { object?: { id?: string; object?: string } } };
    const object = body.data?.object;
    return {
      eventId: body.id,
      eventType: body.type,
      gatewayOrderId: object?.object === 'checkout.session' ? (object.id ?? null) : null,
      payload: body,
    };
  }
}
