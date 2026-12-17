"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

interface PlanDetail {
  id: string;
  code: string;
  name: string;
  description: string | null;
  catalogGroup: "PRODUCT" | "SERVICE" | "RECURRING_OFFERING";
  categoryLabel: string | null;
  sacCode: string | null;
  isActive: boolean;
  billingOptions: BillingOption[];
  engagementCount?: number;
  subscriptionCount?: number;
}

interface BillingOption {
  id: string;
  chargeType: "ONE_TIME" | "INSTALLMENT" | "RECURRING" | "CUSTOM";
  installmentCount: number | null;
  installmentFrequency: string | null;
  installmentIntervalMonths: number | null;
  billingCycle: string | null;
  subscriptionDurationMonths: number | null;
  customIntervalMonths: number | null;
  rate: number | null;
  gstRate: number | null;
  isActive: boolean;
  notes: string | null;
}

const GROUP_LABELS: Record<string, string> = {
  PRODUCT: "Product",
  SERVICE: "Service",
  RECURRING_OFFERING: "Recurring offering",
};

const CYCLES = [
  { value: "MONTHLY", label: "Monthly" },
  { value: "QUARTERLY", label: "Quarterly" },
  { value: "HALF_YEARLY", label: "Half-yearly" },
  { value: "ANNUAL", label: "Annual" },
  { value: "CUSTOM", label: "Custom interval" },
];

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(amount);
}

export default function PlanDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [plan, setPlan] = useState<PlanDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const filter = useDataTableFilter();

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [categoryLabel, setCategoryLabel] = useState("");
  const [catalogGroup, setCatalogGroup] = useState("SERVICE");
  const [sacCode, setSacCode] = useState("");
  const [description, setDescription] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  const [options, setOptions] = useState<BillingOption[]>([]);
  const [showOptForm, setShowOptForm] = useState(false);
  const [optChargeType, setOptChargeType] = useState<"ONE_TIME" | "INSTALLMENT" | "RECURRING" | "CUSTOM">("ONE_TIME");
  const [optInstallmentCount, setOptInstallmentCount] = useState("3");
  const [optInstallmentFreq, setOptInstallmentFreq] = useState("MONTHLY");
  const [optInstallmentInterval, setOptInstallmentInterval] = useState("1");
  const [optBillingCycle, setOptBillingCycle] = useState("MONTHLY");
  const [optDurationMonths, setOptDurationMonths] = useState("");
  const [optCustomInterval, setOptCustomInterval] = useState("1");
  const [optRate, setOptRate] = useState("");
  const [optGstRate, setOptGstRate] = useState("");
  const [optNotes, setOptNotes] = useState("");
  const [optError, setOptError] = useState<string | null>(null);
  const [optSaving, setOptSaving] = useState(false);

  const load = useCallback(() => {
    apiFetch<PlanDetail>(`/plans/${id}`)
      .then((p) => {
        setPlan(p);
        setCode(p.code);
        setName(p.name);
        setCategoryLabel(p.categoryLabel ?? "");
        setDescription(p.description ?? "");
        setCatalogGroup(p.catalogGroup);
        setSacCode(p.sacCode ?? "");
        setIsActive(p.isActive);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) { router.push("/login"); return; }
        setError(err instanceof ApiError ? err.message : "Could not load this item.");
      });
  }, [id, router]);

  const loadOptions = useCallback(() => {
    apiFetch<BillingOption[]>(`/plans/${id}/billing-options`)
      .then(setOptions)
      .catch(() => {});
  }, [id]);

  useEffect(() => {
    load();
    loadOptions();
  }, [load, loadOptions]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!plan) return;
    setEditError(null);
    if (!code.trim() || !name.trim()) { setEditError("Code and name are required."); return; }
    setEditSaving(true);
    try {
      await apiFetch(`/plans/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          code: code.trim(),
          name: name.trim(),
          description: description.trim(),
          catalogGroup,
          categoryLabel: categoryLabel.trim(),
          sacCode: sacCode.trim(),
          isActive,
        }),
      });
      setEditing(false);
      load();
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : "Could not save.");
    } finally {
      setEditSaving(false);
    }
  }

  async function handleAddOption(e: FormEvent) {
    e.preventDefault();
    setOptError(null);
    setOptSaving(true);
    try {
      await apiFetch(`/plans/${id}/billing-options`, {
        method: "POST",
        body: JSON.stringify({
          chargeType: optChargeType,
          installmentCount: optChargeType === "INSTALLMENT" ? Number(optInstallmentCount) : undefined,
          installmentFrequency: optChargeType === "INSTALLMENT" ? optInstallmentFreq : undefined,
          installmentIntervalMonths: optChargeType === "INSTALLMENT" && optInstallmentFreq === "CUSTOM" ? Number(optInstallmentInterval) : undefined,
          billingCycle: optChargeType === "RECURRING" ? optBillingCycle : undefined,
          subscriptionDurationMonths: optChargeType === "RECURRING" && optDurationMonths ? Number(optDurationMonths) : undefined,
          customIntervalMonths: optChargeType === "RECURRING" && optBillingCycle === "CUSTOM" ? Number(optCustomInterval) : undefined,
          rate: optRate ? Number(optRate) : undefined,
          gstRate: optGstRate ? Number(optGstRate) : undefined,
          notes: optNotes || undefined,
        }),
      });
      setShowOptForm(false);
      setOptRate(""); setOptGstRate(""); setOptNotes(""); setOptInstallmentCount("3");
      loadOptions();
    } catch (err) {
      setOptError(err instanceof ApiError ? err.message : "Could not save billing option.");
    } finally {
      setOptSaving(false);
    }
  }

  async function handleToggleOption(opt: BillingOption) {
    try {
      await apiFetch(`/plans/${id}/billing-options/${opt.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !opt.isActive }),
      });
      loadOptions();
    } catch { /* ignore */ }
  }

  async function handleDeleteOption(opt: BillingOption) {
    if (!confirm("Delete this billing option?")) return;
    try {
      await apiFetch(`/plans/${id}/billing-options/${opt.id}`, { method: "DELETE" });
      loadOptions();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : "Could not delete.");
    }
  }

  if (error) return <div className="flex flex-1 items-center justify-center"><p className="text-sm text-red-600">{error}</p></div>;
  if (!plan) return <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Loading...</div>;

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">
      <header className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold text-zinc-900">{plan.name}</h1>
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${plan.isActive ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-500"}`}>
              {plan.isActive ? "Active" : "Inactive"}
            </span>
          </div>
          <p className="mt-1 text-sm text-zinc-500">
            Code <span className="font-medium text-zinc-700">{plan.code}</span> · {GROUP_LABELS[plan.catalogGroup]}
            {plan.categoryLabel ? ` · ${plan.categoryLabel}` : ""}
          </p>
          {plan.description && <p className="mt-2 text-sm text-zinc-600">{plan.description}</p>}
        </div>
        <button
          onClick={() => setEditing((v) => !v)}
          className="rounded-md border border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
        >
          {editing ? "Close" : "Edit"}
        </button>
      </header>

      {editing && (
        <div className="mt-6">
          <Card title="Edit catalog item">
            <form onSubmit={handleSave} className="space-y-4">
              {editError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{editError}</p>}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="text-zinc-600">Catalog type</span>
                  <select value={catalogGroup} onChange={(e) => setCatalogGroup(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                    <option value="PRODUCT">Product</option>
                    <option value="SERVICE">Service</option>
                    <option value="RECURRING_OFFERING">Recurring offering</option>
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Code *</span>
                  <input value={code} onChange={(e) => setCode(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Name *</span>
                  <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Category</span>
                  <input value={categoryLabel} onChange={(e) => setCategoryLabel(e.target.value)} placeholder="e.g. SaaS, Consulting" className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">SAC / HSN code</span>
                  <input value={sacCode} onChange={(e) => setSacCode(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                </label>
              </div>
              <label className="block text-sm">
                <span className="text-zinc-600">Description</span>
                <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
              </label>
              <label className="flex items-center gap-2 text-sm text-zinc-700">
                <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> Active
              </label>
              <button type="submit" disabled={editSaving} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50">
                {editSaving ? "Saving..." : "Save changes"}
              </button>
            </form>
          </Card>
        </div>
      )}

      <section className="mt-6">
        <Card title="Catalog details">
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-zinc-500">Type</dt><dd className="text-right text-zinc-700">{GROUP_LABELS[plan.catalogGroup]}</dd>
            <dt className="text-zinc-500">Category</dt><dd className="text-right text-zinc-700">{plan.categoryLabel || "—"}</dd>
            <dt className="text-zinc-500">SAC / HSN</dt><dd className="text-right text-zinc-700">{plan.sacCode ?? "—"}</dd>
          </dl>
          <p className="mt-4 text-xs text-zinc-400">Pricing and payment terms are configured per customer when creating a billing agreement.</p>
        </Card>
      </section>

      <section className="mt-8">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-zinc-900">Billing options ({options.length})</h2>
          <button
            onClick={() => setShowOptForm((v) => !v)}
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
          >
            {showOptForm ? "Cancel" : "Add option"}
          </button>
        </div>
        <p className="mt-1 text-sm text-zinc-500">
          Reusable payment templates for this item — these pre-fill the billing agreement form when setting up a customer.
        </p>

        {showOptForm && (
          <div className="mt-4">
            <Card title="New billing option">
              <form onSubmit={handleAddOption} className="space-y-4">
                {optError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{optError}</p>}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block text-sm">
                    <span className="text-zinc-600">Payment type *</span>
                    <select
                      value={optChargeType}
                      onChange={(e) => setOptChargeType(e.target.value as "ONE_TIME" | "INSTALLMENT" | "RECURRING" | "CUSTOM")}
                      className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm"
                    >
                      <option value="ONE_TIME">One-time payment</option>
                      <option value="INSTALLMENT">Installment plan</option>
                      <option value="RECURRING">Recurring / subscription</option>
                      <option value="CUSTOM">Custom payment</option>
                    </select>
                  </label>

                  {optChargeType === "INSTALLMENT" && (
                    <>
                      <label className="block text-sm">
                        <span className="text-zinc-600">Number of installments *</span>
                        <input type="number" min={2} max={120} value={optInstallmentCount} onChange={(e) => setOptInstallmentCount(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                      </label>
                      <label className="block text-sm">
                        <span className="text-zinc-600">Installment frequency</span>
                        <select value={optInstallmentFreq} onChange={(e) => setOptInstallmentFreq(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                          {CYCLES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                        </select>
                      </label>
                      {optInstallmentFreq === "CUSTOM" && (
                        <label className="block text-sm">
                          <span className="text-zinc-600">Interval (months)</span>
                          <input type="number" min={1} value={optInstallmentInterval} onChange={(e) => setOptInstallmentInterval(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                        </label>
                      )}
                    </>
                  )}

                  {optChargeType === "RECURRING" && (
                    <>
                      <label className="block text-sm">
                        <span className="text-zinc-600">Billing frequency *</span>
                        <select value={optBillingCycle} onChange={(e) => setOptBillingCycle(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                          {CYCLES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                        </select>
                      </label>
                      {optBillingCycle === "CUSTOM" && (
                        <label className="block text-sm">
                          <span className="text-zinc-600">Custom interval (months)</span>
                          <input type="number" min={1} value={optCustomInterval} onChange={(e) => setOptCustomInterval(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                        </label>
                      )}
                      <label className="block text-sm">
                        <span className="text-zinc-600">Duration (months, blank = open-ended)</span>
                        <input type="number" min={1} value={optDurationMonths} onChange={(e) => setOptDurationMonths(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                      </label>
                    </>
                  )}

                  <label className="block text-sm">
                    <span className="text-zinc-600">Suggested rate (INR, optional)</span>
                    <input type="number" min={0} step="0.01" value={optRate} onChange={(e) => setOptRate(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                  </label>
                  <label className="block text-sm">
                    <span className="text-zinc-600">GST rate (%)</span>
                    <input type="number" min={0} max={100} step="0.01" value={optGstRate} onChange={(e) => setOptGstRate(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                  </label>
                </div>
                <label className="block text-sm">
                  <span className="text-zinc-600">Notes</span>
                  <input value={optNotes} onChange={(e) => setOptNotes(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                </label>
                <button type="submit" disabled={optSaving} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50">
                  {optSaving ? "Saving..." : "Add billing option"}
                </button>
              </form>
            </Card>
          </div>
        )}

        <div className="mt-4 space-y-3">
          {options.length === 0 && !showOptForm && (
            <p className="text-sm text-zinc-400">No billing options configured yet. Add one above to create a reusable payment template.</p>
          )}
          {options.map((opt) => (
            <div key={opt.id} className={`rounded-lg border px-4 py-3 ${opt.isActive ? "border-zinc-200 bg-white" : "border-zinc-100 bg-zinc-50 opacity-60"}`}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${
                    opt.chargeType === "ONE_TIME" ? "bg-blue-50 text-blue-700" :
                    opt.chargeType === "INSTALLMENT" ? "bg-amber-50 text-amber-700" :
                    opt.chargeType === "CUSTOM" ? "bg-purple-50 text-purple-700" :
                    "bg-emerald-50 text-emerald-700"
                  }`}>
                    {opt.chargeType === "ONE_TIME" ? "One-time" : opt.chargeType === "INSTALLMENT" ? "Installment" : opt.chargeType === "CUSTOM" ? "Custom" : "Recurring"}
                  </span>
                  <p className="mt-1 text-sm text-zinc-700">
                    {opt.chargeType === "INSTALLMENT" && opt.installmentCount && (
                      <>{opt.installmentCount} installments
                        {opt.installmentFrequency ? ` · ${CYCLES.find(c => c.value === opt.installmentFrequency)?.label ?? opt.installmentFrequency}` : ""}
                      </>
                    )}
                    {opt.chargeType === "RECURRING" && (
                      <>{CYCLES.find(c => c.value === opt.billingCycle)?.label ?? opt.billingCycle ?? "—"}
                        {opt.subscriptionDurationMonths ? ` · ${opt.subscriptionDurationMonths} months` : " · Open-ended"}
                      </>
                    )}
                    {opt.chargeType === "ONE_TIME" && "Single payment"}
                    {opt.chargeType === "CUSTOM" && "Custom schedule"}
                  </p>
                  {(opt.rate != null || opt.gstRate != null) && (
                    <p className="mt-0.5 text-xs text-zinc-500">
                      {opt.rate != null ? `Rate: ${formatCurrency(opt.rate)}` : ""}
                      {opt.rate != null && opt.gstRate != null ? " · " : ""}
                      {opt.gstRate != null ? `GST: ${opt.gstRate}%` : ""}
                    </p>
                  )}
                  {opt.notes && <p className="mt-0.5 text-xs text-zinc-400">{opt.notes}</p>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => handleToggleOption(opt)}
                    className="rounded-md border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-50"
                  >
                    {opt.isActive ? "Deactivate" : "Activate"}
                  </button>
                  <button
                    onClick={() => handleDeleteOption(opt)}
                    className="rounded-md border border-red-100 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
