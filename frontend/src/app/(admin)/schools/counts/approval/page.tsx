"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

interface CountChangeRow {
  id: string;
  subscriptionId: string;
  schoolName: string;
  schoolCode: string;
  planName: string;
  previousCount: number;
  newCount: number;
  difference: number;
  previousAmount: number;
  newAmount: number;
  reason: string;
  appliesTo: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  changedBy: string;
  decidedBy: string | null;
  createdAt: string;
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export default function CountApprovalPage() {
  const router = useRouter();
  const [changes, setChanges] = useState<CountChangeRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);
  const filter = useDataTableFilter();

  const load = useCallback(() => {
    apiFetch<CountChangeRow[]>("/count-changes")
      .then(setChanges)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load the count change history.");
      });
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  async function decide(id: string, decision: "approve" | "reject") {
    setError(null);
    let note: string | undefined;
    if (decision === "reject") {
      const entered = window.prompt("Reason for rejecting this count change (optional):") ?? undefined;
      note = entered || undefined;
    }
    setActingId(id);
    try {
      await apiFetch(`/count-changes/${id}/${decision}`, {
        method: "POST",
        body: JSON.stringify({ note }),
      });
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `Could not ${decision} this change.`);
    } finally {
      setActingId(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">Count Approval</h1>
          <p className="mt-1 text-sm text-zinc-500">
            A full audit history of every user count change, who made it and when.
          </p>
        </div>
        <Link
          href="/schools/counts"
          className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100"
        >
          Revise a count
        </Link>
      </header>

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      {changes && (
        <div className="mt-6">
          <DataTableToolbar
            rows={changes}
            filter={filter}
            columns={[
              { label: "When", render: (r) => formatDateTime(r.createdAt) },
              { label: "School", render: (r) => r.schoolName },
              { label: "Reason", render: (r) => r.reason },
              { label: "Changed by", render: (r) => r.changedBy },
              { label: "Status", render: (r) => r.status },
            ]}
          />
        </div>
      )}

      <div className="mt-6">
        <Card title={changes ? `${changes.length} changes` : "Count changes"}>
          {changes === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loadingâ€¦</p>
          ) : (
            <DataTable
              rows={changes}
              rowKey={(row) => row.id}
              empty="No user count changes have been recorded yet."
              filter={filter}
              columns={[
                { label: "When", render: (r) => formatDateTime(r.createdAt) },
                {
                  label: "Customer",
                  render: (r) => (
                    <Link href={`/schools/counts/${r.subscriptionId}`} className="font-medium text-zinc-900 hover:underline">
                      {r.schoolName}
                    </Link>
                  ),
                },
                { label: "Previous â†’ New", render: (r) => `${r.previousCount} â†’ ${r.newCount}` },
                {
                  label: "Difference",
                  render: (r) => (
                    <span className={r.difference > 0 ? "text-emerald-600" : r.difference < 0 ? "text-red-600" : ""}>
                      {r.difference > 0 ? "+" : ""}
                      {r.difference}
                    </span>
                  ),
                  align: "right",
                },
                {
                  label: "Amount change",
                  render: (r) => (
                    <span className={r.newAmount > r.previousAmount ? "text-emerald-600" : r.newAmount < r.previousAmount ? "text-red-600" : ""}>
                      {formatCurrency(r.newAmount - r.previousAmount)}
                    </span>
                  ),
                  align: "right",
                },
                { label: "Reason", render: (r) => r.reason },
                { label: "Changed by", render: (r) => r.changedBy },
                { label: "Status", render: (r) => <StatusBadge status={r.status} /> },
                {
                  label: "",
                  render: (r) =>
                    r.status === "PENDING" ? (
                      <div className="flex justify-end gap-2">
                        <button
                          disabled={actingId === r.id}
                          onClick={() => decide(r.id, "approve")}
                          className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          Approve
                        </button>
                        <button
                          disabled={actingId === r.id}
                          onClick={() => decide(r.id, "reject")}
                          className="rounded-md border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                        >
                          Reject
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-zinc-400">â€”</span>
                    ),
                  align: "right",
                },
              ]}
            />
          )}
        </Card>
        {changes && <DataTablePagination filter={filter} />}
      </div>
    </div>
  );
}

