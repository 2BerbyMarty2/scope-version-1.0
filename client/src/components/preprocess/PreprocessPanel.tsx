import { AddStepMenu } from './AddStepMenu'
import { StepRow } from './StepRow'
import { createStep, type OpDefinition, type PipelineStep } from '@scope/shared/preprocessSteps'

interface PreprocessPanelProps {
  steps: PipelineStep[]
  onChange: (steps: PipelineStep[]) => void
}

// The Preprocess sub-tab: an ordered, editable pipeline of image-processing steps (op names and
// params mirror vision/operations/ in the Python side). AnnotationTab.tsx runs them on an open
// project image through Python. On the practice sample, steps with a direct CSS equivalent drive an
// approximation; the rest just show as a configured step.
export function PreprocessPanel({ steps, onChange }: PreprocessPanelProps) {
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
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <AddStepMenu onAdd={addStep} />

      {steps.length === 0 ? (
        <p className="text-sm text-faint">No steps yet. Add one above to start building the pipeline.</p>
      ) : (
        <ul className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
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
        </ul>
      )}
    </div>
  )
}
