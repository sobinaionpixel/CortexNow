import { createHash } from 'node:crypto';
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

const sha512 = (value: string) => createHash('sha512').update(value).digest('hex').toLowerCase();

function payBase(credentials: GatewayCredentials) {
  return credentials.mode === 'LIVE' ? 'https://secure.payu.in' : 'https://test.payu.in';
}
function apiUrl(credentials: GatewayCredentials) {
  return credentials.mode === 'LIVE'
    ? 'https://info.payu.in/merchant/postservice.php?form=2'
    : 'https://test.payu.in/merchant/postservice.php?form=2';
}

const TXNID = /^[A-Za-z0-9]{1,25}$/;
const FAILED_STATUSES = new Set(['failure', 'failed', 'usercancelled', 'dropped', 'bounced']);

/** PayU transaction ids are at most 25 characters: derived from our checkout id, so it can be rebuilt. */
export function payuTxnId(referenceId: string) {
  return `CN${referenceId.replace(/-/g, '').slice(0, 20)}`;
}

/** Checkout request hash: sha512(key|txnid|amount|productinfo|firstname|email|udf1|…|udf5||||||salt). */
export function payuRequestHash(f: Record<string, string>, salt: string) {
  const udfs = [1, 2, 3, 4, 5].map((i) => f[`udf${i}`] ?? '');
  return sha512([f.key, f.txnid, f.amount, f.productinfo, f.firstname, f.email, ...udfs, '', '', '', '', '', salt].join('|'));
}

function clean(value: string, allowed: RegExp, max: number, fallback: string) {
  const out = value.replace(allowed, '').replace(/\s+/g, ' ').trim().slice(0, max);
  return out || fallback;
}

function phoneDigits(phone: string | null | undefined) {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

/**
 * The amount paid towards the invoice. PayU can charge the customer a handling
 * fee on top (amt = order amount + additional_charges); that fee is PayU's, so
 * it must not be recorded as money received against the invoice.
 */
function orderAmount(txn: { amt?: string; transaction_amount?: string; additional_charges?: string }) {
  const order = Number(txn.transaction_amount);
  if (Number.isFinite(order) && order > 0) return order;
  const total = Number(txn.amt ?? 0);
  const fee = Number(txn.additional_charges ?? 0);
  return Number.isFinite(fee) && fee > 0 && fee < total ? Math.round((total - fee) * 100) / 100 : total;
}

interface VerifyResponse {
  status?: number;
  msg?: string;
  transaction_details?: Record<
    string,
    {
      status?: string;
      mihpayid?: string;
      /** What the customer was charged in total, including PayU's handling fee if the account passes it on. */
      amt?: string;
      /** The order amount: what was asked for in the checkout, without that fee. */
      transaction_amount?: string;
      additional_charges?: string;
      mode?: string;
      /** PayU's finer status, e.g. "bounced" when the PayU page was left before paying. */
      unmappedstatus?: string;
      error_Message?: string;
      field9?: string;
    }
  >;
}

/**
 * Why a PayU payment did not go through, in words for the customer. PayU's own
 * error_Message is often "NO ERROR" on a failure, so it is used only when it
 * says something.
 */
export function payuFailureReason(txn: { status?: string; unmappedstatus?: string; error_Message?: string; field9?: string }): string {
  const status = txn.status?.toLowerCase() ?? '';
  const finer = txn.unmappedstatus?.toLowerCase() ?? '';
  if (status === 'usercancelled' || finer === 'usercancelled') {
    return 'The payment was cancelled on the PayU page. No money was charged.';
  }
  if (status === 'bounced' || status === 'dropped' || finer === 'bounced' || finer === 'dropped') {
    return 'The payment was not completed on the PayU page. No money was charged.';
  }
  const message = txn.error_Message?.trim() ?? '';
  const detail = message && !/^no error$/i.test(message) ? message : txn.field9?.trim();
  return `The payment was declined${detail ? `: ${detail}` : ''}. No money was charged.`.slice(0, 200);
}

/**
 * PayU India, hosted checkout. The customer's browser posts a signed form to
 * PayU (built by checkoutForm on a server page), pays there, and is sent back
 * by form POST, which the server forwards to the pay page. The result is read
 * from PayU's verify_payment API.
 */
export class PayUAdapter implements PaymentGatewayAdapter {
  readonly meta: ProviderMeta = {
    provider: 'PAYU',
    label: 'PayU',
    keyIdLabel: 'Merchant key',
    keyIdRequired: true,
    keyIdPlaceholder: { TEST: 'Test merchant key', LIVE: 'Live merchant key' },
    keySecretLabel: 'Salt',
    keySecretPlaceholder: { TEST: '', LIVE: '' },
    webhookSecretLabel: 'Webhook secret',
    // Not used: payments are confirmed by checking with PayU directly.
    webhookEvents: [],
    dashboardUrl: 'https://onboarding.payu.in/app/account',
    notes:
      'Indian gateway: UPI, cards, net banking and wallets in INR. Customers need an email and phone number on their contact. Payments are confirmed by checking with PayU directly, so no webhook is needed.',
  };

  private async verify(credentials: GatewayCredentials, txnid: string) {
    const body = await gatewayFetch<VerifyResponse>(
      'PayU',
      apiUrl(credentials),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({
          key: credentials.keyId,
          command: 'verify_payment',
          var1: txnid,
          hash: sha512(`${credentials.keyId}|verify_payment|${txnid}|${credentials.keySecret}`),
        }).toString(),
      },
      (b, status) => (b as VerifyResponse | null)?.msg ?? `HTTP ${status}`,
    );
    if (!body.transaction_details && /hash|key|merchant/i.test(body.msg ?? '')) {
      throw new Error(`PayU rejected the merchant key or salt: ${body.msg}`);
    }
    return body;
  }

  async testCredentials(credentials: GatewayCredentials) {
    // Looks up a transaction that does not exist: PayU checks the key and salt and charges nothing.
    await this.verify(credentials, `CNTEST${Date.now()}`);
  }

  async createCheckout(credentials: GatewayCredentials, input: CreateCheckoutInput): Promise<CheckoutCreated> {
    // Fail now, not on PayU's page, if PayU would refuse the customer details.
    this.checkoutForm(credentials, input);
    return { gatewayOrderId: payuTxnId(input.referenceId), checkoutUrl: input.formRedirectUrl };
  }

  checkoutForm(credentials: GatewayCredentials, input: CreateCheckoutInput) {
    const email = input.customer.email?.trim();
    const phone = phoneDigits(input.customer.phone);
    if (!email) throw new Error("PayU needs the customer's email address; add one to the customer's contact.");
    if (!phone) throw new Error("PayU needs the customer's phone number; add one to the customer's contact.");
    const fields: Record<string, string> = {
      key: credentials.keyId,
      txnid: payuTxnId(input.referenceId),
      amount: input.amount.toFixed(2),
      productinfo: clean(input.description, /[^a-zA-Z0-9\s\-/.,]/g, 100, 'Invoice payment'),
      firstname: clean(input.customer.name, /[^a-zA-Z0-9\s.&'-]/g, 60, 'Customer'),
      email,
      phone,
      surl: input.postReturnUrl,
      furl: input.postReturnUrl,
      udf1: (input.notes.invoiceNumber ?? '').replace(/[^a-zA-Z0-9\-/]/g, '').slice(0, 50),
    };
    fields.hash = payuRequestHash(fields, credentials.keySecret);
    return { action: `${payBase(credentials)}/_payment`, fields };
  }

  async getCheckoutState(credentials: GatewayCredentials, gatewayOrderId: string): Promise<CheckoutState> {
    const body = await this.verify(credentials, gatewayOrderId);
    const txn = body.transaction_details?.[gatewayOrderId];
    const status = txn?.status?.toLowerCase();
    if (!txn || !status || status === 'not found') return { status: 'PENDING' };
    if (status === 'success') {
      if (!txn.mihpayid || txn.mihpayid === 'Not Found') return { status: 'PENDING' };
      return { status: 'PAID', gatewayPaymentId: txn.mihpayid, amountPaid: orderAmount(txn), method: txn.mode ?? null };
    }
    if (FAILED_STATUSES.has(status)) {
      return { status: 'FAILED', reason: payuFailureReason(txn) };
    }
    return { status: 'PENDING' };
  }

  matchesReturn(_credentials: GatewayCredentials, params: Record<string, string>, gatewayOrderId: string) {
    return params.txnid === gatewayOrderId;
  }

  pickPostReturnParams(body: Record<string, unknown>): Record<string, string> {
    const txnid = body.txnid;
    return typeof txnid === 'string' && TXNID.test(txnid) ? { txnid } : {};
  }

  async parseWebhook(): Promise<WebhookEvent | null> {
    // Payments are confirmed through verify_payment (return page and background check).
    return null;
  }
}
