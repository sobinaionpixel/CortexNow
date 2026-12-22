"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Sidebar } from "./Sidebar";
import { clearSession, getToken } from "@/lib/api";
import { NAV_SECTIONS } from "@/lib/nav";
import { Toaster } from "@/components/ui/Toast";

const HOME = "/dashboard";
const MENU_PAGES = new Set([
  ...NAV_SECTIONS.flatMap((section) =>
    section.items.flatMap((item) => ("children" in item ? item.children : [item]).map((page) => page.href.split("?")[0])),
  ),
  "/invoices/final",
  "/invoices/proforma/new",
]);
const NOT_A_PAGE_TO_RETURN_TO = new Set(["/", "/login"]);

interface SiteHistory {
  currentEntry: { index: number } | null;
  entries(): { url: string | null }[];
}

function previousPath() {
  const history = (window as unknown as { navigation?: SiteHistory }).navigation;
  const index = history?.currentEntry?.index ?? 0;
  const url = index > 0 ? history?.entries()[index - 1]?.url : null;
  return url ? new URL(url).pathname : null;
}

function BackButton() {
  const router = useRouter();
  const pathname = usePathname();

  if (MENU_PAGES.has(pathname)) return null;

  return (
    <div className="px-6 pt-4 print:hidden">
      <button
        type="button"
        onClick={() => {
          const previous = previousPath();
          if (previous && !NOT_A_PAGE_TO_RETURN_TO.has(previous)) {
            router.back();
          } else {
            router.push(HOME);
          }
        }}
        className="group inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white py-1.5 pl-3 pr-4 text-sm font-medium text-zinc-600 shadow-sm transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
      >
        <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
        Back
      </button>
    </div>
  );
}

export function AdminShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  // localStorage is unavailable during SSR. Keep the first server and client
  // render identical, then authenticate after hydration.
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    const activate = window.setTimeout(() => setReady(true), 0);
    return () => window.clearTimeout(activate);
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
      <Toaster />
      <div className="h-full print:hidden">
        <Sidebar />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center justify-end border-b border-zinc-200 bg-white px-6 py-3 print:hidden">
          <div className="flex items-center gap-4">
            <button
              onClick={signOut}
              className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-100"
            >
              Sign out
            </button>
          </div>
        </header>
        <main className="min-w-0 flex-1 overflow-y-auto">
          <BackButton />
          {children}
        </main>
      </div>
    </div>
  );
}

