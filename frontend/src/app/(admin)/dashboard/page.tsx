"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { IndianRupee, Wallet, AlertTriangle } from "lucide-react";
import { apiFetch, ApiError, getStoredUser } from "@/lib/api";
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
  invoiceCount: number;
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

function BillingTrend({ trend }: { trend: TrendPoint[] }) {
  const [pinned, setPinned] = useState<TrendPoint | null>(null);
  const [preview, setPreview] = useState<TrendPoint | null>(null);
  const [grown, setGrown] = useState(false);
  const chartRef = useRef<HTMLDivElement | null>(null);
  const active = preview ?? pinned ?? trend[trend.length - 1];

  const replayGrow = () => {
    setGrown(false);
    requestAnimationFrame(() => requestAnimationFrame(() => setGrown(true)));
  };

  // Re-run on data changes (fresh fetch) and also whenever the chart scrolls back
  // into view or the tab regains focus — handles client-side navigation back to
  // this page without a full remount (so the grow-in animation replays each time).
  useEffect(() => {
    replayGrow();
  }, [trend]);

  useEffect(() => {
    const el = chartRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) replayGrow();
      },
      { threshold: 0.2 },
    );
    observer.observe(el);
    const onFocus = () => replayGrow();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      observer.disconnect();
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, []);

  if (!active) return <p className="text-sm text-zinc-500">No billing data available.</p>;

  const peak = Math.max(1, ...trend.map((point) => Math.max(point.billed, point.collected)));
  const unit = Math.max(1, 10 ** Math.floor(Math.log10(peak / 4)));
  const step = Math.ceil(peak / (4 * unit)) * unit;
  const axis = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    notation: "compact",
    maximumSignificantDigits: 3,
  });
  const month = (period: string) => new Date(period + "-01T00:00:00");

  return (
    <div ref={chartRef}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums">
        <strong>{month(active.period).toLocaleDateString("en-IN", { month: "short", year: "numeric" })}</strong>
        <span className="flex items-center gap-1">
          <span className="size-2 rounded-full bg-zinc-400" />
          Billed <strong>{formatCurrency(active.billed)}</strong>
        </span>
        <span className="flex items-center gap-1">
          <span className="size-2 rounded-full bg-emerald-400" />
          Collected <strong className="text-emerald-700">{formatCurrency(active.collected)}</strong>
        </span>
        <span>Invoices <strong>{active.invoiceCount}</strong></span>
      </div>
      <div className="mt-5 mb-7 grid grid-cols-[auto_1fr] gap-x-2 text-[11px] text-zinc-500">
        <div className="flex h-40 flex-col justify-between text-right leading-none">
          {[4, 3, 2, 1, 0].map((tick) => (
            <span key={tick} className="flex h-0 items-center justify-end">{axis.format(tick * step)}</span>
          ))}
        </div>
        <div className="relative flex h-40 border-b border-l border-zinc-300">
          {[1, 2, 3, 4].map((tick) => (
            <div key={tick} className="absolute inset-x-0 border-t border-zinc-100" style={{ bottom: `${tick * 25}%` }} />
          ))}
          {trend.map((point) => (
            <button
              key={point.period}
              type="button"
              aria-label={`${point.period}, ${point.invoiceCount} invoices, billed ${formatCurrency(point.billed)}, collected ${formatCurrency(point.collected)}`}
              aria-pressed={pinned === point}
              onMouseEnter={() => setPreview(point)}
              onMouseLeave={() => setPreview(null)}
              onFocus={() => setPreview(point)}
              onBlur={() => setPreview(null)}
              onClick={() => setPinned(pinned === point ? null : point)}
              className={`relative flex min-w-0 flex-1 cursor-pointer items-end justify-center gap-0.5 sm:gap-1 ${active === point ? "bg-zinc-100/70" : ""}`}
            >
              <span
                className="w-[38%] rounded-t bg-zinc-300 transition-[height] duration-700 ease-out"
                style={{ height: grown ? `${(point.billed / (4 * step)) * 100}%` : "0%" }}
              />
              <span
                className="w-[38%] rounded-t bg-emerald-400 transition-[height] duration-700 ease-out"
                style={{ height: grown ? `${(point.collected / (4 * step)) * 100}%` : "0%", transitionDelay: "80ms" }}
              />
              <span className={`absolute inset-x-0 top-full mt-1 text-center ${active === point ? "font-semibold text-zinc-900" : ""}`}>
                {month(point.period).toLocaleDateString("en-US", { month: "short" })}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const currentUser = getStoredUser();
  const isSuperAdmin = currentUser?.role === "SUPER_ADMIN";
  const canSeeBilling = isSuperAdmin || (currentUser?.pagePermissions ?? []).includes("billing-payments");
  const hasFeature = (key: string) => isSuperAdmin || (currentUser?.featurePermissions ?? []).includes(key);
  const canSeeInvoices = canSeeBilling && hasFeature("route-invoices");
  const canSeePayments = canSeeBilling && hasFeature("route-payments");
  const canSeeVerification = canSeeBilling && hasFeature("route-payment-verification");
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const paymentsFilter = useDataTableFilter();
  const overdueFilter = useDataTableFilter();

  useEffect(() => {
    if (!canSeeBilling) {
      setLoading(false);
      return;
    }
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
  }, [router, canSeeBilling]);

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

  if (!canSeeBilling) {
    return <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8"><h1 className="text-2xl font-semibold text-zinc-900">Dashboard</h1><p className="mt-2 text-sm text-zinc-500">Billing and invoice dashboard sections are unavailable because Billing &amp; Payments is not assigned.</p></div>;
  }

  if (!data) return null;

  const visibleStatusBreakdown = canSeePayments
    ? data.statusBreakdown
    : data.statusBreakdown.filter((row) => !["PAID", "PARTIALLY_PAID", "PARTIALLY PAID"].includes(row.status.toUpperCase()));
  const visibleTrend = canSeePayments
    ? data.trend
    : data.trend.map((point) => ({ ...point, collected: 0 }));

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <header>
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-zinc-400">
          <span>Overview</span>
          <span aria-hidden>→</span>
          <span className="font-medium text-zinc-600">Dashboard</span>
        </nav>
        <h1 className="mt-2 text-2xl font-semibold text-zinc-900">Billing overview</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Billing period <span className="font-medium text-zinc-700">{data.period}</span>
        </p>
      </header>

      <section className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        {canSeeInvoices && <KpiCard label="Billed this period" value={formatCurrency(data.totals.billed)} icon={IndianRupee} href="/invoices" />}
        {canSeePayments && <KpiCard
          label="Collected this period"
          value={formatCurrency(data.totals.collected)}
          tone="ok"
          icon={Wallet}
          href="/payments/submissions"
        />}
        {canSeeInvoices && <KpiCard
          label="Outstanding"
          value={formatCurrency(data.totals.outstanding)}
          tone="warn"
          icon={AlertTriangle}
          href="/invoices?status=OVERDUE"
        />}
      </section>

      <section className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {canSeeInvoices && <Card title="Invoice status breakdown">
          <DataTable
            rows={visibleStatusBreakdown}
            searchable={false}
            rowKey={(row) => row.status}
            empty="No invoices for this period yet."
            columns={[
              {
                label: "Status",
                render: (r) => (
                  <Link href={`/invoices?status=${r.status}`} className="hover:underline">
                    <StatusBadge status={r.status} />
                  </Link>
                ),
              },
              { label: "Invoices", render: (r) => r.count, align: "center" },
              { label: "Amount", render: (r) => formatCurrency(r.totalAmount), align: "right" },
            ]}
          />
        </Card>}

        {(canSeeInvoices || canSeePayments) && <Card title="Billed vs. collected, last 6 periods">
          <BillingTrend trend={visibleTrend} />
        </Card>}
      </section>

      <section className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {canSeeVerification && <div>
          <DataTableToolbar
            rows={data.paymentsAwaitingVerification}
            filter={paymentsFilter}
            dateFilter={false}
            columns={[
              { label: "Customer", render: (r) => r.school },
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
                { label: "Customer", render: (r) => r.school },
                { label: "Invoice", render: (r) => r.invoiceNumber },
                { label: "Ref", render: (r) => r.transactionRef },
                { label: "Amount", render: (r) => formatCurrency(r.amountSubmitted), align: "right" },
              ]}
            />
          </Card>
          <DataTablePagination filter={paymentsFilter} />
        </div>}

        {canSeeInvoices && <div>
          <DataTableToolbar
            rows={data.overdueInvoices}
            filter={overdueFilter}
            columns={[
              { label: "Customer", render: (r) => r.school },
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
                { label: "Customer", render: (r) => r.school },
                { label: "Invoice", render: (r) => r.invoiceNumber ?? "—" },
                { label: "Due", render: (r) => formatDate(r.dueDate) },
                { label: "Balance", render: (r) => formatCurrency(r.balanceDue), align: "right" },
              ]}
            />
          </Card>
          <DataTablePagination filter={overdueFilter} />
        </div>}
      </section>
    </div>
  );
}
