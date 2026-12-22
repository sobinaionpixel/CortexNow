import type { LucideIcon } from "lucide-react";
import Link from "next/link";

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
  href,
}: {
  label: string;
  value: string;
  tone?: "default" | "ok" | "warn";
  icon?: LucideIcon;
  href?: string;
}) {
  const styles = TONE_STYLES[tone];
  const content = (
    <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm transition-all duration-200 hover:-translate-y-1 hover:border-zinc-300 hover:shadow-md active:translate-y-0 active:scale-[0.99]">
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
  return href ? <Link href={href} className="block rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">{content}</Link> : content;
}
