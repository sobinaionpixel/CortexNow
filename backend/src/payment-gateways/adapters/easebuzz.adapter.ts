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
  return credentials.mode === 'LIVE' ? 'https://pay.easebuzz.in' : 'https://testpay.easebuzz.in';
}
function dashboardBase(credentials: GatewayCredentials) {
  return credentials.mode === 'LIVE' ? 'https://dashboard.easebuzz.in' : 'https://testdashboard.easebuzz.in';
}

const UDF_COUNT = 10;
const TXNID = /^[a-zA-Z0-9_|\-/]{1,40}$/;
/** Statuses Easebuzz reports for a payment that did not and will not go through. */
const FAILED_STATUSES = new Set(['failure', 'usercancelled', 'dropped', 'bounced']);

interface InitiateResponse {
  status?: number;
  data?: string;
  error_desc?: string;
}

interface EasebuzzTransaction {
  txnid?: string;
  status?: string;
  easepayid?: string;
  easebuzz_id?: string;
  amount?: string | number;
  mode?: string;
  error_Message?: string;
}

/**
 * Initiate Payment request hash, per Easebuzz's own kits:
 * sha512(key|txnid|amount|productinfo|firstname|email|udf1|…|udf10|salt).
 */
export function easebuzzRequestHash(fields: Record<string, string>, salt: string) {
  const udfs = Array.from({ length: UDF_COUNT }, (_, i) => fields[`udf${i + 1}`] ?? '');
  return sha512([fields.key, fields.txnid, fields.amount, fields.productinfo, fields.firstname, fields.email, ...udfs, salt].join('|'));
}

/** Keeps only the characters Easebuzz accepts in a field, trimmed to its limit. */
function clean(value: string, allowed: RegExp, max: number, fallback: string) {
  const out = value.replace(allowed, '').replace(/\s+/g, ' ').trim().slice(0, max);
  return out || fallback;
}

function phoneDigits(phone: string | null | undefined) {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

/** The transaction API's reply has varied in shape; find the record for our txnid. */
function findTransaction(body: unknown, txnid: string): EasebuzzTransaction | null {
  const b = body as { status?: unknown; msg?: unknown; data?: unknown } | null;
  for (const candidate of [b?.msg, b?.data, b]) {
    const list = Array.isArray(candidate) ? candidate : candidate && typeof candidate === 'object' ? [candidate] : [];
    const match = (list as EasebuzzTransaction[]).find((t) => t && typeof t === 'object' && t.txnid === txnid && typeof t.status === 'string');
    if (match) return match;
  }
  return null;
}

/**
 * Easebuzz, an Indian gateway (UPI, cards, net banking, wallets). The customer
 * pays on Easebuzz's hosted page and is sent back by form POST, which the
 * server forwards to the pay page; the result is then read from Easebuzz's
 * transaction API. Built from Easebuzz's official server kits.
 */
export class EasebuzzAdapter implements PaymentGatewayAdapter {
  readonly meta: ProviderMeta = {
    provider: 'EASEBUZZ',
    label: 'Easebuzz',
    keyIdLabel: 'Merchant key',
    keyIdRequired: true,
    keyIdPlaceholder: { TEST: 'Test merchant key', LIVE: 'Live merchant key' },
    keySecretLabel: 'Salt',
    keySecretPlaceholder: { TEST: '', LIVE: '' },
    webhookSecretLabel: 'Webhook secret',
    // Not used: payments are confirmed by checking with Easebuzz directly.
    webhookEvents: [],
    dashboardUrl: 'https://dashboard.easebuzz.in/',
    notes:
      'Indian gateway: UPI, cards, net banking and wallets in INR. Customers need an email and phone number on their contact. Payments are confirmed by checking with Easebuzz directly, so no webhook is needed. Test connection creates an unpaid ₹1 test transaction in your Easebuzz dashboard.',
  };

  private async initiate(credentials: GatewayCredentials, fields: Record<string, string>) {
    const payload: Record<string, string> = { key: credentials.keyId, ...fields };
    for (let i = 1; i <= 7; i++) payload[`udf${i}`] ??= '';
    payload.hash = easebuzzRequestHash(payload, credentials.keySecret);
    // udf8–udf10 are part of the hash but are not sent.
    delete payload.udf8;
    delete payload.udf9;
    delete payload.udf10;
    const res = await gatewayFetch<InitiateResponse>(
      'Easebuzz',
      `${payBase(credentials)}/payment/initiateLink`,
      { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams(payload).toString() },
      (b, status) => (b as InitiateResponse | null)?.error_desc ?? `HTTP ${status}`,
    );
    if (res.status !== 1 || !res.data) {
      const reason = res.error_desc ?? (typeof res.data === 'string' ? res.data : 'Easebuzz refused the request.');
      throw new Error(/hash|key/i.test(reason) ? `Easebuzz rejected the merchant key or salt: ${reason}` : reason);
    }
    return res.data;
  }

  async testCredentials(credentials: GatewayCredentials) {
    await this.initiate(credentials, {
      txnid: `cntest${Date.now()}`,
      amount: '1.00',
      productinfo: 'Connection test',
      firstname: 'Connection test',
      email: 'connection.test@example.com',
      phone: '9999999999',
      surl: 'https://example.com/',
      furl: 'https://example.com/',
    });
  }

  async createCheckout(credentials: GatewayCredentials, input: CreateCheckoutInput): Promise<CheckoutCreated> {
    if (!TXNID.test(input.referenceId)) throw new Error('Checkout reference is not a valid Easebuzz transaction id.');
    const email = input.customer.email?.trim();
    const phone = phoneDigits(input.customer.phone);
    if (!email) throw new Error("Easebuzz needs the customer's email address; add one to the customer's contact.");
    if (!phone) throw new Error("Easebuzz needs the customer's phone number; add one to the customer's contact.");

    const accessKey = await this.initiate(credentials, {
      txnid: input.referenceId,
      amount: input.amount.toFixed(2),
      productinfo: clean(input.description, /[^a-zA-Z0-9\s|-]/g, 45, 'Invoice payment'),
      firstname: clean(input.customer.name, /[^a-zA-Z0-9&'\-._ ()/,@]/g, 150, 'Customer'),
      email,
      phone,
      surl: input.postReturnUrl,
      furl: input.postReturnUrl,
      udf1: (input.notes.invoiceNumber ?? '').replace(/[^a-zA-Z0-9\-/]/g, '').slice(0, 50),
    });
    return { gatewayOrderId: input.referenceId, checkoutUrl: `${payBase(credentials)}/pay/${encodeURIComponent(accessKey)}` };
  }

  async getCheckoutState(credentials: GatewayCredentials, gatewayOrderId: string): Promise<CheckoutState> {
    const body = await gatewayFetch<unknown>(
      'Easebuzz',
      `${dashboardBase(credentials)}/transaction/v2/retrieve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({
          key: credentials.keyId,
          txnid: gatewayOrderId,
          hash: sha512(`${credentials.keyId}|${gatewayOrderId}|${credentials.keySecret}`),
        }).toString(),
      },
      (b, status) => (b as { msg?: string } | null)?.msg ?? `HTTP ${status}`,
    );
    const txn = findTransaction(body, gatewayOrderId);
    // Not found yet: the customer has not paid (or not finished paying).
    if (!txn?.status) return { status: 'PENDING' };
    const status = txn.status.toLowerCase();
    if (status === 'success') {
      const id = txn.easepayid ?? txn.easebuzz_id;
      if (!id) return { status: 'PENDING' };
      return { status: 'PAID', gatewayPaymentId: String(id), amountPaid: Number(txn.amount ?? 0), method: txn.mode ?? null };
    }
    if (FAILED_STATUSES.has(status)) {
      return { status: 'FAILED', reason: txn.error_Message?.slice(0, 200) || `Easebuzz reported the payment as ${txn.status}.` };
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
    // Easebuzz's kits document no webhook signature; payments are confirmed
    // through the transaction API instead (return page and background check).
    return null;
  }
}
