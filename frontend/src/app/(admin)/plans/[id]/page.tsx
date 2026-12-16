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
  catalogGroup: "PRODUCT" | "SERVICE" | "RECURRING_OFFERING";
  sellType: string | null;
  categoryLabel: string | null;
  pricingBasis: string;
  chargeType: "ONE_TIME" | "RECURRING";
  billingCycle: string;
  customIntervalMonths: number | null;
  defaultRate: number;
  dueDays: number;
  sacCode: string | null;
  gstRate: number | null;
  isActive: boolean;
  rates: RateRow[];
}

interface SchoolOption { id: string; name: string; }

const CYCLES = [
  { value: "MONTHLY", label: "Monthly" },
  { value: "QUARTERLY", label: "Quarterly" },
  { value: "HALF_YEARLY", label: "Half-yearly" },
  { value: "ANNUAL", label: "Annual" },
  { value: "CUSTOM", label: "Custom" },
];
const GROUP_LABELS: Record<string, string> = { PRODUCT: "Product", SERVICE: "Service", RECURRING_OFFERING: "Recurring offering" };
const SELL_TYPES: Record<string, string[]> = { PRODUCT: ["Physical", "Digital", "Other"], SERVICE: ["Professional Service", "Development", "Consulting", "Maintenance", "Other"], RECURRING_OFFERING: ["Software", "SaaS", "Maintenance", "Support", "Other"] };

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(amount);
}
function formatDate(value: string | null) {
  if (!value) return "Ongoing";
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));
}
function cycleLabel(plan: PlanDetail) {
  if (plan.chargeType === "ONE_TIME") return "One-time";
  if (plan.billingCycle === "CUSTOM" && plan.customIntervalMonths) return `Every ${plan.customIntervalMonths} month(s)`;
  return CYCLES.find((c) => c.value === plan.billingCycle)?.label ?? plan.billingCycle;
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
  const [editing, setEditing] = useState(false);

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [sellType, setSellType] = useState("");
  const [categoryLabel, setCategoryLabel] = useState("");
  const [catalogGroup, setCatalogGroup] = useState("SERVICE");
  const [pricingBasis, setPricingBasis] = useState("FIXED_AMOUNT");
  const [description, setDescription] = useState("");
  const [chargeType, setChargeType] = useState<"ONE_TIME" | "RECURRING">("RECURRING");
  const [billingCycle, setBillingCycle] = useState("MONTHLY");
  const [customIntervalMonths, setCustomIntervalMonths] = useState("1");
  const [defaultRate, setDefaultRate] = useState("");
  const [dueDays, setDueDays] = useState("15");
  const [gstRate, setGstRate] = useState("");
  const [sacCode, setSacCode] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  const [scope, setScope] = useState<"PLAN_WIDE" | "SCHOOL">("PLAN_WIDE");
  const [tenantId, setTenantId] = useState("");
  const [ratePerStudent, setRatePerStudent] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    apiFetch<PlanDetail>(`/plans/${id}`)
      .then((p) => {
        setPlan(p);
        setCode(p.code); setName(p.name); setSellType(p.sellType ?? ""); setCategoryLabel(p.categoryLabel ?? "");
        setDescription(p.description ?? ""); setCatalogGroup(p.catalogGroup); setPricingBasis(p.pricingBasis); setChargeType(p.chargeType); setBillingCycle(p.billingCycle);
        setCustomIntervalMonths(String(p.customIntervalMonths ?? 1)); setDefaultRate(String(p.defaultRate));
        setDueDays(String(p.dueDays)); setGstRate(p.gstRate === null ? "" : String(p.gstRate)); setSacCode(p.sacCode ?? "");
        setIsActive(p.isActive);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) { router.push("/login"); return; }
        setError(err instanceof ApiError ? err.message : "Could not load this item.");
      });
  }, [id, router]);

  useEffect(() => { load(); apiFetch<SchoolOption[]>("/schools").then(setSchools).catch(() => {}); }, [load]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!plan) return;
    setEditError(null);
    const rate = Number(defaultRate);
    if (!code.trim() || !name.trim()) { setEditError("Code and name are required."); return; }
    if (!rate || rate <= 0) { setEditError("Price must be greater than zero."); return; }
    setEditSaving(true);
    try {
      await apiFetch(`/plans/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          code: code.trim(), name: name.trim(), description: description.trim(), catalogGroup,
          sellType: sellType.trim(), categoryLabel: categoryLabel.trim(), pricingBasis, chargeType,
          billingCycle: chargeType === "RECURRING" ? billingCycle : "MONTHLY",
          customIntervalMonths: chargeType === "RECURRING" && billingCycle === "CUSTOM" ? Number(customIntervalMonths) : null,
          defaultRate: rate, dueDays: Number(dueDays) || 0, gstRate: gstRate === "" ? null : Number(gstRate), sacCode: sacCode.trim(), isActive,
        }),
      });
      setEditing(false);
      load();
    } catch (err) { setEditError(err instanceof ApiError ? err.message : "Could not save."); }
    finally { setEditSaving(false); }
  }

  async function handleAddRate(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const rate = Number(ratePerStudent);
    if (!rate || rate <= 0) { setFormError("Rate must be greater than zero."); return; }
    if (!effectiveFrom) { setFormError("An effective-from date is required."); return; }
    if (scope === "SCHOOL" && !tenantId) { setFormError("Choose a school for a school-specific rate."); return; }
    setSaving(true);
    try {
      await apiFetch("/billing-rates", { method: "POST", body: JSON.stringify({ planId: id, tenantId: scope === "SCHOOL" ? tenantId : undefined, ratePerStudent: rate, effectiveFrom }) });
      setRatePerStudent(""); setEffectiveFrom(""); setTenantId(""); setScope("PLAN_WIDE"); load();
    } catch (err) { setFormError(err instanceof ApiError ? err.message : "Could not save this rate."); }
    finally { setSaving(false); }
  }

  if (error) return <div className="flex flex-1 items-center justify-center"><p className="text-sm text-red-600">{error}</p></div>;
  if (!plan) return <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Loading...</div>;

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">
      <header className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold text-zinc-900">{plan.name}</h1>
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${plan.isActive ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-500"}`}>{plan.isActive ? "Active" : "Inactive"}</span>
          </div>
          <p className="mt-1 text-sm text-zinc-500">Code <span className="font-medium text-zinc-700">{plan.code}</span> · {GROUP_LABELS[plan.catalogGroup]} · {cycleLabel(plan)} · Due in {plan.dueDays} days</p>
          {plan.description && <p className="mt-2 text-sm text-zinc-600">{plan.description}</p>}
        </div>
        <button onClick={() => setEditing((v) => !v)} className="rounded-md border border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50">{editing ? "Close" : "Edit"}</button>
      </header>

      {editing && (
        <div className="mt-6">
          <Card title="Edit item">
            <form onSubmit={handleSave} className="space-y-4">
              {editError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{editError}</p>}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-sm"><span className="text-zinc-600">Catalog type *</span><select value={catalogGroup} onChange={(e) => setCatalogGroup(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm"><option value="PRODUCT">Product</option><option value="SERVICE">Service</option><option value="RECURRING_OFFERING">Recurring offering</option></select></label>
                <label className="block text-sm"><span className="text-zinc-600">Code *</span><input value={code} onChange={(e) => setCode(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" /></label>
                <label className="block text-sm"><span className="text-zinc-600">Name *</span><input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" /></label>
                <label className="block text-sm"><span className="text-zinc-600">Sell type</span><input list="detail-sell-type-options" value={sellType} onChange={(e) => setSellType(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" /><datalist id="detail-sell-type-options">{(SELL_TYPES[catalogGroup] ?? []).map((type) => <option key={type} value={type} />)}</datalist></label>
                <label className="block text-sm"><span className="text-zinc-600">Category</span><input value={categoryLabel} onChange={(e) => setCategoryLabel(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" /></label>
                <label className="block text-sm"><span className="text-zinc-600">Pricing basis *</span><select value={pricingBasis} onChange={(e) => setPricingBasis(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm"><option value="FIXED_AMOUNT">Fixed amount</option><option value="PER_STUDENT">Per student</option><option value="PER_UNIT">Per unit</option><option value="PER_SERVICE">Per service</option><option value="OTHER">Other configurable basis</option></select></label>
                <label className="block text-sm"><span className="text-zinc-600">How to charge *</span><select value={chargeType} onChange={(e) => setChargeType(e.target.value as "ONE_TIME" | "RECURRING")} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm"><option value="ONE_TIME">One-time payment</option><option value="RECURRING">Recurring payment</option></select></label>
                {chargeType === "RECURRING" && <label className="block text-sm"><span className="text-zinc-600">Billing frequency</span><select value={billingCycle} onChange={(e) => setBillingCycle(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">{CYCLES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></label>}
                {chargeType === "RECURRING" && billingCycle === "CUSTOM" && <label className="block text-sm"><span className="text-zinc-600">Custom interval (months) *</span><input type="number" min={1} value={customIntervalMonths} onChange={(e) => setCustomIntervalMonths(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" /></label>}
                <label className="block text-sm"><span className="text-zinc-600">Price (INR) *</span><input type="number" min={0} step="0.01" value={defaultRate} onChange={(e) => setDefaultRate(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" /></label>
                <label className="block text-sm"><span className="text-zinc-600">Due days</span><input type="number" min={0} value={dueDays} onChange={(e) => setDueDays(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" /></label>
                <label className="block text-sm"><span className="text-zinc-600">GST rate (%)</span><input type="number" min={0} max={100} step="0.01" value={gstRate} onChange={(e) => setGstRate(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" /></label>
                <label className="block text-sm"><span className="text-zinc-600">SAC / HSN code</span><input value={sacCode} onChange={(e) => setSacCode(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" /></label>
              </div>
              <label className="block text-sm"><span className="text-zinc-600">Description</span><textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" /></label>
              <label className="flex items-center gap-2 text-sm text-zinc-700"><input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> Active</label>
              <button type="submit" disabled={editSaving} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50">{editSaving ? "Saving..." : "Save changes"}</button>
            </form>
          </Card>
        </div>
      )}

      <section className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Pricing & configuration">
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-zinc-500">Type</dt><dd className="text-right text-zinc-700">{plan.sellType || plan.categoryLabel || "—"}</dd>
            <dt className="text-zinc-500">How charged</dt><dd className="text-right text-zinc-700">{plan.chargeType === "ONE_TIME" ? "One-time" : "Recurring"}</dd>
            <dt className="text-zinc-500">Billing frequency</dt><dd className="text-right text-zinc-700">{cycleLabel(plan)}</dd>
            <dt className="text-zinc-500">Price</dt><dd className="text-right font-medium text-zinc-900">{formatCurrency(plan.defaultRate)}</dd>
            <dt className="text-zinc-500">Pricing basis</dt><dd className="text-right text-zinc-700">{plan.pricingBasis.replaceAll("_", " ").toLowerCase()}</dd>
            <dt className="text-zinc-500">GST rate</dt><dd className="text-right text-zinc-700">{plan.gstRate != null ? `${plan.gstRate}%` : "—"}</dd>
            <dt className="text-zinc-500">SAC / HSN</dt><dd className="text-right text-zinc-700">{plan.sacCode ?? "—"}</dd>
          </dl>
          <p className="mt-4 text-xs text-zinc-400">Issued invoices keep their own snapshot. Rate changes here apply to future billing only.</p>
        </Card>

        <Card title="Add a rate override">
          <form onSubmit={handleAddRate} className="space-y-4">
            {formError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
            <fieldset className="text-sm">
              <legend className="text-zinc-600">Scope</legend>
              <div className="mt-1 flex gap-4">
                <label className="flex items-center gap-1.5"><input type="radio" checked={scope === "PLAN_WIDE"} onChange={() => setScope("PLAN_WIDE")} />All customers</label>
                <label className="flex items-center gap-1.5"><input type="radio" checked={scope === "SCHOOL"} onChange={() => setScope("SCHOOL")} />One customer</label>
              </div>
            </fieldset>
            {scope === "SCHOOL" && (
              <label className="block text-sm"><span className="text-zinc-600">Customer</span>
                <select value={tenantId} onChange={(e) => setTenantId(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                  <option value="">Select a customer...</option>
                  {schools.map((school) => <option key={school.id} value={school.id}>{school.name}</option>)}
                </select>
              </label>
            )}
            <div className="grid grid-cols-2 gap-4">
              <label className="block text-sm"><span className="text-zinc-600">Rate (INR)</span><input type="number" min={0} step="0.01" value={ratePerStudent} onChange={(e) => setRatePerStudent(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" /></label>
              <label className="block text-sm"><span className="text-zinc-600">Effective from</span><input type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" /></label>
            </div>
            <button type="submit" disabled={saving} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50">{saving ? "Saving..." : "Add rate"}</button>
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
            empty="No rates recorded for this item yet."
            filter={filter}
            columns={[
              { label: "Scope", render: (r) => (r.scope === "PLAN_WIDE" ? "All customers" : r.scopeName ?? "—") },
              { label: "Rate", render: (r) => formatCurrency(r.ratePerStudent), align: "right" },
              { label: "Effective from", render: (r) => formatDate(r.effectiveFrom) },
              { label: "Effective to", render: (r) => formatDate(r.effectiveTo) },
              { label: "Status", render: (r) => <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${RATE_STATUS_STYLE[r.status]}`}>{r.status}</span> },
            ]}
          />
        </Card>
        <DataTablePagination filter={filter} />
      </section>
    </div>
  );
}
