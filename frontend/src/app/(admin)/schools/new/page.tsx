"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { SchoolForm, type SchoolFormData, type CategoryOption, EMPTY_SCHOOL } from "@/components/schools/SchoolForm";
import { toast } from "@/components/ui/Toast";
import { Box, Settings, X, ArrowRight } from "lucide-react";
export default function NewSchoolPage() {
  const router = useRouter();
  const [categories, setCategories] = useState<CategoryOption[] | null>(null);
  const [createdCustomerId, setCreatedCustomerId] = useState<string | null>(null);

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
    toast.success("Customer created successfully.");
    setCreatedCustomerId(school.id);
  }

  return (
    <div className="mx-auto w-full max-w-3xl flex-1 px-6 py-8">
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
      {createdCustomerId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="relative w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="absolute -right-16 -top-24 h-44 w-72 rounded-full bg-[#f5ead5] opacity-80" />
            <div className="relative p-6 sm:p-7">
              <button type="button" onClick={() => router.replace(`/schools/${createdCustomerId}`)} className="absolute right-4 top-4 rounded-full p-2 text-zinc-500 hover:bg-zinc-100" aria-label="Close"><X className="h-5 w-5" /></button>
              <div className="flex items-start gap-4"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#b08a45] text-white"><Box className="h-6 w-6" /></span><div><h2 className="text-xl font-semibold text-[#14243a]">Select Product or Service</h2><p className="mt-1 text-sm text-zinc-500">Choose the catalog type for this subscription.</p></div></div>
              <div className="mt-5 grid grid-cols-2 gap-4">
              <button onClick={() => router.push(`/engagements/new?tenantId=${createdCustomerId}&catalogGroup=PRODUCT`)} className="rounded-xl border border-zinc-200 p-5 text-center hover:border-[#16788e] hover:bg-[#f5fbfa]"><span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#eaf5f1] text-[#185d55]"><Box className="h-6 w-6" /></span><span className="mt-3 block text-sm font-semibold text-zinc-900">Product</span><span className="mt-1 block text-xs leading-5 text-zinc-500">Select a product from<br />our catalog.</span></button>
              <button onClick={() => router.push(`/engagements/new?tenantId=${createdCustomerId}&catalogGroup=SERVICE`)} className="rounded-xl border border-zinc-200 p-5 text-center hover:border-[#b08a45] hover:bg-[#fffaf1]"><span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#fbf3e7] text-[#a6782f]"><Settings className="h-6 w-6" /></span><span className="mt-3 block text-sm font-semibold text-zinc-900">Service</span><span className="mt-1 block text-xs leading-5 text-zinc-500">Choose a service from<br />our catalog.</span></button>
              </div>
            </div>
            <div className="flex justify-end gap-3 border-t border-zinc-100 px-6 py-4"><button type="button" onClick={() => router.replace(`/schools/${createdCustomerId}`)} className="rounded-xl border border-[#7ca6a4] px-5 py-2 text-sm font-medium text-[#185d55]">Cancel</button><button type="button" onClick={() => router.push(`/engagements/new?tenantId=${createdCustomerId}`)} className="flex items-center gap-2 rounded-xl bg-[#185d55] px-5 py-2 text-sm font-medium text-white">Continue <ArrowRight className="h-4 w-4" /></button></div>
          </div>
        </div>
      )}
    </div>
  );
}
