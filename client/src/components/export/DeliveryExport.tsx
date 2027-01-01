import { useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { DeliveryLayout } from '@scope/shared/deliverySchema'
import { directoryName } from '@scope/shared/directories'
import type { Project } from '@scope/shared/types'
import { isTabVisible, type OutputTools } from '@scope/shared/workflowSchema'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import { DownloadIcon } from '../ui/icons'
import { DeliveryPreviewPanel } from './DeliveryPreviewPanel'
import { insertToken } from './insertToken'
import { count } from './labels'
import { SaveFolder } from './SaveFolder'
import { formatDeliveryBytes, useDeliverySession } from './useDeliverySession'

// Organize and export processed images and/or YOLO label files to a versioned folder or streamed ZIP (Plan 18.3).
export function DeliveryExport({ project, tools }: { project: Project; tools: OutputTools }) {
  const s = useDeliverySession(project, tools)
  const editorVisible = isTabVisible(project, 'editor')
  const folderNameId = useId()
  const patternId = useId()
  const layoutId = useId()
  const recipeSelectId = useId()

  const configId = useId()
  const outcomeId = useId()
  const [collapsed, setCollapsed] = useState(false)
  const [tokenError, setTokenError] = useState(false)
  const patternInput = useRef<HTMLInputElement>(null)
  const example = s.preview?.items.find((item) => !item.error && (item.outImagePath || item.outLabelPath))

  function addToken(token: string) {
    const input = patternInput.current
    if (!input) return
    const next = insertToken(s.pattern, token, input.selectionStart ?? s.pattern.length, input.selectionEnd ?? s.pattern.length)
    setTokenError(!next)
    if (!next) return
    s.setPattern(next.pattern)
    requestAnimationFrame(() => {
      input.focus()
      input.setSelectionRange(next.caret, next.caret)
    })
  }

  return (
    <section id="organize" aria-label="Files and labels" className="min-w-0">
      {!s.readable.length ? (
        <p className="rounded-lg border border-dashed border-line px-6 py-10 text-center text-sm text-muted">
          Assign a readable folder in <Link to={`/project/${project.id}/settings`} className="text-fg underline">Settings → Edit project</Link> first.
        </p>
      ) : (
        <div className="rounded-lg border border-line bg-panel [overflow-wrap:anywhere] [&_:focus]:scroll-mb-36">
          <button type="button" aria-controls={configId} aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
            className="w-full border-b border-line px-4 py-3 text-left text-sm font-medium text-accent-soft lg:hidden">
            {collapsed ? 'Show configuration' : 'Hide configuration'}
          </button>
          <div className="grid min-w-0 grid-cols-1 lg:grid-cols-[minmax(0,38fr)_minmax(0,62fr)]">
            <fieldset id={configId} disabled={s.running} className={`${collapsed ? 'hidden' : 'flex'} min-w-0 flex-col gap-4 border-b border-line p-4 lg:flex lg:border-r lg:border-b-0`}>
              <div className="flex flex-col gap-2">
                <h3 className="flex items-center justify-between gap-2 text-sm font-semibold">
                  Source folders <span className="text-xs font-normal text-muted">{s.included.length} selected</span>
                </h3>
                <ul className="flex max-h-52 flex-col gap-2 overflow-y-auto p-0.5">
                  {s.readable.map((directory) => {
                    const name = directory.label ?? directoryName(directory.path)
                    return (
                      <li key={directory.id}>
                        <label className="flex cursor-pointer items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            className="size-3.5 shrink-0 cursor-pointer accent-accent"
                            disabled={s.choosing}
                            checked={s.included.includes(directory.id)}
                            onChange={(e) => void s.toggleSource(directory, e.target.checked)}
                          />
                          <span className="min-w-0">
                            <span className="block">{name}</span>
                            {name !== directory.path && <span className="block font-mono text-xs text-faint">{directory.path}</span>}
                          </span>
                        </label>
                      </li>
                    )
                  })}
                </ul>
                <p className="text-xs text-muted">Confirm external folders when prompted. Originals stay unchanged.</p>
              </div>

              <div className="flex flex-col gap-4 border-t border-line pt-4">
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">What to include</h3>
                  <div role="radiogroup" aria-label="Output content" className="flex flex-col gap-1.5 text-sm">
                    {tools.annotations && (
                      <label className="flex cursor-pointer items-start gap-2">
                        <input type="radio" name="delivery-content" checked={s.content === 'both'} onChange={() => s.setContent('both')} className="mt-1 accent-accent" />
                        Images and YOLO labels
                      </label>
                    )}
                    <label className="flex cursor-pointer items-start gap-2">
                      <input type="radio" name="delivery-content" checked={s.content === 'images'} onChange={() => s.setContent('images')} className="mt-1 accent-accent" />
                      Images only
                    </label>
                    {tools.annotations && (
                      <label className="flex cursor-pointer items-start gap-2">
                        <input type="radio" name="delivery-content" checked={s.content === 'labels'} onChange={() => s.setContent('labels')} className="mt-1 accent-accent" />
                        YOLO labels only
                      </label>
                    )}
                  </div>
                  <p className="text-xs text-muted">
                    {s.content === 'images' ? 'Includes all images, even those awaiting review.' : 'Only reviewed images qualify. Images confirmed empty get an empty label file.'}
                  </p>
                </div>

                {(tools.processedImages || s.recipes.length > 0) && (
                  <div className="flex flex-col gap-2">
                    <label htmlFor={recipeSelectId} className="text-sm font-semibold">Preprocessing recipe</label>
                    <p className="text-xs text-muted">Each recipe runs once per image and transforms its boxes.</p>
                    <select id={recipeSelectId} value={s.selectedRecipe ? s.recipeId : ''} onChange={(e) => s.setRecipeId(e.target.value)} className={`${inputField} w-full`}>
                      <option value="">None (use originals)</option>
                      {s.recipes.map((entry) => (
                        <option key={entry.id} value={entry.id}>{entry.name} (version {entry.revision})</option>
                      ))}
                    </select>
                    {s.doubleProcessed && <p role="alert" className="text-xs text-warn">{s.blocked}</p>}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-3 border-t border-line pt-5">
                <h3 className="text-sm font-semibold">Naming &amp; layout</h3>
                <div className="grid grid-cols-1 gap-3">
                  <label className="flex flex-col gap-1 text-xs text-muted" htmlFor={folderNameId}>
                    Output folder name
                    <input id={folderNameId} type="text" maxLength={60} value={s.folderName} onChange={(e) => s.setFolderName(e.target.value)} placeholder="e.g. tea-leaves" className={`${inputField} text-fg`} />
                  </label>

                  <label className="flex flex-col gap-1 text-xs text-muted" htmlFor={layoutId}>
                    Folder layout
                    <select id={layoutId} value={s.layout} onChange={(e) => s.setLayout(e.target.value as DeliveryLayout)} className={`${inputField} text-fg`}>
                      <option value="flat">Flat (all in one folder)</option>
                      <option value="by-folder">Group by source folder</option>
                    </select>
                  </label>

                  <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                      <label className="text-muted" htmlFor={patternId}>Filename pattern</label>
                      <select aria-label="Insert token" value="" onChange={(e) => addToken(e.target.value)}
                        className="cursor-pointer rounded-md bg-panel py-1 text-accent-soft">
                        <option value="" disabled>Insert token</option>
                        {['{stem}', '{folder}', '{index}', '{index:04}'].map((token) => <option key={token}>{token}</option>)}
                      </select>
                    </div>
                    <input id={patternId} ref={patternInput} type="text" maxLength={120} value={s.pattern}
                      onChange={(e) => { setTokenError(false); s.setPattern(e.target.value) }}
                      placeholder="leaf_{index:04}" className={`${inputField} min-w-0 font-mono text-fg`} />
                    {tokenError && <p role="alert" className="text-xs text-danger-soft">The pattern can contain up to 120 characters.</p>}
                    {example && <p className="text-xs text-muted">Example <code>{example.outImagePath ?? example.outLabelPath}</code></p>}
                  </div>

                  <details>
                    <summary className="cursor-pointer text-xs font-medium text-muted">Advanced numbering</summary>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <label className="flex flex-col gap-1 text-xs text-muted">
                        Start at
                        <input type="number" min={0} max={999_999} value={s.startIndex} onChange={(e) => s.setStartIndex(Math.min(999_999, Math.max(0, Math.round(e.target.valueAsNumber || 0))))} className={`${inputField} text-fg`} />
                      </label>
                      <label className="flex flex-col gap-1 text-xs text-muted">
                        Padding
                        <input type="number" min={0} max={8} value={s.padding} onChange={(e) => s.setPadding(Math.min(8, Math.max(0, Math.round(e.target.valueAsNumber || 0))))} className={`${inputField} text-fg`} />
                      </label>
                    </div>
                  </details>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" disabled={s.savingDefaults || !s.pattern.trim() || !s.folderName.trim()} onClick={() => void s.saveAsDefaults()} className={`${btnSecondary} px-2.5 py-1 text-xs`}>
                      {s.savingDefaults ? 'Saving…' : 'Save as project default'}
                    </button>
                    {s.defaultsNote && <span role="status" className="text-xs text-muted">{s.defaultsNote}</span>}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-3 border-t border-line pt-5">
                <h3 className="text-sm font-semibold">Destination</h3>
                <div role="radiogroup" aria-label="Export destination" className="flex flex-col gap-1.5 text-sm">
                  <label className="flex cursor-pointer items-center gap-2">
                    <input type="radio" name="delivery-target" checked={s.targetKind === 'project'} onChange={() => s.setTargetKind('project')} className="accent-accent" />
                    Save in project
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input type="radio" name="delivery-target" checked={s.targetKind === 'folder'} onChange={() => s.setTargetKind('folder')} className="accent-accent" />
                    Save folder elsewhere
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input type="radio" name="delivery-target" checked={s.targetKind === 'zip'} onChange={() => s.setTargetKind('zip')} className="accent-accent" />
                    ZIP archive
                  </label>
                </div>

                {s.targetKind === 'project' ? (
                  <p className="text-xs text-muted">
                    Saves a new versioned folder inside this project’s workspace storage without overwriting earlier outputs.
                  </p>
                ) : s.targetKind === 'folder' ? (
                  <SaveFolder
                    project={project}
                    destination={s.destination}
                    disabled={s.choosing || s.running}
                    assignLink={<Link to={`/project/${project.id}/settings`} className="text-fg underline">Settings → Edit project</Link>}
                    onChoose={(start) => void s.chooseOutputFolder(start)}
                  />
                ) : (
                  <p className="text-xs text-muted">
                    Builds a verified archive on disk and streams the download directly to your browser.
                  </p>
                )}
              </div>
            </fieldset>
            <fieldset disabled={s.running} aria-label="Output preview" className="min-w-0 self-start p-4 lg:sticky lg:top-16">
              <DeliveryPreviewPanel
                projectId={project.id}
                editorVisible={editorVisible}
                content={s.content}
                folderName={s.folderName}
                zip={s.targetKind === 'zip'}
                pattern={s.pattern}
                padding={s.padding}
                preview={s.preview}
                previewing={s.previewing}
                hasSources={s.included.length > 0}
                error={s.previewError}
                resultName={s.resultName}
                confirmedAffected={s.confirmedAffected}
                skipProblems={s.skipProblems}
                onRefresh={s.refreshPreview}
                onResolveCollisions={s.setPattern}
                onConfirmedAffectedChange={s.setConfirmedAffected}
                onSkipProblemsChange={s.setSkipProblems}
              />
            </fieldset>
          </div>
          <div className="sticky bottom-0 z-10 flex max-h-36 flex-col gap-2 overflow-y-auto rounded-b-lg border-t border-line bg-panel px-4 py-3 [@media(max-height:480px)]:static [@media(max-height:480px)]:max-h-none">
            {s.error && <p role="alert" className="text-sm text-danger-soft">{s.error}</p>}
            {s.job.error && <p role="alert" className="text-sm text-danger-soft">{s.job.error}</p>}
            {!s.job.running && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p role="status" className="min-w-36 flex-1 text-xs text-muted">
                  {s.job.starting ? 'Starting export…' : s.choosing ? 'Confirm the folder in the picker…' :
                    s.blocked || (s.preview && `${count(s.preview.includedCount, 'image')} ready · estimated ${formatDeliveryBytes(s.preview.estimatedBytes)}`)}
                </p>
                {s.job.job && !s.job.starting && (
                  <button type="button" className="text-xs text-accent-soft underline"
                    onClick={() => document.getElementById(outcomeId)?.focus()}>
                    {s.job.job.state === 'completed' ? (s.job.job.result?.zipId ? 'View ZIP download' : 'View result') :
                      s.job.job.state === 'failed' ? 'Export failed' : 'Export cancelled'}
                  </button>
                )}
                <button type="button" disabled={!!s.blocked || s.choosing || s.running} onClick={() => void s.startExport()} className={btnPrimary}>
                  {s.targetKind === 'zip' ? 'Build ZIP' : s.targetKind === 'project' ? 'Save in project' : 'Export folder'}
                </button>
              </div>
            )}
            {s.job.running && s.job.job && (
              <div className="flex flex-col gap-2 rounded-md border border-line bg-field p-3">
                <p role="status" className="text-sm text-muted">
                  {s.job.job.state === 'cancelling' ? 'Cancelling…' : s.job.job.phase === 'write' ? 'Writing files…' : 'Checking files…'}
                  {s.job.job.total > 0 && ` (${s.job.job.done} / ${s.job.job.total})`}
                </p>
                <progress aria-label="Output export progress" value={s.job.job.total ? s.job.job.done : undefined} max={s.job.job.total || undefined} className="block h-1.5 w-full accent-accent" />
                <div>
                  <button type="button" className={btnSecondary} disabled={s.job.job.state === 'cancelling'} onClick={s.job.cancel}>Cancel</button>
                </div>
              </div>
            )}
          </div>
          <div id={outcomeId} tabIndex={-1} className="empty:hidden">
            {s.job.job?.state === 'cancelled' && (
              <p role="status" className="p-4 text-sm text-muted">Export cancelled. Earlier outputs and originals remain untouched.</p>
            )}

            {s.job.job?.state === 'failed' && (
              <p role="alert" className="p-4 text-sm text-danger-soft">{s.job.job.error}</p>
            )}

            {s.job.job?.state === 'completed' && s.job.job.result && (
              <div role="status" className="flex flex-col gap-2 rounded-md border border-accent/50 bg-field p-4 text-sm">
                <p className="font-medium">
                  Ready: {s.job.job.result.name} ({formatDeliveryBytes(s.job.job.result.totalBytes)})
                </p>
                <p className="text-xs text-muted">
                  {s.job.job.result.imageCount > 0 && `${count(s.job.job.result.imageCount, 'image')}`}
                  {s.job.job.result.imageCount > 0 && s.job.job.result.labelCount > 0 && ' · '}
                  {s.job.job.result.labelCount > 0 && `${count(s.job.job.result.labelCount, 'label file')} (${s.job.job.result.emptyLabelCount} empty)`}
                  {s.job.job.result.cutBoxes > 0 && ` · ${s.job.job.result.cutBoxes} clipped boxes`}
                  {s.job.job.result.droppedBoxes > 0 && ` · ${s.job.job.result.droppedBoxes} dropped boxes`}
                </p>
                {s.job.job.result.path && (
                  <p className="break-all font-mono text-xs text-faint">{s.job.job.result.path}</p>
                )}
                {s.job.job.result.target === 'zip' && s.job.job.result.zipId && (
                  <div className="pt-1">
                    <a
                      href={`/api/exports/deliveries/${encodeURIComponent(s.job.job.result.zipId)}/download`}
                      download={s.job.job.result.downloadName}
                      className={`${btnSecondary} max-w-full`}
                    >
                      <DownloadIcon width={15} height={15} />
                      Download {s.job.job.result.downloadName}
                    </a>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
