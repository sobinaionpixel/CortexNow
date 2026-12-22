"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, Mail } from "lucide-react";
import { ApiError, requestPasswordReset } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const [error, setError] = useState<string | null>(null);
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    try { await requestPasswordReset(email); setSubmitted(true); } catch (err) { setError(err instanceof ApiError ? err.message : "Could not send reset instructions."); }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f7f4ee] px-5 py-10">
      <section className="w-full max-w-md rounded-3xl bg-white p-8 shadow-[0_20px_60px_rgba(15,43,61,0.12)] sm:p-10">
        <div className="text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#083652] text-3xl text-white ring-4 ring-[#e5c477]">C</span>
          <h1 className="mt-5 text-3xl font-semibold text-[#092d48]">Forgot password?</h1>
          <p className="mt-2 text-sm leading-6 text-zinc-500">Enter your admin email and we’ll help you reset your password.</p>
        </div>

        {submitted ? (
          <div className="mt-8 rounded-2xl bg-[#eef8f5] p-4 text-center text-sm leading-6 text-[#176b5b]">
            If an account exists for this email, password reset instructions will be sent shortly.
          </div>
        ) : (
          <form onSubmit={onSubmit} className="mt-8">
            <label className="block text-sm font-medium text-zinc-700" htmlFor="email">Email</label>
            <div className="relative mt-1">
              <Mail className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#557184]" />
              <input id="email" type="email" required autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} className="w-full rounded-full border border-zinc-300 py-3 pl-12 pr-4 text-sm outline-none focus:border-[#16788e]" placeholder="admin@cortexnow.local" />
            </div>
            {error && <p className="mt-4 text-sm text-red-600">{error}</p>}<button type="submit" className="mt-6 w-full rounded-full bg-[#0b6680] px-4 py-3 text-sm font-semibold text-white hover:bg-[#084e65]">Send reset link</button>
          </form>
        )}

        <Link href="/login" className="mt-7 flex items-center justify-center gap-2 text-sm font-medium text-[#0b6680] hover:underline"><ArrowLeft className="h-4 w-4" />Back to sign in</Link>
        <p className="mt-8 text-center text-xs text-zinc-400">Powered by CortexNow · © 2026 CortexNow</p>
      </section>
    </main>
  );
}
