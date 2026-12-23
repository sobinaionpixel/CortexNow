import { describe, it, beforeAll, afterAll, expect } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { AuditLogService } from '../src/common/audit-log.service.js';
import { NumberSequenceService } from '../src/common/number-sequence.service.js';
import { TenantsService } from '../src/tenants/tenants.service.js';
import { BillingPlansService } from '../src/billing-plans/billing-plans.service.js';
import { SubscriptionPlansService } from '../src/subscription-plans/subscription-plans.service.js';
import { SubscriptionsService } from '../src/subscriptions/subscriptions.service.js';
import { EngagementsService, type CreateEngagementInput } from '../src/engagements/engagements.service.js';
import { ProformasService } from '../src/invoices/proformas.service.js';
import { PaymentsService } from '../src/payments/payments.service.js';
import { ReceiptsService } from '../src/payments/receipts.service.js';
import { InvoicePdfService } from '../src/invoices/invoice-pdf.service.js';
import type { PaymentGatewaysService } from '../src/payment-gateways/payment-gateways.service.js';
import { ReceiptPdfService } from '../src/payments/receipt-pdf.service.js';
import { DashboardService } from '../src/dashboard/dashboard.service.js';
import { InvoicesService } from '../src/invoices/invoices.service.js';
import type { SettingsService } from '../src/settings/settings.service.js';

// Opt-in only. Use an isolated, migrated local MySQL database. Fixtures remain for inspection.
const url = process.env.CORTEX_TEST_DATABASE_URL;
describe.skipIf(!url)('billing workflow', () => {
  const key = Date.now().toString(36);
  const customer = { name: 'Green Valley', code: key, stateCode: '32',
    contacts: [{ name: 'Test', email: 'test@example.com', isPrimary: true }] };
  const company = { companyName: 'Demo', companyGstin: '32ABCDE1234F1Z5' };
  const settings = { getRaw: async () => company } as unknown as SettingsService;
  let db: PrismaService, tenants: TenantsService, plans: BillingPlansService, agreements: EngagementsService;
  let counts: SubscriptionsService, billing: ProformasService, payments: PaymentsService;
  let dashboard: DashboardService, invoices: InvoicesService, templates: SubscriptionPlansService;
  let admin: string, tenantId: string, planId: string;
  const terms = () => ({ tenantId, planId, chargeType: 'RECURRING', pricingBasis: 'PER_UNIT',
    agreedRate: 20, agreedGstRate: 18, quantity: 500, dueDays: 15, billingCycle: 'MONTHLY', startDate: '2026-12-01' });
  const period = '2026-12';
  const generate = (engagementId: string, billingPeriod = period) => billing.generate({ engagementId, billingPeriod }, admin);
  const issue = (id: string) => billing.convertToInvoice(id, { taxReviewed: true }, admin);
  async function invoice(override = {}) {
    const e = await agreements.create({ ...terms(), ...override }, admin);
    const p = await generate(e.id);
    await billing.confirm(p.id, admin);
    return issue(p.id);
  }
  const record = (invoiceId: string, amountSubmitted: number, ref: string, paymentDate = new Date().toISOString().slice(0, 10)) =>
    payments.record({ invoiceId, amountSubmitted, transactionRef: key + ref, paymentDate }, admin);
  const approve = (id: string) => payments.verify(id, 'APPROVED', {}, admin);
  const get = (id: string) => db.invoice.findUniqueOrThrow({ where: { id } });
  /** Online payments off: invoices carry the bank/UPI QR as before. */
  const gatewaysOff = { activeSummary: async () => ({ enabled: false as const }) } as unknown as PaymentGatewaysService;

  beforeAll(async () => {
    const target = new URL(url!);
    if (target.hostname !== '127.0.0.1' || target.pathname !== '/cortex_test') throw new Error('Use a local cortex_test database');
    db = new PrismaService({ datasourceUrl: url });
    const audit = new AuditLogService(db);
    const seq = new NumberSequenceService(db);
    const pdf = new InvoicePdfService(db, settings, gatewaysOff);
    tenants = new TenantsService(db, audit);
    plans = new BillingPlansService(db, audit);
    agreements = new EngagementsService(db, audit);
    templates = new SubscriptionPlansService(db, audit);
    counts = new SubscriptionsService(db, audit);
    // Receipts are emailed on approval; the workflow tests do not send mail.
    const receiptMail = { sendEmail: async () => ({ status: 'SENT' }) } as unknown as ReceiptsService;
    payments = new PaymentsService(db, seq, audit, settings, receiptMail);
    billing = new ProformasService(db, seq, audit, null!, null!, settings, pdf);
    invoices = new InvoicesService(db, audit, null!, null!, settings, pdf);
    dashboard = new DashboardService(db, invoices);
    admin = (await db.adminUser.create({ data: { email: key + '@example.com', name: 'Test', passwordHash: 'disabled', isActive: false } })).id;
    tenantId = (await tenants.create(customer, admin)).id;
    planId = (await plans.create({ code: key, name: 'ERP', catalogGroup: 'PRODUCT' }, admin)).id;
  });
  afterAll(async () => { await db?.$disconnect(); });

  it('TC01 duplicate customer', async () => {
    await expect(tenants.create(customer, admin)).rejects.toThrow(/already exists/);
  });
  it('TC02 missing email', async () => {
    await expect(tenants.create({ ...customer, code: key+'2', contacts: [{ name: 'Test', email: '' }] }, admin)).rejects.toThrow(/email/);
  });
  it('TC03 missing product name', async () => {
    await expect(plans.create({ code: key+'x', name: '' }, admin)).rejects.toThrow(/Name/);
  });
  it.each([
    ['TC04', { agreedRate: 0 }, /Agreed rate/],
    ['TC05', { quantity: -10 }, /Quantity/],
    ['TC06', { agreedGstRate: 120 }, /GST/],
    ['TC07', { endDate: '2026-11-01' }, /End date/],
    ['TC20', { chargeType: 'CUSTOM', customPaymentSchedule: [{ dueDate: '2026-12-01', amount: 9999.99 }] }, /schedule total/],
  ] satisfies [string, Partial<CreateEngagementInput>, RegExp][])('%s invalid agreement', async (_, fields, message) => {
    await expect(agreements.create({ ...terms(), ...fields }, admin)).rejects.toThrow(message);
  });
  it('TC08 duplicate billing, including concurrent requests', async () => {
    const e = await agreements.create(terms(), admin);
    const results = await Promise.allSettled([generate(e.id), generate(e.id)]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    await expect(generate(e.id)).rejects.toThrow(/already exists/);
  });
  it('TC09 unconfirmed proforma', async () => {
    const p = await generate((await agreements.create(terms(), admin)).id);
    await expect(issue(p.id)).rejects.toThrow(/confirmed/);
  });
  it('TC10 missing review', async () => {
    const p = await generate((await agreements.create(terms(), admin)).id);
    await billing.confirm(p.id, admin);
    await expect(billing.convertToInvoice(p.id, { taxReviewed: false }, admin)).rejects.toThrow(/reviewed/);
  });
  it('TC11 future payment', async () => {
    const tomorrow = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(Date.now() + 86400000);
    await expect(record(await invoice(), 10, 'future', tomorrow)).rejects.toThrow(/future/);
  });
  it('TC12 duplicate approved reference', async () => {
    const id = await invoice();
    await approve((await record(id, 10, 'dup')).id);
    const copy = await record(id, 10, 'D UP');
    await expect(approve(copy.id)).rejects.toThrow(/reference/);
    expect(Number((await get(id)).amountPaid)).toBe(10);
  });
  it('TC13 repeated payment approval', async () => {
    const p = await record(await invoice(), 100, 'twice');
    await approve(p.id);
    await expect(approve(p.id)).rejects.toThrow(/already been decided/);
  });
  it('TC14 overpayment credits only the excess', async () => {
    const id = await invoice({ quantity: 250 });
    const p = await record(id, 7000, 'credit');
    await approve(p.id);
    expect(Number((await get(id)).amountPaid)).toBe(5900);
    expect(Number((await db.accountCreditEntry.findFirstOrThrow({ where: { paymentId: p.id } })).amount)).toBe(1100);
  });
  it('TC15 rejection keeps balance and creates no receipt', async () => {
    const id = await invoice();
    const p = await record(id, 2500, 'reject');
    await payments.verify(p.id, 'REJECTED', {}, admin);
    expect(Number((await get(id)).balanceDue)).toBe(11800);
    expect(await db.receipt.count({ where: { paymentId: p.id } })).toBe(0);
  });
  it('TC16 paid invoice blocks new and queued payments', async () => {
    const id = await invoice();
    const queued = await record(id, 10, 'queued');
    await approve((await record(id, 11800, 'full')).id);
    await expect(record(id, 10, 'extra')).rejects.toThrow(/issued invoice/);
    await expect(approve(queued.id)).rejects.toThrow(/cannot take payments/);
  });
  it('TC17 suspended subscription', async () => {
    const e = await agreements.create(terms(), admin);
    await agreements.pause(e.id, admin);
    await expect(generate(e.id)).rejects.toThrow(/paused/);
  });
  it('TC18 cancelled subscription', async () => {
    const e = await agreements.create(terms(), admin);
    await agreements.cancel(e.id, 'test', admin);
    await expect(generate(e.id)).rejects.toThrow(/cancelled/);
  });
  it('TC19 percentage above 100', async () => {
    const e = await agreements.create(terms(), admin);
    await expect(billing.generate({ engagementId: e.id, billingPeriod: period, discountType: 'PERCENTAGE',
      discountValue: 101, discountReason: 'test' }, admin)).rejects.toThrow(/100/);
  });
  it.each([['TC21', 'companyName', /company name/], ['TC22', 'companyGstin', /GSTIN/]] as const)(
    '%s missing seller details', async (_, field, message) => {
      const p = await generate((await agreements.create(terms(), admin)).id);
      await billing.confirm(p.id, admin);
      const original = company[field];
      company[field] = '';
      try { await expect(issue(p.id)).rejects.toThrow(message); } finally { company[field] = original; }
    });
  it('TC23 rejected count cannot be approved', async () => {
    const e = await agreements.create(terms(), admin);
    const change = (await counts.recordCountChange(e.id, { newCount: 950, appliesTo: 'ONGOING', reason: 'test' }, admin)).countChanges[0];
    await counts.decideCountChange(change.id, 'REJECTED', admin);
    await expect(counts.decideCountChange(change.id, 'APPROVED', admin)).rejects.toThrow(/decided/);
    expect((await counts.getById(e.id)).currentStudentCount).toBe(500);
  });
  it('TC24 double issue', async () => {
    const p = await generate((await agreements.create(terms(), admin)).id);
    await billing.confirm(p.id, admin);
    await issue(p.id);
    await expect(issue(p.id)).rejects.toThrow(/confirmed|converted/);
    expect(await db.invoice.count({ where: { proformaId: p.id } })).toBe(1);
  });
  it('TC25 generate invoice and receipt PDFs', async () => {
    const id = await invoice();
    const p = await record(id, 11800, 'pdf');
    await approve(p.id);
    const receipt = await db.receipt.findFirstOrThrow({ where: { paymentId: p.id } });
    const item = await db.invoiceItem.findFirstOrThrow({ where: { invoiceId: id, itemType: 'CATALOG_ITEM' } });
    expect([Number(item.quantity), Number(item.unitPrice), Number(item.amount)]).toEqual([500, 20, 10000]);
    for (const file of [await new InvoicePdfService(db, settings, gatewaysOff).generate(id), await new ReceiptPdfService(db, settings).generate(receipt.id)]) {
      expect(file.buffer.subarray(0, 5).toString()).toBe('%PDF-');
      expect(file.buffer.length).toBeGreaterThan(1000);
    }
  }, 30000);

  it('legacy subscriptions retain count changes, discounts and default terms', async () => {
    const legacy = await db.billingPlan.create({ data: { code: key+'lg', name: 'Legacy', catalogGroup: 'RECURRING_OFFERING' } });
    const sub = await counts.create({ tenantId, planId: legacy.id, agreementStart: '2026-01-01', agreementEnd: '2027-12-31',
      agreedStudentCount: 10, ratePerStudent: 100 }, admin);
    const change = await counts.recordCountChange(sub.id, { newCount: 12, appliesTo: 'ONGOING', reason: 'test' }, admin);
    await counts.decideCountChange(change.countChanges[0].id, 'APPROVED', admin);
    const p = await billing.generate({ tenantId, billingPeriod: '2027-04', discountType: 'FIXED_AMOUNT', discountValue: 100, discountReason: 'test' }, admin);
    expect(Number(p.estimatedTotal)).toBe(1100);
    await billing.confirm(p.id, admin);
    const issued = await get(await issue(p.id));
    expect(issued.dueDate!.getTime() - issued.issueDate!.getTime()).toBe(30 * 86400000);
  });

  it('per-unit count approvals affect ongoing and single-period billing independently', async () => {
    const e = await agreements.create(terms(), admin);
    const revise = async (newCount: number, appliesTo: 'THIS_PERIOD' | 'ONGOING') => {
      const req = await counts.recordCountChange(e.id, { newCount, appliesTo, billingPeriod: period, reason: 'test' }, admin);
      await counts.decideCountChange(req.countChanges[0].id, 'APPROVED', admin);
    };
    await revise(550, 'ONGOING');
    await revise(520, 'THIS_PERIOD');
    expect((await counts.list()).find(row => row.id === e.id)).toMatchObject({ agreedStudentCount: 500, currentStudentCount: 550 });
    const temporary = await generate(e.id);
    expect(Number(temporary.grossAmount)).toBe(10400);
    await billing.editProforma(temporary.id, { items: [{ id: temporary.items[0].id, quantity: 520, unitPrice: 21 }] }, admin);
    expect((await agreements.getById(e.id)).quantity).toBe(550);
    expect(Number((await generate(e.id, '2027-01')).grossAmount)).toBe(11550);
  });

  it('discount, GST and edit use the same taxable base', async () => {
    const e = await agreements.create(terms(), admin);
    const p = await billing.generate({ engagementId: e.id, billingPeriod: period, discountType: 'PERCENTAGE',
      discountValue: 10, discountReason: 'loyalty' }, admin);
    expect(Number(p.estimatedTotal)).toBe(10620);
    expect(p.items.map(i => Number(i.amount))).toEqual([10000, -1000, 1620]);
    const revised = await billing.editProforma(p.id, { items: [{ id: p.items[0].id, quantity: 600 }] }, admin);
    expect(Number(revised.estimatedTotal)).toBe(12744);
    expect(revised.items.map(i => Number(i.amount))).toEqual([12000, -1200, 1944]);
  });

  it('active plan selection and zero-day terms', async () => {
    const sp = await templates.create({ planId, billingCycle: 'MONTHLY', pricingBasis: 'PER_UNIT',
      name: 'Immediate', isDefault: true, baseRate: 20, dueDays: 0 }, admin);
    expect((await templates.listByPlan(planId)).find(row => row.id === sp.id)).toMatchObject({ isActive: true, dueDays: 0 });
    const row = await get(await invoice({ subscriptionPlanId: sp.id, dueDays: 0 }));
    expect(row.dueDate!.toISOString().slice(0, 10)).toBe(row.issueDate!.toISOString().slice(0, 10));
    await db.subscriptionPlan.update({ where: { id: sp.id }, data: { isActive: false } });
    await expect(agreements.create({ ...terms(), subscriptionPlanId: sp.id }, admin)).rejects.toThrow(/Subscription plan/);
  });

  it('cancellation releases billing period and allows replacement', async () => {
    const e = await agreements.create(terms(), admin);
    const p = await generate(e.id);
    await billing.confirm(p.id, admin);
    await invoices.cancel(await issue(p.id), 'reissue', admin);
    expect((await generate(e.id)).id).not.toBe(p.id);
  });

  it('installment 2 can be billed, cancelled, reissued and paid independently', async () => {
    const e = await agreements.create({ ...terms(), chargeType: 'INSTALLMENT', agreedRate: 60000, quantity: 1, installmentCount: 3 }, admin);
    const selected = { engagementId: e.id, installmentNumber: 2, billingPeriod: e.installments[1].dueDate.toISOString().slice(0, 7) };
    const p = await billing.generate(selected, admin);
    expect(Number(p.estimatedTotal)).toBe(23600);
    await expect(billing.generate(selected, admin)).rejects.toThrow(/already exists/);
    await billing.cancel(p.id, 'replace', admin);
    const fresh = await billing.generate(selected, admin);
    await billing.confirm(fresh.id, admin);
    const id = await issue(fresh.id);
    await approve((await record(id, 5000, 'instpart')).id);
    expect((await agreements.getById(e.id)).installments[1].status).toBe('PENDING');
    await approve((await record(id, 18600, 'instrest')).id);
    expect((await agreements.getById(e.id)).installments.map(i => i.status)).toEqual(['PENDING', 'PAID', 'PENDING']);
  });

  it('month-end installments keep February and preserve the total down to the paise', async () => {
    const e = await agreements.create({ ...terms(), chargeType: 'INSTALLMENT', startDate: '2027-01-31',
      quantity: 1, agreedRate: 100, installmentCount: 3 }, admin);
    expect(e.installments.map(i => i.dueDate.toISOString().slice(0, 10))).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
    expect(e.installments.map(i => Number(i.amount))).toEqual([33.33, 33.33, 33.34]);
  });

  it('custom schedule uses selected milestone and fixed discount', async () => {
    const e = await agreements.create({ ...terms(), chargeType: 'CUSTOM', customPaymentSchedule: [
      { dueDate: '2026-12-01', amount: 3000 }, { dueDate: '2026-12-15', amount: 7000 },
    ] }, admin);
    const p = await billing.generate({ engagementId: e.id, installmentNumber: 2, billingPeriod: period,
      discountType: 'FIXED_AMOUNT', discountValue: 1000, discountReason: 'test' }, admin);
    expect(Number(p.estimatedTotal)).toBe(7080);
  });

  it('creates a default base plan atomically and accepts additional plans', async () => {
    const basePlan = { name: 'Base', billingCycle: 'MONTHLY', baseRate: 20, gstRate: 18, dueDays: 15 };
    const data = { code: key+'base', name: 'Managed support', catalogGroup: 'SERVICE', basePlan };
    await expect(plans.create({ ...data, basePlan: { ...basePlan, baseRate: -1 } }, admin)).rejects.toThrow(/Base rate/);
    const service = await plans.create(data, admin);
    await templates.create({ ...basePlan, name: 'Premium', baseRate: 40, planId: service.id }, admin);
    expect(await templates.getDefault(service.id)).toMatchObject({ name: 'Base', baseRate: 20 });
    expect(await templates.listByPlan(service.id)).toHaveLength(2);
  });

  it('names generated base plans and validates installment counts', async () => {
    const product = await plans.create({ code: key+'hosting', name: 'Hosting Pro', catalogGroup: 'PRODUCT',
      basePlan: { billingCycle: 'MONTHLY', baseRate: 50, pricingBasis: 'ONE_TIME' } }, admin);
    expect(await templates.getDefault(product.id)).toMatchObject({ name: 'Hosting Pro base plan', pricingBasis: 'ONE_TIME' });
    await expect(templates.create({ planId: product.id, name: 'Split', billingCycle: 'MONTHLY', baseRate: 50,
      pricingBasis: 'INSTALLMENT', installmentCount: 1 }, admin)).rejects.toThrow(/installments/);
    const split = await templates.create({ planId: product.id, name: 'Split', billingCycle: 'MONTHLY', baseRate: 50,
      pricingBasis: 'INSTALLMENT', installmentCount: 3 }, admin);
    expect(split.installmentCount).toBe(3);
  });

  it('stores specific payment dates without a month interval', async () => {
    const e = await agreements.create({ ...terms(), chargeType: 'CUSTOM', billingCycle: undefined,
      customPaymentSchedule: [{ dueDate: '2026-12-03', amount: 3000 }, { dueDate: '2026-12-13', amount: 7000 }] }, admin);
    expect(e.billingCycle).toBeNull();
    expect(e.installments.map(row => row.dueDate.toISOString().slice(0,10))).toEqual(['2026-12-03','2026-12-13']);
  });

  it('bills two products once, keeps line taxes and releases both on cancellation', async () => {
    const second = await plans.create({ code: key+'extra', name: 'Attendance', catalogGroup: 'PRODUCT',
      sacCode: '998314', basePlan: { name: 'Standard', billingCycle: 'MONTHLY', baseRate: 2500, gstRate: 5, dueDays: 10 } }, admin);
    const first = await agreements.create(terms(), admin);
    const other = await agreements.create({ ...terms(), planId: second.id, subscriptionPlanId: second.subscriptionPlans[0].id,
      agreedRate: 2500, quantity: 2, agreedGstRate: 5, dueDays: 10 }, admin);
    const input = { engagementId: first.id, additionalEngagementIds: [other.id], billingPeriod: period,
      discountType: 'PERCENTAGE' as const, discountValue: 10, discountReason: 'Test' };
    const trend = async () => (await dashboard.getSummary(period)).trend.find(t => t.period === period)?.invoiceCount ?? 0;
    const before = await trend();
    await expect(billing.generate({ ...input, additionalEngagementIds: [first.id] }, admin)).rejects.toThrow(/distinct/);
    const different = await tenants.create({ ...customer, code: key+'other' }, admin);
    const wrong = await agreements.create({ ...terms(), tenantId: different.id }, admin);
    await expect(billing.generate({ ...input, additionalEngagementIds: [wrong.id] }, admin)).rejects.toThrow(/customer/);
    const p = await billing.generate(input, admin);
    expect(p.items.map(i => Number(i.amount))).toEqual([10000, 5000, -1500, 1845]);
    expect((await agreements.getById(other.id)).proformas[0].id).toBe(p.id);
    await expect(generate(other.id)).rejects.toThrow(/already exists/);
    await billing.confirm(p.id, admin);
    const id = await issue(p.id);
    const issued = await get(id);
    expect(Number(issued.totalAmount)).toBe(15345);
    expect(issued.dueDate!.getTime() - issued.issueDate!.getTime()).toBe(10 * 86400000);
    const rows = await db.invoiceItem.findMany({ where: { invoiceId: id, itemType: 'CATALOG_ITEM' }, orderBy: { sortOrder: 'asc' } });
    expect(rows.map(row => Number(row.taxRate))).toEqual([18, 5]);
    expect(rows[1].sacCode).toBe('998314');
    expect(await trend()).toBe(before + 1);
    await invoices.cancel(id, 'replace', admin);
    expect(await trend()).toBe(before);
    const replacement = await billing.generate(input, admin);
    const changed = await billing.editProforma(replacement.id, { items: [{id: replacement.items[1].id, quantity: 3}] }, admin);
    expect(Number(changed.taxAmount)).toBe(1957.5);
    expect((await agreements.getById(first.id)).quantity).toBe(500);
    expect((await agreements.getById(other.id)).quantity).toBe(3);
    await billing.cancel(replacement.id, 'test', admin);
    expect((await generate(other.id)).status).toBe('GENERATED');
  });

  it('three customers reconcile billed, collected, outstanding, tax, terms and receipts', async () => {
    const add = (name: string, stateCode: string) => tenants.create({ ...customer, name, code: key + name, stateCode }, admin);
    const medical = await add('Sunrise', '29');
    const retail = await add('FreshMart', '32');
    const initial = (await dashboard.getSummary(period)).totals;
    const schoolId = await invoice();
    const medicalId = await invoice({ tenantId: medical.id, pricingBasis: 'FIXED_AMOUNT', quantity: 1, agreedRate: 5000 });
    const retailId = await invoice({ tenantId: retail.id, pricingBasis: 'FIXED_AMOUNT', quantity: 1, agreedRate: 3000, agreedGstRate: 0, chargeType: 'ONE_TIME' });
    const school = await get(schoolId);
    expect([Number(school.cgstAmount), Number(school.sgstAmount), Number((await get(medicalId)).igstAmount)]).toEqual([900, 900, 900]);
    expect(school.dueDate!.getTime() - school.issueDate!.getTime()).toBe(15 * 86400000);
    await approve((await record(schoolId, 11800, 'school')).id);
    await approve((await record(medicalId, 2000, 'partial')).id);
    await payments.verify((await record(retailId, 2500, 'wrong')).id, 'REJECTED', {}, admin);
    const checkpoint = async (collected: number) => {
      const totals = (await dashboard.getSummary(period)).totals;
      expect(totals.billed - initial.billed).toBe(20700);
      expect(totals.collected - initial.collected).toBe(collected);
      expect(totals.outstanding - initial.outstanding).toBe(20700 - collected);
    };
    await checkpoint(13800);
    await approve((await record(medicalId, 3900, 'remaining')).id);
    await approve((await record(retailId, 3000, 'retail')).id);
    await checkpoint(20700);
    expect(await db.receiptItem.count({ where: { invoiceId: { in: [schoolId, medicalId, retailId] } } })).toBe(4);
  });
});
