"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Pencil, X, Check } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { notifyEngagementUpdate } from "@/lib/use-engagement-data";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DataTable } from "@/components/ui/DataTable";

interface ProformaItem {
  taxRate?: number | null;
  id: string;
  itemType: string;
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

interface PreviousVersion {
  proformaNumber: string;
  reason?: string;
  editedAt?: string;
  editedBy?: string;
  grossAmount: number;
  discountAmount: number;
  taxableAmount: number;
  taxAmount: number;
  estimatedTotal: number;
  items: { itemType: string; description: string; quantity: number; unitPrice: number; amount: number }[];
}

interface ProformaDetail {
  updatesEngagement: boolean;
  discountPercent: number | null;
  id: string;
  proformaNumber: string;
  schoolName: string;
  billingPeriod: string;
  status: string;
  grossAmount: number;
  discountAmount: number;
  taxableAmount: number;
  taxAmount: number;
  estimatedTotal: number;
  previousVersionData: PreviousVersion[] | null;
  invoiceId: string | null;
  invoiceNumber: string | null;
  items: ProformaItem[];
}

interface EditItem {
  id: string;
  itemType: string;
  description: string;
  quantity: string;
  unitPrice: string;
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount);
}

function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function revStatusBadge(proformaStatus: string, isMostRecent: boolean) {
  if (!isMostRecent) return { label: "Superseded", cls: "bg-zinc-100 text-zinc-500" };
  if (proformaStatus === "CONFIRMED") return { label: "Pending Confirmation", cls: "bg-amber-50 text-amber-700 border border-amber-200" };
  if (proformaStatus === "GENERATED") return { label: "Pending Review", cls: "bg-amber-50 text-amber-700 border border-amber-200" };
  return { label: "Superseded", cls: "bg-zinc-100 text-zinc-500" };
}

export default function ProformaDetailPage() {
  const { id } = useParams<{ id: string }>();
  return <ProformaDetail key={id} id={id} />;
}

function ProformaDetail({ id }: { id: string }) {
  const router = useRouter();
  const [proforma, setProforma] = useState<ProformaDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [taxReviewed, setTaxReviewed] = useState(false);

  // History accordion — only one open at a time, always closed on page load
  const [expandedRevision, setExpandedRevision] = useState<number | null>(null);
  function toggleRevision(idx: number) {
    setExpandedRevision((prev) => (prev === idx ? null : idx));
  }

  // Edit mode
  const [editing, setEditing] = useState(false);
  const [editItems, setEditItems] = useState<EditItem[]>([]);
  const [editReason, setEditReason] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    apiFetch<ProformaDetail>(`/proformas/${id}`)
      .then(setProforma)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) { router.push("/login"); return; }
        setError(err instanceof ApiError ? err.message : "Could not load this proforma.");
      });
  }, [id, router]);

  useEffect(() => { load(); }, [load]);

  function startEdit() {
    if (!proforma) return;
    setEditReason("");
    setEditItems(proforma.items.map((item) => ({
      id: item.id,
      itemType: item.itemType,
      description: item.description,
      quantity: String(item.quantity),
      unitPrice: String(item.unitPrice),
    })));
    setEditError(null);
    setEditing(true);
  }

  function cancelEdit() {
    setEditing(false);
    setEditError(null);
  }

  function updateEditItem(itemId: string, field: "quantity" | "unitPrice", value: string) {
    setEditItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        const updated = { ...it, [field]: value };
        // Auto-sync description for SUBSCRIPTION items
        if (it.itemType === "SUBSCRIPTION") {
          const qty = field === "quantity" ? value : it.quantity;
          const up = field === "unitPrice" ? value : it.unitPrice;
          const qtyNum = parseFloat(String(qty)) || 0;
          const upNum = parseFloat(String(up)) || 0;
          if (qtyNum > 0 && upNum > 0) {
            updated.description = `Subscription fee — ${qtyNum} students @ ₹${upNum}/student`;
          }
        }
        return updated;
      }),
    );
  }

  // Live-calculated totals in edit mode
  const liveCalc = useMemo(() => {
    if (!proforma || !editing) return null;
    const grossAmount = round2(
      editItems
        .filter((i) => i.itemType !== "DISCOUNT" && i.itemType !== "TAX")
        .reduce((s, i) => s + round2((parseFloat(i.quantity) || 0) * (parseFloat(i.unitPrice) || 0)), 0),
    );
    const discountAmount = proforma.discountPercent == null
      ? Number(proforma.discountAmount)
      : round2(grossAmount * proforma.discountPercent / 100);
    const taxableAmount = round2(Math.max(0, grossAmount - discountAmount));
    const origTaxable = proforma.taxableAmount;
    const gstRate = origTaxable > 0 ? round2((proforma.taxAmount / origTaxable) * 100) : 0;
    let taxAmount = round2((taxableAmount * gstRate) / 100);
    if (grossAmount > 0 && proforma.items.some(row => row.taxRate != null)) {
      let subtotal = 0;
      let allocated = 0;
      taxAmount = round2(editItems.reduce((total, row) => {
        const rate = proforma.items.find(item => item.id === row.id)?.taxRate;
        if (rate == null) return total;
        const amount = round2((parseFloat(row.quantity) || 0) * (parseFloat(row.unitPrice) || 0));
        subtotal = round2(subtotal + amount);
        const cumulative = round2(discountAmount * subtotal / grossAmount);
        const share = round2(cumulative - allocated);
        allocated = cumulative;
        return total + round2((amount - share) * Number(rate) / 100);
      }, 0));
    }
    const estimatedTotal = round2(taxableAmount + taxAmount);
    return { grossAmount, discountAmount, taxableAmount, taxAmount, estimatedTotal };
  }, [editItems, editing, proforma]);

  async function saveEdit() {
    if (!proforma) return;
    if (!editReason.trim()) {
      setEditError("Please provide a reason for this edit.");
      return;
    }
    setSaving(true);
    setEditError(null);
    try {
      const items = editItems
        .filter((i) => i.itemType !== "TAX" && i.itemType !== "DISCOUNT")
        .map((i) => ({
          id: i.id,
          description: i.description.trim(),
          quantity: parseFloat(i.quantity) || 0,
          unitPrice: parseFloat(i.unitPrice) || 0,
        }));
      const updated = await apiFetch<ProformaDetail>(`/proformas/${id}/edit`, {
        method: "PATCH",
        body: JSON.stringify({ items, reason: editReason.trim() }),
      });
      setProforma(updated);
      if (updated.updatesEngagement) notifyEngagementUpdate();
      setEditing(false);
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : "Could not save changes.");
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirm() {
    setActionError(null); setBusy(true);
    try {
      await apiFetch(`/proformas/${id}/confirm`, { method: "POST" });
      load();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Could not confirm this proforma.");
    } finally { setBusy(false); }
  }

  async function handleConvert() {
    setActionError(null); setBusy(true);
    try {
      const result = await apiFetch<{ invoiceId: string }>(`/proformas/${id}/convert`, {
        method: "POST",
        body: JSON.stringify({ taxReviewed }),
      });
      router.push(`/invoices/${result.invoiceId}`);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Could not convert this proforma to an invoice.");
      setBusy(false);
    }
  }

  async function handleCancel() {
    const reason = window.prompt("Reason for cancelling this proforma:");
    if (reason === null) return;
    setActionError(null); setBusy(true);
    try {
      await apiFetch(`/proformas/${id}/cancel`, { method: "POST", body: JSON.stringify({ reason }) });
      load();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Could not cancel this proforma.");
    } finally { setBusy(false); }
  }

  if (error) return <div className="flex flex-1 items-center justify-center"><p className="text-sm text-red-600">{error}</p></div>;
  if (!proforma) return <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Loading…</div>;

  const canEdit = proforma.status === "GENERATED" || proforma.status === "CONFIRMED";
  const totals = editing && liveCalc ? liveCalc : proforma;

  return (
    <div className="mx-auto w-full max-w-4xl flex-1 px-6 py-8">
      <header className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold text-zinc-900">{proforma.proformaNumber}</h1>
            {editing && (
              <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-600">
                Will become {proforma.proformaNumber.match(/[A-Z]$/)
                  ? proforma.proformaNumber.slice(0, -1) + String.fromCharCode(proforma.proformaNumber.charCodeAt(proforma.proformaNumber.length - 1) + 1)
                  : proforma.proformaNumber + "A"} on save
              </span>
            )}
            <StatusBadge status={proforma.status} />
            {canEdit && !editing && (
              <button
                onClick={startEdit}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                title="Edit details"
              >
                <Pencil className="h-4 w-4" />
              </button>
            )}
          </div>
          <p className="mt-1 text-sm text-zinc-500">{proforma.schoolName} · {proforma.billingPeriod}</p>
        </div>

        <div className="flex items-center gap-3">
          {editing ? (
            <>
              <button onClick={cancelEdit} className="inline-flex items-center gap-1.5 rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
                <X className="h-4 w-4" /> Cancel
              </button>
              <button onClick={saveEdit} disabled={saving} className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50">
                <Check className="h-4 w-4" /> {saving ? "Saving…" : "Save changes"}
              </button>
            </>
          ) : (
            <>
              {proforma.status === "GENERATED" && (
                <button onClick={handleConfirm} disabled={busy} className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50">Confirm</button>
              )}
              {proforma.status === "CONFIRMED" && (
                <button onClick={handleConvert} disabled={busy || !taxReviewed} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50">Issue final invoice</button>
              )}
              {(proforma.status === "GENERATED" || proforma.status === "CONFIRMED") && (
                <button onClick={handleCancel} disabled={busy} className="rounded-md border border-red-200 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50">Cancel</button>
              )}
            </>
          )}
        </div>
      </header>

      {proforma.status === "CONFIRMED" && !editing && (
        <label className="mt-4 flex items-center justify-end gap-2 text-sm text-zinc-700">
          <input type="checkbox" checked={taxReviewed} onChange={(e) => setTaxReviewed(e.target.checked)} />
          I have reviewed the commercial and tax (GST) details
        </label>
      )}

      {editError && <p className="mt-4 rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">{editError}</p>}
      {actionError && <p className="mt-4 rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">{actionError}</p>}

      {proforma.invoiceId && (
        <p className="mt-4 rounded-md bg-emerald-50 px-4 py-2 text-sm text-emerald-700">
          Converted to invoice{" "}
          <Link href={`/invoices/${proforma.invoiceId}`} className="font-medium underline">{proforma.invoiceNumber}</Link>.
        </p>
      )}

      <section className="mt-6">
        <Card title="Line items">
          {editing ? (
            <div>
              {proforma.updatesEngagement && (
                <p className="mb-3 text-sm text-zinc-600">
                  Saving a change to quantity or unit price updates both values on the linked subscription.
                </p>
              )}
              <div className="grid grid-cols-[1fr_90px_110px_110px] gap-3 border-b border-zinc-100 pb-2 text-xs font-medium text-zinc-500">
                <span>Description</span>
                <span className="text-right">Qty</span>
                <span className="text-right">Unit price</span>
                <span className="text-right">Amount</span>
              </div>
              {editItems.map((item) => {
                const qty = parseFloat(item.quantity) || 0;
                const up = parseFloat(item.unitPrice) || 0;
                const amt = round2(qty * up);
                const isTax = item.itemType === "TAX";
                const isDiscount = item.itemType === "DISCOUNT";
                const calculated = isTax ? liveCalc?.taxAmount : isDiscount && liveCalc ? -liveCalc.discountAmount : undefined;
                return (
                  <div key={item.id} className="grid grid-cols-[1fr_90px_110px_110px] items-center gap-3 border-b border-zinc-50 py-2">
                    {/* Description: read-only display */}
                    <span className="truncate text-sm text-zinc-700">
                      {proforma.updatesEngagement && item.itemType === "CATALOG_ITEM"
                        ? item.description.replace(/ × \d+$/, "") + (qty > 1 ? ` × ${qty}` : "")
                        : item.description}
                    </span>
                    <input
                      type="number"
                      value={item.quantity}
                      onChange={(e) => updateEditItem(item.id, "quantity", e.target.value)}
                      disabled={isTax || isDiscount}
                      className="w-full rounded-md border border-zinc-300 px-2 py-1.5 text-right text-sm focus:border-zinc-500 focus:outline-none disabled:bg-zinc-50 disabled:text-zinc-400"
                      min="1"
                    />
                    <input
                      type="number"
                      value={calculated ?? item.unitPrice}
                      onChange={(e) => updateEditItem(item.id, "unitPrice", e.target.value)}
                      disabled={isTax || isDiscount}
                      className="w-full rounded-md border border-zinc-300 px-2 py-1.5 text-right text-sm focus:border-zinc-500 focus:outline-none disabled:bg-zinc-50 disabled:text-zinc-400"
                      min="0"
                      step="0.01"
                    />
                    <span className="text-right text-sm font-medium text-zinc-800">
                      {formatCurrency(calculated ?? amt)}
                    </span>
                  </div>
                );
              })}
              {/* Reason for edit */}
              <div className="mt-4 border-t border-zinc-100 pt-4">
                <label className="block text-sm">
                  <span className="font-medium text-zinc-700">Reason for edit <span className="text-red-500">*</span></span>
                  <textarea
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    rows={2}
                    placeholder="Describe why this proforma is being edited…"
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none resize-none"
                  />
                </label>
              </div>
            </div>
          ) : (
            <DataTable
              rows={proforma.items}
              rowKey={(row) => row.id}
              empty="No items."
              pagination={false}
              columns={[
                { label: "Description", render: (r) => r.description },
                { label: "Qty", render: (r) => r.quantity, align: "right" },
                { label: "Unit price", render: (r) => formatCurrency(r.unitPrice), align: "right" },
                { label: "Amount", render: (r) => formatCurrency(r.amount), align: "right" },
              ]}
            />
          )}

          {/* Totals */}
          <div className="mt-4 border-t border-zinc-100 pt-4 text-sm">
            <div className="grid grid-cols-2 gap-y-1.5">
              <span className="text-zinc-500">Gross amount</span>
              <span className="text-right text-zinc-700">{formatCurrency(totals.grossAmount)}</span>
              <span className="text-zinc-500">Discount</span>
              <span className="text-right text-zinc-700">-{formatCurrency(totals.discountAmount)}</span>
              <span className="text-zinc-500">Taxable amount</span>
              <span className="text-right text-zinc-700">{formatCurrency(totals.taxableAmount)}</span>
              <span className="text-zinc-500">GST</span>
              <span className="text-right text-zinc-700">{formatCurrency(totals.taxAmount)}</span>
              <span className="font-semibold text-zinc-900">Estimated total</span>
              <span className={`text-right font-semibold ${editing ? "text-blue-700" : "text-zinc-900"}`}>
                {formatCurrency(totals.estimatedTotal)}
              </span>
            </div>
          </div>
        </Card>
      </section>

      {/* Revision History */}
      {proforma.previousVersionData && proforma.previousVersionData.length > 0 && !editing && (
        <section className="mt-6">
          <h2 className="mb-3 text-base font-semibold text-zinc-900">Revision History</h2>
          <div className="space-y-2">
            {proforma.previousVersionData.map((rev, idx) => {
              const history = proforma.previousVersionData!;
              const total = history.length;
              const versionNum = total - idx;
              const expanded = expandedRevision === idx;

              // Next version items & total (what this was replaced by)
              const nextItems: { itemType: string; quantity: number; unitPrice: number; amount: number }[] =
                idx === 0 ? proforma.items : history[idx - 1].items;
              const nextTotal = idx === 0 ? proforma.estimatedTotal : history[idx - 1].estimatedTotal;

              const prevSub = rev.items.find((i) => i.itemType === "SUBSCRIPTION");
              const nextSub = nextItems.find((i) => i.itemType === "SUBSCRIPTION");
              const countDiff = prevSub && nextSub ? nextSub.quantity - prevSub.quantity : null;
              const amtDiff = nextTotal - rev.estimatedTotal;

              const dateStr = rev.editedAt
                ? new Date(rev.editedAt).toLocaleString("en-IN", {
                    day: "numeric", month: "short", year: "numeric",
                    hour: "2-digit", minute: "2-digit",
                  })
                : null;

              return (
                <div key={idx} className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
                  {/* Row header */}
                  <button
                    onClick={() => toggleRevision(idx)}
                    className="flex w-full items-center gap-3 px-5 py-4 text-left hover:bg-zinc-50"
                  >
                    <span className="w-3 shrink-0 text-xs text-zinc-400">{expanded ? "▼" : "▶"}</span>

                    {/* Version badge */}
                    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                      idx === 0 ? "bg-blue-600 text-white" : "border border-zinc-300 text-zinc-500"
                    }`}>
                      {versionNum}
                    </span>

                    <span className="shrink-0 text-sm font-semibold text-zinc-800">
                      Version {versionNum} – {rev.proformaNumber}
                    </span>

                    <span className="shrink-0 text-sm font-medium text-zinc-700">{formatCurrency(rev.estimatedTotal)}</span>

                    {rev.reason ? (
                      <span className="min-w-0 flex-1 truncate text-xs text-zinc-500">Reason: {rev.reason}</span>
                    ) : (
                      <span className="flex-1" />
                    )}

                    {rev.editedBy && (
                      <span className="shrink-0 text-xs text-zinc-500">By: {rev.editedBy}</span>
                    )}

                    {dateStr && (
                      <span className="shrink-0 text-xs text-zinc-400">{dateStr}</span>
                    )}

                    {(() => {
                      const badge = revStatusBadge(proforma.status, idx === 0);
                      return (
                        <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${badge.cls}`}>
                          {badge.label}
                        </span>
                      );
                    })()}
                  </button>

                  {/* Expanded panels */}
                  {expanded && (
                    <div className="border-t border-zinc-100 bg-zinc-50 p-5">
                      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)] gap-4">

                        {/* Panel 1: Invoice Details */}
                        <div className="rounded-lg border border-zinc-200 bg-white p-4">
                          <div className="mb-3 flex items-center gap-2">
                            <span className="text-blue-500">📄</span>
                            <span className="text-xs font-semibold text-zinc-700">Invoice Details (Version {versionNum})</span>
                          </div>
                          <dl className="space-y-2 text-xs">
                            <div className="flex justify-between gap-2">
                              <dt className="text-zinc-500">Invoice No.</dt>
                              <dd className="text-right font-medium text-zinc-800">{rev.proformaNumber}</dd>
                            </div>
                            <div className="flex justify-between gap-2">
                              <dt className="text-zinc-500">Version</dt>
                              <dd className="font-medium text-zinc-800">
                                {versionNum === 1 ? "1 (Original)" : `${versionNum} (Revised)`}
                              </dd>
                            </div>
                            {rev.editedAt && (
                              <div className="flex justify-between gap-2">
                                <dt className="text-zinc-500">Invoice Date</dt>
                                <dd className="text-right font-medium text-zinc-800">
                                  {new Date(rev.editedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                                </dd>
                              </div>
                            )}
                            <div className="flex justify-between gap-2">
                              <dt className="text-zinc-500">Customer</dt>
                              <dd className="text-right font-medium text-zinc-800">{proforma.schoolName}</dd>
                            </div>
                            <div className="flex justify-between gap-2">
                              <dt className="text-zinc-500">Billing Period</dt>
                              <dd className="text-right font-medium text-zinc-800">{proforma.billingPeriod}</dd>
                            </div>
                          </dl>
                        </div>

                        {/* Panel 2: Line Items */}
                        <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
                          <div className="flex items-center gap-2 px-4 pb-3 pt-4">
                            <span className="text-blue-500">📋</span>
                            <span className="text-xs font-semibold text-zinc-700">Line Items</span>
                          </div>
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="border-t border-zinc-100 bg-zinc-50">
                                <th className="px-3 py-2 text-left font-medium text-zinc-500">#</th>
                                <th className="px-3 py-2 text-left font-medium text-zinc-500">Description</th>
                                <th className="px-3 py-2 text-right font-medium text-zinc-500">Qty</th>
                                <th className="px-3 py-2 text-right font-medium text-zinc-500">Unit Price</th>
                                <th className="px-3 py-2 text-right font-medium text-zinc-500">Amount</th>
                              </tr>
                            </thead>
                            <tbody>
                              {rev.items.filter((i) => i.itemType !== "TAX").map((item, i) => (
                                <tr key={i} className="border-t border-zinc-50">
                                  <td className="px-3 py-2 text-zinc-400">{i + 1}</td>
                                  <td className="px-3 py-2 text-zinc-700">{item.description}</td>
                                  <td className="px-3 py-2 text-right text-zinc-700">{item.quantity}</td>
                                  <td className="px-3 py-2 text-right text-zinc-700">{formatCurrency(item.unitPrice)}</td>
                                  <td className="px-3 py-2 text-right text-zinc-700">{formatCurrency(item.amount)}</td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot>
                              <tr className="border-t border-zinc-200 bg-blue-50">
                                <td colSpan={4} className="px-3 py-2 font-semibold text-blue-700">Total</td>
                                <td className="px-3 py-2 text-right font-semibold text-blue-700">{formatCurrency(rev.estimatedTotal)}</td>
                              </tr>
                            </tfoot>
                          </table>
                        </div>

                        {/* Panel 3: Change Summary */}
                        <div className="rounded-lg border border-zinc-200 bg-white p-4">
                          <div className="mb-3 flex items-center gap-2">
                            <span className="text-blue-500">📊</span>
                            <span className="text-xs font-semibold text-zinc-700">Change Summary (vs. Version {versionNum + 1})</span>
                          </div>
                          <div className="space-y-4">
                            {prevSub && nextSub && countDiff !== null && (
                              <div>
                                <p className="mb-1.5 text-xs text-zinc-500">Student Count</p>
                                <div className="flex items-center gap-1.5 text-sm">
                                  <span className="font-medium text-zinc-700">{prevSub.quantity}</span>
                                  <span className="text-zinc-400">→</span>
                                  <span className="font-medium text-zinc-700">{nextSub.quantity}</span>
                                  <span className={`ml-1 text-xs font-semibold ${countDiff >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                                    ({countDiff >= 0 ? "+" : ""}{countDiff})
                                  </span>
                                </div>
                              </div>
                            )}
                            <div>
                              <p className="mb-1.5 text-xs text-zinc-500">Amount</p>
                              <div className="flex flex-wrap items-center gap-1.5 text-sm">
                                <span className="font-medium text-zinc-700">{formatCurrency(rev.estimatedTotal)}</span>
                                <span className="text-zinc-400">→</span>
                                <span className="font-medium text-zinc-700">{formatCurrency(nextTotal)}</span>
                                <span className={`ml-1 text-xs font-semibold ${amtDiff >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                                  ({amtDiff >= 0 ? "+" : "−"}{formatCurrency(Math.abs(amtDiff))})
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>

                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
