"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { apiFetch, ApiError } from "@/lib/api";
import { useEngagementData } from "@/lib/use-engagement-data";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";
import { SchoolForm, type SchoolFormData, type CategoryOption, SALUTATIONS } from "@/components/schools/SchoolForm";
import { Box, Settings, X, ArrowRight } from "lucide-react";

function splitContactName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  let salutation = "";
  if (parts.length > 1 && SALUTATIONS.includes(parts[0])) {
    salutation = parts.shift()!;
  }
  const firstName = parts.shift() ?? "";
  const lastName = parts.length ? parts.pop()! : "";
  const middleName = parts.join(" ");
  return { salutation, firstName, middleName, lastName };
}

interface Contact {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  designation: string | null;
  isPrimary: boolean;
  receivesInvoices: boolean;
  receivesReceipts: boolean;
}

interface InvoiceRow {
  id: string;
  invoiceNumber: string | null;
  billingPeriod: string;
  status: string;
  totalAmount: number;
  amountPaid: number;
  balanceDue: number;
  issueDate: string | null;
  dueDate: string | null;
}

interface PaymentRow {
  id: string;
  status: string;
  amountSubmitted: number;
  amountVerified: number | null;
  paymentDate: string;
  transactionRef: string;
}

interface EngagementRow {
  id: string;
  planName: string;
  chargeType: string;
  agreedRate: number;
  quantity: number | null;
  status: string;
  startDate: string;
  endDate: string | null;
  installmentCount: number;
  proformaCount: number;
}

interface SubscriptionRow {
  id: string;
  planName: string;
  billingCycle: string;
  status: string;
  agreedStudentCount: number;
  currentStudentCount: number;
  ratePerStudent: number;
  agreementStart: string;
  agreementEnd: string;
}

interface PlanOption {
  id: string;
  name: string;
  defaultRate: number;
  billingCycle: string | null;
}

interface SchoolDetail {
  id: string;
  code: string;
  name: string;
  legalName: string | null;
  status: string;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  stateCode: string | null;
  postalCode: string | null;
  gstin: string | null;
  pan: string | null;
  cortexReference: string | null;
  notes: string | null;
  customerCategory: { id: string; name: string } | null;
  createdAt: string;
  contacts: Contact[];
  subscriptions: SubscriptionRow[];
  invoices: InvoiceRow[];
  payments: PaymentRow[];
}

function formatCurrency(amount: number, maximumFractionDigits = 0) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits,
  }).format(amount);
}

function formatDate(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(
    new Date(value),
  );
}

function toFormData(school: SchoolDetail): SchoolFormData {
  return {
    code: school.code,
    name: school.name,
    legalName: school.legalName ?? "",
    addressLine1: school.addressLine1 ?? "",
    addressLine2: school.addressLine2 ?? "",
    city: school.city ?? "",
    state: school.state ?? "",
    stateCode: school.stateCode ?? "",
    postalCode: school.postalCode ?? "",
    gstin: school.gstin ?? "",
    pan: school.pan ?? "",
    cortexReference: school.cortexReference ?? "",
    notes: school.notes ?? "",
    customerCategoryId: school.customerCategory?.id ?? "",
    contacts: school.contacts.map((c) => ({
      ...splitContactName(c.name),
      name: c.name,
      email: c.email,
      phone: c.phone ?? "",
      designation: c.designation ?? "",
      isPrimary: c.isPrimary,
      receivesInvoices: c.receivesInvoices,
      receivesReceipts: c.receivesReceipts,
    })),
  };
}

export default function SchoolDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [showCatalogChoice, setShowCatalogChoice] = useState(false);
  const [selectedCatalogGroup, setSelectedCatalogGroup] = useState<"PRODUCT" | "SERVICE" | null>(null);
  const [school, setSchool] = useState<SchoolDetail | null>(null);
  const subsFilter = useDataTableFilter();
  const invoicesFilter = useDataTableFilter();
  const paymentsFilter = useDataTableFilter();
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [statusSaving, setStatusSaving] = useState(false);

  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const { data: rows, error: engagementsError } = useEngagementData<EngagementRow[]>(`/engagements?tenantId=${id}`);
  const engagements = rows ?? [];
  const engagementsFilter = useDataTableFilter();
  const [showSubForm] = useState(false);
  const [planId, setPlanId] = useState("");
  const [billingCycle, setBillingCycle] = useState("MONTHLY");
  const [customIntervalValue, setCustomIntervalValue] = useState("1");
  const [customIntervalUnit, setCustomIntervalUnit] = useState("MONTHS");
  const [agreedStudentCount, setAgreedStudentCount] = useState("");
  const [ratePerStudent, setRatePerStudent] = useState("");
  const [agreementStart, setAgreementStart] = useState(new Date().toISOString().slice(0, 10));
  const [agreementEnd, setAgreementEnd] = useState("");
  const [agreementReference, setAgreementReference] = useState("");
  const [subError] = useState<string | null>(null);
  const [subSaving] = useState(false);

  const load = useCallback(() => {
    apiFetch<SchoolDetail>(`/schools/${id}`)
      .then(setSchool)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load this school.");
      });
  }, [id, router]);

  useEffect(() => {
    load();
    apiFetch<PlanOption[]>("/plans?group=RECURRING_OFFERING&chargeType=RECURRING&isActive=true").then(setPlans).catch(() => {});
    apiFetch<CategoryOption[]>("/customer-categories").then(setCategories).catch(() => {});
  }, [load, id]);

  // New subscriptions are created through the unified subscription workflow.
  // Keep the legacy inline form inert so historical subscription data remains readable.
  function selectPlan(value: string) {
    setPlanId(value);
  }

  function handleAddSubscription(e: FormEvent) {
    e.preventDefault();
  }

  async function handleUpdate(data: SchoolFormData) {
    await apiFetch(`/schools/${id}`, { method: "PATCH", body: JSON.stringify(data) });
    setEditing(false);
    load();
  }

  async function handleStatusChange(status: string) {
    if (!school || status === school.status) return;
    setStatusSaving(true);
    try {
      await apiFetch(`/schools/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update status.");
    } finally {
      setStatusSaving(false);
    }
  }

  if (error) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <p className="text-sm text-red-600">{error}</p>
      </div>
    );
  }

  const legacySubscriptions = school?.subscriptions ?? [];
  if (!school) {
    return <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Loading…</div>;
  }

  if (editing) {
    return (
      <div className="mx-auto w-full max-w-3xl flex-1 px-6 py-8">
        <h1 className="text-2xl font-semibold text-zinc-900">Edit {school.name}</h1>
        <div className="mt-6">
          <SchoolForm
            initial={toFormData(school)}
            categories={categories}
            submitLabel="Save changes"
            onSubmit={handleUpdate}
            onCancel={() => setEditing(false)}
          />
        </div>
      </div>
    );
  }

  const primaryContact = school.contacts.find((c) => c.isPrimary) ?? school.contacts[0] ?? null;

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <header className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold text-zinc-900">{school.name}</h1>
            <StatusBadge status={school.status} />
            {school.customerCategory && (
              <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600">
                {school.customerCategory.name}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-zinc-500">
            Code <span className="font-medium text-zinc-700">{school.code}</span>
            {school.gstin && (
              <>
                {" "}
                · GSTIN <span className="font-medium text-zinc-700">{school.gstin}</span>
              </>
            )}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <select
            value={school.status}
            disabled={statusSaving}
            onChange={(e) => handleStatusChange(e.target.value)}
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 disabled:opacity-50"
          >
            <option value="ACTIVE">Active</option>
            <option value="SUSPENDED">Suspended</option>
            <option value="CLOSED">Closed</option>
          </select>
          <button
            onClick={() => setEditing(true)}
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800"
          >
            Edit
          </button>
        </div>
      </header>

      <section className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="School details">
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-zinc-500">Legal name</dt>
            <dd className="text-zinc-700">{school.legalName ?? "—"}</dd>
            <dt className="text-zinc-500">Address</dt>
            <dd className="text-zinc-700">
              {[school.addressLine1, school.addressLine2, school.city, school.state, school.postalCode]
                .filter(Boolean)
                .join(", ") || "—"}
            </dd>
            <dt className="text-zinc-500">PAN</dt>
            <dd className="text-zinc-700">{school.pan ?? "—"}</dd>
            <dt className="text-zinc-500">Bank / payment reference</dt>
            <dd className="text-zinc-700">{school.cortexReference ?? "—"}</dd>
            <dt className="text-zinc-500">Notes</dt>
            <dd className="text-zinc-700">{school.notes ?? "—"}</dd>
          </dl>
        </Card>

        <Card title="Contacts">
          {school.contacts.length === 0 ? (
            <p className="py-4 text-center text-sm text-zinc-400">No contacts on file.</p>
          ) : (
            <ul className="space-y-3">
              {school.contacts.map((contact) => (
                <li key={contact.id} className="text-sm">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-zinc-900">{contact.name}</span>
                    {contact.isPrimary && (
                      <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600">
                        Primary / billing
                      </span>
                    )}
                  </div>
                  <p className="text-zinc-500">
                    {contact.email}
                    {contact.phone ? ` · ${contact.phone}` : ""}
                    {contact.designation ? ` · ${contact.designation}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {primaryContact && (
            <p className="mt-3 text-xs text-zinc-400">
              Receives invoices: {primaryContact.receivesInvoices ? "Yes" : "No"} · Receives receipts:{" "}
              {primaryContact.receivesReceipts ? "Yes" : "No"}
            </p>
          )}
        </Card>
      </section>

      {false && <section className="mt-6">
        <DataTableToolbar rows={legacySubscriptions} columns={[]} filter={subsFilter} dateFilter={false} />
        <Card
          title={`Legacy subscription history (${legacySubscriptions.length})`}
        >
          {false && showSubForm && (
            <form onSubmit={handleAddSubscription} className="mb-4 space-y-4 rounded-lg border border-zinc-200 p-4">
              {subError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{subError}</p>}

              <label className="block text-sm">
                <span className="text-zinc-600">Billing plan</span>
                <select
                  value={planId}
                  onChange={(e) => selectPlan(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                >
                  <option value="">Select a plan…</option>
                  {plans.map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      {plan.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-4">
                <label className="block text-sm">
                  <span className="text-zinc-600">Billing frequency</span>
                  <select
                    value={billingCycle}
                    onChange={(e) => setBillingCycle(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                  >
                    <option value="MONTHLY">Monthly</option>
                    <option value="QUARTERLY">Quarterly</option>
                    <option value="HALF_YEARLY">Half-yearly</option>
                    <option value="ANNUAL">Annual</option>
                    <option value="CUSTOM">Custom interval</option>
                  </select>
                </label>
                {billingCycle === "CUSTOM" && (
                  <label className="block text-sm">
                    <span className="text-zinc-600">Custom interval</span>
                    <div className="mt-1 flex gap-2">
                      <input
                        type="number"
                        min={1}
                        value={customIntervalValue}
                        onChange={(e) => setCustomIntervalValue(e.target.value)}
                        className="w-24 rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                        placeholder="1"
                      />
                      <select
                        value={customIntervalUnit}
                        onChange={(e) => setCustomIntervalUnit(e.target.value)}
                        className="flex-1 rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                      >
                        <option value="MONTHS">Month(s)</option>
                        <option value="QUARTERS">Quarter(s) (3 months each)</option>
                        <option value="YEARS">Year(s) (12 months each)</option>
                      </select>
                    </div>
                  </label>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <label className="block text-sm">
                  <span className="text-zinc-600">Agreed count</span>
                  <input
                    type="number"
                    min={1}
                    value={agreedStudentCount}
                    onChange={(e) => setAgreedStudentCount(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                  />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Rate (₹)</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={ratePerStudent}
                    onChange={(e) => setRatePerStudent(e.target.value)}
                    placeholder="Defaults to plan rate"
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <label className="block text-sm">
                  <span className="text-zinc-600">Agreement start</span>
                  <input
                    type="date"
                    value={agreementStart}
                    onChange={(e) => setAgreementStart(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                  />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Agreement end</span>
                  <input
                    type="date"
                    value={agreementEnd}
                    onChange={(e) => setAgreementEnd(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                  />
                </label>
              </div>

              <label className="block text-sm">
                <span className="text-zinc-600">Agreement reference</span>
                <input
                  value={agreementReference}
                  onChange={(e) => setAgreementReference(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                />
              </label>

              <button
                type="submit"
                disabled={subSaving}
                className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
              >
                {subSaving ? "Saving…" : "Create subscription"}
              </button>
            </form>
          )}

          <DataTable
            filter={subsFilter}
            rows={legacySubscriptions}
            rowKey={(row) => row.id}
            empty="No subscriptions yet. Add one so this school can be billed."
            columns={[
              { label: "Plan", render: (r) => r.planName },
              { label: "Frequency", render: (r) => ({ MONTHLY: "Monthly", QUARTERLY: "Quarterly", HALF_YEARLY: "Half-yearly", ANNUAL: "Annual" }[r.billingCycle] ?? r.billingCycle) },
              { label: "Agreement", render: (r) => `${formatDate(r.agreementStart)} – ${formatDate(r.agreementEnd)}` },
              { label: "Count (agreed / current)", render: (r) => `${r.agreedStudentCount} / ${r.currentStudentCount}` },
              { label: "Rate", render: (r) => formatCurrency(r.ratePerStudent), align: "right" },
              { label: "Status", render: (r) => <StatusBadge status={r.status} /> },
            ]}
          />
        </Card>
        <DataTablePagination filter={subsFilter} />
      </section>}

      <section className="mt-6">
        {engagementsError && <p role="alert" className="text-sm text-red-600">Could not refresh subscriptions.</p>}
        <DataTableToolbar rows={engagements} columns={[]} filter={engagementsFilter} dateFilter={false} />
        <Card
          title={`Subscriptions (${engagements.length})`}
          action={
            <button
              type="button"
              onClick={() => {
                setSelectedCatalogGroup(null);
                setShowCatalogChoice(true);
              }}
              className="rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
            >
              Select product or service
            </button>
          }
        >
          <DataTable
            filter={engagementsFilter}
            rows={engagements}
            rowKey={(row) => row.id}
            empty="No subscriptions yet."
            columns={[
              { label: "Plan", render: (r) => r.planName },
              { label: "Type", render: (r) => r.chargeType.replace("_", " ") },
              { label: "Qty", render: (r) => r.quantity ?? "—", align: "right" },
              { label: "Unit price", render: (r) => formatCurrency(r.agreedRate, 2), align: "right" },
              { label: "Start", render: (r) => formatDate(r.startDate) },
              { label: "Status", render: (r) => <StatusBadge status={r.status} /> },
              {
                label: "",
                render: (r) => (
                  <Link href={`/engagements/${r.id}`} className="text-xs font-medium text-zinc-600 hover:text-zinc-900">
                    View →
                  </Link>
                ),
              },
            ]}
          />
        </Card>
        <DataTablePagination filter={engagementsFilter} />
      </section>

      <section className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div>
          <DataTableToolbar rows={school.invoices} columns={[]} filter={invoicesFilter} dateFilter={false} />
          <Card title={`Invoice history (${school.invoices.length})`}>
            <DataTable
              filter={invoicesFilter}
              rows={school.invoices}
              rowKey={(row) => row.id}
              empty="No invoices yet."
              columns={[
                { label: "Period", render: (r) => r.billingPeriod },
                { label: "Invoice #", render: (r) => r.invoiceNumber ?? "—" },
                { label: "Status", render: (r) => <StatusBadge status={r.status} /> },
                { label: "Due", render: (r) => formatDate(r.dueDate) },
                { label: "Balance", render: (r) => formatCurrency(r.balanceDue), align: "right" },
              ]}
            />
          </Card>
          <DataTablePagination filter={invoicesFilter} />
        </div>

        <div>
          <DataTableToolbar rows={school.payments} columns={[]} filter={paymentsFilter} dateFilter={false} />
          <Card title={`Payment history (${school.payments.length})`}>
            <DataTable
              filter={paymentsFilter}
              rows={school.payments}
              rowKey={(row) => row.id}
              empty="No payments yet."
              columns={[
                { label: "Date", render: (r) => formatDate(r.paymentDate) },
                { label: "Ref", render: (r) => r.transactionRef },
                { label: "Status", render: (r) => <StatusBadge status={r.status} /> },
                { label: "Amount", render: (r) => formatCurrency(r.amountSubmitted), align: "right" },
              ]}
            />
          </Card>
          <DataTablePagination filter={paymentsFilter} />
        </div>
      </section>
      {showCatalogChoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="relative w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="absolute -right-16 -top-24 h-44 w-72 rounded-full bg-[#f5ead5] opacity-80" />
            <div className="relative p-6 sm:p-7">
              <button
                type="button"
                onClick={() => setShowCatalogChoice(false)}
                className="absolute right-4 top-4 rounded-full p-2 text-zinc-500 hover:bg-zinc-100"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
              <div className="flex items-start gap-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#b08a45] text-white">
                  <Box className="h-6 w-6" />
                </span>
                <div>
                  <h2 className="text-xl font-semibold text-[#14243a]">Select Product or Service</h2>
                  <p className="mt-1 text-sm text-zinc-500">Choose the catalog type for this subscription.</p>
                </div>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-4">
                <button
                  type="button"
                  aria-pressed={selectedCatalogGroup === "PRODUCT"}
                  onClick={() => setSelectedCatalogGroup("PRODUCT")}
                  className={`rounded-xl border p-5 text-center transition-colors ${
                    selectedCatalogGroup === "PRODUCT"
                      ? "border-[#16788e] bg-[#f5fbfa] ring-2 ring-[#16788e]/30"
                      : "border-zinc-200 hover:border-[#16788e] hover:bg-[#f5fbfa]"
                  }`}
                >
                  <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#eaf5f1] text-[#185d55]">
                    <Box className="h-6 w-6" />
                  </span>
                  <span className="mt-3 block text-sm font-semibold text-zinc-900">Product</span>
                  <span className="mt-1 block text-xs leading-5 text-zinc-500">Select a product from<br />our catalog.</span>
                </button>
                <button
                  type="button"
                  aria-pressed={selectedCatalogGroup === "SERVICE"}
                  onClick={() => setSelectedCatalogGroup("SERVICE")}
                  className={`rounded-xl border p-5 text-center transition-colors ${
                    selectedCatalogGroup === "SERVICE"
                      ? "border-[#b08a45] bg-[#fffaf1] ring-2 ring-[#b08a45]/30"
                      : "border-zinc-200 hover:border-[#b08a45] hover:bg-[#fffaf1]"
                  }`}
                >
                  <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#fbf3e7] text-[#a6782f]">
                    <Settings className="h-6 w-6" />
                  </span>
                  <span className="mt-3 block text-sm font-semibold text-zinc-900">Service</span>
                  <span className="mt-1 block text-xs leading-5 text-zinc-500">Choose a service from<br />our catalog.</span>
                </button>
              </div>
            </div>
            <div className="flex items-center justify-end gap-3 border-t border-zinc-100 px-6 py-4">
              {!selectedCatalogGroup && (
                <p className="mr-auto text-xs text-zinc-500">Choose Product or Service to continue.</p>
              )}
              <button
                type="button"
                onClick={() => setShowCatalogChoice(false)}
                className="rounded-xl border border-[#7ca6a4] px-5 py-2 text-sm font-medium text-[#185d55]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!selectedCatalogGroup}
                onClick={() => router.push(`/engagements/new?tenantId=${id}&catalogGroup=${selectedCatalogGroup}`)}
                className="flex items-center gap-2 rounded-xl bg-[#185d55] px-5 py-2 text-sm font-medium text-white hover:bg-[#12463f] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Continue <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
