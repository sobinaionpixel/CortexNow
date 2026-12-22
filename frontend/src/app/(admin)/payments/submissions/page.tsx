"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";
import { PrintButton } from "@/components/ui/PrintButton";

interface InvoiceOption {
  id: string;
  invoiceNumber: string | null;
  schoolName: string;
  balanceDue: number;
  status: string;
}

interface PaymentMethodOption {
  id: string;
  label: string;
}

interface PaymentRow {
  id: string;
  schoolName: string;
  invoiceId: string | null;
  invoiceNumber: string;
  status: string;
  amountSubmitted: number;
  transactionRef: string;
  paymentDate: string;
  isDuplicateRef: boolean;
  submittedAt: string;
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(
    amount,
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(
    new Date(value),
  );
}

export default function PaymentSubmissionsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [payments, setPayments] = useState<PaymentRow[] | null>(null);
  const filter = useDataTableFilter();
  const [invoices, setInvoices] = useState<InvoiceOption[]>([]);
  const [methods, setMethods] = useState<PaymentMethodOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(Boolean(searchParams.get("invoiceId")));

  const [invoiceId, setInvoiceId] = useState(searchParams.get("invoiceId") ?? "");
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [amountSubmitted, setAmountSubmitted] = useState("");
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [transactionRef, setTransactionRef] = useState("");
  const [payerName, setPayerName] = useState("");
  const [payerNote, setPayerNote] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function load() {
    apiFetch<PaymentRow[]>("/payments")
      .then(setPayments)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load payments.");
      });
  }

  useEffect(() => {
    load();
    apiFetch<InvoiceOption[]>("/invoices")
      .then((rows) => setInvoices(rows.filter((r) => Number(r.balanceDue) > 0 && r.status !== "CANCELLED")))
      .catch(() => {});
    apiFetch<PaymentMethodOption[]>("/payment-methods").then(setMethods).catch(() => {});
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!invoiceId) {
      setFormError("Select an invoice.");
      return;
    }
    const amount = Number(amountSubmitted);
    if (!amount || amount <= 0) {
      setFormError("Amount must be greater than zero.");
      return;
    }
    if (!transactionRef.trim()) {
      setFormError("A transaction reference is required.");
      return;
    }

    setSaving(true);
    try {
      await apiFetch("/payments", {
        method: "POST",
        body: JSON.stringify({
          invoiceId,
          paymentMethodId: paymentMethodId || undefined,
          amountSubmitted: amount,
          paymentDate,
          transactionRef: transactionRef.trim(),
          payerName: payerName.trim(),
          payerNote: payerNote.trim(),
        }),
      });
      setInvoiceId("");
      setAmountSubmitted("");
      setTransactionRef("");
      setPayerName("");
      setPayerNote("");
      setShowForm(false);
      load();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Could not record this payment.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">Payment Submissions</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Payments a school has told you about — NEFT or UPI — awaiting bank-credit verification.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <PrintButton />
          <button
            onClick={() => setShowForm((v) => !v)}
            className="flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800"
          >
            <Plus className="h-4 w-4" />
            {showForm ? "Close" : "Record payment"}
          </button>
        </div>
      </header>

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      {showForm && (
        <Modal open={showForm} title="Record a payment received" onClose={() => setShowForm(false)} size="lg">
            <form onSubmit={handleSubmit} className="space-y-4">
              {formError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}

              <label className="block text-sm">
                <span className="text-zinc-600">Invoice</span>
                <select
                  value={invoiceId}
                  onChange={(e) => setInvoiceId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                >
                  <option value="">Select an invoice…</option>
                  {invoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNumber} — {inv.schoolName} (balance {formatCurrency(inv.balanceDue)})
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-4">
                <label className="block text-sm">
                  <span className="text-zinc-600">Amount (₹)</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={amountSubmitted}
                    onChange={(e) => setAmountSubmitted(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                  />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Payment date</span>
                  <input
                    type="date"
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <label className="block text-sm">
                  <span className="text-zinc-600">Payment mode</span>
                  <select
                    value={paymentMethodId}
                    onChange={(e) => setPaymentMethodId(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                  >
                    <option value="">Not specified</option>
                    {methods.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Transaction reference</span>
                  <input
                    value={transactionRef}
                    onChange={(e) => setTransactionRef(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                  />
                </label>
              </div>

              <label className="block text-sm">
                <span className="text-zinc-600">Payer name</span>
                <input
                  value={payerName}
                  onChange={(e) => setPayerName(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                />
              </label>

              <label className="block text-sm">
                <span className="text-zinc-600">Note</span>
                <textarea
                  value={payerNote}
                  onChange={(e) => setPayerNote(e.target.value)}
                  rows={2}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                />
              </label>

              <p className="text-xs text-zinc-400">
                A UPI QR code or bank transfer alone doesn&apos;t confirm payment — this only logs what the school
                reported. Verify the actual bank credit on the Payment Verification page before it counts against
                the invoice.
              </p>

              <button
                type="submit"
                disabled={saving}
                className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
              >
                {saving ? "Saving…" : "Record payment"}
              </button>
            </form>
        </Modal>
      )}

      {payments && (
        <div className="mt-6">
          <DataTableToolbar
            rows={payments}
            filter={filter}
            columns={[
              { label: "Customer", render: (r) => r.schoolName },
              { label: "Invoice", render: (r) => r.invoiceNumber },
              { label: "Ref", render: (r) => r.transactionRef },
              { label: "Date", render: (r) => formatDate(r.paymentDate) },
              { label: "Status", render: (r) => r.status },
            ]}
          />
        </div>
      )}

      <div className="mt-6">
        <Card
          title={payments ? `${payments.length} payments` : "Payments"}
          action={
            <Link href="/payments/verify" className="text-sm font-medium text-zinc-700 hover:underline">
              Verification queue →
            </Link>
          }
        >
          {payments === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
          ) : (
            <DataTable
              rows={payments}
              rowKey={(row) => row.id}
              empty="No payments recorded yet."
              filter={filter}
              columns={[
                { label: "Customer", render: (r) => r.schoolName },
                { label: "Invoice", render: (r) => r.invoiceNumber },
                { label: "Ref", render: (r) => r.transactionRef },
                { label: "Date", render: (r) => formatDate(r.paymentDate) },
                {
                  label: "Status",
                  render: (r) => (
                    <div className="flex items-center gap-1.5">
                      <StatusBadge status={r.status} />
                      {r.isDuplicateRef && (
                        <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-600">
                          Duplicate ref
                        </span>
                      )}
                    </div>
                  ),
                },
                { label: "Amount", render: (r) => formatCurrency(r.amountSubmitted), align: "right" },
              ]}
            />
          )}
        </Card>
        {payments && <DataTablePagination filter={filter} />}
      </div>
    </div>
  );
}
