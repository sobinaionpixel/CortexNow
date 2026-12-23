"use client";

export default function ForbiddenPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-50 p-6">
      <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
        <h1 className="text-2xl font-semibold text-zinc-900">403 — Unauthorized</h1>
        <p className="mt-2 text-zinc-600">You do not have permission to access any application page.</p>
      </div>
    </main>
  );
}
