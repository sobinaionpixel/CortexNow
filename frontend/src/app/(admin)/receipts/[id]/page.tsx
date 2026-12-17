"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Check, Pencil, X } from "lucide-react";
import { apiFetch, ApiError, getToken } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";

interface ReceiptItem {
  invoiceNumber: string | null;
  amount: number;
  balanceAfter: number;
  invoiceBalanceBefore: number;
}

interface ReceiptDetail {
  id: string;
  receiptNumber: string;
  originalReceiptNumber: string | null;
  schoolName: string;
  amountReceived: number;
  receiptDate: string;
  issuedBy: string;
  transactionRef: string;
  paymentDate: string;
  items: ReceiptItem[];
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));
}

function toInputDate(value: string) {
  return new Date(value).toISOString().slice(0, 10);
}

async function fetchPdfBlob(id: string): Promise<Blob> {
  const token = getToken();
  const res = await fetch(`${API_URL}/receipts/${id}/pdf`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.message ?? "Could not generate receipt PDF.");
  }
  return res.blob();
}

export default function ReceiptDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [receipt, setReceipt] = useState<ReceiptDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const filter = useDataTableFilter();

  // Edit mode
  const [editing, setEditing] = useState(false);
  const [editTransactionRef, setEditTransactionRef] = useState("");
  const [editPaymentDate, setEditPaymentDate] = useState("");
  const [editAmountReceived, setEditAmountReceived] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    apiFetch<ReceiptDetail>(`/receipts/${id}`)
      .then(setReceipt)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) { router.push("/login"); return; }
        setError(err instanceof ApiError ? err.message : "Could not load this receipt.");
      });
  }, [id, router]);

  useEffect(() => { load(); }, [load]);

  async function startEdit() {
    if (!receipt) return;
    // Re-fetch to ensure live preview uses current DB values, not stale state
    const fresh = await apiFetch<ReceiptDetail>(`/receipts/${id}`).catch(() => receipt);
    setReceipt(fresh);
    setEditTransactionRef(fresh.transactionRef);
    setEditPaymentDate(toInputDate(fresh.paymentDate));
    setEditAmountReceived(String(fresh.amountReceived));
    setEditError(null);
    setEditing(true);
  }

  function cancelEdit() {
    setEditing(false);
    setEditError(null);
  }

  async function saveEdit() {
    if (!receipt) return;
    if (!editTransactionRef.trim()) { setEditError("Transaction reference is required."); return; }
    if (!editPaymentDate) { setEditError("Payment date is required."); return; }
    const amount = parseFloat(editAmountReceived);
    if (!amount || amount <= 0) { setEditError("Amount received must be greater than zero."); return; }

    setSaving(true);
    setEditError(null);
    try {
      const updated = await apiFetch<ReceiptDetail>(`/receipts/${id}/payment-details`, {
        method: "PATCH",
        body: JSON.stringify({
          transactionRef: editTransactionRef.trim(),
          paymentDate: editPaymentDate,
          amountReceived: amount,
        }),
      });
      setReceipt(updated);
      setEditing(false);
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : "Could not save changes.");
    } finally {
      setSaving(false);
    }
  }

  async function handlePreview() {
    setPdfLoading(true); setPdfError(null);
    try {
      const blob = await fetchPdfBlob(id);
      window.open(URL.createObjectURL(blob), "_blank");
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : "Could not preview PDF.");
    } finally {
      setPdfLoading(false);
    }
  }

  async function handleDownload() {
    setPdfLoading(true); setPdfError(null);
    try {
      const blob = await fetchPdfBlob(id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${receipt?.receiptNumber ?? id}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : "Could not download PDF.");
    } finally {
      setPdfLoading(false);
    }
  }

  if (error) {
    return <div className="flex flex-1 items-center justify-center"><p className="text-sm text-red-600">{error}</p></div>;
  }
  if (!receipt) {
    return <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Loading…</div>;
  }

  return (
    <div className="mx-auto w-full max-w-3xl flex-1 px-6 py-8">
      {/* Header */}
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">{receipt.receiptNumber}</h1>
          <p className="mt-1 text-sm text-zinc-500">
            {receipt.schoolName} · Issued by {receipt.issuedBy} on {formatDate(receipt.receiptDate)}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          {!editing && (
            <button
              onClick={handlePreview}
              disabled={pdfLoading}
              className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
            >
              {pdfLoading ? "Loading…" : "Preview Receipt"}
            </button>
          )}
          {!editing && (
            <button
              onClick={handleDownload}
              disabled={pdfLoading}
              className="rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50"
            >
              {pdfLoading ? "Loading…" : "Download Receipt"}
            </button>
          )}
          {editing && (
            <>
              <button
                onClick={cancelEdit}
                className="flex items-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
              >
                <X className="h-4 w-4" /> Cancel
              </button>
              <button
                onClick={saveEdit}
                disabled={saving}
                className="flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50"
              >
                <Check className="h-4 w-4" /> {saving ? "Saving…" : "Save changes"}
              </button>
            </>
          )}
        </div>
      </header>
      {pdfError && <p className="mt-2 text-sm text-red-600">{pdfError}</p>}

      {/* Payment card */}
      <section className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
        <Card title="Payment">
          {editing ? (
            <div className="space-y-3">
              <label className="block text-sm">
                <span className="text-zinc-500">Transaction ref</span>
                <input
                  value={editTransactionRef}
                  onChange={(e) => setEditTransactionRef(e.target.value)}
                  autoFocus
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                />
              </label>
              <label className="block text-sm">
                <span className="text-zinc-500">Payment date</span>
                <input
                  type="date"
                  value={editPaymentDate}
                  onChange={(e) => setEditPaymentDate(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                />
              </label>
              <label className="block text-sm">
                <span className="text-zinc-500">Amount received (₹)</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editAmountReceived}
                  onChange={(e) => setEditAmountReceived(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                />
              </label>
              {/* Live preview of allocation */}
              {receipt.items.map((item, idx) => {
                const invoiceBalanceBefore = item.invoiceBalanceBefore;
                const newAmount = Math.min(parseFloat(editAmountReceived) || 0, invoiceBalanceBefore);
                const newBalanceAfter = invoiceBalanceBefore - newAmount;
                return (
                  <div key={idx} className="rounded-md bg-zinc-50 px-3 py-2 text-sm">
                    <p className="mb-1 text-xs font-medium text-zinc-500">{item.invoiceNumber ?? "Invoice"}</p>
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Amount applied</span>
                      <span className="font-medium text-zinc-900">{formatCurrency(newAmount)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Balance after</span>
                      <span className="font-medium text-zinc-900">{formatCurrency(newBalanceAfter)}</span>
                    </div>
                  </div>
                );
              })}
              {editError && <p className="text-sm text-red-600">{editError}</p>}
            </div>
          ) : (
            <dl className="grid grid-cols-2 gap-y-2 text-sm">
              <dt className="text-zinc-500">Transaction ref</dt>
              <dd className="text-right text-zinc-700">{receipt.transactionRef}</dd>
              <dt className="text-zinc-500">Payment date</dt>
              <dd className="text-right text-zinc-700">{formatDate(receipt.paymentDate)}</dd>
              <dt className="font-medium text-zinc-700">Amount received</dt>
              <dd className="text-right font-medium text-emerald-600">{formatCurrency(receipt.amountReceived)}</dd>
            </dl>
          )}
          {!editing && (
            <div className="mt-3 flex justify-end">
              <button
                onClick={startEdit}
                className="flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-700"
              >
                <Pencil className="h-3 w-3" /> Edit
              </button>
            </div>
          )}
        </Card>
      </section>

      {/* Applied to invoices */}
      <div className="mt-6">
        <DataTableToolbar
          rows={receipt.items}
          filter={filter}
          dateFilter={false}
          columns={[{ label: "Invoice #", render: (r) => r.invoiceNumber ?? "—" }]}
        />
      </div>
      <section className="mt-6">
        <Card title="Applied to invoices">
          <DataTable
            rows={receipt.items}
            rowKey={(row, idx) => row.invoiceNumber ?? idx}
            empty="No invoice lines on this receipt."
            filter={filter}
            columns={[
              { label: "Invoice #", render: (r) => r.invoiceNumber ?? "—" },
              { label: "Amount applied", render: (r) => formatCurrency(r.amount), align: "right" },
              { label: "Balance after", render: (r) => formatCurrency(r.balanceAfter), align: "right" },
            ]}
          />
        </Card>
        <DataTablePagination filter={filter} />
      </section>
    </div>
  );
}
