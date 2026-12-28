interface StrengthsLimitationsProps {
  strengths: string[]
  limitations: string[]
}

export function StrengthsLimitations({ strengths, limitations }: StrengthsLimitationsProps) {
  return (
    <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
      <Block title="Strengths" items={strengths} dot="bg-accent-soft" />
      <Block title="Limitations" items={limitations} dot="bg-warn" />
    </div>
  )
}

function Block({ title, items, dot }: { title: string; items: string[]; dot: string }) {
  return (
    <div className="min-w-0">
      <h3 className="mb-2 text-xs text-faint">{title}</h3>
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li key={item} className="flex gap-2.5 text-sm text-muted">
            <span aria-hidden="true" className={`mt-[7px] size-1.5 shrink-0 rounded-full ${dot}`} />
            <span className="min-w-0">{item}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
