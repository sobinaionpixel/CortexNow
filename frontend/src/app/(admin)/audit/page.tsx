"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

interface AuditLogRow {
  id: string;
  actor: string;
  action: string;
  entityType: string;
  entityId: string;
  schoolName: string | null;
  before: unknown;
  after: unknown;
  reason: string | null;
  createdAt: string;
}

interface SchoolOption {
  id: string;
  name: string;
}

const ENTITY_TYPES = [
  "Tenant",
  "CustomerCategory",
  "BillingRate",
  "SubscriptionCountChange",
  "Invoice",
  "ProformaInvoice",
  "Payment",
  "Receipt",
  "Setting",
];

const ACTIONS = [
  "SCHOOL_CREATED",
  "SCHOOL_UPDATED",
  "SCHOOL_STATUS_CHANGED",
  "CUSTOMER_CATEGORY_CREATED",
  "CUSTOMER_CATEGORY_UPDATED",
  "CUSTOMER_CATEGORY_DELETED",
  "PRICING_UPDATED",
  "STUDENT_COUNT_CHANGED",
  "STUDENT_COUNT_CHANGE_REJECTED",
  "DISCOUNT_APPLIED",
  "PROFORMA_APPROVED",
  "INVOICE_ISSUED",
  "INVOICE_CANCELLED",
  "PAYMENT_VERIFIED",
  "PAYMENT_REJECTED",
  "RECEIPT_GENERATED",
  "EMAIL_SENT",
  "EMAIL_TEMPLATE_UPDATED",
  "SETTINGS_UPDATED",
];

/** Stored action codes keep their original names; only the label says "user". */
function actionLabel(action: string) {
  return action.replace(/^STUDENT_/, "USER_");
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export default function AuditLogsPage() {
  const router = useRouter();
  const [logs, setLogs] = useState<AuditLogRow[] | null>(null);
  const [schools, setSchools] = useState<SchoolOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [entityType, setEntityType] = useState("");
  const [action, setAction] = useState("");
  const [tenantId, setTenantId] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const filter = useDataTableFilter();

  useEffect(() => {
    apiFetch<SchoolOption[]>("/schools").then(setSchools).catch(() => {});
  }, []);

  useEffect(() => {
    const params = new URLSearchParams();
    if (entityType) params.set("entityType", entityType);
    if (action) params.set("action", action);
    if (tenantId) params.set("tenantId", tenantId);
    const qs = params.toString();
    apiFetch<AuditLogRow[]>(`/audit-logs${qs ? `?${qs}` : ""}`)
      .then(setLogs)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load audit logs.");
      });
  }, [router, entityType, action, tenantId]);

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <header>
        <h1 className="text-2xl font-semibold text-zinc-900">Audit Logs</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Every change made by Super Admin users, for accountability and troubleshooting.
        </p>
      </header>

      <div className="mt-6 flex flex-wrap items-start gap-3">
        <select
          value={entityType}
          onChange={(e) => setEntityType(e.target.value)}
          className="rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700"
        >
          <option value="">All entity types</option>
          {ENTITY_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select
          value={action}
          onChange={(e) => setAction(e.target.value)}
          className="rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700"
        >
          <option value="">All actions</option>
          {ACTIONS.map((a) => (
            <option key={a} value={a}>
              {actionLabel(a)}
            </option>
          ))}
        </select>
        <select
          value={tenantId}
          onChange={(e) => setTenantId(e.target.value)}
          className="rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700"
        >
          <option value="">All schools</option>
          {schools.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        {logs && (
          <DataTableToolbar
            rows={logs}
            filter={filter}
            columns={[
              { label: "When", render: (r) => formatDateTime(r.createdAt) },
              { label: "Actor", render: (r) => r.actor },
              { label: "Action", render: (r) => r.action },
              { label: "School", render: (r) => r.schoolName ?? "—" },
            ]}
          />
        )}
      </div>

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      <div className="mt-6">
        <Card title={logs ? (logs.length >= 200 ? "Latest 200 entries (search covers these)" : `${logs.length} entries`) : "Audit log"}>
          {logs === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
          ) : (
            <DataTable
              rows={logs}
              rowKey={(row) => row.id}
              empty="No audit log entries match these filters."
              filter={filter}
              columns={[
                { label: "When", render: (r) => formatDateTime(r.createdAt) },
                { label: "Actor", render: (r) => r.actor },
                { label: "Action", render: (r) => <span className="font-medium text-zinc-900">{actionLabel(r.action)}</span> },
                { label: "Entity", render: (r) => `${r.entityType} · ${r.entityId.slice(0, 8)}` },
                { label: "School", render: (r) => r.schoolName ?? "—" },
                { label: "Reason", render: (r) => r.reason ?? "—" },
                {
                  label: "",
                  render: (r) => (
                    <button
                      onClick={() => setExpandedId(expandedId === r.id ? null : r.id)}
                      className="text-xs font-medium text-zinc-500 hover:text-zinc-900 hover:underline"
                    >
                      {expandedId === r.id ? "Hide" : "Details"}
                    </button>
                  ),
                  align: "right",
                },
              ]}
            />
          )}
          {expandedId && (
            <div className="mt-4 rounded-md bg-zinc-50 p-4 text-xs">
              {(() => {
                const row = logs?.find((l) => l.id === expandedId);
                if (!row) return null;
                return (
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <p className="mb-1 font-medium text-zinc-500">Before</p>
                      <pre className="overflow-x-auto whitespace-pre-wrap text-zinc-700">
                        {row.before ? JSON.stringify(row.before, null, 2) : "—"}
                      </pre>
                    </div>
                    <div>
                      <p className="mb-1 font-medium text-zinc-500">After</p>
                      <pre className="overflow-x-auto whitespace-pre-wrap text-zinc-700">
                        {row.after ? JSON.stringify(row.after, null, 2) : "—"}
                      </pre>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </Card>
        {logs && <DataTablePagination filter={filter} />}
      </div>
    </div>
  );
}
