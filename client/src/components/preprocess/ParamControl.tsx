import type { ParamSpec, ParamValue } from '@scope/shared/preprocessSteps'
import { Dropdown } from '../ui/Dropdown'

interface ParamControlProps {
  spec: ParamSpec
  value: ParamValue
  onChange: (value: ParamValue) => void
}

const compactInput =
  'min-w-0 w-full rounded-md border border-line bg-field px-2 py-1 text-xs tabular-nums text-fg focus:border-accent-soft focus:outline-none'

// One parameter's input, picked by the spec's kind. Kept generic (rather than one component per
// op) since ~25 ops share only four real shapes of parameter.
export function ParamControl({ spec, value, onChange }: ParamControlProps) {
  if (spec.kind === 'boolean') {
    return (
      <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
        <input
          type="checkbox"
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
          className="size-3.5 cursor-pointer accent-accent"
        />
        {spec.label}
      </label>
    )
  }

  if (spec.kind === 'select') {
    return (
      <div className="flex min-w-0 flex-col gap-1 text-[11px] text-muted">
        <span>{spec.label}</span>
        <Dropdown
          options={spec.options}
          value={String(value)}
          onChange={onChange}
          label={spec.label}
          size="sm"
          className="w-full"
        />
      </div>
    )
  }

  if (spec.kind === 'oddNumber') {
    return (
      <label className="flex min-w-0 flex-col gap-1 text-[11px] text-muted">
        <span>{spec.label}</span>
        <input
          type="number"
          value={Number(value)}
          min={spec.min}
          max={spec.max}
          step={2}
          onChange={(e) => {
            const raw = Number(e.target.value)
            if (Number.isNaN(raw)) return
            const odd = Math.round((raw - 1) / 2) * 2 + 1
            onChange(Math.min(spec.max, Math.max(spec.min, odd)))
          }}
          className={compactInput}
        />
      </label>
    )
  }

  return (
    <label className="flex min-w-0 flex-col gap-1 text-[11px] text-muted">
      <span>{spec.label}</span>
      <input
        type="number"
        value={Number(value)}
        min={spec.min}
        max={spec.max}
        step={spec.step}
        onChange={(e) => {
          const raw = Number(e.target.value)
          if (!Number.isNaN(raw)) onChange(Math.min(spec.max, Math.max(spec.min, Number.isInteger(spec.step) ? Math.round(raw) : raw)))
        }}
        className={compactInput}
      />
    </label>
  )
}
