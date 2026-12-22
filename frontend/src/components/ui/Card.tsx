import type { ReactNode } from "react";

export function Card({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 max-w-full rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-zinc-700">{title}</h2>
        {action}
      </div>
      <div className="mt-3 min-w-0 max-w-full">{children}</div>
    </div>
  );
}
