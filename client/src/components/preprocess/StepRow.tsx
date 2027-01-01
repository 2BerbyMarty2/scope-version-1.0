import { findOpDefinition, type ParamValue, type PipelineStep } from '@scope/shared/preprocessSteps'
import { ChevronDownIcon, CloseIcon } from '../ui/icons'
import { ParamControl } from './ParamControl'

interface StepRowProps {
  step: PipelineStep
  index: number
  count: number
  onToggle: () => void
  onRemove: () => void
  onMoveUp: () => void
  onMoveDown: () => void
  onParamChange: (key: string, value: ParamValue) => void
}

// One node along the connected vertical preprocessing pipeline: numbered badge on the spine,
// step title, reorder/remove actions, enable switch, and full-width parameter controls below.
export function StepRow({ step, index, count, onToggle, onRemove, onMoveUp, onMoveDown, onParamChange }: StepRowProps) {
  const def = findOpDefinition(step.op)
  if (!def) return null

  return (
    <li className={`relative rounded-lg border bg-canvas/70 px-2.5 py-2 transition-opacity ${
      step.enabled ? 'border-line' : 'border-line/70 opacity-65'
    }`}>
      <span
        aria-hidden="true"
        className={`absolute -left-5 top-2.5 grid size-[19px] place-items-center rounded-full text-[10px] font-semibold tabular-nums ${
          step.enabled
            ? 'bg-accent text-white'
            : 'border border-line-hover bg-panel text-faint'
        }`}
      >
        {index + 1}
      </span>

      <div className="flex items-center justify-between gap-2">
        <span
          title={def.description}
          className={`min-w-0 flex-1 truncate text-xs font-medium ${step.enabled ? 'text-fg' : 'text-muted line-through decoration-faint/60'}`}
        >
          {def.label}
        </span>

        <div className="flex shrink-0 items-center gap-1">
          <div className="flex items-center gap-0.5 text-faint">
            <button
              type="button"
              aria-label={`Move ${def.label} up`}
              title="Move up"
              disabled={index === 0}
              onClick={onMoveUp}
              className="grid size-5 cursor-pointer place-items-center rounded transition-colors hover:bg-white/10 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft disabled:pointer-events-none disabled:opacity-30"
            >
              <ChevronDownIcon width={12} height={12} className="rotate-180" />
            </button>
            <button
              type="button"
              aria-label={`Move ${def.label} down`}
              title="Move down"
              disabled={index === count - 1}
              onClick={onMoveDown}
              className="grid size-5 cursor-pointer place-items-center rounded transition-colors hover:bg-white/10 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft disabled:pointer-events-none disabled:opacity-30"
            >
              <ChevronDownIcon width={12} height={12} />
            </button>
            <button
              type="button"
              aria-label={`Remove ${def.label}`}
              title="Remove step"
              onClick={onRemove}
              className="grid size-5 cursor-pointer place-items-center rounded transition-colors hover:bg-danger/15 hover:text-danger-soft focus-visible:outline-2 focus-visible:outline-accent-soft"
            >
              <CloseIcon width={11} height={11} />
            </button>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={step.enabled}
            aria-label={`Enable ${def.label}`}
            onClick={onToggle}
            className={`inline-flex h-4 w-7 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-soft ${
              step.enabled ? 'justify-end bg-accent' : 'justify-start bg-line'
            }`}
          >
            <span className="size-3 rounded-full bg-white shadow-sm" />
          </button>
        </div>
      </div>

      {def.params.length > 0 && (
        <div className="mt-2 grid grid-cols-2 gap-2 border-t border-line/70 pt-2 [&>*:only-child]:col-span-2">
          {def.params.slice(0, 2).map((spec) => (
            <ParamControl
              key={spec.key}
              spec={spec}
              value={step.params[spec.key]}
              onChange={(value) => onParamChange(spec.key, value)}
            />
          ))}
        </div>
      )}

      {def.params.length > 2 && (
        <details className="mt-2 border-t border-line/60 pt-1.5 text-xs">
          <summary className="cursor-pointer text-[11px] text-muted hover:text-fg">More settings</summary>
          <div className="mt-2 grid grid-cols-2 gap-2 [&>*:only-child]:col-span-2">
            {def.params.slice(2).map((spec) => (
              <ParamControl
                key={spec.key}
                spec={spec}
                value={step.params[spec.key]}
                onChange={(value) => onParamChange(spec.key, value)}
              />
            ))}
          </div>
        </details>
      )}
    </li>
  )
}
