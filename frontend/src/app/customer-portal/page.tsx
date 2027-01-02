"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getStoredUser, getToken, clearSession, apiFetch, ApiError } from "@/lib/api";

interface PortalInvoice {
  id: string;
  invoiceNumber: string | null;
  billingPeriod: string;
  status: string;
  totalAmount: number;
  balanceDue: number;
  dueDate: string | null;
}

function rupees(value: number) {
  return `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const STATUS_STYLE: Record<string, string> = {
  PAID: "bg-emerald-50 text-emerald-700",
  PARTIALLY_PAID: "bg-amber-50 text-amber-700",
  OVERDUE: "bg-red-50 text-red-700",
  ISSUED: "bg-zinc-100 text-zinc-700",
};

export default function CustomerPortalPage() {
  const router = useRouter();
  const [invoices, setInvoices] = useState<PortalInvoice[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const user = getStoredUser();
    if (!getToken() || !user || user.role !== "CUSTOMER") {
      router.replace(`/login?returnTo=${encodeURIComponent("/customer-portal")}`);
      return;
    }
    apiFetch<PortalInvoice[]>("/customer-portal/invoices")
      .then(setInvoices)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load your invoices."));
  }, [router]);

  function signOut() {
    clearSession();
    router.replace("/login");
  }

  return (
    <div className="min-h-screen bg-zinc-50">
      <header className="flex items-center justify-between border-b border-zinc-200 bg-white px-6 py-4">
        <div className="flex items-center gap-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">C</span>
          <span className="text-base font-semibold text-zinc-800">CortexNow</span>
        </div>
        <button type="button" onClick={signOut} className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-600 hover:bg-zinc-100">
          Sign out
        </button>
      </header>

      <main className="mx-auto max-w-3xl px-6 py-10">
        <h1 className="text-2xl font-semibold text-zinc-900">Your invoices</h1>
        <p className="mt-1 text-sm text-zinc-500">View and pay your invoices online.</p>

        {error && <p className="mt-6 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

        {!error && !invoices && <p className="mt-6 text-sm text-zinc-400">Loading…</p>}

        {invoices && invoices.length === 0 && (
          <p className="mt-6 rounded-md border border-zinc-200 bg-white px-4 py-6 text-center text-sm text-zinc-400">
            You have no invoices yet.
          </p>
        )}

        {invoices && invoices.length > 0 && (
          <div className="mt-6 divide-y divide-zinc-100 rounded-lg border border-zinc-200 bg-white">
            {invoices.map((inv) => (
              <Link
                key={inv.id}
                href={`/pay/${inv.id}`}
                className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-zinc-50"
              >
                <div>
                  <p className="font-medium text-zinc-900">{inv.invoiceNumber ?? inv.billingPeriod}</p>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    {inv.billingPeriod}
                    {inv.dueDate && ` · Due ${new Date(inv.dueDate).toLocaleDateString("en-IN")}`}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[inv.status] ?? "bg-zinc-100 text-zinc-700"}`}>
                    {inv.status.replace(/_/g, " ")}
                  </span>
                  <span className="text-right text-sm font-semibold text-zinc-900">
                    {inv.balanceDue > 0 ? rupees(inv.balanceDue) : "Paid"}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
