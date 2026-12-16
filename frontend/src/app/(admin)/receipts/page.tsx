"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

interface ReceiptRow {
  id: string;
  receiptNumber: string;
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
                    <Link href={`/receipts/${r.id}`} className="font-medium text-zinc-900 hover:underline">
                      {r.receiptNumber}
                    </Link>
                  ),
                },
                { label: "School", render: (r) => r.schoolName },
                { label: "Invoice(s)", render: (r) => r.invoiceNumbers },
                { label: "Date", render: (r) => formatDate(r.receiptDate) },
                { label: "Amount", render: (r) => formatCurrency(r.amountReceived), align: "right" },
              ]}
            />
          )}
        </Card>
        {receipts && <DataTablePagination filter={filter} />}
      </div>
    </div>
  );
}
