"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";

const CYCLE_LABELS: Record<string, string> = {
  MONTHLY: "Monthly",
  QUARTERLY: "Quarterly",
  HALF_YEARLY: "Half-yearly",
  ANNUAL: "Annual",
  CUSTOM: "Custom",
};

const CYCLES = ["MONTHLY", "QUARTERLY", "HALF_YEARLY", "ANNUAL", "CUSTOM"];
const PRICING_BASES = [
  { value: "ONE_TIME", label: "One time" },
  { value: "INSTALLMENT", label: "Installment" },
];

function pricingLabel(value: string) {
  return PRICING_BASES.find((b) => b.value === value)?.label ?? value;
}

function formatCurrency(n: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(n);
}

interface SubscriptionPlanDetail {
  id: string;
  planId: string;
  name: string;
  description: string | null;
  pricingBasis: string;
  billingCycle: string;
  customIntervalMonths: number | null;
  installmentCount: number | null;
  baseRate: number;
  gstRate: number | null;
  dueDays: number;
  isDefault: boolean;
  isActive: boolean;
  plan: { id: string; name: string; code: string; catalogGroup: string };
}

export default function SubscriptionPlanDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [sp, setSp] = useState<SubscriptionPlanDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(searchParams.get("edit") === "1");

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [pricingBasis, setPricingBasis] = useState("ONE_TIME");
  const [billingCycle, setBillingCycle] = useState("MONTHLY");
  const [customIntervalMonths, setCustomIntervalMonths] = useState("1");
  const [installmentCount, setInstallmentCount] = useState("3");
  const [baseRate, setBaseRate] = useState("");
  const [gstRate, setGstRate] = useState("");
  const [dueDays, setDueDays] = useState("15");
  const [isDefault, setIsDefault] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const chargeMode = pricingBasis === "INSTALLMENT" ? "INSTALLMENT" : pricingBasis === "ONE_TIME" ? "ONE_TIME" : "RECURRING";

  const load = useCallback(() => {
    apiFetch<SubscriptionPlanDetail>(`/subscription-plans/${id}`)
      .then((data) => {
        setSp(data);
        setName(data.name);
        setDescription(data.description ?? "");
        setPricingBasis(PRICING_BASES.some((b) => b.value === data.pricingBasis) ? data.pricingBasis : "ONE_TIME");
        setBillingCycle(data.billingCycle);
        setCustomIntervalMonths(data.customIntervalMonths ? String(data.customIntervalMonths) : "1");
        setInstallmentCount(data.installmentCount != null ? String(data.installmentCount) : "3");
        setBaseRate(String(data.baseRate));
        setGstRate(data.gstRate != null ? String(data.gstRate) : "");
        setDueDays(String(data.dueDays));
        setIsDefault(data.isDefault);
        setIsActive(data.isActive);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) { router.push("/login"); return; }
        setError(err instanceof ApiError ? err.message : "Could not load subscription plan.");
      });
  }, [id, router]);

  useEffect(() => { load(); }, [load]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setEditError(null);
    if (!name.trim()) { setEditError("Name is required."); return; }
    if (!baseRate || Number(baseRate) <= 0) { setEditError("Base rate must be greater than zero."); return; }
    if (pricingBasis === "INSTALLMENT" && (!installmentCount || Number(installmentCount) < 2)) {
      setEditError("Number of installments must be at least 2."); return;
    }
    setSaving(true);
    try {
      await apiFetch(`/subscription-plans/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
          pricingBasis,
          billingCycle,
          customIntervalMonths: billingCycle === "CUSTOM" ? Number(customIntervalMonths) : undefined,
          installmentCount: pricingBasis === "INSTALLMENT" ? Number(installmentCount) : undefined,
          baseRate: Number(baseRate),
          gstRate: gstRate ? Number(gstRate) : undefined,
          dueDays: Number(dueDays) || 15,
          isDefault,
          isActive,
        }),
      });
      setEditing(false);
      load();
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!confirm("Delete this subscription plan?")) return;
    try {
      await apiFetch(`/subscription-plans/${id}`, { method: "DELETE" });
      router.replace("/plans?tab=SUBSCRIPTION_PLANS");
    } catch (err) {
      alert(err instanceof ApiError ? err.message : "Could not delete.");
    }
  }

  if (error) return <div className="flex flex-1 items-center justify-center"><p className="text-sm text-red-600">{error}</p></div>;
  if (!sp) return <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Loading...</div>;

  return (
    <div className="mx-auto w-full max-w-3xl flex-1 px-6 py-8">
      <div className="mb-4">
        <Link href="/plans?tab=SUBSCRIPTION_PLANS" className="text-sm text-zinc-500 hover:text-zinc-700">← Back to subscription plans</Link>
      </div>

      <header className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold text-zinc-900">{sp.name}</h1>
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${sp.isActive ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-500"}`}>
              {sp.isActive ? "Active" : "Inactive"}
            </span>
            {sp.isDefault && (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">Default</span>
            )}
          </div>
          <p className="mt-1 text-sm text-zinc-500">
            For <Link href={`/plans/${sp.plan.id}`} className="font-medium text-zinc-700 hover:underline">{sp.plan.name}</Link>
            <span className="ml-1.5 font-mono text-xs text-zinc-400">{sp.plan.code}</span>
          </p>
          {sp.description && <p className="mt-2 text-sm text-zinc-600">{sp.description}</p>}
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setEditing((v) => !v)}
            className="rounded-md border border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
          >
            {editing ? "Close" : "Edit"}
          </button>
          <button
            onClick={handleDelete}
            className="rounded-md border border-red-200 px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50"
          >
            Delete
          </button>
        </div>
      </header>

      {editing && (
        <div className="mt-6">
          <Card title="Edit subscription plan">
            <form onSubmit={handleSave} className="space-y-4">
              {editError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{editError}</p>}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-sm sm:col-span-2">
                  <span className="text-zinc-600">Service</span>
                  <input value={sp?.plan ? `${sp.plan.name} (${sp.plan.code})` : ""} readOnly className="mt-1 w-full rounded-md border border-zinc-300 bg-zinc-50 px-3 py-2 text-sm text-zinc-600" />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Plan name *</span>
                  <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                </label>

                <label className="block text-sm">
                  <span className="text-zinc-600">Base rate (₹) *</span>
                  <input type="number" min={0} step="0.01" value={baseRate} onChange={(e) => setBaseRate(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                </label>

                <label className="block text-sm">
                  <span className="text-zinc-600">Pricing basis</span>
                  <select value={pricingBasis} onChange={(e) => setPricingBasis(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                    {PRICING_BASES.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
                  </select>
                </label>

                <label className="block text-sm">
                  <span className="text-zinc-600">How to charge</span>
                  <select value={chargeMode} disabled className="mt-1 w-full rounded-md border border-zinc-300 bg-zinc-50 px-3 py-2 text-sm text-zinc-600">
                    <option value="ONE_TIME">One-time payment</option>
                    <option value="INSTALLMENT">Installment plan</option>
                    <option value="RECURRING">Recurring payment</option>
                  </select>
                </label>

                {pricingBasis === "INSTALLMENT" && (
                  <label className="block text-sm">
                    <span className="text-zinc-600">No. of installments *</span>
                    <input type="number" min={2} max={120} value={installmentCount} onChange={(e) => setInstallmentCount(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                  </label>
                )}

                <label className="block text-sm">
                  <span className="text-zinc-600">Billing cycle *</span>
                  <select value={billingCycle} onChange={(e) => setBillingCycle(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                    {CYCLES.map((c) => <option key={c} value={c}>{CYCLE_LABELS[c] ?? c}</option>)}
                  </select>
                </label>

                {billingCycle === "CUSTOM" && (
                  <label className="block text-sm">
                    <span className="text-zinc-600">Interval (months) *</span>
                    <input type="number" min={1} value={customIntervalMonths} onChange={(e) => setCustomIntervalMonths(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                  </label>
                )}

                <label className="block text-sm">
                  <span className="text-zinc-600">GST rate (%)</span>
                  <input type="number" min={0} max={100} step="0.01" value={gstRate} onChange={(e) => setGstRate(e.target.value)} placeholder="0" className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                </label>

                <label className="block text-sm">
                  <span className="text-zinc-600">Due days</span>
                  <input type="number" min={0} value={dueDays} onChange={(e) => setDueDays(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                </label>
              </div>

              <label className="block text-sm">
                <span className="text-zinc-600">Billing unit</span>
                <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
              </label>

              <div className="flex items-center gap-6">
                <label className="flex items-center gap-2 text-sm text-zinc-700">
                  <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} className="rounded border-zinc-300" />
                  Default plan for this product
                </label>
                <label className="flex items-center gap-2 text-sm text-zinc-700">
                  <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="rounded border-zinc-300" />
                  Active
                </label>
              </div>

              <button type="submit" disabled={saving} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50">
                {saving ? "Saving..." : "Save changes"}
              </button>
            </form>
          </Card>
        </div>
      )}

      <section className="mt-6">
        <Card title="Plan details">
          <dl className="grid grid-cols-2 gap-y-3 text-sm">
            <dt className="text-zinc-500">Product / Service</dt>
            <dd className="text-right text-zinc-700">{sp.plan.name} ({sp.plan.code})</dd>

            <dt className="text-zinc-500">Pricing basis</dt>
            <dd className="text-right text-zinc-700">{pricingLabel(sp.pricingBasis)}</dd>

            {sp.pricingBasis === "INSTALLMENT" && (
              <>
                <dt className="text-zinc-500">No. of installments</dt>
                <dd className="text-right text-zinc-700">{sp.installmentCount ?? "—"}</dd>
              </>
            )}

            <dt className="text-zinc-500">Billing cycle</dt>
            <dd className="text-right text-zinc-700">
              {sp.customIntervalMonths ? `Every ${sp.customIntervalMonths} months` : (CYCLE_LABELS[sp.billingCycle] ?? sp.billingCycle)}
            </dd>

            <dt className="text-zinc-500">Base rate</dt>
            <dd className="text-right font-medium text-zinc-900">{formatCurrency(sp.baseRate)}</dd>

            <dt className="text-zinc-500">GST rate</dt>
            <dd className="text-right text-zinc-700">{sp.gstRate != null ? `${sp.gstRate}%` : "—"}</dd>

            <dt className="text-zinc-500">Due days</dt>
            <dd className="text-right text-zinc-700">{sp.dueDays} days</dd>

            <dt className="text-zinc-500">Default</dt>
            <dd className="text-right text-zinc-700">{sp.isDefault ? "Yes" : "No"}</dd>
          </dl>
        </Card>
      </section>
    </div>
  );
}
