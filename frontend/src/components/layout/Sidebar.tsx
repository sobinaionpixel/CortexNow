"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { NAV_SECTIONS, type NavGroup, type NavItem } from "@/lib/nav";
import { getStoredUser } from "@/lib/api";

/** A point the same width as an icon, so labels line up across sections. */
function Dot({ active }: { active: boolean }) {
  return (
    <span aria-hidden className="flex h-4 w-4 shrink-0 items-center justify-center">
      <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-indigo-600" : "bg-zinc-400"}`} />
    </span>
  );
}

function isActiveHref(href: string, pathname: string, search: string) {
  const [path, query] = href.split("?");
  if (pathname !== path) return false;
  if (!query) return !search || !search.includes("group=");
  return search === `?${query}` || search.startsWith(`?${query}&`);
}

const NAV_PATHS = new Set(
  NAV_SECTIONS.flatMap((section) =>
    section.items.flatMap((item) => ("children" in item ? item.children : [item]).map((page) => page.href.split("?")[0])),
  ),
);

function isChildActive(child: NavItem, pathname: string, search: string) {
  const [path] = child.href.split("?");
  if (isActiveHref(child.href, pathname, search)) return true;
  if (child.matchPath && (pathname === child.matchPath || pathname.startsWith(`${child.matchPath}/`))) return true;
  if (child.href.includes("?") || !pathname.startsWith(`${path}/`)) return false;
  const firstSegment = pathname.slice(path.length + 1).split("/")[0];
  return !NAV_PATHS.has(`${path}/${firstSegment}`);
}

function NavLink({ item, pathname, search, dotted }: { item: NavItem; pathname: string; search: string; dotted?: boolean }) {
  const active = (item.matchPath && (pathname === item.matchPath || pathname.startsWith(`${item.matchPath}/`)))
    || isActiveHref(item.href, pathname, search);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      className={`flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors ${
        active ? "bg-indigo-50 text-indigo-700" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
      }`}
    >
      {dotted ? (
        <Dot active={active} />
      ) : (
        <Icon className={`h-4 w-4 shrink-0 ${active ? "text-indigo-600" : "text-zinc-400"}`} />
      )}
      <span className="truncate">{item.label}</span>
    </Link>
  );
}

function NavGroupItem({ group, pathname, search }: { group: NavGroup; pathname: string; search: string }) {
  const containsPage = group.matchPath
    ? pathname === group.matchPath || pathname.startsWith(`${group.matchPath}/`)
    : group.children.some((child) => isChildActive(child, pathname, search));
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? containsPage;
  const Icon = group.icon;

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setToggled(!open)}
        className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
      >
        <Icon className={`h-4 w-4 shrink-0 ${containsPage ? "text-indigo-600" : "text-zinc-400"}`} />
        <span className="truncate">{group.label}</span>
        <ChevronDown
          className={`ml-auto h-4 w-4 shrink-0 text-zinc-400 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <ul className="mt-0.5 space-y-0.5 pl-5">
          {group.children.map((child) => (
            <li key={child.href}>
              <NavLink item={child} pathname={pathname} search={search} dotted />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function Sidebar({ user: sessionUser }: { user?: ReturnType<typeof getStoredUser> }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.toString() ? `?${searchParams.toString()}` : "";
  const user = sessionUser ?? getStoredUser();
  const allowedPages = user?.role === "SUPER_ADMIN" ? null : new Set(user?.pagePermissions ?? []);
  const allowedFeatures = user?.role === "SUPER_ADMIN" ? null : new Set(user?.featurePermissions ?? []);

  const featureKeyForHref = (href: string) => {
    const path = href.split("?")[0];
    if (path === "/schools") return "route-all-customers";
    if (path === "/schools/categories") return "route-industry-segments";
    if (path === "/plans") return href.includes("tab=SERVICE") ? "route-services" : "route-products";
    if (path === "/engagements") return "route-all-subscribers";
    if (path === "/schools/counts") return "route-user-counts";
    if (path === "/schools/counts/approval") return "route-count-approvals";
    if (path === "/invoices") return "route-invoices";
    if (path === "/payments/submissions") return "route-payments";
    if (path === "/payments/verify") return "route-payment-verification";
    if (path === "/receipts") return "route-receipts";
    if (path === "/emails/reminders") return "route-payment-reminders";
    if (path === "/payment-gateways") return "route-payment-gateways";
    if (path === "/reports") return "route-reports";
    if (path === "/emails/templates") return "route-email-templates";
    if (path === "/emails") return "route-email-logs";
    if (path === "/audit") return "route-audit-logs";
    if (path === "/settings") return "route-settings";
    if (path === "/change-password") return "route-change-password";
    return null;
  };

  const pageKeyForPath = (href: string) => {
    const [path, query] = href.split("?");
    if (path === "/dashboard") return "dashboard";
    if (path.startsWith("/engagements") || path.startsWith("/schools/counts")) return "subscriptions";
    if (path.startsWith("/schools")) return "customers";
    if (path.startsWith("/plans")) return query === "tab=SERVICE" ? "services" : "products";
    if (path.startsWith("/invoices") || path.startsWith("/payments") || path.startsWith("/receipts") || path.startsWith("/emails/reminders") || path.startsWith("/payment-gateways")) return "billing-payments";
    if (path.startsWith("/reports")) return "reports";
    if (path.startsWith("/settings") || path.startsWith("/audit") || path.startsWith("/emails") || path.startsWith("/change-password") || path.startsWith("/staff")) return "settings";
    return null;
  };

  const groupPageKey = (label: string) => ({
    Customers: "customers",
    Catalog: "catalog",
    Subscriptions: "subscriptions",
    "Billing & Payments": "billing-payments",
    Administration: "settings",
  } as Record<string, string>)[label] ?? null;

  const visibleSections = useMemo(() => {
    if (!allowedPages) return NAV_SECTIONS;
    return NAV_SECTIONS.map((section) => ({
      ...section,
      items: section.items.filter((item) => {
        const pages = "children" in item ? item.children : [item];
        const parentKey = "children" in item ? groupPageKey(item.label) : null;
        if (item.label === "User Permissions" && user?.role === "STAFF") return false;
        if (parentKey && allowedPages.has(parentKey)) return true;
        return pages.some((page) => {
          const key = pageKeyForPath(page.href);
          const feature = featureKeyForHref(page.href);
          return key !== null && (allowedPages.has(key) || ((key === "products" || key === "services") && allowedPages.has("catalog"))) && (!allowedFeatures || !feature || allowedFeatures.has(feature));
        });
      }).map((item) => "children" in item
        ? { ...item, children: item.children.filter((page) => {
          const key = pageKeyForPath(page.href) ?? "";
          const feature = featureKeyForHref(page.href);
          return !(page.href === "/staff" && user?.role === "STAFF") && (allowedPages.has(key) || ((key === "products" || key === "services") && allowedPages.has("catalog"))) && (!allowedFeatures || !feature || allowedFeatures.has(feature));
        }) }
        : item),
    })).map((section) => ({ ...section, items: section.items.filter((item) => !("children" in item) || item.children.length > 0) }))
      .filter((section) => section.items.length > 0);
  }, [user?.role, user?.pagePermissions, user?.featurePermissions]);

  return (
    <aside className="hidden h-full w-72 shrink-0 flex-col border-r border-zinc-200 bg-white lg:flex">
      <div className="flex items-center gap-2.5 px-5 py-5">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
          C
        </span>
        <div>
          <p className="text-sm font-semibold tracking-wide text-zinc-900">CortexNow</p>
          <p className="text-xs text-zinc-400">{user?.role === "SUPER_ADMIN" ? "Super Admin Panel" : "Tenant Admin Panel"}</p>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-6">
        {visibleSections.map((section) => (
          <div key={section.items.map((item) => item.label).join("-")} className="mb-5">
            {section.dividerBefore && <div className="mx-2 my-4 border-t border-zinc-200" />}
            <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              {section.title}
            </p>
            <ul className="space-y-0.5">
              {section.items.map((item) => (
                <li key={item.label}>
                  {"children" in item ? (
                    <NavGroupItem group={item} pathname={pathname} search={search} />
                  ) : (
                    <NavLink item={item} pathname={pathname} search={search} />
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  );
}
