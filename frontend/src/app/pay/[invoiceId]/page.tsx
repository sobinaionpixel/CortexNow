"use client";

import { use, useEffect, useState } from "react";
import { CreditCard } from "lucide-react";
import type { ReactNode } from "react";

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
  receipt: { id: string; receiptNumber: string } | null;
}

function PayShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-screen flex-1 overflow-hidden bg-zinc-50">
      <aside className="hidden h-full w-64 shrink-0 flex-col border-r border-zinc-200 bg-white lg:flex">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
            C
          </span>
          <div>
            <p className="text-sm font-semibold tracking-wide text-zinc-900">CortexNow</p>
            <p className="text-xs text-zinc-400">Super Admin Panel</p>
          </div>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 pb-6">
          <div className="mb-5">
            <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Payments
            </p>
            <ul className="space-y-0.5">
              <li>
                <span className="flex items-center gap-2.5 rounded-md bg-indigo-50 px-2.5 py-2 text-sm font-medium text-indigo-700">
                  <CreditCard className="h-4 w-4 shrink-0 text-indigo-600" />
                  <span className="truncate">Payment Submissions</span>
                </span>
              </li>
            </ul>
          </div>
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center justify-between border-b border-zinc-200 bg-white px-6 py-3">
          <div className="flex items-center gap-3 lg:hidden">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white">C</span>
            <span className="text-sm font-semibold text-zinc-700">CortexNow</span>
          </div>
          <span className="hidden text-sm font-semibold text-zinc-700 lg:block">Payment Submissions</span>
          <span className="text-xs text-zinc-400">Powered by CortexNow</span>
        </header>
        <main className="flex-1 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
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
      .then((json) => { if (!cancelled) setData(json); })
      .catch((err) => { if (!cancelled) setError(err instanceof Error ? err.message : "Could not load invoice."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [invoiceId]);

  if (loading) {
    return (
      <PayShell>
        <div className="flex h-full items-center justify-center text-sm text-zinc-500">
          Loading invoice...
        </div>
      </PayShell>
    );
  }

  if (error || !data) {
    return (
      <PayShell>
        <div className="flex h-full items-center justify-center p-10">
          <div className="rounded-lg border border-red-200 bg-red-50 px-6 py-4 text-sm text-red-700">
            {error ?? "Invoice not found."}
          </div>
        </div>
      </PayShell>
    );
  }

  const hasUpi = !!(data.payment.qrCodeUrl || data.payment.upiVpa);
  const hasBank = !!(data.payment.bankName || data.payment.accountNumber);

  return (
    <PayShell>
      <div className="bg-gray-50 px-6 py-8 min-h-full">
        <div className="mx-auto max-w-4xl space-y-6">

          {/* Invoice Summary */}
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
            <div className="px-6 py-5 border-b border-gray-100">
              <h2 className="text-xl font-bold text-gray-900">Invoice Summary</h2>
            </div>
            <div className="p-6">
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                {/* Left: invoice meta */}
                <div className="space-y-3">
                  <MetaRow label="Customer / Organization" value={data.customerName} />
                  <MetaRow label="Invoice Number" value={data.invoiceNumber ?? "-"} />
                  <MetaRow label="Billing Period" value={data.billingPeriod} />
                  {data.dueDate && <MetaRow label="Due Date" value={data.dueDate} />}
                  <MetaRow label="Status" value={data.status} />
                </div>

                {/* Right: amount table */}
                <div>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-gray-500">
                        <th className="pb-2 font-medium">Description</th>
                        <th className="pb-2 font-medium text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      <tr>
                        <td className="py-2 text-gray-700">Subscription Plan</td>
                        <td className="py-2 text-right font-medium text-gray-900">
                          ₹{data.totalAmount.toFixed(2)}
                        </td>
                      </tr>
                      {data.balanceDue !== data.totalAmount && (
                        <tr>
                          <td className="py-2 text-gray-500">Amount Paid</td>
                          <td className="py-2 text-right text-gray-700">
                            -₹{(data.totalAmount - data.balanceDue).toFixed(2)}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                  <div className="mt-3 flex items-center justify-between rounded-lg bg-amber-50 px-4 py-3">
                    <span className="font-bold text-gray-900">
                      {data.balanceDue <= 0 ? "Paid in Full" : "Total Amount Due"}
                    </span>
                    <span className="text-lg font-bold text-gray-900">
                      ₹{data.balanceDue <= 0 ? data.totalAmount.toFixed(2) : data.balanceDue.toFixed(2)}
                    </span>
                  </div>
                  {data.balanceDue <= 0 && (
                    <p className="mt-2 text-center text-xs font-medium text-emerald-600">
                      This invoice is fully paid.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Receipt banner */}
          {data.receipt && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-emerald-800">Payment received</p>
                <p className="text-xs text-emerald-600 mt-0.5">Receipt {data.receipt.receiptNumber} has been generated for this invoice.</p>
              </div>
              <a
                href={`${API_URL}/public/invoices/${invoiceId}/receipt-pdf`}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors"
              >
                View Receipt
              </a>
            </div>
          )}

          {/* Payment Methods */}
          {(hasUpi || hasBank) && (
            <div>
              <div className="mb-4 flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-100 text-amber-600">
                  <CreditCard className="h-4 w-4" />
                </span>
                <h2 className="text-xl font-bold text-gray-900">Payment Methods</h2>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {/* UPI card */}
                {hasUpi && (
                  <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
                    <div className="flex items-center gap-3 bg-[#1B2A4A] px-5 py-3.5">
                      {/* UPI flame icon */}
                      <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none">
                        <path d="M12 2C9 7 7 9 7 13a5 5 0 0010 0c0-4-2-6-5-11z" fill="#FF6B00"/>
                        <path d="M12 8c-1.5 2.5-2 4-2 5a2 2 0 004 0c0-1-.5-2.5-2-5z" fill="#FFB347"/>
                      </svg>
                      <span className="font-semibold text-white">Scan &amp; Pay via UPI</span>
                    </div>
                    <div className="flex gap-5 p-5">
                      {data.payment.qrCodeUrl && (
                        <div className="flex flex-col items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setQrExpanded(true)}
                            className="cursor-zoom-in"
                            aria-label="Enlarge QR code"
                          >
                            <img
                              src={data.payment.qrCodeUrl}
                              alt="UPI QR code"
                              className="h-32 w-32 rounded-lg border border-gray-200 object-contain"
                            />
                          </button>
                          <p className="text-[11px] text-gray-400">Scan using any UPI app</p>
                        </div>
                      )}
                      {data.payment.upiVpa && (
                        <div className="flex flex-col justify-center gap-4">
                          <div>
                            <p className="text-xs text-indigo-500 font-medium mb-0.5">UPI ID</p>
                            <p className="font-bold text-gray-900">{data.payment.upiVpa}</p>
                          </div>
                          {data.payment.accountName && (
                            <div className="border-t border-gray-100 pt-3">
                              <p className="text-xs text-indigo-500 font-medium mb-0.5">Beneficiary Name</p>
                              <p className="font-semibold text-gray-900">{data.payment.accountName}</p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Bank card */}
                {hasBank && (
                  <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
                    <div className="flex items-center gap-3 bg-[#1B2A4A] px-5 py-3.5">
                      {/* Bank icon */}
                      <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-amber-400" fill="currentColor">
                        <path d="M12 2L3 7h18L12 2zm-7 6v8H4v2h16v-2h-1V8H5zm2 0h2v8H7V8zm4 0h2v8h-2V8zm4 0h2v8h-2V8z"/>
                      </svg>
                      <span className="font-semibold text-white">Bank Transfer</span>
                    </div>
                    <div className="flex gap-5 p-5">
                      {/* Bank building illustration */}
                      <div className="shrink-0 flex items-center justify-center">
                        <svg viewBox="0 0 64 64" className="h-20 w-20 text-[#1B2A4A] opacity-20" fill="currentColor">
                          <path d="M32 4L8 18h48L32 4zM14 20v22H10v4h44v-4h-4V20H14zm4 0h6v22h-6V20zm10 0h6v22h-6V20zm10 0h6v22h-6V20z"/>
                        </svg>
                      </div>
                      <div className="flex-1 space-y-2 text-sm">
                        {data.payment.accountName && (
                          <BankRow label="Account Name" value={data.payment.accountName} />
                        )}
                        {data.payment.bankName && (
                          <BankRow label="Bank Name" value={data.payment.bankName} />
                        )}
                        {data.payment.bankBranch && (
                          <BankRow label="Branch" value={data.payment.bankBranch} />
                        )}
                        {data.payment.accountNumber && (
                          <BankRow label="Account Number" value={data.payment.accountNumber} />
                        )}
                        {data.payment.ifsc && (
                          <BankRow label="IFSC" value={data.payment.ifsc} />
                        )}
                      </div>
                    </div>
                    <div className="mx-5 mb-4 flex items-center gap-2 rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-700">
                      <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0 fill-current"><path fillRule="evenodd" d="M18 10A8 8 0 11 2 10a8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zm-1 9a1 1 0 01-1-1v-4a1 1 0 112 0v4a1 1 0 01-1 1z" clipRule="evenodd"/></svg>
                      Please verify the beneficiary name before paying.
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          <p className="text-center text-xs text-gray-400">
            Already paid? This page updates once your payment is recorded. Contact us if you have questions.
          </p>
          {data.companyName && (
            <div className="text-center">
              <p className="text-sm font-semibold text-gray-700">{data.companyName}</p>
              {data.companyAddress && <p className="text-xs text-gray-400">{data.companyAddress}</p>}
            </div>
          )}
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
    </PayShell>
  );
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start gap-4">
      <span className="w-44 shrink-0 text-sm text-indigo-400">{label}</span>
      <span className="text-sm font-semibold text-gray-900">{value}</span>
    </div>
  );
}

function BankRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-2">
      <span className="text-gray-400 shrink-0">{label}</span>
      <span className="text-right font-semibold text-gray-900">{value}</span>
    </div>
  );
}
