import { existsSync } from 'node:fs'
import { defaultRunner, pythonCandidates } from './process.ts'
import type { Runner } from './process.ts'
import type { DiagnosticsPart, DiagnosticsPlan, DiagnosticsReport } from '@scope/shared/systemInfo'

// Runs the Python module computer_diagnostics (the repository's top-level folder of that name) and hands back
// what it printed: a report on this computer (CPU load, disks, graphics, displays, installed packages and
// tools, ...), and a plan that says what a report would run without running it.
//
// The safety rules are the ones SystemInspector follows: the program and its arguments are fixed (nothing from
// a request reaches them), there is no shell, and every run has a time limit. Two options are never passed,
// whatever is asked: `--cameras` (opening a camera switches it on) and `--private` (host name, user name, IP
// addresses). They need the user's own, separate agreement, which this class does not offer.
//
// Written so Node can run it as it is (no enums or parameter properties), and so a test can pretend to be
// another computer: the platform and the way programs are run can be replaced.

// The shape of the report this class understands (computer_diagnostics.status.SCHEMA_VERSION).
export const SUPPORTED_SCHEMA_VERSION = 1

const PLAN_TIMEOUT_MS = 15_000
// The first run of the slow part can take a while (it imports PyTorch and runs a dozen programs).
const READ_TIMEOUT_MS = 50_000
// The model speed test imports PyTorch and Ultralytics and then times a model on each device, with a time budget
// for each; a slow computer can take a while.
const SPEED_TIMEOUT_MS = 100_000

export interface DiagnosticsRunnerOptions {
  // The repository's root: its .venv is looked at first for Python, and the module is run from here.
  projectRoot: string
  // Where the model files are kept. The disk that holds it is asked about (how much room there is for models).
  modelsDir?: string
  platform?: NodeJS.Platform
  runner?: Runner
}

export class DiagnosticsRunner {
  private readonly projectRoot: string
  private readonly modelsDir: string | undefined
  private readonly platform: NodeJS.Platform
  private readonly run: Runner
  // What a report would run does not change while the server is up, so it is asked for once.
  private planned: Promise<DiagnosticsPlan> | null = null

  constructor(options: DiagnosticsRunnerOptions) {
    this.projectRoot = options.projectRoot
    this.modelsDir = options.modelsDir
    this.platform = options.platform ?? process.platform
    this.run = options.runner ?? defaultRunner
  }

  // What a report would run on this computer. Runs nothing but Python itself (about 50 ms).
  plan(): Promise<DiagnosticsPlan> {
    if (!this.planned) {
      const request = this.execute(['--plan'], PLAN_TIMEOUT_MS).then((plan) => DiagnosticsRunner.parsePlan(plan))
      this.planned = request
      // A failed try is not kept, so the next call tries again.
      request.catch(() => {
        if (this.planned === request) this.planned = null
      })
    }
    return this.planned
  }

  // Reads one part of the report. The sections in each part come from the plan (its `slow` flags), so there is no
  // list here to fall out of date.
  async read(part: DiagnosticsPart): Promise<DiagnosticsReport> {
    const plan = await this.plan()
    const names = plan.sections.filter((s) => s.included && s.slow === (part === 'slow')).map((s) => s.name)
    if (names.length === 0) {
      return { schema_version: plan.schema_version, timestamp: new Date().toISOString(), platform: plan.platform, options: plan.options, sections: {}, sections_with_errors: [], elapsed_ms: 0 }
    }
    // The folder is the server's own (its configured models folder), never anything from a request.
    const disk = this.modelsDir && names.includes('storage') ? ['--disk-of', this.modelsDir] : []
    return DiagnosticsRunner.parseReport(await this.execute(['--only', names.join(','), ...disk], READ_TIMEOUT_MS))
  }

  // Times a small YOLO model (through Ultralytics, the software S.C.O.P.E. runs its models with) on the processor and
  // the graphics card. It loads them for several seconds, so it is only ever run when the user asks for it.
  async readSpeed(): Promise<DiagnosticsReport> {
    return DiagnosticsRunner.parseReport(await this.execute(['--only', 'inference_benchmark', '--inference-benchmark'], SPEED_TIMEOUT_MS))
  }

  // Runs `python -m computer_diagnostics <args>` with the first Python that is there, and returns what it printed as JSON.
  private async execute(args: string[], timeoutMs: number): Promise<unknown> {
    const tried: string[] = []
    for (const candidate of pythonCandidates(this.projectRoot, this.platform)) {
      if (candidate.mustExist && !existsSync(candidate.file)) continue
      tried.push(candidate.display)
      const result = await this.run(candidate.file, [...candidate.args, '-m', 'computer_diagnostics', ...args], timeoutMs, this.projectRoot)
      if (!result.ok) {
        if (result.reason === 'not-found') continue
        throw new Error(result.message)
      }
      try {
        return JSON.parse(result.stdout)
      } catch {
        throw new Error(`${candidate.display} ran computer_diagnostics but its answer wasn't JSON.`)
      }
    }
    throw new Error(`Python wasn't found (looked for ${tried.join(', ') || 'python3, python'}).`)
  }

  // ---- checking what came back ---------------------------------------------------------------

  private static checkVersion(data: unknown): Record<string, unknown> {
    if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new Error('computer_diagnostics gave an answer the app doesn’t understand.')
    const version = (data as { schema_version?: unknown }).schema_version
    if (version !== SUPPORTED_SCHEMA_VERSION) {
      throw new Error(`computer_diagnostics answers in shape ${String(version)}, and this app understands shape ${SUPPORTED_SCHEMA_VERSION}. Update whichever is older.`)
    }
    return data as Record<string, unknown>
  }

  static parsePlan(data: unknown): DiagnosticsPlan {
    const plan = DiagnosticsRunner.checkVersion(data)
    if (!Array.isArray(plan.sections)) throw new Error('computer_diagnostics gave a plan the app doesn’t understand.')
    return plan as unknown as DiagnosticsPlan
  }

  static parseReport(data: unknown): DiagnosticsReport {
    const report = DiagnosticsRunner.checkVersion(data)
    const sections = report.sections
    if (typeof sections !== 'object' || sections === null || Array.isArray(sections)) throw new Error('computer_diagnostics gave a report the app doesn’t understand.')
    return report as unknown as DiagnosticsReport
  }
}
