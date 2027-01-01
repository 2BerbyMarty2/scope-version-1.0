import { describe, expect, it } from 'vitest'
import {
  editorTabLabel,
  isTabVisible,
  presetWorkflow,
  previewMoveStep,
  previewToggleEditorTool,
  previewToggleOutputTool,
  previewToggleStep,
  previewToggleTab,
  projectStartPath,
  projectWorkflowSchema,
  stepDestination,
  visibleProjectTabs,
  workflowUsesModels,
} from '@scope/shared/workflowSchema'
import {
  planDeliveryNames,
  resolvePatternWithIndex,
  validateFolderName,
  validatePatternSyntax,
} from '@scope/shared/deliveryNaming'

describe('workflowSchema', () => {
  it('validates all built-in presets', () => {
    for (const preset of ['organize', 'process', 'label', 'process-and-label', 'train', 'all'] as const) {
      const wf = presetWorkflow(preset)
      expect(projectWorkflowSchema.safeParse(wf).success).toBe(true)
    }
  })

  it('shows Export between the editor and Training on classic projects', () => {
    const tabs = visibleProjectTabs({ workflow: undefined })
    expect(tabs.map((t) => t.id)).toEqual(['overview', 'editor', 'output', 'training', 'graph', 'history', 'settings'])
    expect(tabs[1].label).toBe('Annotation & Preprocessing')
    expect(isTabVisible({ workflow: undefined }, 'output')).toBe(true)
    expect(projectStartPath({ id: 'p1', workflow: undefined })).toBe('/project/p1')
  })

  it('routes workflow steps and the saved output start tab to Export', () => {
    const workflow = presetWorkflow('all')
    workflow.startTab = 'output'
    const project = { id: 'p1', workflow }
    expect(visibleProjectTabs(project)[2]).toEqual({ id: 'output', path: 'output', label: 'Export' })
    expect(projectStartPath(project)).toBe('/project/p1/output')
    expect(stepDestination(project, 'organize')).toBe('/project/p1/output')
    expect(stepDestination(project, 'export')).toBe('/project/p1/output')
    expect(stepDestination(project, 'data')).toBe('/project/p1#project-data')

    const hidden = previewToggleTab(workflow, 'output', false).next
    expect(isTabVisible({ workflow: hidden }, 'output')).toBe(false)
    expect(visibleProjectTabs({ workflow: hidden }).some((tab) => tab.id === 'output')).toBe(false)
    expect(projectStartPath({ id: 'p1', workflow: hidden })).toBe('/project/p1')
  })

  it('computes dynamic editor tab label and start path', () => {
    const labelOnly = presetWorkflow('label')
    expect(editorTabLabel(labelOnly)).toBe('Label')
    expect(projectStartPath({ id: 'p1', workflow: labelOnly })).toBe('/project/p1/annotation')

    const processOnly = presetWorkflow('process')
    expect(editorTabLabel(processOnly)).toBe('Process')

    const both = presetWorkflow('process-and-label')
    expect(editorTabLabel(both)).toBe('Editor')
    expect(workflowUsesModels(both)).toBe(false)
    expect(workflowUsesModels(presetWorkflow('train'))).toBe(true)
  })

  it('rejects empty editor, duplicate steps, invalid start tab, and bad ordering', () => {
    const base = presetWorkflow('process-and-label')
    expect(projectWorkflowSchema.safeParse({
      ...base,
      editorTools: { boxes: false, preprocess: false, suggestions: false },
    }).success).toBe(false)

    expect(projectWorkflowSchema.safeParse({
      ...base,
      steps: ['data', 'label', 'label'],
    }).success).toBe(false)

    expect(projectWorkflowSchema.safeParse({
      ...base,
      startTab: 'training',
    }).success).toBe(false)

    expect(projectWorkflowSchema.safeParse({
      ...base,
      steps: ['data', 'export', 'organize'],
    }).success).toBe(false)

    // Label before Process is valid!
    expect(projectWorkflowSchema.safeParse({
      ...base,
      steps: ['data', 'label', 'process', 'organize', 'export'],
    }).success).toBe(true)

    // Training without Label is valid!
    const trainOnly = {
      ...presetWorkflow('train'),
      tabs: { data: false, editor: false, output: false, training: true, history: true, graph: false },
      editorTools: { boxes: false, preprocess: false, suggestions: false },
      outputTools: { organize: false, processedImages: false, annotations: false, trainingSplit: false },
      steps: ['train', 'compare'] as const,
      startTab: 'training' as const,
    }
    expect(projectWorkflowSchema.safeParse(trainOnly).success).toBe(true)
  })

  it('previews required changes when toggling tabs, tools and steps', () => {
    const wf = presetWorkflow('process-and-label')
    const hideEditor = previewToggleTab(wf, 'editor', false)
    expect(hideEditor.next.tabs.editor).toBe(false)
    expect(hideEditor.next.steps).not.toContain('process')
    expect(hideEditor.next.steps).not.toContain('label')
    expect(hideEditor.next.startTab).toBe('overview')
    expect(hideEditor.changes.length).toBeGreaterThan(0)

    // Adding label back enables editor and boxes.
    const addLabel = previewToggleStep(hideEditor.next, 'label', true)
    expect(addLabel.next.tabs.editor).toBe(true)
    expect(addLabel.next.editorTools.boxes).toBe(true)
    expect(addLabel.next.steps).toContain('label')

    // Prevents empty editor when turning off the last tool.
    const onlyBoxes = presetWorkflow('label')
    const blocked = previewToggleEditorTool(onlyBoxes, 'boxes', false)
    expect(blocked.blocked).toBeTruthy()

    // Prevents empty output when turning off the last tool.
    const onlyAnnotations = presetWorkflow('label')
    const blockedOut = previewToggleOutputTool(onlyAnnotations, 'annotations', false)
    expect(blockedOut.blocked).toBeTruthy()

    // Allows swapping Process and Label, blocks moving Export before Organize.
    const swapped = previewMoveStep(wf, 1, 1) // process (1) <-> label (2)
    expect(swapped.blocked).toBeUndefined()
    expect(swapped.next.steps).toEqual(['data', 'label', 'process', 'organize', 'export'])

    const badMove = previewMoveStep(wf, 4, -1) // export before organize
    expect(badMove.blocked).toBeTruthy()
  })
})

describe('deliveryNaming', () => {
  it('validates folder names and filename patterns', () => {
    expect(validateFolderName('tea-leaves')).toBeUndefined()
    expect(validateFolderName('../escape')).toBeTruthy()
    expect(validateFolderName('CON')).toBeTruthy()
    expect(validatePatternSyntax('leaf_{index:04}')).toBeUndefined()
    expect(validatePatternSyntax('{folder}_{stem}_{index}')).toBeUndefined()
    expect(validatePatternSyntax('{unknown}')).toBeTruthy()
    expect(validatePatternSyntax('sub/leaf')).toBeTruthy()
    expect(validatePatternSyntax('leaf_{index')).toBeTruthy()
  })

  it('sorts deterministically and catches case-insensitive collisions', () => {
    const plan = planDeliveryNames(
      [
        { id: 'd2:Leaf.jpg', folder: 'b', name: 'Leaf.jpg', extension: '.jpg' },
        { id: 'd1:leaf.png', folder: 'a', name: 'leaf.png', extension: '.png' },
      ],
      { folderName: 'tea-leaves', layout: 'flat', pattern: '{stem}', startIndex: 1, padding: 4 },
    )
    expect(plan.valid).toBe(false)
    expect(plan.collisions.length).toBe(1)

    const fixedPattern = resolvePatternWithIndex('{stem}', 4)
    expect(fixedPattern).toBe('{stem}_{index:04}')
    const fixed = planDeliveryNames(
      [
        { id: 'd2:Leaf.jpg', folder: 'b', name: 'Leaf.jpg', extension: '.jpg' },
        { id: 'd1:leaf.png', folder: 'a', name: 'leaf.png', extension: '.png' },
      ],
      { folderName: 'tea-leaves', layout: 'flat', pattern: fixedPattern, startIndex: 1, padding: 4 },
    )
    expect(fixed.valid).toBe(true)
    expect(fixed.items.map((item) => item.imagePath)).toEqual([
      'images/leaf_0001.png',
      'images/Leaf_0002.jpg',
    ])
    expect(fixed.items.map((item) => item.labelPath)).toEqual([
      'labels/leaf_0001.txt',
      'labels/Leaf_0002.txt',
    ])
  })
})
