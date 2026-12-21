"use client";

import { useState, type FormEvent } from "react";

export const SALUTATIONS = ["Mr.", "Mrs.", "Ms.", "Dr.", "Prof."];

export interface ContactFormData {
  salutation: string;
  firstName: string;
  middleName: string;
  lastName: string;
  name: string;
  email: string;
  phone: string;
  designation: string;
  isPrimary: boolean;
  receivesInvoices: boolean;
  receivesReceipts: boolean;
}

export function composeContactName(contact: Pick<ContactFormData, "salutation" | "firstName" | "middleName" | "lastName">) {
  return [contact.salutation, contact.firstName, contact.middleName, contact.lastName]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");
}

export interface CategoryOption {
  id: string;
  name: string;
}

export interface SchoolFormData {
  code: string;
  name: string;
  legalName: string;
  customerCategoryId: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  stateCode: string;
  postalCode: string;
  gstin: string;
  pan: string;
  cortexReference: string;
  notes: string;
  contacts: ContactFormData[];
}

export const EMPTY_CONTACT: ContactFormData = {
  salutation: "",
  firstName: "",
  middleName: "",
  lastName: "",
  name: "",
  email: "",
  phone: "",
  designation: "",
  isPrimary: false,
  receivesInvoices: true,
  receivesReceipts: true,
};

export const EMPTY_SCHOOL: SchoolFormData = {
  code: "",
  name: "",
  legalName: "",
  customerCategoryId: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  state: "",
  stateCode: "",
  postalCode: "",
  gstin: "",
  pan: "",
  cortexReference: "",
  notes: "",
  contacts: [{ ...EMPTY_CONTACT, isPrimary: true }],
};

export function SchoolForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  categories = [],
}: {
  initial?: SchoolFormData;
  submitLabel: string;
  onSubmit: (data: SchoolFormData) => Promise<void>;
  onCancel?: () => void;
  categories?: CategoryOption[];
}) {
  const [form, setForm] = useState<SchoolFormData>(initial ?? EMPTY_SCHOOL);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedCategoryName = categories.find((c) => c.id === form.customerCategoryId)?.name;
  const noun = selectedCategoryName && selectedCategoryName !== "Education" ? "Customer" : "School";

  function setField<K extends keyof SchoolFormData>(key: K, value: SchoolFormData[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function setContact(index: number, patch: Partial<ContactFormData>) {
    setForm((f) => ({
      ...f,
      contacts: f.contacts.map((c, i) => {
        if (i !== index) return c;
        const next = { ...c, ...patch };
        return { ...next, name: composeContactName(next) };
      }),
    }));
  }

  function setPrimary(index: number) {
    setForm((f) => ({
      ...f,
      contacts: f.contacts.map((c, i) => ({ ...c, isPrimary: i === index })),
    }));
  }

  function addContact() {
    setForm((f) => ({ ...f, contacts: [...f.contacts, { ...EMPTY_CONTACT }] }));
  }

  function removeContact(index: number) {
    setForm((f) => ({ ...f, contacts: f.contacts.filter((_, i) => i !== index) }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!form.customerCategoryId) {
      setError("Choose a customer type.");
      return;
    }
    if (!form.code.trim() || !form.name.trim()) {
      setError(`${noun} code and name are required.`);
      return;
    }
    if (form.contacts.length === 0 || form.contacts.some((c) => !c.firstName.trim() || !c.lastName.trim() || !c.email.trim())) {
      setError("Each contact needs a first name, last name and email.");
      return;
    }
    if (form.contacts.some((c) => c.phone && c.phone.length !== 10)) {
      setError("Phone number must be exactly 10 digits.");
      return;
    }

    setSaving(true);
    try {
      await onSubmit(form);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not save the ${noun.toLowerCase()}.`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && <p className="rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">{error}</p>}

      <section className="rounded-xl border border-zinc-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-zinc-700">Customer type</h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="text-zinc-600">
              Customer type<span className="text-red-500"> *</span>
            </span>
            <select
              value={form.customerCategoryId}
              onChange={(e) => setField("customerCategoryId", e.target.value)}
              className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
            >
              <option value="">Select a customer type…</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section className="rounded-xl border border-zinc-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-zinc-700">{noun} details</h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={`${noun} code`} value={form.code} onChange={(v) => setField("code", v)} required />
          <Field label={`${noun} name`} value={form.name} onChange={(v) => setField("name", v)} required />
          <Field label="Legal name" value={form.legalName} onChange={(v) => setField("legalName", v)} />
          <Field
            label="Bank / payment reference"
            value={form.cortexReference}
            onChange={(v) => setField("cortexReference", v)}
          />
        </div>
      </section>

      <section className="rounded-xl border border-zinc-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-zinc-700">Address</h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Address line 1" value={form.addressLine1} onChange={(v) => setField("addressLine1", v)} />
          <Field label="Address line 2" value={form.addressLine2} onChange={(v) => setField("addressLine2", v)} />
          <Field label="City" value={form.city} onChange={(v) => setField("city", v)} />
          <Field label="State" value={form.state} onChange={(v) => setField("state", v)} />
          <Field label="State code" value={form.stateCode} onChange={(v) => setField("stateCode", v)} />
          <Field label="Postal code" value={form.postalCode} onChange={(v) => setField("postalCode", v)} />
        </div>
      </section>

      <section className="rounded-xl border border-zinc-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-zinc-700">GST & tax details</h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="GSTIN" value={form.gstin} onChange={(v) => setField("gstin", v)} maxLength={15} />
          <Field label="PAN" value={form.pan} onChange={(v) => setField("pan", v)} maxLength={10} />
        </div>
      </section>

      <section className="rounded-xl border border-zinc-200 bg-white p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-zinc-700">Contacts</h2>
          <button type="button" onClick={addContact} className="text-sm font-medium text-zinc-700 hover:underline">
            + Add contact
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {form.contacts.map((contact, index) => (
            <div key={index} className="rounded-lg border border-zinc-200 p-4">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-sm text-zinc-600">
                  <input
                    type="radio"
                    name="primary-contact"
                    checked={contact.isPrimary}
                    onChange={() => setPrimary(index)}
                  />
                  Primary / billing contact
                </label>
                {form.contacts.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeContact(index)}
                    className="text-xs text-red-600 hover:underline"
                  >
                    Remove
                  </button>
                )}
              </div>
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="text-zinc-600">Salutation</span>
                  <select
                    value={contact.salutation}
                    onChange={(e) => setContact(index, { salutation: e.target.value })}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm focus:border-zinc-500 focus:outline-none"
                  >
                    <option value="">—</option>
                    {SALUTATIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
                <Field
                  label="First name"
                  value={contact.firstName}
                  onChange={(v) => setContact(index, { firstName: v })}
                  required
                />
                <Field
                  label="Middle name"
                  value={contact.middleName}
                  onChange={(v) => setContact(index, { middleName: v })}
                />
                <Field
                  label="Last name"
                  value={contact.lastName}
                  onChange={(v) => setContact(index, { lastName: v })}
                  required
                />
                <Field
                  label="Email"
                  value={contact.email}
                  onChange={(v) => setContact(index, { email: v })}
                  required
                />
                <Field
                  label="Phone"
                  value={contact.phone}
                  onChange={(v) => setContact(index, { phone: v.replace(/\D/g, "").slice(0, 10) })}
                  maxLength={10}
                  inputMode="numeric"
                />
                <Field
                  label="Designation"
                  value={contact.designation}
                  onChange={(v) => setContact(index, { designation: v })}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-zinc-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-zinc-700">Notes</h2>
        <textarea
          value={form.notes}
          onChange={(e) => setField("notes", e.target.value)}
          rows={3}
          className="mt-3 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none"
        />
      </section>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={saving}
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
        >
          {saving ? "Saving…" : submitLabel}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-zinc-300 px-4 py-2 text-sm text-zinc-700 hover:bg-zinc-100"
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

function Field({
  label,
  value,
  onChange,
  required,
  maxLength,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  maxLength?: number;
  inputMode?: "numeric" | "text" | "email" | "tel";
}) {
  return (
    <label className="block text-sm">
      <span className="text-zinc-600">
        {label}
        {required && <span className="text-red-500"> *</span>}
      </span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={maxLength}
        inputMode={inputMode}
        className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none"
      />
    </label>
  );
}
