"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { PrintButton } from "@/components/ui/PrintButton";

type Row = Record<string, unknown>;

interface SchoolOption {
  id: string;
  name: string;
}

function formatCurrency(amount: unknown) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number(amount) || 0);
}

function formatDate(value: unknown) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(
    new Date(value as string),
  );
}

interface ReportDef {
  key: string;
  label: string;
  endpoint: string;
  columns: DataTableColumn<Row>[];
}

const REPORTS: ReportDef[] = [
  {
    key: "school-billing",
    label: "Customer billing",
    endpoint: "/reports/school-billing",
    columns: [
      { label: "Customer", render: (r) => String(r.schoolName) },
      { label: "Invoices", render: (r) => String(r.invoiceCount), align: "right" },
      { label: "Total billed", render: (r) => formatCurrency(r.totalAmount), align: "right" },
    ],
  },
  {
    key: "collection",
    label: "Collection",
    endpoint: "/reports/collection",
    columns: [
      { label: "Customer", render: (r) => String(r.schoolName) },
      { label: "Payments", render: (r) => String(r.paymentCount), align: "right" },
      { label: "Amount collected", render: (r) => formatCurrency(r.amountCollected), align: "right" },
    ],
  },
  {
    key: "pending",
    label: "Pending invoices",
    endpoint: "/reports/pending",
    columns: [
      { label: "Invoice", render: (r) => String(r.invoiceNumber) },
      { label: "Customer", render: (r) => String(r.schoolName) },
      { label: "Status", render: (r) => <StatusBadge status={String(r.status)} /> },
      { label: "Due date", render: (r) => formatDate(r.dueDate) },
      { label: "Total", render: (r) => formatCurrency(r.totalAmount), align: "right" },
      { label: "Balance due", render: (r) => formatCurrency(r.balanceDue), align: "right" },
    ],
  },
  {
    key: "overdue",
    label: "Overdue invoices",
    endpoint: "/reports/overdue",
    columns: [
      { label: "Invoice", render: (r) => String(r.invoiceNumber) },
      { label: "Customer", render: (r) => String(r.schoolName) },
      { label: "Due date", render: (r) => formatDate(r.dueDate) },
      { label: "Days overdue", render: (r) => String(r.daysOverdue), align: "right" },
      { label: "Balance due", render: (r) => formatCurrency(r.balanceDue), align: "right" },
    ],
  },
  {
    key: "student-count",
    label: "User count changes",
    endpoint: "/reports/student-count",
    columns: [
      { label: "Customer", render: (r) => String(r.schoolName) },
      { label: "Previous → New", render: (r) => `${r.previousCount} → ${r.newCount}` },
      { label: "Status", render: (r) => <StatusBadge status={String(r.status)} /> },
      { label: "Changed by", render: (r) => String(r.changedBy) },
      { label: "Decided by", render: (r) => (r.decidedBy ? String(r.decidedBy) : "—") },
      { label: "When", render: (r) => formatDate(r.createdAt) },
    ],
  },
  {
    key: "discount",
    label: "Discounts approved",
    endpoint: "/reports/discount",
    columns: [
      { label: "Customer", render: (r) => String(r.schoolName) },
      { label: "Proforma", render: (r) => String(r.proformaNumber) },
      { label: "Type", render: (r) => String(r.discountType) },
      { label: "Value", render: (r) => String(r.value), align: "right" },
      { label: "Amount", render: (r) => formatCurrency(r.computedAmount), align: "right" },
      { label: "Requested by", render: (r) => String(r.requestedBy) },
      { label: "When", render: (r) => formatDate(r.createdAt) },
    ],
  },
  {
    key: "subscription",
    label: "Subscriptions",
    endpoint: "/reports/subscription",
    columns: [
      { label: "Customer", render: (r) => String(r.schoolName) },
      { label: "Plan", render: (r) => String(r.planName) },
      { label: "Status", render: (r) => <StatusBadge status={String(r.status)} /> },
      { label: "Agreed count", render: (r) => String(r.agreedStudentCount), align: "right" },
      { label: "Current count", render: (r) => String(r.currentStudentCount), align: "right" },
      { label: "Agreement start", render: (r) => formatDate(r.agreementStart) },
      { label: "Agreement end", render: (r) => formatDate(r.agreementEnd) },
    ],
  },
  {
    key: "tax",
    label: "Tax summary",
    endpoint: "/reports/tax",
    columns: [
      { label: "Invoice", render: (r) => String(r.invoiceNumber) },
      { label: "Customer", render: (r) => String(r.schoolName) },
      { label: "Taxable amount", render: (r) => formatCurrency(r.taxableAmount), align: "right" },
      { label: "CGST", render: (r) => formatCurrency(r.cgstAmount), align: "right" },
      { label: "SGST", render: (r) => formatCurrency(r.sgstAmount), align: "right" },
      { label: "IGST", render: (r) => formatCurrency(r.igstAmount), align: "right" },
      { label: "Total", render: (r) => formatCurrency(r.totalAmount), align: "right" },
    ],
  },
  {
    key: "payment",
    label: "Payments",
    endpoint: "/reports/payment",
    columns: [
      { label: "Customer", render: (r) => String(r.schoolName) },
      { label: "Invoice", render: (r) => String(r.invoiceNumber) },
      { label: "Mode", render: (r) => String(r.paymentMode) },
      { label: "Reference", render: (r) => String(r.transactionRef ?? "—") },
      { label: "Status", render: (r) => <StatusBadge status={String(r.status)} /> },
      { label: "Amount", render: (r) => formatCurrency(r.amount), align: "right" },
      { label: "Date", render: (r) => formatDate(r.paymentDate) },
    ],
  },
];

function toCsv(columns: DataTableColumn<Row>[], rows: Row[]) {
  const headers = columns.filter((c) => c.label).map((c) => c.label);
  const lines = [headers.join(",")];
  for (const row of rows) {
    const cells = columns
      .filter((c) => c.label)
      .map((c) => {
        const node = c.render(row);
        const text = typeof node === "string" || typeof node === "number" ? String(node) : "";
        return `"${text.replace(/"/g, '""')}"`;
      });
    lines.push(cells.join(","));
  }
  return lines.join("\n");
}

export default function ReportsPage() {
  const router = useRouter();
  const [reportKey, setReportKey] = useState(REPORTS[0].key);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [tenantId, setTenantId] = useState("");
  const [schools, setSchools] = useState<SchoolOption[]>([]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canExport = true;
  const canPrint = true;

  const report = useMemo(() => REPORTS.find((r) => r.key === reportKey)!, [reportKey]);

  useEffect(() => {
    apiFetch<SchoolOption[]>("/schools").then(setSchools).catch(() => {});
  }, []);

  useEffect(() => {
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (tenantId) params.set("tenantId", tenantId);
    const qs = params.toString();
    setRows(null);
    apiFetch<Row[]>(`${report.endpoint}${qs ? `?${qs}` : ""}`)
      .then(setRows)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load this report.");
      });
  }, [router, report, from, to, tenantId]);

  function exportCsv() {
    if (!rows) return;
    const csv = toCsv(report.columns, rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${report.key.replace(/^student-/, "user-")}-report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">Reports & Analytics</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Billing, collections and outstanding balances across all customers and periods.
          </p>
        </div>
        {canPrint && <PrintButton />}
      </header>

      <div className="mt-6 flex flex-wrap items-end gap-3 print:hidden">
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-500">Report</label>
          <select
            value={reportKey}
            onChange={(e) => setReportKey(e.target.value)}
            className="rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700"
          >
            {REPORTS.map((r) => (
              <option key={r.key} value={r.key}>
                {r.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-500">From</label>
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-500">To</label>
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-500">Customer</label>
          <select
            value={tenantId}
            onChange={(e) => setTenantId(e.target.value)}
            className="rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700"
          >
            <option value="">All customers</option>
            {schools.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        {canExport && (
          <button
            onClick={exportCsv}
            disabled={!rows || rows.length === 0}
            className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50"
          >
            Export CSV
          </button>
        )}
      </div>

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      <div className="mt-6">
        <Card title={rows ? `${report.label} — ${rows.length} rows` : report.label}>
          {rows === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
          ) : (
            <DataTable key={report.key} dateFilter={false} rows={rows} empty="No data for this report and filter selection." columns={report.columns} />
          )}
        </Card>
      </div>
    </div>
  );
}
