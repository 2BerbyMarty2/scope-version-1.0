import { z } from 'zod'
import type { Project } from './types.ts'

// Versioned project workflow & tab visibility configuration (Plan 18).
// Always saved as explicit selections so future preset updates never silently
// change existing projects. Projects without `workflow` keep the legacy
// six-tab layout until the user opts in.

export const WORKFLOW_VERSION = 1

export const workflowPresetIdSchema = z.enum([
  'organize',
  'process',
  'label',
  'process-and-label',
  'train',
  'all',
  'custom',
])
export type WorkflowPresetId = z.infer<typeof workflowPresetIdSchema>

export const optionalTabIdSchema = z.enum(['data', 'editor', 'output', 'training', 'history', 'graph'])
export type OptionalTabId = z.infer<typeof optionalTabIdSchema>

export const projectTabIdSchema = z.enum([
  'overview',
  'data',
  'editor',
  'output',
  'training',
  'history',
  'graph',
  'settings',
])
export type ProjectTabId = z.infer<typeof projectTabIdSchema>

export const workflowStepIdSchema = z.enum([
  'data',
  'process',
  'label',
  'organize',
  'export',
  'train',
  'compare',
  'graph',
])
export type WorkflowStepId = z.infer<typeof workflowStepIdSchema>

export const editorToolsSchema = z.object({
  boxes: z.boolean(),
  preprocess: z.boolean(),
  suggestions: z.boolean(),
})
export type EditorTools = z.infer<typeof editorToolsSchema>

export const outputToolsSchema = z.object({
  organize: z.boolean(),
  processedImages: z.boolean(),
  annotations: z.boolean(),
  trainingSplit: z.boolean(),
})
export type OutputTools = z.infer<typeof outputToolsSchema>

export const projectTabsConfigSchema = z.object({
  data: z.boolean().default(true),
  editor: z.boolean(),
  output: z.boolean(),
  training: z.boolean(),
  history: z.boolean(),
  graph: z.boolean(),
})
export type ProjectTabsConfig = z.infer<typeof projectTabsConfigSchema>

export const projectWorkflowBaseSchema = z.object({
  version: z.literal(WORKFLOW_VERSION),
  preset: workflowPresetIdSchema,
  tabs: projectTabsConfigSchema,
  editorTools: editorToolsSchema,
  outputTools: outputToolsSchema,
  steps: z.array(workflowStepIdSchema).max(12),
  startTab: projectTabIdSchema,
})

export type ProjectWorkflow = z.infer<typeof projectWorkflowBaseSchema>

export function workflowValidationErrors(workflow: ProjectWorkflow): string[] {
  const errors: string[] = []
  const { tabs, editorTools, outputTools, steps, startTab } = workflow

  if (tabs.editor && !editorTools.boxes && !editorTools.preprocess) {
    errors.push('Enable Bounding boxes and classes or Preprocessing when the Editor tab is visible.')
  }
  if (editorTools.suggestions && !editorTools.boxes) {
    errors.push('Model suggestions require Bounding boxes and classes.')
  }
  if (tabs.output && !outputTools.organize && !outputTools.processedImages && !outputTools.annotations && !outputTools.trainingSplit) {
    errors.push('Enable at least one export tool when the Export tab is visible.')
  }
  if (new Set(steps).size !== steps.length) {
    errors.push('Workflow steps cannot contain duplicates.')
  }

  // Step ordering rules when present.
  const indexOf = (step: WorkflowStepId) => steps.indexOf(step)
  const dataIndex = indexOf('data')
  if (dataIndex > 0) {
    errors.push('Add data must come before other workflow steps.')
  }
  const organizeIndex = indexOf('organize')
  const exportIndex = indexOf('export')
  if (organizeIndex !== -1 && exportIndex !== -1 && exportIndex < organizeIndex) {
    errors.push('Export must come after Organize.')
  }
  const trainIndex = indexOf('train')
  const compareIndex = indexOf('compare')
  if (trainIndex !== -1 && compareIndex !== -1 && compareIndex < trainIndex) {
    errors.push('Compare runs must come after Train.')
  }

  // Step <-> tab & tool consistency.
  if (steps.includes('process') && (!tabs.editor || !editorTools.preprocess)) {
    errors.push('The Process step requires the Editor tab with Preprocessing enabled.')
  }
  if (steps.includes('label') && (!tabs.editor || !editorTools.boxes)) {
    errors.push('The Label step requires the Editor tab with Bounding boxes enabled.')
  }
  if (steps.includes('organize') && (!tabs.output || !outputTools.organize)) {
    errors.push('The Organize step requires the Export tab with Rename and organize enabled.')
  }
  if (steps.includes('export') && !tabs.output) {
    errors.push('The Export step requires the Export tab.')
  }
  if (steps.includes('train') && !tabs.training) {
    errors.push('The Train step requires the Training tab.')
  }
  if (steps.includes('compare') && !tabs.history) {
    errors.push('The Compare runs step requires the History tab.')
  }
  if (steps.includes('graph') && !tabs.graph) {
    errors.push('The Graph step requires the Graph tab.')
  }

  // Start tab must be visible.
  if (startTab !== 'overview' && startTab !== 'settings' && !tabs[startTab]) {
    errors.push('The starting tab must be visible.')
  }

  return errors
}

export const projectWorkflowSchema = projectWorkflowBaseSchema.superRefine((workflow, ctx) => {
  for (const message of workflowValidationErrors(workflow)) {
    ctx.addIssue({ code: 'custom', message })
  }
})

export interface WorkflowPresetInfo {
  id: WorkflowPresetId
  label: string
  description: string
  workflow: ProjectWorkflow
}

export const WORKFLOW_PRESETS: WorkflowPresetInfo[] = [
  {
    id: 'organize',
    label: 'Organize files',
    description: 'Add images, group and rename them, and save copies.',
    workflow: {
      version: WORKFLOW_VERSION,
      preset: 'organize',
      tabs: { data: true, editor: false, output: true, training: false, history: false, graph: false },
      editorTools: { boxes: false, preprocess: false, suggestions: false },
      outputTools: { organize: true, processedImages: false, annotations: false, trainingSplit: false },
      steps: ['data', 'organize', 'export'],
      startTab: 'data',
    },
  },
  {
    id: 'process',
    label: 'Process images',
    description: 'Add images, apply a preprocessing recipe, and save named copies.',
    workflow: {
      version: WORKFLOW_VERSION,
      preset: 'process',
      tabs: { data: true, editor: true, output: true, training: false, history: false, graph: false },
      editorTools: { boxes: false, preprocess: true, suggestions: false },
      outputTools: { organize: true, processedImages: true, annotations: false, trainingSplit: false },
      steps: ['data', 'process', 'organize', 'export'],
      startTab: 'editor',
    },
  },
  {
    id: 'label',
    label: 'Label images',
    description: 'Add images, draw boxes and review, then export labels.',
    workflow: {
      version: WORKFLOW_VERSION,
      preset: 'label',
      tabs: { data: true, editor: true, output: true, training: false, history: false, graph: false },
      editorTools: { boxes: true, preprocess: false, suggestions: false },
      outputTools: { organize: false, processedImages: false, annotations: true, trainingSplit: false },
      steps: ['data', 'label', 'export'],
      startTab: 'editor',
    },
  },
  {
    id: 'process-and-label',
    label: 'Process and label',
    description: 'Prepare images, draw boxes and review, then organize and export.',
    workflow: {
      version: WORKFLOW_VERSION,
      preset: 'process-and-label',
      tabs: { data: true, editor: true, output: true, training: false, history: false, graph: false },
      editorTools: { boxes: true, preprocess: true, suggestions: false },
      outputTools: { organize: true, processedImages: true, annotations: true, trainingSplit: false },
      steps: ['data', 'process', 'label', 'organize', 'export'],
      startTab: 'editor',
    },
  },
  {
    id: 'train',
    label: 'Train a detector',
    description: 'Label images, export a YOLO dataset, train a model and compare runs.',
    workflow: {
      version: WORKFLOW_VERSION,
      preset: 'train',
      tabs: { data: true, editor: true, output: true, training: true, history: true, graph: false },
      editorTools: { boxes: true, preprocess: true, suggestions: true },
      outputTools: { organize: false, processedImages: false, annotations: false, trainingSplit: true },
      steps: ['data', 'label', 'export', 'train', 'compare'],
      startTab: 'overview',
    },
  },
  {
    id: 'all',
    label: 'All tools',
    description: 'Show every available tool, including model suggestions and Graph.',
    workflow: {
      version: WORKFLOW_VERSION,
      preset: 'all',
      tabs: { data: true, editor: true, output: true, training: true, history: true, graph: true },
      editorTools: { boxes: true, preprocess: true, suggestions: true },
      outputTools: { organize: true, processedImages: true, annotations: true, trainingSplit: true },
      steps: ['data', 'process', 'label', 'organize', 'export', 'train', 'compare'],
      startTab: 'overview',
    },
  },
]

export function presetWorkflow(preset: Exclude<WorkflowPresetId, 'custom'>): ProjectWorkflow {
  const found = WORKFLOW_PRESETS.find((entry) => entry.id === preset) ?? WORKFLOW_PRESETS[WORKFLOW_PRESETS.length - 1]
  return {
    version: WORKFLOW_VERSION,
    preset: found.id,
    tabs: { ...found.workflow.tabs },
    editorTools: { ...found.workflow.editorTools },
    outputTools: { ...found.workflow.outputTools },
    steps: [...found.workflow.steps],
    startTab: found.workflow.startTab,
  }
}

export const STEP_LABELS: Record<WorkflowStepId, string> = {
  data: 'Add data',
  process: 'Process',
  label: 'Label',
  organize: 'Organize',
  export: 'Export',
  train: 'Train',
  compare: 'Compare runs',
  graph: 'Graph',
}

export const STEP_DESCRIPTIONS: Record<WorkflowStepId, string> = {
  data: 'Assign and confirm readable image folders.',
  process: 'Configure preprocessing steps and save a recipe.',
  label: 'Draw bounding boxes, assign classes and review images.',
  organize: 'Choose folder naming, layout and filename patterns.',
  export: 'Save processed copies, labels, ZIP archives or training datasets.',
  train: 'Train a detection model on an exported YOLO dataset.',
  compare: 'Compare completed training runs and publish weights.',
  graph: 'Map how models and directories relate in this project.',
}

export const ALL_STEP_IDS: WorkflowStepId[] = [
  'data',
  'process',
  'label',
  'organize',
  'export',
  'train',
  'compare',
  'graph',
]

export const OPTIONAL_TAB_LABELS: Record<OptionalTabId, string> = {
  data: 'Data',
  editor: 'Editor',
  output: 'Export',
  training: 'Training',
  history: 'History',
  graph: 'Graph',
}

export function editorTabLabel(workflow: ProjectWorkflow | undefined): string {
  if (!workflow) return 'Annotation & Preprocessing'
  const { boxes, preprocess } = workflow.editorTools
  if (boxes && preprocess) return 'Editor'
  if (boxes) return 'Label'
  if (preprocess) return 'Process'
  return 'Editor'
}

export function tabLabel(tabId: ProjectTabId, workflow: ProjectWorkflow | undefined): string {
  switch (tabId) {
    case 'overview': return 'Overview'
    case 'data': return 'Data'
    case 'editor': return editorTabLabel(workflow)
    case 'output': return 'Export'
    case 'training': return 'Training'
    case 'history': return 'History'
    case 'graph': return 'Graph'
    case 'settings': return 'Settings'
  }
}

export function tabRouteSegment(tabId: ProjectTabId): string {
  switch (tabId) {
    case 'overview': return ''
    case 'data': return 'data'
    case 'editor': return 'annotation'
    case 'output': return 'output'
    case 'training': return 'training'
    case 'history': return 'history'
    case 'graph': return 'graph'
    case 'settings': return 'settings'
  }
}

export interface ProjectTabDestination {
  id: ProjectTabId
  path: string
  label: string
}

// Single source of truth for visible project tabs across header, routes, Overview and Guide.
// Data stays on Overview. Classic projects expose the training dataset form in Export.
export function visibleProjectTabs(project: Pick<Project, 'workflow'>): ProjectTabDestination[] {
  const workflow = project.workflow
  if (!workflow) {
    return [
      { id: 'overview', path: '', label: 'Overview' },
      { id: 'editor', path: 'annotation', label: 'Annotation & Preprocessing' },
      { id: 'output', path: 'output', label: 'Export' },
      { id: 'training', path: 'training', label: 'Training' },
      { id: 'graph', path: 'graph', label: 'Graph' },
      { id: 'history', path: 'history', label: 'History' },
      { id: 'settings', path: 'settings', label: 'Settings' },
    ]
  }
  const list: ProjectTabDestination[] = [{ id: 'overview', path: '', label: 'Overview' }]
  const optionalOrder: OptionalTabId[] = ['editor', 'output', 'training', 'history', 'graph']
  for (const id of optionalOrder) {
    if (workflow.tabs[id]) {
      list.push({ id, path: tabRouteSegment(id), label: tabLabel(id, workflow) })
    }
  }
  list.push({ id: 'settings', path: 'settings', label: 'Settings' })
  return list
}

export function isTabVisible(project: Pick<Project, 'workflow'>, tabId: ProjectTabId): boolean {
  if (tabId === 'overview' || tabId === 'settings') return true
  if (!project.workflow) return true
  return project.workflow.tabs[tabId]
}

export function projectStartPath(project: Pick<Project, 'id' | 'workflow'>): string {
  const base = `/project/${project.id}`
  const start = project.workflow?.startTab
  if (!start || start === 'overview' || start === 'data' || !isTabVisible(project, start)) return base
  const segment = tabRouteSegment(start)
  return segment ? `${base}/${segment}` : base
}

export function workflowUsesModels(workflow: ProjectWorkflow | undefined): boolean {
  if (!workflow) return true
  return (
    workflow.tabs.training ||
    workflow.tabs.history ||
    workflow.tabs.graph ||
    (workflow.tabs.editor && workflow.editorTools.suggestions)
  )
}

export function effectiveEditorTools(workflow: ProjectWorkflow | undefined): EditorTools {
  if (!workflow) return { boxes: true, preprocess: true, suggestions: true }
  return workflow.editorTools
}

export function effectiveOutputTools(workflow: ProjectWorkflow | undefined): OutputTools {
  if (!workflow) return { organize: false, processedImages: false, annotations: false, trainingSplit: true }
  return workflow.outputTools
}

export function stepDestination(project: Pick<Project, 'id' | 'workflow'>, step: WorkflowStepId): string {
  const base = `/project/${project.id}`
  switch (step) {
    case 'data': return `${base}#project-data`
    case 'process': return `${base}/annotation?panel=preprocess`
    case 'label': return `${base}/annotation?panel=annotate`
    case 'organize':
    case 'export': return `${base}/output`
    case 'train': return `${base}/training`
    case 'compare': return `${base}/history`
    case 'graph': return `${base}/graph`
  }
}

export function labelComesBeforeProcess(workflow: ProjectWorkflow | undefined): boolean {
  if (!workflow) return true
  const labelIndex = workflow.steps.indexOf('label')
  const processIndex = workflow.steps.indexOf('process')
  if (labelIndex === -1 || processIndex === -1) return true
  return labelIndex < processIndex
}

export interface WorkflowMutationPreview {
  next: ProjectWorkflow
  changes: string[]
  blocked?: string
}

function cloneWorkflow(workflow: ProjectWorkflow): ProjectWorkflow {
  return {
    ...workflow,
    tabs: { ...workflow.tabs },
    editorTools: { ...workflow.editorTools },
    outputTools: { ...workflow.outputTools },
    steps: [...workflow.steps],
  }
}

function markCustomIfNeeded(workflow: ProjectWorkflow) {
  const match = WORKFLOW_PRESETS.find((entry) =>
    JSON.stringify({ ...entry.workflow, preset: 'custom' }) === JSON.stringify({ ...workflow, preset: 'custom' }),
  )
  workflow.preset = match ? match.id : 'custom'
}

// Re-inserts a step in a valid position respecting ordering rules.
function insertStepInOrder(steps: WorkflowStepId[], step: WorkflowStepId): WorkflowStepId[] {
  if (steps.includes(step)) return steps
  const next = [...steps]
  if (step === 'data') return ['data', ...next]
  if (step === 'organize') {
    const exportIdx = next.indexOf('export')
    if (exportIdx !== -1) {
      next.splice(exportIdx, 0, 'organize')
      return next
    }
  }
  if (step === 'train') {
    const compareIdx = next.indexOf('compare')
    if (compareIdx !== -1) {
      next.splice(compareIdx, 0, 'train')
      return next
    }
  }
  // Default: insert in canonical order relative to existing steps.
  const canonicalIndex = ALL_STEP_IDS.indexOf(step)
  const insertAt = next.findIndex((existing) => ALL_STEP_IDS.indexOf(existing) > canonicalIndex)
  if (insertAt === -1) next.push(step)
  else next.splice(insertAt, 0, step)
  return next
}

export function previewToggleTab(workflow: ProjectWorkflow, tabId: OptionalTabId, enabled: boolean): WorkflowMutationPreview {
  const next = cloneWorkflow(workflow)
  const changes: string[] = []
  if (next.tabs[tabId] === enabled) return { next, changes }

  next.tabs[tabId] = enabled
  if (enabled) {
    if (tabId === 'editor' && !next.editorTools.boxes && !next.editorTools.preprocess) {
      next.editorTools.boxes = true
      changes.push('Enables Bounding boxes and classes so the Editor is not empty.')
    }
    if (tabId === 'output' && !next.outputTools.organize && !next.outputTools.processedImages && !next.outputTools.annotations && !next.outputTools.trainingSplit) {
      next.outputTools.annotations = true
      changes.push('Enables Annotation files so Export has at least one tool.')
    }
  } else {
    const removedSteps: WorkflowStepId[] = []
    if (tabId === 'editor') {
      for (const s of ['process', 'label'] as const) {
        if (next.steps.includes(s)) removedSteps.push(s)
      }
    } else if (tabId === 'output') {
      for (const s of ['organize', 'export'] as const) {
        if (next.steps.includes(s)) removedSteps.push(s)
      }
    } else if (tabId === 'training' && next.steps.includes('train')) {
      removedSteps.push('train')
    } else if (tabId === 'history' && next.steps.includes('compare')) {
      removedSteps.push('compare')
    } else if (tabId === 'data' && next.steps.includes('data')) {
      removedSteps.push('data')
    } else if (tabId === 'graph' && next.steps.includes('graph')) {
      removedSteps.push('graph')
    }
    if (removedSteps.length) {
      next.steps = next.steps.filter((s) => !removedSteps.includes(s))
      changes.push(`Removes step${removedSteps.length === 1 ? '' : 's'}: ${removedSteps.map((s) => STEP_LABELS[s]).join(', ')}.`)
    }
    if (next.startTab === tabId) {
      next.startTab = 'overview'
      changes.push('Changes starting tab to Overview.')
    }
  }

  markCustomIfNeeded(next)
  return { next, changes }
}

export function previewToggleEditorTool(
  workflow: ProjectWorkflow,
  tool: keyof EditorTools,
  enabled: boolean,
): WorkflowMutationPreview {
  const next = cloneWorkflow(workflow)
  const changes: string[] = []
  if (next.editorTools[tool] === enabled) return { next, changes }

  if (!enabled && next.tabs.editor) {
    const remainingBoxes = tool === 'boxes' ? false : next.editorTools.boxes
    const remainingPreprocess = tool === 'preprocess' ? false : next.editorTools.preprocess
    if (!remainingBoxes && !remainingPreprocess) {
      return {
        next: workflow,
        changes: [],
        blocked: 'Keep at least one Editor tool enabled, or hide the Editor tab instead.',
      }
    }
  }

  next.editorTools[tool] = enabled
  if (enabled) {
    if (!next.tabs.editor) {
      next.tabs.editor = true
      changes.push('Shows the Editor tab.')
    }
    if (tool === 'suggestions' && !next.editorTools.boxes) {
      next.editorTools.boxes = true
      changes.push('Enables Bounding boxes and classes (required for Model suggestions).')
    }
  } else {
    if (tool === 'boxes') {
      if (next.editorTools.suggestions) {
        next.editorTools.suggestions = false
        changes.push('Turns off Model suggestions (requires Bounding boxes).')
      }
      if (next.steps.includes('label')) {
        next.steps = next.steps.filter((s) => s !== 'label')
        changes.push('Removes the Label step.')
      }
    }
    if (tool === 'preprocess' && next.steps.includes('process')) {
      next.steps = next.steps.filter((s) => s !== 'process')
      changes.push('Removes the Process step.')
    }
  }

  markCustomIfNeeded(next)
  return { next, changes }
}

export function previewToggleOutputTool(
  workflow: ProjectWorkflow,
  tool: keyof OutputTools,
  enabled: boolean,
): WorkflowMutationPreview {
  const next = cloneWorkflow(workflow)
  const changes: string[] = []
  if (next.outputTools[tool] === enabled) return { next, changes }

  next.outputTools[tool] = enabled
  if (enabled) {
    if (!next.tabs.output) {
      next.tabs.output = true
      changes.push('Shows the Export tab.')
    }
  } else {
    const anyLeft = next.outputTools.organize || next.outputTools.processedImages || next.outputTools.annotations || next.outputTools.trainingSplit
    if (!anyLeft && next.tabs.output) {
      return {
        next: workflow,
        changes: [],
        blocked: 'Keep at least one export tool enabled, or hide the Export tab instead.',
      }
    }
    if (tool === 'organize' && next.steps.includes('organize')) {
      next.steps = next.steps.filter((s) => s !== 'organize')
      changes.push('Removes the Organize step.')
    }
  }

  markCustomIfNeeded(next)
  return { next, changes }
}

export function previewToggleStep(workflow: ProjectWorkflow, step: WorkflowStepId, included: boolean): WorkflowMutationPreview {
  const next = cloneWorkflow(workflow)
  const changes: string[] = []
  const has = next.steps.includes(step)
  if (has === included) return { next, changes }

  if (!included) {
    next.steps = next.steps.filter((s) => s !== step)
    markCustomIfNeeded(next)
    return { next, changes }
  }

  // Adding a step automatically enables any required tab/tool and reports the change.
  if (step === 'process') {
    if (!next.tabs.editor) {
      next.tabs.editor = true
      changes.push('Shows the Editor tab.')
    }
    if (!next.editorTools.preprocess) {
      next.editorTools.preprocess = true
      changes.push('Enables Preprocessing in the Editor.')
    }
  } else if (step === 'label') {
    if (!next.tabs.editor) {
      next.tabs.editor = true
      changes.push('Shows the Editor tab.')
    }
    if (!next.editorTools.boxes) {
      next.editorTools.boxes = true
      changes.push('Enables Bounding boxes and classes in the Editor.')
    }
  } else if (step === 'organize') {
    if (!next.tabs.output) {
      next.tabs.output = true
      changes.push('Shows the Export tab.')
    }
    if (!next.outputTools.organize) {
      next.outputTools.organize = true
      changes.push('Enables Rename and organize in Export.')
    }
  } else if (step === 'export') {
    if (!next.tabs.output) {
      next.tabs.output = true
      changes.push('Shows the Export tab.')
      if (!next.outputTools.organize && !next.outputTools.processedImages && !next.outputTools.annotations && !next.outputTools.trainingSplit) {
        next.outputTools.annotations = true
        changes.push('Enables Annotation files in Export.')
      }
    }
  } else if (step === 'train') {
    if (!next.tabs.training) {
      next.tabs.training = true
      changes.push('Shows the Training tab.')
    }
  } else if (step === 'compare') {
    if (!next.tabs.history) {
      next.tabs.history = true
      changes.push('Shows the History tab.')
    }
  } else if (step === 'data') {
    if (!next.tabs.data) {
      next.tabs.data = true
      changes.push('Shows the Data tab.')
    }
  } else if (step === 'graph') {
    if (!next.tabs.graph) {
      next.tabs.graph = true
      changes.push('Shows the Graph tab.')
    }
  }

  next.steps = insertStepInOrder(next.steps, step)
  markCustomIfNeeded(next)
  return { next, changes }
}

export function canMoveStep(steps: WorkflowStepId[], index: number, direction: -1 | 1): string | undefined {
  const target = index + direction
  if (index < 0 || index >= steps.length || target < 0 || target >= steps.length) {
    return 'Cannot move past the edge of the workflow.'
  }
  const swapped = [...steps]
  ;[swapped[index], swapped[target]] = [swapped[target], swapped[index]]
  const dataIndex = swapped.indexOf('data')
  if (dataIndex > 0) return 'Add data must stay first.'
  const organizeIndex = swapped.indexOf('organize')
  const exportIndex = swapped.indexOf('export')
  if (organizeIndex !== -1 && exportIndex !== -1 && exportIndex < organizeIndex) {
    return 'Export must stay after Organize.'
  }
  const trainIndex = swapped.indexOf('train')
  const compareIndex = swapped.indexOf('compare')
  if (trainIndex !== -1 && compareIndex !== -1 && compareIndex < trainIndex) {
    return 'Compare runs must stay after Train.'
  }
  return undefined
}

export function previewMoveStep(workflow: ProjectWorkflow, index: number, direction: -1 | 1): WorkflowMutationPreview {
  const blocked = canMoveStep(workflow.steps, index, direction)
  if (blocked) return { next: workflow, changes: [], blocked }
  const next = cloneWorkflow(workflow)
  const target = index + direction
  ;[next.steps[index], next.steps[target]] = [next.steps[target], next.steps[index]]
  markCustomIfNeeded(next)
  return { next, changes: [] }
}
