"use client";

import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { SchoolForm, type SchoolFormData } from "@/components/schools/SchoolForm";
import { BackButton } from "@/components/ui/BackButton";

export default function NewSchoolPage() {
  const router = useRouter();

  async function handleSubmit(data: SchoolFormData) {
    const school = await apiFetch<{ id: string }>("/schools", {
      method: "POST",
      body: JSON.stringify(data),
    });
    router.push(`/schools/${school.id}`);
  }

  return (
    <div className="mx-auto w-full max-w-3xl flex-1 px-6 py-8">
      <BackButton fallbackHref="/schools" />
      <h1 className="text-2xl font-semibold text-zinc-900">Add school</h1>
      <p className="mt-1 text-sm text-zinc-500">Register a new school as a CortexNow customer.</p>
      <div className="mt-6">
        <SchoolForm submitLabel="Create school" onSubmit={handleSubmit} onCancel={() => router.push("/schools")} />
      </div>
    </div>
  );
}
