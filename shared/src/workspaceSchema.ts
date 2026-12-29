import { z } from 'zod'

// The workspace: the folder that holds the database, training runs and the agent key. It has an ID, so
// the server can tell the one it expects from an empty or a different folder.
export const WORKSPACE_VERSION = 1

// <workspace>/workspace.json
export const workspaceManifest = z.object({
  kind: z.literal('scope-workspace'),
  schemaVersion: z.literal(WORKSPACE_VERSION),
  workspaceId: z.string().uuid(),
  createdAt: z.string(),
})

// <root>/.scope-workspace.json: which workspace this installation uses. The path is relative, with "/",
// when the workspace is inside the root.
export const workspaceSelection = z.object({
  schemaVersion: z.literal(WORKSPACE_VERSION),
  workspaceId: z.string().uuid(),
  path: z.string().min(1),
})

const problem = z.enum(['missing', 'mismatched', 'unreadable', 'newer'])
export type WorkspaceProblem = z.infer<typeof problem>

export const workspaceStatus = z.discriminatedUnion('state', [
  z.object({ state: z.literal('ready'), path: z.string() }),
  z.object({
    state: problem,
    path: z.string(),
    message: z.string(),
    // SCOPE_PROJECT_DB decides where the database is, so another one can't be chosen.
    fromEnvironment: z.boolean(),
    // <root>/data/.scope holds nothing, so a new workspace can go there.
    defaultFree: z.boolean(),
  }),
])
export type WorkspaceStatus = z.infer<typeof workspaceStatus>

export const workspaceCandidate = z.object({
  token: z.string(),
  kind: z.enum(['locate', 'restore']),
  path: z.string(),
  // null when there is no ID to compare.
  same: z.boolean().nullable(),
  projects: z.number().int().nonnegative(),
  // An older database, upgraded when it is opened.
  upgrades: z.boolean(),
  // Where a restore goes. Locating is always 'here'.
  target: z.enum(['here', 'new']),
})
export type WorkspaceCandidate = z.infer<typeof workspaceCandidate>

const place = z.enum(['default', 'choose'])
export const workspaceApply = z.object({ token: z.string().min(1), place: place.optional() }).strict()
export const workspaceCreate = z.object({ place }).strict()
