"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Sidebar } from "./Sidebar";
import { clearSession, getStoredUser, getToken, refreshSessionUser, type AuthUser } from "@/lib/api";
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

function permissionKey(pathname: string, search = "") {
  if (pathname === "/dashboard") return "dashboard";
  if (pathname.startsWith("/engagements") || pathname.startsWith("/schools/counts")) return "subscriptions";
  if (pathname.startsWith("/schools")) return "customers";
  if (pathname.startsWith("/plans")) return "catalog";
  if (pathname.startsWith("/invoices") || pathname.startsWith("/payments") || pathname.startsWith("/receipts") || pathname.startsWith("/emails/reminders")) return "billing-payments";
  if (pathname.startsWith("/reports")) return "reports";
  if (pathname.startsWith("/settings") || pathname.startsWith("/audit") || pathname.startsWith("/emails") || pathname.startsWith("/staff") || pathname.startsWith("/change-password")) return "settings";
  return null;
}

function featureKey(pathname: string, search = "") {
  if (pathname === "/schools") return "route-all-customers";
  if (pathname === "/schools/categories") return "route-industry-segments";
  if (pathname === "/plans") return search.includes("tab=SERVICE") ? "route-services" : "route-products";
  if (pathname === "/engagements") return "route-all-subscribers";
  if (pathname === "/schools/counts") return "route-user-counts";
  if (pathname === "/schools/counts/approval") return "route-count-approvals";
  if (pathname === "/invoices") return "route-invoices";
  if (pathname === "/payments/submissions") return "route-payments";
  if (pathname === "/payments/verify") return "route-payment-verification";
  if (pathname === "/receipts") return "route-receipts";
  if (pathname === "/emails/reminders") return "route-payment-reminders";
  if (pathname === "/payment-gateways") return "route-payment-gateways";
  if (pathname === "/reports") return "route-reports";
  if (pathname === "/emails/templates") return "route-email-templates";
  if (pathname === "/emails") return "route-email-logs";
  if (pathname === "/audit") return "route-audit-logs";
  if (pathname === "/settings") return "route-settings";
  if (pathname === "/change-password") return "route-change-password";
  return null;
}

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
  const [denied, setDenied] = useState(false);
  const [sessionUser, setSessionUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    let cancelled = false;
    const initialize = async () => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    let user: AuthUser;
    try {
      user = await refreshSessionUser();
    } catch {
      clearSession();
      router.replace("/login");
      return;
    }
    setSessionUser(user);
    if (cancelled) return;
    if (window.location.pathname.startsWith("/staff") && user.role !== "BUSINESS_OWNER" && user.role !== "SUPER_ADMIN") {
      router.replace("/dashboard");
      setReady(true);
      return;
    }
    if (user && user.role !== "SUPER_ADMIN") {
      const key = permissionKey(window.location.pathname, window.location.search);
      const allowed = new Set(user.pagePermissions ?? []);
      const feature = featureKey(window.location.pathname, window.location.search);
      const pageAllowed = (!key || allowed.has(key)) && (!feature || (user.featurePermissions ?? []).includes(feature));
      if (!pageAllowed) {
        const fallback = [
          ["dashboard", "/dashboard"],
          ["customers", "/schools"],
          ["catalog", "/plans?tab=PRODUCT"],
          ["subscriptions", "/engagements"],
          ["billing-payments", "/invoices"],
          ["reports", "/reports"],
          ["settings", "/settings"],
        ].find(([permission]) => allowed.has(permission));
        setDenied(true);
        // Page on but feature off: the page's own fallback would land here again.
        router.replace(key && allowed.has(key) ? "/dashboard" : (fallback?.[1] ?? "/403"));
        setReady(true);
        return;
      }
    }
    const activate = window.setTimeout(() => setReady(true), 0);
    return () => window.clearTimeout(activate);
    };
    initialize();
    return () => { cancelled = true; };
  }, [router]);

  function signOut() {
    clearSession();
    router.push("/login");
  }

  if (!ready) {
    return <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Loading…</div>;
  }

  if (denied) {
    return <div className="flex min-h-screen items-center justify-center bg-zinc-50 p-6 text-center"><div><h1 className="text-2xl font-semibold text-zinc-900">Access denied</h1><p className="mt-2 text-sm text-zinc-600">This page or feature has not been assigned to your account.</p></div></div>;
  }

  return (
    <div className="flex h-screen flex-1 overflow-hidden bg-zinc-50">
      <Toaster />
      <div className="h-full print:hidden">
        <Sidebar user={sessionUser} />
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

