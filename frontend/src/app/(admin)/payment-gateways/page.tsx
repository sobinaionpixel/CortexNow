"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  CircleOff,
  CreditCard,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  Trash2,
  XCircle,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { DataTable } from "@/components/ui/DataTable";

interface Provider {
  provider: string;
  label: string;
  keyIdLabel: string;
  keyIdRequired: boolean;
  keyIdPlaceholder: { TEST: string; LIVE: string };
  keySecretLabel: string;
  keySecretPlaceholder: { TEST: string; LIVE: string };
  webhookSecretLabel: string;
  webhookEvents: string[];
  dashboardUrl: string;
  notes: string;
  /** False for providers kept only so gateways saved earlier still show their history. */
  offered: boolean;
}

interface Gateway {
  id: string;
  provider: string;
  providerLabel: string;
  offered: boolean;
  webhookEvents: string[];
  displayName: string;
  mode: "TEST" | "LIVE";
  isActive: boolean;
  keyId: string;
  keySecretSet: boolean;
  webhookSecretSet: boolean;
  webhookUrl: string;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessage: string | null;
}

interface Attempt {
  id: string;
  gateway: string;
  mode: string;
  invoiceId: string;
  invoiceNumber: string | null;
  customer: string;
  status: string;
  amount: number;
  amountPaid: number | null;
  method: string | null;
  gatewayPaymentId: string | null;
  receiptNumber: string | null;
  failureReason: string | null;
  createdAt: string;
}

interface FormState {
  id: string | null;
  provider: string;
  displayName: string;
  mode: "TEST" | "LIVE";
  keyId: string;
  keySecret: string;
  webhookSecret: string;
}

const EMPTY_FORM: FormState = {
  id: null,
  provider: "RAZORPAY",
  displayName: "",
  mode: "TEST",
  keyId: "",
  keySecret: "",
  webhookSecret: "",
};

const ATTEMPT_TONES: Record<string, string> = {
  CREATED: "bg-zinc-100 text-zinc-600",
  PROCESSING: "bg-blue-50 text-blue-700",
  PAID: "bg-emerald-50 text-emerald-700",
  NEEDS_REVIEW: "bg-amber-50 text-amber-700",
  FAILED: "bg-red-50 text-red-700",
  EXPIRED: "bg-zinc-100 text-zinc-500",
};
const ATTEMPT_LABELS: Record<string, string> = {
  CREATED: "Awaiting payment",
  PROCESSING: "Processing",
  PAID: "Paid",
  NEEDS_REVIEW: "Needs review",
  FAILED: "Failed",
  EXPIRED: "Expired",
};

const INPUT =
  "w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-indigo-400 focus:outline-none disabled:bg-zinc-100";
const BTN =
  "inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50";

const money = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    n,
  );
const when = (v: string) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(v));

function fetchAll() {
  return Promise.all([
    apiFetch<Gateway[]>("/payment-gateways"),
    apiFetch<Provider[]>("/payment-gateways/providers"),
    apiFetch<Attempt[]>("/payment-gateways/attempts"),
  ]);
}

export default function PaymentGatewaysPage() {
  const router = useRouter();
  const [gateways, setGateways] = useState<Gateway[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState<FormState | null>(null);

  const handle = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) {
        router.push("/login");
        return;
      }
      setError(err instanceof ApiError ? err.message : "Something went wrong.");
    },
    [router],
  );

  const load = useCallback(
    () =>
      fetchAll()
        .then(([g, p, a]) => {
          setGateways(g);
          setProviders(p);
          setAttempts(a);
        })
        .catch(handle)
        .finally(() => setLoading(false)),
    [handle],
  );

  useEffect(() => {
    load();
  }, [load]);

  async function act(key: string, fn: () => Promise<unknown>, success: string) {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(success);
      await load();
    } catch (err) {
      handle(err);
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!form) return;
    const body: Record<string, string> = {
      displayName: form.displayName,
      mode: form.mode,
      keyId: form.keyId,
    };
    if (form.keySecret) body.keySecret = form.keySecret;
    if (form.webhookSecret) body.webhookSecret = form.webhookSecret;
    await act(
      "save",
      () =>
        form.id
          ? apiFetch(`/payment-gateways/${form.id}`, {
              method: "PATCH",
              body: JSON.stringify(body),
            })
          : apiFetch("/payment-gateways", {
              method: "POST",
              body: JSON.stringify({ ...body, provider: form.provider }),
            }),
      form.id
        ? "Gateway updated. Test the connection again before turning it on."
        : "Gateway added. Test the connection, then turn it on.",
    );
    setForm(null);
  }

  const active = gateways.find((g) => g.isActive);
  const provider = providers.find(
    (p) => p.provider === (form?.provider ?? "RAZORPAY"),
  );

  if (loading)
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">
        Loading…
      </div>
    );

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">
            Payment gateways
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Collect invoice payments online. With a gateway on, the Pay Now link
            in invoice and reminder emails takes the customer to the gateway,
            and paid invoices get a receipt automatically.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setForm({ ...EMPTY_FORM })}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" /> Add gateway
        </button>
      </header>

      <div
        className={`mt-6 flex items-center gap-3 rounded-xl border px-5 py-4 ${active ? "border-emerald-200 bg-emerald-50" : "border-zinc-200 bg-white"}`}
      >
        {active ? (
          <CheckCircle2 className="h-5 w-5 text-emerald-600" />
        ) : (
          <CircleOff className="h-5 w-5 text-zinc-400" />
        )}
        <div className="text-sm">
          {active ? (
            <>
              <p className="font-semibold text-emerald-800">
                Online payments are ON via {active.displayName}
                {active.mode === "TEST" && (
                  <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">
                    Test mode
                  </span>
                )}
              </p>
              <p className="text-emerald-700">
                Customers pay on the gateway page. Bank and UPI details are not
                shown to them.
              </p>
            </>
          ) : (
            <>
              <p className="font-semibold text-zinc-800">
                Online payments are OFF
              </p>
              <p className="text-zinc-500">
                Customers see your bank and UPI details and you verify each
                payment by its UTR.
              </p>
            </>
          )}
        </div>
      </div>

      {error && (
        <p className="mt-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {notice && (
        <p className="mt-4 rounded-lg bg-emerald-50 px-4 py-2 text-sm text-emerald-700">
          {notice}
        </p>
      )}

      {form && (
        <div className="mt-6">
          <Card title={form.id ? "Edit gateway" : "Add a gateway"}>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label="Provider">
                <select
                  value={form.provider}
                  disabled={Boolean(form.id)}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      provider: e.target.value,
                      keyId: "",
                      keySecret: "",
                      webhookSecret: "",
                    })
                  }
                  className={INPUT}
                >
                  {providers
                    .filter((p) => p.offered || p.provider === form.provider)
                    .map((p) => (
                      <option key={p.provider} value={p.provider}>
                        {p.label}
                      </option>
                    ))}
                </select>
                {form.id && (
                  <span className="mt-1 block text-xs text-zinc-500">
                    A saved gateway keeps its provider, because its keys and
                    past payments belong to it. To use a different provider,
                    click <strong>Add gateway</strong>, then turn the new one on
                    (this one turns off automatically).
                  </span>
                )}
              </Field>
              <Field label="Display name">
                <input
                  value={form.displayName}
                  placeholder={provider?.label}
                  onChange={(e) =>
                    setForm({ ...form, displayName: e.target.value })
                  }
                  className={INPUT}
                />
              </Field>
              <Field label="Mode">
                <select
                  value={form.mode}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      mode: e.target.value as "TEST" | "LIVE",
                    })
                  }
                  className={INPUT}
                >
                  <option value="TEST">Test (no real money)</option>
                  <option value="LIVE">Live</option>
                </select>
              </Field>
              <Field label={provider?.keyIdLabel ?? "Key ID"}>
                <input
                  value={form.keyId}
                  placeholder={provider?.keyIdPlaceholder[form.mode]}
                  onChange={(e) =>
                    setForm({ ...form, keyId: e.target.value.trim() })
                  }
                  className={INPUT}
                />
              </Field>
              <Field
                label={`${provider?.keySecretLabel ?? "Key secret"}${form.id ? " (leave blank to keep)" : ""}`}
              >
                <input
                  type="password"
                  autoComplete="new-password"
                  value={form.keySecret}
                  placeholder={
                    provider?.keySecretPlaceholder[form.mode] || undefined
                  }
                  onChange={(e) =>
                    setForm({ ...form, keySecret: e.target.value.trim() })
                  }
                  className={INPUT}
                />
              </Field>
              {provider?.webhookEvents.length !== 0 && (
                <Field
                  label={`${provider?.webhookSecretLabel ?? "Webhook secret"} (optional${form.id ? ", leave blank to keep" : ""})`}
                >
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={form.webhookSecret}
                    onChange={(e) =>
                      setForm({ ...form, webhookSecret: e.target.value.trim() })
                    }
                    className={INPUT}
                  />
                </Field>
              )}
            </div>
            {provider?.notes && (
              <p className="mt-4 rounded-lg bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
                {provider.notes}
              </p>
            )}
            {provider?.dashboardUrl && (
              <p className="mt-3 text-xs text-zinc-500">
                Find the keys in your{" "}
                <a
                  href={provider.dashboardUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-indigo-600 hover:underline"
                >
                  {provider.label} dashboard
                </a>
                . Secrets are stored encrypted and are never shown again.
              </p>
            )}
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={save}
                disabled={busy === "save"}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {busy === "save" ? "Saving…" : "Save"}
              </button>
              <button
                type="button"
                onClick={() => setForm(null)}
                className="rounded-lg border border-zinc-300 px-4 py-2 text-sm text-zinc-700 hover:bg-zinc-100"
              >
                Cancel
              </button>
            </div>
          </Card>
        </div>
      )}

      <section className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        {gateways.length === 0 && !form && (
          <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-8 text-center text-sm text-zinc-500 lg:col-span-2">
            <CreditCard className="mx-auto mb-2 h-6 w-6 text-zinc-400" />
            No gateway added yet. Add one to start collecting payments online.
          </div>
        )}
        {gateways.map((g) => (
          <div
            key={g.id}
            className={`rounded-xl border bg-white p-5 shadow-sm ${g.isActive ? "border-emerald-300" : "border-zinc-200"}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-zinc-900">{g.displayName}</p>
                <p className="text-xs text-zinc-500">
                  {g.providerLabel}
                  {!g.offered && (
                    <span className="ml-2 rounded-full bg-zinc-100 px-2 py-0.5 text-zinc-600">
                      No longer offered
                    </span>
                  )}
                </p>
              </div>
              <div className="flex gap-1.5">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${g.mode === "LIVE" ? "bg-indigo-50 text-indigo-700" : "bg-amber-50 text-amber-700"}`}
                >
                  {g.mode === "LIVE" ? "Live" : "Test"}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${g.isActive ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-500"}`}
                >
                  {g.isActive ? "On" : "Off"}
                </span>
              </div>
            </div>

            <dl className="mt-4 space-y-1.5 text-sm">
              {g.keyId && (
                <Row
                  label={
                    providers.find((p) => p.provider === g.provider)
                      ?.keyIdLabel ?? "Key ID"
                  }
                  value={g.keyId}
                />
              )}
              <Row
                label="Key secret"
                value={g.keySecretSet ? "Saved (encrypted)" : "Not set"}
              />
              {g.webhookEvents.length > 0 && (
                <Row
                  label="Webhook"
                  value={
                    g.webhookSecretSet ? "Secret saved" : "Not set (optional)"
                  }
                />
              )}
              <Row
                label="Connection"
                value={
                  g.lastTestOk === null ? (
                    "Not tested"
                  ) : (
                    <span
                      className={`inline-flex items-center gap-1 ${g.lastTestOk ? "text-emerald-700" : "text-red-700"}`}
                    >
                      {g.lastTestOk ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5" />
                      )}
                      {g.lastTestMessage}
                    </span>
                  )
                }
              />
            </dl>
            {g.webhookSecretSet && g.webhookEvents.length > 0 && (
              <p className="mt-3 break-all rounded-lg bg-zinc-50 px-3 py-2 text-xs text-zinc-500">
                Webhook URL for the {g.providerLabel} dashboard (events{" "}
                {g.webhookEvents.map((e, i) => (
                  <span key={e}>
                    {i > 0 && ", "}
                    <code>{e}</code>
                  </span>
                ))}
                ):{" "}
                <span className="font-mono text-zinc-700">{g.webhookUrl}</span>
              </p>
            )}

            <div className="mt-4 flex flex-wrap gap-2">
              {g.offered ? (
                <>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      act(
                        `test-${g.id}`,
                        () =>
                          apiFetch(`/payment-gateways/${g.id}/test`, {
                            method: "POST",
                          }),
                        "Connection tested.",
                      )
                    }
                    className={BTN}
                  >
                    <Plug className="h-3.5 w-3.5" />{" "}
                    {busy === `test-${g.id}` ? "Testing…" : "Test connection"}
                  </button>
                  {g.isActive ? (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() =>
                        act(
                          `off-${g.id}`,
                          () =>
                            apiFetch(`/payment-gateways/${g.id}/deactivate`, {
                              method: "POST",
                            }),
                          "Online payments turned off.",
                        )
                      }
                      className={BTN}
                    >
                      <CircleOff className="h-3.5 w-3.5" /> Turn off
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy !== null || !g.lastTestOk}
                      title={
                        g.lastTestOk ? undefined : "Test the connection first"
                      }
                      onClick={() =>
                        act(
                          `on-${g.id}`,
                          () =>
                            apiFetch(`/payment-gateways/${g.id}/activate`, {
                              method: "POST",
                            }),
                          `Online payments are now on via ${g.displayName}.`,
                        )
                      }
                      className={`${BTN} border-emerald-300 text-emerald-700 hover:bg-emerald-50`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Turn on
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      setForm({
                        id: g.id,
                        provider: g.provider,
                        displayName: g.displayName,
                        mode: g.mode,
                        keyId: g.keyId,
                        keySecret: "",
                        webhookSecret: "",
                      })
                    }
                    className={BTN}
                  >
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </button>
                </>
              ) : (
                <p className="w-full text-xs text-zinc-500">
                  Kept for its payment history. It is not used for new payments
                  and cannot be turned on.
                </p>
              )}
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  if (window.confirm(`Delete ${g.displayName}?`))
                    act(
                      `del-${g.id}`,
                      () =>
                        apiFetch(`/payment-gateways/${g.id}`, {
                          method: "DELETE",
                        }),
                      "Gateway deleted.",
                    );
                }}
                className={`${BTN} text-red-600 hover:bg-red-50`}
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </button>
            </div>
          </div>
        ))}
      </section>

      <section className="mt-8">
        <Card title="Recent online payments">
          <DataTable
            rows={attempts}
            rowKey={(a) => a.id}
            empty="No online payments yet."
            columns={[
              { label: "Started", render: (a) => when(a.createdAt) },
              { label: "Customer", render: (a) => a.customer },
              { label: "Invoice", render: (a) => a.invoiceNumber ?? "—" },
              {
                label: "Amount",
                render: (a) => money(a.amountPaid ?? a.amount),
                align: "right",
              },
              {
                label: "Status",
                render: (a) => (
                  <span
                    title={a.failureReason ?? undefined}
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${ATTEMPT_TONES[a.status] ?? ""}`}
                  >
                    {ATTEMPT_LABELS[a.status] ?? a.status}
                  </span>
                ),
              },
              { label: "Method", render: (a) => a.method ?? "—" },
              { label: "Receipt", render: (a) => a.receiptNumber ?? "—" },
              {
                label: "",
                render: (a) =>
                  a.status === "CREATED" || a.status === "PROCESSING" ? (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() =>
                        act(
                          `re-${a.id}`,
                          () =>
                            apiFetch(
                              `/payment-gateways/attempts/${a.id}/recheck`,
                              { method: "POST" },
                            ),
                          "Checked with the gateway.",
                        )
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
                    >
                      <RefreshCw className="h-3 w-3" /> Re-check
                    </button>
                  ) : null,
              },
            ]}
          />
          {attempts.some((a) => a.status === "NEEDS_REVIEW") && (
            <p className="mt-3 text-xs text-amber-700">
              &ldquo;Needs review&rdquo; means money was received but could not
              be applied automatically (for example the invoice was cancelled
              meanwhile). The payment is waiting on the Payment Verification
              page.
            </p>
          )}
        </Card>
      </section>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-zinc-500">
        {label}
      </span>
      {children}
    </label>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="text-right font-medium text-zinc-800">{value}</dd>
    </div>
  );
}
