"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

interface SubscriptionRow {
  id: string;
  schoolName: string;
  schoolCode: string;
  planName: string;
  billingCycle: string;
  status: string;
  agreedStudentCount: number;
  currentStudentCount: number;
  ratePerStudent: number;
  currentAmount: number;
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

export default function StudentCountsPage() {
  const router = useRouter();
  const [subscriptions, setSubscriptions] = useState<SubscriptionRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const filter = useDataTableFilter();

  useEffect(() => {
    apiFetch<SubscriptionRow[]>("/subscriptions")
      .then(setSubscriptions)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load subscriptions.");
      });
  }, [router]);

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">Student Count Management</h1>
          <p className="mt-1 text-sm text-zinc-500">
            The student count determines the subscription amount. Revise a customer&apos;s count to adjust its
            billing.
          </p>
        </div>
        <Link
          href="/schools/counts/approval"
          className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100"
        >
          View change history
        </Link>
      </header>

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      {subscriptions && (
        <div className="mt-6">
          <DataTableToolbar rows={subscriptions} filter={filter} columns={[
            { label: "School", render: (r) => r.schoolName },
            { label: "Plan", render: (r) => r.planName },
            { label: "Status", render: (r) => r.status },
          ]} />
        </div>
      )}

      <div className="mt-6">
        <Card title={subscriptions ? `${subscriptions.length} subscriptions` : "Subscriptions"}>
          {subscriptions === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
          ) : (
            <DataTable
              rows={subscriptions}
              rowKey={(row) => row.id}
              empty="No subscriptions yet."
              filter={filter}
              columns={[
                {
                  label: "Customer",
                  render: (r) => (
                    <Link href={`/schools/counts/${r.id}`} className="font-medium text-zinc-900 hover:underline">
                      {r.schoolName}
                    </Link>
                  ),
                },
                { label: "Plan", render: (r) => r.planName },
                { label: "Status", render: (r) => <StatusBadge status={r.status} /> },
                { label: "Agreed count", render: (r) => r.agreedStudentCount, align: "right" },
                {
                  label: "Current count",
                  render: (r) => (
                    <span className={r.currentStudentCount !== r.agreedStudentCount ? "font-medium text-amber-600" : undefined}>
                      {r.currentStudentCount}
                    </span>
                  ),
                  align: "right",
                },
                { label: "Rate / student", render: (r) => formatCurrency(r.ratePerStudent), align: "right" },
                { label: "Current amount", render: (r) => formatCurrency(r.currentAmount), align: "right" },
                {
                  label: "",
                  render: (r) => (
                    <Link href={`/schools/counts/${r.id}`}
                      className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100">
                      + Add / revise count
                    </Link>
                  ),
                  align: "right",
                },
              ]}
            />
          )}
        </Card>
        {subscriptions && <DataTablePagination filter={filter} />}
      </div>
    </div>
  );
}
