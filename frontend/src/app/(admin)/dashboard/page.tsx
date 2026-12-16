"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { IndianRupee, Wallet, AlertTriangle } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { KpiCard } from "@/components/ui/KpiCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

interface StatusBreakdown {
  status: string;
  count: number;
  totalAmount: number;
}

interface PaymentRow {
  id: string;
  school: string;
  invoiceNumber: string;
  amountSubmitted: number;
  transactionRef: string;
  status: string;
  submittedAt: string;
}

interface OverdueRow {
  id: string;
  school: string;
  invoiceNumber: string | null;
  dueDate: string;
  totalAmount: number;
  balanceDue: number;
}

interface TrendPoint {
  period: string;
  billed: number;
  collected: number;
}

interface DashboardSummary {
  period: string;
  totals: { billed: number; collected: number; outstanding: number; invoiceCount: number };
  statusBreakdown: StatusBreakdown[];
  paymentsAwaitingVerification: PaymentRow[];
  overdueInvoices: OverdueRow[];
  trend: TrendPoint[];
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(
    new Date(value),
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const paymentsFilter = useDataTableFilter();
  const overdueFilter = useDataTableFilter();

  useEffect(() => {
    apiFetch<DashboardSummary>("/dashboard/summary")
      .then(setData)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load the dashboard.");
      })
      .finally(() => setLoading(false));
  }, [router]);

  if (loading) {
    return <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Loading…</div>;
  }

  if (error) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <p className="text-sm text-red-600">{error}</p>
      </div>
    );
  }

  if (!data) return null;

  const maxTrend = Math.max(1, ...data.trend.map((t) => Math.max(t.billed, t.collected)));

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <header>
        <h1 className="text-2xl font-semibold text-zinc-900">Billing overview</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Billing period <span className="font-medium text-zinc-700">{data.period}</span>
        </p>
      </header>

      <section className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KpiCard label="Billed this period" value={formatCurrency(data.totals.billed)} icon={IndianRupee} />
        <KpiCard
          label="Collected this period"
          value={formatCurrency(data.totals.collected)}
          tone="ok"
          icon={Wallet}
        />
        <KpiCard
          label="Outstanding"
          value={formatCurrency(data.totals.outstanding)}
          tone="warn"
          icon={AlertTriangle}
        />
      </section>

      <section className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Invoice status breakdown">
          <DataTable
            rows={data.statusBreakdown}
            rowKey={(row) => row.status}
            empty="No invoices for this period yet."
            columns={[
              { label: "Status", render: (r) => <StatusBadge status={r.status} /> },
              { label: "Invoices", render: (r) => r.count },
              { label: "Amount", render: (r) => formatCurrency(r.totalAmount), align: "right" },
            ]}
          />
        </Card>

        <Card title="Billed vs. collected, last 6 periods">
          <div className="flex h-40 items-end gap-3">
            {data.trend.map((point) => (
              <div key={point.period} className="flex flex-1 flex-col items-center gap-1">
                <div className="flex h-32 w-full items-end gap-1">
                  <div
                    className="flex-1 rounded-t bg-zinc-300"
                    style={{ height: `${(point.billed / maxTrend) * 100}%` }}
                    title={`Billed ${formatCurrency(point.billed)}`}
                  />
                  <div
                    className="flex-1 rounded-t bg-emerald-400"
                    style={{ height: `${(point.collected / maxTrend) * 100}%` }}
                    title={`Collected ${formatCurrency(point.collected)}`}
                  />
                </div>
                <span className="text-xs text-zinc-500">{point.period.slice(5)}</span>
              </div>
            ))}
          </div>
          <div className="mt-3 flex gap-4 text-xs text-zinc-500">
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-full bg-zinc-300" /> Billed
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" /> Collected
            </span>
          </div>
        </Card>
      </section>

      <section className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div>
          <DataTableToolbar
            rows={data.paymentsAwaitingVerification}
            filter={paymentsFilter}
            dateFilter={false}
            columns={[
              { label: "School", render: (r) => r.school },
              { label: "Invoice", render: (r) => r.invoiceNumber },
              { label: "Ref", render: (r) => r.transactionRef },
            ]}
          />
          <Card title={`Payments awaiting verification (${data.paymentsAwaitingVerification.length})`}>
            <DataTable
              rows={data.paymentsAwaitingVerification}
              rowKey={(row) => row.id}
              empty="Nothing waiting on bank-credit verification."
              filter={paymentsFilter}
              columns={[
                { label: "School", render: (r) => r.school },
                { label: "Invoice", render: (r) => r.invoiceNumber },
                { label: "Ref", render: (r) => r.transactionRef },
                { label: "Amount", render: (r) => formatCurrency(r.amountSubmitted), align: "right" },
              ]}
            />
          </Card>
          <DataTablePagination filter={paymentsFilter} />
        </div>

        <div>
          <DataTableToolbar
            rows={data.overdueInvoices}
            filter={overdueFilter}
            columns={[
              { label: "School", render: (r) => r.school },
              { label: "Invoice", render: (r) => r.invoiceNumber ?? "—" },
              { label: "Due", render: (r) => formatDate(r.dueDate) },
            ]}
          />
          <Card title={`Overdue invoices (${data.overdueInvoices.length})`}>
            <DataTable
              rows={data.overdueInvoices}
              rowKey={(row) => row.id}
              empty="No overdue invoices."
              filter={overdueFilter}
              columns={[
                { label: "School", render: (r) => r.school },
                { label: "Invoice", render: (r) => r.invoiceNumber ?? "—" },
                { label: "Due", render: (r) => formatDate(r.dueDate) },
                { label: "Balance", render: (r) => formatCurrency(r.balanceDue), align: "right" },
              ]}
            />
          </Card>
          <DataTablePagination filter={overdueFilter} />
        </div>
      </section>
    </div>
  );
}
