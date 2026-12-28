export function TabPlaceholder({ title, description }: { title: string; description: string }) {
  return (
    <section className="rounded-lg border border-dashed border-line px-6 py-16 text-center">
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="mt-1 text-sm text-muted">{description}</p>
    </section>
  )
}
