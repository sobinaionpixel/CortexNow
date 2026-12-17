"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { NAV_SECTIONS, type NavGroup, type NavItem } from "@/lib/nav";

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

function NavLink({ item, pathname, search, dotted }: { item: NavItem; pathname: string; search: string; dotted?: boolean }) {
  const active = isActiveHref(item.href, pathname, search);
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
  const containsPage = group.children.some((child) => {
    const [path] = child.href.split("?");
    return isActiveHref(child.href, pathname, search) || (pathname.startsWith(`${path}/`) && !child.href.includes("?"));
  });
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

export function Sidebar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.toString() ? `?${searchParams.toString()}` : "";

  return (
    <aside className="hidden h-full w-72 shrink-0 flex-col border-r border-zinc-200 bg-white lg:flex">
      <div className="flex items-center gap-2.5 px-5 py-5">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
          C
        </span>
        <div>
          <p className="text-sm font-semibold tracking-wide text-zinc-900">CortexNow</p>
          <p className="text-xs text-zinc-400">Super Admin Panel</p>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-6">
        {NAV_SECTIONS.map((section) => (
          <div key={section.title} className="mb-5">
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
