import { createHash, createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RazorpayAdapter } from './adapters/razorpay.adapter.js';
import { StripeAdapter } from './adapters/stripe.adapter.js';
import { PayPalAdapter } from './adapters/paypal.adapter.js';
import { PaddleAdapter } from './adapters/paddle.adapter.js';
import { EasebuzzAdapter, easebuzzRequestHash } from './adapters/easebuzz.adapter.js';
import { PayUAdapter, payuRequestHash, payuTxnId } from './adapters/payu.adapter.js';
import { getAdapter, isOffered, listProviders } from './gateway-registry.js';
import { decryptSecret, encryptSecret } from './secret-box.js';
import type { CreateCheckoutInput, GatewayCredentials } from './gateway-adapter.js';

const sign = (secret: string, data: string | Buffer) => createHmac('sha256', secret).update(data).digest('hex');
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const now = () => String(Math.floor(Date.now() / 1000));

const input: CreateCheckoutInput = {
  amount: 1234.5,
  currency: 'INR',
  referenceId: 'attempt-1',
  description: 'Invoice CN-1 — 2026-12',
  customer: { name: 'School', email: 'a@b.c', phone: null },
  payPageUrl: 'http://localhost:3001/pay/inv-1',
  returnUrl: 'http://localhost:3001/pay/inv-1?gateway_return=1',
  cancelUrl: 'http://localhost:3001/pay/inv-1?gateway_cancel=1',
  postReturnUrl: 'http://localhost:4000/public/payment-gateways/easebuzz/return/inv-1',
  formRedirectUrl: 'http://localhost:4000/public/checkout/attempt-1/redirect',
  expiresAt: new Date(Date.now() + 3_600_000),
  notes: { invoiceId: 'inv-1', invoiceNumber: 'CN-1' },
};

afterEach(() => vi.unstubAllGlobals());

describe('gateway registry', () => {
  it('offers only Razorpay, Easebuzz and PayU; PayPal and Paddle are kept for saved gateways only', () => {
    expect(listProviders().filter((p) => p.offered).map((p) => p.provider)).toEqual(['RAZORPAY', 'EASEBUZZ', 'PAYU']);
    expect(listProviders().filter((p) => !p.offered).map((p) => p.provider)).toEqual(['PAYPAL', 'PADDLE']);
    expect(isOffered('PADDLE')).toBe(false);
    expect(getAdapter('PADDLE').meta.label).toBe('Paddle');
    expect(() => getAdapter('STRIPE')).toThrow('Unsupported payment gateway');
  });
  it('refuses an unknown provider', () => {
    expect(() => getAdapter('NOPE')).toThrow('Unsupported payment gateway');
  });
});

describe('Razorpay', () => {
  const adapter = new RazorpayAdapter();
  const creds: GatewayCredentials = { keyId: 'rzp_test_abc', keySecret: 'secret', webhookSecret: 'whsec', mode: 'TEST' };
  const params = {
    razorpay_payment_id: 'pay_1',
    razorpay_payment_link_id: 'plink_1',
    razorpay_payment_link_reference_id: 'attempt-1',
    razorpay_payment_link_status: 'paid',
  };
  const signature = sign('secret', 'plink_1|attempt-1|paid|pay_1');

  it('accepts a correctly signed return and rejects a tampered or unsigned one', () => {
    expect(adapter.matchesReturn(creds, { ...params, razorpay_signature: signature }, 'plink_1')).toBe(true);
    expect(adapter.matchesReturn(creds, { ...params, razorpay_payment_link_status: 'created', razorpay_signature: signature }, 'plink_1')).toBe(false);
    expect(adapter.matchesReturn(creds, params, 'plink_1')).toBe(false);
    expect(adapter.matchesReturn(creds, { ...params, razorpay_signature: signature }, 'plink_OTHER')).toBe(false);
  });

  it('verifies webhook signatures', async () => {
    const body = Buffer.from(JSON.stringify({ event: 'payment_link.paid', payload: { payment_link: { entity: { id: 'plink_1' } } } }));
    await expect(adapter.parseWebhook(creds, body, { 'x-razorpay-signature': sign('whsec', body), 'x-razorpay-event-id': 'e1' })).resolves.toMatchObject({
      eventId: 'e1',
      gatewayOrderId: 'plink_1',
    });
    await expect(adapter.parseWebhook(creds, body, { 'x-razorpay-signature': sign('wrong', body) })).resolves.toBeNull();
    await expect(adapter.parseWebhook({ ...creds, webhookSecret: null }, body, {})).resolves.toBeNull();
  });

  it('rejects a live key in test mode without calling Razorpay', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(adapter.testCredentials({ ...creds, keyId: 'rzp_live_x' })).rejects.toThrow('rzp_test_');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('creates a fixed-amount link in paise with Razorpay notifications off, and reads a paid link', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ id: 'plink_1', short_url: 'https://rzp.io/i/x' }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(adapter.createCheckout(creds, input)).resolves.toEqual({ gatewayOrderId: 'plink_1', checkoutUrl: 'https://rzp.io/i/x' });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ amount: 123450, accept_partial: false, notify: { sms: false, email: false } });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(json({ status: 'paid', amount_paid: 123450, payments: [{ payment_id: 'pay_9', status: 'captured', method: 'upi' }] })),
    );
    await expect(adapter.getCheckoutState(creds, 'plink_1')).resolves.toEqual({ status: 'PAID', gatewayPaymentId: 'pay_9', amountPaid: 1234.5, method: 'upi' });
  });
});

describe('Stripe', () => {
  const adapter = new StripeAdapter();
  const creds: GatewayCredentials = { keyId: '', keySecret: 'sk_test_x', webhookSecret: 'whsec_x', mode: 'TEST' };

  it('creates a Checkout Session for the amount in paise, returning to the pay page', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ id: 'cs_1', url: 'https://checkout.stripe.com/c/cs_1' }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(adapter.createCheckout(creds, input)).resolves.toEqual({ gatewayOrderId: 'cs_1', checkoutUrl: 'https://checkout.stripe.com/c/cs_1' });
    const sent = decodeURIComponent(fetchMock.mock.calls[0][1].body);
    expect(sent).toContain('line_items[0][price_data][unit_amount]=123450');
    expect(sent).toContain('line_items[0][price_data][currency]=inr');
    expect(sent).toContain('success_url=http://localhost:3001/pay/inv-1?gateway_return=1&session_id={CHECKOUT_SESSION_ID}');
  });

  it('reports a paid session and matches the return by session id', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ id: 'cs_1', status: 'complete', payment_status: 'paid', amount_total: 123450, payment_intent: 'pi_1', payment_method_types: ['card'] })));
    await expect(adapter.getCheckoutState(creds, 'cs_1')).resolves.toEqual({ status: 'PAID', gatewayPaymentId: 'pi_1', amountPaid: 1234.5, method: 'card' });
    expect(adapter.matchesReturn(creds, { session_id: 'cs_1' }, 'cs_1')).toBe(true);
    expect(adapter.matchesReturn(creds, { session_id: 'cs_2' }, 'cs_1')).toBe(false);
  });

  it('verifies webhook signatures and rejects stale ones', async () => {
    const body = Buffer.from(JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed', data: { object: { id: 'cs_1', object: 'checkout.session' } } }));
    const t = now();
    const header = `t=${t},v1=${sign('whsec_x', `${t}.${body}`)}`;
    await expect(adapter.parseWebhook(creds, body, { 'stripe-signature': header })).resolves.toMatchObject({ eventId: 'evt_1', gatewayOrderId: 'cs_1' });
    const old = String(Number(t) - 3600);
    await expect(adapter.parseWebhook(creds, body, { 'stripe-signature': `t=${old},v1=${sign('whsec_x', `${old}.${body}`)}` })).resolves.toBeNull();
    await expect(adapter.parseWebhook(creds, body, { 'stripe-signature': `t=${t},v1=bad` })).resolves.toBeNull();
  });

  it('checks the key matches the mode', async () => {
    await expect(adapter.testCredentials({ ...creds, keySecret: 'sk_live_x' })).rejects.toThrow('sk_test_');
  });
});

describe('PayPal', () => {
  const adapter = new PayPalAdapter();
  const creds: GatewayCredentials = { keyId: 'client', keySecret: 'secret', webhookSecret: 'WH-1', mode: 'TEST' };

  it('uses the sandbox in test mode and returns the approval page', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({ access_token: 't' }))
      .mockResolvedValueOnce(json({ id: 'ORDER1', status: 'PAYER_ACTION_REQUIRED', links: [{ rel: 'payer-action', href: 'https://www.sandbox.paypal.com/checkoutnow?token=ORDER1' }] }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(adapter.createCheckout(creds, input)).resolves.toEqual({ gatewayOrderId: 'ORDER1', checkoutUrl: 'https://www.sandbox.paypal.com/checkoutnow?token=ORDER1' });
    expect(fetchMock.mock.calls[1][0]).toBe('https://api-m.sandbox.paypal.com/v2/checkout/orders');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).purchase_units[0].amount).toEqual({ currency_code: 'INR', value: '1234.50' });
  });

  it('captures an approved order and reports it paid', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({ access_token: 't' }))
      .mockResolvedValueOnce(json({ id: 'ORDER1', status: 'APPROVED' }))
      .mockResolvedValueOnce(json({ access_token: 't' }))
      .mockResolvedValueOnce(json({ id: 'ORDER1', status: 'COMPLETED', purchase_units: [{ payments: { captures: [{ id: 'CAP1', status: 'COMPLETED', amount: { value: '1234.50' } }] } }] }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(adapter.getCheckoutState(creds, 'ORDER1')).resolves.toEqual({ status: 'PAID', gatewayPaymentId: 'CAP1', amountPaid: 1234.5, method: 'paypal' });
    expect(fetchMock.mock.calls[3][0]).toContain('/v2/checkout/orders/ORDER1/capture');
    expect(fetchMock.mock.calls[3][1].headers['PayPal-Request-Id']).toBe('capture-ORDER1');
  });

  it('matches the return by order token and only trusts webhooks PayPal confirms', async () => {
    expect(adapter.matchesReturn(creds, { token: 'ORDER1', PayerID: 'X' }, 'ORDER1')).toBe(true);
    const body = Buffer.from(JSON.stringify({ id: 'WH-EVT', event_type: 'CHECKOUT.ORDER.APPROVED', resource: { id: 'ORDER1' } }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ access_token: 't' })).mockResolvedValueOnce(json({ verification_status: 'FAILURE' })));
    await expect(adapter.parseWebhook(creds, body, {})).resolves.toBeNull();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ access_token: 't' })).mockResolvedValueOnce(json({ verification_status: 'SUCCESS' })));
    await expect(adapter.parseWebhook(creds, body, {})).resolves.toMatchObject({ eventId: 'WH-EVT', gatewayOrderId: 'ORDER1' });
  });
});

describe('Paddle', () => {
  const adapter = new PaddleAdapter();
  const creds: GatewayCredentials = { keyId: 'test_token', keySecret: 'pdl_key', webhookSecret: 'pdl_ntfset', mode: 'TEST' };

  it('creates a tax-inclusive transaction and sends the customer to the pay page to open Paddle', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ data: { id: 'txn_1', status: 'ready' } }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(adapter.createCheckout(creds, input)).resolves.toEqual({
      gatewayOrderId: 'txn_1',
      checkoutUrl: 'http://localhost:3001/pay/inv-1?paddle_txn=txn_1',
    });
    expect(fetchMock.mock.calls[0][0]).toBe('https://sandbox-api.paddle.com/transactions');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).items[0].price).toMatchObject({ tax_mode: 'internal', unit_price: { amount: '123450', currency_code: 'INR' } });
  });

  it('reports a completed transaction as paid', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ data: { id: 'txn_1', status: 'completed', details: { totals: { grand_total: '123450' } }, payments: [{ payment_attempt_id: 'pa_1', status: 'captured', method_details: { type: 'card' } }] } })));
    await expect(adapter.getCheckoutState(creds, 'txn_1')).resolves.toEqual({ status: 'PAID', gatewayPaymentId: 'pa_1', amountPaid: 1234.5, method: 'card' });
  });

  it('verifies webhook signatures', async () => {
    const body = Buffer.from(JSON.stringify({ event_id: 'evt_1', event_type: 'transaction.completed', data: { id: 'txn_1' } }));
    const ts = now();
    await expect(adapter.parseWebhook(creds, body, { 'paddle-signature': `ts=${ts};h1=${sign('pdl_ntfset', `${ts}:${body}`)}` })).resolves.toMatchObject({
      eventId: 'evt_1',
      gatewayOrderId: 'txn_1',
    });
    await expect(adapter.parseWebhook(creds, body, { 'paddle-signature': `ts=${ts};h1=bad` })).resolves.toBeNull();
  });
});

describe('Easebuzz', () => {
  const adapter = new EasebuzzAdapter();
  const creds: GatewayCredentials = { keyId: 'MERCHANTKEY', keySecret: 'SALT', webhookSecret: null, mode: 'TEST' };
  const sha512 = (v: string) => createHash('sha512').update(v).digest('hex');
  const withContact: CreateCheckoutInput = {
    ...input,
    referenceId: '6f1c2b1e-0000-4000-8000-000000000001',
    customer: { name: 'St. Xavier’s School', email: 'a@b.c', phone: '+91 98765 43210' },
  };

  it('hashes the initiate request exactly as Easebuzz specifies', () => {
    const fields = { key: 'K', txnid: 'T', amount: '10.00', productinfo: 'P', firstname: 'F', email: 'e@x.y', udf1: 'u1' };
    expect(easebuzzRequestHash(fields, 'S')).toBe(sha512('K|T|10.00|P|F|e@x.y|u1||||||||||S'));
  });

  it('starts a payment on the test site and sends the customer to its hosted page', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ status: 1, data: 'ACCESSKEY123' }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(adapter.createCheckout(creds, withContact)).resolves.toEqual({
      gatewayOrderId: withContact.referenceId,
      checkoutUrl: 'https://testpay.easebuzz.in/pay/ACCESSKEY123',
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://testpay.easebuzz.in/payment/initiateLink');
    const sent = Object.fromEntries(new URLSearchParams(init.body));
    expect(sent).toMatchObject({
      key: 'MERCHANTKEY',
      amount: '1234.50',
      phone: '9876543210',
      email: 'a@b.c',
      surl: withContact.postReturnUrl,
      furl: withContact.postReturnUrl,
      firstname: 'St. Xaviers School',
    });
    expect(sent.productinfo).toMatch(/^[a-zA-Z0-9\s|-]{1,45}$/);
    expect(sent.udf8).toBeUndefined();
    expect(sent.hash).toBe(easebuzzRequestHash({ ...sent, udf8: '', udf9: '', udf10: '' }, 'SALT'));
  });

  it('refuses to start without a customer phone, and reports a key/salt rejection clearly', async () => {
    await expect(adapter.createCheckout(creds, { ...withContact, customer: { name: 'X', email: 'a@b.c', phone: null } })).rejects.toThrow('phone');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ status: 0, error_desc: 'Invalid merchant key or hash mismatch' })));
    await expect(adapter.testCredentials(creds)).rejects.toThrow('rejected the merchant key or salt');
  });

  it('reads the result from the transaction API', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ status: true, msg: [{ txnid: 'T1', status: 'success', easepayid: 'E123', amount: '1234.50', mode: 'UPI' }] }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(adapter.getCheckoutState(creds, 'T1')).resolves.toEqual({ status: 'PAID', gatewayPaymentId: 'E123', amountPaid: 1234.5, method: 'UPI' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://testdashboard.easebuzz.in/transaction/v2/retrieve');
    expect(Object.fromEntries(new URLSearchParams(init.body)).hash).toBe(sha512('MERCHANTKEY|T1|SALT'));

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ status: false, msg: 'Transaction not found' })));
    await expect(adapter.getCheckoutState(creds, 'T1')).resolves.toEqual({ status: 'PENDING' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ status: true, msg: { txnid: 'T1', status: 'userCancelled' } })));
    await expect(adapter.getCheckoutState(creds, 'T1')).resolves.toMatchObject({ status: 'FAILED' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ status: true, msg: [{ txnid: 'OTHER', status: 'success', easepayid: 'E9' }] })));
    await expect(adapter.getCheckoutState(creds, 'T1')).resolves.toEqual({ status: 'PENDING' });
  });

  it('passes on only a well-formed txnid from the return POST and ignores webhooks', async () => {
    expect(adapter.pickPostReturnParams({ txnid: 'T1', status: 'success', hash: 'x', amount: '1' })).toEqual({ txnid: 'T1' });
    expect(adapter.pickPostReturnParams({ txnid: 'bad id <script>' })).toEqual({});
    expect(adapter.matchesReturn(creds, { txnid: 'T1' }, 'T1')).toBe(true);
    await expect(adapter.parseWebhook()).resolves.toBeNull();
  });
});

describe('PayU', () => {
  const adapter = new PayUAdapter();
  const creds: GatewayCredentials = { keyId: 'KEY', keySecret: 'SALT', webhookSecret: null, mode: 'TEST' };
  const sha512 = (v: string) => createHash('sha512').update(v).digest('hex');
  const withContact: CreateCheckoutInput = {
    ...input,
    referenceId: '6f1c2b1e-0000-4000-8000-000000000001',
    customer: { name: 'St. Xavier’s School', email: 'a@b.c', phone: '+91 98765 43210' },
  };

  it('uses a 25-character transaction id that can be rebuilt from the checkout id', () => {
    expect(payuTxnId(withContact.referenceId)).toBe('CN6f1c2b1e000040008000');
    expect(payuTxnId(withContact.referenceId).length).toBeLessThanOrEqual(25);
  });

  it('hashes the checkout form exactly as PayU specifies', () => {
    const f = { key: 'K', txnid: 'T', amount: '10.00', productinfo: 'P', firstname: 'F', email: 'e@x.y', udf1: 'u1' };
    expect(payuRequestHash(f, 'S')).toBe(sha512('K|T|10.00|P|F|e@x.y|u1||||||||||S'));
  });

  it('sends the customer to a server page that posts a signed form to PayU test', async () => {
    const created = await adapter.createCheckout(creds, withContact);
    expect(created).toEqual({ gatewayOrderId: 'CN6f1c2b1e000040008000', checkoutUrl: withContact.formRedirectUrl });
    const { action, fields } = adapter.checkoutForm(creds, withContact);
    expect(action).toBe('https://test.payu.in/_payment');
    expect(fields).toMatchObject({ key: 'KEY', txnid: created.gatewayOrderId, amount: '1234.50', phone: '9876543210', email: 'a@b.c', firstname: 'St. Xaviers School', surl: withContact.postReturnUrl, furl: withContact.postReturnUrl });
    expect(fields.hash).toBe(payuRequestHash(fields, 'SALT'));
    expect(adapter.checkoutForm({ ...creds, mode: 'LIVE' }, withContact).action).toBe('https://secure.payu.in/_payment');
  });

  it('refuses a customer with no phone before sending them to PayU', async () => {
    await expect(adapter.createCheckout(creds, { ...withContact, customer: { name: 'X', email: 'a@b.c', phone: null } })).rejects.toThrow('phone');
  });

  it('reads the result from verify_payment and reports a bad key or salt', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ status: 1, transaction_details: { T1: { status: 'success', mihpayid: '403993715', amt: '1234.50', mode: 'UPI' } } }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(adapter.getCheckoutState(creds, 'T1')).resolves.toEqual({ status: 'PAID', gatewayPaymentId: '403993715', amountPaid: 1234.5, method: 'UPI' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://test.payu.in/merchant/postservice.php?form=2');
    expect(Object.fromEntries(new URLSearchParams(init.body))).toMatchObject({ command: 'verify_payment', var1: 'T1', hash: sha512('KEY|verify_payment|T1|SALT') });

    // As PayU's test server reported a real payment: a ₹99.05 handling fee on top of a ₹1,770 invoice.
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ status: 1, transaction_details: { T1: { status: 'success', mihpayid: '31543973324', amt: '1869.05', transaction_amount: '1770.00', additional_charges: '99.05', mode: 'CC' } } })));
    await expect(adapter.getCheckoutState(creds, 'T1')).resolves.toMatchObject({ status: 'PAID', amountPaid: 1770 });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ status: 1, transaction_details: { T1: { status: 'success', mihpayid: '1', amt: '1869.05', additional_charges: '99.05' } } })));
    await expect(adapter.getCheckoutState(creds, 'T1')).resolves.toMatchObject({ status: 'PAID', amountPaid: 1770 });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ status: 0, transaction_details: { T1: { mihpayid: 'Not Found', status: 'Not Found' } } })));
    await expect(adapter.getCheckoutState(creds, 'T1')).resolves.toEqual({ status: 'PENDING' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ status: 1, transaction_details: { T1: { status: 'failure', mihpayid: '1', error_Message: 'Bank declined' } } })));
    await expect(adapter.getCheckoutState(creds, 'T1')).resolves.toEqual({ status: 'FAILED', reason: 'The payment was declined: Bank declined. No money was charged.' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ status: 0, msg: 'Invalid Hash.' })));
    await expect(adapter.testCredentials(creds)).rejects.toThrow('rejected the merchant key or salt');
  });

  it('passes on only a well-formed txnid from the return POST', () => {
    expect(adapter.pickPostReturnParams({ txnid: 'CN6f1c2b1e000040008000', status: 'success', hash: 'x' })).toEqual({ txnid: 'CN6f1c2b1e000040008000' });
    expect(adapter.pickPostReturnParams({ txnid: '"><script>' })).toEqual({});
  });
});

describe('secret-box', () => {
  it('round-trips a secret, never stores it in plain text and refuses a tampered value', () => {
    process.env.JWT_SECRET ??= 'a-test-jwt-secret-that-is-long-enough-1234567890';
    const stored = encryptSecret('super-secret');
    expect(stored).not.toContain('super-secret');
    expect(decryptSecret(stored)).toBe('super-secret');
    const [v, iv, tag, data] = stored.split(':');
    const flipped = Buffer.from(data, 'base64');
    flipped[0] ^= 1;
    expect(() => decryptSecret([v, iv, tag, flipped.toString('base64')].join(':'))).toThrow();
  });
});
