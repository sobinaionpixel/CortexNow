"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { DataTable } from "@/components/ui/DataTable";

interface TemplateDefinition {
  id: string;
  code: string;
  name: string;
  description: string | null;
  type: string;
  subject: string;
  body: string;
  variables: string[];
  isActive: boolean;
}

interface RenderedPreview {
  subject: string;
  html: string;
  text: string;
}

function EditorModal({
  template,
  onClose,
  onSaved,
}: {
  template: TemplateDefinition;
  onClose: () => void;
  onSaved: (updated: TemplateDefinition) => void;
}) {
  const [subject, setSubject] = useState(template.subject);
  const [body, setBody] = useState(template.body);
  const [isActive, setIsActive] = useState(template.isActive);
  const [preview, setPreview] = useState<RenderedPreview | null>(null);
  const [tab, setTab] = useState<"rendered" | "source">("rendered");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handle = setTimeout(() => {
      apiFetch<RenderedPreview>(`/email-template-definitions/${template.id}/preview`, {
        method: "POST",
        body: JSON.stringify({ variables: Object.fromEntries(template.variables.map((v) => [v, `{{${v}}}`])) }),
      })
        .then(setPreview)
        .catch(() => {});
    }, 300);
    return () => clearTimeout(handle);
  }, [subject, body, template.id, template.variables]);

  async function handleSave() {
    setError(null);
    setSaving(true);
    try {
      const updated = await apiFetch<TemplateDefinition>(`/email-template-definitions/${template.id}`, {
        method: "PATCH",
        body: JSON.stringify({ subject, body, isActive }),
      });
      onSaved(updated);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save this template.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6">
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-xl bg-white shadow-xl">
        <div className="flex items-start justify-between border-b border-zinc-200 px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold text-zinc-900">{template.name}</h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              Code: {template.code} &nbsp;|&nbsp; Type: {template.type}
            </p>
            {template.description && <p className="mt-1.5 text-xs text-zinc-400">{template.description}</p>}
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-6 py-4">
          {error && <p className="mb-3 text-sm text-red-600">{error}</p>}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-sm sm:col-span-2">
              <span className="text-zinc-600">Subject</span>
              <input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
              />
            </label>
            <label className="block text-sm sm:col-span-2">
              <span className="text-zinc-600">Body</span>
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={16}
                className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
              />
            </label>
          </div>

          <p className="mt-2 text-xs text-zinc-400">
            Available variables: {template.variables.map((v) => `{{${v}}}`).join(", ")}
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            A line with only <code>---</code> splits the body: the details and the Pay Now box appear between the
            two parts.
          </p>

          <label className="mt-3 flex items-center gap-2 text-sm text-zinc-600">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            Active (used for real emails)
          </label>

          <div className="mt-5">
            <div className="flex gap-2 border-b border-zinc-200">
              <button
                type="button"
                onClick={() => setTab("rendered")}
                className={`px-3 py-2 text-sm font-medium ${
                  tab === "rendered" ? "border-b-2 border-zinc-900 text-zinc-900" : "text-zinc-400"
                }`}
              >
                Rendered
              </button>
              <button
                type="button"
                onClick={() => setTab("source")}
                className={`px-3 py-2 text-sm font-medium ${
                  tab === "source" ? "border-b-2 border-zinc-900 text-zinc-900" : "text-zinc-400"
                }`}
              >
                HTML Source
              </button>
            </div>

            {preview === null ? (
              <p className="py-6 text-center text-sm text-zinc-400">Rendering preview…</p>
            ) : tab === "rendered" ? (
              <div className="mt-3 overflow-hidden rounded-lg border border-zinc-200">
                <iframe
                  title="Rendered preview"
                  srcDoc={preview.html.replace(/src="(\/uploads\/[^"]+)"/g, `src="${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000"}$1"`)}
                  className="h-[420px] w-full bg-zinc-50"
                  sandbox=""
                />
              </div>
            ) : (
              <pre className="mt-3 h-[420px] overflow-auto rounded-lg bg-zinc-900 p-4 text-xs text-zinc-100">
                {preview.html}
              </pre>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-zinc-200 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function EmailTemplatesPage() {
  const router = useRouter();
  const [templates, setTemplates] = useState<TemplateDefinition[] | null>(null);
  const [editing, setEditing] = useState<TemplateDefinition | null>(null);
  const [error, setError] = useState<string | null>(null);

  function load() {
    apiFetch<TemplateDefinition[]>("/email-template-definitions")
      .then(setTemplates)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load email templates.");
      });
  }

  useEffect(load, [router]);

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <h1 className="text-2xl font-semibold text-zinc-900">Email Templates</h1>
      <p className="mt-1 text-sm text-zinc-500">
        The subject and message text used for every automated email. Edit them without touching code.
      </p>

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      <div className="mt-6">
        <Card title={templates ? `Templates (${templates.length})` : "Templates"}>
          {templates === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
          ) : (
            <DataTable
              rows={templates}
              rowKey={(row) => row.id}
              empty="No email templates configured."
              columns={[
                { label: "Code", render: (r) => <span className="font-mono text-xs">{r.code}</span> },
                { label: "Name", render: (r) => r.name },
                { label: "Subject", render: (r) => <span className="text-zinc-500">{r.subject}</span> },
                {
                  label: "Status",
                  render: (r) =>
                    r.isActive ? (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                        Active
                      </span>
                    ) : (
                      <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-500">
                        Inactive
                      </span>
                    ),
                },
                {
                  label: "",
                  align: "right",
                  render: (r) => (
                    <button
                      type="button"
                      onClick={() => setEditing(r)}
                      className="rounded-md border border-zinc-300 px-3 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                    >
                      Edit
                    </button>
                  ),
                },
              ]}
            />
          )}
        </Card>
      </div>

      {editing && (
        <EditorModal
          template={editing}
          onClose={() => setEditing(null)}
          onSaved={(updated) =>
            setTemplates((prev) => prev?.map((t) => (t.id === updated.id ? updated : t)) ?? prev)
          }
        />
      )}
    </div>
  );
}
