import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { DiagnosticsRunner, SUPPORTED_SCHEMA_VERSION } from '../src/DiagnosticsRunner.ts'
import type { RunResult, Runner } from '../src/process.ts'
import type { DiagnosticsPlan } from '@scope/shared/systemInfo'

// Run with: node --test server/test/*.test.ts   (from the repository root)

const OPTIONS = { include_benchmark: true, include_cameras: false, include_private: false, include_raw: false, include_inference_benchmark: false, disk_paths: [] }

function section(name: string, slow: boolean, included = true) {
  return { name, title: name, description: `${name} description`, slow, included, runs: [] }
}

const PLAN: DiagnosticsPlan = {
  schema_version: SUPPORTED_SCHEMA_VERSION,
  platform: 'darwin',
  options: OPTIONS,
  private_adds: [],
  raw_adds: [],
  sections: [section('system', false), section('cpu', false), section('storage', false), section('gpu', true), section('camera', false, false), section('development_tools', true)],
}

const reportFor = (names: string[]) => ({
  schema_version: SUPPORTED_SCHEMA_VERSION,
  timestamp: 'now',
  platform: 'darwin',
  options: OPTIONS,
  sections: Object.fromEntries(names.map((n) => [n, { status: 'ok', value: {}, elapsed_ms: 1 }])),
  sections_with_errors: [],
  elapsed_ms: 1,
})

interface Call {
  file: string
  args: string[]
  timeoutMs: number
  cwd?: string
}

// A fake Python: it answers --plan and --only like computer_diagnostics does, and remembers every call.
function fakePython(options: { missing?: string[]; fail?: RunResult; plan?: unknown } = {}) {
  const calls: Call[] = []
  const runner: Runner = async (file, args, timeoutMs, cwd) => {
    calls.push({ file, args, timeoutMs, cwd })
    if (options.missing?.includes(file)) return { ok: false, reason: 'not-found', message: `${file} isn't installed` }
    if (options.fail) return options.fail
    const after = args.slice(args.indexOf('computer_diagnostics') + 1)
    if (after[0] === '--plan') return { ok: true, stdout: JSON.stringify(options.plan ?? PLAN) }
    return { ok: true, stdout: JSON.stringify(reportFor(after[1].split(','))) }
  }
  return { runner, calls }
}

// A project folder that has no .venv, so the system's Python is what gets used.
const inspector = (runner: Runner) => new DiagnosticsRunner({ projectRoot: '/nowhere/scope', platform: 'linux', runner })

describe('DiagnosticsRunner', () => {
  it('asks for the plan with python -m computer_diagnostics --plan, started from the project folder', async () => {
    const { runner, calls } = fakePython()
    const plan = await inspector(runner).plan()
    assert.equal(plan.sections.length, 6)
    assert.deepEqual(calls[0], { file: 'python3', args: ['-m', 'computer_diagnostics', '--plan'], timeoutMs: 15_000, cwd: '/nowhere/scope' })
  })

  it('asks for the plan once however many parts are read', async () => {
    const { runner, calls } = fakePython()
    const d = inspector(runner)
    await Promise.all([d.plan(), d.plan(), d.read('quick'), d.read('slow')])
    assert.equal(calls.filter((c) => c.args.includes('--plan')).length, 1)
  })

  it('reads the quick part: the sections the plan says are not slow, and are included', async () => {
    const { runner, calls } = fakePython()
    const report = await inspector(runner).read('quick')
    assert.deepEqual(calls.at(-1)?.args, ['-m', 'computer_diagnostics', '--only', 'system,cpu,storage'])
    assert.deepEqual(Object.keys(report.sections), ['system', 'cpu', 'storage'])
  })

  it('reads the slow part: the sections the plan says are slow', async () => {
    const { runner, calls } = fakePython()
    const report = await inspector(runner).read('slow')
    assert.deepEqual(calls.at(-1)?.args, ['-m', 'computer_diagnostics', '--only', 'gpu,development_tools'])
    assert.deepEqual(Object.keys(report.sections), ['gpu', 'development_tools'])
  })

  it('never passes --cameras, --private or --raw, and only ever runs Python with -m computer_diagnostics', async () => {
    const { runner, calls } = fakePython()
    const d = inspector(runner)
    await d.read('quick')
    await d.read('slow')
    assert.ok(calls.length >= 3)
    for (const call of calls) {
      assert.deepEqual(call.args.slice(0, 2), ['-m', 'computer_diagnostics'])
      for (const forbidden of ['--cameras', '--private', '--raw', '--output']) assert.ok(!call.args.includes(forbidden), forbidden)
      assert.ok(call.timeoutMs > 0)
    }
  })

  it('asks about the disk that holds the models folder, but only in the part that has the storage section', async () => {
    const { runner, calls } = fakePython()
    const d = new DiagnosticsRunner({ projectRoot: '/nowhere/scope', modelsDir: '/nowhere/scope/models', platform: 'linux', runner })
    await d.read('quick')
    assert.deepEqual(calls.at(-1)?.args, ['-m', 'computer_diagnostics', '--only', 'system,cpu,storage', '--disk-of', '/nowhere/scope/models'])
    await d.read('slow')
    assert.ok(!calls.at(-1)?.args.includes('--disk-of'))
  })

  it('does not ask about a disk when it has no models folder', async () => {
    const { runner, calls } = fakePython()
    await inspector(runner).read('quick')
    assert.ok(!calls.at(-1)?.args.includes('--disk-of'))
  })

  it('times the model with exactly one fixed set of arguments, and a long time limit', async () => {
    const seen: Call[] = []
    const runner: Runner = async (file, args, timeoutMs, cwd) => {
      seen.push({ file, args, timeoutMs, cwd })
      return { ok: true, stdout: JSON.stringify(reportFor(['inference_benchmark'])) }
    }
    const report = await new DiagnosticsRunner({ projectRoot: '/nowhere/scope', platform: 'linux', runner }).readSpeed()
    assert.deepEqual(seen, [{ file: 'python3', args: ['-m', 'computer_diagnostics', '--only', 'inference_benchmark', '--inference-benchmark'], timeoutMs: 100_000, cwd: '/nowhere/scope' }])
    assert.deepEqual(Object.keys(report.sections), ['inference_benchmark'])
  })

  it('leaves out a section the plan says would not run', async () => {
    const { runner, calls } = fakePython()
    await inspector(runner).read('quick')
    assert.ok(!calls.at(-1)?.args.join(' ').includes('camera'))
  })

  it('does not run anything when a part has no sections', async () => {
    const onlyQuick: DiagnosticsPlan = { ...PLAN, sections: [section('system', false)] }
    const { runner, calls } = fakePython({ plan: onlyQuick })
    const report = await inspector(runner).read('slow')
    assert.deepEqual(report.sections, {})
    assert.equal(calls.length, 1) // just the plan
  })

  it('uses the next Python when the first is not installed', async () => {
    const { runner, calls } = fakePython({ missing: ['python3'] })
    await inspector(runner).plan()
    assert.deepEqual(calls.map((c) => c.file), ['python3', 'python'])
  })

  it('says which Pythons it looked for when there is none', async () => {
    const { runner } = fakePython({ missing: ['python3', 'python'] })
    await assert.rejects(inspector(runner).plan(), /Python wasn't found \(looked for python3, python\)/)
  })

  it('passes on why Python failed, and tries again next time', async () => {
    const failing = fakePython({ fail: { ok: false, reason: 'failed', message: 'python3 failed: No module named computer_diagnostics' } })
    const d = inspector(failing.runner)
    await assert.rejects(d.plan(), /No module named computer_diagnostics/)
    await assert.rejects(d.plan(), /No module named computer_diagnostics/)
    assert.equal(failing.calls.length, 2) // a failure is not kept
  })

  it('reports a timeout as an error', async () => {
    const { runner } = fakePython({ fail: { ok: false, reason: 'timeout', message: 'python3 took too long' } })
    await assert.rejects(inspector(runner).read('slow'), /took too long/)
  })

  it('refuses an answer that is not JSON', async () => {
    const runner: Runner = async () => ({ ok: true, stdout: 'Traceback (most recent call last)' })
    await assert.rejects(inspector(runner).plan(), /answer wasn't JSON/)
  })

  it('refuses a report in a shape it does not know, and says which', async () => {
    const runner: Runner = async () => ({ ok: true, stdout: JSON.stringify({ ...PLAN, schema_version: 2 }) })
    await assert.rejects(inspector(runner).plan(), /answers in shape 2, and this app understands shape 1/)
    assert.throws(() => DiagnosticsRunner.parseReport({ schema_version: 1, sections: [] }), /report the app doesn’t understand/)
    assert.throws(() => DiagnosticsRunner.parseReport(null), /doesn’t understand/)
    assert.throws(() => DiagnosticsRunner.parsePlan({ schema_version: 1 }), /plan the app doesn’t understand/)
  })

  it('uses the project’s own .venv Python first when there is one', async () => {
    const calls: string[] = []
    const runner: Runner = async (file) => {
      calls.push(file)
      return { ok: true, stdout: JSON.stringify(PLAN) }
    }
    // This repository has a .venv; the fake runner shows which Python would be started.
    const root = new URL('../..', import.meta.url).pathname.replace(/\/$/, '')
    await new DiagnosticsRunner({ projectRoot: root, platform: 'darwin', runner }).plan()
    assert.match(calls[0], /\.venv\/bin\/python$/)
  })
})
