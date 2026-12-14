"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DataTable } from "@/components/ui/DataTable";

interface SchoolListItem {
  id: string;
  code: string;
  name: string;
  status: string;
  city: string | null;
  state: string | null;
  primaryContact: { name: string; email: string; phone: string | null } | null;
  activeSubscription: { planName: string; studentCount: number; ratePerStudent: number } | null;
  outstandingBalance: number;
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

export default function SchoolsPage() {
  const router = useRouter();
  const [schools, setSchools] = useState<SchoolListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<SchoolListItem[]>("/schools")
      .then(setSchools)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load schools.");
      });
  }, [router]);

  return (
    <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-zinc-900">Schools</h1>
          <p className="mt-1 text-sm text-zinc-500">Every school registered as a CortexNow customer.</p>
        </div>
        <Link
          href="/schools/new"
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800"
        >
          + Add school
        </Link>
      </header>

      {error && <p className="mt-6 text-sm text-red-600">{error}</p>}

      <div className="mt-6">
        <Card title={schools ? `${schools.length} schools` : "Schools"}>
          {schools === null ? (
            <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
          ) : (
            <DataTable
              rows={schools}
              rowKey={(row) => row.id}
              empty="No schools yet. Add the first one to get started."
              columns={[
                {
                  label: "School",
                  render: (r) => (
                    <Link href={`/schools/${r.id}`} className="font-medium text-zinc-900 hover:underline">
                      {r.name}
                    </Link>
                  ),
                },
                { label: "Code", render: (r) => r.code },
                { label: "Status", render: (r) => <StatusBadge status={r.status} /> },
                { label: "Location", render: (r) => [r.city, r.state].filter(Boolean).join(", ") || "—" },
                {
                  label: "Primary contact",
                  render: (r) => (r.primaryContact ? `${r.primaryContact.name} · ${r.primaryContact.email}` : "—"),
                },
                {
                  label: "Subscription",
                  render: (r) =>
                    r.activeSubscription
                      ? `${r.activeSubscription.planName} · ${r.activeSubscription.studentCount} students`
                      : "—",
                },
                {
                  label: "Outstanding",
                  render: (r) => formatCurrency(r.outstandingBalance),
                  align: "right",
                },
              ]}
            />
          )}
        </Card>
      </div>
    </div>
  );
}
