// Sample data for local development: enough schools, invoices and payments
// across a few months for the dashboard to show real-looking numbers.
// Run with: npm run db:seed (after `npx prisma migrate deploy`/`dev`).
import { PrismaClient } from '@prisma/client';
import { PasswordHasher } from '@nestjs/authentication';

const prisma = new PrismaClient();
const passwordHasher = new PasswordHasher();

const CURRENT_PERIOD = '2026-12';
const PERIODS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];

const SCHOOLS = [
  { code: 'STMARY', name: "St Mary's School", rate: 50, baseCount: 500 },
  { code: 'DPA', name: 'Delhi Public Academy', rate: 50, baseCount: 1180 },
  { code: 'GREENWOOD', name: 'Greenwood High', rate: 45, baseCount: 860 },
  { code: 'SUNRISE', name: 'Sunrise International School', rate: 60, baseCount: 340 },
  { code: 'HOLYANGELS', name: 'Holy Angels Convent', rate: 50, baseCount: 410 },
  { code: 'KVS12', name: 'Kendriya Vidyalaya Sector 12', rate: 50, baseCount: 920 },
  { code: 'BRIGHTFUTURE', name: 'Bright Future School', rate: 50, baseCount: 275 },
  { code: 'NMS', name: 'National Model School', rate: 45, baseCount: 610 },
  { code: 'LOTUSVALLEY', name: 'Lotus Valley School', rate: 50, baseCount: 190 },
  { code: 'SILVEROAK', name: 'Silver Oak Academy', rate: 60, baseCount: 525 },
  { code: 'RIVERSIDE', name: 'Riverside International', rate: 50, baseCount: 760 },
  { code: 'HERITAGE', name: 'Heritage Public School', rate: 50, baseCount: 310 },
  { code: 'VIDYANIKETAN', name: 'Vidya Niketan', rate: 45, baseCount: 980 },
  { code: 'STXAVIERS', name: "St. Xavier's High School", rate: 50, baseCount: 455 },
  { code: 'BLUEBELLS', name: 'Blue Bells School', rate: 50, baseCount: 230 },
];

const SELLER_SNAPSHOT = {
  name: 'Cortex Technologies Pvt Ltd',
  gstin: '29AACCC1234A1Z5',
  address: 'No. 4, MG Road, Bengaluru, Karnataka 560001, India',
};

let rngState = 42;
function rand() {
  // Deterministic PRNG so re-running the seed produces the same data.
  rngState = (rngState * 1103515245 + 12345) & 0x7fffffff;
  return rngState / 0x7fffffff;
}
function randInt(min, max) {
  return Math.floor(rand() * (max - min + 1)) + min;
}
function pick(options) {
  return options[randInt(0, options.length - 1)];
}

function periodLabel(period) {
  const [y, m] = period.split('-');
  return new Date(Number(y), Number(m) - 1, 1);
}
function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}
function lastDayOfMonthBefore(period) {
  const start = periodLabel(period);
  return addDays(start, -1);
}

async function main() {
  const alreadySeeded = await prisma.adminUser.count();
  if (alreadySeeded > 0) {
    console.log('Admin users already exist — skipping seed (truncate the tables first to reseed).');
    return;
  }

  console.log('Seeding CortexNow sample data...');

  const adminPasswordHash = await passwordHasher.hash('ChangeMe123!');
  const admin = await prisma.adminUser.upsert({
    where: { email: 'admin@cortexnow.local' },
    update: {},
    create: {
      email: 'admin@cortexnow.local',
      name: 'Super Admin',
      passwordHash: adminPasswordHash,
      role: 'SUPER_ADMIN',
      isActive: true,
    },
  });

  const plan = await prisma.billingPlan.upsert({
    where: { code: 'STANDARD-MONTHLY' },
    update: {},
    create: {
      code: 'STANDARD-MONTHLY',
      name: 'Standard Monthly',
      description: 'Per-student monthly subscription, billed in arrears.',
      billingCycle: 'MONTHLY',
      defaultRate: 50,
      currency: 'INR',
      dueDays: 15,
      isActive: true,
    },
  });

  const paymentMethods = await Promise.all([
    prisma.paymentMethod.upsert({
      where: { id: '00000000-0000-0000-0000-000000000001' },
      update: {},
      create: {
        id: '00000000-0000-0000-0000-000000000001',
        type: 'UPI_QR',
        label: 'CortexNow UPI',
        upiId: 'cortexnow@upi',
        isActive: true,
      },
    }),
    prisma.paymentMethod.upsert({
      where: { id: '00000000-0000-0000-0000-000000000002' },
      update: {},
      create: {
        id: '00000000-0000-0000-0000-000000000002',
        type: 'BANK_TRANSFER',
        label: 'CortexNow Bank Transfer',
        accountName: 'Cortex Technologies Pvt Ltd',
        bankName: 'HDFC Bank',
        accountNumber: '50200012345678',
        ifscCode: 'HDFC0000123',
        branch: 'MG Road, Bengaluru',
        isActive: true,
      },
    }),
  ]);

  const schools = [];
  for (const school of SCHOOLS) {
    const billingAccount = await prisma.billingAccount.upsert({
      where: { code: school.code },
      update: {},
      create: {
        code: school.code,
        accountType: 'SINGLE_SCHOOL',
        name: school.name,
        billingMode: 'PER_SCHOOL',
        status: 'ACTIVE',
        country: 'IN',
      },
    });

    const tenant = await prisma.tenant.upsert({
      where: { code: school.code },
      update: {},
      create: {
        billingAccountId: billingAccount.id,
        code: school.code,
        name: school.name,
        status: 'ACTIVE',
        country: 'IN',
      },
    });

    await prisma.tenantContact.upsert({
      where: { id: `${school.code}-CONTACT` },
      update: {},
      create: {
        id: `${school.code}-CONTACT`,
        billingAccountId: billingAccount.id,
        tenantId: tenant.id,
        name: `${school.name} Accounts Desk`,
        email: `accounts@${school.code.toLowerCase()}.example.org`,
        isPrimary: true,
        receivesInvoices: true,
        receivesReceipts: true,
      },
    });

    let count = school.baseCount;
    const counts = {};
    for (const period of PERIODS) {
      count = Math.max(20, count + randInt(-15, 20));
      counts[period] = count;
    }

    const subscription = await prisma.subscription.upsert({
      where: { id: `${school.code}-SUB` },
      update: { currentStudentCount: counts[CURRENT_PERIOD] },
      create: {
        id: `${school.code}-SUB`,
        tenantId: tenant.id,
        planId: plan.id,
        agreementStart: new Date('2026-01-01'),
        agreementEnd: new Date('2027-12-31'),
        billingCycle: 'MONTHLY',
        agreedStudentCount: school.baseCount,
        currentStudentCount: counts[CURRENT_PERIOD],
        ratePerStudent: school.rate,
        status: 'ACTIVE',
      },
    });

    schools.push({ ...school, billingAccount, tenant, subscription, counts });
  }

  let paymentSeq = 0;
  const invoiceSeq = {};
  const proformaSeq = {};

  for (const period of PERIODS) {
    const isCurrent = period === CURRENT_PERIOD;
    invoiceSeq[period] ??= 0;
    proformaSeq[period] ??= 0;

    const order = schools.map((_, idx) => idx);
    // Deterministic shuffle so the status mix varies by school, not just by position.
    for (let i = order.length - 1; i > 0; i--) {
      const j = randInt(0, i);
      [order[i], order[j]] = [order[j], order[i]];
    }

    for (let idx = 0; idx < order.length; idx++) {
      const school = schools[order[idx]];
      const studentCount = school.counts[period];
      const rate = school.rate;
      const grossAmount = studentCount * rate;
      const totalAmount = grossAmount; // GST treatment pending CA confirmation; no tax applied yet.

      let status;
      if (isCurrent) {
        if (idx < 2) status = 'DRAFT';
        else if (idx < 8) status = 'ISSUED';
        else if (idx < 10) status = 'PARTIALLY_PAID';
        else if (idx < 13) status = 'OVERDUE';
        else status = 'PAID';
      } else {
        const r = rand();
        if (r < 0.8) status = 'PAID';
        else if (r < 0.92) status = 'PARTIALLY_PAID';
        else if (r < 0.97) status = 'OVERDUE';
        else status = 'CANCELLED';
      }

      let amountPaid = 0;
      if (status === 'PAID') amountPaid = totalAmount;
      else if (status === 'PARTIALLY_PAID') amountPaid = Math.round(totalAmount * (0.35 + rand() * 0.4));
      const balanceDue = Math.max(0, totalAmount - amountPaid);

      proformaSeq[period] += 1;
      const proformaNumber = `PF-${period}-${String(proformaSeq[period]).padStart(3, '0')}`;
      const proforma = await prisma.proformaInvoice.upsert({
        where: { proformaNumber },
        update: {},
        create: {
          proformaNumber,
          billingAccountId: school.billingAccount.id,
          tenantId: school.tenant.id,
          billingScope: 'SINGLE_SCHOOL',
          billingPeriod: period,
          periodStart: periodLabel(period),
          periodEnd: lastDayOfMonthBefore(nextPeriod(period)),
          status: status === 'DRAFT' ? 'GENERATED' : 'CONVERTED',
          grossAmount,
          taxableAmount: grossAmount,
          estimatedTotal: totalAmount,
          createdById: admin.id,
          confirmedById: status === 'DRAFT' ? null : admin.id,
          confirmedAt: status === 'DRAFT' ? null : addDays(periodLabel(period), 3),
        },
      });

      await prisma.proformaSchool.create({
        data: {
          proformaId: proforma.id,
          tenantId: school.tenant.id,
          subscriptionId: school.subscription.id,
          studentCount,
          ratePerStudent: rate,
          grossAmount,
          taxableAmount: grossAmount,
          totalAmount,
        },
      });

      if (status === 'DRAFT') {
        // Still awaiting Super Admin confirmation: no final invoice yet.
        continue;
      }

      const issueDate = addDays(periodLabel(period), 2);
      const dueDate =
        isCurrent && status === 'OVERDUE'
          ? new Date('2026-12-05')
          : isCurrent
            ? new Date('2026-12-20')
            : addDays(issueDate, plan.dueDays);

      invoiceSeq[period] += 1;
      const invoiceNumber = `CN-${period}-${String(invoiceSeq[period]).padStart(3, '0')}`;
      const invoice = await prisma.invoice.upsert({
        where: { proformaId: proforma.id },
        update: {},
        create: {
          invoiceNumber,
          billingAccountId: school.billingAccount.id,
          tenantId: school.tenant.id,
          billingScope: 'SINGLE_SCHOOL',
          proformaId: proforma.id,
          billingPeriod: period,
          periodStart: proforma.periodStart,
          periodEnd: proforma.periodEnd,
          status,
          issueDate,
          dueDate,
          grossAmount,
          taxableAmount: grossAmount,
          totalAmount,
          amountPaid,
          balanceDue,
          billToNameSnapshot: school.name,
          sellerSnapshot: SELLER_SNAPSHOT,
          issuedById: admin.id,
          issuedAt: issueDate,
          taxReviewedAt: issueDate,
          taxReviewNote: 'GST treatment pending CA confirmation; issued without tax for now.',
        },
      });

      await prisma.invoiceSchool.create({
        data: {
          invoiceId: invoice.id,
          tenantId: school.tenant.id,
          subscriptionId: school.subscription.id,
          schoolNameSnapshot: school.name,
          periodStart: invoice.periodStart,
          periodEnd: invoice.periodEnd,
          studentCount,
          ratePerStudent: rate,
          grossAmount,
          taxableAmount: grossAmount,
          totalAmount,
        },
      });

      await prisma.invoiceItem.create({
        data: {
          invoiceId: invoice.id,
          itemType: 'SUBSCRIPTION',
          description: `Subscription fee — ${studentCount} students x ₹${rate}`,
          quantity: studentCount,
          unitPrice: rate,
          amount: grossAmount,
        },
      });

      if (amountPaid > 0) {
        paymentSeq += 1;
        const payment = await createPayment({
          id: `PAY-${String(paymentSeq).padStart(4, '0')}`,
          school,
          invoice,
          amount: amountPaid,
          status: 'APPROVED',
          paymentMethods,
          referenceDate: dueDate,
          beforeDue: true,
        });
        await issueReceipt({ school, invoice, payment, amount: amountPaid, balanceAfter: balanceDue });
      }

      if (status === 'OVERDUE' && rand() < 0.4) {
        paymentSeq += 1;
        await createPayment({
          id: `PAY-${String(paymentSeq).padStart(4, '0')}`,
          school,
          invoice,
          amount: totalAmount,
          status: 'REJECTED',
          paymentMethods,
          referenceDate: dueDate,
          beforeDue: false,
        });
      }

      if (isCurrent && status === 'ISSUED' && rand() < 0.5) {
        paymentSeq += 1;
        await createPayment({
          id: `PAY-${String(paymentSeq).padStart(4, '0')}`,
          school,
          invoice,
          amount: totalAmount,
          status: 'UNDER_VERIFICATION',
          paymentMethods,
          referenceDate: new Date('2026-12-09'),
          beforeDue: true,
        });
      }
    }
  }

  console.log('Done. Super Admin login: admin@cortexnow.local / ChangeMe123!');
}

async function createPayment({ id, school, invoice, amount, status, paymentMethods, referenceDate, beforeDue }) {
  const paymentDate = beforeDue ? addDays(referenceDate, -randInt(0, 5)) : addDays(referenceDate, randInt(1, 8));
  const payment = await prisma.payment.upsert({
    where: { id },
    update: {},
    create: {
      id,
      billingAccountId: school.billingAccount.id,
      tenantId: school.tenant.id,
      invoiceId: invoice.id,
      paymentMethodId: pick(paymentMethods).id,
      status: status === 'APPROVED' ? 'APPROVED' : status,
      amountSubmitted: amount,
      amountVerified: status === 'APPROVED' ? amount : null,
      paymentDate,
      transactionRef: `UTR${randInt(100000000000, 999999999999)}`,
      payerName: `${school.name} Accounts Desk`,
      submittedAt: paymentDate,
    },
  });

  if (status === 'APPROVED' || status === 'REJECTED') {
    await prisma.paymentVerification.upsert({
      where: { id: `${id}-VERIFY` },
      update: {},
      create: {
        id: `${id}-VERIFY`,
        paymentId: payment.id,
        decision: status === 'APPROVED' ? 'APPROVED' : 'REJECTED',
        verifiedAmount: status === 'APPROVED' ? amount : null,
        bankCreditDate: status === 'APPROVED' ? paymentDate : null,
        reviewedById: (await prisma.adminUser.findFirstOrThrow()).id,
        reviewedAt: addDays(paymentDate, 1),
      },
    });
  }

  if (status === 'APPROVED') {
    await prisma.paymentAllocation.upsert({
      where: { id: `${id}-ALLOC` },
      update: {},
      create: {
        id: `${id}-ALLOC`,
        paymentId: payment.id,
        invoiceId: invoice.id,
        amount,
      },
    });
  }

  return payment;
}

async function issueReceipt({ school, invoice, payment, amount, balanceAfter }) {
  const receiptNumber = `RC-${invoice.billingPeriod}-${invoice.invoiceNumber.slice(-3)}`;
  const admin = await prisma.adminUser.findFirstOrThrow();
  const receipt = await prisma.receipt.upsert({
    where: { receiptNumber },
    update: {},
    create: {
      receiptNumber,
      billingAccountId: school.billingAccount.id,
      tenantId: school.tenant.id,
      paymentId: payment.id,
      amountReceived: amount,
      receiptDate: payment.paymentDate,
      issuedById: admin.id,
      issuedAt: payment.paymentDate,
    },
  });

  await prisma.receiptItem.create({
    data: {
      receiptId: receipt.id,
      invoiceId: invoice.id,
      amount,
      balanceAfter,
    },
  });

  return receipt;
}

function nextPeriod(period) {
  const [y, m] = period.split('-').map(Number);
  const next = m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 };
  return `${next.y}-${String(next.m).padStart(2, '0')}`;
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
