import type { LucideIcon } from "lucide-react";

const TONE_STYLES = {
  default: { value: "text-zinc-900", icon: "bg-zinc-100 text-zinc-600" },
  ok: { value: "text-emerald-600", icon: "bg-emerald-50 text-emerald-600" },
  warn: { value: "text-amber-600", icon: "bg-amber-50 text-amber-600" },
} as const;

export function KpiCard({
  label,
  value,
  tone = "default",
  icon: Icon,
}: {
  label: string;
  value: string;
  tone?: "default" | "ok" | "warn";
  icon?: LucideIcon;
}) {
  const styles = TONE_STYLES[tone];
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between">
        <p className="text-sm text-zinc-500">{label}</p>
        {Icon && (
          <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${styles.icon}`}>
            <Icon className="h-4 w-4" />
          </span>
        )}
      </div>
      <p className={`mt-2 text-2xl font-semibold ${styles.value}`}>{value}</p>
    </div>
  );
}
