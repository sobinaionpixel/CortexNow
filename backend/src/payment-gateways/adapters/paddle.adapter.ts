import {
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

interface PaddleTransaction {
  id: string;
  status: 'draft' | 'ready' | 'billed' | 'paid' | 'completed' | 'canceled' | 'past_due';
  details?: { totals?: { grand_total?: string } };
  payments?: { payment_attempt_id?: string; status?: string; method_details?: { type?: string } }[];
}

function base(credentials: GatewayCredentials) {
  return credentials.mode === 'LIVE' ? 'https://api.paddle.com' : 'https://sandbox-api.paddle.com';
}

/**
 * Paddle Billing. Paddle's checkout opens on our own pay page through Paddle.js
 * (the client-side token is public by design), so the checkout URL is the pay
 * page with the transaction id; the pay page opens the overlay.
 * Docs: https://developer.paddle.com/api-reference/transactions/create-transaction
 */
export class PaddleAdapter implements PaymentGatewayAdapter {
  readonly meta: ProviderMeta = {
    provider: 'PADDLE',
    label: 'Paddle',
    keyIdLabel: 'Client-side token',
    keyIdRequired: true,
    keyIdPlaceholder: { TEST: 'test_…', LIVE: 'live_…' },
    keySecretLabel: 'API key',
    keySecretPlaceholder: { TEST: 'pdl_sdbx_apikey_…', LIVE: 'pdl_live_apikey_…' },
    webhookSecretLabel: 'Notification secret key',
    webhookEvents: ['transaction.completed', 'transaction.paid'],
    dashboardUrl: 'https://vendors.paddle.com/authentication-v2',
    notes:
      'Merchant of record for software sales: Paddle handles tax and invoicing on its side. Add this app’s address as an approved domain in Paddle, and set the pay page as the default payment link.',
  };

  private call<T>(credentials: GatewayCredentials, path: string, init: RequestInit = {}) {
    return gatewayFetch<{ data: T }>(
      'Paddle',
      `${base(credentials)}${path}`,
      { ...init, headers: { Authorization: `Bearer ${credentials.keySecret}`, 'Content-Type': 'application/json', ...init.headers } },
      (b, status) => (b as { error?: { detail?: string } })?.error?.detail ?? `HTTP ${status}`,
    ).then((r) => r.data);
  }

  async testCredentials(credentials: GatewayCredentials) {
    await this.call(credentials, '/event-types');
  }

  async createCheckout(credentials: GatewayCredentials, input: CreateCheckoutInput): Promise<CheckoutCreated> {
    const txn = await this.call<PaddleTransaction>(credentials, '/transactions', {
      method: 'POST',
      body: JSON.stringify({
        items: [
          {
            quantity: 1,
            price: {
              name: input.description.slice(0, 150),
              description: input.description.slice(0, 200),
              // The invoice already includes GST, so the price is tax-inclusive.
              tax_mode: 'internal',
              unit_price: { amount: String(Math.round(input.amount * 100)), currency_code: input.currency },
              product: { name: input.description.slice(0, 150), tax_category: 'standard' },
            },
          },
        ],
        custom_data: input.notes,
      }),
    });
    const url = new URL(input.payPageUrl);
    url.searchParams.set('paddle_txn', txn.id);
    return { gatewayOrderId: txn.id, checkoutUrl: url.toString() };
  }

  async getCheckoutState(credentials: GatewayCredentials, gatewayOrderId: string): Promise<CheckoutState> {
    const txn = await this.call<PaddleTransaction>(credentials, `/transactions/${encodeURIComponent(gatewayOrderId)}`);
    if (txn.status === 'paid' || txn.status === 'completed') {
      const payment = txn.payments?.find((p) => p.status === 'captured') ?? txn.payments?.[0];
      return {
        status: 'PAID',
        gatewayPaymentId: payment?.payment_attempt_id ?? txn.id,
        amountPaid: Number(txn.details?.totals?.grand_total ?? 0) / 100,
        method: payment?.method_details?.type ?? null,
      };
    }
    if (txn.status === 'canceled') return { status: 'FAILED', reason: 'The Paddle checkout was cancelled.' };
    return { status: 'PENDING' };
  }

  matchesReturn(_credentials: GatewayCredentials, params: Record<string, string>, gatewayOrderId: string) {
    return params.paddle_txn === gatewayOrderId;
  }

  async parseWebhook(credentials: GatewayCredentials, rawBody: Buffer, headers: Record<string, string | undefined>): Promise<WebhookEvent | null> {
    if (!credentials.webhookSecret) return null;
    const sig = parseSignatureHeader(headers['paddle-signature'], ';');
    const ts = sig.ts?.[0];
    if (!freshTimestamp(ts)) return null;
    const expected = hmacHex(credentials.webhookSecret, `${ts}:${rawBody.toString('utf8')}`);
    if (!(sig.h1 ?? []).some((h) => sameSignature(expected, h))) return null;
    const body = JSON.parse(rawBody.toString('utf8')) as { event_id: string; event_type: string; data?: { id?: string } };
    return {
      eventId: body.event_id,
      eventType: body.event_type,
      gatewayOrderId: body.event_type.startsWith('transaction.') ? (body.data?.id ?? null) : null,
      payload: body,
    };
  }
}
