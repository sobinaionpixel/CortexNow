"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Bell, Check, Mail, Plus } from "lucide-react";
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
  issueDate: string | null;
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

export default function InvoiceManagementPageWrapper() {
  return (
    <Suspense fallback={<div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Loading…</div>}>
      <InvoiceManagementPage />
    </Suspense>
  );
}

function InvoiceManagementPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [proformas, setProformas] = useState<ProformaRow[] | null>(null);
  const [invoices, setInvoices] = useState<InvoiceRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [sentIds, setSentIds] = useState<Set<string>>(new Set());
  const [emailError, setEmailError] = useState<string | null>(null);
  const [invoiceSendingId, setInvoiceSendingId] = useState<string | null>(null);
  const [invoiceEmailError, setInvoiceEmailError] = useState<string | null>(null);
  const [reminderSendingId, setReminderSendingId] = useState<string | null>(null);
  const [reminderError, setReminderError] = useState<string | null>(null);
  const [invoicePrefix, setInvoicePrefix] = useState<string>("CN");
  const validStatuses = ["ALL", "ISSUED", "PARTIALLY_PAID", "PAID", "OVERDUE", "CANCELLED"];
  const initialStatus = searchParams.get("status")?.toUpperCase() ?? "ALL";
  const [statusFilter, setStatusFilter] = useState<string>(
    validStatuses.includes(initialStatus) ? initialStatus : "ALL"
  );
  // Arriving with a status filter (e.g. from the dashboard breakdown) always means "show me
  // invoices with this status" — so that deep link should land on the Invoices tab, not Proformas.
  const [tab, setTab] = useState<"PROFORMAS" | "INVOICES">(
    validStatuses.includes(initialStatus) && initialStatus !== "ALL" ? "INVOICES" : "PROFORMAS"
  );
  // Which status (if any) the page was redirected to from outside (e.g. the dashboard
  // breakdown). Only this drives reordering the chip row — clicking a chip afterward just
  // changes the filter and keeps the chips in their normal fixed order.
  const [redirectedStatus, setRedirectedStatus] = useState<string | null>(
    validStatuses.includes(initialStatus) && initialStatus !== "ALL" ? initialStatus : null
  );

  useEffect(() => {
    const param = searchParams.get("status")?.toUpperCase() ?? "ALL";
    if (validStatuses.includes(param) && param !== statusFilter) {
      setStatusFilter(param);
    }
    if (validStatuses.includes(param) && param !== "ALL") {
      setTab("INVOICES");
      setRedirectedStatus(param);
    }
  }, [searchParams]);

  useEffect(() => {
    Promise.all([
      apiFetch<ProformaRow[]>("/proformas"),
      apiFetch<InvoiceRow[]>("/invoices"),
      apiFetch<{ invoicePrefix: string }>("/settings"),
    ])
      .then(([p, i, s]) => {
        setProformas(p);
        setInvoices(i);
        if (s?.invoicePrefix) setInvoicePrefix(s.invoicePrefix);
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

  async function handleSendReminder(id: string) {
    setReminderError(null);
    setReminderSendingId(id);
    try {
      await apiFetch(`/invoices/${id}/send-reminder`, { method: "POST" });
    } catch (err) {
      setReminderError(err instanceof ApiError ? err.message : "Could not send the reminder.");
    } finally {
      setReminderSendingId(null);
    }
  }

  async function handleSendInvoiceEmail(id: string) {
    setInvoiceEmailError(null);
    setInvoiceSendingId(id);
    try {
      await apiFetch(`/invoices/${id}/send-email`, { method: "POST" });
      setInvoices((prev: InvoiceRow[] | null) => prev?.map((r) => r.id === id ? { ...r, emailSent: true } : r) ?? prev);
    } catch (err) {
      setInvoiceEmailError(err instanceof ApiError ? err.message : "Could not send the email.");
    } finally {
      setInvoiceSendingId(null);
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
          <p className="mt-1 text-xs text-zinc-400">
            Invoice prefix: <span className="font-semibold text-zinc-600">{invoicePrefix}</span>
            &ensp;·&ensp;New invoices will be numbered <span className="font-semibold text-zinc-600">{invoicePrefix}-YYYY-MM-NNNN</span>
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
      {invoiceEmailError && <p className="mt-6 text-sm text-red-600">{invoiceEmailError}</p>}
      {reminderError && <p className="mt-6 text-sm text-red-600">{reminderError}</p>}

      <div className="mt-6 flex gap-2 border-b border-zinc-200">
        {([
          { key: "PROFORMAS", label: `Proformas awaiting action (${pending.length})` },
          { key: "INVOICES", label: `All invoices (${invoices?.length ?? 0})` },
        ] as const).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
              tab === t.key ? "border-zinc-900 text-zinc-900" : "border-transparent text-zinc-500 hover:text-zinc-700"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "PROFORMAS" && (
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
                { label: "Customer", render: (r) => r.schoolName },
                { label: "Period", render: (r) => r.billingPeriod, align: "center" },
                { label: "Status", render: (r) => <StatusBadge status={r.status} />, align: "center" },
                { label: "Estimated total", render: (r) => formatCurrency(r.estimatedTotal), align: "right" },
                {
                  label: "Email",
                  align: "center",
                  render: (r) =>
                    r.status === "GENERATED" ? (
                      <button
                        type="button"
                        onClick={() => handleSendEmail(r.id)}
                        disabled={sendingId === r.id}
                        title="Send proforma by email"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-emerald-600 hover:bg-emerald-50 disabled:opacity-50"
                      >
                        {sentIds.has(r.id) ? <Check className="h-4 w-4" /> : <Mail className="h-4 w-4" />}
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
      )}

      {tab === "INVOICES" && (
      <>
      {invoices && (
        <div className="mt-6">
          <DataTableToolbar
            rows={invoices}
            filter={invoiceFilter}
            columns={[
              { label: "Invoice #", render: (r) => r.invoiceNumber ?? "—" },
              { label: "Customer", render: (r) => r.schoolName },
              { label: "Period", render: (r) => r.billingPeriod, align: "center" },
              { label: "Status", render: (r) => r.status, align: "center" },
              { label: "Generation date", render: (r) => formatDate(r.issueDate), align: "center" },
              { label: "Due", render: (r) => formatDate(r.dueDate), align: "center" },
            ]}
          />
        </div>
      )}

      <div className="mt-6">
        {invoices && (
          <div className="mb-3 flex flex-wrap gap-2">
            {(() => {
              const order = ["ALL", "ISSUED", "PARTIALLY_PAID", "PAID", "OVERDUE", "CANCELLED"] as const;
              // Only a redirect from outside (e.g. the dashboard breakdown) brings its status to
              // the front. Clicking a chip in-page just changes the filter and leaves the chip
              // row in its normal fixed order.
              return redirectedStatus ? [redirectedStatus, ...order.filter((s) => s !== redirectedStatus)] : order;
            })().map((s) => {
              const label = s === "ALL" ? "All" : s === "PARTIALLY_PAID" ? "Partially paid" : s.charAt(0) + s.slice(1).toLowerCase();
              const count = s === "ALL" ? invoices.length : invoices.filter((r) => r.status === s).length;
              const active = statusFilter === s;
              return (
                <button
                  key={s}
                  onClick={() => { setStatusFilter(s); invoiceFilter.setPage(0); setRedirectedStatus(null); }}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${active ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-400"}`}
                >
                  {label} <span className={active ? "text-zinc-300" : "text-zinc-400"}>({count})</span>
                </button>
              );
            })}
          </div>
        )}
        <Card title={`All invoices (${statusFilter === "ALL" ? (invoices?.length ?? 0) : (invoices?.filter((r) => r.status === statusFilter).length ?? 0)})`}>
          {invoices === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
          ) : (
            <DataTable
              rows={statusFilter === "ALL" ? invoices : invoices.filter((r) => r.status === statusFilter)}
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
                { label: "Customer", render: (r) => r.schoolName },
                { label: "Period", render: (r) => r.billingPeriod, align: "center" },
                { label: "Status", render: (r) => <StatusBadge status={r.status} />, align: "center" },
                { label: "Generation date", render: (r) => formatDate(r.issueDate), align: "center" },
                { label: "Due", render: (r) => formatDate(r.dueDate), align: "center" },
                { label: "Balance", render: (r) => formatCurrency(r.balanceDue), align: "right" },
                {
                  label: "Remind",
                  align: "right",
                  render: (r) =>
                    r.status === "PARTIALLY_PAID" || r.status === "OVERDUE" ? (
                      <button
                        type="button"
                        onClick={() => handleSendReminder(r.id)}
                        disabled={reminderSendingId === r.id}
                        title="Send balance-due reminder to customer"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-amber-500 hover:bg-amber-50 disabled:opacity-50"
                      >
                        <Bell className="h-4 w-4" />
                      </button>
                    ) : (
                      <span className="text-zinc-300">—</span>
                    ),
                },
                {
                  label: "Email",
                  align: "right",
                  render: (r) =>
                    r.status !== "CANCELLED" ? (
                      <button
                        type="button"
                        onClick={() => handleSendInvoiceEmail(r.id)}
                        disabled={invoiceSendingId === r.id}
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
        {invoices && <DataTablePagination filter={invoiceFilter} />}
      </div>
      </>
      )}
    </div>
  );
}
