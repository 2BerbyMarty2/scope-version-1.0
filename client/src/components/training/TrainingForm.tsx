import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { effectiveOutputTools, isTabVisible } from '@scope/shared/workflowSchema'
import type { SavedExport } from '@scope/shared/datasetSchema'
import { models } from '../../data/models'
import { trainingDefaults, trainingRequest, type Run, type TrainingRequest } from '@scope/shared/trainingSchema'
import { projectRequest } from '../../store/projects'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import type { Project } from '@scope/shared/types'
import { count, SPLITS } from '../export/labels'
import { trainingApi } from './api'
import { DeviceAdvice } from './DeviceAdvice'
import { DEVICE_CHOICES, fieldErrors, NUMBER_FIELDS, toNumber, trainable, type NumberFieldName } from './runs'

interface TrainingFormProps {
  project: Project
  // The runs are known, so it is clear whether one is active.
  ready: boolean
  activeRun: Run | undefined
  onStarted: (run: Run) => void
  onRefused: () => void
}

interface Review {
  request: TrainingRequest
  dataset: SavedExport
  modelName: string
}

export function TrainingForm({ project, ready, activeRun, onStarted, onRefused }: TrainingFormProps) {
  const id = useId()
  const [exports, setExports] = useState<SavedExport[]>()
  const [loadError, setLoadError] = useState('')
  const [reload, setReload] = useState(0)
  const [exportChoice, setExportChoice] = useState('')
  const [modelChoice, setModelChoice] = useState('')
  const [numbers, setNumbers] = useState<Record<NumberFieldName, string>>({
    epochs: `${trainingDefaults.epochs}`, imageSize: `${trainingDefaults.imageSize}`,
    batch: `${trainingDefaults.batch}`, seed: `${trainingDefaults.seed}`,
  })
  const [device, setDevice] = useState<TrainingRequest['device']>(trainingDefaults.device)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [review, setReview] = useState<Review>()
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState('')
  const reviewHeading = useRef<HTMLHeadingElement>(null)
  const reviewButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let current = true
    setLoadError('')
    projectRequest<SavedExport[]>(`/${encodeURIComponent(project.id)}/exports`).then(
      (list) => { if (current) setExports(list) },
      (failure: unknown) => { if (current) setLoadError(failure instanceof Error ? failure.message : 'Could not load the dataset exports.') },
    )
    return () => { current = false }
  }, [project.id, reload])

  useEffect(() => {
    if (review) reviewHeading.current?.focus()
  }, [review])

  const datasets = exports?.filter(trainable) ?? []
  const usable = models.filter((model) =>
    model.type === 'detection' && model.status === 'downloaded' && model.support.status !== 'unsupported')
  const assigned = usable.filter((model) => project.modelIds.includes(model.id))
  const others = usable.filter((model) => !project.modelIds.includes(model.id))
  const ordered = [...assigned, ...others]
  const dataset = datasets.find((entry) => entry.id === exportChoice) ?? datasets[0]
  const model = ordered.find((entry) => entry.id === modelChoice) ?? ordered[0]

  // A change makes the review out of date.
  function edited() {
    setReview(undefined)
    setStartError('')
  }

  function submit() {
    if (!dataset || !model) return
    const parsed = trainingRequest.safeParse({
      exportId: dataset.id,
      modelId: model.id,
      epochs: toNumber(numbers.epochs),
      imageSize: toNumber(numbers.imageSize),
      batch: toNumber(numbers.batch),
      device,
      seed: toNumber(numbers.seed),
    })
    setStartError('')
    if (!parsed.success) {
      const found = fieldErrors(parsed.error.issues)
      setErrors(found)
      setReview(undefined)
      document.getElementById(`${id}-${Object.keys(found)[0]}`)?.focus()
      return
    }
    setErrors({})
    setReview({ request: parsed.data, dataset, modelName: model.name })
  }

  async function start() {
    if (!review || starting || activeRun || !ready) return
    setStarting(true)
    setStartError('')
    try {
      const run = await trainingApi<Run>(project.id, '', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(review.request),
      })
      setReview(undefined)
      onStarted(run)
    } catch (failure) {
      setStartError(failure instanceof Error ? failure.message : 'The run could not be started.')
      onRefused()
    } finally {
      setStarting(false)
    }
  }

  const fieldProps = (field: string) => ({
    id: `${id}-${field}`,
    'aria-invalid': !!errors[field],
    'aria-describedby': errors[field] ? `${id}-${field}-error` : undefined,
  })
  const fieldError = (field: string) =>
    errors[field] && <p id={`${id}-${field}-error`} role="alert" className="text-xs text-danger-soft">{errors[field]}</p>

  let body: ReactNode
  if (loadError) {
    body = (
      <div className="flex flex-wrap items-center gap-3">
        <p role="alert" className="break-words text-sm text-danger-soft">{loadError}</p>
        <button type="button" className={btnSecondary} onClick={() => setReload((value) => value + 1)}>Try again</button>
      </div>
    )
  } else if (!exports) {
    body = <p role="status" className="text-sm text-muted">Loading dataset exports…</p>
  } else if (!datasets.length) {
    body = (
      <p className="rounded-lg border border-dashed border-line px-6 py-10 text-center text-sm text-muted">
        Training needs a YOLO export that is still in its folder and has both training and validation images. COCO and
        Pascal VOC exports can’t be trained on here.{' '}
        {isTabVisible(project, 'output') && effectiveOutputTools(project.workflow).trainingSplit ? (
          <Link to={`/project/${project.id}/output?mode=dataset`} className="text-accent-soft underline">Export a training dataset</Link>
        ) : (
          <Link to={`/project/${project.id}/settings#workflow-tabs`} className="text-accent-soft underline">Enable training dataset export in Settings</Link>
        )}.
      </p>
    )
  } else if (!model) {
    body = (
      <p className="rounded-lg border border-dashed border-line px-6 py-10 text-center text-sm text-muted">
        No downloaded detection model can be trained yet. <Link to="/models" className="text-accent-soft underline">See the models</Link>.
      </p>
    )
  } else {
    body = (
      <div className="flex flex-col gap-4 rounded-lg border border-line bg-panel p-4">
        <form noValidate className="flex min-w-0 flex-col gap-4" onSubmit={(event) => { event.preventDefault(); submit() }}>
          <fieldset disabled={starting} className="flex min-w-0 flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field htmlFor={`${id}-exportId`} label="Dataset export">
                <select {...fieldProps('exportId')} value={dataset.id} className={`${inputField} w-full truncate`}
                  onChange={(e) => { setExportChoice(e.target.value); edited() }}>
                  {datasets.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name} ({entry.counts.train!.images} training, {entry.counts.val!.images} validation)
                    </option>
                  ))}
                </select>
                {fieldError('exportId')}
              </Field>
              <Field htmlFor={`${id}-modelId`} label="Base model">
                <select {...fieldProps('modelId')} value={model.id} className={`${inputField} w-full truncate`}
                  onChange={(e) => { setModelChoice(e.target.value); edited() }}>
                  {assigned.length > 0 && <optgroup label="Assigned to this project">
                    {assigned.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                  </optgroup>}
                  {others.length > 0 && <optgroup label={assigned.length ? 'Other models' : 'Downloaded models'}>
                    {others.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                  </optgroup>}
                </select>
                {fieldError('modelId')}
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              {(Object.keys(NUMBER_FIELDS) as NumberFieldName[]).map((field) => (
                <Field key={field} htmlFor={`${id}-${field}`} label={NUMBER_FIELDS[field].label}>
                  <input {...fieldProps(field)} type="number" inputMode="numeric" value={numbers[field]} className={`${inputField} w-full`}
                    step={field === 'imageSize' ? 32 : 1}
                    onChange={(e) => { setNumbers({ ...numbers, [field]: e.target.value }); edited() }} />
                  {fieldError(field)}
                </Field>
              ))}
              <Field htmlFor={`${id}-device`} label="Device">
                <select {...fieldProps('device')} value={device} className={`${inputField} w-full`}
                  onChange={(e) => { setDevice(e.target.value as TrainingRequest['device']); edited() }}>
                  {Object.entries(DEVICE_CHOICES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                {fieldError('device')}
              </Field>
            </div>
          </fieldset>
          <DeviceAdvice model={model} />
          {!review && (
            <div className="flex flex-wrap items-center gap-3">
              <button ref={reviewButton} type="submit" className={btnPrimary} disabled={!ready || !!activeRun}>Review</button>
              {activeRun && <p className="text-sm text-muted">A run is already active in this project. Wait for it to finish or cancel it.</p>}
            </div>
          )}
        </form>

        {review && (
          <div role="group" aria-labelledby={`${id}-review`} className="flex flex-col gap-3 border-t border-line pt-4">
            <h3 id={`${id}-review`} ref={reviewHeading} tabIndex={-1} className="text-sm font-semibold">Review before starting</h3>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
              <Row term="Dataset export">{review.dataset.name}</Row>
              <Row term="Images">
                {SPLITS.flatMap(({ id: split, label }) => {
                  const images = review.dataset.counts[split]?.images
                  return images ? [`${label}: ${count(images, 'image')}`] : []
                }).join(' · ')}
              </Row>
              <Row term="Base model">{review.modelName}</Row>
              <Row term="Epochs">{review.request.epochs}</Row>
              <Row term="Image size">{review.request.imageSize}</Row>
              <Row term="Batch">{review.request.batch}</Row>
              <Row term="Device">{DEVICE_CHOICES[review.request.device]}</Row>
              <Row term="Seed">{review.request.seed}</Row>
            </dl>
            <p className="text-sm text-muted">Training can take a long time. It keeps running if you close this page or the app.</p>
            {startError && <p role="alert" className="break-words text-sm text-danger-soft">{startError}</p>}
            {activeRun && <p className="text-sm text-muted">A run is already active in this project. Wait for it to finish or cancel it.</p>}
            <div className="flex flex-wrap gap-3">
              <button type="button" className={btnPrimary} disabled={starting || !ready || !!activeRun} onClick={() => void start()}>
                {starting ? 'Starting…' : 'Start training'}
              </button>
              <button type="button" className={btnSecondary} disabled={starting}
                onClick={() => {
                  edited()
                  // The Review button comes back with the next render.
                  requestAnimationFrame(() => reviewButton.current?.focus())
                }}>Back</button>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <section aria-labelledby={`${id}-heading`} className="flex flex-col gap-3">
      <h2 id={`${id}-heading`} className="text-base font-semibold">New training run</h2>
      {body}
    </section>
  )
}

function Field({ htmlFor, label, children }: { htmlFor: string; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={htmlFor} className="text-xs font-medium text-muted">{label}</label>
      {children}
    </div>
  )
}

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted">{term}</dt>
      <dd className="break-words">{children}</dd>
    </>
  )
}
