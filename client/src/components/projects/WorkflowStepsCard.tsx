import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { SavedExport } from '@scope/shared/datasetSchema'
import type { ManagedDataset } from '@scope/shared/managedDataSchema'
import type { Recipe } from '@scope/shared/recipe'
import type { ProjectSummary } from '@scope/shared/summarySchema'
import type { Run } from '@scope/shared/trainingSchema'
import type { Project } from '@scope/shared/types'
import {
  STEP_DESCRIPTIONS,
  STEP_LABELS,
  stepDestination,
  type WorkflowStepId,
} from '@scope/shared/workflowSchema'
import { projectRequest } from '../../store/projects'
import { btnPrimary, btnSecondary } from '../../styles'
import { requestProjectImage } from '../annotate/ProjectImageList'
import { trainingApi } from '../training/api'
import { ArrowRightIcon, CheckIcon } from '../ui/icons'

interface ProgressFacts {
  hasReadableFolder: boolean
  recipeCount: number
  reviewedImages: number
  exportCount: number
  runCount: number
  completedRuns: number
}

function stepDone(step: WorkflowStepId, facts: ProgressFacts): boolean {
  switch (step) {
    case 'data': return facts.hasReadableFolder
    case 'process': return facts.recipeCount > 0
    case 'label': return facts.reviewedImages > 0
    case 'organize': return false
    case 'export': return facts.exportCount > 0
    case 'train': return facts.runCount > 0
    case 'compare': return facts.completedRuns > 1
    case 'graph': return false
  }
}

function stepProgressNote(step: WorkflowStepId, facts: ProgressFacts): string {
  switch (step) {
    case 'data':
      return facts.hasReadableFolder ? 'Folder assigned' : 'Assign a readable folder'
    case 'process':
      return facts.recipeCount > 0
        ? `${facts.recipeCount} saved ${facts.recipeCount === 1 ? 'recipe' : 'recipes'}`
        : 'Optional or not saved yet'
    case 'label':
      return facts.reviewedImages > 0
        ? `${facts.reviewedImages} reviewed ${facts.reviewedImages === 1 ? 'image' : 'images'}`
        : 'No reviewed images yet'
    case 'organize':
      return 'Configure names & layout'
    case 'export':
      return facts.exportCount > 0
        ? `${facts.exportCount} dataset ${facts.exportCount === 1 ? 'export' : 'exports'}`
        : 'Ready when inputs are prepared'
    case 'train':
      return facts.runCount > 0
        ? `${facts.runCount} ${facts.runCount === 1 ? 'run' : 'runs'}`
        : 'Train on a YOLO export'
    case 'compare':
      return facts.completedRuns > 0
        ? `${facts.completedRuns} completed ${facts.completedRuns === 1 ? 'run' : 'runs'}`
        : 'Review runs in History'
    case 'graph':
      return 'Visual flow diagram'
  }
}

// Shown on Overview when a project has an explicit workflow: displays ordered steps,
// current progress and a Continue action to pick up where you left off.
export function WorkflowStepsCard({ project }: { project: Project }) {
  const workflow = project.workflow
  const [facts, setFacts] = useState<ProgressFacts>(() => ({
    hasReadableFolder: project.directories.some((d) => d.access !== 'write'),
    recipeCount: 0,
    reviewedImages: 0,
    exportCount: 0,
    runCount: 0,
    completedRuns: 0,
  }))

  useEffect(() => {
    if (!workflow?.steps.length) return
    let active = true
    const hasReadableFolder = project.directories.some((d) => d.access !== 'write')
    void Promise.allSettled([
      requestProjectImage<ProjectSummary>('summary', { project: project.id }),
      projectRequest<Recipe[]>(`/${encodeURIComponent(project.id)}/recipes`),
      projectRequest<SavedExport[]>(`/${encodeURIComponent(project.id)}/exports`),
      trainingApi<Run[]>(project.id),
      projectRequest<ManagedDataset[]>(`/${encodeURIComponent(project.id)}/datasets`),
    ]).then(([summaryRes, recipesRes, exportsRes, runsRes, datasetsRes]) => {
      if (!active) return
      const summary = summaryRes.status === 'fulfilled' ? summaryRes.value : undefined
      const recipes = recipesRes.status === 'fulfilled' ? recipesRes.value : []
      const exports = exportsRes.status === 'fulfilled' ? exportsRes.value : []
      const runs = runsRes.status === 'fulfilled' ? runsRes.value : []
      const datasets = datasetsRes.status === 'fulfilled' ? datasetsRes.value : []
      setFacts({
        hasReadableFolder: hasReadableFolder || datasets.length > 0,
        recipeCount: recipes.length,
        reviewedImages: (summary?.labeledImages ?? 0) + (summary?.emptyImages ?? 0),
        exportCount: exports.length,
        runCount: runs.length,
        completedRuns: runs.filter((run) => run.state === 'completed').length,
      })
    })
    return () => { active = false }
  }, [project.id, project.directories, workflow])

  if (!workflow?.steps.length) return null

  const nextStep = workflow.steps.find((step) => !stepDone(step, facts)) ?? workflow.steps[0]
  const nextHref = stepDestination(project, nextStep)

  return (
    <section aria-labelledby="workflow-steps-heading" className="flex flex-col gap-4 rounded-lg border border-line bg-panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="workflow-steps-heading" className="text-base font-semibold tracking-tight">Workflow</h2>
          <p className="text-sm text-muted">
            Follow the steps in order or jump to any step at any time.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to={`/project/${project.id}/settings#workflow-tabs`} className={btnSecondary}>
            Workflow &amp; tabs
          </Link>
          <Link to={nextHref} className={btnPrimary}>
            Continue: {STEP_LABELS[nextStep]}
            <ArrowRightIcon width={15} height={15} />
          </Link>
        </div>
      </div>

      <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {workflow.steps.map((step, index) => {
          const done = stepDone(step, facts)
          const isNext = step === nextStep
          return (
            <li key={step}>
              <Link
                to={stepDestination(project, step)}
                className={`flex h-full flex-col gap-1 rounded-md border px-3 py-2.5 transition-colors hover:border-line-hover hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-accent-soft ${
                  isNext ? 'border-accent/60 bg-field' : 'border-line bg-field/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-sm font-medium text-fg">
                    <span
                      aria-hidden="true"
                      className={`grid size-5 shrink-0 place-items-center rounded-full text-xs tabular-nums ${
                        done ? 'bg-accent/25 text-accent-soft' : isNext ? 'bg-accent text-white' : 'bg-panel text-muted'
                      }`}
                    >
                      {done ? <CheckIcon width={12} height={12} /> : index + 1}
                    </span>
                    {STEP_LABELS[step]}
                  </span>
                  <span className="text-xs text-faint">{stepProgressNote(step, facts)}</span>
                </div>
                <p className="text-xs text-muted">{STEP_DESCRIPTIONS[step]}</p>
              </Link>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
