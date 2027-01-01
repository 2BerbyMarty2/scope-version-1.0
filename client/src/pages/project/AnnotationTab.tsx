import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { managedDirectoryId } from '@scope/shared/managedDataSchema'
import { computePreviewStyle, type PipelineStep } from '@scope/shared/preprocessSteps'
import type { Recipe } from '@scope/shared/recipe'
import { editorTabLabel, effectiveEditorTools } from '@scope/shared/workflowSchema'
import { AnnotationCanvas } from '../../components/annotate/AnnotationCanvas'
import { AnnotationList } from '../../components/annotate/AnnotationList'
import { BoxInspector } from '../../components/annotate/BoxInspector'
import { CanvasIcon, type CanvasTool } from '../../components/annotate/CanvasTools'
import { ClassesPanel } from '../../components/annotate/ClassesPanel'
import { ProjectImageList, type ImageSelection } from '../../components/annotate/ProjectImageList'
import { createBox } from '../../components/annotate/types'
import { useAnnotationDocument } from '../../components/annotate/useAnnotationDocument'
import { toolButton, ZoomViewport } from '../../components/annotate/ZoomViewport'
import { FolderRun } from '../../components/preprocess/FolderRun'
import { LabelOverlay } from '../../components/preprocess/LabelOverlay'
import { PreprocessPanel } from '../../components/preprocess/PreprocessPanel'
import { RecipeBar } from '../../components/preprocess/RecipeBar'
import { useProcessedImage } from '../../components/preprocess/useProcessedImage'
import { DirectoryMenu } from '../../components/projects/DirectoryMenu'
import { SuggestionOverlay } from '../../components/suggest/SuggestionOverlay'
import { SuggestionPanel } from '../../components/suggest/SuggestionPanel'
import { useSuggestions } from '../../components/suggest/useSuggestions'
import { readableSources, sourceStoragePath, useManagedDatasets } from '../../hooks/useManagedDatasets'
import { btnPrimary, btnSecondary } from '../../styles'
import { useProject } from './useProject'

type ToolsTab = 'images' | 'annotate' | 'preprocess'
const TOOLS_TABS: { id: ToolsTab; label: string }[] = [
  { id: 'images', label: 'Images' },
  { id: 'annotate', label: 'Annotate' },
  { id: 'preprocess', label: 'Preprocess' },
]

function BoxReport({ boxes, dropped }: { boxes: { clipped: boolean }[]; dropped: number }) {
  const cut = boxes.filter((box) => box.clipped).length
  if (!cut && !dropped) return null
  const count = (value: number) => `${value} ${value === 1 ? 'box' : 'boxes'}`
  return (
    <p className="text-warn">
      {[cut && `${count(cut)} cut off at the edge.`, dropped && `${count(dropped)} no longer in the image.`].filter(Boolean).join(' ')}
    </p>
  )
}

export function AnnotationTab() {
  const project = useProject()
  return <AnnotationWorkspace key={project.id} />
}

function AnnotationWorkspace() {
  const project = useProject()
  const editorTools = effectiveEditorTools(project.workflow)
  const headingLabel = editorTabLabel(project.workflow)
  const visibleToolsTabs = TOOLS_TABS.filter((entry) =>
    entry.id === 'images' ||
    (entry.id === 'annotate' && editorTools.boxes) ||
    (entry.id === 'preprocess' && editorTools.preprocess),
  )

  const [searchParams, setSearchParams] = useSearchParams()
  const requestedDataset = searchParams.get('dataset')
  const [linked, setLinked] = useState(() => ({
    directory: requestedDataset ? managedDirectoryId(requestedDataset) : searchParams.get('directory'),
    image: searchParams.get('image'),
  }))
  const requestedPanel = searchParams.get('panel')
  const [tab, setTab] = useState<ToolsTab>(() => {
    if (requestedPanel === 'preprocess' && editorTools.preprocess) return 'preprocess'
    if (requestedPanel === 'annotate' && editorTools.boxes) return 'annotate'
    return 'images'
  })

  const [tool, setTool] = useState<CanvasTool>('draw')
  const [hidden, setHidden] = useState(new Set<string>())
  const [visible, setVisible] = useState(true)
  const [imageCount, setImageCount] = useState<number>()
  const [directoryId, setDirectoryId] = useState(linked.directory ?? project.defaultImageDirectoryId ?? '')
  const [selection, setSelection] = useState<ImageSelection>()
  const [neighbors, setNeighbors] = useState<{ grant: string; name: string }[]>([])
  const [folderGrant, setFolderGrant] = useState('')
  const [menuSlot, setMenuSlot] = useState<HTMLDivElement | null>(null)
  const [barSlot, setBarSlot] = useState<HTMLDivElement | null>(null)
  const [advance, setAdvance] = useState(0)
  const [practice, setPractice] = useState(false)
  const [steps, setSteps] = useState<PipelineStep[]>([])
  const [recipe, setRecipe] = useState<Recipe>()
  const [showOriginal, setShowOriginal] = useState(false)
  const [showBoxes, setShowBoxes] = useState(true)
  const refs = useRef<Partial<Record<ToolsTab, HTMLButtonElement | null>>>({})


  useEffect(() => {
    if (requestedDataset) setDirectoryId(managedDirectoryId(requestedDataset))
  }, [requestedDataset])
  useEffect(() => {
    if (requestedPanel === 'preprocess' && editorTools.preprocess) setTab('preprocess')
    else if (requestedPanel === 'annotate' && editorTools.boxes) setTab('annotate')
  }, [requestedPanel, editorTools.boxes, editorTools.preprocess])
  useEffect(() => {
    if (searchParams.has('image') || searchParams.has('panel') || searchParams.has('dataset')) setSearchParams({}, { replace: true })
  }, [searchParams, setSearchParams])
  useEffect(() => {
    if (!visibleToolsTabs.some((entry) => entry.id === tab)) {
      setTab(visibleToolsTabs[0]?.id ?? 'images')
    }
  }, [tab, visibleToolsTabs])

  const managedDatasets = useManagedDatasets(project.id)
  const readableDirectories = readableSources(project, managedDatasets)
  const directory = readableDirectories.find((d) => d.id === directoryId)
  const bumpAdvance = useCallback(() => setAdvance((value) => value + 1), [])
  const handleSwap = useCallback(() => {
    setVisible(true)
    setHidden(new Set())
  }, [])
  const handleReturnToDisplayed = useCallback((displayed: ImageSelection) => {
    setSelection(displayed)
  }, [])

  const doc = useAnnotationDocument({
    projectId: project.id,
    directoryId,
    storagePath: directory ? sourceStoragePath(directory) : undefined,
    selection,
    practice,
    boxesEnabled: editorTools.boxes,
    annotateTabActive: tab === 'annotate',
    neighbors,
    onAdvance: bumpAdvance,
    onSwap: handleSwap,
    onReturnToDisplayed: handleReturnToDisplayed,
  })

  const selectedBox = doc.boxes.find((box) => box.id === doc.selectedBoxId)
  const activeSource = doc.ready && doc.saved && doc.displayedSelection
    ? { grant: doc.displayedSelection.grant, name: doc.displayedSelection.name, fingerprint: doc.saved.fingerprint }
    : undefined
  const preview = useProcessedImage(
    editorTools.preprocess && tab === 'preprocess' ? activeSource : undefined,
    steps,
    doc.boxes,
  )
  const processed = tab !== 'preprocess' || showOriginal ? undefined : preview.processed
  const suggestions = useSuggestions(
    editorTools.suggestions && editorTools.boxes ? activeSource : undefined,
  )

  function toggleBox(id: string) {
    const next = new Set(hidden)
    if (next.has(id)) next.delete(id)
    else {
      next.add(id)
      if (doc.selectedBoxId === id) doc.setSelectedBoxId(null)
    }
    setHidden(next)
  }

  const lastImage = selection && imageCount !== undefined && selection.index >= imageCount - 1
  function onKeyDown(e: KeyboardEvent) {
    const ids = visibleToolsTabs.map((t) => t.id)
    const at = ids.indexOf(tab)
    const next =
      e.key === 'ArrowRight' ? ids[(at + 1) % ids.length]
      : e.key === 'ArrowLeft' ? ids[(at - 1 + ids.length) % ids.length]
      : e.key === 'Home' ? ids[0]
      : e.key === 'End' ? ids[ids.length - 1]
      : null
    if (!next) return
    e.preventDefault()
    setTab(next)
    refs.current[next]?.focus()
  }

  return (
    <div className="flex flex-col gap-3 lg:h-full">
      <h2 className="sr-only">{headingLabel}</h2>

      <section className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row">
        <div className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-line bg-panel lg:min-h-0 lg:flex-1">
          <div className="relative flex h-[70vh] min-w-0 items-center justify-center overflow-hidden bg-canvas lg:h-auto lg:min-h-0 lg:flex-1">
            {(doc.loadStage === 'bar' || doc.loadStage === 'status') && (
              <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 z-30 h-0.5 overflow-hidden bg-accent/15">
                <div className="scope-load-bar h-full bg-accent-soft" />
              </div>
            )}
            {doc.loadStage === 'status' && doc.pendingSelection && (
              <div
                role="status"
                aria-live="polite"
                className="pointer-events-none absolute bottom-3 left-1/2 z-30 -translate-x-1/2 rounded-full border border-line bg-panel/95 px-3 py-1 text-xs text-muted shadow-lg backdrop-blur"
              >
                Loading {doc.pendingSelection.name}…
              </div>
            )}
            {doc.failedTarget && (
              <div
                role="alert"
                className="absolute inset-x-4 top-3 z-30 mx-auto flex max-w-xl flex-wrap items-center justify-between gap-2 rounded-lg border border-danger/50 bg-panel/95 px-3.5 py-2.5 text-xs shadow-xl backdrop-blur"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-danger-soft">Could not open {doc.failedTarget.selection.name}</p>
                  <p className="truncate text-muted">{doc.failedTarget.message}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button type="button" onClick={doc.retryLoad} className={`${btnPrimary} px-2.5 py-1 text-xs`}>
                    Retry
                  </button>
                  {doc.displayedSelection && (
                    <button type="button" onClick={doc.returnToDisplayed} className={`${btnSecondary} px-2.5 py-1 text-xs`}>
                      Return to {doc.displayedSelection.name}
                    </button>
                  )}
                </div>
              </div>
            )}

            {editorTools.boxes && tab === 'annotate' && !doc.heldDraft && ((doc.image && doc.loaded && doc.failedUrl !== doc.image.url) || practice) ? (
              <AnnotationCanvas
                locked={!doc.editable}
                image={doc.image && doc.loaded && { ...doc.image, width: doc.loaded.width, height: doc.loaded.height }}
                tool={tool} chooseTool={(next) => {
                  setTool(next)
                  if (next !== 'pan') setVisible(true)
                }}
                hidden={hidden} visible={visible} toggleVisible={() => setVisible(!visible)}
                view={doc.view}
                onViewChange={doc.setView}
                toolbar={
                  <div role="group" aria-label="History" className="flex items-center gap-1">
                    <button type="button" className={toolButton} title="Undo (Ctrl/Cmd+Z)" aria-keyshortcuts="Control+Z Meta+Z"
                      disabled={!doc.editable || !doc.history.past.length || doc.gestureActive} onClick={doc.undo} aria-label="Undo"><CanvasIcon name="undo" /></button>
                    <button type="button" className={toolButton} title="Redo (Shift+Ctrl/Cmd+Z or Ctrl+Y)" aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
                      disabled={!doc.editable || !doc.history.future.length || doc.gestureActive} onClick={doc.redo} aria-label="Redo"><CanvasIcon name="redo" /></button>
                  </div>
                }
                onGestureChange={doc.changeGesture}
                onImageError={doc.image ? () => doc.setFailedUrl(doc.image!.url) : undefined}
                boxes={doc.boxes}
                classes={doc.classes}
                currentClassId={doc.currentClassId}
                selectedId={doc.selectedBoxId}
                hoveredId={doc.hoveredBoxId}
                onAdd={doc.addBox}
                onUpdate={doc.updateBox}
                onSelect={doc.setSelectedBoxId}
                onRemove={doc.removeBox}
                onHover={doc.setHoveredBoxId}
                overlay={editorTools.suggestions && doc.saved && <SuggestionOverlay suggestions={suggestions} classes={doc.classes} boxes={doc.boxes} />}
              />
            ) : doc.image && doc.loaded && doc.failedUrl !== doc.image.url ? (
              <ZoomViewport name={doc.image.name} view={doc.view} onViewChange={doc.setView} size={processed ?? doc.loaded}>
                <img src={processed?.url ?? doc.image.url} alt={processed ? `${doc.image.name} after preprocessing` : doc.image.name}
                  onError={processed ? undefined : () => doc.setFailedUrl(doc.image!.url)} draggable={false} className="absolute inset-0 size-full" />
                {(tab !== 'preprocess' || showBoxes) && !doc.heldDraft && <LabelOverlay boxes={processed?.boxes ?? doc.boxes} classes={doc.classes} />}
              </ZoomViewport>
            ) : doc.image && doc.failedUrl === doc.image.url ? (
              <p role="alert" className="text-sm text-danger-soft">Could not open {doc.image.name}. Choose another image or confirm folder access again.</p>
            ) : selection ? (
              <div className="size-full bg-canvas" />
            ) : practice ? (
              <div className="w-full max-w-2xl space-y-2">
                {tab === 'preprocess' && <p className="text-xs font-medium text-warn">Practice sample: approximate CSS preview, not the real preprocessing result</p>}
                <div style={tab === 'preprocess' ? computePreviewStyle(steps) : undefined} className="grid aspect-[4/3] w-full place-items-center rounded-md bg-field text-sm text-muted">Sample image</div>
              </div>
            ) : (
              <div className="text-center">
                <p className="mb-3 text-sm text-muted">Select an image in the Images tab.</p>
                <button
                  type="button"
                  className={btnSecondary}
                  onClick={() => {
                    setVisible(true)
                    setHidden(new Set())
                    setPractice(true)
                    setTab(editorTools.boxes ? 'annotate' : 'preprocess')
                  }}
                >
                  Practice on a sample
                </button>
              </div>
            )}
          </div>

          {selection && (
            <div role="group" aria-label="Open image" className="flex flex-wrap items-center">
              <div ref={setBarSlot} className="contents" />
              {editorTools.boxes && doc.saved && !doc.heldDraft && (
                <div className="flex w-full items-center justify-between gap-2.5 border-t border-line bg-panel px-3 py-2 sm:w-auto sm:pl-0">
                  <span role="status" className="inline-flex items-center gap-1.5 text-xs text-muted">
                    <span
                      aria-hidden="true"
                      className={`size-2 shrink-0 rounded-full ${
                        doc.saving || doc.switching ? 'bg-muted animate-pulse'
                        : doc.needsEmptyReview || doc.dirty ? 'bg-warn'
                        : doc.saved.reviewed ? 'bg-accent-soft'
                        : 'border border-faint'
                      }`}
                    />
                    {doc.saving ? 'Saving…' : doc.needsEmptyReview ? 'Confirm empty' : doc.dirty ? 'Unsaved changes' : doc.saved.reviewed ? (doc.saved.boxes.length ? 'Saved' : 'Reviewed · empty') : 'Awaiting review'}
                  </span>
                  {doc.saved.reviewed && (
                    <button
                      type="button"
                      disabled={doc.saving || doc.gestureActive || doc.switching || Boolean(doc.failedTarget)}
                      onClick={() => void doc.unreview()}
                      title="Remove reviewed status and return this image to the unreviewed queue"
                      className="cursor-pointer rounded px-1.5 py-1 text-xs text-faint transition-colors hover:bg-field hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft disabled:cursor-default disabled:opacity-40"
                    >
                      Mark unreviewed
                    </button>
                  )}
                  <button type="button" disabled={doc.saving || doc.gestureActive || doc.switching || Boolean(doc.failedTarget) || (lastImage && doc.saved.reviewed && !doc.dirty)}
                    className={`${btnPrimary} px-3 py-1.5 text-xs`} title="Save (Ctrl/Cmd+S). Save and open the next image (Ctrl/Cmd+Enter)"
                    aria-keyshortcuts="Control+Enter Meta+Enter" onClick={() => void doc.saveAndNext()}>
                    {doc.boxes.length || (doc.saved.reviewed && !doc.dirty)
                      ? (lastImage ? 'Save' : 'Save & next')
                      : (lastImage ? 'Review empty' : 'Review empty & next')}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex min-h-0 flex-none flex-col rounded-lg border border-line bg-panel lg:w-72 xl:w-[22rem] 2xl:w-96">
          <div role="tablist" aria-label="Tools" onKeyDown={onKeyDown} className="flex border-b border-line pt-1">
            {visibleToolsTabs.map(({ id, label }) => {
              const selected = id === tab
              return (
                <button
                  key={id}
                  ref={(el) => { refs.current[id] = el }}
                  type="button"
                  role="tab"
                  id={`tools-tab-${id}`}
                  aria-selected={selected}
                  aria-controls={`tools-panel-${id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setTab(id)}
                  className={`-mb-px inline-flex flex-auto items-center justify-center border-b-2 px-1 py-2.5 text-sm transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft ${
                    selected ? 'border-accent-soft text-fg' : 'border-transparent text-muted hover:text-fg'
                  }`}
                >
                  {label}
                </button>
              )
            })}
          </div>

          <div id={`tools-panel-${tab}`} role="tabpanel" aria-labelledby={`tools-tab-${tab}`}
            className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {tab === 'images' && (
              <div className="shrink-0 px-3 pt-3">
                {readableDirectories.length === 0 ? (
                  <p className="text-sm text-faint">No directory assigned yet. Assign one from Overview.</p>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <div className="min-w-0 flex-1">
                      <DirectoryMenu directories={readableDirectories} value={directoryId} onChange={(id) => {
                        if (id === directoryId || !doc.closeImage()) return
                        setDirectoryId(id)
                        setLinked({ directory: null, image: null })
                        setSelection(undefined)
                        setNeighbors([])
                        setPractice(false)
                      }} label="Image source" showFolderIcon />
                    </div>
                    <div ref={setMenuSlot} className="shrink-0 empty:hidden" />
                  </div>
                )}

                {!directory && <p className="mt-2 text-sm text-faint">Choose a directory to see its images.</p>}
              </div>
            )}

            {directory && <ProjectImageList key={directory.id + ':' + directory.path} path={directory.path}
              projectId={project.id} directoryId={directory.id} selected={selection}
              displayedName={doc.displayedSelection?.name}
              menuSlot={menuSlot} onCount={setImageCount} reviewEnabled={editorTools.boxes}
              barSlot={barSlot}
              advance={advance}
              showThumbnails={tab === 'images'} showNavigation={!!selection}
              disabled={doc.saving || doc.gestureActive || (doc.dirty && !doc.draftStored)}
              reviewVersion={doc.reviewVersion}
              openName={directory.id === linked.directory ? linked.image ?? undefined : undefined}
              onNeighbors={setNeighbors}
              onGrant={setFolderGrant}
              onForget={() => {
                if (!doc.closeImage()) return false
                setSelection(undefined)
                setNeighbors([])
                return true
              }}
              onSelect={(next) => {
                if (selection?.grant === next.grant && selection.name === next.name &&
                  selection.revision === next.revision && !doc.error && !doc.failedUrl && !doc.failedTarget) {
                  if (tab === 'images') setTab(editorTools.boxes ? 'annotate' : 'preprocess')
                  return
                }
                if (!doc.canLeave()) return
                setPractice(false)
                setSelection(next)
                if (tab === 'images') setTab(editorTools.boxes ? 'annotate' : 'preprocess')
              }} />}

            {doc.heldDraft && <div className="shrink-0 space-y-2 border-t border-line px-3 py-2.5">
              <p role="alert" className="text-sm text-warn">A draft was recovered, but the image or saved annotations changed. Download it before continuing if you want to keep a copy.</p>
              <button type="button" className={btnSecondary} onClick={doc.downloadDraft}>Download draft</button>
              <button type="button" className={btnSecondary} onClick={doc.discardDraft}>Discard draft</button>
            </div>}
            {selection && (doc.error || (doc.image && doc.failedUrl === doc.image.url)) && (
              <div className="shrink-0 space-y-2 border-t border-line px-3 py-2.5">
                {doc.error && <p role="alert" className="text-sm text-danger-soft">{doc.error}</p>}
                <button type="button" disabled={doc.saving} className={btnSecondary} onClick={doc.reloadSaved}>Reload saved annotations</button>
              </div>
            )}

            {tab === 'annotate' && !selection && !practice && <p className="p-3 text-xs text-muted">Open an image or practice on a sample to draw boxes.</p>}
            {tab === 'annotate' && (Boolean(doc.saved) || practice) && !doc.heldDraft && (
              <div className="flex min-h-0 flex-1 flex-col">
                {doc.saved && (doc.saved.sourceChanged || doc.recovered || (doc.dirty && !doc.draftStored)) && (
                  <div className="shrink-0 space-y-1.5 border-b border-line px-3 py-2.5 text-xs">
                    {doc.saved.sourceChanged && <p role="alert" className="text-warn">This image changed on disk. Its old boxes are hidden.</p>}
                    {doc.recovered && <p className="text-muted">Recovered an unsaved draft from this tab.</p>}
                    {doc.dirty && !doc.draftStored && <p role="alert" className="text-warn">This browser could not keep a recovery draft.</p>}
                  </div>
                )}
                {practice && <p className="shrink-0 border-b border-line px-3 py-2 text-xs text-muted">Practice annotations are temporary.</p>}

                <ClassesPanel
                  classes={doc.classes}
                  boxes={doc.boxes}
                  currentClassId={doc.currentClassId}
                  onAdd={(name) => {
                    doc.addClass(name)
                    setTool('draw')
                    setVisible(true)
                  }}
                  onSetCurrent={(id) => {
                    doc.setCurrentClassId(id)
                    setTool('draw')
                    setVisible(true)
                  }}
                  onRemove={doc.removeClass}
                  onRename={doc.renameClass}
                />

                <div className="min-h-24 max-h-[55vh] flex-1 overflow-y-auto lg:max-h-none lg:[scrollbar-width:thin]">
                  {selectedBox && (
                    <BoxInspector
                      box={selectedBox}
                      boxes={doc.boxes}
                      classes={doc.classes}
                      image={doc.loaded}
                      onUpdate={doc.updateBox}
                      onSelect={doc.setSelectedBoxId}
                    />
                  )}
                  <AnnotationList
                    hidden={hidden}
                    onToggle={toggleBox}
                    boxes={doc.boxes}
                    classes={doc.classes}
                    selectedId={doc.selectedBoxId}
                    hoveredId={doc.hoveredBoxId}
                    onSelect={(id) => {
                      if (id) {
                        setVisible(true)
                        if (hidden.has(id)) toggleBox(id)
                      }
                      doc.setSelectedBoxId(id)
                    }}
                    onHover={doc.setHoveredBoxId}
                    onRemove={doc.removeBox}
                  />

                  {editorTools.suggestions && doc.saved && (
                    <details className="border-t border-line px-3 py-2.5">
                      <summary className="cursor-pointer text-xs font-medium text-muted hover:text-fg">Model suggestions</summary>
                      <div className="mt-2.5">
                        <SuggestionPanel
                          suggestions={suggestions}
                          classes={doc.classes}
                          boxes={doc.boxes}
                          projectModelIds={project.modelIds}
                          onAddClass={doc.addClass}
                          onAccept={(items) => {
                            const added = items.map((box) => createBox(box.classId, box.x, box.y, box.width, box.height))
                            doc.editBoxes((current) => [...current, ...added])
                            return added.map((box) => box.id)
                          }}
                          disabled={doc.saving || doc.gestureActive || doc.loading}
                        />
                      </div>
                    </details>
                  )}
                </div>

                {selection && (
                  <div className="flex shrink-0 items-center justify-between gap-2 border-t border-line bg-canvas/70 px-3 py-2 text-[11px] text-faint">
                    <span className="flex items-center gap-1.5">
                      <kbd className="rounded border border-line bg-panel px-1.5 py-0.5 text-[10px] text-muted">A</kbd>
                      <kbd className="rounded border border-line bg-panel px-1.5 py-0.5 text-[10px] text-muted">D</kbd>
                      <span>Prev / Next</span>
                    </span>
                    {doc.classes.length > 0 && (
                      <span className="flex items-center gap-1.5">
                        <kbd className="rounded border border-line bg-panel px-1.5 py-0.5 text-[10px] text-muted">1–{Math.min(9, doc.classes.length)}</kbd>
                        <span>Class</span>
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {tab === 'preprocess' && (
              <RecipeBar
                projectId={project.id}
                steps={steps}
                onStepsChange={setSteps}
                recipe={recipe}
                onRecipeChange={setRecipe}
                headerExtra={steps.some((step) => step.enabled) ? (
                  <div className="space-y-1.5 text-[11px] text-muted">
                    {practice ? (
                      <p>Approximate CSS preview on sample. Open a project image for real results.</p>
                    ) : doc.image && (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <div role="group" aria-label="Compare images" className="flex items-center gap-2">
                            <button
                              type="button"
                              aria-pressed={showOriginal}
                              onClick={() => setShowOriginal(true)}
                              className="cursor-pointer transition-colors hover:text-fg aria-pressed:font-medium aria-pressed:text-accent-soft"
                            >
                              Original
                            </button>
                            <span aria-hidden="true" className="text-line-hover">/</span>
                            <button
                              type="button"
                              aria-pressed={!showOriginal}
                              onClick={() => setShowOriginal(false)}
                              className="cursor-pointer transition-colors hover:text-fg aria-pressed:font-medium aria-pressed:text-accent-soft"
                            >
                              Preview
                            </button>
                          </div>
                          {doc.boxes.length > 0 && (
                            <label className="flex cursor-pointer items-center gap-1.5 text-muted hover:text-fg">
                              <input
                                type="checkbox"
                                checked={showBoxes}
                                onChange={(e) => setShowBoxes(e.target.checked)}
                                className="size-3 cursor-pointer accent-accent"
                              />
                              Boxes
                            </label>
                          )}
                        </div>
                        {preview.error && <p role="alert" className="text-xs text-danger-soft">{preview.error}</p>}
                        {preview.processed?.stretched && !preview.error && (
                          <p className="text-warn">
                            16-bit image: preview stretches contrast to be readable; folder runs and exports do not.
                          </p>
                        )}
                        {preview.processed && !preview.error && (
                          <BoxReport boxes={preview.processed.boxes} dropped={preview.processed.dropped} />
                        )}
                      </>
                    )}
                  </div>
                ) : undefined}
              >
                <PreprocessPanel
                  steps={steps}
                  onChange={setSteps}
                  sourceSummary={
                    practice ? 'Practice sample'
                    : preview.busy ? 'Updating preview…'
                    : (processed ?? doc.loaded)
                      ? `${(processed ?? doc.loaded)!.width} × ${(processed ?? doc.loaded)!.height} px`
                      : doc.image ? doc.image.name : undefined
                  }
                />
              </RecipeBar>
            )}
            {editorTools.preprocess && (
              <div hidden={tab !== 'preprocess'} className="shrink-0">
                <FolderRun project={project} sourceDirectoryId={directoryId}
                  sourcePath={directory?.path} imageCount={imageCount}
                  sourceGrant={folderGrant || undefined} steps={steps} />
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
