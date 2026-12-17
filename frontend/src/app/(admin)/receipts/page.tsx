"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, X } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

interface ReceiptRow {
  id: string;
  receiptNumber: string;
  originalReceiptNumber: string | null;
  schoolName: string;
  amountReceived: number;
  receiptDate: string;
  invoiceNumbers: string;
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(
    amount,
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(
    new Date(value),
  );
}

export default function ReceiptsPage() {
  const router = useRouter();
  const [receipts, setReceipts] = useState<ReceiptRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const filter = useDataTableFilter();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editNum, setEditNum] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function startEdit(row: ReceiptRow) {
    setEditingId(row.id);
    setEditNum(row.receiptNumber);
    setEditError(null);
  }

  async function saveNumber(id: string) {
    setEditError(null);
    setSaving(true);
    try {
      const updated = await apiFetch<ReceiptRow>(`/receipts/${id}/number`, {
        method: "PATCH",
        body: JSON.stringify({ receiptNumber: editNum.trim() }),
      });
      setReceipts((prev) =>
        prev?.map((r) =>
          r.id === id
            ? { ...r, receiptNumber: updated.receiptNumber, originalReceiptNumber: updated.originalReceiptNumber }
            : r
        ) ?? prev
      );
      setEditingId(null);
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : "Could not update the receipt number.");
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    apiFetch<ReceiptRow[]>("/receipts")
      .then(setReceipts)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load receipts.");
      });
  }, [router]);

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">
      <header>
        <h1 className="text-2xl font-semibold text-zinc-900">Receipt Management</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Every receipt generated automatically when a payment is verified.
        </p>
      </header>

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      {/* Edit receipt number popup */}
      {editingId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="w-full max-w-sm rounded-xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-zinc-900">Edit receipt number</h2>
              <button onClick={() => setEditingId(null)} className="text-zinc-400 hover:text-zinc-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <input
              value={editNum}
              onChange={(e) => setEditNum(e.target.value)}
              className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") saveNumber(editingId);
                if (e.key === "Escape") setEditingId(null);
              }}
            />
            {editError && <p className="mt-2 text-sm text-red-600">{editError}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setEditingId(null)}
                className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
              >
                Cancel
              </button>
              <button
                onClick={() => saveNumber(editingId)}
                disabled={saving}
                className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      )}

      {receipts && (
        <div className="mt-6">
          <DataTableToolbar
            rows={receipts}
            filter={filter}
            columns={[
              { label: "Receipt #", render: (r) => r.receiptNumber },
              { label: "School", render: (r) => r.schoolName },
              { label: "Invoice(s)", render: (r) => r.invoiceNumbers },
              { label: "Date", render: (r) => formatDate(r.receiptDate) },
            ]}
          />
        </div>
      )}

      <div className="mt-6">
        <Card title={receipts ? `${receipts.length} receipts` : "Receipts"}>
          {receipts === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
          ) : (
            <DataTable
              rows={receipts}
              rowKey={(row) => row.id}
              empty="No receipts issued yet."
              filter={filter}
              columns={[
                {
                  label: "Receipt #",
                  render: (r) => (
                    <div className="flex flex-col gap-0.5">
                      <div className="flex items-center gap-2">
                        <Link href={`/receipts/${r.id}`} className="font-medium text-zinc-900 hover:underline">
                          {r.receiptNumber}
                        </Link>
                        {r.originalReceiptNumber && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
                            Edited
                          </span>
                        )}
                      </div>
                      {r.originalReceiptNumber && (
                        <p className="text-xs text-zinc-400">Was: {r.originalReceiptNumber}</p>
                      )}
                    </div>
                  ),
                },
                { label: "School", render: (r) => r.schoolName },
                { label: "Invoice(s)", render: (r) => r.invoiceNumbers },
                { label: "Date", render: (r) => formatDate(r.receiptDate) },
                { label: "Amount", render: (r) => formatCurrency(r.amountReceived), align: "right" },
                {
                  label: "Edit",
                  align: "right",
                  render: (r) => (
                    <button
                      onClick={() => startEdit(r)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                      title="Edit receipt number"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                  ),
                },
              ]}
            />
          )}
        </Card>
        {receipts && <DataTablePagination filter={filter} />}
      </div>
    </div>
  );
}
