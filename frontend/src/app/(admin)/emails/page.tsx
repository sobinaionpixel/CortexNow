"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

interface EmailLogRow {
  id: string;
  type: string;
  schoolName: string;
  customerName?: string;
  toEmail: string;
  subject: string;
  status: "QUEUED" | "SENT" | "FAILED" | "BOUNCED";
  attempts: number;
  errorMessage: string | null;
  sentAt: string | null;
  createdAt: string;
}

const STATUSES = ["QUEUED", "SENT", "FAILED", "BOUNCED"];

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export default function EmailLogsPage() {
  const router = useRouter();
  const [logs, setLogs] = useState<EmailLogRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const filter = useDataTableFilter();

  useEffect(() => {
    const qs = status ? `?status=${status}` : "";
    apiFetch<EmailLogRow[]>(`/email-logs${qs}`)
      .then(setLogs)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load email logs.");
      });
  }, [router, status]);

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">Email Logs</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Every proforma, invoice, receipt and reminder email sent, with delivery status.
          </p>
        </div>
        <Link
          href="/emails/reminders"
          className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100"
        >
          Notifications & reminders
        </Link>
      </header>

      <div className="mt-6 flex flex-wrap items-start gap-3">
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700"
        >
          <option value="">All statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        {logs && (
          <DataTableToolbar
            rows={logs}
            filter={filter}
            columns={[
              { label: "When", render: (r) => formatDateTime(r.createdAt) },
              { label: "Type", render: (r) => r.type },
              { label: "School", render: (r) => r.schoolName },
              { label: "To", render: (r) => r.toEmail },
              { label: "Subject", render: (r) => r.subject },
              { label: "Status", render: (r) => r.status },
            ]}
          />
        )}
      </div>

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      <div className="mt-6">
        <Card title={logs ? (logs.length >= 200 ? "Latest 200 emails (search covers these)" : `${logs.length} emails`) : "Email log"}>
          {logs === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
          ) : (
            <DataTable
              rows={logs}
              rowKey={(row) => row.id}
              empty="No emails have been sent yet."
              filter={filter}
              columns={[
                { label: "When", render: (r) => formatDateTime(r.createdAt) },
                { label: "Type", render: (r) => r.type },
                { label: "Customer", render: (r) => r.customerName ?? r.schoolName },
                { label: "To", render: (r) => r.toEmail },
                { label: "Subject", render: (r) => <span className="text-zinc-600">{r.subject}</span> },
                { label: "Status", render: (r) => <StatusBadge status={r.status} /> },
                { label: "Attempts", render: (r) => r.attempts, align: "right" },
                {
                  label: "Error",
                  render: (r) =>
                    r.errorMessage ? (
                      <span className="text-xs text-red-600">{r.errorMessage}</span>
                    ) : (
                      <span className="text-zinc-400">—</span>
                    ),
                },
              ]}
            />
          )}
        </Card>
        {logs && <DataTablePagination filter={filter} />}
      </div>
    </div>
  );
}
