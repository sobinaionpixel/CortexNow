"use client";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

type Staff = { id: string; name: string; email: string; role: string };
type Page = { id: string; key: string; name: string; canView?: boolean };
type Feature = { id: string; key: string; name: string; enabled?: boolean };

// Features the Business Owner can give a staff member, by page.
const BILLING_FEATURES = ["route-payment-gateways"];
const ADMIN_FEATURES = [
  "route-email-templates", "route-email-logs", "route-audit-logs", "route-settings", "route-change-password",
  "settings-invoice-pdf", "settings-receipt-pdf", "settings-numbering", "settings-bank-account", "settings-smtp", "settings-reminders",
];
// Sections inside the Settings page: listed under Settings and usable only with it.
const SETTINGS_SECTIONS = ["settings-invoice-pdf", "settings-receipt-pdf", "settings-numbering", "settings-bank-account", "settings-smtp", "settings-reminders"];
const byOrder = (order: string[]) => (a: Feature, b: Feature) => order.indexOf(a.key) - order.indexOf(b.key);

export default function StaffPage() {
  const [staff, setStaff] = useState<Staff[]>([]);
  const [selected, setSelected] = useState<Staff | null>(null);
  const [adminPage, setAdminPage] = useState<Page | null>(null);
  const [features, setFeatures] = useState<Feature[]>([]);
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = () => apiFetch<Staff[]>("/schools/staff").then(setStaff);
  useEffect(() => { load().catch((e) => setError(e.message)); }, []);
  useEffect(() => {
    if (!selected) return;
    apiFetch<{ pages: Page[]; features: Feature[] }>("/schools/platform-clients/admins/" + selected.id + "/permissions")
      .then((p) => {
        setAdminPage(p.pages.find((pg) => pg.key === "settings") ?? null);
        setFeatures(p.features.filter((f) => BILLING_FEATURES.includes(f.key) || ADMIN_FEATURES.includes(f.key)));
      })
      .catch((e) => setError(e.message));
  }, [selected]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await apiFetch("/schools/staff", { method: "POST", body: JSON.stringify(form) });
      setForm({ name: "", email: "", password: "" });
      setMessage("Staff added successfully.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to add staff.");
    }
  }

  async function save() {
    if (!selected) return;
    setError("");
    try {
      await apiFetch("/schools/staff/" + selected.id + "/permissions", {
        method: "PATCH",
        body: JSON.stringify({
          pages: adminPage ? [{ pageId: adminPage.id, canView: !!adminPage.canView }] : [],
          features: features.map((f) => ({ featureId: f.id, enabled: !!f.enabled })),
        }),
      });
      setMessage("Staff permissions saved. They apply the next time " + selected.name + " signs in.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save permissions.");
    }
  }

  // Ticking or unticking a parent does the same to everything under it:
  // Administration -> its features, Settings -> its Bank Account and SMTP sections.
  const toggle = (id: string) => {
    const target = features.find((x) => x.id === id);
    if (!target) return;
    const on = !target.enabled;
    let next = features.map((x) => (x.id === id || (target.key === "route-settings" && SETTINGS_SECTIONS.includes(x.key)) ? { ...x, enabled: on } : x));
    // Settings is on exactly when at least one of its sections is on.
    if (SETTINGS_SECTIONS.includes(target.key)) {
      const anySection = next.some((x) => SETTINGS_SECTIONS.includes(x.key) && x.enabled);
      next = next.map((x) => (x.key === "route-settings" ? { ...x, enabled: anySection } : x));
    }
    setFeatures(next);
  };
  const toggleAdminPage = () => {
    if (!adminPage) return;
    const on = !adminPage.canView;
    setAdminPage({ ...adminPage, canView: on });
    setFeatures(features.map((x) => (ADMIN_FEATURES.includes(x.key) ? { ...x, enabled: on } : x)));
  };
  const featureRow = (f: Feature, disabled = false, nested = false) => (
    <label key={f.id} className={"flex items-center justify-between border-b border-[#eee8dc] py-4 last:border-b-0 " + (nested ? "pl-8 pr-2" : "px-2") + (disabled ? " opacity-50" : "")}>
      <span className={nested ? "text-sm" : "font-medium"}>{nested ? "↳ " : ""}{f.name}</span>
      <input type="checkbox" disabled={disabled} className="h-5 w-5 accent-[#174b43]" checked={!!f.enabled} onChange={() => toggle(f.id)} />
    </label>
  );
  const featureRows = (list: Feature[], disabled = false) => list.map((f) => featureRow(f, disabled));
  const billing = features.filter((f) => BILLING_FEATURES.includes(f.key));
  const admin = features.filter((f) => ADMIN_FEATURES.includes(f.key) && !SETTINGS_SECTIONS.includes(f.key)).sort(byOrder(ADMIN_FEATURES));
  const sections = features.filter((f) => SETTINGS_SECTIONS.includes(f.key)).sort(byOrder(SETTINGS_SECTIONS));
  const adminOn = !!adminPage?.canView;
  const settingsOn = adminOn;

  return (
    <div className="min-h-full bg-[#fbf7ef] px-5 py-8 text-[#173f3a]">
      <div className="mx-auto max-w-5xl">
        <header className="mb-6 border-b border-[#e8d9bd] pb-5">
          <h1 className="text-4xl font-bold tracking-tight text-[#173f3a]">User Permissions</h1>
          <p className="mt-1 text-base text-[#6d665b]">Manage staff access and permissions.</p>
        </header>

        <form onSubmit={add} className="grid gap-4 rounded-2xl border border-[#eee2cf] bg-white p-5 shadow-sm md:grid-cols-[1fr_1fr_1fr_auto]">
          <label className="text-sm font-semibold">Full name *
            <input required placeholder="Enter full name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="mt-2 w-full rounded-lg border border-[#d8d9d5] px-3 py-3 font-normal" />
          </label>
          <label className="text-sm font-semibold">Email address *
            <input required type="email" placeholder="name@domain.com" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="mt-2 w-full rounded-lg border border-[#d8d9d5] px-3 py-3 font-normal" />
          </label>
          <label className="text-sm font-semibold">Password *
            <input required minLength={8} type="password" placeholder="••••••••" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="mt-2 w-full rounded-lg border border-[#d8d9d5] px-3 py-3 font-normal" />
          </label>
          <button className="self-end rounded-lg bg-[#c7933d] px-7 py-3 font-semibold text-white shadow-sm hover:bg-[#b48231]">＋ Add staff</button>
        </form>

        <section className="mt-6 rounded-2xl border border-[#eee2cf] bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-xl font-bold">Users</h2>
          {staff.map((s) => (
            <button key={s.id} onClick={() => setSelected(s)} className={"mr-4 mb-2 inline-flex w-64 items-center gap-3 rounded-xl p-3 text-left transition " + (selected?.id === s.id ? "bg-[#f5ead7] ring-2 ring-[#c7933d]" : "bg-[#fcf7ee] hover:bg-[#f5ead7]")}>
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#174b43] text-2xl font-bold text-white">{s.name.charAt(0).toUpperCase()}</span>
              <span>
                <b className="block">{s.name}</b>
                <span className="block text-sm text-[#6d665b]">{s.email}</span>
                <span className="block text-xs font-semibold">Role: {s.role}</span>
              </span>
            </button>
          ))}
        </section>

        {selected && (
          <section className="mt-6 rounded-2xl border border-[#eee2cf] bg-white p-5 shadow-sm">
            <h3 className="mt-5 text-sm font-semibold uppercase tracking-wide text-[#6d665b]">Page permissions</h3>
            {adminPage && (
              <label className="flex items-center justify-between border-b border-[#eee8dc] px-2 py-4">
                <span className="font-medium">Administration</span>
                <input type="checkbox" className="h-5 w-5 accent-[#174b43]" checked={!!adminPage.canView} onChange={toggleAdminPage} />
              </label>
            )}

            <h3 className="mt-6 text-sm font-semibold uppercase tracking-wide text-[#6d665b]">Feature permissions</h3>
            <p className="mt-3 px-2 text-sm font-semibold">Billing &amp; Payments</p>
            {featureRows(billing)}
            <p className="mt-4 px-2 text-sm font-semibold">Administration</p>
            <div>
              {admin.map((f) => [
                featureRow(f, !adminOn),
                ...(f.key === "route-settings" ? sections.map((sec) => featureRow(sec, !settingsOn, true)) : []),
              ])}
            </div>
            {!adminOn && <p className="mt-1 px-2 text-xs text-[#6d665b]">Turn on the Administration page to use these features.</p>}


            <button onClick={save} className="mt-4 rounded-lg bg-[#174b43] px-6 py-3 font-semibold text-white hover:bg-[#103b35]">Save permissions</button>
          </section>
        )}
        {message && <p className="mt-4 text-[#174b43]">{message}</p>}
        {error && <p className="mt-4 text-red-600">{error}</p>}
      </div>
    </div>
  );
}
