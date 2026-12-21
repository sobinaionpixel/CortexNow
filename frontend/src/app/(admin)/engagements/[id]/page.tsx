"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { useEngagementData } from "@/lib/use-engagement-data";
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
  subscriptionPlanId: string | null;
  subscriptionPlan: {
    id: string;
    name: string;
    baseRate: number;
    billingCycle: string;
    pricingBasis: string;
    gstRate: number | null;
    dueDays: number;
    isDefault: boolean;
  } | null;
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
  const { data: engagement, error, load } = useEngagementData<Engagement>(`/engagements/${id}`);
  const [actionError, setActionError] = useState<string | null>(null);

  async function generateProforma(installment: Installment) {
    setActionError(null);
    try {
      await apiFetch("/proformas", {
        method: "POST",
        body: JSON.stringify({
          engagementId: id,
          installmentNumber: installment.installmentNumber,
          billingPeriod: installment.dueDate.slice(0, 7),
        }),
      });
      await load();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Could not generate proforma.");
    }
  }

  if (!engagement && !error) return <div className="flex flex-1 items-center justify-center py-20 text-sm text-zinc-500">Loading…</div>;
  if (error || !engagement) return <div className="flex flex-1 items-center justify-center py-20 text-sm text-red-600">Could not load engagement.</div>;

  const e = engagement;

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
          {(e.chargeType === "INSTALLMENT" || e.chargeType === "CUSTOM") && e.installments.length > 0 && (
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

      {e.subscriptionPlan && (
        <Card title="Subscription Plan">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-zinc-500">Plan name</dt>
              <dd className="font-medium">{e.subscriptionPlan.name}{e.subscriptionPlan.isDefault && <span className="ml-2 rounded-full bg-indigo-50 px-2 py-0.5 text-xs text-indigo-600">Default</span>}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">Base rate</dt>
              <dd className="font-medium">{fmtCurrency(e.subscriptionPlan.baseRate)}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">Billing cycle</dt>
              <dd className="font-medium">{CYCLE_LABELS[e.subscriptionPlan.billingCycle] ?? e.subscriptionPlan.billingCycle}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">Pricing basis</dt>
              <dd className="font-medium">{e.subscriptionPlan.pricingBasis.replace(/_/g, " ")}</dd>
            </div>
            {e.subscriptionPlan.gstRate != null && (
              <div>
                <dt className="text-zinc-500">GST rate</dt>
                <dd className="font-medium">{e.subscriptionPlan.gstRate}%</dd>
              </div>
            )}
            <div>
              <dt className="text-zinc-500">Due days</dt>
              <dd className="font-medium">{e.subscriptionPlan.dueDays} days</dd>
            </div>
          </dl>
        </Card>
      )}

      {(e.chargeType === "INSTALLMENT" || e.chargeType === "CUSTOM") && e.installments.length > 0 && (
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
                        (inst.status === "PENDING" || inst.status === "OVERDUE") && e.status === "ACTIVE" ? (
                          <button onClick={() => generateProforma(inst)} className="text-xs text-zinc-500 underline hover:text-zinc-800">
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

    </div>
  );
}
