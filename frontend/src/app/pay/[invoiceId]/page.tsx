"use client";

import { use, useEffect, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";

interface PayNowData {
  invoiceNumber: string | null;
  customerName: string;
  billingPeriod: string;
  status: string;
  totalAmount: number;
  balanceDue: number;
  dueDate: string | null;
  companyName?: string;
  companyAddress?: string;
  payment: {
    upiVpa?: string;
    bankName?: string;
    bankBranch?: string;
    accountName?: string;
    accountNumber?: string;
    ifsc?: string;
    qrCodeUrl?: string;
  };
}

export default function PayNowPage({ params }: { params: Promise<{ invoiceId: string }> }) {
  const { invoiceId } = use(params);
  const [data, setData] = useState<PayNowData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [qrExpanded, setQrExpanded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_URL}/public/invoices/${invoiceId}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(res.status === 404 ? "Invoice not found." : "Could not load invoice.");
        return res.json();
      })
      .then((json) => {
        if (!cancelled) setData(json);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load invoice.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [invoiceId]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50 text-zinc-500">
        Loading invoice...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50">
        <div className="rounded-lg border border-red-200 bg-red-50 px-6 py-4 text-sm text-red-700">
          {error ?? "Invoice not found."}
        </div>
      </div>
    );
  }

  const bankRows = [
    data.payment.bankName ? { label: "Bank", value: data.payment.bankName } : null,
    data.payment.bankBranch ? { label: "Branch", value: data.payment.bankBranch } : null,
    data.payment.accountName ? { label: "Account name", value: data.payment.accountName } : null,
    data.payment.accountNumber ? { label: "Account number", value: data.payment.accountNumber } : null,
    data.payment.ifsc ? { label: "IFSC", value: data.payment.ifsc } : null,
    data.payment.upiVpa ? { label: "UPI ID", value: data.payment.upiVpa } : null,
  ].filter((row): row is { label: string; value: string } => Boolean(row));

  const hasPayment = bankRows.length > 0 || data.payment.qrCodeUrl;

  return (
    <div className="min-h-screen bg-zinc-50 px-4 py-10">
      <div className="mx-auto max-w-3xl">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:items-start">
          <div className="rounded-xl border border-zinc-200 bg-white shadow-sm">
            <div className="border-b border-zinc-100 bg-indigo-50 px-5 py-3">
              <p className="text-xs font-bold uppercase tracking-wide text-indigo-600">Details</p>
            </div>
            <div className="space-y-2 px-5 py-4 text-sm">
              <Row label="Invoice number" value={data.invoiceNumber ?? "-"} />
              <Row label="Customer" value={data.customerName} />
              <Row label="Billing period" value={data.billingPeriod} />
              <Row label="Total amount" value={`₹${data.totalAmount.toFixed(2)}`} />
              <Row label="Balance due" value={`₹${data.balanceDue.toFixed(2)}`} />
              {data.dueDate && <Row label="Due date" value={data.dueDate} />}
              <Row label="Status" value={data.status} />
            </div>

            {data.balanceDue <= 0 && (
              <div className="border-t border-zinc-100 bg-zinc-50 px-5 py-3 text-center text-sm font-medium text-emerald-700">
                This invoice is fully paid.
              </div>
            )}
          </div>

          {hasPayment && (
            <div className="rounded-xl border border-zinc-200 bg-white shadow-sm">
              <div className="border-b border-zinc-100 bg-emerald-50 px-5 py-3">
                <p className="text-xs font-bold uppercase tracking-wide text-emerald-600">Pay now</p>
              </div>
              {data.payment.qrCodeUrl && bankRows.length > 0 && (
                <p className="px-5 pt-3 text-xs text-zinc-500">
                  Scan the QR code <span className="font-semibold">or</span> use the bank details below &mdash; only one is needed.
                </p>
              )}
              <div className="px-5 py-4">
                {data.payment.qrCodeUrl && (
                  <div className="mb-4 flex flex-col items-center">
                    <button
                      type="button"
                      onClick={() => setQrExpanded(true)}
                      className="cursor-zoom-in rounded-lg"
                      aria-label="View larger QR code"
                    >
                      <img
                        src={data.payment.qrCodeUrl}
                        alt="UPI QR code"
                        className="h-36 w-36 rounded-lg border border-zinc-200 object-contain"
                      />
                    </button>
                    <p className="mt-1.5 text-[11px] text-zinc-500">Tap QR code to enlarge &middot; scan to pay via UPI</p>
                  </div>
                )}
                <div className="space-y-2 text-sm">
                  {bankRows.map((row) => (
                    <Row key={row.label} label={row.label} value={row.value} />
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-zinc-400">
          Already paid? This page updates once your payment is recorded. Contact us if you have questions.
        </p>

        <div className="mt-4 text-center">
          <p className="text-sm font-semibold text-zinc-900">{data.companyName ?? "CortexNow"}</p>
          {data.companyAddress && <p className="text-xs text-zinc-500">{data.companyAddress}</p>}
        </div>
      </div>

      {qrExpanded && data.payment.qrCodeUrl && (
        <div
          className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-black/70 p-6"
          onClick={() => setQrExpanded(false)}
        >
          <div className="flex flex-col items-center">
            <img
              src={data.payment.qrCodeUrl}
              alt="UPI QR code (enlarged)"
              className="max-h-[80vh] max-w-[90vw] rounded-lg bg-white p-4 shadow-xl"
            />
            <p className="mt-3 text-sm text-zinc-200">Tap anywhere to close</p>
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="text-zinc-500">{label}</span>
      <span className="text-right font-semibold text-zinc-900">{value}</span>
    </div>
  );
}
