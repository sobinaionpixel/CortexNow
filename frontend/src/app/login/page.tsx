"use client";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, LockKeyhole, Mail, ArrowRight } from "lucide-react";
import { getToken, login, ApiError } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter(); const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [showPassword, setShowPassword] = useState(false); const [error, setError] = useState<string | null>(null); const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (getToken()) router.replace("/dashboard");
  }, [router]);
  async function onSubmit(e: FormEvent) { e.preventDefault(); setError(null); setLoading(true); try { await login(email, password); router.replace("/dashboard"); } catch (err) { setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again."); } finally { setLoading(false); } }
  return <div className="flex min-h-screen items-center justify-center bg-[#f7f4ee] px-5 py-10">
    <section className="flex w-full items-center justify-center"><form onSubmit={onSubmit} className="w-full max-w-md rounded-3xl bg-white p-8 shadow-[0_20px_60px_rgba(15,43,61,0.12)] sm:p-10"><div className="mb-8 text-center"><span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#083652] text-3xl text-white ring-4 ring-[#e5c477]">C</span><h1 className="mt-5 text-3xl font-semibold text-[#092d48]">Welcome back</h1><p className="mt-2 text-sm text-zinc-500">Sign in to your Super Admin account</p></div>
      <label className="block text-sm font-medium text-zinc-700" htmlFor="email">Email</label><div className="relative mt-1"><Mail className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#557184]" /><input id="email" type="email" required autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} className="w-full rounded-full border border-zinc-300 py-3 pl-12 pr-4 text-sm outline-none focus:border-[#16788e]" /></div>
      <label className="mt-5 block text-sm font-medium text-zinc-700" htmlFor="password">Password</label><div className="relative mt-1"><LockKeyhole className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#557184]" /><input id="password" type={showPassword ? "text" : "password"} required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} className="w-full rounded-full border border-zinc-300 py-3 pl-12 pr-12 text-sm outline-none focus:border-[#16788e]" /><button type="button" onClick={() => setShowPassword(v => !v)} className="absolute right-4 top-1/2 -translate-y-1/2 text-zinc-500">{showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}</button></div><div className="mt-2 text-right"><a href="/forgot-password" className="text-sm font-medium text-[#0b6680] hover:underline">Forgot password?</a></div>
      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}<button type="submit" disabled={loading} className="mt-6 flex w-full items-center justify-center gap-2 rounded-full bg-[#0b6680] px-4 py-3 text-sm font-semibold text-white hover:bg-[#084e65] disabled:opacity-60">{loading ? "Signing in..." : <>Sign in <ArrowRight className="h-4 w-4" /></>}</button><p className="mt-8 text-center text-xs text-zinc-400">Powered by CortexNow · © 2026 CortexNow</p>
    </form></section></div>;
}
