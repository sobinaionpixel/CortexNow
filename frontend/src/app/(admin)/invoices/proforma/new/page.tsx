"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";

interface SchoolOption {
  id: string;
  name: string;
  status: string;
}
interface CatalogOption { id: string; name: string; code: string; catalogGroup: "PRODUCT" | "SERVICE" | "RECURRING_OFFERING"; }
interface Installment {
  installmentNumber: number;
  dueDate: string;
  amount: number;
  status: string;
  proforma: { status: string } | null;
}
interface EngagementOption { id: string; planName: string; agreedRate: number; quantity: number; chargeType: string; }

function SearchableSelect({ placeholder, value, options, onChange }: { placeholder: string; value: string; options: { id: string; label: string }[]; onChange: (value: string) => void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const selected = options.find((option) => option.id === value);
  const filtered = options.filter((option) => option.label.toLowerCase().includes(query.toLowerCase()));
  useEffect(() => {
    const close = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  return <div ref={root} className="relative mt-1">
    <input value={open ? query : (selected?.label ?? "")} placeholder={placeholder} role="combobox" aria-expanded={open}
      onFocus={() => { setQuery(""); setOpen(true); }} onChange={(event) => { setQuery(event.target.value); setOpen(true); if (value) onChange(""); }}
      className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none" />
    {open && <div className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-md border border-zinc-300 bg-white py-1 shadow-lg">
      <button type="button" className="w-full px-3 py-2 text-left text-sm text-zinc-500 hover:bg-zinc-100" onClick={() => { onChange(""); setQuery(""); setOpen(false); }}>{placeholder}</button>
      {filtered.map((option) => <button key={option.id} type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-zinc-100" onClick={() => { onChange(option.id); setQuery(""); setOpen(false); }}>{option.label}</button>)}
      {!filtered.length && <p className="px-3 py-2 text-sm text-zinc-400">No matches found.</p>}
    </div>}
  </div>;
}

function currentBillingPeriod() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export default function GenerateProformaPage() {
  const router = useRouter();
  const [schools, setSchools] = useState<SchoolOption[]>([]);
  const [catalog, setCatalog] = useState<CatalogOption[]>([]);
  const [engagements, setEngagements] = useState<EngagementOption[]>([]);

  const [tenantId, setTenantId] = useState("");
  const [additional, setAdditional] = useState<string[]>([]);
  const [engagementId, setEngagementId] = useState("");
  const [installments, setInstallments] = useState<Installment[]>([]);
  const [installment, setInstallment] = useState("");
  const selected = engagements.find((row) => row.id === engagementId);
  const scheduled = selected?.chargeType === "INSTALLMENT" || selected?.chargeType === "CUSTOM";
  const otherPurchases = engagements.filter(e => e.id !== engagementId &&
    (e.chargeType === "ONE_TIME" || e.chargeType === "RECURRING"));
  const [planId, setPlanId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [billingPeriod, setBillingPeriod] = useState(currentBillingPeriod());
  const [discountEnabled, setDiscountEnabled] = useState(false);
  const [discountType, setDiscountType] = useState<"PERCENTAGE" | "FIXED_AMOUNT">("PERCENTAGE");
  const [discountValue, setDiscountValue] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch<SchoolOption[]>("/schools")
      .then((rows) => setSchools(rows.filter((s) => s.status === "ACTIVE")))
      .catch(() => {});
    apiFetch<CatalogOption[]>("/plans").then((rows) => setCatalog(rows.filter((p) => p.catalogGroup !== "RECURRING_OFFERING"))).catch(() => {});
  }, []);

  useEffect(() => {
    if (!tenantId) return;
    let current = true;
    apiFetch<EngagementOption[]>(`/engagements?tenantId=${tenantId}&status=ACTIVE`)
      .then((rows) => { if (current) setEngagements(rows); })
      .catch(() => { if (current) setError("Could not load subscriptions."); });
    return () => { current = false; };
  }, [tenantId]);

  useEffect(() => {
    if (!scheduled) return;
    let current = true;
    apiFetch<{ installments: Installment[] }>(`/engagements/${engagementId}`)
      .then(({ installments }) => {
        if (current) setInstallments(installments.filter((row) =>
          !row.proforma && (row.status === "PENDING" || row.status === "OVERDUE")
        ));
      })
      .catch(() => { if (current) setError("Could not load installments."); });
    return () => { current = false; };
  }, [engagementId, scheduled]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!tenantId) {
      setError("Select a school.");
      return;
    }
    if (!/^\d{4}-\d{2}$/.test(billingPeriod)) {
      setError("Billing period must be in YYYY-MM format.");
      return;
    }
    if (discountEnabled && (!discountValue || Number(discountValue) <= 0)) {
      setError("Enter a discount value greater than zero, or turn the discount off.");
      return;
    }
    if (discountEnabled && !discountReason.trim()) {
      setError("Enter a reason for the discount.");
      return;
    }

    setSaving(true);
    try {
      const proforma = await apiFetch<{ id: string }>("/proformas", {
        method: "POST",
        body: JSON.stringify({
          tenantId,
          ...(engagementId ? { engagementId } : {}),
          ...(additional.length ? { additionalEngagementIds: additional } : {}),
          ...(scheduled ? { installmentNumber: Number(installment) } : {}),
          ...(planId ? { planId } : {}),
          ...(planId ? { quantity: Number(quantity) } : {}),
          billingPeriod,
          ...(discountEnabled
            ? { discountType, discountValue: Number(discountValue), discountReason: discountReason.trim() }
            : {}),
        }),
      });
      router.replace(`/invoices/proforma/${proforma.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not generate the proforma.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-2xl flex-1 px-6 py-8">
      <h1 className="text-2xl font-semibold text-zinc-900">Generate Proforma Invoice</h1>
      <p className="mt-1 text-sm text-zinc-500">
        Uses the school&apos;s approved user count and the rate in effect for the billing period.
      </p>

      <div className="mt-6">
        <Card title="New proforma">
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

            <label className="block text-sm">
              <span className="text-zinc-600">School</span>
              <SearchableSelect
                value={tenantId}
                placeholder="Select a school…"
                options={schools.map((school) => ({ id: school.id, label: school.name }))}
                onChange={(selectedId) => {
                  setTenantId(selectedId);
                  setEngagementId("");
                  setAdditional([]);
                  setEngagements([]);
                  setInstallment("");
                  setInstallments([]);
                }}
              />
              {/* searchable options are rendered by SearchableSelect */}
              {/*
                <option value="">Select a school…</option>
                {schools.map((school) => (
                  <option key={school.id} value={school.id}>
                    {school.name}
                  </option>
                ))}
              */}
            </label>

            {engagements.length > 0 && (
              <label className="block text-sm">
                <span className="text-zinc-600">Engagement to bill</span>
                <select
                  value={engagementId}
                  onChange={(e) => {
                    setEngagementId(e.target.value);
                    setAdditional([]);
                    setInstallment("");
                    setInstallments([]);
                    if (e.target.value) setPlanId("");
                  }}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                >
                  <option value="">Select an engagement</option>
                  {engagements.map((eng) => (
                    <option key={eng.id} value={eng.id}>
                      {eng.planName} · {eng.quantity} units @ ₹{eng.agreedRate}
                    </option>
                  ))}
                </select>
                <span className="mt-1 block text-xs text-zinc-400">Select which engagement to generate the proforma for.</span>
              </label>
            )}

            {selected && !scheduled && otherPurchases.length > 0 && (
              <fieldset className="space-y-2 rounded-lg border border-zinc-200 p-3 text-sm">
                <legend className="px-1 font-medium">Include other purchases</legend>
                {otherPurchases.map((row) => (
                  <label key={row.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={additional.includes(row.id)}
                      onChange={(event) => setAdditional(event.target.checked
                        ? [...additional, row.id] : additional.filter(id => id !== row.id))}
                    />
                    {row.planName} ({row.quantity} units at INR {row.agreedRate})
                  </label>
                ))}
                <p className="text-xs text-zinc-500">One invoice for this period. The earliest payment deadline applies.</p>
              </fieldset>
            )}

            {scheduled && (
              <label className="block text-sm">
                <span className="text-zinc-600">Installment</span>
                <select
                  required
                  value={installment}
                  onChange={(event) => {
                    setInstallment(event.target.value);
                    const row = installments.find((item) => item.installmentNumber === Number(event.target.value));
                    if (row) setBillingPeriod(row.dueDate.slice(0, 7));
                  }}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm"
                >
                  <option value="">{installments.length ? "Select installment" : "No available installments"}</option>
                  {installments.map((row) => (
                    <option key={row.installmentNumber} value={row.installmentNumber}>
                      #{row.installmentNumber} - {row.dueDate.slice(0, 10)} - INR {row.amount}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {!engagementId && (
              <>
                <label className="block text-sm">
                  <span className="text-zinc-600">One-time catalog item (optional)</span>
                  <SearchableSelect value={planId} placeholder="Use the school's active subscription" options={catalog.map((item) => ({ id: item.id, label: `${item.name} (${item.code})` }))} onChange={setPlanId} />
                  {/*
                    <option value="">Use the school&apos;s active subscription</option>
                    {catalog.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.code})</option>)}
                  */}
                  <span className="mt-1 block text-xs text-zinc-400">Select an item to invoice it without creating a recurring subscription.</span>
                </label>
                {planId && (
                  <label className="block text-sm">
                    <span className="text-zinc-600">Quantity</span>
                    <input type="number" min={1} step="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                  </label>
                )}
              </>
            )}

            <label className="block text-sm">
              <span className="text-zinc-600">Billing period</span>
              <input
                type="month"
                value={billingPeriod}
                onChange={(e) => setBillingPeriod(e.target.value)}
                className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
              />
            </label>

            <label className="flex items-center gap-2 text-sm text-zinc-700">
              <input type="checkbox" checked={discountEnabled} onChange={(e) => setDiscountEnabled(e.target.checked)} />
              Apply a discount or concession
            </label>

            {discountEnabled && (
              <div className="space-y-4 rounded-lg border border-zinc-200 p-4">
                <fieldset className="text-sm">
                  <legend className="text-zinc-600">Discount type</legend>
                  <div className="mt-1 flex gap-4">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="radio"
                        checked={discountType === "PERCENTAGE"}
                        onChange={() => setDiscountType("PERCENTAGE")}
                      />
                      Percentage
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input
                        type="radio"
                        checked={discountType === "FIXED_AMOUNT"}
                        onChange={() => setDiscountType("FIXED_AMOUNT")}
                      />
                      Fixed amount
                    </label>
                  </div>
                </fieldset>
                <label className="block text-sm">
                  <span className="text-zinc-600">
                    {discountType === "PERCENTAGE" ? "Discount %" : "Discount amount (₹)"}
                  </span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                  />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Reason</span>
                  <input
                    value={discountReason}
                    onChange={(e) => setDiscountReason(e.target.value)}
                    placeholder="e.g. Early-payment concession"
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                  />
                </label>
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              {saving ? "Generating…" : "Generate proforma"}
            </button>
          </form>
        </Card>
      </div>
    </div>
  );
}
