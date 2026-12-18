"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

type CatalogGroup = "PRODUCT" | "SERVICE" | "RECURRING_OFFERING";

interface PlanRow {
  id: string;
  code: string;
  name: string;
  catalogGroup: CatalogGroup;
  categoryLabel: string | null;
  sacCode: string | null;
  isActive: boolean;
  subscriptionCount: number;
  engagementCount: number;
}

const GROUPS: { key: CatalogGroup; label: string; description: string; examples: string }[] = [
  { key: "PRODUCT", label: "Products", description: "Physical or digital products you sell.", examples: "e.g. hardware, license, digital product" },
  { key: "SERVICE", label: "Services", description: "Professional services you deliver.", examples: "e.g. development, consulting, implementation" },
  { key: "RECURRING_OFFERING", label: "Recurring Offerings", description: "Offerings billed on a repeating schedule.", examples: "e.g. monthly support, annual maintenance, subscription" },
];

function groupMeta(group: CatalogGroup) {
  return GROUPS.find((g) => g.key === group) ?? GROUPS[1];
}

export default function ProductsServicesPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const groupParam = (searchParams.get("group") as CatalogGroup) || "SERVICE";
  const activeGroup: CatalogGroup = GROUPS.some((g) => g.key === groupParam) ? groupParam : "SERVICE";

  const [plans, setPlans] = useState<PlanRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const filter = useDataTableFilter();

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [categoryLabel, setCategoryLabel] = useState("");
  const [sacCode, setSacCode] = useState("");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function load() {
    setPlans(null);
    apiFetch<PlanRow[]>(`/plans?group=${activeGroup}`)
      .then(setPlans)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) { router.push("/login"); return; }
        setError(err instanceof ApiError ? err.message : "Could not load items.");
      });
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGroup]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!code.trim() || !name.trim()) { setFormError("Code and name are required."); return; }

    setSaving(true);
    try {
      await apiFetch("/plans", {
        method: "POST",
        body: JSON.stringify({
          code: code.trim(),
          name: name.trim(),
          description: description.trim(),
          catalogGroup: activeGroup,
          categoryLabel: categoryLabel.trim(),
          sacCode: sacCode.trim(),
        }),
      });
      setCode(""); setName(""); setCategoryLabel(""); setSacCode(""); setDescription("");
      setShowForm(false);
      load();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Could not create the item.");
    } finally {
      setSaving(false);
    }
  }

  const meta = groupMeta(activeGroup);

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">Products & Services</h1>
          <p className="mt-1 text-sm text-zinc-500">Define what you sell. Pricing is configured per customer when creating a billing agreement.</p>
        </div>
        <button
          onClick={() => setShowForm((v) => !v)}
          className="flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800"
        >
          <Plus className="h-4 w-4" />
          {showForm ? "Close" : `Add ${meta.label.toLowerCase().replace(/s$/, "")}`}
        </button>
      </header>

      <div className="mt-6 flex gap-2 border-b border-zinc-200">
        {GROUPS.map((g) => (
          <Link
            key={g.key}
            href={`/plans?group=${g.key}`}
            className={`border-b-2 px-3 py-2 text-sm font-medium ${activeGroup === g.key ? "border-zinc-900 text-zinc-900" : "border-transparent text-zinc-500 hover:text-zinc-800"}`}
          >
            {g.label}
          </Link>
        ))}
      </div>

      <p className="mt-4 text-sm text-zinc-500">{meta.description} <span className="text-zinc-400">{meta.examples}</span></p>
      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

      {showForm && (
        <Modal open={showForm} title={`New ${meta.label.toLowerCase().replace(/s$/, "")}`} onClose={() => setShowForm(false)}>
            <form onSubmit={handleCreate} className="space-y-4">
              {formError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="text-zinc-600">Code *</span>
                  <input value={code} onChange={(e) => setCode(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" placeholder="e.g. SVC-001" />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Name *</span>
                  <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Category</span>
                  <input value={categoryLabel} onChange={(e) => setCategoryLabel(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" placeholder="e.g. SaaS, Consulting" />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">SAC / HSN code</span>
                  <input value={sacCode} onChange={(e) => setSacCode(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                </label>
              </div>
              <label className="block text-sm">
                <span className="text-zinc-600">Description</span>
                <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
              </label>
              <button type="submit" disabled={saving} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50">
                {saving ? "Saving..." : "Save item"}
              </button>
            </form>
        </Modal>
      )}

      {plans && (
        <div className="mt-6">
          <DataTableToolbar rows={plans} filter={filter} dateFilter={false} columns={[]} />
        </div>
      )}

      <div className="mt-6">
        <Card title={plans ? `${meta.label} (${plans.length})` : meta.label}>
          {plans === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading...</p>
          ) : (
            <DataTable
              rows={plans}
              rowKey={(row) => row.id}
              empty={`No ${meta.label.toLowerCase()} yet. Add the first one to get started.`}
              filter={filter}
              columns={[
                { label: "Name", render: (r) => <Link href={`/plans/${r.id}`} className="font-medium text-zinc-900 hover:underline">{r.name}</Link> },
                { label: "Code", render: (r) => <span className="font-mono text-xs text-zinc-500">{r.code}</span> },
                { label: "Category", render: (r) => r.categoryLabel || "—" },
                { label: "SAC/HSN", render: (r) => r.sacCode ?? "—" },
                { label: "Agreements", render: (r) => {
                  const engagementCount = Number(r.engagementCount ?? 0);
                  const subscriptionCount = Number(r.subscriptionCount ?? 0);
                  const total = engagementCount + subscriptionCount;
                  return Number.isFinite(total) ? total : 0;
                } },
                { label: "Status", render: (r) => <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${r.isActive ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-500"}`}>{r.isActive ? "Active" : "Inactive"}</span> },
              ]}
            />
          )}
        </Card>
        {plans && <DataTablePagination filter={filter} />}
      </div>
    </div>
  );
}
