"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError, getStoredUser } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { CheckCircle2, FileSpreadsheet, Mail, Search, X } from "lucide-react";
import { DataTable, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";
import { toast } from "@/components/ui/Toast";
import writeXlsxFile, { type Row } from "write-excel-file/browser";

interface SchoolListItem {
  id: string;
  code: string;
  name: string;
  status: string;
  city: string | null;
  state: string | null;
  customerCategory: { id: string; name: string } | null;
  primaryContact: { name: string; email: string; phone: string | null } | null;
  activeSubscription: { planName: string; catalogGroup?: string; studentCount: number; ratePerStudent: number } | null;
  hasProduct: boolean;
  hasService: boolean;
  outstandingBalance: number;
  portalAccessSent: boolean;
  createdAt: string;
}

interface CategoryOption {
  id: string;
  name: string;
}

interface Overview {
  total: number;
  active: number;
  inactive: number;
  newThisMonth: number;
}

type SortKey = "name" | "code" | "category" | "status" | "location" | "contact" | "subscription" | "offering" | "outstanding";

const CONTROL =
  "h-9 min-w-0 max-w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 text-xs text-zinc-700 transition focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100 hover:bg-zinc-100 sm:text-sm";
const SEARCH_FIELD =
  "flex h-9 w-full min-w-0 items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 transition focus-within:border-indigo-400 focus-within:bg-white focus-within:ring-2 focus-within:ring-indigo-100 sm:w-auto sm:min-w-56 sm:max-w-xs";

function sortValue(row: SchoolListItem, key: SortKey): string | number {
  switch (key) {
    case "name": return row.name.toLowerCase();
    case "code": return row.code.toLowerCase();
    case "category": return (row.customerCategory?.name ?? "").toLowerCase();
    case "status": return row.status.toLowerCase();
    case "location": return [row.city, row.state].filter(Boolean).join(", ").toLowerCase();
    case "contact": return (row.primaryContact?.name ?? "").toLowerCase();
    case "subscription": return (row.activeSubscription?.planName ?? "").toLowerCase();
    case "offering": return [row.hasProduct ? "Product" : null, row.hasService ? "Service" : null].filter(Boolean).join(" / ").toLowerCase();
    case "outstanding": return row.outstandingBalance;
  }
}

function searchableText(row: SchoolListItem) {
  const text = [
    row.name,
    row.code,
    row.customerCategory?.name ?? "",
    row.status,
    [row.city, row.state].filter(Boolean).join(", "),
    row.primaryContact ? `${row.primaryContact.name} ${row.primaryContact.email}` : "",
    row.activeSubscription ? `${row.activeSubscription.planName} ${row.activeSubscription.studentCount} users` : "",
    row.hasProduct || row.hasService ? [row.hasProduct ? "Product" : null, row.hasService ? "Service" : null].filter(Boolean).join(" / ") : "Not assigned",
    formatCurrency(row.outstandingBalance),
  ].join(" ").toLowerCase();
  return `${text} ${text.replace(/,/g, "")}`;
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function WelcomeEmailButton({ id, hasContact, initiallySent }: { id: string; hasContact: boolean; initiallySent: boolean }) {
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(initiallySent);

  async function send() {
    setSending(true);
    try {
      await apiFetch(`/schools/${id}/welcome-email`, { method: "POST" });
      toast.success(sent ? "Welcome email resent." : "Welcome email sent.");
      setSent(true);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not send the welcome email.");
    } finally {
      setSending(false);
    }
  }

  return (
    <button
      type="button"
      onClick={send}
      disabled={sending || !hasContact}
      title={!hasContact ? "No primary contact to email" : sent ? "Welcome email sent — click to resend" : "Send welcome email"}
      className={`inline-flex h-7 w-7 items-center justify-center rounded-full hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 ${sent ? "text-emerald-600 hover:text-emerald-700" : "text-zinc-400 hover:text-zinc-700"}`}
    >
      {sent ? <CheckCircle2 className="h-4 w-4" /> : <Mail className="h-4 w-4" />}
    </button>
  );
}

function StatTile({ label, value, active, onClick }: { label: string; value: number; active?: boolean; onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`w-full rounded-xl border bg-white p-4 text-left transition-all duration-200 hover:-translate-y-1 hover:border-zinc-300 hover:shadow-md ${active ? "border-indigo-400 ring-2 ring-indigo-100" : "border-zinc-200"}`}>
      <p className="text-xs font-medium text-zinc-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-zinc-900">{value}</p>
    </button>
  );
}

export default function SchoolsPage() {
  const router = useRouter();
  const currentUser = getStoredUser();
  const featureAllowed = currentUser?.role === "SUPER_ADMIN" || (currentUser?.featurePermissions ?? []).includes("route-all-customers");
  const [schools, setSchools] = useState<SchoolListItem[] | null>(null);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [kpiFilter, setKpiFilter] = useState<"all" | "active" | "inactive" | "new">("all");
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc" | null>(null);
  const filter = useDataTableFilter();
  const [error, setError] = useState<string | null>(null);

  function handleSort(key: string) {
    const nextKey = key as SortKey;
    if (sortKey === nextKey) {
      setSortDirection((direction) => direction === "asc" ? "desc" : "asc");
    } else {
      setSortKey(nextKey);
      setSortDirection("asc");
    }
    filter.setPage(0);
  }

  const sortProps = (key: SortKey) => ({
    sortKey: key,
    sortDirection: sortKey === key ? sortDirection : null,
    onSort: handleSort,
  });

  useEffect(() => {
    if (!featureAllowed) return;
    apiFetch<SchoolListItem[]>("/schools")
      .then(setSchools)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load customers.");
      });
    apiFetch<CategoryOption[]>("/customer-categories").then(setCategories).catch(() => {});
    apiFetch<Overview>("/schools/overview").then(setOverview).catch(() => {});
  }, [router, featureAllowed]);

  const filtered = useMemo(() => {
    if (!schools) return schools;
    const now = new Date();
    return schools.filter((s) => {
      const categoryMatch = !categoryFilter || s.customerCategory?.id === categoryFilter;
      const kpiMatch = kpiFilter === "all" || (kpiFilter === "active" && s.status === "ACTIVE") ||
        (kpiFilter === "inactive" && s.status !== "ACTIVE") ||
        (kpiFilter === "new" && new Date(s.createdAt).getMonth() === now.getMonth() && new Date(s.createdAt).getFullYear() === now.getFullYear());
      return categoryMatch && kpiMatch;
    });
  }, [schools, categoryFilter, kpiFilter]);

  const sorted = useMemo(() => {
    if (!filtered || !sortKey || !sortDirection) return filtered;
    const direction = sortDirection === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const left = sortValue(a, sortKey);
      const right = sortValue(b, sortKey);
      if (typeof left === "number" && typeof right === "number") return (left - right) * direction;
      return String(left).localeCompare(String(right)) * direction;
    });
  }, [filtered, sortKey, sortDirection]);

  const exported = useMemo(() => {
    if (!sorted) return sorted;
    const terms = filter.query.toLowerCase().split(/\s+/).filter(Boolean);
    return terms.length ? sorted.filter((row) => terms.every((term) => searchableText(row).includes(term))) : sorted;
  }, [sorted, filter.query]);

  async function handleExport() {
    if (!exported?.length) return;
    const headers = ["Customer", "Code", "Category", "Status", "Location", "Primary contact", "Subscription", "Product / Service", "Outstanding"];
    const header: Row = headers.map((value) => ({ value, fontWeight: "bold", backgroundColor: "#F4F4F5" }));
    const rows: Row[] = exported.map((row) => [
      row.name,
      row.code,
      row.customerCategory?.name ?? "—",
      row.status,
      [row.city, row.state].filter(Boolean).join(", ") || "—",
      row.primaryContact ? `${row.primaryContact.name} · ${row.primaryContact.email}` : "—",
      row.activeSubscription ? `${row.activeSubscription.planName} · ${row.activeSubscription.studentCount} users` : "—",
      [row.hasProduct ? "Product" : null, row.hasService ? "Service" : null].filter(Boolean).join(" / ") || "Not assigned",
      { value: row.outstandingBalance, format: '"₹"#,##0' },
    ]);
    try {
      await writeXlsxFile([header, ...rows], {
        sheet: "Customers",
        orientation: "landscape",
        stickyRowsCount: 1,
        columns: [
          { width: 28 }, { width: 16 }, { width: 18 }, { width: 12 }, { width: 24 },
          { width: 32 }, { width: 28 }, { width: 20 }, { width: 18 },
        ],
      }).toFile(`customers-${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch {
      setError("Could not export customers to Excel.");
    }
  }

  if (!featureAllowed) {
    return <div className="mx-auto max-w-5xl px-6 py-12"><Card title="Feature not assigned"><div className="p-8 text-center"><h2 className="text-lg font-semibold text-zinc-900">Feature not assigned</h2><p className="mt-2 text-sm text-zinc-600">The Customers page is available, but All Customers has not been assigned.</p></div></Card></div>;
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl flex-1 px-6 py-8">
      <header className="flex min-w-0 items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-zinc-900">All Customers</h1>
          <p className="mt-1 text-sm text-zinc-500">Every customer registered with CortexNow, across all industries.</p>
        </div>
        <Link
          href="/schools/new"
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800"
        >
          + Add customer
        </Link>
      </header>

      {overview && (
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <StatTile label="Total customers" value={overview.total} active={kpiFilter === "all"} onClick={() => { setKpiFilter("all"); filter.setPage(0); }} />
          <StatTile label="Active" value={overview.active} active={kpiFilter === "active"} onClick={() => { setKpiFilter("active"); filter.setPage(0); }} />
          <StatTile label="Inactive" value={overview.inactive} active={kpiFilter === "inactive"} onClick={() => { setKpiFilter("inactive"); filter.setPage(0); }} />
          <StatTile label="New this month" value={overview.newThisMonth} active={kpiFilter === "new"} onClick={() => { setKpiFilter("new"); filter.setPage(0); }} />
        </div>
      )}

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      <div className="mt-6 min-w-0 max-w-full">
        <Card title={sorted ? `${sorted.length} customers` : "Customers"}>
          {sorted === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
          ) : (
            <>
              <div className="mb-4 flex min-w-0 max-w-full flex-wrap items-center gap-2 border-b border-zinc-200 pb-4 print:hidden">
                <select
                  aria-label="Filter by category"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className={`${CONTROL} w-full sm:w-auto`}
                >
                  <option value="">All categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleExport}
                  disabled={!exported?.length}
                  className={`${CONTROL} flex w-full items-center justify-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto`}
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  Export Excel
                </button>
                <div className={SEARCH_FIELD}>
                  <Search className="h-4 w-4 shrink-0 text-zinc-400" />
                  <input
                    type="search"
                    aria-label="Search this list"
                    placeholder="Search customers…"
                    value={filter.query}
                    onChange={(e) => filter.setQuery(e.target.value)}
                    className="w-full min-w-0 bg-transparent py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none [&::-webkit-search-cancel-button]:appearance-none sm:text-sm"
                  />
                  {filter.query && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => filter.setQuery("")}
                      className="shrink-0 rounded-full p-0.5 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <DataTable
                rows={sorted}
                rowKey={(row) => row.id}
                empty="No customers yet. Add the first one to get started."
                filter={filter}
                columns={[
                  {
                    label: "Customer",
                    render: (r) => (
                      <Link href={`/schools/${r.id}`} className="font-medium text-zinc-900 hover:underline">
                        {r.name}
                      </Link>
                    ),
                    minWidth: 145,
                    cellClassName: "whitespace-normal break-words",
                    ...sortProps("name"),
                  },
                  {
                    label: "Code",
                    render: (r) => r.code,
                    minWidth: 76,
                    cellClassName: "whitespace-nowrap",
                    ...sortProps("code"),
                  },
                  {
                    label: "Category",
                    render: (r) => r.customerCategory?.name ?? "—",
                    minWidth: 95,
                    cellClassName: "whitespace-normal break-words",
                    ...sortProps("category"),
                  },
                  {
                    label: "Status",
                    render: (r) => <StatusBadge status={r.status} />,
                    minWidth: 90,
                    cellClassName: "whitespace-nowrap",
                    ...sortProps("status"),
                  },
                  {
                    label: "Location",
                    render: (r) => [r.city, r.state].filter(Boolean).join(", ") || "—",
                    minWidth: 105,
                    cellClassName: "whitespace-normal break-words",
                    ...sortProps("location"),
                  },
                  {
                    label: "Primary contact",
                    render: (r) => (r.primaryContact ? `${r.primaryContact.name} · ${r.primaryContact.email}` : "—"),
                    minWidth: 165,
                    cellClassName: "whitespace-normal break-words [overflow-wrap:anywhere]",
                    ...sortProps("contact"),
                  },
                  {
                    label: "Subscription",
                    render: (r) =>
                      r.activeSubscription
                        ? `${r.activeSubscription.planName} · ${r.activeSubscription.studentCount} users`
                        : "—",
                    minWidth: 150,
                    cellClassName: "whitespace-normal break-words [overflow-wrap:anywhere]",
                    ...sortProps("subscription"),
                  },
                  {
                    label: "Product / Service",
                    render: (r) => r.hasProduct || r.hasService
                      ? [r.hasProduct ? "Product" : null, r.hasService ? "Service" : null].filter(Boolean).join(" / ")
                      : "Not assigned",
                    minWidth: 120,
                    cellClassName: "whitespace-normal break-words",
                    ...sortProps("offering"),
                  },
                  {
                    label: "Outstanding",
                    render: (r) => formatCurrency(r.outstandingBalance),
                    align: "right",
                    minWidth: 95,
                    cellClassName: "whitespace-nowrap",
                    ...sortProps("outstanding"),
                  },
                  {
                    label: "Portal Access",
                    render: (r) => <WelcomeEmailButton id={r.id} hasContact={Boolean(r.primaryContact)} initiallySent={r.portalAccessSent} />,
                    align: "center",
                    minWidth: 40,
                    cellClassName: "whitespace-nowrap",
                  },
                ]}
              />
            </>
          )}
        </Card>
        {sorted && <DataTablePagination filter={filter} />}
      </div>
    </div>
  );
}
