"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

type CatalogGroup = "PRODUCT" | "SERVICE" | "RECURRING_OFFERING";
type ChargeType = "ONE_TIME" | "RECURRING";

interface PlanRow {
  id: string;
  code: string;
  name: string;
  catalogGroup: CatalogGroup;
  sellType: string | null;
  categoryLabel: string | null;
  pricingBasis: string;
  chargeType: ChargeType;
  billingCycle: string;
  customIntervalMonths: number | null;
  defaultRate: number;
  gstRate: number | null;
  dueDays: number;
  isActive: boolean;
  rateCount: number;
  subscriptionCount: number;
}

const GROUPS: { key: CatalogGroup; label: string; description: string; examples: string }[] = [
  { key: "PRODUCT", label: "Products", description: "Physical or digital products you sell.", examples: "e.g. hardware, license, digital product" },
  { key: "SERVICE", label: "Services", description: "Professional services you deliver.", examples: "e.g. development, consulting, website, implementation" },
  { key: "RECURRING_OFFERING", label: "Recurring Offerings", description: "Offerings billed on a repeating schedule.", examples: "e.g. monthly support, annual maintenance, software subscription" },
];

const CYCLES = [
  { value: "MONTHLY", label: "Monthly" },
  { value: "QUARTERLY", label: "Quarterly" },
  { value: "HALF_YEARLY", label: "Half-yearly" },
  { value: "ANNUAL", label: "Annual" },
  { value: "CUSTOM", label: "Custom" },
];
const SELL_TYPES: Record<CatalogGroup, string[]> = {
  PRODUCT: ["Physical", "Digital", "Other"],
  SERVICE: ["Professional Service", "Development", "Consulting", "Maintenance", "Other"],
  RECURRING_OFFERING: ["Software", "SaaS", "Maintenance", "Support", "Other"],
};

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(amount);
}

function cycleLabel(row: PlanRow) {
  if (row.chargeType === "ONE_TIME") return "One-time";
  if (row.billingCycle === "CUSTOM" && row.customIntervalMonths) return `Every ${row.customIntervalMonths} month(s)`;
  const found = CYCLES.find((c) => c.value === row.billingCycle);
  return found?.label ?? row.billingCycle;
}

function groupMeta(group: CatalogGroup) {
  return GROUPS.find((g) => g.key === group) ?? GROUPS[1];
}

export default function ProductsServicesPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const groupParam = (searchParams.get("group") as CatalogGroup) || "SERVICE";
  const activeGroup: CatalogGroup = GROUPS.some((g) => g.key === groupParam) ? groupParam : "SERVICE";

  const [plans, setPlans] = useState<PlanRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const filter = useDataTableFilter();

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [sellType, setSellType] = useState("");
  const [categoryLabel, setCategoryLabel] = useState("");
  const [pricingBasis, setPricingBasis] = useState("FIXED_AMOUNT");
  const [description, setDescription] = useState("");
  const [chargeType, setChargeType] = useState<ChargeType>(activeGroup === "RECURRING_OFFERING" ? "RECURRING" : "ONE_TIME");
  const [billingCycle, setBillingCycle] = useState("MONTHLY");
  const [customIntervalMonths, setCustomIntervalMonths] = useState("1");
  const [defaultRate, setDefaultRate] = useState("");
  const [dueDays, setDueDays] = useState("15");
  const [gstRate, setGstRate] = useState("");
  const [sacCode, setSacCode] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setChargeType(activeGroup === "RECURRING_OFFERING" ? "RECURRING" : "ONE_TIME");
  }, [activeGroup]);

  function load() {
    setPlans(null);
    apiFetch<PlanRow[]>(`/plans?group=${activeGroup}`)
      .then(setPlans)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load items.");
      });
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGroup]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!code.trim() || !name.trim()) {
      setFormError("Code and name are required.");
      return;
    }
    const rate = Number(defaultRate);
    if (!rate || rate <= 0) {
      setFormError("Price must be greater than zero.");
      return;
    }
    if (chargeType === "RECURRING" && billingCycle === "CUSTOM") {
      const n = Number(customIntervalMonths);
      if (!Number.isInteger(n) || n <= 0) {
        setFormError("Custom interval must be a whole number of months.");
        return;
      }
    }

    setSaving(true);
    try {
      await apiFetch("/plans", {
        method: "POST",
        body: JSON.stringify({
          code: code.trim(),
          name: name.trim(),
          description: description.trim(),
          catalogGroup: activeGroup,
          sellType: sellType.trim(),
          categoryLabel: categoryLabel.trim(),
          pricingBasis,
          chargeType,
          billingCycle: chargeType === "RECURRING" ? billingCycle : "MONTHLY",
          customIntervalMonths: chargeType === "RECURRING" && billingCycle === "CUSTOM" ? Number(customIntervalMonths) : null,
          defaultRate: rate,
          dueDays: Number(dueDays) || 0,
          gstRate: gstRate === "" ? null : Number(gstRate),
          sacCode: sacCode.trim(),
        }),
      });
      setCode(""); setName(""); setSellType(""); setCategoryLabel(""); setPricingBasis("FIXED_AMOUNT"); setDescription("");
      setChargeType(activeGroup === "RECURRING_OFFERING" ? "RECURRING" : "ONE_TIME");
      setBillingCycle("MONTHLY"); setCustomIntervalMonths("1"); setDefaultRate(""); setDueDays("15"); setGstRate(""); setSacCode("");
      setShowForm(false);
      load();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Could not create the item.");
    } finally {
      setSaving(false);
    }
  }

  const meta = groupMeta(activeGroup);

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">Products & Services</h1>
          <p className="mt-1 text-sm text-zinc-500">Configure what you sell and how you charge for it.</p>
        </div>
        <button
          onClick={() => setShowForm((v) => !v)}
          className="flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800"
        >
          <Plus className="h-4 w-4" />
          {showForm ? "Close" : `Add ${meta.label.toLowerCase().replace(/s$/, "")}`}
        </button>
      </header>

      <div className="mt-6 flex gap-2 border-b border-zinc-200">
        {GROUPS.map((g) => (
          <Link
            key={g.key}
            href={`/plans?group=${g.key}`}
            className={`border-b-2 px-3 py-2 text-sm font-medium ${activeGroup === g.key ? "border-zinc-900 text-zinc-900" : "border-transparent text-zinc-500 hover:text-zinc-800"}`}
          >
            {g.label}
          </Link>
        ))}
      </div>

      <p className="mt-4 text-sm text-zinc-500">{meta.description} <span className="text-zinc-400">{meta.examples}</span></p>
      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

      {showForm && (
        <div className="mt-6">
          <Card title={`New ${meta.label.toLowerCase().replace(/s$/, "")}`}>
            <form onSubmit={handleCreate} className="space-y-4">
              {formError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="text-zinc-600">Catalog type *</span>
                  <select value={activeGroup} onChange={(e) => router.push(`/plans?group=${e.target.value}`)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                    {GROUPS.map((g) => <option key={g.key} value={g.key}>{g.label.replace(/s$/, "")}</option>)}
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
                  <span className="text-zinc-600">Sell type</span>
                  <input list="sell-type-options" value={sellType} onChange={(e) => setSellType(e.target.value)} placeholder="Choose or enter a sell type" className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                  <datalist id="sell-type-options">{SELL_TYPES[activeGroup].map((type) => <option key={type} value={type} />)}</datalist>
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Category</span>
                  <input value={categoryLabel} onChange={(e) => setCategoryLabel(e.target.value)} placeholder="Optional grouping label" className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Pricing basis *</span>
                  <select value={pricingBasis} onChange={(e) => setPricingBasis(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                    <option value="FIXED_AMOUNT">Fixed amount</option>
                    <option value="PER_STUDENT">Per student</option>
                    <option value="PER_UNIT">Per unit</option>
                    <option value="PER_SERVICE">Per service</option>
                    <option value="OTHER">Other configurable basis</option>
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">How to charge *</span>
                  <select value={chargeType} onChange={(e) => setChargeType(e.target.value as ChargeType)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                    <option value="ONE_TIME">One-time payment</option>
                    <option value="RECURRING">Recurring payment</option>
                  </select>
                </label>
                {chargeType === "RECURRING" && (
                  <label className="block text-sm">
                    <span className="text-zinc-600">Billing frequency</span>
                    <select value={billingCycle} onChange={(e) => setBillingCycle(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                      {CYCLES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                    </select>
                  </label>
                )}
                {chargeType === "RECURRING" && billingCycle === "CUSTOM" && (
                  <label className="block text-sm">
                    <span className="text-zinc-600">Custom interval (months) *</span>
                    <input type="number" min={1} value={customIntervalMonths} onChange={(e) => setCustomIntervalMonths(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                  </label>
                )}
                <label className="block text-sm">
                  <span className="text-zinc-600">Price (INR) *</span>
                  <input type="number" min={0} step="0.01" value={defaultRate} onChange={(e) => setDefaultRate(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Due days</span>
                  <input type="number" min={0} value={dueDays} onChange={(e) => setDueDays(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">GST rate (%)</span>
                  <input type="number" min={0} max={100} step="0.01" value={gstRate} onChange={(e) => setGstRate(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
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
              <button type="submit" disabled={saving} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50">
                {saving ? "Saving..." : "Save item"}
              </button>
            </form>
          </Card>
        </div>
      )}

      {plans && (
        <div className="mt-6">
          <DataTableToolbar
            rows={plans}
            filter={filter}
            dateFilter={false}
            columns={[
              { label: "Plan", render: (r) => r.name },
              { label: "Code", render: (r) => r.code },
              { label: "Cycle", render: (r) => r.billingCycle },
            ]}
          />
        </div>
      )}

      <div className="mt-6">
        <Card title={plans ? `${meta.label} (${plans.length})` : meta.label}>
          {plans === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading...</p>
          ) : (
            <DataTable
              rows={plans}
              rowKey={(row) => row.id}
              empty={`No ${meta.label.toLowerCase()} yet. Add the first one to get started.`}
              filter={filter}
              columns={[
                { label: "Name", render: (r) => <Link href={`/plans/${r.id}`} className="font-medium text-zinc-900 hover:underline">{r.name}</Link> },
                { label: "Code", render: (r) => r.code },
                { label: "Category", render: (r) => r.categoryLabel || r.sellType || "—" },
                { label: "Charge", render: (r) => (r.chargeType === "ONE_TIME" ? "One-time" : "Recurring") },
                { label: "Billing frequency", render: (r) => r.chargeType === "ONE_TIME" ? "—" : cycleLabel(r) },
                { label: "Pricing", render: (r) => formatCurrency(r.defaultRate), align: "right" },
                { label: "GST", render: (r) => r.gstRate == null ? "—" : `${r.gstRate}%` },
                { label: "Status", render: (r) => <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${r.isActive ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-500"}`}>{r.isActive ? "Active" : "Inactive"}</span> },
              ]}
            />
          )}
        </Card>
        {plans && <DataTablePagination filter={filter} />}
      </div>
    </div>
  );
}
