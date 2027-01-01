import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type {
  DatasetCheck, DatasetExportRequest, DatasetProblem, DatasetReply, ExportFormat,
} from '@scope/shared/datasetSchema'
import { exportFormat, FORMAT_LABELS } from '@scope/shared/datasetSchema'
import { directoryName } from '@scope/shared/directories'
import type { ExportProposal } from '@scope/shared/agentSchema'
import type { Recipe } from '@scope/shared/recipe'
import { projectRequest } from '../../store/projects'
import { readableSources, useManagedDatasets } from '../../hooks/useManagedDatasets'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import type { Project, ProjectDirectory } from '@scope/shared/types'
import { releaseGrant as release, requestProjectImage } from '../../api/images'
import { chooseDestination, SaveFolder, type Destination } from './SaveFolder'
import { ExportList } from './ExportList'
import { FindExports } from './FindExports'
import { count, SPLITS } from './labels'
import { useExportJob } from './useExportJob'

const REASONS: Record<DatasetProblem, string> = {
  missing: 'File not found', changed: 'Changed since it was labeled', unreadable: 'Cannot be read', invalid: 'Has an invalid box or class',
}

const json = (body: unknown, signal: AbortSignal): RequestInit =>
  ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })

type Job = ReturnType<typeof useExportJob<DatasetReply>>

export function DatasetExport({ enabled, active, project, proposal, onClose, onStarted }: {
  enabled: boolean
  active: boolean
  project: Project
  // An agent's proposal the user chose to review: the form opens with its settings.
  proposal?: ExportProposal
  onClose?: () => void
  onStarted?: () => void
}) {
  const [open, setOpen] = useState(false)
  const section = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!proposal) return
    setOpen(true)
    section.current?.scrollIntoView({ block: 'start' })
    document.getElementById('dataset-export-heading')?.focus({ preventScroll: true })
  }, [proposal])
  const [saved, setSaved] = useState(0)
  function changed() {
    setSaved((value) => value + 1)
    window.dispatchEvent(new Event('scope-exports-changed'))
  }
  const job = useExportJob<DatasetReply>(project.id, 'dataset', changed)
  if (!enabled) return <JobStatus job={job} />
  return (
    <>
      <section hidden={!active} ref={section} aria-labelledby="dataset-export-heading" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 id="dataset-export-heading" tabIndex={-1} className="text-base font-semibold tracking-tight">Dataset export</h2>
            <p className="text-sm text-muted">Save your reviewed images and boxes as a dataset.</p>
          </div>
          <button type="button" aria-expanded={open} onClick={() => { setOpen(!open); if (open) onClose?.() }} className={btnSecondary}>
            {open ? 'Close' : 'Export dataset'}
          </button>
        </div>
        {open && (
          <ExportForm key={JSON.stringify(project.directories) + (proposal?.id ?? '')} project={project} job={job}
            proposal={proposal} onStarted={onStarted} />
        )}
      </section>
      {(active || job.running) && <JobStatus job={job} />}
      <section aria-labelledby="previous-datasets" className="flex flex-col gap-3 border-t border-line pt-5">
        <h2 id="previous-datasets" className="text-base font-semibold">Previous training datasets</h2>
        <ExportList projectId={project.id} version={saved} />
        <FindExports key={project.id} project={project} onFound={changed} />
      </section>
    </>
  )
}

// The export under way, or how the last one ended. Shown whether or not the form is open.
function JobStatus({ job: { job, running, error, cancel } }: { job: Job }) {
  if (!job && !error) return null
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-line bg-panel p-4">
      {error && <p role="alert" className="break-words text-sm text-danger-soft">{error}</p>}
      {running && job && (
        <>
          <p role="status" className="text-sm text-muted">
            {job.state === 'cancelling' ? 'Cancelling' : job.phase === 'write' ? 'Writing images' : 'Reading images'}…
            You can leave this page; the export goes on.
          </p>
          <progress aria-label="Export progress" value={job.total ? job.done : undefined} max={job.total || undefined} className="block h-1.5 w-full accent-accent" />
          <div><button type="button" className={btnSecondary} disabled={job.state === 'cancelling'} onClick={cancel}>Cancel</button></div>
        </>
      )}
      {job?.state === 'completed' && job.result && <ResultReport result={job.result} />}
      {job?.state === 'cancelled' && <p role="status" className="text-sm text-muted">Export cancelled. Nothing was saved.</p>}
      {job?.state === 'failed' && <p role="alert" className="break-words text-sm text-danger-soft">{job.error}</p>}
    </div>
  )
}

function ExportForm({ project, job, proposal, onStarted }: {
  project: Project
  job: Job
  proposal?: ExportProposal
  onStarted?: () => void
}) {
  const suggested = proposal?.settings
  const managedDatasets = useManagedDatasets(project.id)
  const readable = readableSources(project, managedDatasets)
  // Directory id to its grant, for reading.
  const [grants, setGrants] = useState<Record<string, string>>({})
  const [included, setIncluded] = useState<string[]>([])
  const [saveMode, setSaveMode] = useState<'project' | 'folder'>('project')
  const [destination, setDestination] = useState<Destination>()
  const [choosing, setChoosing] = useState(false)
  const [check, setCheck] = useState<DatasetCheck>()
  const [checking, setChecking] = useState(false)
  const [recheck, setRecheck] = useState(0)
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [recipeId, setRecipeId] = useState(suggested?.recipe?.id ?? '')
  // The proposed recipe's version, until the user picks for themselves.
  const [proposed, setProposed] = useState(suggested?.recipe ?? null)
  const [split, setSplit] = useState(suggested?.split ?? { train: 80, val: 20, test: 0 })
  const [seed, setSeed] = useState(suggested?.seed ?? 0)
  const [keepFrames, setKeepFrames] = useState(suggested?.keepFrames ?? false)
  const [skipProblems, setSkipProblems] = useState(suggested?.skipProblems ?? false)
  const [error, setError] = useState('')
  const [format, setFormat] = useState<ExportFormat>(suggested?.format ?? 'yolo-detect')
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

  // A proposal is reviewed with the folders that can be read without the picker already ticked.
  useEffect(() => {
    if (!proposal) return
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
    })().catch(() => { /* Ticking a folder still works, and says what is wrong. */ })
    return () => { current = false }
  }, [managedDatasets.length, project.id, proposal]) // eslint-disable-line react-hooks/exhaustive-deps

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

  async function confirm(directory: ProjectDirectory) {
    setError('')
    if (grants[directory.id]) return true
    setChoosing(true)
    try {
      // A remembered folder can be read again without the picker; saving to one always asks.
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

  async function chooseFolder(start?: string) {
    setError('')
    setChoosing(true)
    try {
      const chosen = await chooseDestination(start)
      if (!chosen) return // cancelled: the folder chosen before stays
      if (!active.current) return release(chosen.grant)
      if (destination) {
        held.current.delete(destination.grant)
        release(destination.grant)
      }
      held.current.add(chosen.grant)
      setDestination(chosen)
    } catch (failure) {
      if (active.current) setError(failure instanceof Error ? failure.message : 'Could not confirm the folder.')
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
    : proposed && recipe?.revision !== proposed.revision ? 'The proposed recipe changed or is gone. Choose a recipe, or none.'
    : saveMode === 'folder' && !destination ? 'Choose where to save the dataset.'
    : ''

  const running = job.running || job.starting

  async function start() {
    if (saveMode === 'folder' && !destination) return
    setError('')
    const request: DatasetExportRequest = {
      project: project.id, sources: included.map((directory) => ({ directory, grant: grants[directory] })),
      destination: saveMode === 'project' ? { inProject: true } : { grant: destination!.grant }, format,
      split, seed, keepFrames, skipProblems, recipe: recipe ? { id: recipe.id, revision: recipe.revision } : null,
      proposal: proposal?.id,
    }
    await job.start('jobs', request)
    // The server cleared the proposal if the export started.
    if (proposal) onStarted?.()
  }

  if (!readable.length) {
    return (
      <p className="rounded-lg border border-dashed border-line px-6 py-10 text-center text-sm text-muted">
        Assign a readable folder in <Link to={`/project/${project.id}/settings`} className="text-fg underline">Settings → Edit project</Link> first.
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
                      if (await confirm(directory)) setIncluded((list) => [...list, directory.id])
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
          <select aria-label="Recipe" value={recipe || proposed ? recipeId : ''}
            onChange={(e) => { setProposed(null); setRecipeId(e.target.value) }} className={`${inputField} w-full max-w-sm truncate`}>
            <option value="">None, export originals</option>
            {proposed && !recipe && <option value={proposed.id}>Proposed recipe (not available)</option>}
            {recipes.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} (version {entry.revision})</option>)}
          </select>
        </Group>

        <Group title="Format" hint="Only YOLO datasets can be trained here.">
          <select aria-label="Format" value={format} onChange={(e) => setFormat(exportFormat.parse(e.target.value))} className={`${inputField} w-full max-w-sm`}>
            {exportFormat.options.map((value) => <option key={value} value={value}>{FORMAT_LABELS[value]}</option>)}
          </select>
        </Group>

        <Group title="Save to" hint="Each export makes a new numbered folder. Earlier exports are never changed.">
          <div role="radiogroup" aria-label="Where to save dataset" className="flex flex-wrap gap-4 text-sm">
            <label className="flex cursor-pointer items-center gap-2">
              <input type="radio" name="dataset-save-mode" checked={saveMode === 'project'} onChange={() => setSaveMode('project')} className="accent-accent" />
              Save in project
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="radio" name="dataset-save-mode" checked={saveMode === 'folder'} onChange={() => setSaveMode('folder')} className="accent-accent" />
              Save a copy elsewhere
            </label>
          </div>
          {saveMode === 'project' ? (
            <p className="text-xs text-muted">Stores this export inside the project’s workspace folder so it moves and backs up with the project.</p>
          ) : (
            <SaveFolder project={project} destination={destination} disabled={choosing || running}
              assignLink={<Link to={`/project/${project.id}/settings`} className="text-fg underline">Settings → Edit project</Link>}
              onChoose={(start) => void chooseFolder(start)} />
          )}
          <Check checked={skipProblems} onChange={setSkipProblems}>Leave out images that are missing, changed or unreadable</Check>
        </Group>
      </fieldset>

      <div className="flex flex-col gap-3 border-t border-line pt-4">
        {choosing && <p role="status" className="text-sm text-muted">Choose the folder in the system picker…</p>}
        {error && <p role="alert" className="break-words text-sm text-danger-soft">{error}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={btnPrimary} disabled={!!blocked || checking || choosing || running} onClick={() => void start()}>Export dataset</button>
          {blocked && !running && <p className="text-sm text-muted">{blocked}</p>}
        </div>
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
      <p className="font-medium">Saved {result.name} ({FORMAT_LABELS[result.format ?? 'yolo-detect']})</p>
      <p className="break-all font-mono text-xs text-muted">{result.path}</p>
      <p className="text-muted">{splits.map(({ label, images }) => `${label}: ${count(images, 'image')}`).join(' · ')}</p>
      {notes.length > 0 && <p className="text-muted">{notes.join(' ')}</p>}
      {gaps.length > 0 && <p className="text-warn">{gaps.join(' ')} Review more images, or try another seed.</p>}
    </div>
  )
}
