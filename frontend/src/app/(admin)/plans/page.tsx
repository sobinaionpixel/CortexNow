"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

interface PlanRow {
  id: string;
  code: string;
  name: string;
  billingCycle: string;
  defaultRate: number;
  dueDays: number;
  isActive: boolean;
  rateCount: number;
  subscriptionCount: number;
}

const CYCLES = ["MONTHLY", "QUARTERLY", "HALF_YEARLY", "ANNUAL"];

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(
    amount,
  );
}

export default function BillingPlansPage() {
  const router = useRouter();
  const [plans, setPlans] = useState<PlanRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const filter = useDataTableFilter();

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [billingCycle, setBillingCycle] = useState("MONTHLY");
  const [defaultRate, setDefaultRate] = useState("");
  const [dueDays, setDueDays] = useState("15");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [editingPlan, setEditingPlan] = useState<PlanRow | null>(null);
  const [editCode, setEditCode] = useState("");
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editDefaultRate, setEditDefaultRate] = useState("");
  const [editDueDays, setEditDueDays] = useState("");
  const [editIsActive, setEditIsActive] = useState(true);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function handleDelete(plan: PlanRow) {
    if (!confirm(`Delete "${plan.name}"? This cannot be undone.`)) return;
    setDeletingId(plan.id);
    try {
      await apiFetch(`/plans/${plan.id}`, { method: "DELETE" });
      load();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : "Could not delete the plan.");
    } finally {
      setDeletingId(null);
    }
  }

  function openEdit(plan: PlanRow) {
    setEditingPlan(plan);
    setEditCode(plan.code);
    setEditName(plan.name);
    setEditDescription("");
    setEditDefaultRate(String(plan.defaultRate));
    setEditDueDays(String(plan.dueDays));
    setEditIsActive(plan.isActive);
    setEditError(null);
  }

  async function handleEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingPlan) return;
    setEditError(null);
    const rate = Number(editDefaultRate);
    if (!rate || rate <= 0) { setEditError("Default rate must be greater than zero."); return; }
    setEditSaving(true);
    try {
      await apiFetch(`/plans/${editingPlan.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          code: editCode.trim(),
          name: editName.trim(),
          description: editDescription.trim() || undefined,
          defaultRate: rate,
          dueDays: Number(editDueDays) || 15,
          isActive: editIsActive,
        }),
      });
      setEditingPlan(null);
      load();
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : "Could not update the plan.");
    } finally {
      setEditSaving(false);
    }
  }

  function load() {
    apiFetch<PlanRow[]>("/plans")
      .then(setPlans)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load billing plans.");
      });
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!code.trim() || !name.trim()) {
      setFormError("Plan code and name are required.");
      return;
    }
    const rate = Number(defaultRate);
    if (!rate || rate <= 0) {
      setFormError("Default rate per student must be greater than zero.");
      return;
    }

    setSaving(true);
    try {
      await apiFetch("/plans", {
        method: "POST",
        body: JSON.stringify({
          code: code.trim(),
          name: name.trim(),
          description: description.trim(),
          billingCycle,
          defaultRate: rate,
          dueDays: Number(dueDays) || 15,
        }),
      });
      setCode("");
      setName("");
      setDescription("");
      setBillingCycle("MONTHLY");
      setDefaultRate("");
      setDueDays("15");
      setShowForm(false);
      load();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Could not create the plan.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">Billing Plans</h1>
          <p className="mt-1 text-sm text-zinc-500">Commercial terms offered to schools: cycle, pricing and dues.</p>
        </div>
        <button
          onClick={() => setShowForm((v) => !v)}
          className="flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800"
        >
          <Plus className="h-4 w-4" />
          {showForm ? "Close" : "Add plan"}
        </button>
      </header>

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      {showForm && (
        <div className="mt-6">
          <Card title="New billing plan">
            <form onSubmit={handleCreate} className="space-y-4">
              {formError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="text-zinc-600">Plan code *</span>
                  <input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                  />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Plan name *</span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                  />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Billing cycle</span>
                  <select
                    value={billingCycle}
                    onChange={(e) => setBillingCycle(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                  >
                    {CYCLES.map((cycle) => (
                      <option key={cycle} value={cycle}>
                        {cycle.replace("_", "-")}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Default rate / student (₹) *</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={defaultRate}
                    onChange={(e) => setDefaultRate(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                  />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Due days</span>
                  <input
                    type="number"
                    min={0}
                    value={dueDays}
                    onChange={(e) => setDueDays(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                  />
                </label>
              </div>
              <label className="block text-sm">
                <span className="text-zinc-600">Description</span>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                />
              </label>
              <button
                type="submit"
                disabled={saving}
                className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
              >
                {saving ? "Saving…" : "Create plan"}
              </button>
            </form>
          </Card>
        </div>
      )}

      {editingPlan && (
        <div className="mt-6">
          <Card title={`Edit — ${editingPlan.name}`}>
            <form onSubmit={handleEdit} className="space-y-4">
              {editError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{editError}</p>}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="text-zinc-600">Plan code *</span>
                  <input value={editCode} onChange={(e) => setEditCode(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none" />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Plan name *</span>
                  <input value={editName} onChange={(e) => setEditName(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none" />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Default rate / student (₹) *</span>
                  <input type="number" min={0} step="0.01" value={editDefaultRate} onChange={(e) => setEditDefaultRate(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none" />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Due days</span>
                  <input type="number" min={0} value={editDueDays} onChange={(e) => setEditDueDays(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none" />
                </label>
                <label className="flex items-center gap-2 text-sm text-zinc-700 pt-5">
                  <input type="checkbox" checked={editIsActive} onChange={(e) => setEditIsActive(e.target.checked)} />
                  Active
                </label>
              </div>
              <div className="flex gap-2">
                <button type="submit" disabled={editSaving}
                  className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50">
                  {editSaving ? "Saving…" : "Save changes"}
                </button>
                <button type="button" onClick={() => setEditingPlan(null)}
                  className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
                  Cancel
                </button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {plans && (
        <div className="mt-6">
          <DataTableToolbar
            rows={plans}
            filter={filter}
            dateFilter={false}
            columns={[
              { label: "Plan", render: (r) => r.name },
              { label: "Code", render: (r) => r.code },
              { label: "Cycle", render: (r) => r.billingCycle },
            ]}
          />
        </div>
      )}

      <div className="mt-6">
        <Card title={plans ? `${plans.length} plans` : "Plans"}>
          {plans === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
          ) : (
            <DataTable
              rows={plans}
              rowKey={(row) => row.id}
              empty="No billing plans yet. Add the first one to get started."
              filter={filter}
              columns={[
                {
                  label: "Plan",
                  render: (r) => (
                    <Link href={`/plans/${r.id}`} className="font-medium text-zinc-900 hover:underline">
                      {r.name}
                    </Link>
                  ),
                },
                { label: "Code", render: (r) => r.code },
                { label: "Cycle", render: (r) => r.billingCycle.replace("_", "-") },
                { label: "Default rate", render: (r) => formatCurrency(r.defaultRate), align: "right" },
                { label: "Due days", render: (r) => r.dueDays, align: "right" },
                { label: "Subscriptions", render: (r) => r.subscriptionCount, align: "right" },
                {
                  label: "Status",
                  render: (r) => (
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        r.isActive ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-500"
                      }`}
                    >
                      {r.isActive ? "Active" : "Inactive"}
                    </span>
                  ),
                },
                {
                  label: "Action",
                  render: (r) => (
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => openEdit(r)}
                        title="Edit"
                        className="rounded p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => handleDelete(r)}
                        disabled={deletingId === r.id}
                        title="Delete"
                        className="rounded p-1.5 text-zinc-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ),
                },
              ]}
            />
          )}
        </Card>
        {plans && <DataTablePagination filter={filter} />}
      </div>
    </div>
  );
}
