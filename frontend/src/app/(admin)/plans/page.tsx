"use client";

import { useEffect, useState, type FormEvent } from "react";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus, X, Pencil, Trash2 } from "lucide-react";
import { apiFetch, ApiError, getStoredUser } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

type CatalogGroup = "PRODUCT" | "SERVICE";

interface PlanRow {
  id: string;
  code: string;
  name: string;
  catalogGroup: CatalogGroup;
  categoryLabel: string | null;
  sacCode: string | null;
  isActive: boolean;
  subscriptionCount: number;
  subscriptionPlanCount: number;
  engagementCount: number;
}

interface SubscriptionPlanRow {
  id: string;
  planId: string;
  name: string;
  pricingBasis: string;
  billingCycle: string;
  customIntervalMonths: number | null;
  installmentCount: number | null;
  baseRate: number;
  gstRate: number | null;
  dueDays: number;
  defaultPaymentSchedule?: { frequency: string; intervalDays?: number; intervalValue?: number; intervalUnit?: string; payments: Array<{ amount: string; dueDate: string; milestone?: string }> } | null;
  isDefault: boolean;
  isActive: boolean;
  plan: { id: string; name: string; code: string; catalogGroup: string };
}

type TabKey = "PRODUCT" | "SERVICE" | "SUBSCRIPTION_PLANS";

const PLAN_TABS: { key: CatalogGroup; label: string; description: string; examples: string }[] = [
  { key: "PRODUCT", label: "Products", description: "Physical or digital products you sell.", examples: "e.g. hardware, license, digital product" },
  { key: "SERVICE", label: "Services", description: "Professional services you deliver.", examples: "e.g. development, consulting, implementation" },
];

const CYCLE_LABELS: Record<string, string> = {
  ONE_TIME: "One time",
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

export default function ProductsServicesPage() {
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab") as TabKey;
  const activeTab: TabKey = tabParam === "PRODUCT" ? "PRODUCT"
    : "SERVICE";

  return <CatalogTab key={activeTab} activeTab={activeTab} />;
}

function CatalogTab({ activeTab }: { activeTab: TabKey }) {
  const router = useRouter();
  const activeGroup = activeTab !== "SUBSCRIPTION_PLANS" ? activeTab : null;
  const featurePrefix = activeTab === "PRODUCT" ? "products" : "services";
  const currentUser = getStoredUser();
  const routeFeature = activeTab === "PRODUCT" ? "route-products" : "route-services";
  const featureAllowed = currentUser?.role === "SUPER_ADMIN" || (currentUser?.featurePermissions ?? []).includes(routeFeature);
  const canCreate = true;
  const canEdit = true;
  const canDelete = true;

  const [plans, setPlans] = useState<PlanRow[] | null>(null);
  const [subPlans, setSubPlans] = useState<SubscriptionPlanRow[] | null>(null);
  const [allProducts, setAllProducts] = useState<PlanRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const filter = useDataTableFilter();
  const subFilter = useDataTableFilter();

  // Plan creation/edit fields
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [categoryLabel, setCategoryLabel] = useState("");
  const [sacCode, setSacCode] = useState("");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Subscription plan creation fields
  const [spPlanId, setSpPlanId] = useState("");
  const [editingSubPlanId, setEditingSubPlanId] = useState<string | null>(null);
  const [spName, setSpName] = useState("");
  const [spPricingBasis, setSpPricingBasis] = useState("ONE_TIME");
  const [spCycle, setSpCycle] = useState("ONE_TIME");
  const [serviceChargeMode, setServiceChargeMode] = useState<"RECURRING" | "CUSTOM">("RECURRING");
  const [spCustomMonths, setSpCustomMonths] = useState("1");
  const [spInstallmentCount, setSpInstallmentCount] = useState("3");
  const [spRate, setSpRate] = useState("");
  const [spUnitDescription, setSpUnitDescription] = useState("");
  const [serviceSchedule, setServiceSchedule] = useState<Array<{ amount: string; dueDate: string; milestone: string }>>([{ amount: "", dueDate: "", milestone: "" }]);
  const [serviceCustomFrequency, setServiceCustomFrequency] = useState("DATES");
  const [serviceCustomDays, setServiceCustomDays] = useState("30");
  const [serviceCustomInterval, setServiceCustomInterval] = useState("1");
  const [serviceCustomIntervalUnit, setServiceCustomIntervalUnit] = useState("MONTHS");
  const [spGst, setSpGst] = useState("");
  const [spDueDays, setSpDueDays] = useState("15");
  const [spIsDefault, setSpIsDefault] = useState(false);
  const [spFormError, setSpFormError] = useState<string | null>(null);
  const [spSaving, setSpSaving] = useState(false);

  function loadPlans(group: CatalogGroup) {
    if (!featureAllowed) return;
    apiFetch<PlanRow[]>(`/plans?group=${group}`)
      .then(setPlans)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) { router.push("/login"); return; }
        setError(err instanceof ApiError ? err.message : "Could not load items.");
      });
  }

  function loadSubscriptionPlans() {
    if (!featureAllowed) return;
    apiFetch<SubscriptionPlanRow[]>("/subscription-plans")
      .then((rows) => setSubPlans(rows.filter((row) => row.plan.catalogGroup === "SERVICE")))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) { router.push("/login"); return; }
        setError(err instanceof ApiError ? err.message : "Could not load subscription plans.");
      });
  }

  useEffect(() => {
    if (!featureAllowed) return;
    // Service billing options must only use services, never products.
    apiFetch<PlanRow[]>("/plans?group=SERVICE").then(setAllProducts).catch(() => {});
  }, [featureAllowed]);

  useEffect(() => {
    if (!featureAllowed) return;
    if (activeTab === "SUBSCRIPTION_PLANS") {
      loadSubscriptionPlans();
    } else {
      loadPlans(activeTab as CatalogGroup);
      if (activeTab === "SERVICE") loadSubscriptionPlans();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, featureAllowed]);

  function startEditPlan(plan: PlanRow) {
    router.push(`/plans/${plan.id}?edit=1`);
  }

  function cancelEdit() {
    setEditingPlanId(null);
    setCode(""); setName(""); setCategoryLabel(""); setSacCode(""); setDescription("");
    setShowForm(false);
  }

  function planTerms() {
    return {
      pricingBasis: activeTab === "SERVICE" ? "PER_UNIT" : spPricingBasis,
      description: spUnitDescription.trim() || undefined,
      billingCycle: activeTab === "SERVICE"
        ? (serviceChargeMode === "CUSTOM" ? "CUSTOM" : (spCycle === "ONE_TIME" ? "MONTHLY" : spCycle))
        : spCycle,
      customIntervalMonths: spCycle === "CUSTOM" ? Number(spCustomMonths) : undefined,
      installmentCount: spPricingBasis === "INSTALLMENT" ? Number(spInstallmentCount) : undefined,
      baseRate: Number(spRate),
      gstRate: spGst ? Number(spGst) : undefined,
      dueDays: spDueDays === "" ? 15 : Number(spDueDays),
      defaultPaymentSchedule: activeTab === "SERVICE" && serviceChargeMode === "CUSTOM"
        ? { frequency: serviceCustomFrequency, intervalDays: serviceCustomFrequency === "DAYS" ? Number(serviceCustomDays) : undefined, intervalValue: serviceCustomFrequency === "CUSTOM" ? Number(serviceCustomInterval) : undefined, intervalUnit: serviceCustomFrequency === "CUSTOM" ? serviceCustomIntervalUnit : undefined, payments: serviceSchedule }
        : undefined,
    };
  }

  async function handleSavePlan(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!code.trim() || !name.trim()) { setFormError("Code and name are required."); return; }
    const addBaseRate = !editingPlanId && activeTab === "PRODUCT";
    if (addBaseRate) {
      if (!spRate || Number(spRate) <= 0) { setFormError("Base rate must be greater than zero."); return; }
      if (spPricingBasis === "INSTALLMENT" && (!spInstallmentCount || Number(spInstallmentCount) < 2)) {
        setFormError("Number of installments must be at least 2."); return;
      }
    }
    setSaving(true);
    try {
      if (editingPlanId) {
        await apiFetch(`/plans/${editingPlanId}`, {
          method: "PATCH",
          body: JSON.stringify({
            code: code.trim(), name: name.trim(), description: description.trim(),
            catalogGroup: activeGroup, categoryLabel: categoryLabel.trim(), sacCode: sacCode.trim(),
          }),
        });
      } else {
        await apiFetch("/plans", {
          method: "POST",
          body: JSON.stringify({
            basePlan: addBaseRate ? planTerms() : undefined,
            code: code.trim(), name: name.trim(), description: description.trim(),
            catalogGroup: activeGroup, categoryLabel: categoryLabel.trim(), sacCode: sacCode.trim(),
          }),
        });
      }
      setSpName(""); setSpRate(""); setSpGst(""); setSpDueDays("15");
      setSpCycle("ONE_TIME"); setServiceChargeMode("RECURRING"); setSpPricingBasis("ONE_TIME"); setSpCustomMonths("1"); setSpInstallmentCount("3"); setSpUnitDescription("");
      cancelEdit();
      if (activeGroup) loadPlans(activeGroup);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : editingPlanId ? "Could not update the item." : "Could not create the item.");
    } finally {
      setSaving(false);
    }
  }

  async function deletePlan(id: string) {
    if (!confirm("Delete this product/service? This cannot be undone.")) return;
    try {
      await apiFetch(`/plans/${id}`, { method: "DELETE" });
      if (activeGroup) loadPlans(activeGroup);
    } catch (err) {
      alert(err instanceof ApiError ? err.message : "Could not delete.");
    }
  }

  async function handleCreateSubPlan(e: FormEvent) {
    e.preventDefault();
    setSpFormError(null);
    if (!spPlanId) { setSpFormError("Select a product or service."); return; }
    if (!spName.trim()) { setSpFormError("Plan name is required."); return; }
    if (!spRate || Number(spRate) <= 0) { setSpFormError("Base rate must be greater than zero."); return; }
    if (activeTab === "SERVICE" && !spUnitDescription.trim()) { setSpFormError("Enter the billing unit for this service."); return; }
    if (spPricingBasis === "INSTALLMENT" && (!spInstallmentCount || Number(spInstallmentCount) < 2)) {
      setSpFormError("Number of installments must be at least 2."); return;
    }
    setSpSaving(true);
    try {
      await apiFetch(editingSubPlanId ? `/subscription-plans/${editingSubPlanId}` : "/subscription-plans", {
        method: editingSubPlanId ? "PATCH" : "POST",
        body: JSON.stringify({
          planId: spPlanId,
          name: spName.trim(),
          ...planTerms(),
          isDefault: spIsDefault,
        }),
      });
      setSpPlanId(""); setSpName(""); setSpRate(""); setSpGst(""); setSpDueDays("15");
      setSpCycle("ONE_TIME"); setServiceChargeMode("RECURRING"); setSpPricingBasis("ONE_TIME"); setSpInstallmentCount("3"); setSpIsDefault(false); setSpUnitDescription("");
      setEditingSubPlanId(null);
      setShowForm(false);
      loadSubscriptionPlans();
    } catch (err) {
      setSpFormError(err instanceof ApiError ? err.message : "Could not create plan.");
    } finally {
      setSpSaving(false);
    }
  }

  async function deleteSubPlan(id: string) {
    if (!confirm("Delete this subscription plan?")) return;
    try {
      await apiFetch(`/subscription-plans/${id}`, { method: "DELETE" });
      loadSubscriptionPlans();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : "Could not delete.");
    }
  }

  function editServiceBilling(row: SubscriptionPlanRow) {
    router.push(`/plans/subscription/${row.id}?edit=1`);
  }


  const planFields = (
    <>
        <label className="block text-sm">
          <span className="text-zinc-600">{activeTab === "SERVICE" ? "Rate per unit (₹) *" : "Base rate (₹) *"}</span>
          <input type="number" min={0} step="0.01" value={spRate} onChange={(e) => setSpRate(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
        </label>


        <label className="block text-sm">
          <span className="text-zinc-600">Pricing basis</span>
          {activeTab === "SERVICE" ? (
            <p className="mt-1 rounded-md border border-zinc-300 bg-zinc-50 px-3 py-2 text-sm text-zinc-700">Per unit</p>
          ) : (
            <select value={spPricingBasis} onChange={(e) => {
              const basis = e.target.value;
              setSpPricingBasis(basis);
              if (basis === "ONE_TIME") setSpCycle("ONE_TIME");
              else if (spCycle === "ONE_TIME") setSpCycle("MONTHLY");
            }} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
              {PRICING_BASES.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
            </select>
          )}
        </label>

        {(activeTab === "SERVICE" || spPricingBasis === "PER_UNIT" || spPricingBasis === "CUSTOM") ? (
          <label className="block text-sm">
            <span className="text-zinc-600">Billing unit *</span>
            <input value={spUnitDescription} onChange={(e) => setSpUnitDescription(e.target.value)} placeholder="e.g. student, user, hour, license" className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" required={activeTab === "SERVICE"} />
          </label>
        ) : null}


        {spPricingBasis === "INSTALLMENT" && (
          <label className="block text-sm">
            <span className="text-zinc-600">No. of installments *</span>
            <input type="number" min={2} max={120} value={spInstallmentCount} onChange={(e) => setSpInstallmentCount(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
          </label>
        )}

        {activeTab !== "SERVICE" && spPricingBasis !== "ONE_TIME" && (
          <label className="block text-sm">
            <span className="text-zinc-600">Billing cycle *</span>
            <select value={spCycle} onChange={(e) => setSpCycle(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
              {CYCLES.map((c) => <option key={c} value={c}>{CYCLE_LABELS[c] ?? c}</option>)}
            </select>
          </label>
        )}

        {activeTab === "SERVICE" && (
          <>
            <label className="block text-sm">
              <span className="text-zinc-600">How to charge *</span>
              <select value={serviceChargeMode} onChange={(e) => {
                const mode = e.target.value as "RECURRING" | "CUSTOM";
                setServiceChargeMode(mode);
                if (mode === "CUSTOM") setSpCycle("CUSTOM");
                else if (spCycle === "CUSTOM" || spCycle === "ONE_TIME") setSpCycle("MONTHLY");
              }} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                <option value="RECURRING">Recurring payment</option>
                <option value="CUSTOM">Custom payment schedule</option>
              </select>
            </label>

            {serviceChargeMode === "RECURRING" && (
              <label className="block text-sm">
                <span className="text-zinc-600">Billing frequency *</span>
                <select value={spCycle === "ONE_TIME" || spCycle === "CUSTOM" ? "MONTHLY" : spCycle} onChange={(e) => setSpCycle(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                  {CYCLES.filter((cycle) => cycle !== "CUSTOM").map((cycle) => <option key={cycle} value={cycle}>{CYCLE_LABELS[cycle]}</option>)}
                </select>
              </label>
            )}
            {serviceChargeMode === "CUSTOM" && (
              <label className="block text-sm">
                <span className="text-zinc-600">Charge frequency *</span>
                <select value={serviceCustomFrequency} onChange={(e) => setServiceCustomFrequency(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                  <option value="DATES">Specific payment dates</option>
                  <option value="DAYS">Every N days</option>
                  <option value="MONTHLY">Monthly</option>
                  <option value="QUARTERLY">Quarterly</option>
                  <option value="HALF_YEARLY">Half-yearly</option>
                  <option value="ANNUAL">Annual</option>
                  <option value="CUSTOM">Custom interval</option>
                </select>
              </label>
            )}
          </>
        )}

        {activeTab !== "SERVICE" && spCycle === "CUSTOM" && (
          <label className="block text-sm">
            <span className="text-zinc-600">Interval (months) *</span>
            <input type="number" min={1} value={spCustomMonths} onChange={(e) => setSpCustomMonths(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
          </label>
        )}

        <label className="block text-sm">
          <span className="text-zinc-600">GST rate (%)</span>
          <input type="number" min={0} max={100} step="0.01" value={spGst} onChange={(e) => setSpGst(e.target.value)} placeholder="0" className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
        </label>

        <label className="block text-sm">
          <span className="text-zinc-600">Due days</span>
          <input type="number" min={0} value={spDueDays} onChange={(e) => setSpDueDays(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
        </label>
    </>
  );

  const planMeta = activeGroup ? PLAN_TABS.find((g) => g.key === activeGroup) : null;

  if (!featureAllowed) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-12">
        <Card title="Feature not assigned">
          <div className="p-8 text-center">
            <h2 className="text-lg font-semibold text-zinc-900">Feature not assigned</h2>
            <p className="mt-2 text-sm text-zinc-600">The Catalog page is available, but this Products or Services feature has not been assigned.</p>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">Products & Services</h1>
          <p className="mt-1 text-sm text-zinc-500">Define what you sell. Subscription plans set default pricing per product or service.</p>
        </div>
        {canCreate && <button
          onClick={() => {
            if (showForm) {
              setEditingSubPlanId(null);
            } else {
              setEditingSubPlanId(null);
              setSpPlanId(""); setSpName(""); setSpRate(""); setSpGst(""); setSpDueDays("15");
              setSpCycle("ONE_TIME"); setServiceChargeMode("RECURRING"); setSpUnitDescription("");
            }
            setShowForm((v) => !v);
          }}
          className="flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800"
        >
          {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {showForm ? "Close" : activeTab === "SUBSCRIPTION_PLANS" ? "Add subscription plan" : `Add ${planMeta?.label.toLowerCase().replace(/s$/, "") ?? "item"}`}
        </button>}
      </header>

      <div className="mt-6 flex gap-2 border-b border-zinc-200">
        {PLAN_TABS.map((g) => (
          <Link
            key={g.key}
            href={`/plans?tab=${g.key}`}
            className={`border-b-2 px-3 py-2 text-sm font-medium ${activeTab === g.key ? "border-zinc-900 text-zinc-900" : "border-transparent text-zinc-500 hover:text-zinc-800"}`}
          >
            {g.label}
          </Link>
        ))}
      </div>

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

      {/* Product / Service tab */}
      {activeTab !== "SUBSCRIPTION_PLANS" && planMeta && (
        <>
          <p className="mt-4 text-sm text-zinc-500">{planMeta.description} <span className="text-zinc-400">{planMeta.examples}</span></p>

          {showForm && (
            <div id="service-billing-form" className="mt-6 scroll-mt-6">
              <Card title={editingPlanId ? `Edit ${planMeta.label.toLowerCase().replace(/s$/, "")}` : `New ${planMeta.label.toLowerCase().replace(/s$/, "")}`}>
                <form onSubmit={handleSavePlan} className="space-y-4">
                  {formError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="block text-sm">
                      <span className="text-zinc-600">Code *</span>
                      <input value={code} onChange={(e) => setCode(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" placeholder="e.g. SVC-001" />
                    </label>
                    <label className="block text-sm">
                      <span className="text-zinc-600">Name *</span>
                      <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                    </label>
                    <label className="block text-sm">
                      <span className="text-zinc-600">Category</span>
                      <input value={categoryLabel} onChange={(e) => setCategoryLabel(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" placeholder="e.g. SaaS, Consulting" />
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
                  {!editingPlanId && activeTab === "PRODUCT" && (
                    <div className="space-y-3">
                      <h3 className="text-sm font-bold text-zinc-900">Base rate</h3>
                      <div className="rounded-lg border border-zinc-200 p-4">
                        <p className="mb-3 text-xs text-zinc-500">This will be the default plan. Manage it under Subscription Plans.</p>
                        <div className="grid gap-4 sm:grid-cols-2">{planFields}</div>
                      </div>
                    </div>
                  )}
                  <div className="flex gap-3">
                    <button type="submit" disabled={saving} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50">
                      {saving ? "Saving..." : editingPlanId ? "Update item" : "Save item"}
                    </button>
                    {editingPlanId && (
                      <button type="button" onClick={cancelEdit} className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100">
                        Cancel
                      </button>
                    )}
                  </div>
                </form>
              </Card>
            </div>
          )}

          {plans && (
            <div className="mt-6">
              <DataTableToolbar rows={plans} filter={filter} dateFilter={false} columns={[]} />
            </div>
          )}

          <div className="mt-6">
            <Card title={plans ? `${planMeta.label} (${plans.length})` : planMeta.label}>
              {plans === null ? (
                <p className="py-4 text-center text-sm text-zinc-400">Loading...</p>
              ) : (
                <DataTable
                  rows={plans}
                  rowKey={(row) => row.id}
                  onRowClick={(row) => router.push(`/plans/${row.id}`)}
                  empty={`No ${planMeta.label.toLowerCase()} yet. Add the first one.`}
                  filter={filter}
                  columns={[
                    { label: "Name", render: (r) => <Link href={`/plans/${r.id}`} className="font-medium text-zinc-900 hover:underline">{r.name}</Link> },
                    { label: "Code", render: (r) => <span className="font-mono text-xs text-zinc-500">{r.code}</span> },
                    { label: "Category", render: (r) => r.categoryLabel || "—" },
                    { label: "SAC/HSN", render: (r) => r.sacCode ?? "—" },
                    ...(activeTab === "SERVICE" ? [{ label: "Sub. plans", render: (r: PlanRow) => r.subscriptionPlanCount }] : []),
                    { label: "Agreements", render: (r) => r.engagementCount + r.subscriptionCount },
                    { label: "Status", render: (r) => <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${r.isActive ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-500"}`}>{r.isActive ? "Active" : "Inactive"}</span> },
                    {
                      label: "Actions",
                      render: (r) => (
                        <span className="flex items-center justify-center gap-2">
                          {canEdit && <button onClick={(e) => { e.stopPropagation(); startEditPlan(r); }} className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-700" title="Edit">
                            <Pencil className="h-3.5 w-3.5" />
                          </button>}
                          {canDelete && <button onClick={(e) => { e.stopPropagation(); deletePlan(r.id); }} className="rounded p-1 text-red-500 hover:bg-red-50 hover:text-red-700" title="Delete">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>}
                        </span>
                      ),
                      align: "center",
                    },
                  ]}
                />
              )}
            </Card>
            {plans && <DataTablePagination filter={filter} />}
          </div>
        </>
      )}

      {/* Subscription Plans tab */}
      {activeTab === "SERVICE" && (
        <>
          <p className="mt-4 text-sm text-zinc-500">
            Default pricing templates per product or service. When a customer agreement is created, the default plan pre-fills rate and billing cycle. <span className="text-zinc-400">Only one plan per product can be default.</span>
          </p>

          {showForm && (
            <div className="mt-6">
              <Card title={editingSubPlanId ? "Edit subscription plan" : "Create subscription plan"}>
                <form onSubmit={handleCreateSubPlan} className="space-y-4">
                  {spFormError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{spFormError}</p>}

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="block text-sm">
                      <span className="text-zinc-600">Service *</span>
                      <select value={spPlanId} onChange={(e) => setSpPlanId(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                        <option value="">Select…</option>
                        {allProducts.filter((p) => p.catalogGroup === "SERVICE").map((p) => (
                          <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
                        ))}
                      </select>
                    </label>

                    <label className="block text-sm sm:col-span-2">
                      <span className="text-zinc-600">Plan name *</span>
                      <input value={spName} onChange={(e) => setSpName(e.target.value)} placeholder="e.g. Monthly Basic, Annual Pro" className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                    </label>

                    {planFields}
                  </div>

                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={spIsDefault} onChange={(e) => setSpIsDefault(e.target.checked)} className="rounded border-zinc-300" />
                    <span className="text-zinc-700">Set as default plan for this service</span>
                  </label>

                  <div className="flex gap-3">
                    <button type="submit" disabled={spSaving} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50">
                      {spSaving ? "Saving..." : editingSubPlanId ? "Update service billing" : "Save subscription plan"}
                    </button>
                    <button type="button" onClick={() => {
                      setEditingSubPlanId(null);
                      setSpPlanId(""); setSpName(""); setSpRate(""); setSpGst(""); setSpDueDays("15");
                      setSpCycle("ONE_TIME"); setServiceChargeMode("RECURRING"); setSpUnitDescription("");
                    }} className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100">
                      Close
                    </button>
                  </div>
                </form>
              </Card>
            </div>
          )}

          {subPlans && (
            <div className="mt-6">
              <DataTableToolbar rows={subPlans} filter={subFilter} dateFilter={false} columns={[]} />
            </div>
          )}

          <div className="mt-6">
            <Card title={subPlans ? `Subscription plans (${subPlans.length})` : "Subscription plans"}>
              {subPlans === null ? (
                <p className="py-4 text-center text-sm text-zinc-400">Loading...</p>
              ) : (
                <DataTable
                  rows={subPlans}
                  rowKey={(row) => row.id}
                  empty="No subscription plans yet. Add one to set default pricing for a product or service."
                  filter={subFilter}
                  columns={[
                    {
                      label: "Service",
                      render: (r) => (
                        <span className="font-medium text-zinc-900">{r.plan.name}</span>
                      ),
                    },
                    { label: "Code", render: (r) => <span className="font-mono text-xs text-zinc-400">{r.plan.code}</span> },
                    { label: "Plan name", render: (r) => <Link href={`/plans/subscription/${r.id}`} className="font-medium text-zinc-900 hover:underline">{r.name}</Link> },
                    { label: "Pricing", render: (r) => r.pricingBasis === "INSTALLMENT" ? `Installment (${r.installmentCount ?? "—"})` : pricingLabel(r.pricingBasis) },
                    { label: "Cycle", render: (r) => r.customIntervalMonths ? `Every ${r.customIntervalMonths}m` : (CYCLE_LABELS[r.billingCycle] ?? r.billingCycle) },
                    { label: "Base rate", render: (r) => formatCurrency(r.baseRate), align: "right" },
                    { label: "GST", render: (r) => r.gstRate != null ? `${r.gstRate}%` : "—", align: "right" },
                    { label: "Due days", render: (r) => String(r.dueDays), align: "center" },
                    {
                      label: "Actions",
                      render: (r) => (
                        <span className="mx-auto flex w-fit items-center justify-center gap-2">
                          {canEdit && <button type="button" onClick={() => editServiceBilling(r)} className="rounded px-2 py-0.5 text-xs text-indigo-600 hover:bg-indigo-50">Edit</button>}
                          {canDelete && <button
                            onClick={() => deleteSubPlan(r.id)}
                            className="rounded px-2 py-0.5 text-xs text-red-600 hover:bg-red-50"
                          >
                            Delete
                          </button>}
                        </span>
                      ),
                      align: "center",
                    },
                  ]}
                />
              )}
            </Card>
            {subPlans && <DataTablePagination filter={subFilter} />}
          </div>
        </>
      )}
    </div>
  );
}
