import { useEffect, useRef, useState } from 'react'
import {
  defaultOutputSettings,
  type DeliveryContent,
  type DeliveryExportRequest,
  type DeliveryLayout,
  type DeliveryPreview,
  type DeliveryResult,
} from '@scope/shared/deliverySchema'
import type { Recipe } from '@scope/shared/recipe'
import type { Project, ProjectDirectory } from '@scope/shared/types'
import type { OutputTools } from '@scope/shared/workflowSchema'
import { releaseGrant as release, requestProjectImage } from '../../api/images'
import { projectRequest } from '../../api/projects'
import { readableSources, useManagedDatasets } from '../../hooks/useManagedDatasets'
import { useProjectsStore } from '../../store/projects'
import { chooseDestination, type Destination } from './SaveFolder'
import { useExportJob } from './useExportJob'

function initialContent(project: Project, tools: OutputTools): DeliveryContent {
  const saved = project.outputDefaults?.content
  if (saved === 'both' && tools.annotations) return 'both'
  if (saved === 'labels' && tools.annotations) return 'labels'
  if (saved === 'images') return 'images'
  return tools.annotations ? 'both' : 'images'
}

export function formatDeliveryBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

// Manages source folder grants, debounced delivery previews, double-process guards,
// project defaults persistence, and delivery job execution for DeliveryExport.
export function useDeliverySession(project: Project, tools: OutputTools) {
  const updateProject = useProjectsStore((s) => s.updateProject)
  const managedDatasets = useManagedDatasets(project.id)
  const readable = readableSources(project, managedDatasets)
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
  const [targetKind, setTargetKind] = useState<'project' | 'folder' | 'zip'>('project')
  const [destination, setDestination] = useState<Destination>()
  const [preview, setPreview] = useState<DeliveryPreview>()
  const [previewError, setPreviewError] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [previewTick, setPreviewTick] = useState(0)
  const [error, setError] = useState('')
  const [savingDefaults, setSavingDefaults] = useState(false)
  const [defaultsNote, setDefaultsNote] = useState('')

  const job = useExportJob<DeliveryResult>(project.id, 'delivery')
  const running = job.running || job.starting
  const active = useRef(true)
  const held = useRef(new Set<string>())

  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      for (const grant of held.current) release(grant)
      held.current.clear()
    }
  }, [])

  useEffect(() => {
    let current = true
    void (async () => {
      const { directories } = await requestProjectImage<{ directories: string[] }>('remembered', { project: project.id })
      for (const directory of readable.filter((entry) => directories.includes(entry.id) && !grants[entry.id])) {
        const { grant } = await requestProjectImage<{ grant?: string }>('restore', { project: project.id, directory: directory.id }, { method: 'POST' })
        if (!grant) continue
        if (!current) return release(grant)
        held.current.add(grant)
        setGrants((all) => ({ ...all, [directory.id]: grant }))
        setIncluded((list) => list.includes(directory.id) ? list : [...list, directory.id])
      }
    })().catch(() => { /* User can still tick folders manually. */ })
    return () => { current = false }
  }, [project.id, managedDatasets.length]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let current = true
    projectRequest<Recipe[]>(`/${encodeURIComponent(project.id)}/recipes`).then(
      (list) => { if (current) setRecipes(list) },
      () => {},
    )
    return () => { current = false }
  }, [project.id])

  const selectedRecipe = recipes.find((entry) => entry.id === recipeId)
  const doubleProcessed = selectedRecipe
    ? included
        .map((id) => managedDatasets.find((ds) => `dataset:${ds.id}` === id))
        .find((ds) => ds && ds.recipeId === selectedRecipe.id && ds.recipeRevision === selectedRecipe.revision)
    : undefined

  useEffect(() => {
    setPreview(undefined)
    setPreviewError('')
    setPreviewing(included.length > 0)
    setSubmitted(false)
    setConfirmedAffected(false)
    if (!included.length) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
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
        }),
      }).then((reply) => {
        if (!controller.signal.aborted) setPreview(reply)
      }).catch((failure: unknown) => {
        if (!controller.signal.aborted) setPreviewError(failure instanceof Error ? failure.message : 'Could not preview output.')
      }).finally(() => {
        if (!controller.signal.aborted) setPreviewing(false)
      })
    }, 180)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [included, project.id, content, selectedRecipe, folderName, layout, pattern, startIndex, padding, previewTick]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setSubmitted(false)
    setError('')
  }, [targetKind, destination])

  async function toggleSource(directory: ProjectDirectory, checked: boolean) {
    setError('')
    if (!checked) {
      const old = grants[directory.id]
      if (old) {
        held.current.delete(old)
        release(old)
        setGrants(({ [directory.id]: _, ...rest }) => rest)
      }
      setIncluded((list) => list.filter((id) => id !== directory.id))
      return
    }
    if (grants[directory.id]) {
      setIncluded((list) => (list.includes(directory.id) ? list : [...list, directory.id]))
      return
    }
    setChoosing(true)
    try {
      const restored = (await requestProjectImage<{ grant?: string }>('restore', { project: project.id, directory: directory.id }, { method: 'POST' })).grant
      const grant = restored ?? (await requestProjectImage<{ grant: string }>('choose', { path: directory.path }, { method: 'POST' })).grant
      if (!active.current) return release(grant)
      held.current.add(grant)
      setGrants((all) => ({ ...all, [directory.id]: grant }))
      setIncluded((list) => (list.includes(directory.id) ? list : [...list, directory.id]))
    } catch (failure) {
      if (active.current) setError(failure instanceof Error ? failure.message : 'Could not confirm the folder.')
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
    : doubleProcessed ? `"${doubleProcessed.name}" already has "${selectedRecipe!.name}" (v${selectedRecipe!.revision}) applied. Choose None for preprocessing.`
    : previewError ? 'Preview failed. Refresh the preview to try again.'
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
      target: targetKind === 'project'
        ? { kind: 'project' }
        : targetKind === 'folder'
          ? { kind: 'folder', grant: destination!.grant }
          : { kind: 'zip' },
      expectedItems: preview.items.map((item) => ({
        directory: item.directory,
        name: item.sourceName,
        fingerprint: item.fingerprint,
        outStem: item.outStem,
        outSubdir: item.outSubdir,
      })),
    }
    setSubmitted(false)
    const status = await job.start('deliveries', request)
    if (status === undefined) setSubmitted(true)
  }

  return {
    readable,
    included,
    choosing,
    recipes,
    recipeId,
    setRecipeId,
    selectedRecipe,
    content,
    setContent,
    folderName,
    setFolderName,
    layout,
    setLayout,
    pattern,
    setPattern,
    startIndex,
    setStartIndex,
    padding,
    setPadding,
    skipProblems,
    setSkipProblems,
    confirmedAffected,
    setConfirmedAffected,
    targetKind,
    setTargetKind,
    destination,
    preview,
    previewing,
    previewError,
    resultName: submitted && job.job?.state === 'completed' ? job.job.result?.name : undefined,
    doubleProcessed,
    refreshPreview: () => setPreviewTick((t) => t + 1),
    error,
    savingDefaults,
    defaultsNote,
    job,
    running,
    blocked,
    toggleSource,
    chooseOutputFolder,
    saveAsDefaults,
    startExport,
  }
}
