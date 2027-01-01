// Sample data for local development: catalog items with subscription plans,
// customers, subscribers (engagements), user-count changes, and six months of
// proformas, invoices, payments and receipts, so every admin page has data.
//
// Run with: npm run db:seed (after `npx prisma migrate deploy`).
// Skips when customers already exist; reuses an existing admin user.
// Numbers follow the app's own formats and the number_sequences table is
// advanced past them, so documents created in the app afterwards don't collide.
import { PrismaClient } from '@prisma/client';
import { PasswordHasher } from '@nestjs/authentication';

const prisma = new PrismaClient();

const TODAY = new Date('2026-12-21');
const PERIODS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
const CURRENT_PERIOD = '2026-12';
const SELLER_STATE = '29'; // Karnataka: same-state customers pay CGST + SGST, others IGST.

const SELLER = {
  companyName: 'Cortex Technologies Pvt Ltd',
  companyAddress: 'No. 4, MG Road, Bengaluru, Karnataka 560001, India',
  companyGstin: '29AACCC1234A1Z5',
  companyPan: 'AACCC1234A',
  companyState: 'Karnataka',
  companyEmail: 'billing@cortexnow.example.com',
  companyPhone: '+91 80 4000 1234',
};

const CATEGORIES = [
  { name: 'CBSE School', description: 'Schools affiliated to CBSE' },
  { name: 'ICSE School', description: 'Schools affiliated to CISCE' },
  { name: 'State Board School', description: 'State board affiliated schools' },
  { name: 'International School', description: 'IB / Cambridge curriculum' },
];

// rate = agreed rate per user per month for the LMS; count = users in July.
const SCHOOLS = [
  { code: 'STMARY', name: "St Mary's School", city: 'Bengaluru', state: 'Karnataka', stateCode: '29', category: 'ICSE School', rate: 50, count: 500 },
  { code: 'DPA', name: 'Delhi Public Academy', city: 'New Delhi', state: 'Delhi', stateCode: '07', category: 'CBSE School', rate: 50, count: 1180 },
  { code: 'GREENWOOD', name: 'Greenwood High', city: 'Bengaluru', state: 'Karnataka', stateCode: '29', category: 'International School', rate: 45, count: 860 },
  { code: 'SUNRISE', name: 'Sunrise International School', city: 'Kochi', state: 'Kerala', stateCode: '32', category: 'International School', rate: 60, count: 340 },
  { code: 'HOLYANGELS', name: 'Holy Angels Convent', city: 'Chennai', state: 'Tamil Nadu', stateCode: '33', category: 'ICSE School', rate: 50, count: 410 },
  { code: 'KVS12', name: 'Kendriya Vidyalaya Sector 12', city: 'New Delhi', state: 'Delhi', stateCode: '07', category: 'CBSE School', rate: 50, count: 920 },
  { code: 'BRIGHTFUTURE', name: 'Bright Future School', city: 'Mysuru', state: 'Karnataka', stateCode: '29', category: 'State Board School', rate: 50, count: 275 },
  { code: 'NMS', name: 'National Model School', city: 'Pune', state: 'Maharashtra', stateCode: '27', category: 'State Board School', rate: 45, count: 610 },
  { code: 'LOTUSVALLEY', name: 'Lotus Valley School', city: 'Mumbai', state: 'Maharashtra', stateCode: '27', category: 'CBSE School', rate: 50, count: 190 },
  { code: 'SILVEROAK', name: 'Silver Oak Academy', city: 'Mangaluru', state: 'Karnataka', stateCode: '29', category: 'International School', rate: 60, count: 525 },
  { code: 'RIVERSIDE', name: 'Riverside International', city: 'Thiruvananthapuram', state: 'Kerala', stateCode: '32', category: 'International School', rate: 50, count: 760 },
  { code: 'HERITAGE', name: 'Heritage Public School', city: 'Chennai', state: 'Tamil Nadu', stateCode: '33', category: 'CBSE School', rate: 50, count: 310 },
  { code: 'VIDYANIKETAN', name: 'Vidya Niketan', city: 'Hubballi', state: 'Karnataka', stateCode: '29', category: 'State Board School', rate: 45, count: 980 },
  { code: 'STXAVIERS', name: "St. Xavier's High School", city: 'Mumbai', state: 'Maharashtra', stateCode: '27', category: 'ICSE School', rate: 50, count: 455 },
  { code: 'BLUEBELLS', name: 'Blue Bells School', city: 'Bengaluru', state: 'Karnataka', stateCode: '29', category: 'CBSE School', rate: 50, count: 230, suspended: true },
];

let rngState = 42;
function rand() {
  // Deterministic PRNG so re-running the seed on an empty database gives the same data.
  rngState = (rngState * 1103515245 + 12345) & 0x7fffffff;
  return rngState / 0x7fffffff;
}
const randInt = (min, max) => Math.floor(rand() * (max - min + 1)) + min;
const round2 = (n) => Math.round(n * 100) / 100;
const date = (s) => new Date(`${s}T00:00:00.000Z`);
function addDays(d, days) {
  const out = new Date(d);
  out.setUTCDate(out.getUTCDate() + days);
  return out;
}
function periodStart(period) {
  return date(`${period}-01`);
}
function periodEnd(period) {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0));
}

// Document numbers in the app's own formats (see proformas.service / payments.service).
const seq = { PROFORMA: {}, INVOICE: {}, RECEIPT: {} };
function nextNumber(type, scope) {
  seq[type][scope] = (seq[type][scope] ?? 0) + 1;
  return seq[type][scope];
}
function proformaNumber(period) {
  return `PRO-${period}-${String(nextNumber('PROFORMA', period)).padStart(4, '0')}`;
}
function invoiceNumber(issueDate) {
  const yr = issueDate.getUTCFullYear();
  const mo = String(issueDate.getUTCMonth() + 1).padStart(2, '0');
  const n = nextNumber('INVOICE', `${yr}${mo}`.slice(2));
  return `CN-${yr}-${mo}-${String(n).padStart(4, '0')}`;
}
function receiptNumber(receiptDate) {
  const yr = receiptDate.getUTCFullYear();
  return `RCPT-${yr}-${String(nextNumber('RECEIPT', String(yr))).padStart(4, '0')}`;
}

function taxSplit(taxable, gstRate, stateCode) {
  const tax = round2((taxable * gstRate) / 100);
  if (stateCode === SELLER_STATE) {
    const half = round2(tax / 2);
    return { tax, cgst: half, sgst: round2(tax - half), igst: 0 };
  }
  return { tax, cgst: 0, sgst: 0, igst: tax };
}

async function main() {
  if ((await prisma.tenant.count()) > 0) {
    console.log('Customers already exist - skipping seed (empty the tables first to reseed).');
    return;
  }
  console.log('Seeding CortexNow sample data...');

  let admin = await prisma.adminUser.findFirst({ orderBy: { createdAt: 'asc' } });
  if (!admin) {
    admin = await prisma.adminUser.create({
      data: {
        email: 'admin@cortexnow.local',
        name: 'Super Admin',
        passwordHash: await new PasswordHasher().hash('ChangeMe123!'),
        role: 'SUPER_ADMIN',
        isActive: true,
      },
    });
    console.log('Created admin login: admin@cortexnow.local / ChangeMe123!');
  }

  // Company details are required before the app will issue invoices.
  if (!(await prisma.setting.findUnique({ where: { key: 'app_settings' } }))) {
    await prisma.setting.create({
      data: {
        key: 'app_settings',
        value: {
          ...SELLER,
          invoicePrefix: 'CN',
          receiptPrefix: 'RCPT',
          invoiceTerms: 'Payment due within 15 days of the invoice date.',
          authorisedSignatory: 'Accounts Manager',
          bankAccountName: SELLER.companyName,
          bankName: 'HDFC Bank',
          bankAccountNumber: '50200012345678',
          bankIfsc: 'HDFC0000123',
          bankBranch: 'MG Road, Bengaluru',
          upiVpa: 'cortexnow@upi',
          logoWidth: 140,
          logoHeight: 140,
          reminderDaysBeforeDue: 3,
          reminderDaysAfterDue: 3,
        },
      },
    });
  }

  const paymentMethods = [
    await prisma.paymentMethod.create({
      data: { type: 'UPI_QR', label: 'CortexNow UPI', upiId: 'cortexnow@upi', isActive: true },
    }),
    await prisma.paymentMethod.create({
      data: {
        type: 'BANK_TRANSFER', label: 'CortexNow Bank Transfer', accountName: SELLER.companyName,
        bankName: 'HDFC Bank', accountNumber: '50200012345678', ifscCode: 'HDFC0000123',
        branch: 'MG Road, Bengaluru', isActive: true,
      },
    }),
  ];

  const categories = {};
  for (const c of CATEGORIES) {
    categories[c.name] = await prisma.customerCategory.create({ data: c });
  }

  // ---------------------------------------------------------------- catalog
  async function catalogItem(item, plans) {
    const plan = await prisma.billingPlan.create({ data: item });
    const created = [];
    for (const sp of plans) {
      created.push(await prisma.subscriptionPlan.create({ data: { planId: plan.id, ...sp } }));
    }
    return { plan, plans: created };
  }

  const lms = await catalogItem(
    { code: 'LMS-CORE', name: 'CortexNow LMS Platform', catalogGroup: 'PRODUCT', categoryLabel: 'SaaS', sacCode: '998431',
      description: 'Learning management platform for students, teachers and administrators.' },
    [
      { name: 'Per user - monthly', pricingBasis: 'PER_UNIT', billingCycle: 'MONTHLY', baseRate: 50, gstRate: 18, isDefault: true },
      { name: 'Per user - annual', pricingBasis: 'PER_UNIT', billingCycle: 'ANNUAL', baseRate: 540, gstRate: 18 },
    ],
  );
  const parentApp = await catalogItem(
    { code: 'PARENT-APP', name: 'Parent Connect App', catalogGroup: 'PRODUCT', categoryLabel: 'SaaS', sacCode: '998431',
      description: 'Mobile app for parents: attendance, homework, fee alerts.' },
    [{ name: 'Per user - monthly', pricingBasis: 'PER_UNIT', billingCycle: 'MONTHLY', baseRate: 12, gstRate: 18, isDefault: true }],
  );
  const kit = await catalogItem(
    { code: 'ATTEND-KIT', name: 'Smart Attendance Kit', catalogGroup: 'PRODUCT', categoryLabel: 'Hardware', sacCode: '847130',
      description: 'RFID attendance terminal with 500 student cards.' },
    [
      { name: 'One-time purchase', pricingBasis: 'ONE_TIME', billingCycle: 'ONE_TIME', baseRate: 25000, gstRate: 18, isDefault: true },
      { name: '3 monthly installments', pricingBasis: 'INSTALLMENT', billingCycle: 'MONTHLY', installmentCount: 3, baseRate: 27000, gstRate: 18 },
    ],
  );
  const training = await catalogItem(
    { code: 'TRAIN-WS', name: 'Teacher Training Workshop', catalogGroup: 'SERVICE', categoryLabel: 'Training', sacCode: '999293',
      description: 'Full-day, on-site workshop for up to 40 teachers.' },
    [{ name: 'Per workshop', pricingBasis: 'PER_SERVICE', billingCycle: 'ONE_TIME', baseRate: 15000, gstRate: 18, isDefault: true }],
  );
  const onboarding = await catalogItem(
    { code: 'ONBOARD', name: 'Implementation & Onboarding', catalogGroup: 'SERVICE', categoryLabel: 'Consulting', sacCode: '998313',
      description: 'Data migration, configuration and go-live support.' },
    [{ name: 'Fixed fee', pricingBasis: 'FIXED_AMOUNT', billingCycle: 'ONE_TIME', baseRate: 40000, gstRate: 18, isDefault: true }],
  );
  const amc = await catalogItem(
    { code: 'SUPPORT-AMC', name: 'Annual Support (AMC)', catalogGroup: 'SERVICE', categoryLabel: 'Support', sacCode: '998713',
      description: 'Priority support and hardware maintenance, billed yearly.' },
    [{ name: 'Annual contract', pricingBasis: 'FIXED_AMOUNT', billingCycle: 'ANNUAL', baseRate: 60000, gstRate: 18, isDefault: true }],
  );
  // An inactive item, to show the filter.
  await catalogItem(
    { code: 'SMS-PACK', name: 'Bulk SMS Pack (legacy)', catalogGroup: 'SERVICE', categoryLabel: 'Messaging', sacCode: '998422', isActive: false,
      description: 'Replaced by the Parent Connect App.' },
    [{ name: '10,000 SMS', pricingBasis: 'FIXED_AMOUNT', billingCycle: 'ONE_TIME', baseRate: 2000, gstRate: 18, isDefault: true, isActive: false }],
  );

  // ---------------------------------------------------------------- customers
  const schools = [];
  for (const [i, s] of SCHOOLS.entries()) {
    const billingAccount = await prisma.billingAccount.create({
      data: { code: s.code, accountType: 'SINGLE_SCHOOL', name: s.name, billingMode: 'PER_SCHOOL', status: 'ACTIVE', country: 'IN' },
    });
    const gstin = i % 4 === 3 ? null : `${s.stateCode}AAB${s.code.slice(0, 2).toUpperCase()}${String(1000 + i)}K1Z${i % 10}`;
    const tenant = await prisma.tenant.create({
      data: {
        billingAccountId: billingAccount.id,
        code: s.code,
        name: s.name,
        legalName: `${s.name} Trust`,
        status: s.suspended ? 'SUSPENDED' : 'ACTIVE',
        addressLine1: `${randInt(1, 120)}, ${['Main Road', 'Park Street', 'Lake View Road', 'Station Road'][i % 4]}`,
        city: s.city,
        state: s.state,
        stateCode: s.stateCode,
        postalCode: String(randInt(400001, 695999)),
        country: 'IN',
        gstin,
        customerCategoryId: categories[s.category].id,
      },
    });
    await prisma.tenantContact.create({
      data: {
        billingAccountId: billingAccount.id, tenantId: tenant.id,
        name: ['Priya Nair', 'Rahul Mehta', 'Anita Rao', 'Suresh Kumar', 'Fatima Sheikh'][i % 5],
        designation: 'Accounts Manager',
        email: `accounts@${s.code.toLowerCase()}.example.org`,
        phone: `+91 98${String(10000000 + i * 7919).slice(0, 8)}`,
        isPrimary: true, receivesInvoices: true, receivesReceipts: true,
      },
    });
    await prisma.tenantContact.create({
      data: {
        billingAccountId: billingAccount.id, tenantId: tenant.id,
        name: 'Principal Office', designation: 'Principal',
        email: `principal@${s.code.toLowerCase()}.example.org`,
        isPrimary: false, receivesInvoices: false, receivesReceipts: false,
      },
    });
    schools.push({ ...s, index: i, billingAccount, tenant });
  }

  // ---------------------------------------------------------------- subscribers
  async function engagement(school, data) {
    return prisma.productEngagement.create({
      data: { tenantId: school.tenant.id, createdById: admin.id, dueDays: 15, agreedGstRate: 18, ...data },
    });
  }

  const recurring = []; // { school, engagement, counts: { period: count } }
  for (const school of schools) {
    // User count drifts month to month; the engagement holds the current count.
    let count = school.count;
    const counts = {};
    for (const period of PERIODS) {
      if (period !== PERIODS[0]) count = Math.max(50, count + randInt(-12, 25));
      counts[period] = count;
    }
    const e = await engagement(school, {
      planId: lms.plan.id, subscriptionPlanId: lms.plans[0].id,
      pricingBasis: 'PER_UNIT', unitDescription: 'user', chargeType: 'RECURRING', billingCycle: 'MONTHLY',
      agreedRate: school.rate, quantity: counts[CURRENT_PERIOD],
      status: school.suspended ? 'SUSPENDED' : 'ACTIVE',
      startDate: date('2026-07-01'), endDate: date('2027-06-30'),
      notes: school.suspended ? 'Paused at the customer\u2019s request until the new term.' : null,
    });
    recurring.push({ school, engagement: e, plan: lms.plan, counts, gst: 18 });

    if (school.index % 3 === 0 && !school.suspended) {
      const parentCounts = Object.fromEntries(PERIODS.map((p) => [p, Math.round(counts[p] * 0.8)]));
      const pe = await engagement(school, {
        planId: parentApp.plan.id, subscriptionPlanId: parentApp.plans[0].id,
        pricingBasis: 'PER_UNIT', unitDescription: 'parent', chargeType: 'RECURRING', billingCycle: 'MONTHLY',
        agreedRate: 12, quantity: parentCounts[CURRENT_PERIOD],
        startDate: date('2026-09-01'), endDate: date('2027-08-31'),
      });
      recurring.push({ school, engagement: pe, plan: parentApp.plan, counts: parentCounts, gst: 18, from: '2026-09' });
    }
  }

  // User count changes: approved ongoing revisions in the past, a few awaiting approval.
  const countChangeSchools = schools.filter((s) => !s.suspended).slice(0, 9);
  for (const [i, school] of countChangeSchools.entries()) {
    const row = recurring.find((r) => r.school === school && r.plan === lms.plan);
    const before = row.counts['2026-10'];
    const after = row.counts['2026-11'];
    await prisma.subscriptionCountChange.create({
      data: {
        engagementId: row.engagement.id, appliesTo: 'ONGOING', billingPeriod: '2026-11', periodStart: periodStart('2026-11'),
        previousCount: before, newCount: after,
        reason: after >= before ? 'New admissions for the second term.' : 'Students transferred out after mid-term.',
        status: 'APPROVED', changedById: admin.id, decidedById: admin.id,
        decidedAt: date('2026-11-02'), decisionNote: 'Verified against the school roster.',
        createdAt: date('2026-11-01'),
      },
    });
    const current = row.counts[CURRENT_PERIOD];
    if (i < 4) {
      await prisma.subscriptionCountChange.create({
        data: {
          engagementId: row.engagement.id, appliesTo: i % 2 ? 'THIS_PERIOD' : 'ONGOING',
          billingPeriod: '2026-12', periodStart: periodStart('2026-12'),
          previousCount: current, newCount: current + [35, -20, 60, 15][i],
          reason: ['Winter camp batch added.', 'Graduating batch removed early.', 'New branch onboarded.', 'Staff accounts added.'][i],
          status: 'PENDING', changedById: admin.id, createdAt: date(`2026-12-${String(14 + i).padStart(2, '0')}`),
        },
      });
    } else if (i === 4) {
      await prisma.subscriptionCountChange.create({
        data: {
          engagementId: row.engagement.id, appliesTo: 'ONGOING', billingPeriod: '2026-12', periodStart: periodStart('2026-12'),
          previousCount: current, newCount: current - 150,
          reason: 'Requested reduction for vacation months.',
          status: 'REJECTED', changedById: admin.id, decidedById: admin.id, decidedAt: date('2026-12-08'),
          decisionNote: 'Agreement does not allow seasonal reductions.', createdAt: date('2026-12-06'),
        },
      });
    }
  }

  // One-time and installment purchases, plus unbilled services ready to invoice.
  const oneTime = [];
  for (const school of schools.filter((s) => [1, 4, 9].includes(s.index))) {
    const e = await engagement(school, {
      planId: kit.plan.id, subscriptionPlanId: kit.plans[0].id, pricingBasis: 'FIXED_AMOUNT', unitDescription: 'kit',
      chargeType: 'ONE_TIME', billingCycle: 'ONE_TIME', agreedRate: 25000, quantity: school.index === 1 ? 3 : 1,
      status: 'COMPLETED', startDate: date('2026-08-10'), endDate: date('2026-08-10'),
    });
    oneTime.push({ school, engagement: e, plan: kit.plan, period: '2026-08', amount: 25000 * e.quantity, gst: 18 });
  }
  for (const school of schools.filter((s) => [2, 7].includes(s.index))) {
    const e = await engagement(school, {
      planId: onboarding.plan.id, subscriptionPlanId: onboarding.plans[0].id, pricingBasis: 'FIXED_AMOUNT',
      chargeType: 'ONE_TIME', billingCycle: 'ONE_TIME', agreedRate: 40000, quantity: 1,
      status: 'COMPLETED', startDate: date('2026-07-05'), endDate: date('2026-07-25'),
    });
    oneTime.push({ school, engagement: e, plan: onboarding.plan, period: '2026-07', amount: 40000, gst: 18 });
  }

  const installments = [];
  for (const school of schools.filter((s) => [5, 10].includes(s.index))) {
    const e = await engagement(school, {
      planId: kit.plan.id, subscriptionPlanId: kit.plans[1].id, pricingBasis: 'FIXED_AMOUNT', unitDescription: 'kit',
      chargeType: 'INSTALLMENT', billingCycle: 'MONTHLY', agreedRate: 27000, quantity: 1,
      startDate: date('2026-10-01'), endDate: date('2026-12-31'),
    });
    const schedules = [];
    for (const [n, period] of ['2026-10', '2026-11', '2026-12'].entries()) {
      schedules.push(await prisma.installmentSchedule.create({
        data: {
          engagementId: e.id, installmentNumber: n + 1, dueDate: addDays(periodStart(period), 14), amount: 9000,
          status: n < 2 ? 'PAID' : 'PENDING',
          paidAt: n < 2 ? addDays(periodStart(period), 10) : null, paidAmount: n < 2 ? 10620 : null,
        },
      }));
    }
    installments.push({ school, engagement: e, schedules });
  }

  for (const school of schools.filter((s) => [0, 3, 8, 12].includes(s.index))) {
    await engagement(school, {
      planId: training.plan.id, subscriptionPlanId: training.plans[0].id, pricingBasis: 'PER_SERVICE', unitDescription: 'workshop',
      chargeType: 'ONE_TIME', billingCycle: 'ONE_TIME', agreedRate: 15000, quantity: school.index === 0 ? 2 : 1,
      startDate: date('2026-12-15'), notes: 'Workshop scheduled for January; bill after delivery.',
    });
  }
  for (const school of schools.filter((s) => [6, 13].includes(s.index))) {
    await engagement(school, {
      planId: amc.plan.id, subscriptionPlanId: amc.plans[0].id, pricingBasis: 'FIXED_AMOUNT',
      chargeType: 'RECURRING', billingCycle: 'ANNUAL', agreedRate: 60000, quantity: 1,
      startDate: date('2027-01-01'), endDate: date('2027-12-31'),
    });
  }
  // A cancelled agreement, to show the status.
  await engagement(schools[11], {
    planId: parentApp.plan.id, subscriptionPlanId: parentApp.plans[0].id, pricingBasis: 'PER_UNIT', unitDescription: 'parent',
    chargeType: 'RECURRING', billingCycle: 'MONTHLY', agreedRate: 12, quantity: 200, status: 'CANCELLED',
    startDate: date('2026-08-01'), endDate: date('2026-10-31'), notes: 'Cancelled after the trial period.',
  });

  // ---------------------------------------------------------------- billing
  let paymentSeq = 0;

  async function bill({ school, engagement: e, plan, period, quantity, unitPrice, gst, status, installment }) {
    const gross = round2(quantity * unitPrice);
    const { tax, cgst, sgst, igst } = taxSplit(gross, gst, school.stateCode);
    const total = round2(gross + tax);
    const description = plan.name + (quantity > 1 ? ` \u00d7 ${quantity}` : '') + (installment ? ` - Installment ${installment.installmentNumber} of 3` : '');
    const billingKey = installment ? `inst:${installment.id}` : `eng:${e.id}:${period}`;

    const proforma = await prisma.proformaInvoice.create({
      data: {
        proformaNumber: proformaNumber(period),
        billingAccountId: school.billingAccount.id, tenantId: school.tenant.id,
        engagementId: e.id, planId: plan.id, installmentScheduleId: installment?.id ?? null, billingKey,
        billingScope: 'SINGLE_SCHOOL', billingPeriod: period, periodStart: periodStart(period), periodEnd: periodEnd(period),
        status: status === 'GENERATED' || status === 'CONFIRMED' ? status : 'CONVERTED',
        grossAmount: gross, taxableAmount: gross, taxAmount: tax, estimatedTotal: total,
        createdById: admin.id,
        confirmedById: status === 'GENERATED' ? null : admin.id,
        confirmedAt: status === 'GENERATED' ? null : addDays(periodStart(period), 1),
        createdAt: periodStart(period),
      },
    });
    await prisma.proformaItem.create({
      data: {
        proformaId: proforma.id, engagementId: e.id, billingKey, itemType: 'CATALOG_ITEM', description,
        quantity, unitPrice, amount: gross, taxRate: gst, sacCode: plan.sacCode, sortOrder: 0,
      },
    });
    await prisma.proformaItem.create({
      data: { proformaId: proforma.id, itemType: 'TAX', description: `GST @ ${gst}%`, quantity: 1, unitPrice: tax, amount: tax, sortOrder: 1 },
    });
    if (status === 'GENERATED' || status === 'CONFIRMED') return;

    const isCurrent = period === CURRENT_PERIOD;
    const issueDate = isCurrent ? date(status === 'OVERDUE' ? '2026-12-01' : '2026-12-10') : addDays(periodStart(period), 2);
    const dueDate = addDays(issueDate, 15);
    let amountPaid = 0;
    if (status === 'PAID') amountPaid = total;
    if (status === 'PARTIALLY_PAID') amountPaid = round2(total * (0.4 + rand() * 0.3));
    const balanceDue = round2(total - amountPaid);

    const invoice = await prisma.invoice.create({
      data: {
        invoiceNumber: invoiceNumber(issueDate),
        billingAccountId: school.billingAccount.id, tenantId: school.tenant.id, billingScope: 'SINGLE_SCHOOL',
        proformaId: proforma.id, billingPeriod: period, periodStart: proforma.periodStart, periodEnd: proforma.periodEnd,
        status, issueDate, dueDate,
        grossAmount: gross, taxableAmount: gross, cgstAmount: cgst, sgstAmount: sgst, igstAmount: igst,
        totalAmount: total, amountPaid, balanceDue,
        billToNameSnapshot: school.tenant.legalName ?? school.name,
        billToGstinSnapshot: school.tenant.gstin,
        billingAddressSnapshot: {
          addressLine1: school.tenant.addressLine1, city: school.city, state: school.state,
          postalCode: school.tenant.postalCode, country: 'IN',
        },
        sellerSnapshot: { name: SELLER.companyName, gstin: SELLER.companyGstin, address: SELLER.companyAddress },
        placeOfSupply: school.stateCode, sacCode: plan.sacCode,
        issuedById: admin.id, issuedAt: issueDate, taxReviewedAt: issueDate, createdAt: issueDate,
      },
    });
    await prisma.invoiceItem.create({
      data: {
        invoiceId: invoice.id, itemType: 'CATALOG_ITEM', description, quantity, unitPrice, amount: gross,
        taxRate: gst, sacCode: plan.sacCode, sortOrder: 0,
      },
    });

    if (amountPaid > 0) {
      const payment = await createPayment({ school, invoice, amount: amountPaid, status: 'APPROVED', date: addDays(issueDate, randInt(3, 12)) });
      await prisma.receipt.create({
        data: {
          receiptNumber: receiptNumber(payment.paymentDate),
          billingAccountId: school.billingAccount.id, tenantId: school.tenant.id, paymentId: payment.id,
          activePaymentKey: payment.id, amountReceived: amountPaid, receiptDate: payment.paymentDate,
          issuedById: admin.id, issuedAt: payment.paymentDate,
          items: { create: { invoiceId: invoice.id, amount: amountPaid, balanceAfter: balanceDue } },
        },
      });
    }
    if (status === 'OVERDUE' && school.index % 2 === 0) {
      await createPayment({ school, invoice, amount: total, status: 'REJECTED', date: date('2026-12-12'), note: 'Bank reference not found in statement.' });
    }
    if (isCurrent && status === 'ISSUED' && school.index % 2 === 1) {
      await createPayment({ school, invoice, amount: total, status: 'UNDER_VERIFICATION', date: date('2026-12-18') });
    }
  }

  async function createPayment({ school, invoice, amount, status, date: paymentDate, note }) {
    paymentSeq += 1;
    const method = paymentMethods[paymentSeq % 2];
    const payment = await prisma.payment.create({
      data: {
        billingAccountId: school.billingAccount.id, tenantId: school.tenant.id, invoiceId: invoice.id,
        paymentMethodId: method.id, status, amountSubmitted: amount,
        amountVerified: status === 'APPROVED' ? amount : null,
        paymentDate, transactionRef: `${method.type === 'UPI_QR' ? 'UPI' : 'UTR'}${String(4000000000 + paymentSeq * 7919)}`,
        payerName: `${school.name} Accounts`, submittedAt: paymentDate,
      },
    });
    if (status === 'APPROVED' || status === 'REJECTED') {
      await prisma.paymentVerification.create({
        data: {
          paymentId: payment.id, decision: status, verifiedAmount: status === 'APPROVED' ? amount : null,
          bankCreditDate: status === 'APPROVED' ? paymentDate : null,
          reviewedById: admin.id, reviewedAt: addDays(paymentDate, 1), notes: note ?? null,
        },
      });
    }
    if (status === 'APPROVED') {
      await prisma.paymentAllocation.create({ data: { paymentId: payment.id, invoiceId: invoice.id, amount } });
    }
    return payment;
  }

  for (const period of PERIODS) {
    const isCurrent = period === CURRENT_PERIOD;
    const rows = recurring.filter((r) => !r.from || r.from <= period);
    for (const [i, r] of rows.entries()) {
      if (r.engagement.status === 'SUSPENDED' && period >= '2026-11') continue;
      let status;
      if (isCurrent) {
        status = ['GENERATED', 'GENERATED', 'CONFIRMED', 'ISSUED', 'ISSUED', 'ISSUED', 'ISSUED', 'ISSUED',
          'PARTIALLY_PAID', 'PARTIALLY_PAID', 'OVERDUE', 'OVERDUE', 'OVERDUE'][i] ?? 'PAID';
      } else {
        const x = rand();
        status = x < 0.85 ? 'PAID' : x < 0.95 ? 'PARTIALLY_PAID' : 'OVERDUE';
        if (period < '2026-10' && status !== 'PAID') status = 'PAID';
      }
      await bill({ ...r, period, quantity: r.counts[period], unitPrice: Number(r.engagement.agreedRate), status });
    }
    for (const o of oneTime.filter((o) => o.period === period)) {
      await bill({ ...o, quantity: o.engagement.quantity, unitPrice: Number(o.engagement.agreedRate), status: 'PAID' });
    }
    for (const inst of installments) {
      const schedule = inst.schedules.find((s) => s.dueDate.toISOString().slice(0, 7) === period);
      if (!schedule) continue;
      await bill({
        school: inst.school, engagement: inst.engagement, plan: kit.plan, period, quantity: 1, unitPrice: 9000, gst: 18,
        status: isCurrent ? 'ISSUED' : 'PAID', installment: schedule,
      });
    }
  }

  // Advance the app's counters past the seeded numbers.
  for (const [type, scopes] of Object.entries(seq)) {
    for (const [scopeKey, lastValue] of Object.entries(scopes)) {
      await prisma.numberSequence.upsert({
        where: { type_scopeKey: { type, scopeKey } },
        create: { type, scopeKey, lastValue },
        update: { lastValue },
      });
    }
  }

  const counts = {
    catalogItems: await prisma.billingPlan.count(),
    subscriptionPlans: await prisma.subscriptionPlan.count(),
    customers: await prisma.tenant.count(),
    subscribers: await prisma.productEngagement.count(),
    countChanges: await prisma.subscriptionCountChange.count(),
    proformas: await prisma.proformaInvoice.count(),
    invoices: await prisma.invoice.count(),
    payments: await prisma.payment.count(),
    receipts: await prisma.receipt.count(),
  };
  console.log('Done.', counts);
  console.log(`Sample data is as of ${TODAY.toISOString().slice(0, 10)}.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
