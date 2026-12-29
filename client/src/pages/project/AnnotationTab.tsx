import { useCallback, useEffect, useId, useLayoutEffect, useReducer, useRef, useState, type KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { readAnnotationDraft, writeAnnotationDraft, type AnnotationDraft } from '../../components/annotate/annotationDraft'
import { AnnotationCanvas } from '../../components/annotate/AnnotationCanvas'
import { boxHistory, emptyHistory } from '../../components/annotate/boxHistory'
import { shortcutBlocked } from '../../components/annotate/shortcuts'
import { FIT, type View } from '../../components/annotate/viewMath'
import { toolButton, ZoomViewport } from '../../components/annotate/ZoomViewport'
import { AnnotationList } from '../../components/annotate/AnnotationList'
import { ClassesPanel } from '../../components/annotate/ClassesPanel'
import { createBox, createClass, type AnnotationClass, type BoxAnnotation } from '../../components/annotate/types'
import { DirectoryMenu } from '../../components/projects/DirectoryMenu'
import type { Recipe } from '@scope/shared/recipe'
import type { ImageAnnotations } from '@scope/shared/annotationSchema'
import { ProjectImageList, imageUrl, requestProjectImage, type ImageSelection } from '../../components/annotate/ProjectImageList'
import { btnPrimary, btnSecondary } from '../../styles'
import { RecipeBar } from '../../components/preprocess/RecipeBar'
import { LabelOverlay } from '../../components/preprocess/LabelOverlay'
import { FolderRun } from '../../components/preprocess/FolderRun'
import { PreprocessPanel } from '../../components/preprocess/PreprocessPanel'
import { useProcessedImage } from '../../components/preprocess/useProcessedImage'
import { SuggestionOverlay } from '../../components/suggest/SuggestionOverlay'
import { SuggestionPanel } from '../../components/suggest/SuggestionPanel'
import { useSuggestions } from '../../components/suggest/useSuggestions'
import { computePreviewStyle, type PipelineStep } from '@scope/shared/preprocessSteps'
import { editorTabLabel, effectiveEditorTools } from '@scope/shared/workflowSchema'
import { useProject } from './useProject'

type ToolsTab = 'images' | 'annotate' | 'preprocess'
type ShapeTool = 'box' | 'polygon'

const TOOLS_TABS: { id: ToolsTab; label: string }[] = [
  { id: 'images', label: 'Images' },
  { id: 'annotate', label: 'Annotate' },
  { id: 'preprocess', label: 'Preprocess' },
]

// Polygon drawing isn't built yet (this round covers box drawing only), so it's shown but disabled.
const SHAPE_TOOLS: { id: ShapeTool; label: string; disabled?: boolean }[] = [
  { id: 'box', label: 'Box' },
  { id: 'polygon', label: 'Polygon', disabled: true },
]

// The Tools panel's own tabs: the same accessible tab pattern as the Device page's OsTabs
// (arrow keys move between tabs and select them, roving tabindex), kept local here since
// nothing else needs it yet.
// Says which boxes the steps cut or lost, since a missing box is easy to overlook.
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
  // A link to one image, such as a problem listed by the dataset export, or a workflow step panel.
  const [searchParams, setSearchParams] = useSearchParams()
  const [linked, setLinked] = useState(() => ({ directory: searchParams.get('directory'), image: searchParams.get('image') }))
  const requestedPanel = searchParams.get('panel')
  const [tab, setTab] = useState<ToolsTab>(() => {
    if (requestedPanel === 'preprocess' && editorTools.preprocess) return 'preprocess'
    if (requestedPanel === 'annotate' && editorTools.boxes) return 'annotate'
    return 'images'
  })
  useEffect(() => {
    if (requestedPanel === 'preprocess' && editorTools.preprocess) setTab('preprocess')
    else if (requestedPanel === 'annotate' && editorTools.boxes) setTab('annotate')
  }, [requestedPanel, editorTools.boxes, editorTools.preprocess])
  useEffect(() => {
    if (searchParams.has('image') || searchParams.has('panel')) setSearchParams({}, { replace: true })
  }, [searchParams, setSearchParams])
  useEffect(() => {
    if (!visibleToolsTabs.some((entry) => entry.id === tab)) {
      setTab(visibleToolsTabs[0]?.id ?? 'images')
    }
  }, [tab, visibleToolsTabs])
  const [tool, setTool] = useState<ShapeTool>('box')
  const [directoryId, setDirectoryId] = useState(linked.directory ?? project.defaultImageDirectoryId ?? '')
  const [selection, setSelection] = useState<ImageSelection>()
  const [folderGrant, setFolderGrant] = useState('')
  const [menuSlot, setMenuSlot] = useState<HTMLDivElement | null>(null)
  const [barSlot, setBarSlot] = useState<HTMLDivElement | null>(null)
  const [advance, setAdvance] = useState(0)
  const [saved, setSaved] = useState<ImageAnnotations>()
  const [loading, setLoading] = useState(false)
  const [reviewVersion, setReviewVersion] = useState(0)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [gestureActive, setGestureActive] = useState(false)
  const [draftStored, setDraftStored] = useState(true)
  const [heldDraft, setHeldDraft] = useState<AnnotationDraft>()
  const [recovered, setRecovered] = useState(false)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [loaded, setLoaded] = useState<{ url: string; width: number; height: number }>()
  const [failedUrl, setFailedUrl] = useState('')
  const [practice, setPractice] = useState(false)
  const [steps, setSteps] = useState<PipelineStep[]>([])
  const [recipe, setRecipe] = useState<Recipe>()
  const [showOriginal, setShowOriginal] = useState(false)
  const [showBoxes, setShowBoxes] = useState(true)
  const [classes, setClasses] = useState<AnnotationClass[]>([])
  const [history, dispatch] = useReducer(boxHistory, emptyHistory)
  const boxes = history.boxes
  // Shared by the Annotate and Preprocess views, and reset for every image.
  const [view, setView] = useState<View>(FIT)
  const [currentClassId, setCurrentClassId] = useState<string | null>(null)
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null)
  const [hoveredBoxId, setHoveredBoxId] = useState<string | null>(null)
  const refs = useRef<Partial<Record<ToolsTab, HTMLButtonElement | null>>>({})
  const toolRadioName = useId()

  const readableDirectories = project.directories.filter((d) => d.access === 'read' || d.access === 'both')
  const directory = readableDirectories.find((d) => d.id === directoryId)
  const draftKey = selection && directory
    ? 'scope-annotation-draft:' + JSON.stringify([project.id, directory.id, directory.path, selection.name])
    : undefined
  const image = selection && saved && {
    name: selection.name,
    url: imageUrl('image', { grant: selection.grant, name: selection.name, fingerprint: saved.fingerprint }),
  }
  const ready = image && image.url === loaded?.url && image.url !== failedUrl
  const editable = editorTools.boxes && tab === 'annotate' && (ready || practice) && !heldDraft
  const preview = useProcessedImage(
    editorTools.preprocess && tab === 'preprocess' && ready && saved
      ? { grant: selection.grant, name: selection.name, fingerprint: saved.fingerprint }
      : undefined,
    steps,
    boxes,
  )
  const processed = showOriginal ? undefined : preview.processed
  const suggestions = useSuggestions(
    editorTools.suggestions && editorTools.boxes && ready && saved
      ? { grant: selection.grant, name: selection.name, fingerprint: saved.fingerprint }
      : undefined,
  )
  const dirty = saved
    ? JSON.stringify([classes, boxes]) !== JSON.stringify([saved.classes, saved.boxes])
    : practice && !!(classes.length || boxes.length)

  useEffect(() => {
    if (!selection) return
    const controller = new AbortController()
    setLoading(true)
    setError('')
    setLoaded(undefined)
    setFailedUrl('')
    setSaved(undefined)
    setHeldDraft(undefined)
    setRecovered(false)
    void requestProjectImage<ImageAnnotations>('annotations', {
      grant: selection.grant, name: selection.name, project: project.id, directory: directoryId,
    }, { signal: controller.signal }).then((record) => {
      if (controller.signal.aborted) return
      setSaved(record)
      if (record.reviewed || record.sourceChanged) setReviewVersion((value) => value + 1)
      const draft = draftKey && readAnnotationDraft(draftKey)
      const sameContent = draft &&
        JSON.stringify([draft.classes, draft.boxes]) === JSON.stringify([record.classes, record.boxes])
      const restorable = draft && draft.fingerprint === record.fingerprint && draft.revision === record.revision
      if (restorable && !sameContent) setRecovered(true)
      if (draft && !restorable && (!sameContent || draft.fingerprint !== record.fingerprint)) setHeldDraft(draft)
      const content = restorable ? draft : record
      setClasses(content.classes)
      dispatch({ type: 'reset', boxes: content.boxes })
      setCurrentClassId(content.classes[0]?.id ?? null)
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not open annotations.')
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [selection, project.id, directoryId, draftKey, reload])

  useLayoutEffect(() => {
    if (!draftKey || !saved || heldDraft) return
    const draft = dirty || saving ? { revision: saved.revision, fingerprint: saved.fingerprint, classes, boxes } : undefined
    setDraftStored(writeAnnotationDraft(draftKey, draft))
  }, [draftKey, saved, heldDraft, dirty, saving, classes, boxes])

  useEffect(() => {
    if (!dirty || (draftKey && draftStored)) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    const warnNavigation = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element) || event.defaultPrevented ||
        event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      const link = target.closest('a[href]')
      if (!link || link.getAttribute('target') === '_blank') return
      if (!window.confirm('Leave the editor and discard unsaved annotation changes?')) {
        event.preventDefault()
      }
    }
    window.addEventListener('beforeunload', warn)
    document.addEventListener('click', warnNavigation, true)
    return () => {
      window.removeEventListener('beforeunload', warn)
      document.removeEventListener('click', warnNavigation, true)
    }
  }, [dirty, draftKey, draftStored])

  // Undo and redo, while the boxes can be edited.
  useEffect(() => {
    if (!editable) return
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || shortcutBlocked(event.target)) return
      const key = event.key.toLowerCase()
      const type = key === 'z' ? (event.shiftKey ? 'redo' : 'undo') : key === 'y' && event.ctrlKey ? 'redo' : undefined
      if (!type) return
      event.preventDefault()
      dispatch({ type })
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [editable])

  function closeImage() {
    if (savingRef.current) return false
    if (dirty && (!draftKey || !draftStored) && !window.confirm('Discard unsaved annotation changes?')) return false
    dispatch({ type: 'reset', boxes: [] })
    setView(FIT)
    setClasses([])
    setCurrentClassId(null)
    setSaved(undefined)
    setHeldDraft(undefined)
    setRecovered(false)
    setError('')
    setSelectedBoxId(null)
    setHoveredBoxId(null)
    return true
  }

  const save = useCallback(async (manual: boolean) => {
    if (!selection || !saved || !ready || heldDraft || gestureActive || savingRef.current) return
    if (saved.sourceChanged && (!manual || !window.confirm('Replace the old labels with annotations for this version of the image?'))) return
    const reviewed = manual || saved.reviewed || boxes.length > 0
    savingRef.current = true
    setSaving(true)
    setError('')
    try {
      const reply = await requestProjectImage<{ revision: number }>('annotations', {
        grant: selection.grant, name: selection.name, project: project.id, directory: directoryId,
      }, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: saved.revision, fingerprint: saved.fingerprint, classes, boxes, reviewed }),
      })
      setSaved({ ...saved, classes, boxes, revision: reply.revision, reviewed, sourceChanged: false })
      setRecovered(false)
      if (reviewed !== saved.reviewed || (boxes.length === 0) !== (saved.boxes.length === 0)) {
        setReviewVersion((value) => value + 1)
      }
      return true
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save annotations.')
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }, [selection, saved, ready, heldDraft, gestureActive, boxes, classes, project.id, directoryId])

  // Ctrl/Cmd+S saves, adding Enter instead goes on to the next image, and 1–9 pick a class.
  useEffect(() => {
    if (!editorTools.boxes) return
    async function saveAndNext() {
      if ((saved?.reviewed && !dirty) || await save(true)) setAdvance((value) => value + 1)
    }
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.altKey || event.shiftKey || shortcutBlocked(event.target)) return
      if (event.metaKey || event.ctrlKey) {
        const next = event.key === 'Enter'
        if (!next && event.key.toLowerCase() !== 's') return
        event.preventDefault()
        if (event.repeat || !saved) return
        if (next) void saveAndNext()
        else if (!saved.reviewed || dirty) void save(true)
      } else if (editable && /^[1-9]$/.test(event.key)) {
        const picked = classes[Number(event.key) - 1]
        if (!picked) return
        event.preventDefault()
        setCurrentClassId(picked.id)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [editorTools.boxes, saved, dirty, save, editable, classes])

  // Removing the last box calls for an explicit empty review. Class-only edits
  // can save on an unreviewed image without changing its review status.
  const needsEmptyReview = saved && saved.boxes.length > 0 && boxes.length === 0
  useEffect(() => {
    if (!dirty || !ready || !saved || error || saving || gestureActive || heldDraft || saved.sourceChanged || needsEmptyReview) return
    const timer = window.setTimeout(() => void save(false), 650)
    return () => window.clearTimeout(timer)
  }, [dirty, ready, saved, error, saving, gestureActive, heldDraft, needsEmptyReview, save])

  function downloadDraft() {
    if (!heldDraft || !selection) return
    const url = URL.createObjectURL(new Blob([JSON.stringify(heldDraft, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = selection.name + '.annotation-draft.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function addClass(name: string) {
    const created = createClass(name, classes.length)
    setClasses([...classes, created])
    setCurrentClassId(created.id)
    return created
  }

  function removeClass(id: string) {
    setClasses(classes.filter((c) => c.id !== id))
    dispatch({ type: 'removeClass', classId: id })
    if (currentClassId === id) setCurrentClassId(null)
  }

  function renameClass(id: string, name: string) {
    setClasses(classes.map((c) => (c.id === id ? { ...c, name } : c)))
  }

  function editBoxes(update: (current: BoxAnnotation[]) => BoxAnnotation[]) {
    dispatch({ type: 'edit', update })
  }

  function changeGesture(active: boolean) {
    setGestureActive(active)
    dispatch({ type: active ? 'begin' : 'end' })
  }

  function addBox(x: number, y: number, width: number, height: number) {
    if (!currentClassId) return
    const box = createBox(currentClassId, x, y, width, height)
    editBoxes((current) => [...current, box])
    setSelectedBoxId(box.id)
  }

  function updateBox(id: string, patch: Partial<Pick<BoxAnnotation, 'x' | 'y' | 'width' | 'height'>>) {
    editBoxes((current) => current.map((b) => (b.id === id ? { ...b, ...patch } : b)))
  }

  function removeBox(id: string) {
    editBoxes((current) => current.filter((b) => b.id !== id))
    if (selectedBoxId === id) setSelectedBoxId(null)
    if (hoveredBoxId === id) setHoveredBoxId(null)
  }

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
    // ProjectPage gives main the height left below the top bar on a wide screen.
    <div className="flex flex-col gap-3 lg:h-full">
      <h2 className="sr-only">{headingLabel}</h2>

      <section className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row">
        <div className="flex min-w-0 flex-col gap-3 lg:min-h-0 lg:flex-1">
        <div className="flex h-[70vh] min-w-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-panel p-3 lg:h-auto lg:min-h-0 lg:flex-1">
          {editable ? (
            <AnnotationCanvas
              key={image?.url ?? 'sample'}
              image={image && loaded && { ...image, width: loaded.width, height: loaded.height }}
              view={view}
              onViewChange={setView}
              toolbar={
                <div role="group" aria-label="History" className="flex items-center gap-1">
                  <button type="button" className={toolButton} title="Undo (Ctrl/Cmd+Z)" aria-keyshortcuts="Control+Z Meta+Z"
                    disabled={!history.past.length || gestureActive} onClick={() => dispatch({ type: 'undo' })}>Undo</button>
                  <button type="button" className={toolButton} title="Redo (Shift+Ctrl/Cmd+Z or Ctrl+Y)" aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
                    disabled={!history.future.length || gestureActive} onClick={() => dispatch({ type: 'redo' })}>Redo</button>
                </div>
              }
              onGestureChange={changeGesture}
              onImageError={image ? () => setFailedUrl(image.url) : undefined}
              boxes={boxes}
              classes={classes}
              currentClassId={currentClassId}
              selectedId={selectedBoxId}
              hoveredId={hoveredBoxId}
              onAdd={addBox}
              onUpdate={updateBox}
              onSelect={setSelectedBoxId}
              onRemove={removeBox}
              onHover={setHoveredBoxId}
              overlay={editorTools.suggestions && saved && <SuggestionOverlay suggestions={suggestions} classes={classes} boxes={boxes} />}
            />
          ) : image && ready && tab === 'preprocess' && loaded ? (
            <ZoomViewport view={view} onViewChange={setView} size={processed ?? loaded}>
              <img src={processed?.url ?? image.url} alt={processed ? `${image.name} after preprocessing` : image.name}
                onError={processed ? undefined : () => setFailedUrl(image.url)} draggable={false} className="absolute inset-0 size-full" />
              {showBoxes && !heldDraft && <LabelOverlay boxes={processed?.boxes ?? boxes} classes={classes} />}
            </ZoomViewport>
          ) : image ? (
            failedUrl === image.url
              ? <p role="alert" className="text-sm text-danger-soft">Could not open {image.name}. Choose another image or confirm folder access again.</p>
              : <img key={image.url} src={image.url} alt={image.name}
                  onLoad={(e) => setLoaded({ url: image.url, width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
                  onError={() => setFailedUrl(image.url)}
                  className="max-h-full max-w-full object-contain" />
          ) : selection ? (
            <p className="text-sm text-muted">{loading ? 'Loading image and annotations…' : 'Image unavailable. Retry or select another image.'}</p>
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
          <div role="group" aria-label="Open image" className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-panel px-3 py-2">
            {/* Previous, Next and the name are drawn here by ProjectImageList. */}
            <div ref={setBarSlot} className="flex min-w-0 flex-1 items-center gap-3" />
            {editorTools.boxes && ready && saved && !heldDraft && (
              <>
                <p role="status" className="text-sm text-muted">
                  {saving ? 'Saving…' : needsEmptyReview ? 'Confirm the empty image to save' : dirty ? 'Unsaved changes' : saved.reviewed ? (saved.boxes.length ? 'Annotations saved' : 'Saved as empty') : 'Awaiting review'}
                </p>
                <button type="button" disabled={saving || gestureActive || (saved.reviewed && !dirty)}
                  className={btnPrimary} title="Save (Ctrl/Cmd+S). Save and open the next image (Ctrl/Cmd+Enter)"
                  aria-keyshortcuts="Control+S Meta+S" onClick={() => void save(true)}>
                  {boxes.length ? 'Save annotations' : 'Mark as reviewed (empty)'}
                </button>
              </>
            )}
          </div>
        )}
        </div>

        {/* Its own box, with a gap to the canvas rather than a shared divider. */}
        <div className="flex min-h-0 flex-none flex-col rounded-lg border border-line bg-panel lg:w-72">
          <div role="tablist" aria-label="Tools" onKeyDown={onKeyDown} className="flex gap-1 border-b border-line px-2 pt-2">
            {visibleToolsTabs.map(({ id, label }) => {
              const selected = id === tab
              return (
                <button
                  key={id}
                  ref={(el) => {
                    refs.current[id] = el
                  }}
                  type="button"
                  role="tab"
                  id={`tools-tab-${id}`}
                  aria-selected={selected}
                  aria-controls={`tools-panel-${id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setTab(id)}
                  className={`-mb-px inline-flex items-center border-b-2 px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft ${
                    selected ? 'border-accent-soft text-fg' : 'border-transparent text-muted hover:text-fg'
                  }`}
                >
                  {label}
                </button>
              )
            })}
          </div>

          <div id={`tools-panel-${tab}`} role="tabpanel" aria-labelledby={`tools-tab-${tab}`} className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
            {tab === 'images' && (
              <div className="flex flex-col gap-3">
                <div>
                  <p className="mb-1 text-xs font-medium text-muted">Directory</p>
                  {readableDirectories.length === 0 ? (
                    <p className="text-sm text-faint">No directory assigned yet. Assign one from Overview.</p>
                  ) : (
                    <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                    <DirectoryMenu directories={readableDirectories} value={directoryId} onChange={(id) => {
                      if (id === directoryId || !closeImage()) return
                      setDirectoryId(id)
                      setLinked({ directory: null, image: null })
                      setSelection(undefined)
                      setLoading(false)
                      setPractice(false)
                    }} label="Directory" />
                    </div>
                    {/* The folder's own actions are drawn here by ProjectImageList. */}
                    <div ref={setMenuSlot} className="shrink-0 empty:hidden" />
                    </div>
                  )}
                </div>

                {!directory && <p className="text-sm text-faint">Choose a directory to see its images.</p>}
              </div>
            )}
            {directory && <ProjectImageList key={directory.id + ':' + directory.path} path={directory.path}
              projectId={project.id} directoryId={directory.id} selected={selection}
              menuSlot={menuSlot}
              barSlot={barSlot}
              advance={advance}
              showThumbnails={tab === 'images'} showNavigation={!!selection}
              disabled={saving || gestureActive || loading || (dirty && !draftStored)}
              reviewVersion={reviewVersion}
              openName={directory.id === linked.directory ? linked.image ?? undefined : undefined}
              onGrant={setFolderGrant}
              onForget={() => {
                if (!closeImage()) return false
                setSelection(undefined)
                setLoading(false)
                return true
              }}
              onSelect={(next) => {
                if (selection?.grant === next.grant && selection.name === next.name &&
                  selection.revision === next.revision && !error && !failedUrl) return
                if (!closeImage()) return
                setPractice(false)
                setSelection(next)
                setTab(editorTools.boxes ? 'annotate' : 'preprocess')
              }} />}

            {heldDraft && <div className="mb-4 space-y-2">
              <p role="alert" className="text-sm text-warn">A draft was recovered, but the image or saved annotations changed. Download it before continuing if you want to keep a copy.</p>
              <button type="button" className={btnSecondary} onClick={downloadDraft}>Download draft</button>
              <button type="button" className={btnSecondary} onClick={() => {
                if (!draftKey || !writeAnnotationDraft(draftKey)) return
                setHeldDraft(undefined)
              }}>Discard draft</button>
            </div>}
            {selection && (error || (image && failedUrl === image.url)) && (
              <div className="mb-4 space-y-2">
                {error && <p role="alert" className="text-sm text-danger-soft">{error}</p>}
                <button type="button" disabled={saving} className={btnSecondary} onClick={() => {
                  if (closeImage()) setReload((value) => value + 1)
                }}>Reload saved annotations</button>
              </div>
            )}

            {tab === 'annotate' && (ready || practice) && !heldDraft && (
              <div className="flex flex-col gap-5">
                {saved && (saved.sourceChanged || recovered || (dirty && !draftStored)) && (
                  <div className="space-y-2 border-b border-line pb-4">
                    {saved.sourceChanged && <p role="alert" className="text-sm text-warn">This image changed on disk. Its old boxes are hidden.</p>}
                    {recovered && <p className="text-sm text-muted">Recovered an unsaved draft from this tab.</p>}
                    {dirty && !draftStored && <p role="alert" className="text-sm text-warn">This browser could not keep a recovery draft.</p>}
                  </div>
                )}
                {practice && <p className="text-sm text-muted">Practice annotations are temporary.</p>}
                <fieldset>
                  <legend className="sr-only">Drawing tool</legend>
                  <div className="grid grid-cols-2 gap-0.5 rounded-md border border-line bg-field p-0.5">
                    {SHAPE_TOOLS.map((option) => (
                      <label
                        key={option.id}
                        title={option.disabled ? 'Polygon drawing isn’t built yet' : undefined}
                        className={`rounded px-2 py-1 text-center text-xs text-muted transition-colors has-[:checked]:bg-white/10 has-[:checked]:text-fg has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-soft ${
                          option.disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer hover:text-fg'
                        }`}
                      >
                        <input
                          type="radio"
                          name={toolRadioName}
                          value={option.id}
                          checked={tool === option.id}
                          disabled={option.disabled}
                          onChange={() => setTool(option.id)}
                          className="sr-only"
                        />
                        {option.label}
                      </label>
                    ))}
                  </div>
                </fieldset>

                <ClassesPanel
                  classes={classes}
                  boxes={boxes}
                  currentClassId={currentClassId}
                  onAdd={addClass}
                  onSetCurrent={setCurrentClassId}
                  onRemove={removeClass}
                  onRename={renameClass}
                />

                {editorTools.suggestions && saved && <SuggestionPanel
                  suggestions={suggestions}
                  classes={classes}
                  boxes={boxes}
                  projectModelIds={project.modelIds}
                  onAddClass={addClass}
                  onAccept={(items) => {
                    const added = items.map((box) => createBox(box.classId, box.x, box.y, box.width, box.height))
                    editBoxes((current) => [...current, ...added])
                    return added.map((box) => box.id)
                  }}
                  disabled={saving || gestureActive || loading}
                />}

                <AnnotationList
                  boxes={boxes}
                  classes={classes}
                  selectedId={selectedBoxId}
                  hoveredId={hoveredBoxId}
                  onSelect={setSelectedBoxId}
                  onHover={setHoveredBoxId}
                  onRemove={removeBox}
                />
              </div>
            )}

            {tab === 'preprocess' && steps.some((step) => step.enabled) && (
              <div className="mb-3 space-y-2 text-sm text-muted">
                {practice ? <p>The sample shows an approximate preview. Open a project image to see the real result.</p> : image && <>
                  {preview.error
                    ? <p role="alert" className="text-danger-soft">{preview.error}</p>
                    : <p role="status">{preview.busy ? 'Updating preview…' : preview.processed && `Result: ${preview.processed.width} × ${preview.processed.height} pixels`}</p>}
                  <label className="flex cursor-pointer items-center gap-2">
                    <input type="checkbox" checked={showOriginal} onChange={(e) => setShowOriginal(e.target.checked)} className="size-3.5 cursor-pointer accent-accent" />
                    Show original
                  </label>
                  {boxes.length > 0 && <label className="flex cursor-pointer items-center gap-2">
                    <input type="checkbox" checked={showBoxes} onChange={(e) => setShowBoxes(e.target.checked)} className="size-3.5 cursor-pointer accent-accent" />
                    Show boxes
                  </label>}
                  {preview.processed?.stretched && !preview.error && <p className="text-warn">
                    16-bit image: this preview stretches its contrast to be readable. Folder runs and dataset exports don’t, so their results can look different.
                  </p>}
                  {preview.processed && !preview.error && <BoxReport boxes={preview.processed.boxes} dropped={preview.processed.dropped} />}
                </>}
              </div>
            )}
            {tab === 'preprocess' && <div className="flex shrink-0 flex-col gap-3">
              <RecipeBar projectId={project.id} steps={steps} onStepsChange={setSteps} recipe={recipe} onRecipeChange={setRecipe} />
              <PreprocessPanel steps={steps} onChange={setSteps} />
            </div>}
            {/* Kept while another tab is open, since removing it would stop a run. */}
            {editorTools.preprocess && (
              <div hidden={tab !== 'preprocess'} className="mt-3 shrink-0">
                <FolderRun project={project} sourceDirectoryId={directoryId}
                  sourceGrant={folderGrant || undefined} steps={steps} />
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
