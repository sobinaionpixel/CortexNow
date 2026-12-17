"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

interface ProformaItem {
  id: string;
  itemType: string;
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

interface ProformaDetail {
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
  invoiceId: string | null;
  invoiceNumber: string | null;
  items: ProformaItem[];
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(
    amount,
  );
}

export default function ProformaDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [proforma, setProforma] = useState<ProformaDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [taxReviewed, setTaxReviewed] = useState(false);
  const filter = useDataTableFilter();

  const load = useCallback(() => {
    apiFetch<ProformaDetail>(`/proformas/${id}`)
      .then(setProforma)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load this proforma.");
      });
  }, [id, router]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleConfirm() {
    setActionError(null);
    setBusy(true);
    try {
      await apiFetch(`/proformas/${id}/confirm`, { method: "POST" });
      load();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Could not confirm this proforma.");
    } finally {
      setBusy(false);
    }
  }

  async function handleConvert() {
    setActionError(null);
    setBusy(true);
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
    setActionError(null);
    setBusy(true);
    try {
      await apiFetch(`/proformas/${id}/cancel`, { method: "POST", body: JSON.stringify({ reason }) });
      load();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Could not cancel this proforma.");
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <p className="text-sm text-red-600">{error}</p>
      </div>
    );
  }

  if (!proforma) {
    return <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Loading…</div>;
  }

  return (
    <div className="mx-auto w-full max-w-4xl flex-1 px-6 py-8">
      <header className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold text-zinc-900">{proforma.proformaNumber}</h1>
            <StatusBadge status={proforma.status} />
          </div>
          <p className="mt-1 text-sm text-zinc-500">
            {proforma.schoolName} · {proforma.billingPeriod}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {proforma.status === "GENERATED" && (
            <button
              onClick={handleConfirm}
              disabled={busy}
              className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50"
            >
              Confirm
            </button>
          )}
          {proforma.status === "CONFIRMED" && (
            <button
              onClick={handleConvert}
              disabled={busy || !taxReviewed}
              className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              Issue final invoice
            </button>
          )}
          {(proforma.status === "GENERATED" || proforma.status === "CONFIRMED") && (
            <button
              onClick={handleCancel}
              disabled={busy}
              className="rounded-md border border-red-200 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              Cancel
            </button>
          )}
        </div>
      </header>

      {proforma.status === "CONFIRMED" && (
        <label className="mt-4 flex items-center justify-end gap-2 text-sm text-zinc-700">
          <input type="checkbox" checked={taxReviewed} onChange={(e) => setTaxReviewed(e.target.checked)} />
          I have reviewed the commercial and tax (GST) details
        </label>
      )}

      {actionError && <p className="mt-4 rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">{actionError}</p>}

      {proforma.invoiceId && (
        <p className="mt-4 rounded-md bg-emerald-50 px-4 py-2 text-sm text-emerald-700">
          Converted to invoice{" "}
          <Link href={`/invoices/${proforma.invoiceId}`} className="font-medium underline">
            {proforma.invoiceNumber}
          </Link>
          .
        </p>
      )}

      <div className="mt-6">
        <DataTableToolbar
          rows={proforma.items}
          filter={filter}
          dateFilter={false}
          columns={[
            { label: "Description", render: (r) => r.description },
          ]}
        />
      </div>

      <section className="mt-6">
        <Card title="Line items">
          <DataTable
            rows={proforma.items}
            rowKey={(row) => row.id}
            empty="No items."
            filter={filter}
            columns={[
              { label: "Description", render: (r) => r.description },
              { label: "Qty", render: (r) => r.quantity, align: "right" },
              { label: "Unit price", render: (r) => formatCurrency(r.unitPrice), align: "right" },
              { label: "Amount", render: (r) => formatCurrency(r.amount), align: "right" },
            ]}
          />
          <div className="mt-4 border-t border-zinc-100 pt-4 text-sm">
            <div className="grid grid-cols-2 gap-y-1.5">
              <span className="text-zinc-500">Gross amount</span>
              <span className="text-right text-zinc-700">{formatCurrency(proforma.grossAmount)}</span>
              <span className="text-zinc-500">Discount</span>
              <span className="text-right text-zinc-700">-{formatCurrency(proforma.discountAmount)}</span>
              <span className="text-zinc-500">Taxable amount</span>
              <span className="text-right text-zinc-700">{formatCurrency(proforma.taxableAmount)}</span>
              <span className="text-zinc-500">GST</span>
              <span className="text-right text-zinc-700">{formatCurrency(proforma.taxAmount)}</span>
              <span className="font-semibold text-zinc-900">Estimated total</span>
              <span className="text-right font-semibold text-zinc-900">{formatCurrency(proforma.estimatedTotal)}</span>
            </div>
          </div>
        </Card>
        <DataTablePagination filter={filter} />
      </section>
    </div>
  );
}
