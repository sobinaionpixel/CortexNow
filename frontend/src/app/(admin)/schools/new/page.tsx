"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { SchoolForm, type SchoolFormData, type CategoryOption, EMPTY_SCHOOL } from "@/components/schools/SchoolForm";
import { BackButton } from "@/components/ui/BackButton";

export default function NewSchoolPage() {
  const router = useRouter();
  const [categories, setCategories] = useState<CategoryOption[] | null>(null);

  useEffect(() => {
    apiFetch<CategoryOption[]>("/customer-categories")
      .then(setCategories)
      .catch(() => setCategories([]));
  }, []);

  async function handleSubmit(data: SchoolFormData) {
    const school = await apiFetch<{ id: string }>("/schools", {
      method: "POST",
      body: JSON.stringify(data),
    });
    router.replace(`/schools/${school.id}`);
  }

  return (
    <div className="mx-auto w-full max-w-3xl flex-1 px-6 py-8">
      <BackButton fallbackHref="/schools" />
      <h1 className="text-2xl font-semibold text-zinc-900">Add customer</h1>
      <p className="mt-1 text-sm text-zinc-500">Register a new customer in CortexNow.</p>
      <div className="mt-6">
        {categories === null ? (
          <p className="py-4 text-center text-sm text-zinc-400">Loading…</p>
        ) : (
          <SchoolForm
            initial={{
              ...EMPTY_SCHOOL,
              customerCategoryId: categories.find((c) => c.name === "Education")?.id ?? "",
            }}
            categories={categories}
            submitLabel="Create customer"
            onSubmit={handleSubmit}
            onCancel={() => router.push("/schools")}
          />
        )}
      </div>
    </div>
  );
}
