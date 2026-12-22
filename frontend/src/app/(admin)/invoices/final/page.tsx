"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Mail } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";
import { PrintButton } from "@/components/ui/PrintButton";

interface InvoiceRow {
  id: string;
  invoiceNumber: string | null;
  schoolName: string;
  billingPeriod: string;
  status: string;
  totalAmount: number;
  amountPaid: number;
  balanceDue: number;
  dueDate: string | null;
  emailSent: boolean;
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

export default function FinalInvoicesPage() {
  const router = useRouter();
  const [invoices, setInvoices] = useState<InvoiceRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const filter = useDataTableFilter();
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  async function handleSendEmail(id: string) {
    setEmailError(null);
    setSendingId(id);
    try {
      await apiFetch(`/invoices/${id}/send-email`, { method: "POST" });
      setInvoices((prev: InvoiceRow[] | null) => prev?.map((r) => r.id === id ? { ...r, emailSent: true } : r) ?? prev);
    } catch (err) {
      setEmailError(err instanceof ApiError ? err.message : "Could not send the email.");
    } finally {
      setSendingId(null);
    }
  }

  useEffect(() => {
    apiFetch<InvoiceRow[]>("/invoices")
      .then(setInvoices)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load invoices.");
      });
  }, [router]);

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">Final Invoices</h1>
          <p className="mt-1 text-sm text-zinc-500">Every invoice issued, with its payment status and balance.</p>
        </div>
        <PrintButton />
      </header>

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}
      {emailError && <p className="mt-6 text-sm text-red-600">{emailError}</p>}

      {invoices && (
        <div className="mt-6">
          <DataTableToolbar
            rows={invoices}
            filter={filter}
            columns={[
              { label: "Invoice #", render: (r) => r.invoiceNumber ?? "—" },
              { label: "Customer", render: (r) => r.schoolName },
              { label: "Period", render: (r) => r.billingPeriod },
              { label: "Status", render: (r) => r.status },
              { label: "Due", render: (r) => formatDate(r.dueDate) },
            ]}
          />
        </div>
      )}

      <div className="mt-6">
        <Card title={invoices ? `${invoices.length} invoices` : "Invoices"}>
          {invoices === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
          ) : (
            <DataTable
              rows={invoices}
              rowKey={(row) => row.id}
              empty="No invoices issued yet."
              filter={filter}
              columns={[
                {
                  label: "Invoice #",
                  render: (r) => (
                    <Link href={`/invoices/${r.id}`} className="font-medium text-zinc-900 hover:underline">
                      {r.invoiceNumber ?? "—"}
                    </Link>
                  ),
                },
                { label: "Customer", render: (r) => r.schoolName },
                { label: "Period", render: (r) => r.billingPeriod },
                { label: "Status", render: (r) => <StatusBadge status={r.status} /> },
                { label: "Due", render: (r) => formatDate(r.dueDate) },
                { label: "Total", render: (r) => formatCurrency(r.totalAmount), align: "right" },
                { label: "Paid", render: (r) => formatCurrency(r.amountPaid), align: "right" },
                { label: "Balance", render: (r) => formatCurrency(r.balanceDue), align: "right" },
                {
                  label: "Email",
                  align: "right",
                  render: (r) =>
                    r.status !== "CANCELLED" ? (
                      <button
                        type="button"
                        onClick={() => handleSendEmail(r.id)}
                        disabled={sendingId === r.id}
                        title="Send invoice by email"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-emerald-600 hover:bg-emerald-50 disabled:opacity-50"
                      >
                        {r.emailSent ? <Check className="h-4 w-4" /> : <Mail className="h-4 w-4" />}
                      </button>
                    ) : (
                      "—"
                    ),
                },
              ]}
            />
          )}
        </Card>
        {invoices && <DataTablePagination filter={filter} />}
      </div>
    </div>
  );
}
