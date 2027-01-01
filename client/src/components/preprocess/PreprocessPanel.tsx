import { createStep, type OpDefinition, type PipelineStep } from '@scope/shared/preprocessSteps'
import { AddStepMenu } from './AddStepMenu'
import { StepRow } from './StepRow'

interface PreprocessPanelProps {
  steps: PipelineStep[]
  onChange: (steps: PipelineStep[]) => void
  /** Right-aligned label on the `IN` source node (e.g. `"480 × 360 px"` or `"Practice sample"`). */
  sourceSummary?: string
}

// The Preprocess pipeline: a vertical spine connecting the source image through ordered,
// editable image-processing steps to the "+ Add step…" node.
export function PreprocessPanel({ steps, onChange, sourceSummary }: PreprocessPanelProps) {
  function addStep(def: OpDefinition) {
    onChange([...steps, createStep(def)])
  }

  function updateStep(id: string, fn: (step: PipelineStep) => PipelineStep) {
    onChange(steps.map((s) => (s.id === id ? fn(s) : s)))
  }

  function moveStep(id: string, direction: -1 | 1) {
    const at = steps.findIndex((s) => s.id === id)
    const target = at + direction
    if (at < 0 || target < 0 || target >= steps.length) return
    const next = [...steps]
    const [moved] = next.splice(at, 1)
    next.splice(target, 0, moved)
    onChange(next)
  }

  return (
    <div className="relative pl-5 space-y-2.5">
      {/* Vertical connecting spine */}
      <div aria-hidden="true" className="absolute bottom-3 left-[9px] top-3 w-px bg-line-hover" />

      {/* Source IN node */}
      <div className="relative flex items-center justify-between gap-2 text-[11px] text-faint">
        <span
          aria-hidden="true"
          className="absolute -left-5 grid size-[19px] place-items-center rounded-full border border-line-hover bg-canvas text-[9px] font-medium text-muted"
        >
          IN
        </span>
        <span className="font-medium text-muted">Source image</span>
        {sourceSummary && <span className="truncate tabular-nums">{sourceSummary}</span>}
      </div>

      {steps.length > 0 && (
        <ol className="space-y-2.5" aria-label="Preprocessing steps">
          {steps.map((step, i) => (
            <StepRow
              key={step.id}
              step={step}
              index={i}
              count={steps.length}
              onToggle={() => updateStep(step.id, (s) => ({ ...s, enabled: !s.enabled }))}
              onRemove={() => onChange(steps.filter((s) => s.id !== step.id))}
              onMoveUp={() => moveStep(step.id, -1)}
              onMoveDown={() => moveStep(step.id, 1)}
              onParamChange={(key, value) => updateStep(step.id, (s) => ({ ...s, params: { ...s.params, [key]: value } }))}
            />
          ))}
        </ol>
      )}

      <AddStepMenu onAdd={addStep} />
    </div>
  )
}
