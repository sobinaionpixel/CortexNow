"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Sidebar } from "./Sidebar";
import { BackButton } from "@/components/ui/BackButton";
import { clearSession, getStoredUser, getToken, type AuthUser } from "@/lib/api";

export function AdminShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    setUser(getStoredUser());
    setReady(true);
  }, [router]);

  function signOut() {
    clearSession();
    router.push("/login");
  }

  if (!ready) {
    return <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Loading…</div>;
  }

  return (
    <div className="flex h-screen flex-1 overflow-hidden bg-zinc-50">
      <div className="h-full print:hidden">
        <Sidebar />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center justify-between border-b border-zinc-200 bg-white px-6 py-3 print:hidden">
          <div className="flex items-center gap-4">
            <BackButton />
            <span className="text-sm text-zinc-500">Super Admin</span>
          </div>
          <div className="flex items-center gap-4">
            {user && <span className="text-sm text-zinc-700">{user.name}</span>}
            <button
              onClick={signOut}
              className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-100"
            >
              Sign out
            </button>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}
