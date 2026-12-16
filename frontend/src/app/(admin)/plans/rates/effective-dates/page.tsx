"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

interface RateRow {
  id: string;
  planId: string;
  planName: string;
  scope: string;
  scopeName: string | null;
  ratePerStudent: number;
  effectiveFrom: string;
  effectiveTo: string | null;
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(
    amount,
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(
    new Date(value),
  );
}

export default function EffectiveDatesPage() {
  const router = useRouter();
  const [rates, setRates] = useState<RateRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const filter = useDataTableFilter();

  useEffect(() => {
    apiFetch<RateRow[]>("/billing-rates?upcoming=true")
      .then(setRates)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load upcoming rate changes.");
      });
  }, [router]);

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">Effective Dates</h1>
          <p className="mt-1 text-sm text-zinc-500">Rate changes scheduled to take effect in the future.</p>
        </div>
        <Link
          href="/plans/rates"
          className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100"
        >
          All rates
        </Link>
      </header>

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      {rates && (
        <div className="mt-6">
          <DataTableToolbar
            rows={rates}
            filter={filter}
            columns={[
              { label: "Plan", render: (r) => r.planName },
              { label: "Scope", render: (r) => r.scope === "PLAN_WIDE" ? "All schools" : r.scopeName ?? "—" },
              { label: "Takes effect", render: (r) => formatDate(r.effectiveFrom) },
            ]}
          />
        </div>
      )}

      <div className="mt-6">
        <Card title={rates ? `${rates.length} upcoming changes` : "Upcoming changes"}>
          {rates === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
          ) : (
            <DataTable
              rows={rates}
              rowKey={(row) => row.id}
              empty="No rate changes are scheduled. New rates with a future effective date will appear here."
              filter={filter}
              columns={[
                {
                  label: "Plan",
                  render: (r) => (
                    <Link href={`/plans/${r.planId}`} className="font-medium text-zinc-900 hover:underline">
                      {r.planName}
                    </Link>
                  ),
                },
                { label: "Scope", render: (r) => (r.scope === "PLAN_WIDE" ? "All schools" : r.scopeName ?? "—") },
                { label: "New rate / student", render: (r) => formatCurrency(r.ratePerStudent), align: "right" },
                { label: "Takes effect", render: (r) => formatDate(r.effectiveFrom) },
              ]}
            />
          )}
        </Card>
        {rates && <DataTablePagination filter={filter} />}
      </div>
    </div>
  );
}
