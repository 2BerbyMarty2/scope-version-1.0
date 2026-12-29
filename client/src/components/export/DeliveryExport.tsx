import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  defaultOutputSettings,
  type DeliveryContent,
  type DeliveryExportRequest,
  type DeliveryLayout,
  type DeliveryPreview,
  type DeliveryResult,
} from '@scope/shared/deliverySchema'
import { resolvePatternWithIndex } from '@scope/shared/deliveryNaming'
import { directoryName } from '@scope/shared/directories'
import type { Recipe } from '@scope/shared/recipe'
import type { Project, ProjectDirectory } from '@scope/shared/types'
import { isTabVisible, type OutputTools } from '@scope/shared/workflowSchema'
import { projectRequest, useProjectsStore } from '../../store/projects'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import { imageUrl, requestProjectImage } from '../annotate/ProjectImageList'
import { DownloadIcon } from '../ui/icons'
import { count } from './labels'
import { chooseDestination, SaveFolder, type Destination } from './SaveFolder'
import { useExportJob } from './useExportJob'

const PREVIEW_LIMIT = 40

const PROBLEM_REASONS = {
  missing: 'File not found',
  changed: 'Changed since it was labeled',
  unreadable: 'Cannot be read',
  invalid: 'Has an invalid box or class',
} as const

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function initialContent(project: Project, tools: OutputTools): DeliveryContent {
  const saved = project.outputDefaults?.content
  if (saved === 'both' && tools.annotations) return 'both'
  if (saved === 'labels' && tools.annotations) return 'labels'
  if (saved === 'images') return 'images'
  return tools.annotations ? 'both' : 'images'
}

// Organize and export processed images and/or YOLO label files to a versioned folder or streamed ZIP (Plan 18.3).
export function DeliveryExport({ project, tools }: { project: Project; tools: OutputTools }) {
  const updateProject = useProjectsStore((s) => s.updateProject)
  const readable = project.directories.filter((entry) => entry.access !== 'write')
  const defaults = project.outputDefaults ?? defaultOutputSettings(project.name)

  const [grants, setGrants] = useState<Record<string, string>>({})
  const [included, setIncluded] = useState<string[]>([])
  const [choosing, setChoosing] = useState(false)
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [recipeId, setRecipeId] = useState('')
  const [content, setContent] = useState<DeliveryContent>(() => initialContent(project, tools))
  const [folderName, setFolderName] = useState(defaults.folderName)
  const [layout, setLayout] = useState<DeliveryLayout>(defaults.layout)
  const [pattern, setPattern] = useState(defaults.pattern)
  const [startIndex, setStartIndex] = useState(defaults.startIndex)
  const [padding, setPadding] = useState(defaults.padding)
  const [skipProblems, setSkipProblems] = useState(false)
  const [confirmedAffected, setConfirmedAffected] = useState(false)
  const [targetKind, setTargetKind] = useState<'folder' | 'zip'>('folder')
  const [destination, setDestination] = useState<Destination>()
  const [preview, setPreview] = useState<DeliveryPreview>()
  const [previewing, setPreviewing] = useState(false)
  const [previewTick, setPreviewTick] = useState(0)
  const [error, setError] = useState('')
  const [savingDefaults, setSavingDefaults] = useState(false)
  const [defaultsNote, setDefaultsNote] = useState('')

  const job = useExportJob<DeliveryResult>(project.id, 'delivery')
  const running = job.running || job.starting
  const editorVisible = isTabVisible(project, 'editor')
  const active = useRef(true)
  const held = useRef(new Set<string>())
  const folderNameId = useId()
  const patternId = useId()
  const layoutId = useId()
  const recipeSelectId = useId()

  const release = (grant: string) => void fetch(imageUrl('grant', { grant }), { method: 'DELETE', keepalive: true }).catch(() => {})
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      for (const grant of held.current) release(grant)
      held.current.clear()
    }
  }, [])

  // Auto-restore already remembered readable folders so the user can preview immediately.
  useEffect(() => {
    let current = true
    void (async () => {
      const { directories } = await requestProjectImage<{ directories: string[] }>('remembered', { project: project.id })
      for (const directory of readable.filter((entry) => directories.includes(entry.id))) {
        const { grant } = await requestProjectImage<{ grant?: string }>('restore', { project: project.id, directory: directory.id }, { method: 'POST' })
        if (!grant) continue
        if (!current) return release(grant)
        held.current.add(grant)
        setGrants((all) => ({ ...all, [directory.id]: grant }))
        setIncluded((list) => list.includes(directory.id) ? list : [...list, directory.id])
      }
    })().catch(() => { /* User can still tick folders manually. */ })
    return () => { current = false }
  }, [project.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let current = true
    projectRequest<Recipe[]>(`/${encodeURIComponent(project.id)}/recipes`).then(
      (list) => { if (current) setRecipes(list) },
      () => {},
    )
    return () => { current = false }
  }, [project.id])

  const selectedRecipe = recipes.find((entry) => entry.id === recipeId)

  // Live preview of source selection, naming, collisions and transformed boxes.
  useEffect(() => {
    setPreview(undefined)
    setConfirmedAffected(false)
    if (!included.length) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setPreviewing(true)
      setError('')
      void requestProjectImage<DeliveryPreview>('delivery-preview', {}, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          project: project.id,
          sources: included.map((directory) => ({ directory, grant: grants[directory] })),
          content,
          recipe: selectedRecipe ? { id: selectedRecipe.id, revision: selectedRecipe.revision } : null,
          folderName,
          layout,
          pattern,
          startIndex,
          padding,
          skipProblems,
        }),
      }).then((reply) => {
        if (!controller.signal.aborted) setPreview(reply)
      }).catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not preview output.')
      }).finally(() => {
        if (!controller.signal.aborted) setPreviewing(false)
      })
    }, 180)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [included, project.id, content, selectedRecipe, folderName, layout, pattern, startIndex, padding, skipProblems, previewTick]) // eslint-disable-line react-hooks/exhaustive-deps

  async function confirmSource(directory: ProjectDirectory) {
    setError('')
    if (grants[directory.id]) return true
    setChoosing(true)
    try {
      const restored = (await requestProjectImage<{ grant?: string }>('restore', { project: project.id, directory: directory.id }, { method: 'POST' })).grant
      const grant = restored ?? (await requestProjectImage<{ grant: string }>('choose', { path: directory.path }, { method: 'POST' })).grant
      if (!active.current) {
        release(grant)
        return false
      }
      held.current.add(grant)
      setGrants((all) => ({ ...all, [directory.id]: grant }))
      return true
    } catch (failure) {
      if (active.current) setError(failure instanceof Error ? failure.message : 'Could not confirm the folder.')
      return false
    } finally {
      if (active.current) setChoosing(false)
    }
  }

  async function chooseOutputFolder(start?: string) {
    setError('')
    setChoosing(true)
    try {
      const chosen = await chooseDestination(start)
      if (!chosen) return
      if (!active.current) return release(chosen.grant)
      if (destination) {
        held.current.delete(destination.grant)
        release(destination.grant)
      }
      held.current.add(chosen.grant)
      setDestination(chosen)
    } catch (failure) {
      if (active.current) setError(failure instanceof Error ? failure.message : 'Could not confirm the destination folder.')
    } finally {
      if (active.current) setChoosing(false)
    }
  }

  async function saveAsDefaults() {
    if (savingDefaults || !folderName.trim() || !pattern.trim()) return
    setSavingDefaults(true)
    setDefaultsNote('')
    const ok = await updateProject(project.id, {
      outputDefaults: {
        folderName: folderName.trim(),
        layout,
        pattern: pattern.trim(),
        startIndex,
        padding,
        content,
      },
    })
    setSavingDefaults(false)
    setDefaultsNote(ok ? 'Saved as project defaults.' : 'Could not save defaults.')
  }

  const needsAffectedConfirm = Boolean(preview && content !== 'images' && preview.affectedImages.length > 0 && !confirmedAffected)
  const blocked =
    !included.length ? 'Select at least one source folder.'
    : previewing || !preview ? 'Preparing preview…'
    : preview.folderError ? preview.folderError
    : preview.patternError ? preview.patternError
    : preview.collisions.length > 0 ? 'Resolve duplicate filenames before exporting.'
    : !preview.includedCount ? (content === 'images' ? 'No images found in the selected folders.' : 'No reviewed images found. Review images in the editor or choose Images only.')
    : preview.problemCount > 0 && !skipProblems ? 'Fix images with problems or skip them.'
    : needsAffectedConfirm ? 'Review affected images and confirm before exporting transformed labels.'
    : !preview.valid ? 'Fix filename errors in the preview.'
    : targetKind === 'folder' && !destination ? 'Choose where to save the output folder.'
    : ''

  async function startExport() {
    if (!preview || blocked) return
    setError('')
    const request: DeliveryExportRequest = {
      project: project.id,
      sources: included.map((directory) => ({ directory, grant: grants[directory] })),
      content,
      recipe: selectedRecipe ? { id: selectedRecipe.id, revision: selectedRecipe.revision } : null,
      folderName: folderName.trim(),
      layout,
      pattern: pattern.trim(),
      startIndex,
      padding,
      skipProblems,
      confirmedAffectedReview: confirmedAffected,
      target: targetKind === 'folder' ? { kind: 'folder', grant: destination!.grant } : { kind: 'zip' },
      expectedItems: preview.items.map((item) => ({
        directory: item.directory,
        name: item.sourceName,
        fingerprint: item.fingerprint,
        outStem: item.outStem,
        outSubdir: item.outSubdir,
      })),
    }
    await job.start('deliveries', request)
  }

  return (
    <section id="organize" aria-labelledby="delivery-export-heading" className="flex flex-col gap-4">
      <div>
        <h2 id="delivery-export-heading" className="text-base font-semibold tracking-tight">Organize &amp; export files</h2>
        <p className="text-sm text-muted">
          Name, organize and export images, YOLO labels, or both into a clean folder or streamed ZIP archive.
        </p>
      </div>

      {!readable.length ? (
        <p className="rounded-lg border border-dashed border-line px-6 py-10 text-center text-sm text-muted">
          Assign a readable folder of images on <Link to={`/project/${project.id}#project-directories-heading`} className="text-fg underline">Overview</Link> first.
        </p>
      ) : (
        <div className="flex flex-col gap-6 rounded-lg border border-line bg-panel p-5">
          <fieldset disabled={running} className="flex min-w-0 flex-col gap-6">
            {/* 1. Source folders */}
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">Source folders</h3>
              <p className="text-xs text-muted">Files are sorted reproducibly by relative path. Originals are never modified.</p>
              <ul className="flex flex-col gap-2">
                {readable.map((directory) => (
                  <li key={directory.id}>
                    <label className="flex cursor-pointer items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="size-3.5 shrink-0 cursor-pointer accent-accent"
                        disabled={choosing}
                        checked={included.includes(directory.id)}
                        onChange={async (e) => {
                          if (!e.target.checked) {
                            const old = grants[directory.id]
                            if (old) {
                              held.current.delete(old)
                              release(old)
                              setGrants(({ [directory.id]: _, ...rest }) => rest)
                            }
                            setIncluded((list) => list.filter((id) => id !== directory.id))
                            return
                          }
                          if (await confirmSource(directory)) {
                            setIncluded((list) => (list.includes(directory.id) ? list : [...list, directory.id]))
                          }
                        }}
                      />
                      <span className="min-w-0">
                        <span className="block truncate">{directoryName(directory.path)}</span>
                        <span className="block truncate font-mono text-xs text-faint" title={directory.path}>{directory.path}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>

            {/* 2. Output content & recipe */}
            <div className="grid grid-cols-1 gap-4 border-t border-line pt-5 md:grid-cols-2">
              <div className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold">What to include</h3>
                <div role="radiogroup" aria-label="Output content" className="flex flex-col gap-1.5 text-sm">
                  {tools.annotations && (
                    <label className="flex cursor-pointer items-start gap-2">
                      <input type="radio" name="delivery-content" checked={content === 'both'} onChange={() => setContent('both')} className="mt-1 accent-accent" />
                      <span>
                        <span className="block font-medium">Images and YOLO labels</span>
                        <span className="block text-xs text-muted">Reviewed images, confirmed empty files, classes.txt and manifest.json.</span>
                      </span>
                    </label>
                  )}
                  <label className="flex cursor-pointer items-start gap-2">
                    <input type="radio" name="delivery-content" checked={content === 'images'} onChange={() => setContent('images')} className="mt-1 accent-accent" />
                    <span>
                      <span className="block font-medium">Images only</span>
                      <span className="block text-xs text-muted">All selected images; works without reviews or classes.</span>
                    </span>
                  </label>
                  {tools.annotations && (
                    <label className="flex cursor-pointer items-start gap-2">
                      <input type="radio" name="delivery-content" checked={content === 'labels'} onChange={() => setContent('labels')} className="mt-1 accent-accent" />
                      <span>
                        <span className="block font-medium">YOLO labels only</span>
                        <span className="block text-xs text-muted">Label files, classes.txt and manifest with matching image filenames and dimensions.</span>
                      </span>
                    </label>
                  )}
                </div>
              </div>

              {(tools.processedImages || recipes.length > 0) && (
                <div className="flex flex-col gap-2">
                  <label htmlFor={recipeSelectId} className="text-sm font-semibold">Preprocessing recipe</label>
                  <p className="text-xs text-muted">Pin a saved recipe version. Applied once per image; boxes transform with the pixels.</p>
                  <select
                    id={recipeSelectId}
                    value={selectedRecipe ? recipeId : ''}
                    onChange={(e) => setRecipeId(e.target.value)}
                    className={`${inputField} w-full`}
                  >
                    <option value="">None (use originals)</option>
                    {recipes.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.name} (version {entry.revision})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* 3. Organize & naming */}
            <div className="flex flex-col gap-3 border-t border-line pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">Naming &amp; layout</h3>
                  <p className="text-xs text-muted">
                    Tokens: <code className="text-fg">{'{stem}'}</code>, <code className="text-fg">{'{folder}'}</code>, <code className="text-fg">{'{index}'}</code>, <code className="text-fg">{'{index:04}'}</code>.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {defaultsNote && <span role="status" className="text-xs text-muted">{defaultsNote}</span>}
                  <button type="button" disabled={savingDefaults} onClick={() => void saveAsDefaults()} className={`${btnSecondary} px-2.5 py-1 text-xs`}>
                    {savingDefaults ? 'Saving…' : 'Save as project default'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="flex flex-col gap-1 text-xs text-muted" htmlFor={folderNameId}>
                  Output folder name
                  <input
                    id={folderNameId}
                    type="text"
                    maxLength={60}
                    value={folderName}
                    onChange={(e) => setFolderName(e.target.value)}
                    placeholder="e.g. tea-leaves"
                    className={`${inputField} text-fg`}
                  />
                </label>

                <label className="flex flex-col gap-1 text-xs text-muted" htmlFor={layoutId}>
                  Folder layout
                  <select
                    id={layoutId}
                    value={layout}
                    onChange={(e) => setLayout(e.target.value as DeliveryLayout)}
                    className={`${inputField} text-fg`}
                  >
                    <option value="flat">Flat (all in one folder)</option>
                    <option value="by-folder">Group by source folder</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-xs text-muted" htmlFor={patternId}>
                  Filename pattern
                  <input
                    id={patternId}
                    type="text"
                    maxLength={120}
                    value={pattern}
                    onChange={(e) => setPattern(e.target.value)}
                    placeholder="leaf_{index:04}"
                    className={`${inputField} font-mono text-fg`}
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1 text-xs text-muted">
                    Start at
                    <input
                      type="number"
                      min={0}
                      max={999_999}
                      value={startIndex}
                      onChange={(e) => setStartIndex(Math.max(0, Math.round(e.target.valueAsNumber || 0)))}
                      className={`${inputField} text-fg`}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-muted">
                    Padding
                    <input
                      type="number"
                      min={0}
                      max={8}
                      value={padding}
                      onChange={(e) => setPadding(Math.min(8, Math.max(0, Math.round(e.target.valueAsNumber || 0))))}
                      className={`${inputField} text-fg`}
                    />
                  </label>
                </div>
              </div>
            </div>

            {/* 4. Live preview */}
            {included.length > 0 && (
              <div className="flex flex-col gap-3 rounded-md border border-line bg-field p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p role="status" className="text-sm font-medium">
                    {previewing ? 'Updating preview…' : preview ? (
                      <>
                        {count(preview.includedCount, 'image')} ready · estimated {formatBytes(preview.estimatedBytes)}
                        {content !== 'images' && (
                          <span className="font-normal text-muted">
                            {' '}({preview.labeledCount} with boxes, {preview.emptyCount} confirmed empty
                            {preview.unreviewedCount > 0 ? `, ${preview.unreviewedCount} unreviewed excluded` : ''})
                          </span>
                        )}
                      </>
                    ) : 'Preview unavailable'}
                  </p>
                  <button type="button" onClick={() => setPreviewTick((t) => t + 1)} className={`${btnSecondary} px-2 py-1 text-xs`}>
                    Refresh preview
                  </button>
                </div>

                {preview?.folderError && <p role="alert" className="text-sm text-danger-soft">{preview.folderError}</p>}
                {preview?.patternError && <p role="alert" className="text-sm text-danger-soft">{preview.patternError}</p>}

                {preview && preview.collisions.length > 0 && (
                  <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-danger/40 bg-panel p-3 text-sm">
                    <p className="text-danger-soft">
                      {count(preview.collisions.length, 'filename collision')} detected (duplicate or case-insensitive stems).
                    </p>
                    <button
                      type="button"
                      onClick={() => setPattern(resolvePatternWithIndex(pattern, padding))}
                      className={`${btnSecondary} px-2.5 py-1 text-xs`}
                    >
                      Resolve with numbering
                    </button>
                  </div>
                )}

                {preview && content !== 'images' && preview.affectedImages.length > 0 && (
                  <div className="space-y-2 rounded-md border border-warn/40 bg-panel p-3 text-sm">
                    <p className="font-medium text-warn">
                      Preprocessing modifies boxes on {count(preview.affectedImages.length, 'image')} ({preview.cutBoxes} clipped, {preview.droppedBoxes} dropped).
                    </p>
                    <ul className="max-h-32 space-y-1 overflow-y-auto text-xs text-muted">
                      {preview.affectedImages.map((img) => (
                        <li key={`${img.directory}/${img.name}`}>
                          {editorVisible ? (
                            <Link
                              to={`/project/${project.id}/annotation?${new URLSearchParams({ directory: img.directory, image: img.name, panel: 'preprocess' })}`}
                              className="text-fg underline"
                            >
                              {img.sourceFolder}/{img.name}
                            </Link>
                          ) : `${img.sourceFolder}/${img.name}`}
                          : {img.cutBoxes} clipped, {img.droppedBoxes} dropped
                        </li>
                      ))}
                    </ul>
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-fg">
                      <input
                        type="checkbox"
                        checked={confirmedAffected}
                        onChange={(e) => setConfirmedAffected(e.target.checked)}
                        className="size-3.5 accent-accent"
                      />
                      I have reviewed the affected images and want to export these transformed labels.
                    </label>
                  </div>
                )}

                {preview && preview.problemCount > 0 && (
                  <div className="space-y-2 rounded-md border border-warn/40 bg-panel p-3 text-xs text-muted">
                    <p className="font-medium text-warn">{count(preview.problemCount, 'image')} with a problem.</p>
                    <ul className="max-h-28 overflow-y-auto">
                      {preview.problems.map((p) => (
                        <li key={`${p.directory}/${p.name}`}>
                          {p.sourceFolder}/{p.name}: {PROBLEM_REASONS[p.reason]}
                        </li>
                      ))}
                    </ul>
                    <label className="flex cursor-pointer items-center gap-2 text-fg">
                      <input type="checkbox" checked={skipProblems} onChange={(e) => setSkipProblems(e.target.checked)} className="size-3.5 accent-accent" />
                      Skip images with problems
                    </label>
                  </div>
                )}

                {preview && preview.items.length > 0 && (
                  <div className="overflow-x-auto rounded border border-line bg-panel">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-line text-muted">
                        <tr>
                          <th className="px-3 py-2 font-medium">Source</th>
                          <th className="px-3 py-2 font-medium">Output path</th>
                          <th className="px-3 py-2 font-medium">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {preview.items.slice(0, PREVIEW_LIMIT).map((item) => (
                          <tr key={`${item.directory}:${item.sourceName}`} className={item.error ? 'bg-danger/10' : undefined}>
                            <td className="px-3 py-1.5 font-mono text-muted">
                              {item.sourceFolder}/{item.sourceName}
                            </td>
                            <td className="px-3 py-1.5 font-mono text-fg">
                              {item.outImagePath && <div>{folderName.trim() || 'output'}-v1/{item.outImagePath}</div>}
                              {item.outLabelPath && <div className="text-muted">{folderName.trim() || 'output'}-v1/{item.outLabelPath}</div>}
                              {item.error && <div className="font-sans text-danger-soft">{item.error}</div>}
                            </td>
                            <td className="px-3 py-1.5 text-muted">
                              {item.outWidth}×{item.outHeight}
                              {content !== 'images' && ` · ${item.boxCount === 0 ? 'empty' : count(item.boxCount, 'box', 'boxes')}`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {preview.items.length > PREVIEW_LIMIT && (
                      <p className="border-t border-line px-3 py-2 text-xs text-faint">
                        Showing first {PREVIEW_LIMIT} of {preview.items.length} files.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 5. Destination target */}
            <div className="flex flex-col gap-3 border-t border-line pt-5">
              <h3 className="text-sm font-semibold">Destination</h3>
              <div role="radiogroup" aria-label="Export destination" className="flex flex-wrap gap-4 text-sm">
                <label className="flex cursor-pointer items-center gap-2">
                  <input type="radio" name="delivery-target" checked={targetKind === 'folder'} onChange={() => setTargetKind('folder')} className="accent-accent" />
                  Save folder elsewhere
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input type="radio" name="delivery-target" checked={targetKind === 'zip'} onChange={() => setTargetKind('zip')} className="accent-accent" />
                  Download ZIP
                </label>
              </div>

              {targetKind === 'folder' ? (
                <SaveFolder
                  project={project}
                  destination={destination}
                  disabled={choosing || running}
                  assignLink={<Link to={`/project/${project.id}#project-directories-heading`} className="text-fg underline">Assign directories</Link>}
                  onChoose={(start) => void chooseOutputFolder(start)}
                />
              ) : (
                <p className="text-xs text-muted">
                  Builds a verified archive on disk and streams the download directly to your browser.
                </p>
              )}
            </div>
          </fieldset>

          {error && <p role="alert" className="text-sm text-danger-soft">{error}</p>}
          {job.error && <p role="alert" className="text-sm text-danger-soft">{job.error}</p>}

          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
            <button
              type="button"
              disabled={!!blocked || choosing || running}
              onClick={() => void startExport()}
              className={btnPrimary}
            >
              {targetKind === 'zip' ? 'Build ZIP' : 'Export folder'}
            </button>
            {blocked && !running && <p className="text-sm text-muted">{blocked}</p>}
          </div>

          {job.running && job.job && (
            <div className="flex flex-col gap-2 rounded-md border border-line bg-field p-3">
              <p role="status" className="text-sm text-muted">
                {job.job.state === 'cancelling' ? 'Cancelling…' : job.job.phase === 'write' ? 'Writing files…' : 'Checking files…'}
                {job.job.total > 0 && ` (${job.job.done} / ${job.job.total})`}
              </p>
              <progress aria-label="Output export progress" value={job.job.total ? job.job.done : undefined} max={job.job.total || undefined} className="block h-1.5 w-full accent-accent" />
              <div>
                <button type="button" className={btnSecondary} disabled={job.job.state === 'cancelling'} onClick={job.cancel}>Cancel</button>
              </div>
            </div>
          )}

          {job.job?.state === 'cancelled' && (
            <p role="status" className="text-sm text-muted">Export cancelled. Earlier outputs and originals remain untouched.</p>
          )}

          {job.job?.state === 'failed' && (
            <p role="alert" className="text-sm text-danger-soft">{job.job.error}</p>
          )}

          {job.job?.state === 'completed' && job.job.result && (
            <div role="status" className="flex flex-col gap-2 rounded-md border border-accent/50 bg-field p-4 text-sm">
              <p className="font-medium">
                Ready: {job.job.result.name} ({formatBytes(job.job.result.totalBytes)})
              </p>
              <p className="text-xs text-muted">
                {job.job.result.imageCount > 0 && `${count(job.job.result.imageCount, 'image')}`}
                {job.job.result.imageCount > 0 && job.job.result.labelCount > 0 && ' · '}
                {job.job.result.labelCount > 0 && `${count(job.job.result.labelCount, 'label file')} (${job.job.result.emptyLabelCount} empty)`}
                {job.job.result.cutBoxes > 0 && ` · ${job.job.result.cutBoxes} clipped boxes`}
                {job.job.result.droppedBoxes > 0 && ` · ${job.job.result.droppedBoxes} dropped boxes`}
              </p>
              {job.job.result.path && (
                <p className="break-all font-mono text-xs text-faint">{job.job.result.path}</p>
              )}
              {job.job.result.target === 'zip' && job.job.result.zipId && (
                <div className="pt-1">
                  <a
                    href={`/api/exports/deliveries/${encodeURIComponent(job.job.result.zipId)}/download`}
                    download={job.job.result.downloadName}
                    className={btnPrimary}
                  >
                    <DownloadIcon width={15} height={15} />
                    Download {job.job.result.downloadName}
                  </a>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
