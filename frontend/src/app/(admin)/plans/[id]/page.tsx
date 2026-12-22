"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";

interface PlanDetail {
  id: string;
  code: string;
  name: string;
  description: string | null;
  catalogGroup: "PRODUCT" | "SERVICE" | "RECURRING_OFFERING";
  categoryLabel: string | null;
  sacCode: string | null;
  isActive: boolean;
  engagementCount?: number;
  subscriptionCount?: number;
}

const GROUP_LABELS: Record<string, string> = {
  PRODUCT: "Product",
  SERVICE: "Service",
  RECURRING_OFFERING: "Recurring offering",
};

export default function PlanDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [plan, setPlan] = useState<PlanDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(searchParams.get("edit") === "1");
  const filter = useDataTableFilter();

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [categoryLabel, setCategoryLabel] = useState("");
  const [catalogGroup, setCatalogGroup] = useState("SERVICE");
  const [sacCode, setSacCode] = useState("");
  const [description, setDescription] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  const load = useCallback(() => {
    apiFetch<PlanDetail>(`/plans/${id}`)
      .then((p) => {
        setPlan(p);
        setCode(p.code);
        setName(p.name);
        setCategoryLabel(p.categoryLabel ?? "");
        setDescription(p.description ?? "");
        setCatalogGroup(p.catalogGroup);
        setSacCode(p.sacCode ?? "");
        setIsActive(p.isActive);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) { router.push("/login"); return; }
        setError(err instanceof ApiError ? err.message : "Could not load this item.");
      });
  }, [id, router]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!plan) return;
    setEditError(null);
    if (!code.trim() || !name.trim()) { setEditError("Code and name are required."); return; }
    setEditSaving(true);
    try {
      await apiFetch(`/plans/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          code: code.trim(),
          name: name.trim(),
          description: description.trim(),
          catalogGroup,
          categoryLabel: categoryLabel.trim(),
          sacCode: sacCode.trim(),
          isActive,
        }),
      });
      setEditing(false);
      load();
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : "Could not save.");
    } finally {
      setEditSaving(false);
    }
  }

  if (error) return <div className="flex flex-1 items-center justify-center"><p className="text-sm text-red-600">{error}</p></div>;
  if (!plan) return <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Loading...</div>;

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">
      <header className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold text-zinc-900">{plan.name}</h1>
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${plan.isActive ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-500"}`}>
              {plan.isActive ? "Active" : "Inactive"}
            </span>
          </div>
          <p className="mt-1 text-sm text-zinc-500">
            Code <span className="font-medium text-zinc-700">{plan.code}</span> · {GROUP_LABELS[plan.catalogGroup]}
            {plan.categoryLabel ? ` · ${plan.categoryLabel}` : ""}
          </p>
          {plan.description && <p className="mt-2 text-sm text-zinc-600">{plan.description}</p>}
        </div>
        <button
          onClick={() => setEditing((v) => !v)}
          className="rounded-md border border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
        >
          {editing ? "Close" : "Edit"}
        </button>
      </header>

      {editing && (
        <div className="mt-6">
          <Card title="Edit catalog item">
            <form onSubmit={handleSave} className="space-y-4">
              {editError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{editError}</p>}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="text-zinc-600">Catalog type</span>
                  <select value={catalogGroup} onChange={(e) => setCatalogGroup(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm">
                    <option value="PRODUCT">Product</option>
                    <option value="SERVICE">Service</option>
                    <option value="RECURRING_OFFERING">Recurring offering</option>
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Code *</span>
                  <input value={code} onChange={(e) => setCode(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Name *</span>
                  <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
                </label>
                <label className="block text-sm">
                  <span className="text-zinc-600">Category</span>
                  <input value={categoryLabel} onChange={(e) => setCategoryLabel(e.target.value)} placeholder="e.g. SaaS, Consulting" className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm" />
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
              <label className="flex items-center gap-2 text-sm text-zinc-700">
                <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> Active
              </label>
              <button type="submit" disabled={editSaving} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50">
                {editSaving ? "Saving..." : "Save changes"}
              </button>
            </form>
          </Card>
        </div>
      )}

      <section className="mt-6">
        <Card title="Catalog details">
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-zinc-500">Type</dt><dd className="text-right text-zinc-700">{GROUP_LABELS[plan.catalogGroup]}</dd>
            <dt className="text-zinc-500">Category</dt><dd className="text-right text-zinc-700">{plan.categoryLabel || "—"}</dd>
            <dt className="text-zinc-500">SAC / HSN</dt><dd className="text-right text-zinc-700">{plan.sacCode ?? "—"}</dd>
          </dl>
          <p className="mt-4 text-xs text-zinc-400">Pricing and payment terms are configured per customer when creating a billing agreement.</p>
        </Card>
      </section>

    </div>
  );
}
