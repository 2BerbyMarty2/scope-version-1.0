import { useId, useState } from 'react'
import {
  ALL_STEP_IDS,
  OPTIONAL_TAB_LABELS,
  STEP_LABELS,
  WORKFLOW_PRESETS,
  canMoveStep,
  editorTabLabel,
  previewMoveStep,
  previewToggleEditorTool,
  previewToggleOutputTool,
  previewToggleStep,
  previewToggleTab,
  tabLabel,
  visibleProjectTabs,
  type EditorTools,
  type OptionalTabId,
  type OutputTools,
  type ProjectTabId,
  type ProjectWorkflow,
  type WorkflowMutationPreview,
  type WorkflowPresetId,
} from '@scope/shared/workflowSchema'
import { btnSecondary, inputField } from '../../styles'
import { ArrowDownIcon, ArrowUpIcon } from '../ui/icons'

const OPTIONAL_TABS: OptionalTabId[] = ['data', 'editor', 'output', 'training', 'history', 'graph']

const EDITOR_TOOL_OPTIONS: { key: keyof EditorTools; label: string; hint?: string }[] = [
  { key: 'boxes', label: 'Bounding boxes and classes' },
  { key: 'preprocess', label: 'Preprocessing' },
  { key: 'suggestions', label: 'Model suggestions', hint: 'Requires boxes and a compatible model' },
]

const OUTPUT_TOOL_OPTIONS: { key: keyof OutputTools; label: string }[] = [
  { key: 'organize', label: 'Rename and organize' },
  { key: 'processedImages', label: 'Processed images' },
  { key: 'annotations', label: 'Annotation files' },
  { key: 'trainingSplit', label: 'Training dataset split' },
]

interface WorkflowCustomizerProps {
  workflow: ProjectWorkflow
  onChange: (next: ProjectWorkflow) => void
  // Optional summary of differences against a saved baseline (used in Project Settings).
  baseline?: ProjectWorkflow
  compact?: boolean
}

export function WorkflowCustomizer({ workflow, onChange, baseline, compact = false }: WorkflowCustomizerProps) {
  const [notice, setNotice] = useState<{ tone: 'info' | 'warn'; lines: string[] } | null>(null)
  const startId = useId()

  function applyPreview(result: WorkflowMutationPreview) {
    if (result.blocked) {
      setNotice({ tone: 'warn', lines: [result.blocked] })
      return
    }
    onChange(result.next)
    if (result.changes.length) {
      setNotice({ tone: 'info', lines: result.changes })
    } else {
      setNotice(null)
    }
  }

  const visibleTabs = visibleProjectTabs({ workflow })
  const pendingDiffs = baseline ? describeDifferences(baseline, workflow) : []

  return (
    <div className={`flex flex-col gap-4 ${compact ? 'rounded-md border border-line bg-field p-3.5' : ''}`}>
      {notice && (
        <div
          role="status"
          className={`rounded-md border px-3 py-2 text-xs ${
            notice.tone === 'warn'
              ? 'border-warn/40 bg-warn/10 text-warn'
              : 'border-accent/40 bg-accent/10 text-fg'
          }`}
        >
          {notice.lines.map((line) => <p key={line}>{line}</p>)}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Project tabs</legend>
          <div className="flex items-center justify-between text-sm text-muted">
            <span>Overview</span>
            <span className="text-xs text-faint">Always on</span>
          </div>
          {OPTIONAL_TABS.map((tabId) => {
            const label = tabId === 'editor'
              ? `Editor${workflow.tabs.editor ? ` (${editorTabLabel(workflow)})` : ''}`
              : OPTIONAL_TAB_LABELS[tabId]
            return (
              <label key={tabId} className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={workflow.tabs[tabId]}
                  onChange={(e) => applyPreview(previewToggleTab(workflow, tabId, e.target.checked))}
                  className="size-3.5 cursor-pointer accent-accent"
                />
                <span>{label}</span>
              </label>
            )
          })}
          <div className="flex items-center justify-between text-sm text-muted">
            <span>Settings</span>
            <span className="text-xs text-faint">Always on</span>
          </div>
        </fieldset>

        <div className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Editor tools</legend>
            {EDITOR_TOOL_OPTIONS.map(({ key, label, hint }) => (
              <label key={key} className="flex cursor-pointer items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={workflow.editorTools[key]}
                  onChange={(e) => applyPreview(previewToggleEditorTool(workflow, key, e.target.checked))}
                  className="mt-0.5 size-3.5 shrink-0 cursor-pointer accent-accent"
                />
                <span className="min-w-0">
                  <span className="block">{label}</span>
                  {hint && <span className="block text-xs text-faint">{hint}</span>}
                </span>
              </label>
            ))}
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Export tools</legend>
            {OUTPUT_TOOL_OPTIONS.map(({ key, label }) => (
              <label key={key} className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={workflow.outputTools[key]}
                  onChange={(e) => applyPreview(previewToggleOutputTool(workflow, key, e.target.checked))}
                  className="size-3.5 shrink-0 cursor-pointer accent-accent"
                />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 border-t border-line pt-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={startId} className="text-xs font-semibold uppercase tracking-wide text-muted">Start on</label>
          <select
            id={startId}
            value={workflow.startTab}
            onChange={(e) => {
              const startTab = e.target.value as ProjectTabId
              onChange({ ...workflow, startTab })
              setNotice(null)
            }}
            className={`${inputField} w-full`}
          >
            {visibleTabs.map((tab) => (
              <option key={tab.id} value={tab.id}>{tab.label}</option>
            ))}
          </select>
          <p className="text-xs text-faint">Applied when opening this project from Projects. Never runs jobs automatically.</p>
        </div>

        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Preview tab bar</p>
          <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-2 text-xs">
            {visibleTabs.map((tab) => (
              <span
                key={tab.id}
                className={`rounded px-2 py-0.5 ${
                  tab.id === workflow.startTab ? 'bg-accent/20 font-medium text-accent-soft' : 'bg-field text-muted'
                }`}
              >
                {tab.label}
              </span>
            ))}
          </div>
          <p className="text-xs text-faint">Highlighted tab is the starting page.</p>
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t border-line pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Workflow steps</p>
          <p className="text-xs text-faint">
            {workflow.steps.length ? workflow.steps.map((s) => STEP_LABELS[s]).join(' → ') : 'No guided steps selected'}
          </p>
        </div>

        {workflow.steps.length > 0 && (
          <ol aria-label="Ordered workflow steps" className="divide-y divide-line rounded-md border border-line bg-panel">
            {workflow.steps.map((step, index) => {
              const upBlocked = canMoveStep(workflow.steps, index, -1)
              const downBlocked = canMoveStep(workflow.steps, index, 1)
              return (
                <li key={step} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="w-5 text-xs tabular-nums text-faint">{index + 1}.</span>
                    <span className="truncate">{STEP_LABELS[step]}</span>
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={!!upBlocked}
                      title={upBlocked ?? `Move ${STEP_LABELS[step]} up`}
                      aria-label={`Move ${STEP_LABELS[step]} up`}
                      onClick={() => applyPreview(previewMoveStep(workflow, index, -1))}
                      className={`${btnSecondary} px-1.5 py-1 text-xs`}
                    >
                      <ArrowUpIcon />
                    </button>
                    <button
                      type="button"
                      disabled={!!downBlocked}
                      title={downBlocked ?? `Move ${STEP_LABELS[step]} down`}
                      aria-label={`Move ${STEP_LABELS[step]} down`}
                      onClick={() => applyPreview(previewMoveStep(workflow, index, 1))}
                      className={`${btnSecondary} px-1.5 py-1 text-xs`}
                    >
                      <ArrowDownIcon />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${STEP_LABELS[step]} step`}
                      onClick={() => applyPreview(previewToggleStep(workflow, step, false))}
                      className={`${btnSecondary} px-2 py-1 text-xs`}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              )
            })}
          </ol>
        )}

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {ALL_STEP_IDS.filter((step) => !workflow.steps.includes(step)).map((step) => (
            <button
              key={step}
              type="button"
              onClick={() => applyPreview(previewToggleStep(workflow, step, true))}
              className={`${btnSecondary} px-2 py-1 text-xs`}
            >
              + {STEP_LABELS[step]}
            </button>
          ))}
        </div>
      </div>

      {pendingDiffs.length > 0 && (
        <div role="status" className="rounded-md border border-line bg-field px-3 py-2 text-xs text-muted">
          <p className="font-medium text-fg">Changes when saved</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {pendingDiffs.map((line) => <li key={line}>{line}</li>)}
          </ul>
          <p className="mt-1.5 text-faint">Hiding tabs or tools never cancels running jobs or deletes data, models, recipes, exports or runs.</p>
        </div>
      )}
    </div>
  )
}

// The presets in the order the project form shows them, each with a short line.
const PRESET_CARDS: [Exclude<WorkflowPresetId, 'custom'>, string][] = [
  ['label', 'Draw boxes, export labels'],
  ['process', 'Preprocess and save copies'],
  ['process-and-label', 'Prepare, then draw boxes'],
  ['organize', 'Group, rename, save copies'],
  ['train', 'Label, train and compare'],
  ['all', 'Every tab, including Graph'],
]

// The same choice as WorkflowPresetSelect, as cards that can all be compared at once.
export function WorkflowPresetCards({
  labelledBy,
  value,
  allowLegacy = false,
  onSelectPreset,
  onSelectLegacy,
}: {
  labelledBy: string
  value: WorkflowPresetId | 'legacy'
  allowLegacy?: boolean
  onSelectPreset: (preset: Exclude<WorkflowPresetId, 'custom'>) => void
  onSelectLegacy?: () => void
}) {
  const name = useId()
  const cards = PRESET_CARDS.map(([id, hint]) => ({
    id: id as WorkflowPresetId | 'legacy',
    label: WORKFLOW_PRESETS.find((preset) => preset.id === id)?.label ?? id,
    hint,
    select: () => onSelectPreset(id),
  }))
  if (value === 'custom') cards.push({ id: 'custom', label: 'Custom', hint: 'Your own tabs, tools and steps', select: () => {} })
  if (allowLegacy) cards.push({ id: 'legacy', label: 'Classic layout', hint: 'The six tabs this project has', select: () => onSelectLegacy?.() })

  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {cards.map((card) => (
        <label
          key={card.id}
          className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-line bg-panel px-3 py-2.5 transition-colors hover:border-line-hover has-[:checked]:border-accent has-[:checked]:bg-accent/10"
        >
          <input
            type="radio"
            name={name}
            checked={value === card.id}
            onChange={card.select}
            className="mt-0.5 size-3.5 shrink-0 cursor-pointer accent-accent"
          />
          <span className="min-w-0">
            <span className="block text-sm font-medium">{card.label}</span>
            <span className="block text-xs text-faint">{card.hint}</span>
          </span>
        </label>
      ))}
    </div>
  )
}

export function WorkflowPresetSelect({
  id,
  value,
  allowLegacy = false,
  onSelectPreset,
  onSelectLegacy,
}: {
  id: string
  value: WorkflowPresetId | 'legacy'
  allowLegacy?: boolean
  onSelectPreset: (preset: Exclude<WorkflowPresetId, 'custom'>) => void
  onSelectLegacy?: () => void
}) {
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => {
        const picked = e.target.value
        if (picked === 'legacy') {
          onSelectLegacy?.()
          return
        }
        if (picked !== 'custom') {
          onSelectPreset(picked as Exclude<WorkflowPresetId, 'custom'>)
        }
      }}
      className={`${inputField} w-full`}
    >
      {allowLegacy && <option value="legacy">Classic six-tab layout (existing project)</option>}
      {WORKFLOW_PRESETS.map((preset) => (
        <option key={preset.id} value={preset.id}>{preset.label}</option>
      ))}
      {value === 'custom' && <option value="custom">Custom</option>}
    </select>
  )
}

function describeDifferences(before: ProjectWorkflow, after: ProjectWorkflow): string[] {
  const diffs: string[] = []
  const hidden: string[] = []
  const shown: string[] = []
  for (const tabId of OPTIONAL_TABS) {
    if (before.tabs[tabId] && !after.tabs[tabId]) hidden.push(tabLabel(tabId, before))
    if (!before.tabs[tabId] && after.tabs[tabId]) shown.push(tabLabel(tabId, after))
  }
  if (shown.length) diffs.push(`Shows tab${shown.length === 1 ? '' : 's'}: ${shown.join(', ')}.`)
  if (hidden.length) diffs.push(`Hides tab${hidden.length === 1 ? '' : 's'}: ${hidden.join(', ')}.`)

  const removedSteps = before.steps.filter((s) => !after.steps.includes(s))
  const addedSteps = after.steps.filter((s) => !before.steps.includes(s))
  if (addedSteps.length) diffs.push(`Adds step${addedSteps.length === 1 ? '' : 's'}: ${addedSteps.map((s) => STEP_LABELS[s]).join(', ')}.`)
  if (removedSteps.length) diffs.push(`Removes step${removedSteps.length === 1 ? '' : 's'}: ${removedSteps.map((s) => STEP_LABELS[s]).join(', ')}.`)
  if (!addedSteps.length && !removedSteps.length && JSON.stringify(before.steps) !== JSON.stringify(after.steps)) {
    diffs.push(`Reorders steps to: ${after.steps.map((s) => STEP_LABELS[s]).join(' → ')}.`)
  }
  if (before.startTab !== after.startTab) {
    diffs.push(`Changes starting tab to ${tabLabel(after.startTab, after)}.`)
  }
  if (before.tabs.editor && after.tabs.editor && editorTabLabel(before) !== editorTabLabel(after)) {
    diffs.push(`Renames Editor tab to ${editorTabLabel(after)}.`)
  }
  return diffs
}
