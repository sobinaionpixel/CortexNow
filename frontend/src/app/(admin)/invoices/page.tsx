"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Mail, Check } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";
import { PrintButton } from "@/components/ui/PrintButton";

interface ProformaRow {
  id: string;
  proformaNumber: string;
  schoolName: string;
  billingPeriod: string;
  status: string;
  estimatedTotal: number;
}

interface InvoiceRow {
  id: string;
  invoiceNumber: string | null;
  schoolName: string;
  billingPeriod: string;
  status: string;
  totalAmount: number;
  balanceDue: number;
  dueDate: string | null;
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

export default function InvoiceManagementPage() {
  const router = useRouter();
  const [proformas, setProformas] = useState<ProformaRow[] | null>(null);
  const [invoices, setInvoices] = useState<InvoiceRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [sentIds, setSentIds] = useState<Set<string>>(new Set());
  const [emailError, setEmailError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([apiFetch<ProformaRow[]>("/proformas"), apiFetch<InvoiceRow[]>("/invoices")])
      .then(([p, i]) => {
        setProformas(p);
        setInvoices(i);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load invoices.");
      });
  }, [router]);

  const pending = proformas?.filter((p) => p.status === "GENERATED" || p.status === "CONFIRMED") ?? [];
  const invoiceFilter = useDataTableFilter();

  async function handleSendEmail(id: string) {
    setEmailError(null);
    setSendingId(id);
    try {
      await apiFetch(`/proformas/${id}/send-email`, { method: "POST" });
      setSentIds((prev) => new Set(prev).add(id));
    } catch (err) {
      setEmailError(err instanceof ApiError ? err.message : "Could not send the email.");
    } finally {
      setSendingId(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">Invoice Management</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Proforma invoices awaiting confirmation, and every final invoice issued.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <PrintButton />
          <Link
            href="/invoices/proforma/new"
            className="flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800"
          >
            <Plus className="h-4 w-4" />
            Generate proforma
          </Link>
        </div>
      </header>

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}
      {emailError && <p className="mt-6 text-sm text-red-600">{emailError}</p>}

      <div className="mt-6">
        <Card title={`Proformas awaiting action (${pending.length})`}>
          {proformas === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
          ) : (
            <DataTable
              rows={pending}
              rowKey={(row) => row.id}
              empty="Nothing awaiting confirmation or conversion."
              columns={[
                {
                  label: "Proforma #",
                  render: (r) => (
                    <Link href={`/invoices/proforma/${r.id}`} className="font-medium text-zinc-900 hover:underline">
                      {r.proformaNumber}
                    </Link>
                  ),
                },
                { label: "School", render: (r) => r.schoolName },
                { label: "Period", render: (r) => r.billingPeriod },
                { label: "Status", render: (r) => <StatusBadge status={r.status} /> },
                { label: "Estimated total", render: (r) => formatCurrency(r.estimatedTotal), align: "right" },
                {
                  label: "Email",
                  align: "right",
                  render: (r) =>
                    r.status === "GENERATED" ? (
                      <button
                        type="button"
                        onClick={() => handleSendEmail(r.id)}
                        disabled={sendingId === r.id}
                        title="Send proforma by email"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-emerald-600 hover:bg-emerald-50 disabled:opacity-50"
                      >
                        {sentIds.has(r.id) ? (
                          <Check className="h-4 w-4" />
                        ) : (
                          <Mail className="h-4 w-4" />
                        )}
                      </button>
                    ) : (
                      "—"
                    ),
                },
              ]}
            />
          )}
        </Card>
      </div>

      {invoices && (
        <div className="mt-6">
          <DataTableToolbar
            rows={invoices}
            filter={invoiceFilter}
            columns={[
              { label: "Invoice #", render: (r) => r.invoiceNumber ?? "—" },
              { label: "School", render: (r) => r.schoolName },
              { label: "Period", render: (r) => r.billingPeriod },
              { label: "Status", render: (r) => r.status },
              { label: "Due", render: (r) => formatDate(r.dueDate) },
            ]}
          />
        </div>
      )}

      <div className="mt-6">
        <Card title={invoices ? `All invoices (${invoices.length})` : "All invoices"}>
          {invoices === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
          ) : (
            <DataTable
              rows={invoices}
              rowKey={(row) => row.id}
              empty="No invoices issued yet."
              filter={invoiceFilter}
              columns={[
                {
                  label: "Invoice #",
                  render: (r) => (
                    <Link href={`/invoices/${r.id}`} className="font-medium text-zinc-900 hover:underline">
                      {r.invoiceNumber ?? "—"}
                    </Link>
                  ),
                },
                { label: "School", render: (r) => r.schoolName },
                { label: "Period", render: (r) => r.billingPeriod },
                { label: "Status", render: (r) => <StatusBadge status={r.status} /> },
                { label: "Due", render: (r) => formatDate(r.dueDate) },
                { label: "Balance", render: (r) => formatCurrency(r.balanceDue), align: "right" },
              ]}
            />
          )}
        </Card>
        {invoices && <DataTablePagination filter={invoiceFilter} />}
      </div>
    </div>
  );
}
