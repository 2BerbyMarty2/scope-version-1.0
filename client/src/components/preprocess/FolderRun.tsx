import { useEffect, useRef, useState } from 'react'
import type { FolderRunProgress, FolderRunRequest, FolderRunResult } from '@scope/shared/batchSchema'
import { directoryName } from '@scope/shared/directories'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import type { Project } from '@scope/shared/types'
import { imageUrl, requestProjectImage } from '../annotate/ProjectImageList'
import { parseSteps, type PipelineStep } from '@scope/shared/preprocessSteps'

const MAX_LISTED = 100

const release = (grant: string) => void fetch(imageUrl('grant', { grant }), { method: 'DELETE', keepalive: true }).catch(() => {})

// Reads the reply line by line: progress while it works, then its result.
async function runFolder(
  request: FolderRunRequest, signal: AbortSignal, onProgress: (progress: FolderRunProgress) => void, onDenied: () => void,
) {
  const response = await fetch(imageUrl('preprocess-folder', {}), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request), signal,
  })
  if (!response.headers.get('content-type')?.includes('ndjson') || !response.body) {
    if (response.status === 403) onDenied()
    const body = await response.json().catch(() => undefined)
    throw new Error(body?.error ?? 'The local image service is unavailable.')
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let rest = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) throw new Error('The run stopped before it finished.')
    const lines = (rest + value).split('\n')
    rest = lines.pop()!
    for (const line of lines) {
      const reply = JSON.parse(line) as { progress?: FolderRunProgress; result?: FolderRunResult; error?: string }
      if (reply.error) throw new Error(reply.error)
      if (reply.result) return reply.result
      if (reply.progress) onProgress(reply.progress)
    }
  }
}

interface FolderRunProps {
  project: Project
  sourceDirectoryId: string
  // The open image folder's grant; undefined until it has been opened.
  sourceGrant: string | undefined
  steps: PipelineStep[]
}

// Shown under the preprocessing steps: runs them on every image of the folder, into a new folder.
export function FolderRun({ project, sourceDirectoryId, sourceGrant, steps }: FolderRunProps) {
  const writable = project.directories.filter((entry) => entry.access !== 'read')
  const [destination, setDestination] = useState<{ id: string; grant: string }>()
  const [choosing, setChoosing] = useState(false)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<FolderRunProgress>()
  const [result, setResult] = useState<FolderRunResult>()
  const [error, setError] = useState('')
  const job = useRef<AbortController>(undefined)
  const active = useRef(true)
  const held = useRef<string>(undefined)

  function hold(grant: string | undefined) {
    if (held.current) release(held.current)
    held.current = grant
  }

  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      job.current?.abort()
      hold(undefined)
    }
  }, [])

  // Leaving the page stops the run, so ask first.
  useEffect(() => {
    if (!running) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    const warnLink = (event: MouseEvent) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (link && link.getAttribute('target') !== '_blank' && !window.confirm('Stop preprocessing and leave this page?')) event.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    document.addEventListener('click', warnLink, true)
    return () => {
      window.removeEventListener('beforeunload', warn)
      document.removeEventListener('click', warnLink, true)
    }
  }, [running])

  // A directory that was removed or became read-only no longer counts.
  const chosen = writable.find((entry) => entry.id === destination?.id)

  function forget() {
    hold(undefined)
    setDestination(undefined)
  }

  async function choose(id: string) {
    setError('')
    setResult(undefined)
    forget()
    const directory = writable.find((entry) => entry.id === id)
    if (!directory) return
    setChoosing(true)
    try {
      const { grant } = await requestProjectImage<{ grant: string }>('choose', { path: directory.path }, { method: 'POST' })
      if (!active.current) return release(grant)
      hold(grant)
      setDestination({ id, grant })
    } catch (failure) {
      if (active.current) setError(failure instanceof Error ? failure.message : 'Could not confirm the folder.')
    } finally {
      if (active.current) setChoosing(false)
    }
  }

  const blocked =
    !writable.length ? 'Assign a directory to save to on the Overview tab first.'
    : !sourceGrant ? 'Open the image folder first.'
    : !steps.some((step) => step.enabled) ? 'Add a step, or turn one on.'
    : !parseSteps(steps) ? 'A step has a setting that is not allowed.'
    : !chosen ? 'Choose where to save the images.'
    : ''

  async function start() {
    if (!sourceGrant || !destination) return
    const controller = new AbortController()
    job.current = controller
    setRunning(true)
    setProgress(undefined)
    setResult(undefined)
    setError('')
    try {
      const value = await runFolder({
        project: project.id, source: { directory: sourceDirectoryId, grant: sourceGrant },
        destination: { directory: destination.id, grant: destination.grant }, steps,
      }, controller.signal,
      (next) => { if (!controller.signal.aborted) setProgress(next) },
      () => { if (active.current) forget() })
      if (active.current) setResult(value)
    } catch (failure) {
      if (active.current && !controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Preprocessing failed.')
    } finally {
      if (active.current) setRunning(false)
    }
  }

  return (
    <section aria-labelledby="folder-run-heading" className="flex min-w-0 shrink-0 flex-col gap-2 border-t border-line pt-3">
      <div>
        <h3 id="folder-run-heading" className="text-sm font-semibold">Whole folder</h3>
        <p className="text-xs text-muted">Run these steps on every image and save copies in a new numbered folder. Originals are not changed.</p>
      </div>
      {writable.length > 0 && (
        <>
          <select aria-label="Save preprocessed images to" disabled={running || choosing} value={chosen?.id ?? ''}
            onChange={(e) => void choose(e.target.value)} className={`${inputField} w-full min-w-0 truncate`}>
            <option value="">Save to…</option>
            {writable.map((entry) => <option key={entry.id} value={entry.id}>{directoryName(entry.path)}</option>)}
          </select>
          {chosen && <p className="break-all font-mono text-xs text-faint">{chosen.path}</p>}
        </>
      )}
      {choosing && <p role="status" className="text-xs text-muted">Choose the assigned folder in the system picker…</p>}
      {error && <p role="alert" className="break-words text-xs text-danger-soft">{error}</p>}
      {running ? (
        <>
          <p role="status" className="text-xs text-muted">Preprocessing images… Keep this tab open.</p>
          {progress && <p className="text-xs text-faint">{progress.done} of {progress.total}</p>}
          <progress aria-label="Preprocessing progress" value={progress?.done} max={progress?.total} className="block h-1.5 w-full accent-accent" />
          <div><button type="button" className={btnSecondary} onClick={() => job.current?.abort()}>Cancel</button></div>
        </>
      ) : (
        <>
          <button type="button" className={btnPrimary} disabled={!!blocked || choosing} aria-describedby={blocked ? 'folder-run-blocked' : undefined}
            onClick={() => void start()}>
            Run on all images
          </button>
          {blocked && <p id="folder-run-blocked" className="text-xs text-muted">{blocked}</p>}
        </>
      )}
      {result && !running && <Result result={result} />}
    </section>
  )
}

function Result({ result }: { result: FolderRunResult }) {
  const { name, path, written, failed } = result
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-md border border-line bg-field p-3 text-xs">
      <div role="status" className="space-y-1">
        <p className="break-all text-sm font-medium">Saved {name}</p>
        <p className="break-all font-mono text-muted">{path}</p>
        <p className="text-muted">{written} {written === 1 ? 'image' : 'images'} written.</p>
        {failed.length > 0 && <p className="text-warn">{failed.length} {failed.length === 1 ? 'image' : 'images'} could not be processed.</p>}
      </div>
      {failed.length > 0 && (
        <ul aria-label="Images that failed" tabIndex={0} className="max-h-32 overflow-y-auto text-muted">
          {failed.slice(0, MAX_LISTED).map((entry) => <li key={entry.name} className="break-all">{entry.name}: {entry.reason}</li>)}
          {failed.length > MAX_LISTED && <li>And {failed.length - MAX_LISTED} more, listed in preprocessing.json.</li>}
        </ul>
      )}
    </div>
  )
}
