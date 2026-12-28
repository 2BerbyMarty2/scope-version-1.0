import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type {
  DatasetCheck, DatasetExportRequest, DatasetProblem, DatasetProgress, DatasetReply,
} from '@scope/shared/datasetSchema'
import { directoryName } from '@scope/shared/directories'
import type { Recipe } from '@scope/shared/recipe'
import { projectRequest } from '../../store/projects'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import type { Project, ProjectDirectory } from '@scope/shared/types'
import { imageUrl, requestProjectImage } from '../annotate/ProjectImageList'
import { ExportList } from './ExportList'
import { FindExports } from './FindExports'
import { count, SPLITS } from './labels'

const REASONS: Record<DatasetProblem, string> = {
  missing: 'File not found', changed: 'Changed since it was labeled', unreadable: 'Cannot be read', invalid: 'Has an invalid box or class',
}

const json = (body: unknown, signal: AbortSignal): RequestInit =>
  ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })

// Reads the export's reply line by line: progress while it works, then its result.
async function runExport(request: DatasetExportRequest, signal: AbortSignal, onProgress: (progress: DatasetProgress) => void) {
  const response = await fetch(imageUrl('dataset-export', {}), json(request, signal))
  if (!response.headers.get('content-type')?.includes('ndjson') || !response.body) {
    const body = await response.json().catch(() => undefined)
    throw new Error(body?.error ?? 'The local image service is unavailable.')
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let rest = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) throw new Error('The export stopped before it finished.')
    const lines = (rest + value).split('\n')
    rest = lines.pop()!
    for (const line of lines) {
      const reply = JSON.parse(line) as { progress?: DatasetProgress; result?: DatasetReply; error?: string }
      if (reply.error) throw new Error(reply.error)
      if (reply.result) return reply.result
      if (reply.progress) onProgress(reply.progress)
    }
  }
}

// Shown on a project's Overview: writes the reviewed images and boxes as a YOLO dataset.
export function DatasetExport({ project }: { project: Project }) {
  const [open, setOpen] = useState(false)
  const [saved, setSaved] = useState(0)
  function changed() {
    setSaved((value) => value + 1)
    // The dashboard above reads the same list.
    window.dispatchEvent(new Event('scope-exports-changed'))
  }
  return (
    <section aria-labelledby="dataset-export-heading" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 id="dataset-export-heading" className="text-base font-semibold tracking-tight">Dataset export</h2>
          <p className="text-sm text-muted">Save your reviewed images and boxes as a YOLO dataset for training.</p>
        </div>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={btnSecondary}>
          {open ? 'Close' : 'Export dataset'}
        </button>
      </div>
      {open && <ExportForm key={JSON.stringify(project.directories)} project={project} onSaved={changed} />}
      <ExportList projectId={project.id} version={saved} />
      <FindExports key={project.id} project={project} onFound={changed} />
    </section>
  )
}

function ExportForm({ project, onSaved }: { project: Project; onSaved: () => void }) {
  const readable = project.directories.filter((entry) => entry.access !== 'write')
  const writable = project.directories.filter((entry) => entry.access !== 'read')
  // Directory id to its grant. A folder used for both reading and saving is confirmed once.
  const [grants, setGrants] = useState<Record<string, string>>({})
  const [included, setIncluded] = useState<string[]>([])
  const [destination, setDestination] = useState('')
  const [choosing, setChoosing] = useState(false)
  const [check, setCheck] = useState<DatasetCheck>()
  const [checking, setChecking] = useState(false)
  const [recheck, setRecheck] = useState(0)
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [recipeId, setRecipeId] = useState('')
  const [split, setSplit] = useState({ train: 80, val: 20, test: 0 })
  const [seed, setSeed] = useState(0)
  const [keepFrames, setKeepFrames] = useState(false)
  const [skipProblems, setSkipProblems] = useState(false)
  const [error, setError] = useState('')
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<DatasetProgress>()
  const [result, setResult] = useState<DatasetReply>()
  const job = useRef<AbortController>(undefined)
  const active = useRef(true)
  const held = useRef(new Set<string>())

  const release = (grant: string) => void fetch(imageUrl('grant', { grant }), { method: 'DELETE', keepalive: true }).catch(() => {})
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      job.current?.abort()
      for (const grant of held.current) release(grant)
      held.current.clear()
    }
  }, [])

  useEffect(() => {
    let current = true
    projectRequest<Recipe[]>(`/${encodeURIComponent(project.id)}/recipes`).then(
      (list) => { if (current) setRecipes(list) },
      (failure: unknown) => { if (current) setError(failure instanceof Error ? failure.message : 'Could not load recipes.') },
    )
    return () => { current = false }
  }, [project.id])

  useEffect(() => {
    setCheck(undefined)
    if (!included.length) return
    const controller = new AbortController()
    setChecking(true)
    requestProjectImage<DatasetCheck>('dataset-check', {}, json({
      project: project.id, sources: included.map((directory) => ({ directory, grant: grants[directory] })),
    }, controller.signal)).then((value) => {
      if (!controller.signal.aborted) setCheck(value)
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not check the images.')
    }).finally(() => {
      if (!controller.signal.aborted) setChecking(false)
    })
    return () => controller.abort()
    // Grants are set together with `included`, and confirming the export folder must not check again.
  }, [included, project.id, recheck]) // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving the page stops the export, so ask first.
  useEffect(() => {
    if (!running) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    const warnLink = (event: MouseEvent) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (link && link.getAttribute('target') !== '_blank' && !window.confirm('Stop the export and leave this page?')) event.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    document.addEventListener('click', warnLink, true)
    return () => {
      window.removeEventListener('beforeunload', warn)
      document.removeEventListener('click', warnLink, true)
    }
  }, [running])

  async function confirm(directory: ProjectDirectory, forReading: boolean) {
    setError('')
    const key = forReading ? directory.id : 'save:' + directory.id
    if (grants[key]) return true
    setChoosing(true)
    try {
      // A remembered folder can be read again without the picker; saving to one always asks.
      const restored = forReading
        ? (await requestProjectImage<{ grant?: string }>('restore', { project: project.id, directory: directory.id }, { method: 'POST' })).grant
        : undefined
      const grant = restored ?? (await requestProjectImage<{ grant: string }>('choose', { path: directory.path }, { method: 'POST' })).grant
      if (!active.current) {
        release(grant)
        return false
      }
      held.current.add(grant)
      setGrants((all) => ({ ...all, [key]: grant }))
      return true
    } catch (failure) {
      if (active.current) setError(failure instanceof Error ? failure.message : 'Could not confirm the folder.')
      return false
    } finally {
      if (active.current) setChoosing(false)
    }
  }

  const total = split.train + split.val + split.test
  const recipe = recipes.find((entry) => entry.id === recipeId)
  const blocked =
    !included.length ? 'Choose the images to include.'
    : !check ? 'Checking your images…'
    : !check.labeled ? 'Draw and save at least one box first.'
    : check.problemCount && !skipProblems ? 'Fix the images with problems, or leave them out.'
    : total !== 100 ? `The split adds up to ${total}%. It must be 100%.`
    : !split.train || !split.val ? 'Training and validation both need a share.'
    : !destination ? 'Choose where to save the dataset.'
    : ''

  async function start() {
    const controller = new AbortController()
    job.current = controller
    setRunning(true)
    setProgress(undefined)
    setResult(undefined)
    setError('')
    try {
      const value = await runExport({
        project: project.id, sources: included.map((directory) => ({ directory, grant: grants[directory] })),
        destination: { directory: destination, grant: grants['save:' + destination] },
        split, seed, keepFrames, skipProblems, recipe: recipe ? { id: recipe.id, revision: recipe.revision } : null,
      }, controller.signal, (next) => { if (!controller.signal.aborted) setProgress(next) })
      if (!active.current) return
      setResult(value)
      onSaved()
    } catch (failure) {
      if (active.current && !controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'The export failed.')
    } finally {
      if (active.current) setRunning(false)
    }
  }

  if (!readable.length || !writable.length) {
    return (
      <p className="rounded-lg border border-dashed border-line px-6 py-10 text-center text-sm text-muted">
        {readable.length ? 'Assign a directory to save to under Directories first.' : 'Assign a directory of images under Directories first.'}
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-6 rounded-lg border border-line bg-panel p-4">
      <fieldset disabled={running} className="flex min-w-0 flex-col gap-6">
        <Group title="Images" hint="You confirm each folder in the system picker, unless it is remembered.">
          <ul className="flex flex-col gap-2">
            {readable.map((directory) => (
              <li key={directory.id}>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <input type="checkbox" className="size-3.5 shrink-0 cursor-pointer accent-accent" disabled={choosing}
                    checked={included.includes(directory.id)}
                    onChange={async (e) => {
                      if (!e.target.checked) {
                        // Ticking it again confirms afresh, in case its access was forgotten meanwhile.
                        const old = grants[directory.id]
                        if (old) {
                          held.current.delete(old)
                          release(old)
                          setGrants(({ [directory.id]: _, ...rest }) => rest)
                        }
                        return setIncluded(included.filter((id) => id !== directory.id))
                      }
                      if (await confirm(directory, true)) setIncluded((list) => [...list, directory.id])
                    }} />
                  <span className="min-w-0">
                    <span className="block truncate">{directoryName(directory.path)}</span>
                    <span className="block truncate font-mono text-xs text-faint" title={directory.path}>{directory.path}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {checking && <p role="status" className="text-sm text-muted">Checking images…</p>}
          {check && !checking && <CheckReport check={check} project={project} onRecheck={() => { setError(''); setRecheck(recheck + 1) }} />}
        </Group>

        <Group title="Split" hint="Images are divided at random. Identical images always stay together.">
          <div className="flex flex-wrap items-end gap-3">
            {SPLITS.map(({ id, label }) => (
              <NumberField key={id} label={`${label} %`} max={100} value={split[id]} onChange={(value) => setSplit({ ...split, [id]: value })} />
            ))}
            <NumberField label="Seed" max={2 ** 31 - 1} value={seed} onChange={setSeed} />
          </div>
          <p className="text-xs text-faint">The same images, split and seed always give the same division.</p>
          <Check checked={keepFrames} onChange={setKeepFrames}>
            Keep numbered images together, such as clip_001 and clip_002 from one video
          </Check>
        </Group>

        <Group title="Preprocessing" hint="Apply a saved recipe to every image, or export the originals.">
          <select aria-label="Recipe" value={recipe ? recipeId : ''} onChange={(e) => setRecipeId(e.target.value)} className={`${inputField} w-full max-w-sm truncate`}>
            <option value="">None, export originals</option>
            {recipes.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} (version {entry.revision})</option>)}
          </select>
        </Group>

        <Group title="Save to" hint="Each export makes a new numbered folder. Earlier exports are never changed.">
          <select aria-label="Export directory" disabled={choosing} value={destination} className={`${inputField} w-full max-w-sm truncate`}
            onChange={async (e) => {
              const directory = writable.find((entry) => entry.id === e.target.value)
              if (!directory) return setDestination('')
              if (await confirm(directory, false)) setDestination(directory.id)
            }}>
            <option value="">Choose a directory…</option>
            {writable.map((entry) => <option key={entry.id} value={entry.id}>{directoryName(entry.path)}</option>)}
          </select>
          {destination && <p className="break-all font-mono text-xs text-faint">{writable.find((entry) => entry.id === destination)?.path}</p>}
          <Check checked={skipProblems} onChange={setSkipProblems}>Leave out images that are missing, changed or unreadable</Check>
        </Group>
      </fieldset>

      <div className="flex flex-col gap-3 border-t border-line pt-4">
        {choosing && <p role="status" className="text-sm text-muted">Choose the assigned folder in the system picker…</p>}
        {error && <p role="alert" className="break-words text-sm text-danger-soft">{error}</p>}
        {running ? (
          <>
            <p role="status" className="text-sm text-muted">
              {progress?.phase === 'write' ? 'Writing images' : 'Reading images'}… Keep this page open.
            </p>
            <progress aria-label="Export progress" value={progress ? progress.done : undefined} max={progress?.total} className="block h-1.5 w-full accent-accent" />
            <div><button type="button" className={btnSecondary} onClick={() => job.current?.abort()}>Cancel</button></div>
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={btnPrimary} disabled={!!blocked || checking || choosing} onClick={() => void start()}>Export dataset</button>
            {blocked && <p className="text-sm text-muted">{blocked}</p>}
          </div>
        )}
        {result && !running && <ResultReport result={result} />}
      </div>
    </div>
  )
}

function Group({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="flex min-w-0 flex-col gap-2">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="text-xs text-muted">{hint}</p>
      </div>
      {children}
    </div>
  )
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (checked: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm text-muted">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-3.5 shrink-0 cursor-pointer accent-accent" />
      {children}
    </label>
  )
}

function NumberField({ label, value, max, onChange }: { label: string; value: number; max: number; onChange: (value: number) => void }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted">
      {label}
      <input type="number" min={0} max={max} step={1} value={value} className={`${inputField} w-28 text-fg`}
        onChange={(e) => onChange(Math.min(max, Math.max(0, Math.round(e.target.valueAsNumber || 0))))} />
    </label>
  )
}

function CheckReport({ check, project, onRecheck }: { check: DatasetCheck; project: Project; onRecheck: () => void }) {
  const folder = (id: string) => directoryName(project.directories.find((entry) => entry.id === id)?.path ?? '')
  return (
    <div className="flex flex-col gap-3 rounded-md border border-line bg-field p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p role="status">
          {count(check.labeled, 'image')} with boxes, {check.empty} confirmed empty.
          {check.unreviewed > 0 && <span className="text-muted"> {count(check.unreviewed, 'unreviewed image')} will be left out.</span>}
        </p>
        <button type="button" className={`${btnSecondary} px-2 py-1 text-xs`} onClick={onRecheck}>Check again</button>
      </div>
      {check.classes.length > 0 && (
        <ul aria-label="Classes" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          {check.classes.map((entry) => (
            <li key={entry.id} className="flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 rounded-sm" style={{ backgroundColor: entry.color }} />
              <span className="text-fg">{entry.name}</span> {count(entry.boxes, 'box', 'boxes')} in {count(entry.images, 'image')}
            </li>
          ))}
        </ul>
      )}
      {check.problemCount > 0 && (
        <div className="space-y-1">
          <p className="text-warn">{count(check.problemCount, 'image')} with a problem. Open one to review it, or choose to leave out images with problems.</p>
          <ul aria-label="Images with problems" className="max-h-40 overflow-y-auto text-xs text-muted">
            {check.problems.map((entry) => (
              <li key={entry.directory + '/' + entry.name} className="break-all">
                {entry.reason === 'missing' ? <>{folder(entry.directory)}/{entry.name}</> : (
                  <Link to={`/project/${project.id}/annotation?${new URLSearchParams({ directory: entry.directory, image: entry.name })}`}
                    className="text-fg underline">{folder(entry.directory)}/{entry.name}</Link>
                )}: {REASONS[entry.reason]}
              </li>
            ))}
            {check.problemCount > check.problems.length && <li>And {check.problemCount - check.problems.length} more.</li>}
          </ul>
        </div>
      )}
    </div>
  )
}

function ResultReport({ result }: { result: DatasetReply }) {
  const splits = SPLITS.flatMap(({ id, label }) => result.counts[id] ? [{ label, ...result.counts[id] }] : [])
  // A model can't learn, or be measured on, a class its split doesn't have.
  const gaps = splits.flatMap(({ label, boxes }) => {
    const absent = result.classes.filter((_, index) => !boxes[index])
    return absent.length ? [`${label} has no boxes for ${absent.join(', ')}.`] : []
  })
  const notes = [
    result.cutBoxes && `${count(result.cutBoxes, 'box', 'boxes')} cut off by the recipe.`,
    result.droppedBoxes && `${count(result.droppedBoxes, 'box', 'boxes')} dropped by the recipe.`,
    result.leftOut && `${count(result.leftOut, 'image')} left out because of a problem.`,
    !result.listed && 'It could not be added to the list of exports.',
  ].filter(Boolean)
  return (
    <div role="status" className="space-y-2 rounded-md border border-line bg-field p-3 text-sm">
      <p className="font-medium">Saved {result.name}</p>
      <p className="break-all font-mono text-xs text-muted">{result.path}</p>
      <p className="text-muted">{splits.map(({ label, images }) => `${label}: ${count(images, 'image')}`).join(' · ')}</p>
      {notes.length > 0 && <p className="text-muted">{notes.join(' ')}</p>}
      {gaps.length > 0 && <p className="text-warn">{gaps.join(' ')} Review more images, or try another seed.</p>}
    </div>
  )
}
