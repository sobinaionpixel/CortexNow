"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ApiError, changePassword } from "@/lib/api";

export default function ChangePasswordPage() {
  const router = useRouter();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault(); setError(null); setMessage(null);
    if (next.length < 8) return setError("New password must be at least 8 characters.");
    if (next !== confirm) return setError("New passwords do not match.");
    try { await changePassword(current, next); setMessage("Password changed successfully."); setCurrent(""); setNext(""); setConfirm(""); }
    catch (err) { setError(err instanceof ApiError ? err.message : "Could not change password."); }
  }
  return <div className="mx-auto max-w-lg px-6 py-10"><h1 className="text-2xl font-semibold">Change password</h1><p className="mt-1 text-sm text-zinc-500">Update your sign-in password.</p><form onSubmit={submit} className="mt-6 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm space-y-4"><label className="block text-sm">Current password<input required type="password" value={current} onChange={e => setCurrent(e.target.value)} className="mt-1 w-full rounded-md border px-3 py-2" /></label><label className="block text-sm">New password<input required type="password" value={next} onChange={e => setNext(e.target.value)} className="mt-1 w-full rounded-md border px-3 py-2" /></label><label className="block text-sm">Confirm new password<input required type="password" value={confirm} onChange={e => setConfirm(e.target.value)} className="mt-1 w-full rounded-md border px-3 py-2" /></label>{error && <p className="text-sm text-red-600">{error}</p>}{message && <p className="text-sm text-green-600">{message}</p>}<button className="rounded-md bg-zinc-900 px-4 py-2 text-sm text-white">Change password</button></form></div>;
}
