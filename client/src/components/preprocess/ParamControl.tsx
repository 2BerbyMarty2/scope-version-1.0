import { inputField } from '../../styles'
import type { ParamSpec, ParamValue } from '@scope/shared/preprocessSteps'

interface ParamControlProps {
  spec: ParamSpec
  value: ParamValue
  onChange: (value: ParamValue) => void
}

// One parameter's input, picked by the spec's kind. Kept generic (rather than one component per
// op) since ~25 ops share only four real shapes of parameter.
export function ParamControl({ spec, value, onChange }: ParamControlProps) {
  if (spec.kind === 'boolean') {
    return (
      <label className="flex items-center gap-2 text-xs text-muted">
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
      <label className="flex flex-col gap-1 text-xs text-muted">
        {spec.label}
        <select value={String(value)} onChange={(e) => onChange(e.target.value)} className={`${inputField} py-1`}>
          {spec.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
    )
  }

  if (spec.kind === 'oddNumber') {
    return (
      <label className="flex flex-col gap-1 text-xs text-muted">
        {spec.label}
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
          className={`${inputField} py-1`}
        />
      </label>
    )
  }

  return (
    <label className="flex flex-col gap-1 text-xs text-muted">
      {spec.label}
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
        className={`${inputField} py-1`}
      />
    </label>
  )
}
