import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import type { ImageAnnotations } from '@scope/shared/annotationSchema'
import { imageUrl, requestProjectImage } from '../../api/images'
import { readAnnotationDraft, writeAnnotationDraft, type AnnotationDraft } from './annotationDraft'
import { boxHistory, emptyHistory } from './boxHistory'
import {
  decodeImageUrl,
  imageCacheKey,
  ImagePreloadCache,
  startLoadStageTimers,
  type DecodedImage,
  type LoadStageTimers,
} from './imageLoader'
import type { ImageSelection } from './ProjectImageList'
import { shortcutBlocked } from './shortcuts'
import { createBox, createClass, type AnnotationClass, type BoxAnnotation } from './types'
import { FIT, type View } from './viewMath'

export type LoadStage = 'idle' | 'bar' | 'status'

export interface FailedLoadTarget {
  selection: ImageSelection
  message: string
}

export interface NeighborHint {
  grant: string
  name: string
  fingerprint?: string
}

export interface AnnotationDocumentOptions {
  projectId: string
  directoryId: string
  storagePath: string | undefined
  selection: ImageSelection | undefined
  practice: boolean
  boxesEnabled: boolean
  annotateTabActive: boolean
  neighbors?: NeighborHint[]
  onAdvance: () => void
  onSwap?: (displayed: ImageSelection) => void
  onReturnToDisplayed?: (displayed: ImageSelection) => void
}

function makeDraftKey(
  projectId: string,
  directoryId: string,
  storagePath: string | undefined,
  imageName: string | undefined,
): string | undefined {
  if (!storagePath || !imageName) return undefined
  return 'scope-annotation-draft:' + JSON.stringify([projectId, directoryId, storagePath, imageName])
}

function sameSelection(a: ImageSelection | undefined, b: ImageSelection | undefined): boolean {
  return Boolean(a && b && a.grant === b.grant && a.name === b.name && a.revision === b.revision)
}

// Manages the open image's annotation document with atomic off-screen image switching (Plan 21):
// keeps the last complete displayed view visible while the next image's annotations and pixels
// load off-screen, then swaps filename, dimensions, classes, boxes and review state in one commit.
export function useAnnotationDocument({
  projectId,
  directoryId,
  storagePath,
  selection,
  practice,
  boxesEnabled,
  annotateTabActive,
  neighbors = [],
  onAdvance,
  onSwap,
  onReturnToDisplayed,
}: AnnotationDocumentOptions) {
  // Displayed document state (always belongs to displayedSelection as one cohesive unit).
  const [displayedSelection, setDisplayedSelection] = useState<ImageSelection>()
  const [saved, setSaved] = useState<ImageAnnotations>()
  const [loaded, setLoaded] = useState<{ url: string; width: number; height: number }>()
  const [classes, setClasses] = useState<AnnotationClass[]>([])
  const [history, dispatch] = useReducer(boxHistory, emptyHistory)
  const boxes = history.boxes
  const [view, setView] = useState<View>(FIT)
  const [currentClassId, setCurrentClassId] = useState<string | null>(null)
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null)
  const [hoveredBoxId, setHoveredBoxId] = useState<string | null>(null)
  const [heldDraft, setHeldDraft] = useState<AnnotationDraft>()
  const [recovered, setRecovered] = useState(false)
  const [draftStored, setDraftStored] = useState(true)

  // Transition / async state.
  const [pendingSelection, setPendingSelection] = useState<ImageSelection>()
  const [loadStage, setLoadStage] = useState<LoadStage>('idle')
  const [failedTarget, setFailedTarget] = useState<FailedLoadTarget>()
  const [error, setError] = useState('')
  const [failedUrl, setFailedUrl] = useState('')
  const [reviewVersion, setReviewVersion] = useState(0)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [gestureActive, setGestureActive] = useState(false)
  const [reload, setReload] = useState(0)

  const generationRef = useRef(0)
  const timersRef = useRef<LoadStageTimers | null>(null)
  const cacheRef = useRef<ImagePreloadCache | null>(null)
  if (!cacheRef.current) cacheRef.current = new ImagePreloadCache()
  const knownFingerprintsRef = useRef(new Map<string, string>())
  const preloadAbortRef = useRef<AbortController | null>(null)
  const onSwapRef = useRef(onSwap)
  onSwapRef.current = onSwap
  const scopeKeyRef = useRef(`${projectId}\0${directoryId}\0${selection?.grant ?? ''}`)

  // Draft key is ALWAYS bound to the displayed selection, never the incoming requested selection.
  const draftKey = makeDraftKey(projectId, directoryId, storagePath, displayedSelection?.name)
  const image = displayedSelection && saved && {
    name: displayedSelection.name,
    url: imageUrl('image', { grant: displayedSelection.grant, name: displayedSelection.name, fingerprint: saved.fingerprint }),
  }
  const switching = Boolean(pendingSelection)
  const lockedByFailure = Boolean(failedTarget)
  const ready = Boolean(image && image.url === loaded?.url && image.url !== failedUrl && !switching && !lockedByFailure)
  const editable = boxesEnabled && annotateTabActive && (ready || (practice && !displayedSelection && !switching && !lockedByFailure)) && !heldDraft
  const dirty = saved
    ? JSON.stringify([classes, boxes]) !== JSON.stringify([saved.classes, saved.boxes])
    : practice && !!(classes.length || boxes.length)
  const needsEmptyReview = Boolean(saved && saved.boxes.length > 0 && boxes.length === 0)

  const clearTimers = useCallback(() => {
    timersRef.current?.clear()
    timersRef.current = null
    setLoadStage('idle')
  }, [])

  const clearPreloadState = useCallback(() => {
    preloadAbortRef.current?.abort()
    preloadAbortRef.current = null
    cacheRef.current?.clear()
    knownFingerprintsRef.current.clear()
  }, [])

  const resetDocument = useCallback(() => {
    generationRef.current++
    clearTimers()
    clearPreloadState()
    dispatch({ type: 'reset', boxes: [] })
    setView(FIT)
    setClasses([])
    setCurrentClassId(null)
    setDisplayedSelection(undefined)
    setSaved(undefined)
    setLoaded(undefined)
    setPendingSelection(undefined)
    setFailedTarget(undefined)
    setHeldDraft(undefined)
    setRecovered(false)
    setError('')
    setFailedUrl('')
    setSelectedBoxId(null)
    setHoveredBoxId(null)
  }, [clearTimers, clearPreloadState])

  // Clear timers and preload cache on unmount.
  useEffect(() => () => {
    generationRef.current++
    timersRef.current?.clear()
    timersRef.current = null
    preloadAbortRef.current?.abort()
    preloadAbortRef.current = null
    cacheRef.current?.clear()
    knownFingerprintsRef.current.clear()
  }, [])

  // Clear the view immediately on project, folder, or grant change (Plan 21.2).
  useEffect(() => {
    const nextScope = `${projectId}\0${directoryId}\0${selection?.grant ?? ''}`
    if (nextScope !== scopeKeyRef.current) {
      scopeKeyRef.current = nextScope
      resetDocument()
    }
  }, [projectId, directoryId, selection?.grant, resetDocument])

  // Load requested selection off-screen and commit atomically once annotations + decoded pixels are ready.
  useEffect(() => {
    if (!selection) {
      generationRef.current++
      clearTimers()
      setPendingSelection(undefined)
      setFailedTarget(undefined)
      return
    }

    // Cancel any background neighbor preloading so foreground navigation has full priority.
    preloadAbortRef.current?.abort()
    preloadAbortRef.current = null

    const gen = ++generationRef.current
    const controller = new AbortController()
    setPendingSelection(selection)
    setFailedTarget(undefined)
    setError('')
    setFailedUrl('')
    clearTimers()
    timersRef.current = startLoadStageTimers((stage) => {
      if (generationRef.current === gen) setLoadStage(stage)
    })

    void (async () => {
      try {
        const record = await requestProjectImage<ImageAnnotations>('annotations', {
          grant: selection.grant, name: selection.name, project: projectId, directory: directoryId,
        }, { signal: controller.signal })
        if (controller.signal.aborted || generationRef.current !== gen) return

        // Record verified fingerprint for idle neighbor preloading on revisits.
        knownFingerprintsRef.current.set(`${selection.grant}\0${selection.name}`, record.fingerprint)

        const fullUrl = imageUrl('image', {
          grant: selection.grant, name: selection.name, fingerprint: record.fingerprint,
        })
        const cacheKey = imageCacheKey(selection.grant, selection.name, record.fingerprint)
        let decoded: DecodedImage | undefined = cacheRef.current?.get(cacheKey)
        if (!decoded) {
          decoded = await decodeImageUrl(fullUrl, controller.signal)
          if (controller.signal.aborted || generationRef.current !== gen) return
          cacheRef.current?.set(cacheKey, decoded)
        }

        if (controller.signal.aborted || generationRef.current !== gen) return

        const targetDraftKey = makeDraftKey(projectId, directoryId, storagePath, selection.name)
        const draft = targetDraftKey ? readAnnotationDraft(targetDraftKey) : undefined
        const sameContent = draft &&
          JSON.stringify([draft.classes, draft.boxes]) === JSON.stringify([record.classes, record.boxes])
        const restorable = Boolean(draft && draft.fingerprint === record.fingerprint && draft.revision === record.revision)
        const nextRecovered = Boolean(restorable && !sameContent)
        const nextHeldDraft = draft && !restorable && (!sameContent || draft.fingerprint !== record.fingerprint)
          ? draft
          : undefined
        const content = restorable && draft ? draft : record

        // Single React commit for the complete incoming view (Plan 21.1).
        clearTimers()
        setPendingSelection(undefined)
        setFailedTarget(undefined)
        setError('')
        setFailedUrl('')
        setDisplayedSelection(selection)
        setSaved(record)
        setLoaded({ url: fullUrl, width: decoded.width, height: decoded.height })
        setClasses(content.classes)
        dispatch({ type: 'reset', boxes: content.boxes })
        setCurrentClassId(content.classes[0]?.id ?? null)
        setSelectedBoxId(null)
        setHoveredBoxId(null)
        setView(FIT)
        setRecovered(nextRecovered)
        setHeldDraft(nextHeldDraft)
        if (record.reviewed || record.sourceChanged) setReviewVersion((value) => value + 1)
        onSwapRef.current?.(selection)
      } catch (failure: unknown) {
        if (controller.signal.aborted || generationRef.current !== gen) return
        clearTimers()
        setPendingSelection(undefined)
        setFailedTarget({
          selection,
          message: failure instanceof Error ? failure.message : `Could not open ${selection.name}.`,
        })
      }
    })()

    return () => {
      controller.abort()
      clearTimers()
    }
  }, [selection, projectId, directoryId, storagePath, reload, clearTimers])

  // Idle adjacent-image preloading (Plan 21.3): only warms neighbors with a known verified fingerprint,
  // one at a time during idle time, yielding immediately to foreground navigation.
  useEffect(() => {
    if (!displayedSelection || switching || lockedByFailure || neighbors.length === 0) return
    const controller = new AbortController()
    preloadAbortRef.current = controller

    const candidates = neighbors
      .filter((n) => n.grant === displayedSelection.grant && n.name !== displayedSelection.name)
      .map((n) => ({
        grant: n.grant,
        name: n.name,
        fingerprint: n.fingerprint ?? knownFingerprintsRef.current.get(`${n.grant}\0${n.name}`),
      }))
      .filter((n): n is { grant: string; name: string; fingerprint: string } => Boolean(n.fingerprint))

    if (candidates.length === 0) return

    let idleHandle: number | undefined
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined
    const scheduleIdle = (fn: () => void) => {
      if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
        idleHandle = window.requestIdleCallback(fn, { timeout: 1000 })
      } else {
        timeoutHandle = setTimeout(fn, 150)
      }
    }

    scheduleIdle(() => {
      void (async () => {
        for (const item of candidates) {
          if (controller.signal.aborted) return
          const key = imageCacheKey(item.grant, item.name, item.fingerprint)
          if (cacheRef.current?.has(key)) continue
          const url = imageUrl('image', { grant: item.grant, name: item.name, fingerprint: item.fingerprint })
          try {
            const decoded = await decodeImageUrl(url, controller.signal)
            if (!controller.signal.aborted) cacheRef.current?.set(key, decoded)
          } catch {
            // Preload failures stay silent (Plan 21.3).
          }
        }
      })()
    })

    return () => {
      controller.abort()
      if (idleHandle !== undefined && typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
        window.cancelIdleCallback(idleHandle)
      }
      if (timeoutHandle !== undefined) clearTimeout(timeoutHandle)
      if (preloadAbortRef.current === controller) preloadAbortRef.current = null
    }
  }, [displayedSelection, switching, lockedByFailure, neighbors])

  // Persist tab draft strictly against the displayed selection's draftKey.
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

  // Checks whether navigation can leave the current image without clearing the displayed view (Plan 21.1).
  function canLeave(): boolean {
    if (savingRef.current || gestureActive) return false
    if (dirty && (!draftKey || !draftStored) && !window.confirm('Discard unsaved annotation changes?')) return false
    return true
  }

  // Full leave check + immediate reset (used for folder change, forget, or explicit reload).
  function closeImage(): boolean {
    if (!canLeave()) return false
    resetDocument()
    return true
  }

  const retryLoad = useCallback(() => {
    if (savingRef.current) return
    setFailedTarget(undefined)
    setError('')
    setFailedUrl('')
    setReload((value) => value + 1)
  }, [])

  const returnToDisplayed = useCallback(() => {
    if (!displayedSelection) return
    setFailedTarget(undefined)
    setPendingSelection(undefined)
    clearTimers()
    onReturnToDisplayed?.(displayedSelection)
  }, [displayedSelection, clearTimers, onReturnToDisplayed])

  const save = useCallback(async (manual: boolean) => {
    if (!displayedSelection || !saved || !ready || heldDraft || gestureActive || savingRef.current) return
    if (saved.sourceChanged && (!manual || !window.confirm('Replace the old labels with annotations for this version of the image?'))) return
    const reviewed = manual || saved.reviewed || boxes.length > 0
    savingRef.current = true
    setSaving(true)
    setError('')
    try {
      const reply = await requestProjectImage<{ revision: number }>('annotations', {
        grant: displayedSelection.grant, name: displayedSelection.name, project: projectId, directory: directoryId,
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
  }, [displayedSelection, saved, ready, heldDraft, gestureActive, boxes, classes, projectId, directoryId])

  const saveAndNext = useCallback(async () => {
    if (!ready || !saved || heldDraft || gestureActive || savingRef.current) return
    if ((saved.reviewed && !dirty) || await save(true)) onAdvance()
  }, [ready, saved, heldDraft, gestureActive, dirty, save, onAdvance])

  const unreview = useCallback(async () => {
    if (!displayedSelection || !saved || !ready || heldDraft || gestureActive || savingRef.current || !saved.reviewed) return
    const boxCount = Math.max(boxes.length, saved.boxes.length)
    if (boxCount > 0 && !window.confirm(`Remove the reviewed tag and clear ${boxCount} ${boxCount === 1 ? 'box' : 'boxes'} on this image?`)) {
      return
    }
    savingRef.current = true
    setSaving(true)
    setError('')
    try {
      const reply = await requestProjectImage<{ revision: number }>('annotations', {
        grant: displayedSelection.grant, name: displayedSelection.name, project: projectId, directory: directoryId,
      }, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: saved.revision, fingerprint: saved.fingerprint, classes, boxes: [], reviewed: false }),
      })
      setSaved({ ...saved, classes, boxes: [], revision: reply.revision, reviewed: false, sourceChanged: false })
      dispatch({ type: 'reset', boxes: [] })
      setSelectedBoxId(null)
      setHoveredBoxId(null)
      setRecovered(false)
      setReviewVersion((value) => value + 1)
      return true
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not mark image as unreviewed.')
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }, [displayedSelection, saved, ready, heldDraft, gestureActive, boxes.length, classes, projectId, directoryId])

  useEffect(() => {
    if (!boxesEnabled || switching || lockedByFailure) return
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.altKey || event.shiftKey || shortcutBlocked(event.target)) return
      if (event.metaKey || event.ctrlKey) {
        const next = event.key === 'Enter'
        if (!next && event.key.toLowerCase() !== 's') return
        event.preventDefault()
        if (event.repeat || !saved || !ready) return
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
  }, [boxesEnabled, switching, lockedByFailure, saved, ready, dirty, save, editable, classes, saveAndNext])

  useEffect(() => {
    if (!dirty || !ready || !saved || error || saving || gestureActive || heldDraft || saved.sourceChanged || needsEmptyReview || switching || lockedByFailure) return
    const timer = window.setTimeout(() => void save(false), 650)
    return () => window.clearTimeout(timer)
  }, [dirty, ready, saved, error, saving, gestureActive, heldDraft, needsEmptyReview, switching, lockedByFailure, save])

  function downloadDraft() {
    if (!heldDraft || !displayedSelection) return
    const url = URL.createObjectURL(new Blob([JSON.stringify(heldDraft, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = displayedSelection.name + '.annotation-draft.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function discardDraft() {
    if (!draftKey || !writeAnnotationDraft(draftKey)) return
    setHeldDraft(undefined)
  }

  function addClass(name: string) {
    const created = createClass(name, classes.length)
    if (switching || lockedByFailure) return created
    setClasses([...classes, created])
    setCurrentClassId(created.id)
    return created
  }

  function removeClass(id: string) {
    if (switching || lockedByFailure) return
    setClasses(classes.filter((c) => c.id !== id))
    dispatch({ type: 'removeClass', classId: id })
    if (currentClassId === id) setCurrentClassId(null)
  }

  function renameClass(id: string, name: string) {
    if (switching || lockedByFailure) return
    setClasses(classes.map((c) => (c.id === id ? { ...c, name } : c)))
  }

  function editBoxes(update: (current: BoxAnnotation[]) => BoxAnnotation[]) {
    if (switching || lockedByFailure) return
    dispatch({ type: 'edit', update })
  }

  function changeGesture(active: boolean) {
    if (active && (switching || lockedByFailure)) return
    setGestureActive(active)
    dispatch({ type: active ? 'begin' : 'end' })
  }

  function addBox(x: number, y: number, width: number, height: number) {
    if (!currentClassId || switching || lockedByFailure) return
    const box = createBox(currentClassId, x, y, width, height)
    editBoxes((current) => [...current, box])
    setSelectedBoxId(box.id)
  }

  function updateBox(id: string, patch: Partial<Pick<BoxAnnotation, 'x' | 'y' | 'width' | 'height' | 'classId'>>) {
    if (switching || lockedByFailure) return
    editBoxes((current) => current.map((b) => (b.id === id ? { ...b, ...patch } : b)))
  }

  function removeBox(id: string) {
    if (switching || lockedByFailure) return
    editBoxes((current) => current.filter((b) => b.id !== id))
    if (selectedBoxId === id) setSelectedBoxId(null)
    if (hoveredBoxId === id) setHoveredBoxId(null)
  }

  const isSameAsDisplayed = sameSelection(selection, displayedSelection)

  return {
    displayedSelection,
    pendingSelection,
    switching,
    loadStage,
    failedTarget,
    isSameAsDisplayed,
    saved,
    loading: switching,
    reviewVersion,
    saving,
    gestureActive,
    draftStored,
    heldDraft,
    recovered,
    error,
    reloadSaved: () => { if (canLeave()) retryLoad() },
    retryLoad,
    returnToDisplayed,
    loaded,
    setLoaded,
    failedUrl,
    setFailedUrl,
    classes,
    history,
    boxes,
    undo: () => { if (!switching && !lockedByFailure) dispatch({ type: 'undo' }) },
    redo: () => { if (!switching && !lockedByFailure) dispatch({ type: 'redo' }) },
    view,
    setView,
    currentClassId,
    setCurrentClassId,
    selectedBoxId,
    setSelectedBoxId,
    hoveredBoxId,
    setHoveredBoxId,
    image,
    ready,
    editable,
    dirty,
    needsEmptyReview,
    canLeave,
    closeImage,
    resetDocument,
    save,
    saveAndNext,
    unreview,
    downloadDraft,
    discardDraft,
    addClass,
    removeClass,
    renameClass,
    editBoxes,
    changeGesture,
    addBox,
    updateBox,
    removeBox,
  }
}
