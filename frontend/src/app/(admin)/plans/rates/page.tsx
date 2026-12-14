"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { DataTable } from "@/components/ui/DataTable";

interface RateRow {
  id: string;
  planId: string;
  planName: string;
  scope: string;
  scopeName: string | null;
  ratePerStudent: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  status: string;
}

interface PlanOption {
  id: string;
  name: string;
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

export default function RateManagementPage() {
  const router = useRouter();
  const [rates, setRates] = useState<RateRow[] | null>(null);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [schools, setSchools] = useState<SchoolOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [planId, setPlanId] = useState("");
  const [scope, setScope] = useState<"PLAN_WIDE" | "SCHOOL">("PLAN_WIDE");
  const [tenantId, setTenantId] = useState("");
  const [ratePerStudent, setRatePerStudent] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function load() {
    apiFetch<RateRow[]>("/billing-rates")
      .then(setRates)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load billing rates.");
      });
  }

  useEffect(() => {
    load();
    apiFetch<PlanOption[]>("/plans").then(setPlans).catch(() => {});
    apiFetch<SchoolOption[]>("/schools").then(setSchools).catch(() => {});
  }, []);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!planId) {
      setFormError("Choose a billing plan.");
      return;
    }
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
          planId,
          tenantId: scope === "SCHOOL" ? tenantId : undefined,
          ratePerStudent: rate,
          effectiveFrom,
        }),
      });
      setPlanId("");
      setTenantId("");
      setRatePerStudent("");
      setEffectiveFrom("");
      setScope("PLAN_WIDE");
      setShowForm(false);
      load();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Could not save this rate.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">Pricing & Rate Management</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Every rate change, plan-wide or school-specific, with its effective dates.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href="/plans/rates/effective-dates"
            className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100"
          >
            Upcoming changes
          </Link>
          <button
            onClick={() => setShowForm((v) => !v)}
            className="flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800"
          >
            <Plus className="h-4 w-4" />
            {showForm ? "Close" : "Add rate"}
          </button>
        </div>
      </header>

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      {showForm && (
        <div className="mt-6">
          <Card title="New rate">
            <form onSubmit={handleCreate} className="space-y-4">
              {formError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}

              <label className="block text-sm">
                <span className="text-zinc-600">Billing plan</span>
                <select
                  value={planId}
                  onChange={(e) => setPlanId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                >
                  <option value="">Select a plan…</option>
                  {plans.map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      {plan.name}
                    </option>
                  ))}
                </select>
              </label>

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
        </div>
      )}

      <div className="mt-6">
        <Card title={rates ? `${rates.length} rates` : "Rates"}>
          {rates === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
          ) : (
            <DataTable
              rows={rates}
              rowKey={(row) => row.id}
              empty="No rates recorded yet."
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
          )}
        </Card>
      </div>
    </div>
  );
}
