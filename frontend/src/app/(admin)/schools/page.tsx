"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

interface SchoolListItem {
  id: string;
  code: string;
  name: string;
  status: string;
  city: string | null;
  state: string | null;
  customerCategory: { id: string; name: string } | null;
  primaryContact: { name: string; email: string; phone: string | null } | null;
  activeSubscription: { planName: string; studentCount: number; ratePerStudent: number } | null;
  outstandingBalance: number;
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

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function StatTile({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4">
      <p className="text-xs font-medium text-zinc-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-zinc-900">{value}</p>
    </div>
  );
}

export default function SchoolsPage() {
  const router = useRouter();
  const [schools, setSchools] = useState<SchoolListItem[] | null>(null);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [categoryFilter, setCategoryFilter] = useState("");
  const filter = useDataTableFilter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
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
  }, [router]);

  const filtered = useMemo(() => {
    if (!schools) return schools;
    if (!categoryFilter) return schools;
    return schools.filter((s) => s.customerCategory?.id === categoryFilter);
  }, [schools, categoryFilter]);

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <header className="flex items-center justify-between">
        <div>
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
          <StatTile label="Total customers" value={overview.total} />
          <StatTile label="Active" value={overview.active} />
          <StatTile label="Inactive" value={overview.inactive} />
          <StatTile label="New this month" value={overview.newThisMonth} />
        </div>
      )}

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      <div className="mt-6 flex flex-wrap items-start gap-3">
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700"
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        {filtered && (
          <DataTableToolbar
            rows={filtered}
            filter={filter}
            dateFilter={false}
            columns={[
              { label: "Customer", render: (r) => r.name },
              { label: "Code", render: (r) => r.code },
              { label: "Category", render: (r) => r.customerCategory?.name ?? "—" },
              { label: "Status", render: (r) => r.status },
            ]}
          />
        )}
      </div>

      <div className="mt-6">
        <Card title={filtered ? `${filtered.length} customers` : "Customers"}>
          {filtered === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
          ) : (
            <DataTable
              rows={filtered}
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
                },
                { label: "Code", render: (r) => r.code },
                { label: "Category", render: (r) => r.customerCategory?.name ?? "—" },
                { label: "Status", render: (r) => <StatusBadge status={r.status} /> },
                { label: "Location", render: (r) => [r.city, r.state].filter(Boolean).join(", ") || "—" },
                {
                  label: "Primary contact",
                  render: (r) => (r.primaryContact ? `${r.primaryContact.name} · ${r.primaryContact.email}` : "—"),
                },
                {
                  label: "Subscription",
                  render: (r) =>
                    r.activeSubscription
                      ? `${r.activeSubscription.planName} · ${r.activeSubscription.studentCount} students`
                      : "—",
                },
                {
                  label: "Outstanding",
                  render: (r) => formatCurrency(r.outstandingBalance),
                  align: "right",
                },
              ]}
            />
          )}
        </Card>
        {filtered && <DataTablePagination filter={filter} />}
      </div>
    </div>
  );
}
