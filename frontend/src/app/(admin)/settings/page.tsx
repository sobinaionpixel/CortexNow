"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError, getToken, getStoredUser } from "@/lib/api";
import { Card } from "@/components/ui/Card";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";

interface AppSettings {
  companyName: string;
  companyAddress: string;
  companyGstin: string;
  companyPan: string;
  companyState: string;
  companyEmail: string;
  companyPhone: string;
  invoiceRemarks: string;
  invoiceTerms: string;
  invoiceDeclaration: string;
  receiptTerms: string;
  receiptDeclaration: string;
  authorisedSignatory: string;
  signatureUrl: string;
  invoicePrefix: string;
  receiptPrefix: string;
  logoUrl: string;
  logoWidth: number;
  logoHeight: number;
  qrCodeUrl: string;
  bankAccountName: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankName: string;
  bankBranch: string;
  upiVpa: string;
  smtpHost: string;
  smtpPort: string;
  smtpUser: string;
  smtpFrom: string;
  smtpPass?: string;
  reminderDaysBeforeDue: number;
  reminderDaysAfterDue: number;
  requireMfaForAdmins: boolean;
  smtpPassSet: boolean;
}

function TextAreaField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-zinc-500">{label}</span>
      <textarea
        value={value}
        rows={3}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700"
      />
    </label>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
}: {
  label: string;
  value: string | number;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-zinc-500">{label}</span>
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700"
      />
    </label>
  );
}

export default function SettingsPage() {
  const router = useRouter();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [newSmtpPass, setNewSmtpPass] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [uploadingQr, setUploadingQr] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  // Staff see only the sections their Business Owner turned on.
  const canSee = (feature: string) => getStoredUser()?.role !== "STAFF" || !!getStoredUser()?.featurePermissions?.includes(feature);
  const canEditBank = canSee("settings-bank-account");
  const canEditSmtp = canSee("settings-smtp");
  // Staff see Company information and User access & security read-only; only the Business Owner edits them.
  const isStaff = getStoredUser()?.role === "STAFF";

  useEffect(() => {
    apiFetch<AppSettings>("/settings")
      .then(setSettings)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load settings.");
      });
  }, [router]);

  function set<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
    setSettings((prev) => (prev ? { ...prev, [key]: value } : prev));
    setSaved(false);
  }

  async function save() {
    if (!settings) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const { smtpPassSet: _smtpPassSet, ...rest } = settings;
      const payload = { ...rest, ...(newSmtpPass ? { smtpPass: newSmtpPass } : {}) };
      const next = await apiFetch<AppSettings>("/settings", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      setSettings(next);
      setNewSmtpPass("");
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save settings.");
    } finally {
      setSaving(false);
    }
  }

  async function handleLogoUpload(file: File) {
    setLogoError(null);
    setUploadingLogo(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`${API_URL}/settings/logo`, {
        method: "POST",
        headers: { Authorization: `Bearer ${getToken() ?? ""}` },
        body: formData,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new ApiError(res.status, body?.message ?? "Could not upload the logo.");
      }
      const next = (await res.json()) as AppSettings;
      setSettings(next);
    } catch (err) {
      setLogoError(err instanceof ApiError ? err.message : "Could not upload the logo.");
    } finally {
      setUploadingLogo(false);
    }
  }

  async function handleQrUpload(file: File) {
    setQrError(null);
    setUploadingQr(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`${API_URL}/settings/qr-code`, {
        method: "POST",
        headers: { Authorization: `Bearer ${getToken() ?? ""}` },
        body: formData,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new ApiError(res.status, body?.message ?? "Could not upload the QR code.");
      }
      const next = (await res.json()) as AppSettings;
      setSettings(next);
    } catch (err) {
      setQrError(err instanceof ApiError ? err.message : "Could not upload the QR code.");
    } finally {
      setUploadingQr(false);
    }
  }

  if (settings === null) {
    return (
      <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
        <p className="py-4 text-center text-sm text-zinc-400">{error ?? "Loading…"}</p>
      </div>
    );
  }

  const logoWidth = settings.logoWidth || 150;
  const logoHeight = settings.logoHeight || 60;

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">Application Settings</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Company details, numbering, banking, email and reminder configuration.
          </p>
        </div>
        <button
          onClick={save}
          disabled={saving}
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save changes"}
        </button>
      </header>

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
      {saved && <p className="mt-4 text-sm text-emerald-600">Settings saved.</p>}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Company information">
          {isStaff && <p className="mb-3 text-xs text-zinc-500">Only the Business Owner can change these.</p>}
          <fieldset disabled={isStaff} className="min-w-0 disabled:opacity-60">
          <div className="grid grid-cols-1 gap-4">
            <Field label="Company name" value={settings.companyName} onChange={(v) => set("companyName", v)} />
            <Field label="Address" value={settings.companyAddress} onChange={(v) => set("companyAddress", v)} />
            <div className="grid grid-cols-2 gap-4">
              <Field label="GSTIN" value={settings.companyGstin} onChange={(v) => set("companyGstin", v)} />
              <Field label="PAN" value={settings.companyPan} onChange={(v) => set("companyPan", v)} />
            </div>
            <Field label="State" value={settings.companyState} onChange={(v) => set("companyState", v)} />
            <div className="grid grid-cols-2 gap-4">
              <Field label="Company email" value={settings.companyEmail ?? ""} onChange={(v) => set("companyEmail", v)} />
              <Field label="Company phone" value={settings.companyPhone ?? ""} onChange={(v) => set("companyPhone", v)} />
            </div>
            <div>
              <span className="text-sm text-zinc-600">Company logo</span>
              <div className="mt-2 flex items-center gap-4">
                {settings.logoUrl ? (
                  <img
                    src={settings.logoUrl.startsWith("/uploads") ? `${API_URL}${settings.logoUrl}` : settings.logoUrl}
                    alt="Company logo"
                    className="shrink-0 rounded-md border border-zinc-200 object-contain"
                    style={{ width: logoWidth, height: logoHeight }}
                  />
                ) : (
                  <div
                    className="flex shrink-0 items-center justify-center rounded-md border border-dashed border-zinc-300 text-xs text-zinc-400"
                    style={{ width: logoWidth, height: logoHeight }}
                  >
                    None
                  </div>
                )}
                <div className="flex flex-col gap-2">
                  <label className="w-fit cursor-pointer rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50">
                    {uploadingLogo ? "Uploading…" : "Upload logo"}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      disabled={uploadingLogo}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleLogoUpload(file);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  {settings.logoUrl && (
                    <button
                      type="button"
                      onClick={() => set("logoUrl", "")}
                      className="w-fit text-xs text-red-600 hover:underline"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
              {logoError && <p className="mt-2 text-xs text-red-600">{logoError}</p>}
              <div className="mt-3">
                <div className="flex items-center gap-3">
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-zinc-500">Width (px)</span>
                    <input
                      type="number"
                      min={20}
                      value={settings.logoWidth}
                      onChange={(e) => set("logoWidth", Number(e.target.value))}
                      className="w-20 rounded-md border border-zinc-300 px-2 py-1.5 text-sm text-zinc-700"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-zinc-500">Height (px)</span>
                    <input
                      type="number"
                      min={20}
                      value={settings.logoHeight}
                      onChange={(e) => set("logoHeight", Number(e.target.value))}
                      className="w-20 rounded-md border border-zinc-300 px-2 py-1.5 text-sm text-zinc-700"
                    />
                  </label>
                </div>
                <p className="mt-2 text-xs text-zinc-400">
                  The logo renders at exactly this size (aspect ratio preserved, no stretching). Default: 150×60 px.
                  A size much larger than the header may get visually clipped rather than resize the page layout.
                </p>
              </div>
            </div>
          </div>
          </fieldset>
        </Card>

        {canSee("settings-invoice-pdf") && <Card title="Invoice PDF details">
          <div className="grid grid-cols-1 gap-4">
            <TextAreaField label="Remarks (printed on invoices)" value={settings.invoiceRemarks ?? ""} onChange={(v) => set("invoiceRemarks", v)} />
            <TextAreaField label="Terms & conditions" value={settings.invoiceTerms ?? ""} onChange={(v) => set("invoiceTerms", v)} />
            <TextAreaField label="Digital document declaration" value={settings.invoiceDeclaration ?? ""} onChange={(v) => set("invoiceDeclaration", v)} />
            <Field label="Authorised signatory name" value={settings.authorisedSignatory ?? ""} onChange={(v) => set("authorisedSignatory", v)} />
            <Field label="Signature image URL (PNG or JPEG)" value={settings.signatureUrl ?? ""} onChange={(v) => set("signatureUrl", v)} />
          </div>
        </Card>}

        {canSee("settings-receipt-pdf") && <Card title="Receipt PDF details">
          <div className="grid grid-cols-1 gap-4">
            <TextAreaField label="Terms & conditions" value={settings.receiptTerms ?? ""} onChange={(v) => set("receiptTerms", v)} />
            <TextAreaField label="Digital document declaration" value={settings.receiptDeclaration ?? ""} onChange={(v) => set("receiptDeclaration", v)} />
          </div>
        </Card>}

        {canSee("settings-numbering") && <Card title="Invoice & receipt numbering">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Invoice prefix" value={settings.invoicePrefix} onChange={(v) => set("invoicePrefix", v)} />
            <Field label="Receipt prefix" value={settings.receiptPrefix} onChange={(v) => set("receiptPrefix", v)} />
          </div>
        </Card>}

        {canEditBank && <Card title="Bank account information">
          <div className="grid grid-cols-1 gap-4">
            <Field label="Account name" value={settings.bankAccountName} onChange={(v) => set("bankAccountName", v)} />
            <div className="grid grid-cols-2 gap-4">
              <Field
                label="Account number"
                value={settings.bankAccountNumber}
                onChange={(v) => set("bankAccountNumber", v)}
              />
              <Field label="IFSC" value={settings.bankIfsc} onChange={(v) => set("bankIfsc", v)} />
            </div>
            <Field label="Bank name" value={settings.bankName} onChange={(v) => set("bankName", v)} />
            <Field label="Branch name" value={settings.bankBranch} onChange={(v) => set("bankBranch", v)} />
            <Field label="UPI VPA" value={settings.upiVpa} onChange={(v) => set("upiVpa", v)} />

            <div>
              <span className="text-sm text-zinc-600">QR code</span>
              <p className="mt-0.5 text-xs text-zinc-400">
                Upload your own UPI QR code image to use in overdue reminder emails. If left empty, a QR code is
                generated automatically from the UPI VPA above.
              </p>
              <div className="mt-2 flex items-center gap-4">
                {settings.qrCodeUrl ? (
                  <img
                    src={`${API_URL}${settings.qrCodeUrl}`}
                    alt="Uploaded QR code"
                    className="h-20 w-20 rounded-md border border-zinc-200 object-contain"
                  />
                ) : (
                  <div className="flex h-20 w-20 items-center justify-center rounded-md border border-dashed border-zinc-300 text-xs text-zinc-400">
                    None
                  </div>
                )}
                <div className="flex flex-col gap-2">
                  <label className="w-fit cursor-pointer rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50">
                    {uploadingQr ? "Uploading…" : "Upload QR image"}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      disabled={uploadingQr}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleQrUpload(file);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  {settings.qrCodeUrl && (
                    <button
                      type="button"
                      onClick={() => set("qrCodeUrl", "")}
                      className="w-fit text-xs text-red-600 hover:underline"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
              {qrError && <p className="mt-2 text-xs text-red-600">{qrError}</p>}
            </div>
          </div>
        </Card>}

        {canEditSmtp && <Card title="SMTP configuration">
          <div className="grid grid-cols-1 gap-4">
            <div className="grid grid-cols-2 gap-4">
              <Field label="SMTP host" value={settings.smtpHost} onChange={(v) => set("smtpHost", v)} />
              <Field label="SMTP port" value={settings.smtpPort} onChange={(v) => set("smtpPort", v)} />
            </div>
            <Field label="SMTP user" value={settings.smtpUser} onChange={(v) => set("smtpUser", v)} />
            <Field label="From address" value={settings.smtpFrom} onChange={(v) => set("smtpFrom", v)} />
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-zinc-500">
                SMTP password {settings.smtpPassSet ? "(set — leave blank to keep it)" : "(not set)"}
              </span>
              <input
                type="password"
                value={newSmtpPass}
                placeholder={settings.smtpPassSet ? "••••••••" : "Enter a password"}
                onChange={(e) => setNewSmtpPass(e.target.value)}
                className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700"
              />
            </label>
            {!settings.smtpPassSet && (
              <p className="text-xs text-amber-600">
                SMTP is not fully configured — emails will be logged as failed until this is set up.
              </p>
            )}
          </div>
        </Card>}

        {canSee("settings-reminders") && <Card title="Reminder schedule">
          <div className="grid grid-cols-2 gap-4">
            <Field
              label="Days before due date"
              type="number"
              value={settings.reminderDaysBeforeDue}
              onChange={(v) => set("reminderDaysBeforeDue", Number(v))}
            />
            <Field
              label="Days after due date"
              type="number"
              value={settings.reminderDaysAfterDue}
              onChange={(v) => set("reminderDaysAfterDue", Number(v))}
            />
          </div>
          <p className="mt-3 text-xs text-zinc-500">
            An unpaid invoice gets a reminder on exactly this day before the due date and on exactly this day after it, using
            the Payment Reminder email template. Enter 0 to turn a reminder off.
          </p>
        </Card>}

        <Card title="User access & security">
          {isStaff && <p className="mb-3 text-xs text-zinc-500">Only the Business Owner can change these.</p>}
          <fieldset disabled={isStaff} className="min-w-0 disabled:opacity-60">
          <label className="flex items-center gap-2 text-sm text-zinc-700">
            <input
              type="checkbox"
              checked={settings.requireMfaForAdmins}
              onChange={(e) => set("requireMfaForAdmins", e.target.checked)}
            />
            Require MFA for Super Admin users
          </label>
          </fieldset>
        </Card>
      </div>
    </div>
  );
}
