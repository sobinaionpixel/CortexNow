"use client";

import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { NAV_SECTIONS } from "@/lib/nav";

const HOME = "/dashboard";
/** Pages opened from the sidebar are top level, so there is nothing to go back up from. */
const MENU_PAGES = new Set(
  NAV_SECTIONS.flatMap((section) =>
    section.items.flatMap((item) => ("children" in item ? item.children : [item]).map((page) => page.href.split("?")[0])),
  ),
);
/** The sign-in page, and the root that redirects to it, are not places to go back to. */
const NOT_A_PAGE_TO_RETURN_TO = new Set(["/", "/login"]);

/** The part of the browser's Navigation API used here. It only lists this site's own history. */
interface SiteHistory {
  currentEntry: { index: number } | null;
  entries(): { url: string | null }[];
}

/** The path of the page before this one in the app, or null if there is none. */
function previousPath() {
  const history = (window as unknown as { navigation?: SiteHistory }).navigation;
  const index = history?.currentEntry?.index ?? 0;
  const url = index > 0 ? history?.entries()[index - 1]?.url : null;
  return url ? new URL(url).pathname : null;
}

/**
 * Rendered once by AdminShell, so every sub page (any page that is not in the
 * sidebar menu) has a Back button without adding anything. It returns to the
 * previous page, or to the dashboard when the sub page was opened directly.
 */
export function BackButton() {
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
