import { useRef, useState } from 'react'
import type { Project } from '@scope/shared/types'
import { NewModelNotice } from './NewModelNotice'
import { RunList, RunView } from './RunView'
import { isActive } from './runs'
import { TrainingForm } from './TrainingForm'
import { useTrainingRuns } from './useTrainingRuns'
import { btnSecondary } from '../../styles'

// The Training tab: choose what to train, review it, start it, and follow the run.
export function TrainingPanel({ project }: { project: Project }) {
  return <Training key={project.id} project={project} />
}

function Training({ project }: { project: Project }) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const { runs, detail, error, update, reload } = useTrainingRuns(project.id, selectedId)
  const runHeading = useRef<HTMLHeadingElement>(null)

  const active = runs?.find(isActive)
  const shown = runs?.find((run) => run.id === selectedId) ?? active ?? runs?.[0]

  return (
    <div className="flex min-w-0 flex-col gap-8">
      {error && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="break-words text-sm text-danger-soft">{error}</p>
          <button type="button" className={btnSecondary} onClick={reload}>Try again</button>
        </div>
      )}

      <NewModelNotice runs={runs} />

      <section aria-labelledby="training-run-heading" className="flex flex-col gap-3">
        <h2 id="training-run-heading" ref={runHeading} tabIndex={-1} className="text-base font-semibold">
          {shown && shown !== active && shown !== runs?.[0] ? 'Earlier run' : active ? 'Current run' : 'Latest run'}
        </h2>
        {!runs ? (
          !error && <p role="status" className="text-sm text-muted">Loading runs…</p>
        ) : !shown ? (
          <p className="text-sm text-muted">No training runs yet.</p>
        ) : (
          <RunView key={shown.id} projectId={project.id} run={detail?.id === shown.id ? detail : shown} onChange={update} />
        )}
        {runs && runs.length > 1 && <RunList runs={runs} shownId={shown?.id} onSelect={setSelectedId} />}
      </section>

      <TrainingForm
        project={project}
        ready={!!runs}
        activeRun={active}
        onStarted={(run) => {
          setSelectedId(null)
          update(run)
          runHeading.current?.focus()
        }}
        onRefused={reload}
      />
    </div>
  )
}
