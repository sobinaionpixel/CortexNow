"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { DataTable, DataTableToolbar, DataTablePagination, useDataTableFilter } from "@/components/ui/DataTable";
import { BackButton } from "@/components/ui/BackButton";

interface CategoryRow {
  id: string;
  name: string;
  description: string | null;
  customerCount: number;
  createdAt: string;
}

export default function CustomerCategoriesPage() {
  const router = useRouter();
  const [categories, setCategories] = useState<CategoryRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const filter = useDataTableFilter();

  const load = useCallback(() => {
    apiFetch<CategoryRow[]>("/customer-categories")
      .then(setCategories)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load customer categories.");
      });
  }, [router]);

  useEffect(() => {
    load();
  }, [load]);

  function resetForm() {
    setEditingId(null);
    setName("");
    setDescription("");
    setFormError(null);
  }

  function startEdit(row: CategoryRow) {
    setEditingId(row.id);
    setName(row.name);
    setDescription(row.description ?? "");
    setFormError(null);
    setShowForm(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!name.trim()) {
      setFormError("A category name is required.");
      return;
    }

    setSaving(true);
    try {
      if (editingId) {
        await apiFetch(`/customer-categories/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify({ name, description }),
        });
      } else {
        await apiFetch("/customer-categories", {
          method: "POST",
          body: JSON.stringify({ name, description }),
        });
      }
      resetForm();
      setShowForm(false);
      load();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Could not save this category.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(row: CategoryRow) {
    if (!window.confirm(`Delete the "${row.name}" category?`)) return;
    setDeletingId(row.id);
    setError(null);
    try {
      await apiFetch(`/customer-categories/${row.id}`, { method: "DELETE" });
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete this category.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl flex-1 px-6 py-8">
      <BackButton fallbackHref="/schools" />
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">Customer Categories</h1>
          <p className="mt-1 text-sm text-zinc-500">
            The industries CortexNow customers belong to — education, retail, healthcare and more.
          </p>
        </div>
        <button
          onClick={() => {
            if (showForm) {
              resetForm();
              setShowForm(false);
            } else {
              resetForm();
              setShowForm(true);
            }
          }}
          className="flex items-center gap-1.5 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800"
        >
          <Plus className="h-4 w-4" />
          {showForm ? "Close" : "Add category"}
        </button>
      </header>

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      {showForm && (
        <div className="mt-6">
          <Card title={editingId ? "Edit category" : "New category"}>
            <form onSubmit={handleSubmit} className="space-y-4">
              {formError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
              <label className="block text-sm">
                <span className="text-zinc-600">Name</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                />
              </label>
              <label className="block text-sm">
                <span className="text-zinc-600">Description</span>
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                />
              </label>
              <div className="flex items-center gap-3">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
                >
                  {saving ? "Saving…" : editingId ? "Save changes" : "Add category"}
                </button>
                {editingId && (
                  <button
                    type="button"
                    onClick={() => {
                      resetForm();
                      setShowForm(false);
                    }}
                    className="text-sm font-medium text-zinc-500 hover:text-zinc-900"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </Card>
        </div>
      )}

      {categories && (
        <div className="mt-6">
          <DataTableToolbar
            rows={categories}
            filter={filter}
            dateFilter={false}
            columns={[
              { label: "Name", render: (r) => r.name },
              { label: "Description", render: (r) => r.description ?? "—" },
            ]}
          />
        </div>
      )}

      <div className="mt-6">
        <Card title={categories ? `${categories.length} categories` : "Categories"}>
          {categories === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
          ) : (
            <DataTable
              rows={categories}
              rowKey={(row) => row.id}
              empty="No customer categories yet."
              filter={filter}
              columns={[
                { label: "Name", render: (r) => <span className="font-medium text-zinc-900">{r.name}</span> },
                { label: "Description", render: (r) => r.description ?? "—" },
                { label: "Customers", render: (r) => r.customerCount, align: "right" },
                {
                  label: "",
                  render: (r) => (
                    <div className="flex justify-end gap-3">
                      <button
                        onClick={() => startEdit(r)}
                        className="text-xs font-medium text-zinc-500 hover:text-zinc-900 hover:underline"
                      >
                        Edit
                      </button>
                      <button
                        disabled={deletingId === r.id}
                        onClick={() => handleDelete(r)}
                        className="text-xs font-medium text-red-600 hover:underline disabled:opacity-50"
                      >
                        Delete
                      </button>
                    </div>
                  ),
                  align: "right",
                },
              ]}
            />
          )}
        </Card>
        {categories && <DataTablePagination filter={filter} />}
      </div>
    </div>
  );
}
