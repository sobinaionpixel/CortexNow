"use client";

import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, Search, X } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";

const GROUP_META: Record<string, { label: string; color: string }> = {
  PRODUCT: { label: "Product", color: "bg-blue-50 text-blue-700" },
  SERVICE: { label: "Service", color: "bg-violet-50 text-violet-700" },
  RECURRING_OFFERING: { label: "Recurring", color: "bg-emerald-50 text-emerald-700" },
};

function PlanCombobox({
  plans,
  value,
  onChange,
}: {
  plans: PlanOption[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  const selected = plans.find((p) => p.id === value) ?? null;

  const filtered = query.trim()
    ? plans.filter((p) =>
        p.name.toLowerCase().includes(query.toLowerCase()) ||
        p.code.toLowerCase().includes(query.toLowerCase())
      )
    : plans;

  const groups = ["PRODUCT", "SERVICE", "RECURRING_OFFERING"].map((g) => ({
    key: g,
    label: GROUP_META[g]?.label ?? g,
    items: filtered.filter((p) => p.catalogGroup === g),
  })).filter((g) => g.items.length > 0);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => { setOpen((v) => !v); setQuery(""); }}
        className="flex w-full items-center justify-between rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-left hover:border-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900 focus:ring-offset-1"
      >
        {selected ? (
          <span className="flex items-center gap-2 min-w-0">
            <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${GROUP_META[selected.catalogGroup]?.color ?? "bg-zinc-100 text-zinc-600"}`}>
              {GROUP_META[selected.catalogGroup]?.label ?? selected.catalogGroup}
            </span>
            <span className="truncate font-medium text-zinc-900">{selected.name}</span>
            <span className="shrink-0 font-mono text-xs text-zinc-400">{selected.code}</span>
          </span>
        ) : (
          <span className="text-zinc-400">Select item…</span>
        )}
        <ChevronDown className={`ml-2 h-4 w-4 shrink-0 text-zinc-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="absolute z-50 mt-1 w-full rounded-lg border border-zinc-200 bg-white shadow-lg">
          <div className="border-b border-zinc-100 p-2">
            <div className="flex items-center gap-2 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1.5">
              <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name or code…"
                className="flex-1 bg-transparent text-sm text-zinc-900 placeholder-zinc-400 outline-none"
              />
              {query && (
                <button type="button" onClick={() => setQuery("")}>
                  <X className="h-3.5 w-3.5 text-zinc-400 hover:text-zinc-600" />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto py-1">
            {filtered.length === 0 && (
              <p className="px-4 py-3 text-sm text-zinc-400">No items match "{query}"</p>
            )}
            {filtered.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => { onChange(p.id); setOpen(false); setQuery(""); }}
                className={`flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-zinc-50 ${value === p.id ? "bg-zinc-50" : ""}`}
              >
                <span className="flex-1 font-medium text-zinc-900">{p.name}</span>
                <span className="shrink-0 font-mono text-xs text-zinc-400">{p.code}</span>
                {value === p.id && <span className="shrink-0 text-zinc-400">✓</span>}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

interface TenantOption { id: string; name: string; status: string; }
interface PlanOption { id: string; code: string; name: string; catalogGroup: string; isActive: boolean; }
interface BillingOption {
  id: string;
  chargeType: "ONE_TIME" | "INSTALLMENT" | "RECURRING" | "CUSTOM";
  installmentCount: number | null;
  installmentFrequency: string | null;
  billingCycle: string | null;
  customIntervalMonths: number | null;
  subscriptionDurationMonths: number | null;
  rate: number | null;
  gstRate: number | null;
  isActive: boolean;
  notes: string | null;
}

const CYCLES = [
  { value: "MONTHLY", label: "Monthly" },
  { value: "QUARTERLY", label: "Quarterly" },
  { value: "HALF_YEARLY", label: "Half-yearly" },
  { value: "ANNUAL", label: "Annual" },
  { value: "CUSTOM", label: "Custom interval" },
];

type ChargeType = "ONE_TIME" | "INSTALLMENT" | "RECURRING" | "CUSTOM";

function formatCurrency(n: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(n);
}

export default function NewEngagementPage() {
  return (
    <Suspense>
      <NewEngagementForm />
    </Suspense>
  );
}

function NewEngagementForm() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [tenants, setTenants] = useState<TenantOption[]>([]);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [options, setOptions] = useState<BillingOption[]>([]);

  const [tenantId, setTenantId] = useState(searchParams.get("tenantId") ?? "");
  const [planId, setPlanId] = useState("");
  const [billingOptionId, setBillingOptionId] = useState("");

  // Pricing & payment terms (all configurable per engagement)
  const [pricingBasis, setPricingBasis] = useState("FIXED_AMOUNT");
  const [unitDescription, setUnitDescription] = useState("");
  const [chargeType, setChargeType] = useState<ChargeType>("ONE_TIME");
  const [billingCycle, setBillingCycle] = useState("MONTHLY");
  const [customIntervalValue, setCustomIntervalValue] = useState("1");
  const [customIntervalUnit, setCustomIntervalUnit] = useState("MONTHS");
  const [agreedRate, setAgreedRate] = useState("");
  const [agreedGstRate, setAgreedGstRate] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [dueDays, setDueDays] = useState("15");
  const [installmentCount, setInstallmentCount] = useState("3");
  const [installmentFreq, setInstallmentFreq] = useState("MONTHLY");
  const [installmentIntervalMonths, setInstallmentIntervalMonths] = useState("1");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [notes, setNotes] = useState("");
  const [customSchedule, setCustomSchedule] = useState<Array<{ amount: string; dueDate: string; milestone: string }>>([
    { amount: "", dueDate: "", milestone: "" },
  ]);

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch<TenantOption[]>("/schools")
      .then((rows) => setTenants(rows.filter((t) => t.status === "ACTIVE")))
      .catch(() => {});
    apiFetch<PlanOption[]>("/plans")
      .then((rows) => setPlans(rows.filter((p) => p.isActive)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!planId) { setOptions([]); setBillingOptionId(""); return; }
    apiFetch<BillingOption[]>(`/plans/${planId}/billing-options`)
      .then((rows) => {
        const active = rows.filter((o) => o.isActive);
        setOptions(active);
      })
      .catch(() => setOptions([]));
  }, [planId]);

  function applyTemplate(opt: BillingOption) {
    setBillingOptionId(opt.id);
    setChargeType(opt.chargeType);
    if (opt.billingCycle) setBillingCycle(opt.billingCycle);
    if (opt.installmentCount) setInstallmentCount(String(opt.installmentCount));
    if (opt.installmentFrequency) setInstallmentFreq(opt.installmentFrequency);
    if (opt.customIntervalMonths) setCustomIntervalValue(String(opt.customIntervalMonths));
    if (opt.rate != null) setAgreedRate(String(opt.rate));
    if (opt.gstRate != null) setAgreedGstRate(String(opt.gstRate));
  }

  function addScheduleEntry() {
    setCustomSchedule((s) => [...s, { amount: "", dueDate: "", milestone: "" }]);
  }
  function removeScheduleEntry(i: number) {
    setCustomSchedule((s) => s.filter((_, idx) => idx !== i));
  }
  function updateScheduleEntry(i: number, field: "amount" | "dueDate" | "milestone", value: string) {
    setCustomSchedule((s) => s.map((e, idx) => (idx === i ? { ...e, [field]: value } : e)));
  }

  const rateNum = Number(agreedRate) || 0;
  const qty = Number(quantity) || 1;
  const isFixed = pricingBasis === "FIXED_AMOUNT";
  const agreedTotal = isFixed ? rateNum : rateNum * qty;
  const unitLabel = unitDescription || "unit";

  function getCustomIntervalMonths(): number {
    const v = Number(customIntervalValue) || 1;
    if (customIntervalUnit === "YEARS") return v * 12;
    if (customIntervalUnit === "QUARTERS") return v * 3;
    return v;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!tenantId) { setError("Select a customer."); return; }
    if (!planId) { setError("Select a product or service."); return; }
    if (!agreedRate || Number(agreedRate) <= 0) { setError("Enter an agreed rate greater than zero."); return; }
    if (!startDate) { setError("Enter a start date."); return; }

    if (chargeType === "CUSTOM" && customSchedule.length > 0) {
      for (let i = 0; i < customSchedule.length; i++) {
        if (!customSchedule[i].amount || Number(customSchedule[i].amount) <= 0) {
          setError(`Payment ${i + 1}: enter a valid amount.`); return;
        }
        if (!customSchedule[i].dueDate) {
          setError(`Payment ${i + 1}: enter a due date.`); return;
        }
      }
    }

    setSaving(true);
    try {
      const eng = await apiFetch<{ id: string }>("/engagements", {
        method: "POST",
        body: JSON.stringify({
          tenantId,
          planId,
          billingOptionId: billingOptionId || undefined,
          pricingBasis,
          unitDescription: pricingBasis === "PER_UNIT" ? unitDescription.trim() || undefined : undefined,
          chargeType,
          billingCycle: (chargeType === "RECURRING" || chargeType === "CUSTOM") ? billingCycle : undefined,
          customIntervalMonths: (chargeType === "RECURRING" || chargeType === "CUSTOM") && billingCycle === "CUSTOM"
            ? getCustomIntervalMonths() : undefined,
          agreedRate: Number(agreedRate),
          agreedGstRate: agreedGstRate ? Number(agreedGstRate) : undefined,
          quantity: pricingBasis === "PER_UNIT" ? Number(quantity) || 1 : 1,
          dueDays: Number(dueDays) || 15,
          installmentCount: chargeType === "INSTALLMENT" ? Number(installmentCount) : undefined,
          installmentFrequency: chargeType === "INSTALLMENT" ? installmentFreq : undefined,
          installmentIntervalMonths: chargeType === "INSTALLMENT" && installmentFreq === "CUSTOM"
            ? Number(installmentIntervalMonths) : undefined,
          startDate,
          endDate: endDate || undefined,
          notes: notes.trim() || undefined,
          customPaymentSchedule: chargeType === "CUSTOM" && customSchedule.length > 0
            ? customSchedule.map((e) => ({ amount: Number(e.amount), dueDate: e.dueDate, milestone: e.milestone.trim() || undefined }))
            : undefined,
        }),
      });
      router.replace(`/engagements/${eng.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create subscription.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-2xl flex-1 px-6 py-8">
      <h1 className="text-2xl font-semibold text-zinc-900">Create subscription</h1>
      <p className="mt-1 text-sm text-zinc-500">Create a customer subscription for a product or service. Pricing and payment terms are configured here, independent of the catalog.</p>

      <div className="mt-6 space-y-4">
        <Card title="Customer & product">
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

            <label className="block text-sm">
              <span className="text-zinc-600">Customer *</span>
              <select value={tenantId} onChange={(e) => setTenantId(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                <option value="">Select customer…</option>
                {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>

            <div className="block text-sm">
              <span className="text-zinc-600">Product / Service *</span>
              <div className="mt-1">
                <PlanCombobox
                  plans={plans}
                  value={planId}
                  onChange={(id) => { setPlanId(id); setBillingOptionId(""); }}
                />
              </div>
            </div>

            {planId && options.length > 0 && (
              <div>
                <p className="text-sm text-zinc-600">Pre-fill from template <span className="text-zinc-400">(optional — you can still change any field below)</span></p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {options.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => applyTemplate(opt)}
                      className={`rounded-md border px-3 py-1.5 text-xs font-medium ${billingOptionId === opt.id ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300 text-zinc-700 hover:bg-zinc-50"}`}
                    >
                      {opt.chargeType === "ONE_TIME" ? "One-time" : opt.chargeType === "INSTALLMENT" ? `${opt.installmentCount}× installments` : opt.chargeType === "CUSTOM" ? "Custom" : `Recurring · ${opt.billingCycle ?? ""}`}
                      {opt.rate != null ? ` · ₹${opt.rate}` : ""}
                    </button>
                  ))}
                  {billingOptionId && (
                    <button type="button" onClick={() => setBillingOptionId("")} className="rounded-md border border-zinc-200 px-3 py-1.5 text-xs text-zinc-500 hover:bg-zinc-50">
                      Clear template
                    </button>
                  )}
                </div>
              </div>
            )}

            <hr className="border-zinc-100" />

            <p className="text-sm font-medium text-zinc-900">Pricing</p>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="text-zinc-600">Pricing basis *</span>
                <select value={pricingBasis} onChange={(e) => setPricingBasis(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                  <option value="FIXED_AMOUNT">Fixed amount</option>
                  <option value="PER_UNIT">Per unit</option>
                  <option value="PER_SERVICE">Per service</option>
                  <option value="CUSTOM">Custom</option>
                </select>
              </label>
              {pricingBasis === "PER_UNIT" && (
                <label className="block text-sm">
                  <span className="text-zinc-600">Unit description</span>
                  <input value={unitDescription} onChange={(e) => setUnitDescription(e.target.value)} placeholder="e.g. Student, User, License" className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                </label>
              )}
              <label className="block text-sm">
                <span className="text-zinc-600">
                  {chargeType === "INSTALLMENT" || chargeType === "CUSTOM" ? "Total agreed amount (INR) *" : isFixed ? "Agreed amount (INR) *" : `Rate per ${unitLabel} (INR) *`}
                </span>
                <input type="number" min={0} step="0.01" value={agreedRate} onChange={(e) => setAgreedRate(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
              </label>
              <label className="block text-sm">
                <span className="text-zinc-600">GST rate (%)</span>
                <input type="number" min={0} max={100} step="0.01" value={agreedGstRate} onChange={(e) => setAgreedGstRate(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" placeholder="0" />
              </label>
              {pricingBasis === "PER_UNIT" && (
                <label className="block text-sm">
                  <span className="text-zinc-600">{`${unitLabel.charAt(0).toUpperCase() + unitLabel.slice(1)} count`}</span>
                  <input type="number" min={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                </label>
              )}
              <label className="block text-sm">
                <span className="text-zinc-600">Due days</span>
                <input type="number" min={0} value={dueDays} onChange={(e) => setDueDays(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
              </label>
            </div>

            {pricingBasis === "PER_UNIT" && rateNum > 0 && (
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-700">
                <span className="font-medium">Total: </span>
                <strong>{formatCurrency(agreedTotal)}</strong>
                <span className="text-zinc-500"> ({formatCurrency(rateNum)} × {qty} {unitLabel}{qty !== 1 ? "s" : ""})</span>
              </div>
            )}

            <hr className="border-zinc-100" />

            <p className="text-sm font-medium text-zinc-900">Payment arrangement</p>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="text-zinc-600">How to charge *</span>
                <select value={chargeType} onChange={(e) => setChargeType(e.target.value as ChargeType)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                  <option value="ONE_TIME">One-time payment</option>
                  <option value="INSTALLMENT">Installment plan</option>
                  <option value="RECURRING">Recurring payment</option>
                  <option value="CUSTOM">Custom payment schedule</option>
                </select>
              </label>

              {chargeType === "INSTALLMENT" && (
                <>
                  <label className="block text-sm">
                    <span className="text-zinc-600">Number of installments *</span>
                    <input type="number" min={2} max={120} value={installmentCount} onChange={(e) => setInstallmentCount(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                  </label>
                  <label className="block text-sm">
                    <span className="text-zinc-600">Frequency</span>
                    <select value={installmentFreq} onChange={(e) => setInstallmentFreq(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                      {CYCLES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                    </select>
                  </label>
                  {installmentFreq === "CUSTOM" && (
                    <label className="block text-sm">
                      <span className="text-zinc-600">Interval (months)</span>
                      <input type="number" min={1} value={installmentIntervalMonths} onChange={(e) => setInstallmentIntervalMonths(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                    </label>
                  )}
                </>
              )}

              {(chargeType === "RECURRING" || chargeType === "CUSTOM") && (
                <label className="block text-sm">
                  <span className="text-zinc-600">{chargeType === "CUSTOM" ? "Charge frequency" : "Billing frequency"}</span>
                  <select value={billingCycle} onChange={(e) => setBillingCycle(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                    {chargeType === "CUSTOM" && <option value="ONE_TIME">One-time only</option>}
                    {CYCLES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                  </select>
                </label>
              )}

              {(chargeType === "RECURRING" || chargeType === "CUSTOM") && billingCycle === "CUSTOM" && (
                <label className="block text-sm">
                  <span className="text-zinc-600">Custom interval *</span>
                  <div className="mt-1 flex gap-2">
                    <input type="number" min={1} value={customIntervalValue} onChange={(e) => setCustomIntervalValue(e.target.value)} className="w-20 rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                    <select value={customIntervalUnit} onChange={(e) => setCustomIntervalUnit(e.target.value)} className="flex-1 rounded-md border border-zinc-300 px-3 py-2 text-sm">
                      <option value="MONTHS">Month(s)</option>
                      <option value="QUARTERS">Quarter(s) (3 months each)</option>
                      <option value="YEARS">Year(s) (12 months each)</option>
                    </select>
                  </div>
                </label>
              )}
            </div>

            {chargeType === "INSTALLMENT" && Number(installmentCount) > 1 && rateNum > 0 && (
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-sm text-zinc-700">
                <p className="font-medium">Installment preview</p>
                <p className="mt-1 text-zinc-500">
                  {installmentCount} payments of approximately{" "}
                  <strong>{formatCurrency(Math.floor(rateNum * 100 / Number(installmentCount)) / 100)}</strong>
                  {" "}each ({CYCLES.find(c => c.value === installmentFreq)?.label ?? installmentFreq} frequency).
                </p>
              </div>
            )}

            {chargeType === "CUSTOM" && (
              <div className="space-y-3 rounded-lg border border-zinc-200 p-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium text-zinc-900">Payment schedule</p>
                  <button type="button" onClick={addScheduleEntry} className="rounded-md border border-zinc-300 px-3 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50">
                    + Add payment
                  </button>
                </div>
                {rateNum > 0 && (
                  <p className="text-xs text-zinc-500">
                    Agreed total: <strong>{formatCurrency(rateNum)}</strong> · Scheduled:{" "}
                    <strong>{formatCurrency(customSchedule.reduce((s, e) => s + (Number(e.amount) || 0), 0))}</strong>
                  </p>
                )}
                {customSchedule.map((entry, i) => (
                  <div key={i} className="grid grid-cols-[1fr_1fr_2fr_auto] gap-2 items-end">
                    <label className="block text-sm">
                      {i === 0 && <span className="text-zinc-600 text-xs">Amount (INR) *</span>}
                      <input type="number" min={0} step="0.01" value={entry.amount} onChange={(e) => updateScheduleEntry(i, "amount", e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1.5 text-sm" placeholder="0.00" />
                    </label>
                    <label className="block text-sm">
                      {i === 0 && <span className="text-zinc-600 text-xs">Due date *</span>}
                      <input type="date" value={entry.dueDate} onChange={(e) => updateScheduleEntry(i, "dueDate", e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1.5 text-sm" />
                    </label>
                    <label className="block text-sm">
                      {i === 0 && <span className="text-zinc-600 text-xs">Milestone / description</span>}
                      <input value={entry.milestone} onChange={(e) => updateScheduleEntry(i, "milestone", e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1.5 text-sm" placeholder="e.g. Advance payment" />
                    </label>
                    <button type="button" onClick={() => removeScheduleEntry(i)} disabled={customSchedule.length === 1} className="mb-0.5 rounded-md px-2 py-1.5 text-xs text-red-600 hover:bg-red-50 disabled:opacity-30">
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}

            <hr className="border-zinc-100" />

            <p className="text-sm font-medium text-zinc-900">Agreement period</p>
            <div className="grid grid-cols-2 gap-4">
              <label className="block text-sm">
                <span className="text-zinc-600">Start date *</span>
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
              </label>
              <label className="block text-sm">
                <span className="text-zinc-600">End date (blank = open-ended)</span>
                <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
              </label>
            </div>

            <label className="block text-sm">
              <span className="text-zinc-600">Notes</span>
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
            </label>

            <div className="flex gap-3">
              <button type="submit" disabled={saving} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50">
                {saving ? "Creating…" : "Create agreement"}
              </button>
              <button type="button" onClick={() => router.back()} className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
                Cancel
              </button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
