"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

type EngagementStatus = "ACTIVE" | "COMPLETED" | "CANCELLED" | "SUSPENDED";
type ChargeType = "ONE_TIME" | "INSTALLMENT" | "RECURRING";

interface EngagementRow {
  id: string;
  customerName: string;
  tenantId: string | null;
  planName: string;
  planCode: string;
  catalogGroup: "PRODUCT" | "SERVICE" | null;
  chargeType: ChargeType;
  agreedRate: number;
  quantity: number;
  status: EngagementStatus;
  startDate: string;
  endDate: string | null;
  installmentCount: number;
  proformaCount: number;
  subscriptionPlanName: string | null;
  createdAt: string;
}

const STATUS_STYLE: Record<EngagementStatus, string> = {
  ACTIVE: "bg-emerald-50 text-emerald-700",
  COMPLETED: "bg-blue-50 text-blue-700",
  CANCELLED: "bg-red-50 text-red-700",
  SUSPENDED: "bg-amber-50 text-amber-700",
};

const CHARGE_LABELS: Record<ChargeType, string> = {
  ONE_TIME: "One-time",
  INSTALLMENT: "Installment",
  RECURRING: "Recurring",
};

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(amount);
}

function formatDate(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));
}

export default function EngagementsPage() {
  const router = useRouter();
  const [rows, setRows] = useState<EngagementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const filter = useDataTableFilter();

  useEffect(() => {
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (typeFilter) params.set("chargeType", typeFilter);
    setLoading(true);
    apiFetch<EngagementRow[]>(`/engagements${params.size ? `?${params}` : ""}`)
      .then(setRows)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.push("/login");
      })
      .finally(() => setLoading(false));
  }, [statusFilter, typeFilter, router]);

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">Subscribers</h1>
          <p className="mt-1 text-sm text-zinc-500">Customer subscriptions for products and services.</p>
        </div>
        <Link href="/engagements/new" className="inline-flex items-center gap-2 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800">
          <Plus className="h-4 w-4" /> Create subscription
        </Link>
      </div>

      <div className="mt-4 flex gap-3">
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700">
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="COMPLETED">Completed</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700">
          <option value="">All types</option>
          <option value="ONE_TIME">One-time</option>
          <option value="INSTALLMENT">Installment</option>
          <option value="RECURRING">Recurring</option>
        </select>
      </div>

      <div className="mt-4">
        <DataTableToolbar
          rows={rows}
          filter={filter}
          columns={[
            { label: "Customer", render: (r) => r.customerName },
            { label: "Name", render: (r) => r.planName },
            { label: "Type", render: (r) => CHARGE_LABELS[r.chargeType] },
            { label: "Status", render: (r) => r.status },
            { label: "Start date", render: (r) => formatDate(r.startDate) },
          ]}
          dateFilter={false}
        />
      </div>

      {loading ? (
        <p className="mt-8 text-sm text-zinc-500">Loading…</p>
      ) : (
        <div className="mt-2">
          <DataTable
            rows={rows}
            rowKey={(r) => r.id}
            filter={filter}
            empty="No subscriptions found."
            onRowClick={(r) => router.push(`/engagements/${r.id}`)}
            columns={[
              { label: "Customer", render: (r) => <span className="font-medium text-zinc-900">{r.customerName}</span> },
              { label: "Name", render: (r) => r.planName },
              { label: "Product / Service", render: (r) => r.catalogGroup === "SERVICE" ? "Service" : r.catalogGroup === "PRODUCT" ? "Product" : "—" },
              { label: "Subscription plan", render: (r) => r.subscriptionPlanName ?? "—" },
              { label: "Type", render: (r) => (
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${r.chargeType === "ONE_TIME" ? "bg-blue-50 text-blue-700" : r.chargeType === "INSTALLMENT" ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}`}>
                  {CHARGE_LABELS[r.chargeType]}
                </span>
              )},
              { label: "Unit rate", render: (r) => formatCurrency(Number(r.agreedRate)), align: "right" },
              { label: "Status", render: (r) => <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[r.status]}`}>{r.status}</span> },
              { label: "Start", render: (r) => formatDate(r.startDate) },
            ]}
          />
          <DataTablePagination filter={filter} />
        </div>
      )}
    </div>
  );
}
