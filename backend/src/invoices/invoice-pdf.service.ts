import { readFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { Injectable, InternalServerErrorException, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { Document, Image, Page, Text, View, StyleSheet, renderToBuffer } from '@react-pdf/renderer';
import { createElement as h, type ReactElement } from 'react';
import QRCode from 'qrcode';
import { PrismaService } from '../prisma/prisma.service.js';
import { SettingsService, type AppSettings } from '../settings/settings.service.js';
import { PaymentGatewaysService } from '../payment-gateways/payment-gateways.service.js';
import { uploadsRoot } from '../common/urls.js';

type JsonObject = Record<string, unknown>;
type PdfImage = { data: Buffer; format: 'png' | 'jpg' };

const BORDER = '#27272a';
const SHADE = '#ececec';
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const BOLD = 'Helvetica-Bold';
const DEFAULT_LOGO_WIDTH = 150;
const DEFAULT_LOGO_HEIGHT = 60;
// The header is a row of two separate, fixed-size containers: the logo box on the left and the
// company box on the right, with free space between them. Neither can push into the other:
// - The logo's size comes from Settings (logoWidth/logoHeight) and is drawn inside the logo box,
//   which is clipped (overflow: hidden), so a larger logo never moves the company details.
// - The company box has a fixed width, so a long name or address wraps onto more lines inside
//   it instead of stretching across the page towards the logo.
const SLOT_WIDTH = 150;
/** Width of the company name/address/contact box (A4 content width is about 539pt). */
const SELLER_WIDTH = 290;
const HEADER_HEIGHT = 86;

const styles = StyleSheet.create({
  page: { paddingTop: 28, paddingHorizontal: 28, paddingBottom: 44, fontSize: 8.5, color: '#18181b', fontFamily: 'Helvetica' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, height: HEADER_HEIGHT },
  logoSlot: {
    width: SLOT_WIDTH, height: HEADER_HEIGHT, flexShrink: 0,
    alignItems: 'flex-start', justifyContent: 'center', overflow: 'hidden',
  },
  sellerBlock: { width: SELLER_WIDTH, height: HEADER_HEIGHT, flexShrink: 0, alignItems: 'flex-end', justifyContent: 'center' },
  sellerName: { fontFamily: BOLD, fontSize: 15, marginBottom: 3, textAlign: 'right' },
  sellerLine: { fontSize: 8, color: '#3f3f46', textAlign: 'right', lineHeight: 1.35 },
  box: { borderWidth: 1, borderColor: BORDER, borderStyle: 'solid' },
  topRow: { flexDirection: 'row', borderWidth: 1, borderColor: BORDER, borderStyle: 'solid', minHeight: 84 },
  toBox: { flex: 1, padding: 7 },
  detailBox: { width: 196, padding: 7, borderLeftWidth: 1, borderLeftColor: BORDER, borderLeftStyle: 'solid' },
  bold: { fontFamily: BOLD },
  toName: { fontFamily: BOLD, fontSize: 11, marginBottom: 2 },
  line: { lineHeight: 1.4 },
  docTitle: { fontFamily: BOLD, fontSize: 11, marginBottom: 6 },
  kv: { flexDirection: 'row', marginBottom: 3 },
  kvKey: { width: 66 },
  kvVal: { flex: 1, fontFamily: BOLD },
  tableHead: { flexDirection: 'row', backgroundColor: SHADE, borderLeftWidth: 1, borderRightWidth: 1, borderBottomWidth: 1, borderColor: BORDER, borderStyle: 'solid', fontFamily: BOLD },
  tableRow: { flexDirection: 'row', borderLeftWidth: 1, borderRightWidth: 1, borderBottomWidth: 1, borderColor: BORDER, borderStyle: 'solid' },
  tableTotal: { flexDirection: 'row', borderLeftWidth: 1, borderRightWidth: 1, borderBottomWidth: 1, borderColor: BORDER, borderStyle: 'solid', fontFamily: BOLD },
  cell: { paddingVertical: 5, paddingHorizontal: 5, borderRightWidth: 1, borderRightColor: BORDER, borderRightStyle: 'solid' },
  cellLast: { paddingVertical: 5, paddingHorizontal: 5 },
  cSr: { width: 24 },
  cName: { flex: 1 },
  cHsn: { width: 66, textAlign: 'center' },
  cQty: { width: 36, textAlign: 'center' },
  cRate: { width: 62, textAlign: 'center' },
  cDisc: { width: 50, textAlign: 'center' },
  cGst: { width: 38, textAlign: 'center' },
  cAmt: { width: 70, textAlign: 'center' },
  right: { textAlign: 'right' },
  muted: { color: '#52525b' },
  band: { flexDirection: 'row', borderLeftWidth: 1, borderRightWidth: 1, borderBottomWidth: 1, borderColor: BORDER, borderStyle: 'solid' },
  bandLeft: { flex: 1, padding: 6 },
  bandRight: { width: 196, padding: 6, borderLeftWidth: 1, borderLeftColor: BORDER, borderLeftStyle: 'solid' },
  gstinBand: { flex: 1, backgroundColor: SHADE, padding: 6, flexDirection: 'row' },
  subBand: { width: 196, backgroundColor: SHADE, padding: 6, flexDirection: 'row', justifyContent: 'space-between', borderLeftWidth: 1, borderLeftColor: BORDER, borderLeftStyle: 'solid', fontFamily: BOLD },
  payWrap: { flexDirection: 'row', alignItems: 'flex-start' },
  payLines: { flex: 1 },
  payKey: { width: 62 },
  qrBox: { width: 66, height: 66, marginLeft: 6 },
  qr: { width: 66, height: 66 },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 3 },
  grandRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 7, paddingHorizontal: 6, fontFamily: BOLD, fontSize: 10.5 },
  signBox: { width: 196, padding: 6, borderLeftWidth: 1, borderLeftColor: BORDER, borderLeftStyle: 'solid', alignItems: 'flex-end', justifyContent: 'space-between' },
  signImage: { height: 34, maxWidth: 140, objectFit: 'contain' },
  footer: { position: 'absolute', bottom: 20, left: 28, right: 28, flexDirection: 'row', justifyContent: 'space-between', color: '#71717a', fontSize: 7.5 },
});

/** Standard PDF fonts have no rupee glyph, so amounts and text use "Rs.". */
function pdfText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/₹/g, 'Rs.') : '';
}

function clean(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function num(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** Logo size is set entirely by Settings (logoWidth/logoHeight) — no hardcoded cap here.
 *  `objectFit: 'contain'` keeps the uploaded image's own aspect ratio inside that exact size. */
function logoStyle(config: AppSettings) {
  const width = num(config.logoWidth) || DEFAULT_LOGO_WIDTH;
  const height = num(config.logoHeight) || DEFAULT_LOGO_HEIGHT;
  return { width, height, objectFit: 'contain' } as const;
}

function plain(value: unknown): string {
  return num(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function money(value: unknown): string {
  return `Rs. ${plain(value)}`;
}

function percent(value: number): string {
  return `${Number(value.toFixed(2))}`;
}

function qtyText(value: unknown): string {
  return `${Number(num(value).toFixed(2))}`;
}

function date(value: Date | null | undefined): string {
  if (!value) return '';
  const d = String(value.getUTCDate()).padStart(2, '0');
  const m = String(value.getUTCMonth() + 1).padStart(2, '0');
  return `${d}-${m}-${value.getUTCFullYear()}`;
}

function amountInWords(value: unknown): string {
  const amount = Math.round(num(value) * 100) / 100;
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
  const words = `Indian Rupees ${indian(rupees)}${paise ? ` and ${underThousand(paise)} paise` : ''} only`;
  return words.replace(/\b(?!and\b)[a-z]/g, (c) => c.toUpperCase());
}

function addressText(value: unknown): string {
  const a = (value && typeof value === 'object' ? value : {}) as JsonObject;
  return [a.addressLine1, a.addressLine2, a.city, a.state, a.postalCode]
    .filter((part) => typeof part === 'string' && part.trim())
    .map((part) => (part as string).trim())
    .join(', ');
}

/** A UPI address looks like name@bank. Anything else is not used to build a payment QR. */
function isValidUpi(vpa: string): boolean {
  return /^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9]{1,63}$/.test(vpa);
}

function detectImage(data: Buffer): PdfImage | null {
  if (data.length > 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { data, format: 'png' };
  }
  if (data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return { data, format: 'jpg' };
  return null;
}

@Injectable()
export class InvoicePdfService {
  private readonly logger = new Logger(InvoicePdfService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly gateways: PaymentGatewaysService,
  ) {}

  /** Returns true for hostnames that must never be fetched (private/link-local/metadata). */
  private isSsrfBlocked(hostname: string): boolean {
    const h = hostname.toLowerCase();
    if (h === 'localhost' || h === '0.0.0.0') return true;
    if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h)) return true;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
    if (h === '169.254.169.254' || h.endsWith('.internal') || h.endsWith('.local')) return true;
    return false;
  }

  /** Loads a configured image (logo, signature, uploaded QR). Any failure just leaves the image out. */
  private async loadImage(source: string): Promise<PdfImage | null> {
    const url = source.trim();
    if (!url) return null;
    try {
      // Extract /uploads/... from either a bare path or a full URL (handles http://localhost:.../uploads/...)
      const uploadsMatch = url.match(/\/uploads\/([\s\S]+)/);
      if (uploadsMatch) {
        const root = uploadsRoot();
        const file = resolve(join(root, uploadsMatch[1]));
        if (!file.startsWith(root + sep)) return null;
        const data = await readFile(file);
        return data.length <= MAX_IMAGE_BYTES ? detectImage(data) : null;
      }
      if (/^https?:\/\//i.test(url)) {
        let hostname: string;
        try { hostname = new URL(url).hostname; } catch { return null; }
        if (this.isSsrfBlocked(hostname)) {
          this.logger.warn(`Invoice PDF: blocked image fetch to private host "${hostname}"`);
          return null;
        }
        const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (!response.ok) return null;
        const contentLength = Number(response.headers.get('content-length') ?? 0);
        if (contentLength > MAX_IMAGE_BYTES) return null;
        const data = Buffer.from(await response.arrayBuffer());
        return data.length <= MAX_IMAGE_BYTES ? detectImage(data) : null;
      }
    } catch (err) {
      this.logger.warn(`Invoice PDF: could not load image "${url.slice(0, 80)}": ${err instanceof Error ? err.message : err}`);
    }
    return null;
  }

  /** Same precedence as the invoice email: an uploaded QR image wins, otherwise a UPI QR is generated. */
  private async buildQr(config: AppSettings, amountDue: number, payable: boolean): Promise<PdfImage | null> {
    if (!payable) return null;
    const uploaded = clean(config.qrCodeUrl);
    if (uploaded) {
      const image = await this.loadImage(uploaded);
      if (image) return image;
    }
    const vpa = clean(config.upiVpa);
    if (!vpa || !isValidUpi(vpa)) return null;
    try {
      const pn = encodeURIComponent(clean(config.companyName) || 'Payee');
      let upiUri = `upi://pay?pa=${vpa}&pn=${pn}&cu=INR`;
      if (amountDue > 0) upiUri += `&am=${amountDue.toFixed(2)}`;
      const data = await QRCode.toBuffer(upiUri, { margin: 1, width: 240 });
      return { data, format: 'png' };
    } catch (err) {
      this.logger.warn(`Invoice PDF: could not generate UPI QR: ${err instanceof Error ? err.message : err}`);
      return null;
    }
  }

  async generate(id: string): Promise<{ filename: string; buffer: Buffer }> {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      include: {
        items: { orderBy: { sortOrder: 'asc' } },
        tenant: { include: { contacts: { where: { isActive: true } } } },
      },
    });
    if (!invoice) throw new NotFoundException('Invoice not found.');
    if (invoice.status === 'DRAFT') throw new BadRequestException('Only an issued invoice can be downloaded.');
    if (!invoice.invoiceNumber) throw new BadRequestException('This invoice has no invoice number.');

    const config = await this.settings.getRaw();

    // Every business detail comes from Application Settings. Nothing is taken from the invoice's stored
    // seller snapshot, so an unset value prints blank instead of showing stale or sample data.
    const sellerName = clean(config.companyName);
    const sellerAddress = clean(config.companyAddress);
    const sellerGstin = clean(config.companyGstin);
    const sellerPan = clean(config.companyPan);
    const sellerState = clean(config.companyState);
    const sellerContact = [clean(config.companyEmail), clean(config.companyPhone)].filter(Boolean).join(' | ');

    const buyerAddress = addressText(invoice.billingAddressSnapshot) || addressText(invoice.tenant);
    const contact = invoice.tenant?.contacts.find((c) => c.isPrimary) ?? invoice.tenant?.contacts[0] ?? null;
    const buyerContact = [clean(contact?.phone), clean(contact?.email)].filter(Boolean).join(' | ');

    // Rows are the billed lines. Discount and tax lines are shown in the totals instead.
    const rows = invoice.items.filter((item) => item.itemType !== 'DISCOUNT' && item.itemType !== 'TAX');
    const taxable = num(invoice.taxableAmount);
    const totalTax = num(invoice.cgstAmount) + num(invoice.sgstAmount) + num(invoice.igstAmount);
    const gstRate = taxable > 0 ? Math.round((totalTax / taxable) * 10000) / 100 : 0;
    const discountTotal = num(invoice.discountAmount);
    const rowSum = rows.reduce((sum, row) => sum + num(row.amount), 0);

    // The invoice-level discount is spread over the lines in proportion to their amounts.
    let allocated = 0;
    let subtotal = 0;
    const lines = rows.map((row) => {
      subtotal = Math.round((subtotal + num(row.amount)) * 100) / 100;
      const cumulative = rowSum > 0 ? Math.round(discountTotal * subtotal * 100 / rowSum) / 100 : 0;
      const disc = Math.round((cumulative - allocated) * 100) / 100;
      allocated = cumulative;
      return { row, disc };
    });
    const totalQty = rows.reduce((sum, row) => sum + num(row.quantity), 0);

    const roundOff = Math.round((num(invoice.totalAmount) - (taxable + totalTax)) * 100) / 100;
    const payable = invoice.status !== 'PAID' && invoice.status !== 'CANCELLED' && num(invoice.balanceDue) > 0;
    // With online payments on, customers pay through the gateway (the Pay Now link), so the
    // PDF carries no UPI QR: scanning it would pay the bank directly, outside the gateway.
    const onlinePayments = (await this.gateways.activeSummary()).enabled;
    const [logo, signature, qr] = await Promise.all([
      this.loadImage(clean(config.logoUrl)),
      this.loadImage(clean(config.signatureUrl)),
      this.buildQr(config, num(invoice.balanceDue), payable && !onlinePayments),
    ]);
    const showPaid = num(invoice.amountPaid) > 0 || num(invoice.amountCredited) > 0;
    const interState = num(invoice.igstAmount) > 0;

    const kv = (key: string, value: string, bold = true) =>
      h(View, { style: styles.kv }, h(Text, { style: styles.kvKey }, key), h(Text, { style: bold ? styles.kvVal : { flex: 1 } }, value));
    const pay = (key: string, value: string) =>
      h(View, { style: styles.kv }, h(Text, { style: styles.payKey }, key), h(Text, { style: [styles.bold, { flex: 1 }] }, value));
    const sum = (key: string, value: string) =>
      h(View, { style: styles.sumRow }, h(Text, null, key), h(Text, null, value));

    const document = h(Document, { title: invoice.invoiceNumber },
      h(Page, { size: 'A4', style: styles.page, wrap: true },
        h(View, { style: styles.header },
          h(View, { style: styles.logoSlot }, logo ? h(Image, { src: logo, style: logoStyle(config) }) : null),
          h(View, { style: styles.sellerBlock },
            h(Text, { style: styles.sellerName }, pdfText(sellerName)),
            h(Text, { style: styles.sellerLine }, pdfText(sellerAddress)),
            h(Text, { style: styles.sellerLine }, pdfText(sellerContact)),
          ),
        ),
        h(View, { style: styles.topRow, wrap: false },
          h(View, { style: styles.toBox },
            h(Text, { style: styles.toName }, `To : ${pdfText(invoice.billToNameSnapshot)}`),
            h(Text, { style: styles.line }, pdfText(buyerAddress)),
            h(Text, { style: styles.line }, pdfText(buyerContact)),
            h(Text, { style: styles.line }, invoice.billToGstinSnapshot ? `GSTIN: ${invoice.billToGstinSnapshot}` : ''),
          ),
          h(View, { style: styles.detailBox },
            h(Text, { style: styles.docTitle }, 'TAX INVOICE'),
            kv('Invoice No.:', invoice.invoiceNumber),
            kv('Date:', date(invoice.issueDate)),
            kv('Due Date:', date(invoice.dueDate)),
            kv('Status:', invoice.status),
            invoice.placeOfSupply ? kv('Place of supply:', invoice.placeOfSupply) : null,
          ),
        ),
        h(View, { style: styles.tableHead, fixed: true, wrap: false },
          h(Text, { style: [styles.cell, styles.cSr] }, 'Sr.'),
          h(Text, { style: [styles.cell, styles.cName] }, 'Product / Service'),
          h(Text, { style: [styles.cell, styles.cHsn] }, 'HSN / SAC'),
          h(Text, { style: [styles.cell, styles.cQty] }, 'Qty'),
          h(Text, { style: [styles.cell, styles.cRate] }, 'Rate'),
          h(Text, { style: [styles.cell, styles.cDisc] }, 'Disc.'),
          h(Text, { style: [styles.cell, styles.cGst] }, 'GST(%)'),
          h(Text, { style: [styles.cellLast, styles.cAmt] }, 'Amount'),
        ),
        ...lines.map(({ row, disc }, index) =>
          h(View, { key: row.id, style: styles.tableRow, wrap: false },
            h(Text, { style: [styles.cell, styles.cSr] }, String(index + 1)),
            h(Text, { style: [styles.cell, styles.cName, styles.bold] }, pdfText(row.description)),
            h(Text, { style: [styles.cell, styles.cHsn] }, clean(row.sacCode) || clean(invoice.sacCode)),
            h(Text, { style: [styles.cell, styles.cQty] }, qtyText(row.quantity)),
            h(Text, { style: [styles.cell, styles.cRate] }, plain(row.unitPrice)),
            h(Text, { style: [styles.cell, styles.cDisc] }, plain(disc)),
            h(Text, { style: [styles.cell, styles.cGst] }, percent(row.taxRate != null ? num(row.taxRate) : gstRate)),
            h(Text, { style: [styles.cellLast, styles.cAmt] }, plain(row.amount)),
          ),
        ),
        h(View, { style: styles.tableTotal, wrap: false },
          h(Text, { style: [styles.cell, styles.cSr] }, ''),
          h(Text, { style: [styles.cell, styles.cName, styles.right] }, 'Total'),
          h(Text, { style: [styles.cell, styles.cHsn] }, ''),
          h(Text, { style: [styles.cell, styles.cQty] }, qtyText(totalQty)),
          h(Text, { style: [styles.cell, styles.cRate] }, ''),
          h(Text, { style: [styles.cell, styles.cDisc] }, plain(discountTotal)),
          h(Text, { style: [styles.cell, styles.cGst] }, ''),
          h(Text, { style: [styles.cellLast, styles.cAmt] }, plain(rowSum)),
        ),
        h(View, { wrap: false },
          h(View, { style: styles.band },
            h(View, { style: styles.gstinBand },
              h(Text, { style: [styles.bold, { width: 62 }] }, 'GSTIN No.:'),
              h(Text, null, sellerGstin),
              sellerPan ? h(Text, { style: { marginLeft: 14 } }, `PAN: ${sellerPan}`) : null,
            ),
            h(View, { style: styles.subBand }, h(Text, null, 'Sub Total'), h(Text, null, plain(rowSum))),
          ),
          h(View, { style: styles.band },
            h(View, { style: styles.bandLeft },
              h(View, { style: styles.payWrap },
                h(View, { style: styles.payLines },
                  pay('UPI:', clean(config.upiVpa)),
                  pay('Bank Name:', clean(config.bankName)),
                  pay('A/c Name:', clean(config.bankAccountName)),
                  pay('A/c No.:', clean(config.bankAccountNumber)),
                  pay('IFSC Code:', clean(config.bankIfsc)),
                ),
                h(View, { style: styles.qrBox }, qr ? h(Image, { src: qr, style: styles.qr }) : null),
              ),
            ),
            h(View, { style: styles.bandRight },
              sum('Discount Amount', plain(discountTotal)),
              sum('Taxable Amount', plain(taxable)),
              interState
                ? sum('IGST', plain(invoice.igstAmount))
                : h(View, null, sum('CGST', plain(invoice.cgstAmount)), sum('SGST', plain(invoice.sgstAmount))),
              sum('Round Off', plain(roundOff)),
            ),
          ),
          h(View, { style: styles.band },
            h(View, { style: [styles.bandLeft, { justifyContent: 'center' }] },
              h(Text, null, h(Text, { style: styles.bold }, 'Amount in words:  '), amountInWords(invoice.totalAmount)),
            ),
            h(View, { style: [styles.bandRight, { padding: 0, justifyContent: 'center' }] },
              h(View, { style: styles.grandRow }, h(Text, null, 'Grand Total'), h(Text, null, money(invoice.totalAmount))),
            ),
          ),
          showPaid
            ? h(View, { style: styles.band },
                h(View, { style: [styles.bandLeft, { flexDirection: 'row', justifyContent: 'space-between' }] },
                  h(Text, null, `Amount paid: ${money(invoice.amountPaid)}`),
                  num(invoice.amountCredited) > 0 ? h(Text, null, `Credited: ${money(invoice.amountCredited)}`) : null,
                  h(Text, { style: styles.bold }, `Balance due: ${money(invoice.balanceDue)}`),
                ),
              )
            : null,
          h(View, { style: styles.band },
            h(View, { style: styles.bandLeft },
              h(Text, null, h(Text, { style: styles.bold }, 'Remarks:  '), pdfText(clean(config.invoiceRemarks))),
            ),
          ),
        ),
        h(View, { style: [styles.band, { flexDirection: 'column' }] },
          h(View, { style: { borderBottomWidth: 1, borderBottomColor: BORDER, borderBottomStyle: 'solid', padding: 6 } },
            h(Text, { style: styles.bold }, 'Terms & Conditions:'),
            h(Text, { style: [styles.line, { fontSize: 8 }] }, pdfText(clean(config.invoiceTerms))),
          ),
          h(View, { style: { padding: 6, minHeight: 70 }, wrap: false },
            h(Text, null, `For, `, h(Text, { style: styles.bold }, pdfText(sellerName))),
            h(View, { style: { alignItems: 'flex-end' } },
              signature ? h(Image, { src: signature, style: styles.signImage }) : h(View, { style: { height: 34 } }),
              clean(config.authorisedSignatory) ? h(Text, { style: styles.bold }, pdfText(clean(config.authorisedSignatory))) : null,
              h(Text, null, '(Authorised Signatory)'),
            ),
          ),
        ),
        clean(config.invoiceDeclaration)
          ? h(View, { style: { paddingVertical: 6, paddingHorizontal: 2 } },
              h(Text, { style: { fontSize: 7.5, color: '#52525b', lineHeight: 1.4 } }, pdfText(clean(config.invoiceDeclaration))),
            )
          : h(Text, { style: { fontSize: 7.5, paddingVertical: 6 } }, 'This is a computer-generated tax invoice.'),
        h(View, { fixed: true, style: styles.footer },
          h(Text, null, sellerState ? `State: ${pdfText(sellerState)}` : ''),
          h(Text, { render: ({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}` }),
        ),
      ),
    ) as ReactElement;

    try {
      const buffer = await renderToBuffer(document as never);
      return { filename: `${invoice.invoiceNumber}.pdf`, buffer };
    } catch (err) {
      this.logger.error(`Invoice PDF render failed: ${err instanceof Error ? err.stack : err}`);
      throw new InternalServerErrorException('Could not generate the invoice PDF.');
    }
  }
}
