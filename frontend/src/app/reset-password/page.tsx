"use client";
import { Suspense, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ApiError, resetPassword } from "@/lib/api";

export default function ResetPasswordPage() {
  return <Suspense fallback={null}><ResetPasswordForm /></Suspense>;
}

function ResetPasswordForm() {
  const router = useRouter(); const params = useSearchParams(); const token = params.get("token") ?? "";
  const [password, setPassword] = useState(""); const [confirm, setConfirm] = useState(""); const [error, setError] = useState<string | null>(null); const [done, setDone] = useState(false);
  async function submit(e: FormEvent) { e.preventDefault(); setError(null); if (password.length < 8 || password !== confirm) { setError(password.length < 8 ? "Password must be at least 8 characters." : "Passwords do not match."); return; } try { await resetPassword(token, password); setDone(true); setTimeout(() => router.replace("/login"), 800); } catch (err) { setError(err instanceof ApiError ? err.message : "Could not reset password."); } }
  return <main className="flex min-h-screen items-center justify-center bg-[#f7f4ee] px-5 py-10"><section className="w-full max-w-md rounded-3xl bg-white p-8 shadow-xl sm:p-10"><h1 className="text-center text-3xl font-semibold text-[#092d48]">Reset password</h1>{done ? <p className="mt-8 text-center text-sm text-green-700">Password changed. Redirecting to sign in…</p> : <form onSubmit={submit} className="mt-8 space-y-5"><label className="block text-sm">New password<input required minLength={8} type="password" value={password} onChange={e => setPassword(e.target.value)} className="mt-1 w-full rounded-full border px-4 py-3" /></label><label className="block text-sm">Confirm password<input required minLength={8} type="password" value={confirm} onChange={e => setConfirm(e.target.value)} className="mt-1 w-full rounded-full border px-4 py-3" /></label>{error && <p className="text-sm text-red-600">{error}</p>}<button className="w-full rounded-full bg-[#0b6680] px-4 py-3 font-semibold text-white">Update password</button></form>}<Link href="/login" className="mt-7 block text-center text-sm text-[#0b6680]">Back to sign in</Link></section></main>;
}
