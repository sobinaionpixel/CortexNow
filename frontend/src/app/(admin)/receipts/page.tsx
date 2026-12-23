"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Mail } from "lucide-react";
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
  emailSent: boolean;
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
  const [receiptPrefix, setReceiptPrefix] = useState<string>("RCPT");

  const [sendingId, setSendingId] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const canSend = true;

  async function handleSendEmail(id: string) {
    setEmailError(null);
    setSendingId(id);
    try {
      await apiFetch(`/receipts/${id}/send-email`, { method: "POST" });
      setReceipts((prev: ReceiptRow[] | null) => prev?.map((r) => r.id === id ? { ...r, emailSent: true } : r) ?? prev);
    } catch (err) {
      setEmailError(err instanceof ApiError ? err.message : "Could not send the email.");
    } finally {
      setSendingId(null);
    }
  }

  useEffect(() => {
    Promise.all([
      apiFetch<ReceiptRow[]>("/receipts"),
      apiFetch<{ receiptPrefix: string }>("/settings"),
    ])
      .then(([r, s]) => {
        setReceipts(r);
        if (s?.receiptPrefix) setReceiptPrefix(s.receiptPrefix);
      })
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
        <p className="mt-1 text-xs text-zinc-400">
          Receipt prefix: <span className="font-semibold text-zinc-600">{receiptPrefix}</span>
          &ensp;·&ensp;New receipts will be numbered <span className="font-semibold text-zinc-600">{receiptPrefix}-YYYY-NNNN</span>
        </p>
      </header>

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}
      {emailError && <p className="mt-6 text-sm text-red-600">{emailError}</p>}

      {receipts && (
        <div className="mt-6">
          <DataTableToolbar
            rows={receipts}
            filter={filter}
            columns={[
              { label: "Receipt #", render: (r) => r.receiptNumber },
              { label: "Customer", render: (r) => r.schoolName },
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
                { label: "Customer", render: (r) => r.schoolName },
                { label: "Invoice(s)", render: (r) => r.invoiceNumbers },
                { label: "Date", render: (r) => formatDate(r.receiptDate) },
                { label: "Amount", render: (r) => formatCurrency(r.amountReceived), align: "right" },
                {
                  label: "Email",
                  align: "right",
                  render: (r) => canSend ? (
                    <button
                      type="button"
                      onClick={() => handleSendEmail(r.id)}
                      disabled={sendingId === r.id}
                      title="Send receipt by email"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full text-emerald-600 hover:bg-emerald-50 disabled:opacity-50"
                    >
                      {r.emailSent ? <Check className="h-4 w-4" /> : <Mail className="h-4 w-4" />}
                    </button>
                  ) : null,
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
