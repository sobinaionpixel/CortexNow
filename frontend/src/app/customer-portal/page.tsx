"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { getStoredUser, getToken, clearSession, apiFetch, ApiError } from "@/lib/api";

interface PortalInvoice {
  id: string;
  invoiceNumber: string | null;
  billingPeriod: string;
  status: string;
  totalAmount: number;
  balanceDue: number;
  dueDate: string | null;
}

function rupees(value: number) {
  return `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** The stored status, except a still-unpaid invoice past its due date always reads as Overdue —
 * even if the backend's daily job hasn't flipped the row's status to OVERDUE yet. */
function effectiveStatus(inv: PortalInvoice): string {
  if (inv.balanceDue > 0 && inv.dueDate && inv.dueDate.slice(0, 10) < new Date().toISOString().slice(0, 10)) {
    return "OVERDUE";
  }
  return inv.status;
}

function formatDate(value: string | null) {
  if (!value) return "-";
  return new Date(value).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

const STATUS_STYLE: Record<string, string> = {
  PAID: "bg-emerald-50 text-emerald-700",
  PARTIALLY_PAID: "bg-amber-50 text-amber-700",
  OVERDUE: "bg-red-50 text-red-700",
  ISSUED: "bg-amber-50 text-amber-700",
  CANCELLED: "bg-zinc-100 text-zinc-500",
};

const STATUS_DOT: Record<string, string> = {
  PAID: "bg-emerald-500",
  PARTIALLY_PAID: "bg-amber-500",
  OVERDUE: "bg-red-500",
  ISSUED: "bg-amber-500",
  CANCELLED: "bg-zinc-400",
};

type FilterTab = "ALL" | "DUE" | "PAID";

const PAGE_SIZE = 10;

export default function CustomerPortalPage() {
  const router = useRouter();
  const [invoices, setInvoices] = useState<PortalInvoice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<FilterTab>("ALL");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);
  const [customerName, setCustomerName] = useState<string | null>(null);

  useEffect(() => {
    const user = getStoredUser();
    if (!getToken() || !user || user.role !== "CUSTOMER") {
      router.replace(`/login?returnTo=${encodeURIComponent("/customer-portal")}`);
      return;
    }
    setCustomerName(user.name ?? null);
    apiFetch<PortalInvoice[]>("/customer-portal/invoices")
      .then(setInvoices)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load your invoices."));
  }, [router]);

  useEffect(() => {
    setPage(1);
  }, [query, tab, fromDate, toDate]);

  function signOut() {
    clearSession();
    router.replace("/login");
  }

  const filtered = useMemo(() => {
    if (!invoices) return [];
    const q = query.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (tab === "DUE" && inv.balanceDue <= 0) return false;
      if (tab === "PAID" && inv.balanceDue > 0) return false;
      if (q && !(inv.invoiceNumber ?? "").toLowerCase().includes(q)) return false;
      if (fromDate && (!inv.dueDate || inv.dueDate.slice(0, 10) < fromDate)) return false;
      if (toDate && (!inv.dueDate || inv.dueDate.slice(0, 10) > toDate)) return false;
      return true;
    });
  }, [invoices, query, tab, fromDate, toDate]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageInvoices = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const balanceDue = invoices?.reduce((sum, inv) => sum + inv.balanceDue, 0) ?? 0;
  const openInvoices = invoices?.filter((inv) => inv.balanceDue > 0) ?? [];
  const overdueInvoices = openInvoices.filter((inv) => effectiveStatus(inv) === "OVERDUE");
  const nextDue = openInvoices
    .filter((inv) => inv.dueDate)
    .sort((a, b) => new Date(a.dueDate!).getTime() - new Date(b.dueDate!).getTime())[0];

  return (
    <div className="h-screen overflow-y-auto bg-zinc-50">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-white px-4 py-4 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">C</span>
          <span className="text-base font-semibold text-zinc-800">CortexNow</span>
          {customerName && (
            <span className="hidden border-l border-zinc-200 pl-3 text-sm text-zinc-500 sm:inline">
              Welcome, <span className="font-medium text-zinc-800">{customerName}</span>
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 sm:gap-4">
          {customerName && (
            <span className="text-sm font-medium text-zinc-800">
              {customerName.replace(/^(Mr|Mrs|Ms|Miss|Dr|Mx)\.?\s+/i, "")}
            </span>
          )}
          <button type="button" onClick={signOut} className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-600 hover:bg-zinc-100">
            Sign out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex flex-col items-start gap-4 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold text-zinc-900 sm:text-2xl">Your Invoices</h1>
            <p className="mt-1 text-sm text-zinc-500">Review billing history, download receipts, and settle open balances.</p>
          </div>

          {invoices && invoices.length > 0 && (
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
              <div className="relative w-full sm:w-52">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search invoice ID..."
                  className="w-full rounded-full border border-zinc-200 bg-white py-2 pl-9 pr-3 text-sm text-zinc-700 outline-none focus:border-indigo-400"
                />
              </div>
              <div className="flex w-full flex-wrap items-center gap-1.5 rounded-2xl border border-zinc-200 bg-white px-3 py-1.5 text-sm sm:w-auto sm:rounded-full">
                <span className="text-zinc-400">Due</span>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="w-[8.5rem] min-w-0 flex-1 bg-transparent text-zinc-700 outline-none sm:w-[9.5rem] sm:flex-none"
                />
                <span className="text-zinc-400">–</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="w-[8.5rem] min-w-0 flex-1 bg-transparent text-zinc-700 outline-none sm:w-[9.5rem] sm:flex-none"
                />
                {(fromDate || toDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setFromDate("");
                      setToDate("");
                    }}
                    className="ml-1 text-zinc-400 hover:text-zinc-700"
                    title="Clear date filter"
                  >
                    ×
                  </button>
                )}
              </div>
              <div className="flex w-full items-center justify-between rounded-full border border-zinc-200 bg-white p-1 text-sm sm:w-auto sm:justify-start">
                {(["ALL", "DUE", "PAID"] as FilterTab[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTab(t)}
                    className={`flex-1 rounded-full px-3 py-1.5 font-medium transition-colors sm:flex-none ${
                      tab === t ? "bg-zinc-900 text-white" : "text-zinc-500 hover:text-zinc-800"
                    }`}
                  >
                    {t === "ALL" ? "All" : t === "DUE" ? "Due" : "Paid"}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {error && <p className="mt-6 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

        {!error && !invoices && <p className="mt-6 text-sm text-zinc-400">Loading…</p>}

        {invoices && invoices.length === 0 && (
          <p className="mt-6 rounded-md border border-zinc-200 bg-white px-4 py-6 text-center text-sm text-zinc-400">
            You have no invoices yet.
          </p>
        )}

        {invoices && invoices.length > 0 && (
          <>
            {overdueInvoices.length > 0 && (
              <p className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
                {overdueInvoices.length === 1
                  ? `Invoice ${overdueInvoices[0].invoiceNumber ?? ""} is overdue.`
                  : `${overdueInvoices.length} invoices are overdue.`}{" "}
                Please settle the balance due as soon as possible.
              </p>
            )}

            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div
                className="kpi-card-in rounded-2xl border border-zinc-200 bg-white p-5 transition-all duration-200 ease-out hover:-translate-y-1 hover:shadow-lg hover:shadow-indigo-100"
                style={{ animationDelay: "0ms" }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm text-zinc-500">Balance due</span>
                  <span className="h-2 w-2 rounded-full bg-indigo-500" />
                </div>
                <p className="mt-2 text-2xl font-semibold text-indigo-600">{rupees(balanceDue)}</p>
                <p className="mt-1 text-xs text-zinc-400">Across open invoices</p>
              </div>
              <div
                className="kpi-card-in rounded-2xl border border-zinc-200 bg-white p-5 transition-all duration-200 ease-out hover:-translate-y-1 hover:shadow-lg hover:shadow-indigo-100"
                style={{ animationDelay: "80ms" }}
              >
                <span className="text-sm text-zinc-500">Open invoices</span>
                <p className="mt-2 text-2xl font-semibold text-zinc-900">{openInvoices.length}</p>
                <p className="mt-1 text-xs text-zinc-400">Awaiting payment</p>
              </div>
              <div
                className="kpi-card-in rounded-2xl border border-zinc-200 bg-white p-5 transition-all duration-200 ease-out hover:-translate-y-1 hover:shadow-lg hover:shadow-indigo-100"
                style={{ animationDelay: "160ms" }}
              >
                <span className="text-sm text-zinc-500">Next due date</span>
                <p className="mt-2 text-2xl font-semibold text-zinc-900">{nextDue ? formatDate(nextDue.dueDate) : "-"}</p>
                <p className="mt-1 text-xs text-zinc-400">Standard net-15 terms</p>
              </div>
            </div>
            <style jsx>{`
              @keyframes kpiCardIn {
                from {
                  opacity: 0;
                  transform: translateY(10px) scale(0.98);
                }
                to {
                  opacity: 1;
                  transform: translateY(0) scale(1);
                }
              }
              .kpi-card-in {
                animation: kpiCardIn 0.45s ease-out both;
              }
            `}</style>

            <div className="mt-6 overflow-x-auto rounded-2xl border border-zinc-200 bg-white">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="border-b border-zinc-100 text-left text-xs font-semibold uppercase tracking-wide text-zinc-400">
                    <th className="px-6 py-3 font-semibold">Invoice</th>
                    <th className="px-6 py-3 font-semibold">Due date</th>
                    <th className="px-6 py-3 font-semibold">Status</th>
                    <th className="px-6 py-3 text-right font-semibold">Amount</th>
                    <th className="px-6 py-3 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {pageInvoices.map((inv) => {
                    const status = effectiveStatus(inv);
                    return (
                      <tr key={inv.id} className="hover:bg-zinc-50">
                        <td className="px-6 py-4">
                          <p className="font-semibold text-zinc-900">{inv.invoiceNumber ?? inv.billingPeriod}</p>
                          <p className="mt-0.5 text-xs text-zinc-400">{inv.billingPeriod}</p>
                        </td>
                        <td className="px-6 py-4 text-zinc-600">{formatDate(inv.dueDate)}</td>
                        <td className="px-6 py-4">
                          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_STYLE[status] ?? "bg-zinc-100 text-zinc-700"}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT[status] ?? "bg-zinc-400"}`} />
                            {status.charAt(0) + status.slice(1).toLowerCase().replace(/_/g, " ")}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <p className="font-semibold text-zinc-900">{rupees(inv.totalAmount)}</p>
                          {inv.balanceDue <= 0 && <p className="text-xs text-zinc-400">Settled</p>}
                        </td>
                        <td className="px-6 py-4 text-right">
                          {inv.balanceDue > 0 ? (
                            <a
                              href={`/pay/${inv.id}`}
                              className="inline-flex rounded-full bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                            >
                              Pay now
                            </a>
                          ) : (
                            <a href={`/pay/${inv.id}`} className="text-xs font-semibold text-indigo-600 hover:underline">
                              View receipt
                            </a>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {filtered.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-6 py-8 text-center text-sm text-zinc-400">
                        No invoices match this filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="mt-4 flex flex-col items-center gap-3 text-sm text-zinc-500 sm:flex-row sm:justify-between">
                <span>
                  Showing {(page - 1) * PAGE_SIZE + 1}-{Math.min(page * PAGE_SIZE, filtered.length)} of {filtered.length}
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page === 1}
                    className="rounded-full border border-zinc-200 bg-white px-3 py-1.5 font-medium disabled:cursor-not-allowed disabled:opacity-40 hover:bg-zinc-50"
                  >
                    Previous
                  </button>
                  <span className="text-zinc-500">
                    Page {page} of {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page === totalPages}
                    className="rounded-full border border-zinc-200 bg-white px-3 py-1.5 font-medium disabled:cursor-not-allowed disabled:opacity-40 hover:bg-zinc-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}

            <p className="mt-6 text-center text-xs text-zinc-400">
              Payments are encrypted and processed securely. Need help with billing?{" "}
              <a href="mailto:billing@cortexnow.com" className="font-medium text-zinc-600 hover:underline">
                billing@cortexnow.com
              </a>
            </p>
          </>
        )}
      </main>
    </div>
  );
}
