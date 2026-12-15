import { Injectable, InternalServerErrorException, NotFoundException, BadRequestException } from '@nestjs/common';
import { Document, Page, Text, View, StyleSheet, renderToBuffer } from '@react-pdf/renderer';
import { createElement as h, type ReactElement } from 'react';
import { PrismaService } from '../prisma/prisma.service.js';

type JsonObject = Record<string, unknown>;

const styles = StyleSheet.create({
  page: { padding: 36, fontSize: 9, color: '#27272a', fontFamily: 'Helvetica' },
  header: { flexDirection: 'row', justifyContent: 'space-between', borderBottom: '2 solid #18181b', paddingBottom: 14, marginBottom: 18 },
  sellerName: { fontSize: 16, fontWeight: 700, color: '#18181b', marginBottom: 5 },
  title: { fontSize: 19, fontWeight: 700, color: '#18181b', textAlign: 'right' },
  muted: { color: '#71717a' },
  right: { textAlign: 'right' },
  meta: { marginTop: 6, lineHeight: 1.35 },
  parties: { flexDirection: 'row', gap: 18, marginBottom: 20 },
  party: { flex: 1, border: '1 solid #e4e4e7', padding: 10, minHeight: 72 },
  label: { fontSize: 8, color: '#71717a', textTransform: 'uppercase', marginBottom: 5 },
  partyName: { fontSize: 10, fontWeight: 700, marginBottom: 3 },
  table: { border: '1 solid #d4d4d8' },
  row: { flexDirection: 'row', borderBottom: '1 solid #e4e4e7', minHeight: 24, alignItems: 'center' },
  headerRow: { backgroundColor: '#f4f4f5', fontWeight: 700 },
  cell: { padding: 6 },
  description: { flex: 1 },
  qty: { width: 48, textAlign: 'right' },
  price: { width: 78, textAlign: 'right' },
  amount: { width: 82, textAlign: 'right' },
  summary: { marginTop: 14, marginLeft: 'auto', width: 235 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  totalRow: { borderTop: '1.5 solid #18181b', marginTop: 4, paddingTop: 7, fontSize: 11, fontWeight: 700 },
  notes: { marginTop: 20, paddingTop: 10, borderTop: '1 solid #e4e4e7', lineHeight: 1.35 },
  footer: { position: 'absolute', bottom: 24, left: 36, right: 36, flexDirection: 'row', justifyContent: 'space-between', color: '#71717a', fontSize: 8 },
});

function money(value: unknown) {
  return `₹${Number(value ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function date(value: Date | null) {
  return value
    ? new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(value)
    : '—';
}

function text(value: unknown, fallback = '—') {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function amountInWords(value: unknown) {
  const amount = Math.round(Number(value ?? 0) * 100) / 100;
  const ones = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  const underThousand = (n: number): string => {
    if (n < 20) return ones[n];
    if (n < 100) return `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`;
    return `${ones[Math.floor(n / 100)]} hundred${n % 100 ? ` ${underThousand(n % 100)}` : ''}`;
  };
  const indian = (n: number): string => {
    if (n < 1000) return underThousand(n);
    if (n < 100000) return `${underThousand(Math.floor(n / 1000))} thousand${n % 1000 ? ` ${underThousand(n % 1000)}` : ''}`;
    if (n < 10000000) return `${underThousand(Math.floor(n / 100000))} lakh${n % 100000 ? ` ${indian(n % 100000)}` : ''}`;
    return `${indian(Math.floor(n / 10000000))} crore${n % 10000000 ? ` ${indian(n % 10000000)}` : ''}`;
  };
  const rupees = Math.floor(amount);
  const paise = Math.round((amount - rupees) * 100);
  return `Indian Rupees ${indian(rupees)}${paise ? ` and ${underThousand(paise)} paise` : ''} only`;
}

function address(value: unknown) {
  const a = (value && typeof value === 'object' ? value : {}) as JsonObject;
  return [a.addressLine1, a.addressLine2, a.city, a.state, a.postalCode].filter((part) => typeof part === 'string' && part.trim()).join(', ');
}

@Injectable()
export class InvoicePdfService {
  constructor(private readonly prisma: PrismaService) {}

  async generate(id: string): Promise<{ filename: string; buffer: Buffer }> {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!invoice) throw new NotFoundException('Invoice not found.');
    if (invoice.status === 'DRAFT') throw new BadRequestException('Only an issued invoice can be downloaded.');
    if (!invoice.invoiceNumber) throw new BadRequestException('This invoice has no invoice number.');

    const seller = (invoice.sellerSnapshot && typeof invoice.sellerSnapshot === 'object' ? invoice.sellerSnapshot : {}) as JsonObject;
    const buyerAddress = address(invoice.billingAddressSnapshot);
    const document = h(Document, null,
      h(Page, { size: 'A4', style: styles.page, wrap: true },
        h(View, { style: styles.header },
          h(View, null, h(Text, { style: styles.sellerName }, text(seller.name)), h(Text, null, text(seller.address)), h(Text, null, text(seller.state)), h(Text, null, seller.gstin ? `GSTIN: ${text(seller.gstin)}` : '')),
          h(View, null, h(Text, { style: styles.title }, 'TAX INVOICE'), h(Text, { style: [styles.meta, styles.right] }, `Invoice #: ${invoice.invoiceNumber}`), h(Text, { style: styles.right }, `Invoice date: ${date(invoice.issueDate)}`), h(Text, { style: styles.right }, `Due date: ${date(invoice.dueDate)}`), h(Text, { style: [styles.right, styles.muted] }, `Status: ${invoice.status}`)),
        ),
        h(View, { style: styles.parties },
          h(View, { style: styles.party }, h(Text, { style: styles.label }, 'Bill from'), h(Text, { style: styles.partyName }, text(seller.name)), h(Text, null, text(seller.address)), h(Text, null, seller.gstin ? `GSTIN: ${text(seller.gstin)}` : '')),
          h(View, { style: styles.party }, h(Text, { style: styles.label }, 'Bill to'), h(Text, { style: styles.partyName }, text(invoice.billToNameSnapshot)), h(Text, null, buyerAddress || '—'), h(Text, null, invoice.billToGstinSnapshot ? `GSTIN: ${invoice.billToGstinSnapshot}` : '')),
        ),
        h(View, { style: styles.table },
          h(View, { style: [styles.row, styles.headerRow], fixed: true }, h(Text, { style: [styles.cell, styles.description] }, 'Description'), h(Text, { style: [styles.cell, styles.qty] }, 'Qty'), h(Text, { style: [styles.cell, styles.price] }, 'Unit price'), h(Text, { style: [styles.cell, styles.amount] }, 'Amount')),
          ...invoice.items.map((item) => h(View, { key: item.id, style: styles.row, wrap: true }, h(Text, { style: [styles.cell, styles.description] }, item.description), h(Text, { style: [styles.cell, styles.qty] }, String(Number(item.quantity))), h(Text, { style: [styles.cell, styles.price] }, money(item.unitPrice)), h(Text, { style: [styles.cell, styles.amount] }, money(item.amount)))),
        ),
        h(View, { style: styles.summary },
          h(View, { style: styles.summaryRow }, h(Text, null, 'Gross amount'), h(Text, null, money(invoice.grossAmount))),
          h(View, { style: styles.summaryRow }, h(Text, null, 'Discount'), h(Text, null, `-${money(invoice.discountAmount)}`)),
          h(View, { style: styles.summaryRow }, h(Text, null, 'Taxable amount'), h(Text, null, money(invoice.taxableAmount))),
          Number(invoice.igstAmount) > 0 ? h(View, { style: styles.summaryRow }, h(Text, null, 'IGST'), h(Text, null, money(invoice.igstAmount))) : h(View, null, h(View, { style: styles.summaryRow }, h(Text, null, 'CGST'), h(Text, null, money(invoice.cgstAmount))), h(View, { style: styles.summaryRow }, h(Text, null, 'SGST'), h(Text, null, money(invoice.sgstAmount)))),
          h(View, { style: [styles.summaryRow, styles.totalRow] }, h(Text, null, 'Total'), h(Text, null, money(invoice.totalAmount))),
        ),
        h(Text, { style: styles.notes }, `Amount in words: ${amountInWords(invoice.totalAmount)}`),
        h(View, { style: styles.notes }, h(Text, { style: styles.label }, 'Payment terms'), h(Text, null, `Due by ${date(invoice.dueDate)}. Paid: ${money(invoice.amountPaid)}. Outstanding: ${money(invoice.balanceDue)}.`)),
        h(View, { fixed: true, style: styles.footer }, h(Text, null, 'Computer-generated tax invoice'), h(Text, { render: ({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}` })),
      ),
    ) as ReactElement;

    try {
      const buffer = await renderToBuffer(document as any);
      return { filename: `${invoice.invoiceNumber}.pdf`, buffer };
    } catch {
      throw new InternalServerErrorException('Could not generate the invoice PDF.');
    }
  }
}
