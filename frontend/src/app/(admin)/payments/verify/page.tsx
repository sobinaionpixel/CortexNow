"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

interface PaymentRow {
  id: string;
  schoolName: string;
  invoiceId: string | null;
  invoiceNumber: string;
  status: string;
  amountSubmitted: number;
  transactionRef: string;
  paymentDate: string;
  payerName: string | null;
  isDuplicateRef: boolean;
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

export default function PaymentVerificationPage() {
  const router = useRouter();
  const [payments, setPayments] = useState<PaymentRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const filter = useDataTableFilter();
  const [actionError, setActionError] = useState<string | null>(null);
  const canApprove = true;
  const canReject = true;

  function load() {
    apiFetch<PaymentRow[]>("/payments?status=SUBMITTED")
      .then(setPayments)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load the verification queue.");
      });
  }

  useEffect(() => {
    load();
  }, []);

  async function decide(id: string, decision: "APPROVED" | "REJECTED") {
    setActionError(null);
    if (decision === "REJECTED") {
      const notes = window.prompt("Reason for rejecting this payment:");
      if (notes === null) return;
      await submit(id, decision, { notes });
      return;
    }
    await submit(id, decision, {});
  }

  async function submit(id: string, decision: "APPROVED" | "REJECTED", extra: { notes?: string }) {
    setBusyId(id);
    try {
      await apiFetch(`/payments/${id}/verify`, {
        method: "POST",
        body: JSON.stringify({ decision, ...extra }),
      });
      load();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Could not record this decision.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">
      <header>
        <h1 className="text-2xl font-semibold text-zinc-900">Payment Verification</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Confirm the actual bank credit before approving — a UPI QR code or bank reference alone doesn&apos;t
          confirm payment.
        </p>
      </header>

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}
      {actionError && <p className="mt-6 rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">{actionError}</p>}

      {payments && (
        <div className="mt-6">
          <DataTableToolbar
            rows={payments}
            filter={filter}
            columns={[
              { label: "Customer", render: (r) => r.schoolName },
              { label: "Invoice", render: (r) => r.invoiceNumber },
              { label: "Ref", render: (r) => r.transactionRef },
              { label: "Payer", render: (r) => r.payerName ?? "—" },
              { label: "Date", render: (r) => formatDate(r.paymentDate) },
            ]}
          />
        </div>
      )}

      <div className="mt-6">
        <Card title={payments ? `${payments.length} awaiting verification` : "Awaiting verification"}>
          {payments === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
          ) : (
            <DataTable
              rows={payments}
              rowKey={(row) => row.id}
              empty="Nothing waiting on verification."
              filter={filter}
              columns={[
                { label: "Customer", render: (r) => r.schoolName },
                { label: "Invoice", render: (r) => r.invoiceNumber },
                { label: "Ref", render: (r) => r.transactionRef },
                { label: "Payer", render: (r) => r.payerName ?? "—" },
                { label: "Date", render: (r) => formatDate(r.paymentDate) },
                { label: "Amount", render: (r) => formatCurrency(r.amountSubmitted), align: "right" },
                {
                  label: "",
                  render: (r) => (
                    <div className="flex items-center justify-end gap-2">
                      {r.isDuplicateRef && (
                        <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-600">
                          Duplicate ref
                        </span>
                      )}
                      {canApprove && <button
                        onClick={() => decide(r.id, "APPROVED")}
                        disabled={busyId === r.id}
                        className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        Approve
                      </button>}
                      {canReject && <button
                        onClick={() => decide(r.id, "REJECTED")}
                        disabled={busyId === r.id}
                        className="rounded-md border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                      >
                        Reject
                      </button>}
                    </div>
                  ),
                  align: "right",
                },
              ]}
            />
          )}
        </Card>
        {payments && <DataTablePagination filter={filter} />}
      </div>
    </div>
  );
}
