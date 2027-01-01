import { realpathSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { homedir, userInfo } from 'node:os'
import path from 'node:path'
import {
  agentAccessSetting, exportProposalRequest, type AgentCancelledRun, type AgentDatasetCheck, type AgentExportProposal,
  type AgentDatasetList, type AgentModelList, type AgentProject,
  type AgentProjectList, type AgentPublishedModel, type AgentRun, type AgentRunList, type AgentStartedRun,
} from '@scope/shared/agentSchema'
import { hasWeights } from '@scope/shared/modelFilesSchema'
import { directoryName } from '@scope/shared/directories'
import { bestEpoch, epochMetricsSchema, trainingDefaults, type EpochMetrics, type Run } from '@scope/shared/trainingSchema'
import type { Project } from '@scope/shared/types'
import { agentAccess, setupFor } from '../AgentAccess.ts'
import type { Config } from '../config.ts'
import { datasetExport } from '../DatasetExport.ts'
import type { exportProposals } from '../ExportProposals.ts'
import { stillLeadsThere } from '../folderGrants.ts'
import { readJsonFile } from '../ModelFiles.ts'
import { ImageRequestError, projectImages } from '../ProjectImages.ts'
import { ProjectError, ProjectRepository } from '../ProjectRepository.ts'
import { projectSummary } from '../ProjectSummary.ts'
import { redact, type Folder } from '../redact.ts'
import { baseModel, datasetProblem, LOG_CHARACTERS, trainableWeights, type trainingRuns } from '../TrainingRuns.ts'
import { scanModelFolders } from './model-folders.ts'
import { hasSameOrigin, isOwnPage, readJson, sendJson, type Routes } from './http.ts'

// What an agent app may use: GET /api/agent/*, with the key from agent.json, and only when the level
// set through /api/agent-access (the app's own page) isn't off. At "train" it may also POST to start,
// cancel and publish training runs, and to propose an export for the person to review. A proposal is only
// held in memory: nothing here starts an export or writes a dataset.

const LOG_LINES = 40

export function agentRoutes(
  config: Config, training: { runs: ReturnType<typeof trainingRuns>; runsDir: string },
  proposals: ReturnType<typeof exportProposals>,
): Routes {
  const access = agentAccess(config.database)
  const read = projectImages(config.root)
  const dataset = datasetExport(config.root)
  let repository: ProjectRepository | undefined
  const db = () => repository ??= new ProjectRepository(config.database, { create: false })

  // Each folder count starts Python, so only one project is counted at a time.
  let counting: Promise<unknown> = Promise.resolve()
  const oneAtATime = <T>(task: () => Promise<T>): Promise<T> => {
    const next = counting.then(task)
    counting = next.catch(() => {})
    return next
  }

  const findProject = (id: string): Project => {
    const project = db().list().find((entry) => entry.id === id)
    if (!project) throw new ProjectError(404, 'This project no longer exists.')
    return project
  }
  // The named project, or all of them.
  const some = (id: string | null) => id ? [findProject(id)] : db().list()

  // A model's own model.json wins over the catalog, as in the app.
  const modelInfo = (id: string, own?: unknown): { name?: string; type?: string } => {
    // A project may hold any text as a model id, so only a plain one is looked up.
    const info = (own ?? (/^[a-z0-9][a-z0-9._-]*$/i.test(id) ? baseModel(config.root, id) : undefined)) as
      Record<string, unknown> | undefined
    const text = (value: unknown) => typeof value === 'string' && value ? value : undefined
    return { name: text(info?.name), type: text(info?.type) }
  }

  function listProjects(search: string): AgentProjectList {
    const wanted = search.trim().toLowerCase()
    return {
      projects: db().list()
        .filter((project) => !wanted || [project.name, ...project.tags ?? []].some((text) => text.toLowerCase().includes(wanted)))
        .map((project) => ({
          id: project.id, name: project.name, tags: project.tags ?? [],
          modelCount: project.modelIds.length, folderCount: project.directories.length, createdAt: project.createdAt,
        })),
    }
  }

  async function getProject(id: string): Promise<AgentProject> {
    findProject(id)
    const summary = await oneAtATime(() => projectSummary(db(), id,
      (root, reviews) => read('list', root, '0', 'read', '', { reviews })))
    // Read after the count, which may have waited: the project can have changed meanwhile.
    const project = findProject(id)
    const folders = summary.folders.map(({ directoryId, images, reviewed, needsCheck }) => {
      const directory = project.directories.find((entry) => entry.id === directoryId)
      if (!directory) {
        const ds = db().datasets(id).find((entry) => `dataset:${entry.id}` === directoryId)
        return { name: ds?.name ?? 'Dataset', images, reviewed, needsCheck, reason: null }
      }
      const reason = images !== null ? null : db().rememberedFolder(id, directoryId)
        ? 'This folder could not be read. It may have moved: open it again in the Annotation tab.'
        : 'Open this folder once in the Annotation tab.'
      return { name: folderName(directory.path), images, reviewed, needsCheck, reason }
    })
    const counted = folders.filter((folder) => folder.images !== null)
    const total = (key: 'images' | 'reviewed' | 'needsCheck') =>
      folders.length && !counted.length ? null : counted.reduce((sum, folder) => sum + folder[key]!, 0)
    return {
      id, name: project.name, tags: project.tags ?? [], createdAt: project.createdAt,
      folders,
      totals: {
        images: total('images'), reviewed: total('reviewed'), needsCheck: total('needsCheck'),
        foldersNotCounted: folders.length - counted.length,
      },
      labeledImages: summary.labeledImages, emptyImages: summary.emptyImages, boxes: summary.boxes,
      classes: db().classNames(id),
      models: project.modelIds.map((modelId) => ({ id: modelId, name: modelInfo(modelId).name ?? null })),
    }
  }

  // What the app's export screen counts, over the folders that may be read without the picker. Nothing
  // is written, so files moved since the last visit are not reconnected to their labels here.
  async function checkDataset(id: string, signal: AbortSignal): Promise<AgentDatasetCheck> {
    findProject(id)
    return oneAtATime(async () => {
      const project = findProject(id)
      const checks: Awaited<ReturnType<typeof dataset.check>>[] = []
      let notRemembered = 0
      let notCounted = 0
      // One folder at a time, so that one that can't be read doesn't hide the others.
      for (const directory of project.directories) {
        if (directory.access === 'write') continue
        try {
          const saved = db().rememberedFolder(id, directory.id)
          if (!saved || !stillLeadsThere(saved)) {
            notRemembered++
            continue
          }
          checks.push(await dataset.check(db(), { project: id, sources: [{ directory: directory.id, grant: directory.id }] },
            () => saved, signal))
        } catch (error) {
          // The reason stays here: it could name a file or a folder.
          console.error('A folder could not be checked for an agent', error)
          notCounted++
        }
      }
      const total = (key: 'labeled' | 'empty' | 'unreviewed' | 'problemCount') =>
        checks.length ? checks.reduce((sum, check) => sum + check[key], 0) : null
      const notes = [
        notRemembered && `${notRemembered} folder(s) not counted because they are not remembered: open each once in the Annotation tab.`,
        notCounted && `${notCounted} folder(s) could not be read or checked, and are not counted.`,
        !checks.length && !notRemembered && !notCounted && 'The project has no folder assigned for reading.',
      ].filter(Boolean)
      return {
        projectId: id, projectName: project.name,
        labeled: total('labeled'), empty: total('empty'), unreviewed: total('unreviewed'), problemCount: total('problemCount'),
        classes: checks.length ? checks[0].classes.map((entry) => {
          const all = checks.flatMap((check) => check.classes.filter((other) => other.id === entry.id))
          return {
            name: entry.name,
            images: all.reduce((sum, other) => sum + other.images, 0), boxes: all.reduce((sum, other) => sum + other.boxes, 0),
          }
        }) : null,
        folders: { counted: checks.length, notRemembered, notCounted },
        message: notes.join(' ') || null,
      }
    })
  }

  async function proposeExport(projectId: string, req: IncomingMessage): Promise<AgentExportProposal> {
    const parsed = exportProposalRequest.safeParse(await readJson(req))
    if (!parsed.success) {
      throw new ProjectError(400, 'Check the export settings. The split must add up to 100, with a share for training and validation, ' +
        'and no other fields are accepted.')
    }
    const project = findProject(projectId)
    const { recipe } = parsed.data
    if (recipe && db().recipes(project.id).find((entry) => entry.id === recipe.id)?.revision !== recipe.revision) {
      throw new ProjectError(409, 'This recipe changed or was deleted.')
    }
    const proposal = proposals.add(project.id, parsed.data)
    return {
      projectId: project.id, projectName: project.name, id: proposal.id, expiresAt: proposal.expiresAt,
      settings: proposal.settings,
      message: 'Nothing was exported. The person can review this on the project\'s Overview in S.C.O.P.E., choose where to save ' +
        'and press Export. It replaces any earlier proposal for this project and expires.',
    }
  }

  function listDatasets(projectId: string | null): AgentDatasetList {
    return {
      datasets: some(projectId).flatMap((project) => db().exports(project.id).map((dataset) => {
        const problem = datasetProblem(dataset)
        return {
          projectId: project.id, projectName: project.name,
          id: dataset.id, name: dataset.name, createdAt: dataset.createdAt,
          images: {
            train: dataset.counts.train?.images ?? 0, val: dataset.counts.val?.images ?? 0,
            test: dataset.counts.test?.images ?? 0,
          },
          classes: dataset.classes,
          present: dataset.present, trainable: !problem, reason: problem?.message ?? null,
        }
      })),
    }
  }

  async function listModels(): Promise<AgentModelList> {
    const downloaded = scanModelFolders(config.modelsDir).filter((folder) => hasWeights(folder.files))
    return {
      models: await Promise.all(downloaded.map(async (folder) => {
        const { name, type } = modelInfo(folder.id, folder.info ?? undefined)
        // The same check a training run makes.
        const reason = await trainableWeights(config.root, folder.id).then(() => null, (error: unknown) =>
          error instanceof ImageRequestError ? error.message : 'The weights could not be read.')
        return { id: folder.id, name: name ?? folder.id, type: type ?? null, trainable: reason === null, reason }
      })),
    }
  }

  const runFields = (project: Project, run: Run) => ({
    projectId: project.id, projectName: project.name, id: run.id, state: run.state,
    epoch: run.epoch, epochs: run.epochs,
    datasetId: run.exportId, datasetName: run.datasetName, baseModelId: run.modelId,
    createdAt: run.createdAt, startedAt: run.startedAt, finishedAt: run.finishedAt,
    bestMap5095: bestEpoch(run.metrics)?.map5095 ?? null,
    publishedAs: run.publishedAs,
    startedBy: run.startedBy,
  })

  const listRuns = (projectId: string | null): AgentRunList => ({
    runs: some(projectId).flatMap((project) => training.runs.list(project.id).map((run) => runFields(project, run))),
  })

  function getRun(projectId: string, runId: string, withLog: boolean): AgentRun {
    const project = findProject(projectId)
    const run = training.runs.get(projectId, runId)
    const epoch = (entry: EpochMetrics | undefined) => entry ? epochMetricsSchema.parse(entry) : null
    // Looking up what to take out reads files, so only when there is text to clean.
    let clean: ((text: string) => string) | undefined
    // biome-ignore lint/suspicious/noAssignInExpressions: made once, the first time it is needed.
    const cleaned = (text: string) => (clean ??= redactor(path.join(training.runsDir, run.id)))(text)
    const tail = () => {
      if (!run.log) return []
      const lines = run.log.trimEnd().split('\n')
      if (run.log.length >= LOG_CHARACTERS) lines.shift()
      return cleaned(lines.slice(-LOG_LINES).join('\n')).split('\n')
    }
    return {
      ...runFields(project, run),
      imageSize: run.imageSize, batch: run.batch, device: run.device,
      latestEpoch: epoch(run.metrics.at(-1)), bestEpoch: epoch(bestEpoch(run.metrics)),
      error: run.error === null ? null : cleaned(run.error),
      ...(withLog && { log: tail() }),
    }
  }

  // Takes this computer's folders, and the run's image names, out of the worker's output.
  function redactor(runFolder: string): (text: string) => string {
    const dataset = readJsonFile(path.join(runFolder, 'config.json'))?.dataset
    const folders: Folder[] = []
    const add = (folder: unknown, placeholder: string) => {
      if (typeof folder !== 'string') return
      folders.push([folder, placeholder])
      // A link's target can turn up in the output too.
      try { folders.push([realpathSync(folder), placeholder]) } catch { /* gone */ }
    }
    add(runFolder, '<run>')
    add(training.runsDir, '<runs>')
    add(config.workspaceRoot, '<workspace>')
    add(dataset, '<dataset>')
    add(config.root, '<app>')
    add(path.join(import.meta.dirname, '..', '..', '..'), '<app>')
    add(homedir(), '<home>')
    // The run keeps a copy of the dataset's list; a run that failed early may not have one.
    const names = new Set([runFolder, dataset].flatMap((folder) => {
      if (typeof folder !== 'string') return []
      const images = readJsonFile(path.join(folder, 'manifest.json'))?.images
      return (Array.isArray(images) ? images : [])
        .flatMap((image: any) => [image?.file, image?.source?.name])
        .filter((name: unknown): name is string => typeof name === 'string')
    }))
    let user = ''
    try { user = userInfo().username } catch { /* none */ }
    return (text) => redact(text, folders, [...names], user)
  }

  async function answer(url: URL, signal: AbortSignal): Promise<unknown> {
    const [kind, id, extra] = url.pathname.slice('/api/agent/'.length).split('/').map(decodeURIComponent)
    const project = url.searchParams.get('project')
    if (extra === undefined) {
      if (kind === 'projects') return id ? getProject(id) : listProjects(url.searchParams.get('search') ?? '')
      if (kind === 'datasets' && id === undefined) return listDatasets(project)
      if (kind === 'models' && id === undefined) return listModels()
      if (kind === 'runs') {
        return id ? getRun(project ?? '', id, url.searchParams.get('log') === '1') : listRuns(project)
      }
    }
    if (kind === 'projects' && extra === 'dataset-check' && url.pathname.split('/').length === 6) {
      return checkDataset(id, signal)
    }
    throw new ProjectError(404, 'There is nothing at this address.')
  }

  // The things an agent may ask for beyond looking: training runs, through the same TrainingRuns the app
  // uses, and export proposals.
  function action(url: URL): ((req: IncomingMessage) => Promise<unknown>) | undefined {
    const [kind, id, verb, extra] = url.pathname.slice('/api/agent/'.length).split('/').map(decodeURIComponent)
    const projectId = url.searchParams.get('project') ?? ''
    if (kind === 'projects' && verb === 'export-proposals' && extra === undefined) return (req) => proposeExport(id, req)
    if (kind !== 'runs' || extra !== undefined) return
    if (id === undefined) return (req) => startRun(projectId, req)
    if (verb === 'cancel') return async () => cancelRun(projectId, id)
    if (verb === 'publish') return (req) => publishRun(projectId, id, req)
  }

  async function startRun(projectId: string, req: IncomingMessage): Promise<AgentStartedRun> {
    const settings = await readJson(req)
    const project = findProject(projectId)
    const run = await training.runs.start(project.id, { ...trainingDefaults, ...settings }, 'agent')
    return {
      projectId: project.id, projectName: project.name, id: run.id, state: run.state,
      datasetId: run.exportId, datasetName: run.datasetName, baseModelId: run.modelId,
      epochs: run.epochs, imageSize: run.imageSize, batch: run.batch, device: run.requestedDevice, seed: run.seed,
    }
  }

  // Only the app may cancel a second time, which kills the worker. Nothing runs between the look
  // and the cancel, so two requests can't both get through.
  function cancelRun(projectId: string, runId: string): AgentCancelledRun {
    findProject(projectId)
    const { state } = training.runs.get(projectId, runId)
    if (state === 'cancelling') {
      return { id: runId, state, changed: false, message: 'This run is already being cancelled. Nothing was changed.' }
    }
    const run = training.runs.cancel(projectId, runId)
    return { id: run.id, state: run.state, changed: true, message: 'The run was asked to stop.' }
  }

  async function publishRun(projectId: string, runId: string, req: IncomingMessage): Promise<AgentPublishedModel> {
    const input = await readJson(req)
    const project = findProject(projectId)
    const run = training.runs.publish(project.id, runId, input)
    const modelId = run.publishedAs!
    const own = readJsonFile(path.join(config.modelsDir, modelId, 'model.json'))
    return {
      projectId: project.id, projectName: project.name, runId: run.id, modelId,
      name: modelInfo(modelId, own).name ?? modelId,
    }
  }

  async function handle(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (url.pathname === '/api/agent-access') {
      if (!isOwnPage(req)) throw new ProjectError(403, 'Open the app on this computer to change agent access.')
      if (req.method === 'PUT') {
        if (!hasSameOrigin(req)) {
          throw new ProjectError(403, 'Change agent access from the app.')
        }
        const parsed = agentAccessSetting.safeParse(await readJson(req))
        if (!parsed.success) throw new ProjectError(400, 'Choose off, look or train.')
        access.setLevel(parsed.data.level)
      } else if (req.method !== 'GET') {
        throw new ProjectError(405, 'Use GET or PUT for agent access.')
      }
      // Never the key. The port is the one this request reached: SCOPE_PORT=0 picks its own.
      return sendJson(res, 200, { level: access.level(), setup: setupFor(config, req.socket.localPort ?? config.port) })
    }

    // A browser marks its requests with these, so a web page can't use the routes, even with the key.
    if (req.headers.origin !== undefined || req.headers['sec-fetch-site'] !== undefined) {
      throw new ProjectError(403, 'These routes are not for web pages.')
    }
    if (access.level() === 'off') {
      throw new ProjectError(403, 'Agent access is off. The person who runs S.C.O.P.E. can turn it on in Settings.')
    }
    if (!access.accepts(/^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '')) {
      throw new ProjectError(401, 'The agent key is missing or wrong. Check that the agent program uses the same database as S.C.O.P.E.')
    }
    if (req.method === 'GET') {
      // A check can run Python for a while; it stops if the program that asked goes away.
      const dropped = new AbortController()
      res.once('close', () => dropped.abort())
      return sendJson(res, 200, await answer(url, dropped.signal))
    }
    const change = req.method === 'POST' ? action(url) : undefined
    if (!change) throw new ProjectError(405, 'This is not available to agent apps.')
    if (access.level() !== 'train') {
      throw new ProjectError(403, 'Agent access is "Look only", so agents can\'t start, cancel or publish training, or propose an export. ' +
        'The person who runs S.C.O.P.E. can choose "Look and train" in Settings.')
    }
    sendJson(res, 200, await change(req))
  }

  return {
    handler(req, res, next) {
      const url = new URL(req.url ?? '/', 'http://localhost')
      if (url.pathname !== '/api/agent-access' && !url.pathname.startsWith('/api/agent/')) return next()
      void handle(req, res, url).catch((error: unknown) => {
        if (res.destroyed) return
        if (error instanceof ImageRequestError || error instanceof ProjectError) {
          // Messages are fixed text today. Cleaned all the same, in case one ever holds a path.
          const message = url.pathname === '/api/agent-access' ? error.message
            : redact(error.message, [[config.workspaceRoot, '<workspace>'], [config.root, '<app>'], [homedir(), '<home>']])
          return sendJson(res, error.status, { error: message })
        }
        console.error('Agent request failed', error)
        sendJson(res, 500, { error: 'S.C.O.P.E. could not answer. Its own output says why.' })
      })
    },
    close() {
      repository?.close()
      repository = undefined
    },
  }
}

// The last part of an assigned folder's path, in either kind of slash. The home folder's is the user's name.
function folderName(folder: string): string {
  const plain = (value: string) => value.split(/[\\/]+/).filter(Boolean).join('/')
  return folder === '~' || plain(folder) === plain(homedir()) ? '<home>' : directoryName(folder)
}
