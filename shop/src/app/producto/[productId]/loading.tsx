export default function ProductLoading() {
  return (
    <main role="status" aria-label="Cargando producto" className="mx-auto min-h-screen max-w-7xl animate-pulse px-4 pb-16 pt-5 md:px-8 md:pt-8">
      <div className="mb-5 h-4 w-64 rounded bg-ink-100" />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-12">
        <div className="aspect-square rounded-3xl bg-ink-100" />
        <div className="space-y-4 rounded-3xl border border-ink-200 p-7">
          <div className="h-4 w-24 rounded bg-ink-100" />
          <div className="h-8 w-3/4 rounded bg-ink-100" />
          <div className="h-10 w-40 rounded bg-ink-100" />
          <div className="h-6 w-28 rounded-full bg-ink-100" />
          <div className="h-12 w-full rounded-full bg-ink-100" />
        </div>
      </div>
    </main>
  );
}
