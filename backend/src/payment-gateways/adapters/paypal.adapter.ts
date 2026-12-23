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

interface PayPalCapture {
  id: string;
  status: string;
  amount?: { value: string };
}
interface PayPalOrder {
  id: string;
  status: 'CREATED' | 'SAVED' | 'APPROVED' | 'VOIDED' | 'COMPLETED' | 'PAYER_ACTION_REQUIRED';
  links?: { rel: string; href: string }[];
  purchase_units?: { payments?: { captures?: PayPalCapture[] } }[];
}

function base(credentials: GatewayCredentials) {
  return credentials.mode === 'LIVE' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
}

function describe(body: unknown, status: number) {
  const b = body as { message?: string; details?: { description?: string }[]; error_description?: string } | null;
  return b?.details?.[0]?.description ?? b?.message ?? b?.error_description ?? `HTTP ${status}`;
}

/**
 * PayPal through Orders v2: the customer approves on PayPal's page and is sent
 * back; the order is then captured from the server.
 * Docs: https://developer.paypal.com/docs/api/orders/v2/
 */
export class PayPalAdapter implements PaymentGatewayAdapter {
  readonly meta: ProviderMeta = {
    provider: 'PAYPAL',
    label: 'PayPal',
    keyIdLabel: 'Client ID',
    keyIdRequired: true,
    keyIdPlaceholder: { TEST: 'Sandbox client ID', LIVE: 'Live client ID' },
    keySecretLabel: 'Secret',
    keySecretPlaceholder: { TEST: '', LIVE: '' },
    webhookSecretLabel: 'Webhook ID',
    webhookEvents: ['CHECKOUT.ORDER.APPROVED', 'PAYMENT.CAPTURE.COMPLETED'],
    dashboardUrl: 'https://developer.paypal.com/dashboard/applications',
    notes: 'For customers paying from abroad. PayPal does not process domestic payments within India.',
  };

  private async token(credentials: GatewayCredentials) {
    const auth = Buffer.from(`${credentials.keyId}:${credentials.keySecret}`).toString('base64');
    const res = await gatewayFetch<{ access_token: string }>(
      'PayPal',
      `${base(credentials)}/v1/oauth2/token`,
      { method: 'POST', headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=client_credentials' },
      describe,
    );
    return res.access_token;
  }

  private async call<T>(credentials: GatewayCredentials, path: string, init: RequestInit = {}) {
    const token = await this.token(credentials);
    return gatewayFetch<T>(
      'PayPal',
      `${base(credentials)}${path}`,
      { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...init.headers } },
      describe,
    );
  }

  async testCredentials(credentials: GatewayCredentials) {
    await this.token(credentials);
  }

  async createCheckout(credentials: GatewayCredentials, input: CreateCheckoutInput): Promise<CheckoutCreated> {
    const order = await this.call<PayPalOrder>(credentials, '/v2/checkout/orders', {
      method: 'POST',
      // Makes a retried create return the same order instead of a second one.
      headers: { 'PayPal-Request-Id': `create-${input.referenceId}` },
      body: JSON.stringify({
        intent: 'CAPTURE',
        purchase_units: [
          {
            reference_id: input.referenceId,
            custom_id: input.referenceId,
            invoice_id: input.notes.invoiceNumber || undefined,
            description: input.description.slice(0, 127),
            amount: { currency_code: input.currency, value: input.amount.toFixed(2) },
          },
        ],
        payment_source: {
          paypal: {
            experience_context: {
              return_url: input.returnUrl,
              cancel_url: input.cancelUrl,
              user_action: 'PAY_NOW',
              shipping_preference: 'NO_SHIPPING',
            },
          },
        },
      }),
    });
    const approve = order.links?.find((l) => l.rel === 'payer-action' || l.rel === 'approve');
    if (!approve) throw new Error('PayPal did not return an approval page.');
    return { gatewayOrderId: order.id, checkoutUrl: approve.href };
  }

  async getCheckoutState(credentials: GatewayCredentials, gatewayOrderId: string): Promise<CheckoutState> {
    let order = await this.call<PayPalOrder>(credentials, `/v2/checkout/orders/${encodeURIComponent(gatewayOrderId)}`);
    if (order.status === 'APPROVED') {
      // The customer approved: take the money. The request id makes a repeated capture safe.
      order = await this.call<PayPalOrder>(credentials, `/v2/checkout/orders/${encodeURIComponent(gatewayOrderId)}/capture`, {
        method: 'POST',
        headers: { 'PayPal-Request-Id': `capture-${gatewayOrderId}` },
      });
    }
    if (order.status === 'COMPLETED') {
      const capture = order.purchase_units?.[0]?.payments?.captures?.find((c) => c.status === 'COMPLETED');
      if (!capture) return { status: 'PENDING' };
      return { status: 'PAID', gatewayPaymentId: capture.id, amountPaid: Number(capture.amount?.value ?? 0), method: 'paypal' };
    }
    if (order.status === 'VOIDED') return { status: 'FAILED', reason: 'The PayPal order was voided.' };
    return { status: 'PENDING' };
  }

  matchesReturn(_credentials: GatewayCredentials, params: Record<string, string>, gatewayOrderId: string) {
    // PayPal adds ?token=<order id>; the order is confirmed with PayPal afterwards.
    return params.token === gatewayOrderId;
  }

  async parseWebhook(credentials: GatewayCredentials, rawBody: Buffer, headers: Record<string, string | undefined>): Promise<WebhookEvent | null> {
    if (!credentials.webhookSecret) return null;
    const event = JSON.parse(rawBody.toString('utf8')) as {
      id: string;
      event_type: string;
      resource?: { id?: string; supplementary_data?: { related_ids?: { order_id?: string } } };
    };
    // PayPal verifies its own signatures: ask it whether this event is genuine.
    try {
      const check = await this.call<{ verification_status: string }>(credentials, '/v1/notifications/verify-webhook-signature', {
        method: 'POST',
        body: JSON.stringify({
          auth_algo: headers['paypal-auth-algo'],
          cert_url: headers['paypal-cert-url'],
          transmission_id: headers['paypal-transmission-id'],
          transmission_sig: headers['paypal-transmission-sig'],
          transmission_time: headers['paypal-transmission-time'],
          webhook_id: credentials.webhookSecret,
          webhook_event: event,
        }),
      });
      if (check.verification_status !== 'SUCCESS') return null;
    } catch {
      return null;
    }
    const orderId = event.event_type.startsWith('CHECKOUT.ORDER.')
      ? event.resource?.id
      : event.resource?.supplementary_data?.related_ids?.order_id;
    return { eventId: event.id, eventType: event.event_type, gatewayOrderId: orderId ?? null, payload: event };
  }
}
