"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";

interface TenantOption { id: string; name: string; status: string; }
interface PlanOption { id: string; code: string; name: string; catalogGroup: string; isActive: boolean; }
interface SubscriptionPlanOption {
  id: string;
  name: string;
  pricingBasis: string;
  billingCycle: string;
  customIntervalMonths: number | null;
  installmentCount: number | null;
  baseRate: number;
  gstRate: number | null;
  dueDays: number;
  isDefault: boolean;
  isActive: boolean;
  defaultPaymentSchedule?: { frequency: string; intervalDays?: number; payments: Array<{ amount: string; dueDate: string }> } | null;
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
  const catalogGroup = searchParams.get("catalogGroup");

  const [tenants, setTenants] = useState<TenantOption[]>([]);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [subscriptionPlans, setSubscriptionPlans] = useState<SubscriptionPlanOption[]>([]);
  const [subscriptionPlanId, setSubscriptionPlanId] = useState("");

  const [tenantId, setTenantId] = useState(searchParams.get("tenantId") ?? "");
  const [planId, setPlanId] = useState("");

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
  const [intervalDays, setIntervalDays] = useState("1");
  const [scheduleRows, setScheduleRows] = useState<Array<{ amount: string; dueDate: string; milestone: string }>>([
    { amount: "", dueDate: "", milestone: "" },
  ]);

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch<TenantOption[]>("/schools")
      .then((rows) => setTenants(rows.filter((t) => t.status === "ACTIVE")))
      .catch(() => {});
    apiFetch<PlanOption[]>("/plans")
      .then((rows) => {
        setPlans(rows.filter((p) => p.isActive && (!catalogGroup || p.catalogGroup === catalogGroup)));
      })
      .catch(() => {});
  }, [catalogGroup]);

  useEffect(() => {
    if (!planId || catalogGroup === "PRODUCT") {
      setSubscriptionPlans([]);
      setSubscriptionPlanId("");
      return;
    }
    let current = true;
    apiFetch<SubscriptionPlanOption[]>(`/subscription-plans/by-plan/${planId}`)
      .then((rows) => {
        if (!current) return;
        const active = rows.filter((r) => r.isActive);
        setSubscriptionPlans(active);
        const def = active.find((r) => r.isDefault);
        if (def) applySubscriptionPlan(def);
      })
      .catch(() => { if (current) setSubscriptionPlans([]); });
    return () => { current = false; };
  }, [planId, catalogGroup]);

  function applySubscriptionPlan(sp: SubscriptionPlanOption) {
    setSubscriptionPlanId(sp.id);
    const installment = sp.pricingBasis === "INSTALLMENT";
    if (sp.pricingBasis === "ONE_TIME" || installment) {
      setPricingBasis("FIXED_AMOUNT");
    } else {
      setPricingBasis(sp.pricingBasis);
    }
    setChargeType(installment ? "INSTALLMENT" : sp.pricingBasis === "ONE_TIME" ? "ONE_TIME" : "RECURRING");
    if (installment) setInstallmentCount(String(sp.installmentCount ?? 3));
    setBillingCycle(sp.billingCycle);
    if (sp.customIntervalMonths) setCustomIntervalValue(String(sp.customIntervalMonths));
    setAgreedRate(String(sp.baseRate));
    setAgreedGstRate(sp.gstRate == null ? "" : String(sp.gstRate));
    setDueDays(String(sp.dueDays));
    if (sp.defaultPaymentSchedule?.payments?.length) {
      setChargeType("CUSTOM");
      const saved = sp.defaultPaymentSchedule;
      setScheduleRows(saved.payments.map((p) => ({ amount: String(p.amount), dueDate: p.dueDate, milestone: "" })));
      if (saved.frequency === "DAYS") {
        setBillingCycle("DAYS");
        setIntervalDays(String(saved.intervalDays ?? 1));
      } else if (saved.frequency === "DATES") {
        setBillingCycle("DATES");
      } else {
        setBillingCycle(saved.frequency);
      }
    }
  }

  const byDays = chargeType === "CUSTOM" && billingCycle === "DAYS";
  const byDate = chargeType === "CUSTOM" && (billingCycle === "DATES" || byDays);
  const days = Number(intervalDays);
  const validDays = Number.isSafeInteger(days) && days > 0;
  // Use the same calendar dates for the preview, validation and submission.
  const customSchedule = scheduleRows.map((row, index) => {
    if (!byDays || index === 0) return row;
    const first = scheduleRows[0].dueDate;
    if (!first || !validDays) return { ...row, dueDate: "" };
    const date = new Date(first);
    date.setUTCDate(date.getUTCDate() + index * days);
    const dueDate = date.getUTCFullYear() <= 9999 ? date.toISOString().slice(0, 10) : "";
    return { ...row, dueDate };
  });

  function addScheduleEntry() {
    setScheduleRows((rows) => [...rows, { amount: "", dueDate: "", milestone: "" }]);
  }
  function removeScheduleEntry(i: number) {
    setScheduleRows(customSchedule.filter((_, idx) => idx !== i));
  }
  function updateScheduleEntry(i: number, field: "amount" | "dueDate" | "milestone", value: string) {
    setScheduleRows((rows) => rows.map((row, idx) => (idx === i ? { ...row, [field]: value } : row)));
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

    if (byDays && !validDays) { setError("Enter a positive whole number of days."); return; }
    const hasScheduleEntries = chargeType === "CUSTOM" && customSchedule.some(
      (row) => row.amount.trim() !== "" || row.dueDate !== "" || row.milestone.trim() !== "",
    );
    if (chargeType === "CUSTOM" && (byDate || hasScheduleEntries)) {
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
          subscriptionPlanId: subscriptionPlanId || undefined,
          pricingBasis,
          unitDescription: pricingBasis === "PER_UNIT" ? unitDescription.trim() || undefined : undefined,
          chargeType,
          billingCycle: !byDate && (chargeType === "RECURRING" || chargeType === "CUSTOM") ? billingCycle : undefined,
          customIntervalMonths: !byDate && (chargeType === "RECURRING" || chargeType === "CUSTOM") && billingCycle === "CUSTOM"
            ? getCustomIntervalMonths() : undefined,
          agreedRate: Number(agreedRate),
          agreedGstRate: agreedGstRate ? Number(agreedGstRate) : undefined,
          quantity: !isFixed ? Number(quantity) : 1,
          dueDays: dueDays === "" ? 15 : Number(dueDays),
          installmentCount: chargeType === "INSTALLMENT" ? Number(installmentCount) : undefined,
          installmentFrequency: chargeType === "INSTALLMENT" ? installmentFreq : undefined,
          installmentIntervalMonths: chargeType === "INSTALLMENT" && installmentFreq === "CUSTOM"
            ? Number(installmentIntervalMonths) : undefined,
          startDate,
          endDate: chargeType === "ONE_TIME" ? undefined : endDate || undefined,
          notes: notes.trim() || undefined,
          customPaymentSchedule: chargeType === "CUSTOM" && (byDate || hasScheduleEntries) && customSchedule.length > 0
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
        <Card title={catalogGroup === "SERVICE" ? "Customer & service" : catalogGroup === "PRODUCT" ? "Customer & product" : "Customer & product / service"}>
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

            <label className="block text-sm">
              <span className="text-zinc-600">Customer *</span>
              <select value={tenantId} onChange={(e) => setTenantId(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                <option value="">Select customer…</option>
                {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>

            <label className="block text-sm">
              <span className="text-zinc-600">{catalogGroup === "SERVICE" ? "Service" : catalogGroup === "PRODUCT" ? "Product" : "Product / Service"} *</span>
              <select
                value={planId}
                onChange={(e) => {
                  setPlanId(e.target.value);
                  setSubscriptionPlans([]);
                  setSubscriptionPlanId("");
                }}
                className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-zinc-900"
              >
                <option value="">Select item…</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
                ))}
              </select>
            </label>

            {catalogGroup !== "PRODUCT" && planId && subscriptionPlans.length > 0 && (
              <div>
                <p className="text-sm text-zinc-600">Subscription plan <span className="text-zinc-400">(default auto-applied — you can switch or override fields below)</span></p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {subscriptionPlans.map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => applySubscriptionPlan(sp)}
                      className={`rounded-md border px-3 py-1.5 text-xs font-medium ${subscriptionPlanId === sp.id ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300 text-zinc-700 hover:bg-zinc-50"}`}
                    >
                      {sp.name} · {sp.billingCycle === "CUSTOM" ? `Every ${sp.customIntervalMonths}m` : sp.billingCycle.charAt(0) + sp.billingCycle.slice(1).toLowerCase()} · ₹{sp.baseRate}
                      {sp.isDefault && " ★"}
                    </button>
                  ))}
                  {subscriptionPlanId && (
                    <button type="button" onClick={() => setSubscriptionPlanId("")} className="rounded-md border border-zinc-200 px-3 py-1.5 text-xs text-zinc-500 hover:bg-zinc-50">
                      Clear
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
                  {chargeType === "INSTALLMENT" || chargeType === "CUSTOM"
                    ? "Total agreed amount (INR) *"
                    : isFixed
                      ? chargeType === "RECURRING" ? "Amount per billing cycle (INR) *" : "Agreed amount (INR) *"
                      : `Rate per ${unitLabel} (INR) *`}
                </span>
                <input type="number" min={0} step="0.01" value={agreedRate} onChange={(e) => setAgreedRate(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
              </label>
              <label className="block text-sm">
                <span className="text-zinc-600">GST rate (%)</span>
                <input type="number" min={0} max={100} step="0.01" value={agreedGstRate} onChange={(e) => setAgreedGstRate(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" placeholder="0" />
              </label>
              {pricingBasis === "PER_UNIT" && (
                <label className="block text-sm">
                  <span className="text-zinc-600">Unit count</span>
                  <input type="number" min={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                </label>
              )}
              <label className="block text-sm">
                <span className="text-zinc-600">Due days</span>
                <input type="number" min={0} value={dueDays} onChange={(e) => setDueDays(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
              </label>
            </div>

            {pricingBasis === "PER_UNIT" && rateNum > 0 && qty > 0 && (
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
                <select value={chargeType} onChange={(e) => {
                  const next = e.target.value as ChargeType;
                  setChargeType(next);
                  if (next === "RECURRING" && subscriptionPlans.find((sp) => sp.id === subscriptionPlanId)?.pricingBasis === "ONE_TIME") {
                    setSubscriptionPlanId("");
                  }
                  if (next === "ONE_TIME") setEndDate("");
                  if (next === "CUSTOM") setBillingCycle("DATES");
                  else if (byDate) setBillingCycle("MONTHLY");
                  if (byDays && validDays) setScheduleRows(customSchedule);
                }} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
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
                  <span className="text-zinc-600">
                    {chargeType === "CUSTOM" ? "Charge frequency" : "Billing frequency"}
                    {subscriptionPlanId && chargeType === "RECURRING" ? " (from selected plan)" : ""}
                  </span>
                  <select value={billingCycle} onChange={(e) => {
                    if (byDays && validDays) setScheduleRows(customSchedule);
                    setBillingCycle(e.target.value);
                  }} disabled={Boolean(subscriptionPlanId && chargeType === "RECURRING")} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm disabled:cursor-not-allowed disabled:bg-zinc-100 disabled:text-zinc-500">
                    {chargeType === "CUSTOM" && <option value="DATES">Specific payment dates</option>}
                    {chargeType === "CUSTOM" && <option value="DAYS">Every N days</option>}
                    {CYCLES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                  </select>
                </label>
              )}

              {byDays && (
                <label className="block text-sm">
                  <span className="text-zinc-600">Number of days between payments *</span>
                  <input type="number" required min={1} step={1} value={intervalDays}
                    onChange={(e) => setIntervalDays(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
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
                    Agreed total: <strong>{formatCurrency(agreedTotal)}</strong> · Scheduled:{" "}
                    <strong>{formatCurrency(customSchedule.reduce((s, e) => s + (Number(e.amount) || 0), 0))}</strong>
                  </p>
                )}
                {byDate && <p className="text-xs text-zinc-500">{byDays
                  ? "Choose the first due date. Later dates update automatically. To edit them individually, select Specific payment dates."
                  : "Choose a date for each payment. Dates can be any number of days apart."}</p>}
                {customSchedule.map((entry, i) => (
                  <div key={i} className="grid grid-cols-[1fr_1fr_2fr_auto] gap-2 items-end">
                    <label className="block text-sm">
                      {i === 0 && <span className="text-zinc-600 text-xs">Amount (INR) *</span>}
                      <input type="number" min={0} step="0.01" value={entry.amount} onChange={(e) => updateScheduleEntry(i, "amount", e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1.5 text-sm" placeholder="0.00" />
                    </label>
                    <label className="block text-sm">
                      {i === 0 && <span className="text-zinc-600 text-xs">Due date *</span>}
                      <input type="date" readOnly={byDays && i > 0} value={entry.dueDate} onChange={(e) => updateScheduleEntry(i, "dueDate", e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1.5 text-sm" />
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

            <p className="text-sm font-medium text-zinc-900">{chargeType === "ONE_TIME" ? "Payment date" : "Agreement period"}</p>
            <div className="grid grid-cols-2 gap-4">
              <label className="block text-sm">
                <span className="text-zinc-600">{chargeType === "ONE_TIME" ? "Billing date *" : "Start date *"}</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    const value = e.target.value;
                    setStartDate(value);
                    setScheduleRows((rows) => rows.map((row, i) => (i === 0 && !row.dueDate ? { ...row, dueDate: value } : row)));
                  }}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm"
                />
              </label>
              {chargeType !== "ONE_TIME" && (
                <label className="block text-sm">
                  <span className="text-zinc-600">End date (blank = open-ended)</span>
                  <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                </label>
              )}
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
