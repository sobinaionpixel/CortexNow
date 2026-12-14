export function EmptyModule({ title, description }: { title: string; description: string }) {
  return (
    <div className="mx-auto max-w-xl px-6 py-20 text-center">
      <h1 className="text-xl font-semibold text-zinc-900">{title}</h1>
      <p className="mt-2 text-sm text-zinc-500">{description}</p>
      <span className="mt-6 inline-block rounded-full bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-500">
        Not built yet
      </span>
    </div>
  );
}
