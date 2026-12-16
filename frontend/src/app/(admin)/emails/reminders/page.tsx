"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

interface OverdueRow {
  invoiceId: string;
  invoiceNumber: string;
  schoolName: string;
  customerName?: string;
  toEmail: string | null;
  dueDate: string | null;
  balanceDue: number;
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatDate(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(
    new Date(value),
  );
}

export default function RemindersPage() {
  const router = useRouter();
  const [rows, setRows] = useState<OverdueRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [result, setResult] = useState<Record<string, { status: string; errorMessage?: string | null }>>({});
  const filter = useDataTableFilter();

  const load = useCallback(() => {
    apiFetch<OverdueRow[]>("/email-logs/overdue-reminders")
      .then(setRows)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load overdue invoices.");
      });
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  async function sendReminder(invoiceId: string) {
    setSendingId(invoiceId);
    setError(null);
    try {
      const sent = await apiFetch<{ status: string; errorMessage?: string | null }>(
        `/email-logs/reminders/${invoiceId}`,
        { method: "POST", body: JSON.stringify({}) },
      );
      setResult((prev) => ({ ...prev, [invoiceId]: sent }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not send this reminder.");
    } finally {
      setSendingId(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <header>
        <h1 className="text-2xl font-semibold text-zinc-900">Notifications & Reminders</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Send payment reminder emails to customers with overdue, outstanding balances.
        </p>
      </header>

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      {rows && (
        <div className="mt-6">
          <DataTableToolbar
            rows={rows}
            filter={filter}
            columns={[
              { label: "Invoice", render: (r) => r.invoiceNumber },
              { label: "School", render: (r) => r.schoolName },
              { label: "Due date", render: (r) => formatDate(r.dueDate) },
            ]}
          />
        </div>
      )}

      <div className="mt-6">
        <Card title={rows ? `${rows.length} overdue invoices` : "Overdue invoices"}>
          {rows === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
          ) : (
            <DataTable
              rows={rows}
              rowKey={(row) => row.invoiceId}
              empty="No overdue invoices right now."
              filter={filter}
              columns={[
                { label: "Invoice", render: (r) => r.invoiceNumber },
                { label: "Customer", render: (r) => r.customerName ?? r.schoolName },
                { label: "Contact email", render: (r) => r.toEmail ?? <span className="text-red-600">No email on file</span> },
                { label: "Due date", render: (r) => formatDate(r.dueDate) },
                { label: "Balance due", render: (r) => formatCurrency(r.balanceDue), align: "right" },
                {
                  label: "",
                  render: (r) => {
                    const res = result[r.invoiceId];
                    if (res) {
                      return res.status === "SENT" ? (
                        <span className="text-xs font-medium text-emerald-600">Sent</span>
                      ) : (
                        <span className="text-xs font-medium text-red-600" title={res.errorMessage ?? undefined}>
                          Failed: {res.errorMessage ?? "Unknown error"}
                        </span>
                      );
                    }
                    return (
                      <button
                        disabled={sendingId === r.invoiceId || !r.toEmail}
                        onClick={() => sendReminder(r.invoiceId)}
                        className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50"
                      >
                        {sendingId === r.invoiceId ? "Sending…" : "Send reminder"}
                      </button>
                    );
                  },
                  align: "right",
                },
              ]}
            />
          )}
        </Card>
        {rows && <DataTablePagination filter={filter} />}
      </div>
    </div>
  );
}
