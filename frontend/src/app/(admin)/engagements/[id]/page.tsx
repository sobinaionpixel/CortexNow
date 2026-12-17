"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";

interface Engagement {
  id: string;
  status: "ACTIVE" | "COMPLETED" | "CANCELLED" | "SUSPENDED";
  chargeType: "ONE_TIME" | "INSTALLMENT" | "RECURRING" | "CUSTOM";
  pricingBasis: string;
  unitDescription: string | null;
  billingCycle: string | null;
  customIntervalMonths: number | null;
  agreedRate: number;
  agreedGstRate: number | null;
  quantity: number;
  dueDays: number;
  startDate: string;
  endDate: string | null;
  notes: string | null;
  createdAt: string;
  customerName: string;
  planId: string;
  planName: string;
  planCode: string;
  installments: Installment[];
  proformas: ProformaRef[];
}

interface Installment {
  id: string;
  installmentNumber: number;
  dueDate: string;
  amount: number;
  status: "PENDING" | "PAID" | "OVERDUE" | "WAIVED";
  paidAt: string | null;
  proforma: { id: string; proformaNumber: string } | null;
}

interface ProformaRef {
  id: string;
  proformaNumber: string;
  billingPeriod: string | null;
  estimatedTotal: number;
  status: string;
  createdAt: string;
}

const STATUS_COLORS: Record<string, string> = {
  ACTIVE: "bg-green-100 text-green-800",
  COMPLETED: "bg-blue-100 text-blue-800",
  CANCELLED: "bg-red-100 text-red-800",
  SUSPENDED: "bg-yellow-100 text-yellow-800",
};

const INSTALLMENT_STATUS_COLORS: Record<string, string> = {
  PENDING: "bg-zinc-100 text-zinc-700",
  PAID: "bg-green-100 text-green-800",
  OVERDUE: "bg-red-100 text-red-800",
  WAIVED: "bg-zinc-100 text-zinc-500",
};

const CYCLE_LABELS: Record<string, string> = {
  MONTHLY: "Monthly", QUARTERLY: "Quarterly", HALF_YEARLY: "Half-yearly", ANNUAL: "Annual", CUSTOM: "Custom",
};

function fmt(d: string) {
  return new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function fmtCurrency(n: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(n);
}

function chargeTypeLabel(t: string) {
  if (t === "ONE_TIME") return "One-time";
  if (t === "INSTALLMENT") return "Installment";
  if (t === "CUSTOM") return "Custom";
  return "Recurring";
}

export default function EngagementDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [engagement, setEngagement] = useState<Engagement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [showCancelModal, setShowCancelModal] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<Engagement>(`/engagements/${id}`);
      setEngagement(data);
    } catch {
      setError("Could not load engagement.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  async function action(path: string, body?: object) {
    setActionError(null);
    setActing(true);
    try {
      await apiFetch(`/engagements/${id}/${path}`, { method: "POST", body: body ? JSON.stringify(body) : undefined });
      await load();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Action failed.");
    } finally {
      setActing(false);
    }
  }

  async function generateProforma(installmentNumber?: number) {
    setActionError(null);
    setActing(true);
    try {
      await apiFetch("/proformas/generate", {
        method: "POST",
        body: JSON.stringify(installmentNumber != null
          ? { engagementId: id, installmentNumber }
          : { engagementId: id, billingPeriod: new Date().toISOString().slice(0, 7) }
        ),
      });
      await load();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Could not generate proforma.");
    } finally {
      setActing(false);
    }
  }

  if (loading) return <div className="flex flex-1 items-center justify-center py-20 text-sm text-zinc-500">Loading…</div>;
  if (error || !engagement) return <div className="flex flex-1 items-center justify-center py-20 text-sm text-red-600">{error ?? "Not found."}</div>;

  const e = engagement;
  const canPause = e.status === "ACTIVE";
  const canResume = e.status === "SUSPENDED";
  const canCancel = e.status === "ACTIVE" || e.status === "SUSPENDED";
  const canComplete = e.status === "ACTIVE" || e.status === "SUSPENDED";

  return (
    <div className="mx-auto w-full max-w-4xl flex-1 space-y-6 px-6 py-8">
      <div className="flex items-start justify-between">
        <div>
        <button onClick={() => router.push("/engagements")} className="mb-2 flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-800">
          ← Subscriptions
          </button>
          <h1 className="text-2xl font-semibold text-zinc-900">{e.planName}</h1>
          <p className="mt-0.5 text-sm text-zinc-500">{e.customerName} · {e.planCode}</p>
        </div>
        <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium ${STATUS_COLORS[e.status]}`}>
          {e.status}
        </span>
      </div>

      {actionError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{actionError}</p>}

      <Card title="Overview">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-zinc-500">Type</dt>
            <dd className="font-medium">{chargeTypeLabel(e.chargeType)}</dd>
          </div>
          <div>
            <dt className="text-zinc-500">Agreed rate</dt>
            <dd className="font-medium">{fmtCurrency(e.agreedRate)}</dd>
          </div>
          {e.agreedGstRate != null && (
            <div>
              <dt className="text-zinc-500">GST rate</dt>
              <dd className="font-medium">{e.agreedGstRate}%</dd>
            </div>
          )}
          <div>
            <dt className="text-zinc-500">Quantity</dt>
            <dd className="font-medium">{e.quantity}</dd>
          </div>
          <div>
            <dt className="text-zinc-500">Start date</dt>
            <dd className="font-medium">{fmt(e.startDate)}</dd>
          </div>
          <div>
            <dt className="text-zinc-500">End date</dt>
            <dd className="font-medium">{e.endDate ? fmt(e.endDate) : "Open-ended"}</dd>
          </div>
          {e.chargeType === "INSTALLMENT" && e.installments.length > 0 && (
            <div>
              <dt className="text-zinc-500">Installments</dt>
              <dd className="font-medium">{e.installments.length} payments</dd>
            </div>
          )}
          {(e.chargeType === "RECURRING" || e.chargeType === "CUSTOM") && e.billingCycle && (
            <div>
              <dt className="text-zinc-500">Billing cycle</dt>
              <dd className="font-medium">
                {e.billingCycle === "CUSTOM" && e.customIntervalMonths
                  ? `Every ${e.customIntervalMonths} month(s)`
                  : CYCLE_LABELS[e.billingCycle] ?? e.billingCycle}
              </dd>
            </div>
          )}
          {e.unitDescription && (
            <div>
              <dt className="text-zinc-500">Unit</dt>
              <dd className="font-medium">{e.unitDescription}</dd>
            </div>
          )}
          <div>
            <dt className="text-zinc-500">Due days</dt>
            <dd className="font-medium">{e.dueDays} days</dd>
          </div>
          <div className="col-span-2 sm:col-span-3">
            <dt className="text-zinc-500">Created</dt>
            <dd className="font-medium">{fmt(e.createdAt)}</dd>
          </div>
          {e.notes && (
            <div className="col-span-2 sm:col-span-3">
              <dt className="text-zinc-500">Notes</dt>
              <dd className="whitespace-pre-wrap text-zinc-700">{e.notes}</dd>
            </div>
          )}
        </dl>
      </Card>

      <Card title="Actions">
        <div className="flex flex-wrap gap-2">
          {e.chargeType === "ONE_TIME" && e.status === "ACTIVE" && (
            <button disabled={acting} onClick={() => generateProforma()} className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50">
              Generate proforma
            </button>
          )}
          {e.chargeType === "RECURRING" && e.status === "ACTIVE" && (
            <button disabled={acting} onClick={() => generateProforma()} className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50">
              Generate proforma (this month)
            </button>
          )}
          {canPause && (
            <button disabled={acting} onClick={() => action("pause")} className="rounded-md border border-yellow-400 px-3 py-1.5 text-sm font-medium text-yellow-800 hover:bg-yellow-50 disabled:opacity-50">
              Pause
            </button>
          )}
          {canResume && (
            <button disabled={acting} onClick={() => action("resume")} className="rounded-md border border-green-400 px-3 py-1.5 text-sm font-medium text-green-800 hover:bg-green-50 disabled:opacity-50">
              Resume
            </button>
          )}
          {canComplete && (
            <button disabled={acting} onClick={() => action("complete")} className="rounded-md border border-blue-400 px-3 py-1.5 text-sm font-medium text-blue-800 hover:bg-blue-50 disabled:opacity-50">
              Mark complete
            </button>
          )}
          {canCancel && (
            <button disabled={acting} onClick={() => setShowCancelModal(true)} className="rounded-md border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50">
              Cancel subscription
            </button>
          )}
        </div>
      </Card>

      {e.chargeType === "INSTALLMENT" && e.installments.length > 0 && (
        <Card title="Installment schedule">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-left text-xs font-medium text-zinc-500">
                  <th className="pb-2 pr-4">#</th>
                  <th className="pb-2 pr-4">Due</th>
                  <th className="pb-2 pr-4 text-right">Amount</th>
                  <th className="pb-2 pr-4">Status</th>
                  <th className="pb-2 pr-4">Paid on</th>
                  <th className="pb-2">Proforma</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {e.installments.map((inst) => (
                  <tr key={inst.id}>
                    <td className="py-2 pr-4 text-zinc-500">{inst.installmentNumber}</td>
                    <td className="py-2 pr-4">{fmt(inst.dueDate)}</td>
                    <td className="py-2 pr-4 text-right font-medium">{fmtCurrency(inst.amount)}</td>
                    <td className="py-2 pr-4">
                      <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${INSTALLMENT_STATUS_COLORS[inst.status]}`}>
                        {inst.status}
                      </span>
                    </td>
                    <td className="py-2 pr-4 text-zinc-500">{inst.paidAt ? fmt(inst.paidAt) : "—"}</td>
                    <td className="py-2">
                      {inst.proforma ? (
                        <span className="text-zinc-700">{inst.proforma.proformaNumber}</span>
                      ) : (
                        inst.status === "PENDING" && e.status === "ACTIVE" ? (
                          <button disabled={acting} onClick={() => generateProforma(inst.installmentNumber)} className="text-xs text-zinc-500 underline hover:text-zinc-800 disabled:opacity-50">
                            Generate
                          </button>
                        ) : "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {e.proformas.length > 0 && (
        <Card title={`Proforma invoices (${e.proformas.length})`}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-left text-xs font-medium text-zinc-500">
                  <th className="pb-2 pr-4">Number</th>
                  <th className="pb-2 pr-4">Period</th>
                  <th className="pb-2 pr-4 text-right">Amount</th>
                  <th className="pb-2 pr-4">Status</th>
                  <th className="pb-2">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {e.proformas.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2 pr-4 font-medium">{p.proformaNumber}</td>
                    <td className="py-2 pr-4 text-zinc-500">{p.billingPeriod ?? "—"}</td>
                    <td className="py-2 pr-4 text-right">{fmtCurrency(p.estimatedTotal)}</td>
                    <td className="py-2 pr-4">
                      <span className="inline-flex items-center rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-700">
                        {p.status}
                      </span>
                    </td>
                    <td className="py-2 text-zinc-500">{fmt(p.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {showCancelModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="w-full max-w-sm rounded-lg bg-white p-6 shadow-xl">
            <h2 className="text-base font-semibold text-zinc-900">Cancel subscription</h2>
            <p className="mt-1 text-sm text-zinc-500">This action cannot be undone. Enter a reason.</p>
            <textarea value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} rows={3} className="mt-3 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" placeholder="Reason for cancellation" />
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={() => setShowCancelModal(false)} className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-50">
                Go back
              </button>
              <button
                disabled={!cancelReason.trim() || acting}
                onClick={async () => { setShowCancelModal(false); await action("cancel", { reason: cancelReason.trim() }); }}
                className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
              >
                Cancel subscription
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
