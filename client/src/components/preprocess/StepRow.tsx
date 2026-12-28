import { ChevronDownIcon, CloseIcon } from '../ui/icons'
import { ParamControl } from './ParamControl'
import { findOpDefinition, type ParamValue, type PipelineStep } from '@scope/shared/preprocessSteps'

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

// One step in the pipeline list: its order, an enable toggle (so you can A/B without deleting),
// and its parameters, rendered generically from the op's ParamSpec list.
export function StepRow({ step, index, count, onToggle, onRemove, onMoveUp, onMoveDown, onParamChange }: StepRowProps) {
  const def = findOpDefinition(step.op)
  if (!def) return null

  return (
    <li className={`rounded-md border border-line bg-field p-2.5 transition-opacity ${step.enabled ? '' : 'opacity-50'}`}>
      <div className="flex items-start gap-2">
        <span className="mt-0.5 w-4 shrink-0 text-center text-xs text-faint">{index + 1}</span>
        <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2">
          <input
            type="checkbox"
            checked={step.enabled}
            onChange={onToggle}
            className="mt-0.5 size-3.5 shrink-0 cursor-pointer accent-accent"
          />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">{def.label}</span>
            <span className="block text-xs text-faint">{def.description}</span>
          </span>
        </label>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            aria-label={`Move ${def.label} up`}
            disabled={index === 0}
            onClick={onMoveUp}
            className="grid size-6 cursor-pointer place-items-center rounded text-faint transition-colors hover:bg-white/10 hover:text-fg disabled:pointer-events-none disabled:opacity-30"
          >
            <ChevronDownIcon width={14} height={14} className="rotate-180" />
          </button>
          <button
            type="button"
            aria-label={`Move ${def.label} down`}
            disabled={index === count - 1}
            onClick={onMoveDown}
            className="grid size-6 cursor-pointer place-items-center rounded text-faint transition-colors hover:bg-white/10 hover:text-fg disabled:pointer-events-none disabled:opacity-30"
          >
            <ChevronDownIcon width={14} height={14} />
          </button>
          <button
            type="button"
            aria-label={`Remove ${def.label}`}
            onClick={onRemove}
            className="grid size-6 cursor-pointer place-items-center rounded text-faint transition-colors hover:bg-danger/15 hover:text-danger-soft"
          >
            <CloseIcon width={13} height={13} />
          </button>
        </div>
      </div>

      {def.params.length > 0 && (
        <div className="mt-2 grid grid-cols-2 gap-2 pl-6">
          {def.params.map((spec) => (
            <ParamControl key={spec.key} spec={spec} value={step.params[spec.key]} onChange={(value) => onParamChange(spec.key, value)} />
          ))}
        </div>
      )}
    </li>
  )
}
