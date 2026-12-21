"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

interface CountChange {
  id: string;
  previousCount: number;
  newCount: number;
  difference: number;
  reason: string;
  appliesTo: string;
  billingPeriod: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  changedBy: string;
  createdAt: string;
}

interface SubscriptionDetail {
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
  countChanges: CountChange[];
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

export default function SubscriptionCountPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [sub, setSub] = useState<SubscriptionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const filter = useDataTableFilter();

  const [newCount, setNewCount] = useState("");
  const [reason, setReason] = useState("");
  const [appliesTo, setAppliesTo] = useState<"THIS_PERIOD" | "ONGOING">("THIS_PERIOD");
  const [billingPeriod, setBillingPeriod] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    apiFetch<SubscriptionDetail>(`/subscriptions/${id}`)
      .then((data) => {
        setSub(data);
        setNewCount(String(data.currentStudentCount));
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load this subscription.");
      });
  }, [id, router]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    const parsed = Number(newCount);
    if (!Number.isInteger(parsed) || parsed < 0) {
      setFormError("Revised count must be a whole, non-negative number.");
      return;
    }
    if (!reason.trim()) {
      setFormError("Please record a reason for this change.");
      return;
    }

    setSaving(true);
    setFormSuccess(null);
    try {
      await apiFetch(`/subscriptions/${id}/count-changes`, {
        method: "POST",
        body: JSON.stringify({
          newCount: parsed,
          reason: reason.trim(),
          appliesTo,
          ...(appliesTo === "THIS_PERIOD" ? { billingPeriod } : {}),
        }),
      });
      setReason("");
      setFormSuccess("Count change submitted and pending approval.");
      load();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Could not save this change.");
    } finally {
      setSaving(false);
    }
  }

  if (error) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <p className="text-sm text-red-600">{error}</p>
      </div>
    );
  }

  if (!sub) {
    return <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Loading…</div>;
  }

  const pendingChanges = sub.countChanges.filter((c) => c.status === "PENDING");
  const parsedNewCount = Number(newCount);
  const previewValid = Number.isInteger(parsedNewCount) && parsedNewCount >= 0;
  const previousAmount = sub.currentStudentCount * Number(sub.ratePerStudent);
  const revisedAmount = previewValid ? parsedNewCount * Number(sub.ratePerStudent) : previousAmount;
  const difference = revisedAmount - previousAmount;

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">
      <header>
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-semibold text-zinc-900">{sub.schoolName}</h1>
          <StatusBadge status={sub.status} />
        </div>
        <p className="mt-1 text-sm text-zinc-500">
          {sub.planName} · {sub.billingCycle} · Code <span className="font-medium text-zinc-700">{sub.schoolCode}</span>
        </p>
      </header>

      <section className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Revise user count">
          <form onSubmit={handleSubmit} className="space-y-4">
            {pendingChanges.length > 0 && (
              <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-700">
                {pendingChanges.length} change{pendingChanges.length > 1 ? "s" : ""} pending approval.{" "}
                <a href="/schools/counts/approval" className="underline hover:text-amber-900">Review</a>
              </p>
            )}
            {formError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
            {formSuccess && <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{formSuccess}</p>}

            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-zinc-500">Agreed count</p>
                <p className="mt-0.5 font-medium text-zinc-900">{sub.agreedStudentCount}</p>
              </div>
              <div>
                <p className="text-zinc-500">Current count</p>
                <p className="mt-0.5 font-medium text-zinc-900">{sub.currentStudentCount}</p>
              </div>
            </div>

            <label className="block text-sm">
              <span className="text-zinc-600">Revised user count</span>
              <input
                type="number"
                min={0}
                value={newCount}
                onChange={(e) => setNewCount(e.target.value)}
                className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
              />
            </label>

            <fieldset className="text-sm">
              <legend className="text-zinc-600">Applies to</legend>
              <div className="mt-1 flex gap-4">
                <label className="flex items-center gap-1.5">
                  <input
                    type="radio"
                    checked={appliesTo === "THIS_PERIOD"}
                    onChange={() => setAppliesTo("THIS_PERIOD")}
                  />
                  This billing period only
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="radio" checked={appliesTo === "ONGOING"} onChange={() => setAppliesTo("ONGOING")} />
                  Ongoing
                </label>
              </div>
            </fieldset>

            {appliesTo === "THIS_PERIOD" && (
              <label className="block text-sm">
                <span className="text-zinc-600">Billing period</span>
                <input
                  type="month"
                  required
                  value={billingPeriod}
                  onChange={(e) => setBillingPeriod(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                />
              </label>
            )}

            <label className="block text-sm">
              <span className="text-zinc-600">Reason</span>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
                placeholder="e.g. New admissions mid-term"
                className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
              />
            </label>

            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-sm">
              <div className="grid grid-cols-2 gap-y-1.5">
                <span className="text-zinc-500">Previous amount</span>
                <span className="text-right text-zinc-700">{formatCurrency(previousAmount)}</span>
                <span className="text-zinc-500">Revised amount</span>
                <span className="text-right text-zinc-700">{formatCurrency(revisedAmount)}</span>
                <span className="font-medium text-zinc-700">Difference</span>
                <span
                  className={`text-right font-medium ${difference > 0 ? "text-emerald-600" : difference < 0 ? "text-red-600" : "text-zinc-700"}`}
                >
                  {difference > 0 ? "+" : ""}
                  {formatCurrency(difference)}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              {saving ? "Submitting…" : "Submit for approval"}
            </button>
          </form>
        </Card>

        <Card title="Plan rate">
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-zinc-500">Rate per user</dt>
            <dd className="text-right text-zinc-700">{formatCurrency(sub.ratePerStudent)}</dd>
            <dt className="text-zinc-500">Current monthly amount</dt>
            <dd className="text-right font-medium text-zinc-900">{formatCurrency(sub.currentAmount)}</dd>
          </dl>
          <p className="mt-4 text-xs text-zinc-400">
            Approved counts become available for proforma invoice generation in the next billing run.
          </p>
        </Card>
      </section>

      <div className="mt-6">
        <DataTableToolbar
          rows={sub.countChanges}
          filter={filter}
          columns={[
            { label: "When", render: (r) => formatDateTime(r.createdAt) },
            { label: "Applies to", render: (r) => r.appliesTo === "THIS_PERIOD" ? "This period" : "Ongoing" },
            { label: "Reason", render: (r) => r.reason },
            { label: "Changed by", render: (r) => r.changedBy },
          ]}
        />
      </div>

      <section className="mt-6">
        <Card title={`Count change history (${sub.countChanges.length})`}>
          <DataTable
            rows={sub.countChanges}
            rowKey={(row) => row.id}
            empty="No count changes recorded yet."
            filter={filter}
            columns={[
              { label: "When", render: (r) => formatDateTime(r.createdAt) },
              { label: "Previous → New", render: (r) => `${r.previousCount} → ${r.newCount}` },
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
              { label: "Applies to", render: (r) => (r.appliesTo === "THIS_PERIOD" ? "This period" : "Ongoing") },
              { label: "Reason", render: (r) => r.reason },
              { label: "Changed by", render: (r) => r.changedBy },
              { label: "Status", render: (r) => <StatusBadge status={r.status} /> },
            ]}
          />
        </Card>
        <DataTablePagination filter={filter} />
      </section>
    </div>
  );
}
