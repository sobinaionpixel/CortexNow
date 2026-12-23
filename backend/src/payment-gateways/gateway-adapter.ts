/**
 * The contract every payment gateway implements. Adding a provider means
 * writing one adapter and registering it in gateway-registry.ts; the billing
 * code (attempts, payments, receipts) does not change.
 */

export interface GatewayCredentials {
  /** Public identifier: Razorpay Key ID, PayPal Client ID, Paddle client-side token, Stripe publishable key. */
  keyId: string;
  /** Server secret: Razorpay Key Secret, Stripe secret key, PayPal secret, Paddle API key. */
  keySecret: string;
  /** Webhook signing secret (PayPal: the webhook ID). */
  webhookSecret: string | null;
  mode: 'TEST' | 'LIVE';
}

/** What the Settings page shows for a provider, so the admin knows what to enter. */
export interface ProviderMeta {
  provider: string;
  label: string;
  keyIdLabel: string;
  keyIdRequired: boolean;
  keyIdPlaceholder: { TEST: string; LIVE: string };
  keySecretLabel: string;
  keySecretPlaceholder: { TEST: string; LIVE: string };
  webhookSecretLabel: string;
  /** Events to subscribe to in the provider's dashboard. */
  webhookEvents: string[];
  dashboardUrl: string;
  /** Shown under the form: limits worth knowing before choosing this provider. */
  notes: string;
}

export interface CreateCheckoutInput {
  /** Rupees, already rounded to paise. Set by the server from the invoice balance. */
  amount: number;
  currency: 'INR';
  /** Our attempt id; the gateway echoes it back so a payment can be matched. */
  referenceId: string;
  description: string;
  customer: { name: string; email?: string | null; phone?: string | null };
  /** The customer's pay page for this invoice. */
  payPageUrl: string;
  /** Where the gateway sends the customer after paying. Has a query string already. */
  returnUrl: string;
  /** Where the gateway sends the customer if they cancel. */
  cancelUrl: string;
  /**
   * For gateways that send the customer back with a form POST (which a page
   * cannot receive): a server address that forwards the browser to returnUrl.
   */
  postReturnUrl: string;
  /**
   * For gateways whose checkout starts with a form POST from the browser: a
   * server page that builds that form and submits it (see checkoutForm).
   */
  formRedirectUrl: string;
  expiresAt: Date;
  notes: Record<string, string>;
}

export interface CheckoutCreated {
  gatewayOrderId: string;
  /** Where to send the customer's browser. */
  checkoutUrl: string;
}

export type CheckoutState =
  | { status: 'PAID'; gatewayPaymentId: string; amountPaid: number; method: string | null }
  | { status: 'PENDING' }
  | { status: 'EXPIRED' | 'FAILED'; reason: string };

export interface WebhookEvent {
  eventId: string;
  eventType: string;
  /** The checkout the event is about, when it concerns one. */
  gatewayOrderId: string | null;
  payload: unknown;
}

export interface PaymentGatewayAdapter {
  readonly meta: ProviderMeta;
  /** Throws an Error with a readable message when the keys are wrong. */
  testCredentials(credentials: GatewayCredentials): Promise<void>;
  createCheckout(credentials: GatewayCredentials, input: CreateCheckoutInput): Promise<CheckoutCreated>;
  /**
   * Asks the gateway itself. This, not the browser, decides whether money was
   * received. May complete the payment when the provider needs it (PayPal capture).
   */
  getCheckoutState(credentials: GatewayCredentials, gatewayOrderId: string): Promise<CheckoutState>;
  /**
   * Whether the parameters on the return URL refer to this checkout, checking
   * their signature where the provider signs them. The payment itself is then
   * confirmed with getCheckoutState, so an unsigned return can never mark
   * anything paid on its own.
   */
  matchesReturn(credentials: GatewayCredentials, params: Record<string, string>, gatewayOrderId: string): boolean;
  /**
   * Only for gateways that return by form POST: the fields to pass on to the
   * pay page. Kept to what identifies the checkout; the server then asks the
   * gateway itself whether it was paid.
   */
  pickPostReturnParams?(body: Record<string, unknown>): Record<string, string>;
  /**
   * Only for gateways whose checkout starts with a form POST from the
   * customer's browser: the form to submit. Built again each time the
   * redirect page is opened, from the same checkout.
   */
  checkoutForm?(credentials: GatewayCredentials, input: CreateCheckoutInput): { action: string; fields: Record<string, string> };
  /** Returns the event when its signature is valid, null when it is not. */
  parseWebhook(
    credentials: GatewayCredentials,
    rawBody: Buffer,
    headers: Record<string, string | undefined>,
  ): Promise<WebhookEvent | null>;
}

export class GatewayError extends Error {}

/** Calls a provider's HTTP API with a timeout and a readable error. */
export async function gatewayFetch<T>(label: string, url: string, init: RequestInit, describeError: (body: unknown, status: number) => string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new GatewayError(`Could not reach ${label}. Check the internet connection and try again.`);
  }
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new GatewayError(`${label} rejected the API keys. Check them and the mode (test or live).`);
    throw new GatewayError(`${label} error: ${describeError(body, res.status)}`);
  }
  return body as T;
}
