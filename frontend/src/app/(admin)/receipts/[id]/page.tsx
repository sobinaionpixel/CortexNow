"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

interface ReceiptItem {
  invoiceNumber: string | null;
  amount: number;
  balanceAfter: number;
}

interface ReceiptDetail {
  id: string;
  receiptNumber: string;
  schoolName: string;
  amountReceived: number;
  receiptDate: string;
  issuedBy: string;
  transactionRef: string;
  paymentDate: string;
  items: ReceiptItem[];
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

export default function ReceiptDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [receipt, setReceipt] = useState<ReceiptDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const filter = useDataTableFilter();

  useEffect(() => {
    apiFetch<ReceiptDetail>(`/receipts/${id}`)
      .then(setReceipt)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load this receipt.");
      });
  }, [id, router]);

  if (error) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <p className="text-sm text-red-600">{error}</p>
      </div>
    );
  }

  if (!receipt) {
    return <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Loading…</div>;
  }

  return (
    <div className="mx-auto w-full max-w-3xl flex-1 px-6 py-8">
      <header>
        <h1 className="text-2xl font-semibold text-zinc-900">{receipt.receiptNumber}</h1>
        <p className="mt-1 text-sm text-zinc-500">
          {receipt.schoolName} · Issued by {receipt.issuedBy} on {formatDate(receipt.receiptDate)}
        </p>
      </header>

      <section className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
        <Card title="Payment">
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-zinc-500">Transaction ref</dt>
            <dd className="text-right text-zinc-700">{receipt.transactionRef}</dd>
            <dt className="text-zinc-500">Payment date</dt>
            <dd className="text-right text-zinc-700">{formatDate(receipt.paymentDate)}</dd>
            <dt className="font-medium text-zinc-700">Amount received</dt>
            <dd className="text-right font-medium text-emerald-600">{formatCurrency(receipt.amountReceived)}</dd>
          </dl>
        </Card>
      </section>

      <div className="mt-6">
        <DataTableToolbar
          rows={receipt.items}
          filter={filter}
          dateFilter={false}
          columns={[
            { label: "Invoice #", render: (r) => r.invoiceNumber ?? "—" },
          ]}
        />
      </div>

      <section className="mt-6">
        <Card title="Applied to invoices">
          <DataTable
            rows={receipt.items}
            rowKey={(row, idx) => row.invoiceNumber ?? idx}
            empty="No invoice lines on this receipt."
            filter={filter}
            columns={[
              { label: "Invoice #", render: (r) => r.invoiceNumber ?? "—" },
              { label: "Amount applied", render: (r) => formatCurrency(r.amount), align: "right" },
              { label: "Balance after", render: (r) => formatCurrency(r.balanceAfter), align: "right" },
            ]}
          />
        </Card>
        <DataTablePagination filter={filter} />
      </section>
    </div>
  );
}
