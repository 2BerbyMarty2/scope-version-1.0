import { z } from 'zod'
import { epochMetricsSchema, runStarter, runState, trainingRequest } from './trainingSchema.ts'

// What an agent app gets from /api/agent/*, and the setting that allows it. Replies are built field by
// field on the server, and none of them holds a full path, a description or an image name.

export const agentLevel = z.enum(['off', 'look', 'train'])
export type AgentLevel = z.infer<typeof agentLevel>

export const agentAccessSetting = z.object({ level: agentLevel }).strict()

// What an agent app needs to start the MCP program on this computer. Only for the app's own page.
export const agentSetup = z.object({
  node: z.string(), program: z.string(),
  // The SCOPE_* values that differ from the defaults, so the program finds this server.
  env: z.record(z.string(), z.string()),
  windows: z.boolean(),
})
export type AgentSetup = z.infer<typeof agentSetup>

export const agentAccessReply = z.object({ level: agentLevel, setup: agentSetup })
export type AgentAccessReply = z.infer<typeof agentAccessReply>

const count = z.number().int().nonnegative()
// Null when a folder can't be counted. Never shown as zero.
const maybeCount = count.nullable()
const projectRef = { projectId: z.string(), projectName: z.string() }

export const agentProjectList = z.object({
  projects: z.array(z.object({
    id: z.string(), name: z.string(), tags: z.array(z.string()),
    modelCount: count, folderCount: count, createdAt: z.string(),
  })),
})

export const agentProject = z.object({
  id: z.string(), name: z.string(), tags: z.array(z.string()), createdAt: z.string(),
  // One per folder assigned for reading, by its last name only.
  folders: z.array(z.object({
    name: z.string(), images: maybeCount, reviewed: maybeCount, needsCheck: maybeCount,
    reason: z.string().nullable(),
  })),
  // Over the folders that could be counted. Null when none of them could be.
  totals: z.object({ images: maybeCount, reviewed: maybeCount, needsCheck: maybeCount, foldersNotCounted: count }),
  labeledImages: count, emptyImages: count, boxes: count,
  classes: z.array(z.string()),
  models: z.array(z.object({ id: z.string(), name: z.string().nullable() })),
})

export const agentDatasetList = z.object({
  datasets: z.array(z.object({
    ...projectRef, id: z.string(), name: z.string(), createdAt: z.string(),
    images: z.object({ train: count, val: count, test: count }),
    classes: z.array(z.string()),
    present: z.boolean(), trainable: z.boolean(), reason: z.string().nullable(),
  })),
})

export const agentModelList = z.object({
  models: z.array(z.object({
    id: z.string(), name: z.string(),
    type: z.string().nullable(),
    trainable: z.boolean(), reason: z.string().nullable(),
  })),
})

const run = z.object({
  ...projectRef, id: z.string(),
  state: runState,
  epoch: count, epochs: count,
  datasetId: z.string(), datasetName: z.string(), baseModelId: z.string(),
  createdAt: z.string(), startedAt: z.string().nullable(), finishedAt: z.string().nullable(),
  bestMap5095: z.number().nullable(),
  publishedAs: z.string().nullable(),
  startedBy: runStarter,
})

export const agentRunList = z.object({ runs: z.array(run) })

export const agentRun = run.extend({
  imageSize: count, batch: count, device: z.string().nullable(),
  latestEpoch: epochMetricsSchema.nullable(), bestEpoch: epochMetricsSchema.nullable(),
  error: z.string().nullable(),
  // Only when asked for: the last lines of the training output.
  log: z.array(z.string()).optional(),
})

// The reply to a start: the run, and every setting it uses.
export const agentStartedRun = z.object({
  ...projectRef, id: z.string(), state: runState,
  datasetId: z.string(), datasetName: z.string(), baseModelId: z.string(),
  ...trainingRequest.pick({ epochs: true, imageSize: true, batch: true, device: true, seed: true }).shape,
})

export const agentCancelledRun = z.object({
  id: z.string(), state: runState,
  // False when the run was already stopping, so nothing was done.
  changed: z.boolean(), message: z.string(),
})

export const agentPublishedModel = z.object({
  ...projectRef, runId: z.string(), modelId: z.string(), name: z.string(),
})

export type AgentStartedRun = z.infer<typeof agentStartedRun>
export type AgentCancelledRun = z.infer<typeof agentCancelledRun>
export type AgentPublishedModel = z.infer<typeof agentPublishedModel>
export type AgentProjectList = z.infer<typeof agentProjectList>
export type AgentProject = z.infer<typeof agentProject>
export type AgentDatasetList = z.infer<typeof agentDatasetList>
export type AgentModelList = z.infer<typeof agentModelList>
export type AgentRunList = z.infer<typeof agentRunList>
export type AgentRun = z.infer<typeof agentRun>
