"use client";

import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";

export function BackButton({ fallbackHref }: { fallbackHref?: string }) {
  const router = useRouter();

  return (
    <button
      onClick={() => {
        if (fallbackHref && window.history.length <= 2) {
          router.push(fallbackHref);
        } else {
          router.back();
        }
      }}
      className="mb-3 flex items-center gap-1.5 text-sm font-medium text-zinc-500 hover:text-zinc-900 print:hidden"
    >
      <ArrowLeft className="h-4 w-4" />
      Back
    </button>
  );
}
