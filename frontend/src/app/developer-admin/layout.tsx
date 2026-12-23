import type { ReactNode } from "react";
import Link from "next/link";
import {
  LayoutDashboard,
  Building2,
  Package,
  Settings,
  LogOut,
  UserPlus,
} from "lucide-react";

export default function DeveloperAdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-sky-50 text-slate-900">
      <aside className="fixed inset-y-0 left-0 w-64 bg-sky-400 p-5">
        <h1 className="text-xl font-bold">Developer Admin</h1>
        <p className="text-sm opacity-70">Multi-Tenant System</p>

        <nav className="mt-8 space-y-2 text-sm">
          <Link className="flex items-center gap-3 rounded px-2 py-2 hover:bg-sky-300" href="/developer-admin/dashboard">
            <LayoutDashboard className="h-4 w-4" /> Dashboard
          </Link>
          <Link className="flex items-center gap-3 rounded px-2 py-2 hover:bg-sky-300" href="/developer-admin/tenants">
            <Building2 className="h-4 w-4" /> Tenants
          </Link>
          <Link className="flex items-center gap-3 rounded px-2 py-2 hover:bg-sky-300" href="/developer-admin/admin-registration">
            <UserPlus className="h-4 w-4" /> Admin Registration
          </Link>
          <Link className="flex items-center gap-3 rounded px-2 py-2 hover:bg-sky-300" href="/developer-admin/plans">
            <Package className="h-4 w-4" /> Plans &amp; Features
          </Link>
          <Link className="flex items-center gap-3 rounded px-2 py-2 hover:bg-sky-300" href="/developer-admin/settings">
            <Settings className="h-4 w-4" /> Settings
          </Link>
        </nav>

        <Link className="absolute bottom-8 flex items-center gap-3 rounded px-2 py-2 hover:bg-sky-300" href="/login">
          <LogOut className="h-4 w-4" /> Sign out
        </Link>
      </aside>

      <main className="ml-64 min-h-screen p-8">{children}</main>
    </div>
  );
}
