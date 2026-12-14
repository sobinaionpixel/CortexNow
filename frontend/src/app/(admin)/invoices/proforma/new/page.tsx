"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";

interface SchoolOption {
  id: string;
  name: string;
  status: string;
}

function currentBillingPeriod() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export default function GenerateProformaPage() {
  const router = useRouter();
  const [schools, setSchools] = useState<SchoolOption[]>([]);

  const [tenantId, setTenantId] = useState("");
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
  }, []);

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
        Uses the school&apos;s approved student count and the rate in effect for the billing period.
      </p>

      <div className="mt-6">
        <Card title="New proforma">
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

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
