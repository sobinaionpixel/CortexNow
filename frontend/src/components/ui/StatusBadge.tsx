const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  GENERATED: "Generated",
  CONFIRMED: "Confirmed",
  CONVERTED: "Converted",
  SUPERSEDED: "Superseded",
  ISSUED: "Issued",
  PARTIALLY_PAID: "Partially paid",
  PAID: "Paid",
  OVERDUE: "Overdue",
  CANCELLED: "Cancelled",
  SUBMITTED: "Submitted",
  UNDER_VERIFICATION: "Under verification",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  REVERSED: "Reversed",
  PENDING: "Pending",
  ACTIVE: "Active",
  SUSPENDED: "Suspended",
  CLOSED: "Closed",
};

const STATUS_TONES: Record<string, string> = {
  DRAFT: "bg-zinc-100 text-zinc-600",
  GENERATED: "bg-zinc-100 text-zinc-600",
  CONFIRMED: "bg-blue-50 text-blue-700",
  CONVERTED: "bg-blue-50 text-blue-700",
  SUPERSEDED: "bg-zinc-100 text-zinc-500",
  ISSUED: "bg-blue-50 text-blue-700",
  PARTIALLY_PAID: "bg-amber-50 text-amber-700",
  PAID: "bg-emerald-50 text-emerald-700",
  OVERDUE: "bg-red-50 text-red-700",
  CANCELLED: "bg-zinc-100 text-zinc-500",
  SUBMITTED: "bg-blue-50 text-blue-700",
  UNDER_VERIFICATION: "bg-amber-50 text-amber-700",
  APPROVED: "bg-emerald-50 text-emerald-700",
  REJECTED: "bg-red-50 text-red-700",
  REVERSED: "bg-zinc-100 text-zinc-500",
  PENDING: "bg-amber-50 text-amber-700",
  ACTIVE: "bg-emerald-50 text-emerald-700",
  SUSPENDED: "bg-amber-50 text-amber-700",
  CLOSED: "bg-zinc-100 text-zinc-500",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_TONES[status] ?? "bg-zinc-100 text-zinc-600"}`}
    >
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}
