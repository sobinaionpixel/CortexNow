"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

interface RateRow {
  id: string;
  scope: string;
  scopeName: string | null;
  ratePerStudent: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  status: string;
}

interface PlanDetail {
  id: string;
  code: string;
  name: string;
  description: string | null;
  billingCycle: string;
  defaultRate: number;
  dueDays: number;
  sacCode: string | null;
  gstRate: number | null;
  isActive: boolean;
  rates: RateRow[];
}

interface SchoolOption {
  id: string;
  name: string;
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(
    amount,
  );
}

function formatDate(value: string | null) {
  if (!value) return "Ongoing";
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(
    new Date(value),
  );
}

const RATE_STATUS_STYLE: Record<string, string> = {
  CURRENT: "bg-emerald-50 text-emerald-700",
  UPCOMING: "bg-blue-50 text-blue-700",
  EXPIRED: "bg-zinc-100 text-zinc-500",
};

export default function PlanDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [plan, setPlan] = useState<PlanDetail | null>(null);
  const [schools, setSchools] = useState<SchoolOption[]>([]);
  const filter = useDataTableFilter();
  const [error, setError] = useState<string | null>(null);

  const [scope, setScope] = useState<"PLAN_WIDE" | "SCHOOL">("PLAN_WIDE");
  const [tenantId, setTenantId] = useState("");
  const [ratePerStudent, setRatePerStudent] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    apiFetch<PlanDetail>(`/plans/${id}`)
      .then(setPlan)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load this plan.");
      });
  }, [id, router]);

  useEffect(() => {
    load();
    apiFetch<SchoolOption[]>("/schools").then(setSchools).catch(() => {});
  }, [load]);

  async function handleAddRate(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    const rate = Number(ratePerStudent);
    if (!rate || rate <= 0) {
      setFormError("Rate per student must be greater than zero.");
      return;
    }
    if (!effectiveFrom) {
      setFormError("An effective-from date is required.");
      return;
    }
    if (scope === "SCHOOL" && !tenantId) {
      setFormError("Choose a school for a school-specific rate.");
      return;
    }

    setSaving(true);
    try {
      await apiFetch("/billing-rates", {
        method: "POST",
        body: JSON.stringify({
          planId: id,
          tenantId: scope === "SCHOOL" ? tenantId : undefined,
          ratePerStudent: rate,
          effectiveFrom,
        }),
      });
      setRatePerStudent("");
      setEffectiveFrom("");
      setTenantId("");
      setScope("PLAN_WIDE");
      load();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Could not save this rate.");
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

  if (!plan) {
    return <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Loading…</div>;
  }

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">
      <header>
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-semibold text-zinc-900">{plan.name}</h1>
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
              plan.isActive ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-500"
            }`}
          >
            {plan.isActive ? "Active" : "Inactive"}
          </span>
        </div>
        <p className="mt-1 text-sm text-zinc-500">
          Code <span className="font-medium text-zinc-700">{plan.code}</span> · {plan.billingCycle.replace("_", "-")}{" "}
          · Due in {plan.dueDays} days
        </p>
        {plan.description && <p className="mt-2 text-sm text-zinc-600">{plan.description}</p>}
      </header>

      <section className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Default pricing">
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-zinc-500">Default rate / student</dt>
            <dd className="text-right font-medium text-zinc-900">{formatCurrency(plan.defaultRate)}</dd>
            <dt className="text-zinc-500">GST rate</dt>
            <dd className="text-right text-zinc-700">{plan.gstRate ? `${plan.gstRate}%` : "—"}</dd>
            <dt className="text-zinc-500">SAC code</dt>
            <dd className="text-right text-zinc-700">{plan.sacCode ?? "—"}</dd>
          </dl>
          <p className="mt-4 text-xs text-zinc-400">
            Once a rate is used in an issued invoice, that invoice keeps its own snapshot — changing a rate here only
            affects what&apos;s billed from its effective date onward.
          </p>
        </Card>

        <Card title="Add a new rate">
          <form onSubmit={handleAddRate} className="space-y-4">
            {formError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}

            <fieldset className="text-sm">
              <legend className="text-zinc-600">Scope</legend>
              <div className="mt-1 flex gap-4">
                <label className="flex items-center gap-1.5">
                  <input type="radio" checked={scope === "PLAN_WIDE"} onChange={() => setScope("PLAN_WIDE")} />
                  All schools on this plan
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="radio" checked={scope === "SCHOOL"} onChange={() => setScope("SCHOOL")} />
                  One school (negotiated rate)
                </label>
              </div>
            </fieldset>

            {scope === "SCHOOL" && (
              <label className="block text-sm">
                <span className="text-zinc-600">School</span>
                <select
                  value={tenantId}
                  onChange={(e) => setTenantId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                >
                  <option value="">Select a school…</option>
                  {schools.map((school) => (
                    <option key={school.id} value={school.id}>
                      {school.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="grid grid-cols-2 gap-4">
              <label className="block text-sm">
                <span className="text-zinc-600">Rate / student (₹)</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={ratePerStudent}
                  onChange={(e) => setRatePerStudent(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                />
              </label>
              <label className="block text-sm">
                <span className="text-zinc-600">Effective from</span>
                <input
                  type="date"
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              {saving ? "Saving…" : "Add rate"}
            </button>
          </form>
        </Card>
      </section>

      <div className="mt-6">
        <DataTableToolbar
          rows={plan.rates}
          filter={filter}
          columns={[
            { label: "Scope", render: (r) => r.scope === "PLAN_WIDE" ? "All schools" : r.scopeName ?? "—" },
            { label: "Effective from", render: (r) => formatDate(r.effectiveFrom) },
            { label: "Effective to", render: (r) => formatDate(r.effectiveTo) },
            { label: "Status", render: (r) => r.status },
          ]}
        />
      </div>

      <section className="mt-6">
        <Card title={`Rate history (${plan.rates.length})`}>
          <DataTable
            rows={plan.rates}
            rowKey={(row) => row.id}
            empty="No rates recorded for this plan yet."
            filter={filter}
            columns={[
              { label: "Scope", render: (r) => (r.scope === "PLAN_WIDE" ? "All schools" : r.scopeName ?? "—") },
              { label: "Rate / student", render: (r) => formatCurrency(r.ratePerStudent), align: "right" },
              { label: "Effective from", render: (r) => formatDate(r.effectiveFrom) },
              { label: "Effective to", render: (r) => formatDate(r.effectiveTo) },
              {
                label: "Status",
                render: (r) => (
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${RATE_STATUS_STYLE[r.status]}`}>
                    {r.status}
                  </span>
                ),
              },
            ]}
          />
        </Card>
        <DataTablePagination filter={filter} />
      </section>
    </div>
  );
}
