"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { apiDownload, apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

interface InvoiceItem {
  id: string;
  itemType: string;
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

interface PaymentRow {
  id: string;
  status: string;
  amountSubmitted: number;
  amountVerified: number | null;
  transactionRef: string;
  paymentDate: string;
  submittedAt: string;
}

interface ReceiptRow {
  id: string;
  receiptNumber: string;
  amount: number;
  receiptDate: string;
}

interface InvoiceDetail {
  id: string;
  invoiceNumber: string | null;
  schoolName: string;
  billingPeriod: string;
  status: string;
  issueDate: string | null;
  dueDate: string | null;
  grossAmount: number;
  discountAmount: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalAmount: number;
  amountPaid: number;
  balanceDue: number;
  cancelReason: string | null;
  items: InvoiceItem[];
  payments: PaymentRow[];
  receipts: ReceiptRow[];
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(
    amount,
  );
}

function formatDate(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(
    new Date(value),
  );
}

export default function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [invoice, setInvoice] = useState<InvoiceDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const itemsFilter = useDataTableFilter();
  const paymentsFilter = useDataTableFilter();
  const receiptsFilter = useDataTableFilter();
  const [downloading, setDownloading] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const itemsFilter = useDataTableFilter();
  const paymentsFilter = useDataTableFilter();
  const receiptsFilter = useDataTableFilter();

  const load = useCallback(() => {
    apiFetch<InvoiceDetail>(`/invoices/${id}`)
      .then(setInvoice)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load this invoice.");
      });
  }, [id, router]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleCancel() {
    const reason = window.prompt("Reason for cancelling this invoice:");
    if (reason === null) return;
    setActionError(null);
    setBusy(true);
    try {
      await apiFetch(`/invoices/${id}/cancel`, { method: "POST", body: JSON.stringify({ reason }) });
      load();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Could not cancel this invoice.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePreview() {
    setActionError(null);
    setPreviewing(true);
    // Opened before the request so the browser does not treat it as a blocked pop-up.
    const tab = window.open("", "_blank");
    try {
      const { blob } = await apiDownload(`/invoices/${id}/pdf?inline=1`);
      const url = URL.createObjectURL(blob);
      if (tab) {
        tab.location.href = url;
      } else {
        URL.revokeObjectURL(url);
        setActionError("Pop-ups are blocked. Please allow pop-ups for this site and try again.");
        return;
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      tab?.close();
      if (err instanceof ApiError && err.status === 401) {
        router.push("/login");
        return;
      }
      setActionError(err instanceof ApiError ? err.message : "Could not preview this invoice PDF.");
    } finally {
      setPreviewing(false);
    }
  }

  async function handleDownload() {
    setActionError(null);
    setDownloading(true);
    try {
      const { blob, filename } = await apiDownload(`/invoices/${id}/pdf`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename ?? `${invoice?.invoiceNumber ?? "invoice"}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.push("/login");
        return;
      }
      setActionError(err instanceof ApiError ? err.message : "Could not download this invoice PDF.");
    } finally {
      setDownloading(false);
    }
  }

  if (error) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <p className="text-sm text-red-600">{error}</p>
      </div>
    );
  }

  if (!invoice) {
    return <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Loading…</div>;
  }

  const canCancel = invoice.status !== "CANCELLED" && Number(invoice.amountPaid) === 0;

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">
      <header className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold text-zinc-900">{invoice.invoiceNumber}</h1>
            <StatusBadge status={invoice.status} />
          </div>
          <p className="mt-1 text-sm text-zinc-500">
            {invoice.schoolName} · {invoice.billingPeriod} · Due {formatDate(invoice.dueDate)}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={handlePreview}
            disabled={previewing}
            className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
          >
            {previewing ? "Opening..." : "Preview PDF"}
          </button>
          <button
            onClick={handleDownload}
            disabled={downloading}
            className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
          >
            {downloading ? "Preparing PDF..." : "Download PDF"}
          </button>
          {invoice.balanceDue > 0 && invoice.status !== "CANCELLED" && (
            <Link
              href={`/payments/submissions?invoiceId=${invoice.id}`}
              className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800"
            >
              Record payment
            </Link>
          )}
          {canCancel && (
            <button
              onClick={handleCancel}
              disabled={busy}
              className="rounded-md border border-red-200 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              Cancel invoice
            </button>
          )}
        </div>
      </header>

      {actionError && <p className="mt-4 rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">{actionError}</p>}
      {invoice.cancelReason && (
        <p className="mt-4 rounded-md bg-zinc-100 px-4 py-2 text-sm text-zinc-600">
          Cancelled: {invoice.cancelReason}
        </p>
      )}

      <section className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <DataTableToolbar
            rows={invoice.items}
            filter={itemsFilter}
            dateFilter={false}
            columns={[{ label: "Description", render: (r) => r.description }]}
          />
          <Card title="Line items">
            <DataTable
              rows={invoice.items}
              rowKey={(row) => row.id}
              empty="No items."
              filter={itemsFilter}
              columns={[
                { label: "Description", render: (r) => r.description },
                { label: "Qty", render: (r) => r.quantity, align: "right" },
                { label: "Unit price", render: (r) => formatCurrency(r.unitPrice), align: "right" },
                { label: "Amount", render: (r) => formatCurrency(r.amount), align: "right" },
              ]}
            />
            <div className="mt-4 border-t border-zinc-100 pt-4 text-sm">
              <div className="grid grid-cols-2 gap-y-1.5">
                <span className="text-zinc-500">Gross amount</span>
                <span className="text-right text-zinc-700">{formatCurrency(invoice.grossAmount)}</span>
                <span className="text-zinc-500">Discount</span>
                <span className="text-right text-zinc-700">-{formatCurrency(invoice.discountAmount)}</span>
                <span className="text-zinc-500">Taxable amount</span>
                <span className="text-right text-zinc-700">{formatCurrency(invoice.taxableAmount)}</span>
                {Number(invoice.igstAmount) > 0 ? (
                  <>
                    <span className="text-zinc-500">IGST</span>
                    <span className="text-right text-zinc-700">{formatCurrency(invoice.igstAmount)}</span>
                  </>
                ) : (
                  <>
                    <span className="text-zinc-500">CGST + SGST</span>
                    <span className="text-right text-zinc-700">
                      {formatCurrency(Number(invoice.cgstAmount) + Number(invoice.sgstAmount))}
                    </span>
                  </>
                )}
                <span className="font-semibold text-zinc-900">Total</span>
                <span className="text-right font-semibold text-zinc-900">{formatCurrency(invoice.totalAmount)}</span>
              </div>
            </div>
          </Card>
          <DataTablePagination filter={itemsFilter} />
        </div>

        <Card title="Balance">
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-zinc-500">Paid</dt>
            <dd className="text-right font-medium text-emerald-600">{formatCurrency(invoice.amountPaid)}</dd>
            <dt className="text-zinc-500">Outstanding</dt>
            <dd className="text-right font-medium text-amber-600">{formatCurrency(invoice.balanceDue)}</dd>
          </dl>
        </Card>
      </section>

      <section className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div>
          <DataTableToolbar
            rows={invoice.payments}
            filter={paymentsFilter}
            columns={[
              { label: "Date", render: (r) => formatDate(r.paymentDate) },
              { label: "Ref", render: (r) => r.transactionRef },
              { label: "Status", render: (r) => r.status },
            ]}
          />
          <Card title={`Payments (${invoice.payments.length})`}>
            <DataTable
              rows={invoice.payments}
              rowKey={(row) => row.id}
              empty="No payments recorded yet."
              filter={paymentsFilter}
              columns={[
                { label: "Date", render: (r) => formatDate(r.paymentDate) },
                { label: "Ref", render: (r) => r.transactionRef },
                { label: "Status", render: (r) => <StatusBadge status={r.status} /> },
                { label: "Amount", render: (r) => formatCurrency(r.amountSubmitted), align: "right" },
              ]}
            />
          </Card>
          <DataTablePagination filter={paymentsFilter} />
        </div>

        <div>
          <DataTableToolbar
            rows={invoice.receipts}
            filter={receiptsFilter}
            columns={[
              { label: "Receipt #", render: (r) => r.receiptNumber },
              { label: "Date", render: (r) => formatDate(r.receiptDate) },
            ]}
          />
          <Card title={`Receipts (${invoice.receipts.length})`}>
            <DataTable
              rows={invoice.receipts}
              rowKey={(row) => row.id}
              empty="No receipts issued yet."
              filter={receiptsFilter}
              columns={[
                {
                  label: "Receipt #",
                  render: (r) => (
                    <Link href={`/receipts/${r.id}`} className="font-medium text-zinc-900 hover:underline">
                      {r.receiptNumber}
                    </Link>
                  ),
                },
                { label: "Date", render: (r) => formatDate(r.receiptDate) },
                { label: "Amount", render: (r) => formatCurrency(r.amount), align: "right" },
              ]}
            />
          </Card>
          <DataTablePagination filter={receiptsFilter} />
        </div>
      </section>
    </div>
  );
}
