import { useId, useRef } from 'react'
import { models } from '../../data/models'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import type { AnnotationClass, BoxAnnotation } from '../annotate/types'
import { CloseIcon, PlusIcon } from '../ui/icons'
import {
  acceptedOnImage, acceptSuggestions, isAlreadyLabeled, MAX_THRESHOLD, MIN_THRESHOLD, resolveMapping,
  visibleSuggestions, type AcceptedBox, type Suggestion,
} from './suggestions'
import type { Suggestions } from './useSuggestions'

const DEVICE_LABELS = { cpu: 'CPU', mps: 'Apple GPU', cuda: 'NVIDIA GPU' }
const smallButton = `${btnSecondary} px-2 py-1 text-xs`

interface SuggestionPanelProps {
  suggestions: Suggestions
  classes: AnnotationClass[]
  boxes: BoxAnnotation[]
  projectModelIds: string[]
  onAddClass: (name: string) => AnnotationClass
  // Returns the ids of the boxes it added, in the same order.
  onAccept: (items: AcceptedBox[]) => string[]
  // While the labels can't be changed (saving, drawing).
  disabled: boolean
}

// Try a model on the open image: run it, choose which project class each model class means,
// and take the boxes you want. Only accepting changes the labels.
export function SuggestionPanel({ suggestions, classes, boxes, projectModelIds, onAddClass, onAccept, disabled }: SuggestionPanelProps) {
  const id = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const { prediction, busy, error, threshold, accepted, dismissed, chosen } = suggestions

  const usable = models.filter((model) =>
    model.type === 'detection' && model.status === 'downloaded' && model.support.status !== 'unsupported')
  const assigned = usable.filter((model) => projectModelIds.includes(model.id))
  const others = usable.filter((model) => !projectModelIds.includes(model.id))
  const ordered = [...assigned, ...others]
  const modelId = ordered.some((model) => model.id === suggestions.modelId) ? suggestions.modelId : ordered[0]?.id ?? ''
  const modelName = (value: string) => models.find((model) => model.id === value)?.name ?? value

  const mapping = resolveMapping(prediction?.classes ?? [], classes, chosen)
  const visible = visibleSuggestions(prediction, threshold, acceptedOnImage(accepted, boxes), dismissed)
  const found = [...new Map(visible.map((entry) => [entry.classIndex, entry.className]))]
  const batch = acceptSuggestions(visible, mapping, boxes)

  function accept(list: Suggestion[]) {
    const { ids, items } = acceptSuggestions(list, mapping, boxes)
    if (disabled || !items.length) return
    const added = onAccept(items)
    suggestions.markAccepted(ids.map((suggestionId, index) => [suggestionId, added[index]!]))
    // The button that was pressed is gone.
    headingRef.current?.focus()
  }

  return (
    <section aria-labelledby={`${id}-heading`} className="flex flex-col gap-2">
      <h3 id={`${id}-heading`} ref={headingRef} tabIndex={-1} className="text-sm font-semibold">Suggestions</h3>

      {!ordered.length ? (
        <p className="text-sm text-faint">No downloaded detection models yet. See the Models page.</p>
      ) : (
        <>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted">
            Model
            <select value={modelId} disabled={busy} className={`${inputField} w-full text-fg`}
              onChange={(e) => {
                suggestions.setModelId(e.target.value)
                suggestions.clear()
              }}>
              {assigned.length > 0 && <optgroup label="Assigned to this project">
                {assigned.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}
              </optgroup>}
              {others.length > 0 && <optgroup label={assigned.length ? 'Other models' : 'Downloaded models'}>
                {others.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}
              </optgroup>}
            </select>
          </label>
          <div className="flex gap-2">
            <button type="button" className={btnPrimary} disabled={disabled || busy || !suggestions.available}
              onClick={() => suggestions.run(modelId)}>Run model</button>
            {busy && <button type="button" className={btnSecondary} onClick={suggestions.cancel}>Cancel</button>}
          </div>
          {!suggestions.available && <p className="text-sm text-faint">Open a project image to run a model.</p>}
        </>
      )}

      {busy && <p role="status" className="text-sm text-muted">Running the model… The first run can take a while.</p>}
      {error && <p role="alert" className="text-sm text-danger-soft">{error}</p>}

      {prediction && (
        <>
          <p className="text-xs text-faint">
            {modelName(prediction.modelId)} · {DEVICE_LABELS[prediction.device]} · {prediction.ms < 1000 ? `${Math.round(prediction.ms)} ms` : `${(prediction.ms / 1000).toFixed(1)} s`}
          </p>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted">
            <span className="flex justify-between">
              Minimum confidence
              <span aria-hidden="true" className="text-fg">{Math.round(threshold * 100)}%</span>
            </span>
            <input type="range" min={MIN_THRESHOLD} max={MAX_THRESHOLD} step={0.05} value={threshold}
              aria-valuetext={`${Math.round(threshold * 100)}%`}
              onChange={(e) => suggestions.setThreshold(Number(e.target.value))}
              className="w-full cursor-pointer accent-accent" />
          </label>
          <p role="status" className="text-sm text-muted">
            {!prediction.boxes.length ? 'No detections on this image.'
              : !visible.length ? 'No suggestions to show at this confidence.'
              : `${visible.length} ${visible.length === 1 ? 'suggestion' : 'suggestions'}`}
          </p>
        </>
      )}

      {found.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-xs font-medium text-muted">Label as</legend>
          {found.map(([classIndex, name]) => {
            const selectId = `${id}-class-${classIndex}`
            const matched = classes.some((entry) => entry.name.trim().toLowerCase() === name.trim().toLowerCase())
            return (
              <div key={classIndex} className="flex flex-col gap-1">
                <label htmlFor={selectId} className="truncate text-sm" title={name}>{name}</label>
                <select id={selectId} value={mapping[classIndex] ?? ''} disabled={disabled}
                  onChange={(e) => suggestions.setMapping(classIndex, e.target.value)}
                  className={`${inputField} w-full`}>
                  <option value="">Choose a class</option>
                  {classes.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                </select>
                {!matched && !mapping[classIndex] && name.trim() && (
                  <button type="button" disabled={disabled} className={`${smallButton} self-start`}
                    onClick={() => {
                      const created = onAddClass(name.trim().slice(0, 100))
                      suggestions.setMapping(classIndex, created.id)
                      document.getElementById(selectId)?.focus()
                    }}>
                    <PlusIcon width={14} height={14} />
                    <span className="max-w-48 truncate">Add class “{name}”</span>
                  </button>
                )}
              </div>
            )
          })}
        </fieldset>
      )}

      {visible.length > 0 && (
        <>
          <button type="button" className={btnSecondary} disabled={disabled || !batch.items.length}
            onClick={() => accept(visible)}>
            Accept all shown ({batch.items.length})
          </button>
          <ul className="flex flex-col gap-0.5">
            {visible.map((entry) => {
              const target = classes.find((item) => item.id === mapping[entry.classIndex])
              const labeled = isAlreadyLabeled(entry, mapping, boxes)
              const percent = `${Math.round(entry.confidence * 100)}%`
              const description = `${entry.className} ${percent}`
              return (
                <li key={entry.id}
                  onMouseEnter={() => suggestions.setHoveredId(entry.id)}
                  onMouseLeave={() => suggestions.setHoveredId(null)}
                  onFocus={() => suggestions.setHoveredId(entry.id)}
                  onBlur={() => suggestions.setHoveredId(null)}
                  className="flex items-center gap-1 rounded-md px-2 py-1 transition-colors hover:bg-white/5 focus-within:bg-white/5">
                  <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full border border-dashed border-fg"
                    style={{ borderColor: target?.color }} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm" title={entry.className}>{entry.className}</span>
                    <span className="block truncate text-xs text-faint">
                      {percent}{labeled ? ' · Already labeled' : !target && ' · Choose a class'}
                    </span>
                  </span>
                  <button type="button" className={smallButton} disabled={disabled || !target || labeled}
                    aria-label={`Accept ${description}`} onClick={() => accept([entry])}>Accept</button>
                  <button type="button" aria-label={`Dismiss ${description}`} title="Dismiss"
                    onClick={() => {
                      suggestions.dismiss(entry.id)
                      headingRef.current?.focus()
                    }}
                    className="grid size-7 shrink-0 cursor-pointer place-items-center rounded text-faint transition-colors hover:bg-danger/15 hover:text-danger-soft focus-visible:outline-2 focus-visible:outline-accent-soft">
                    <CloseIcon width={13} height={13} />
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}
