"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { NAV_SECTIONS } from "@/lib/nav";

export function PublicShell({
  children,
  activeHref,
}: {
  children: ReactNode;
  activeHref?: string;
}) {
  return (
    <div className="flex h-screen flex-1 overflow-hidden bg-zinc-50">
      {/* Sidebar */}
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
                {section.items.map((item) => {
                  if ("children" in item) {
                    return item.children.map((child) => {
                      const active = child.href === activeHref;
                      const Icon = child.icon;
                      return (
                        <li key={child.href}>
                          <Link
                            href={child.href}
                            className={`flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors ${
                              active
                                ? "bg-indigo-50 text-indigo-700"
                                : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                            }`}
                          >
                            <Icon
                              className={`h-4 w-4 shrink-0 ${active ? "text-indigo-600" : "text-zinc-400"}`}
                            />
                            <span className="truncate">{child.label}</span>
                          </Link>
                        </li>
                      );
                    });
                  }
                  const active = item.href === activeHref;
                  const Icon = item.icon;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        className={`flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors ${
                          active
                            ? "bg-indigo-50 text-indigo-700"
                            : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                        }`}
                      >
                        <Icon
                          className={`h-4 w-4 shrink-0 ${active ? "text-indigo-600" : "text-zinc-400"}`}
                        />
                        <span className="truncate">{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
      </aside>

      {/* Main content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center justify-between border-b border-zinc-200 bg-white px-6 py-3">
          <div className="flex items-center gap-3">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white lg:hidden">
              C
            </span>
            <span className="text-sm font-semibold text-zinc-700">Invoice Payment</span>
          </div>
          <span className="text-xs text-zinc-400">Powered by CortexNow</span>
        </header>
        <main className="flex-1 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}
