import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { describe, it } from 'node:test'
import { DiagnosticsRunner } from '../src/DiagnosticsRunner.ts'
import type { DiagnosticsReport } from '../src/types.ts'
import { SECTION_SCHEMAS, parseDiagnostics, parseDiagnosticsPlan } from '../../client/src/device/diagnostics.ts'

// The Python module (computer_diagnostics) and the page's schemas (client/src/device/diagnostics.ts) describe the same
// report from two sides. These tests keep them from drifting apart: the first group runs the real module and checks that
// the page understands every section it prints; the second checks how the page copes with a report that is wrong.
//
// Run with: node --test server/test/*.test.ts   (from the repository root)

const root = new URL('../..', import.meta.url).pathname.replace(/\/$/, '')
const python = `${root}/.venv/bin/python`
const havePython = existsSync(python)

const run = (args: string[]): unknown => JSON.parse(execFileSync(python, ['-m', 'computer_diagnostics', ...args], { cwd: root, encoding: 'utf8', timeout: 60_000 }))

// A section of a report, as the module writes it.
const ok = (value: unknown) => ({ status: 'ok', value, elapsed_ms: 1 })
const reportWith = (sections: Record<string, unknown>): DiagnosticsReport => ({
  schema_version: 1,
  timestamp: '2026-09-20T12:00:00',
  platform: 'darwin',
  options: { include_benchmark: true, include_cameras: false, include_private: false, include_raw: false, include_inference_benchmark: false, disk_paths: [] },
  sections: sections as DiagnosticsReport['sections'],
  sections_with_errors: [],
  elapsed_ms: 1,
})

describe('the real computer_diagnostics report', { skip: havePython ? false : 'there is no .venv Python' }, () => {
  // One run of everything (about four seconds), shared by the tests below.
  const report = havePython ? DiagnosticsRunner.parseReport(run([])) : null

  it('has a shape the runner accepts', () => {
    assert.equal(report?.schema_version, 1)
  })

  it('is understood by the page: no section comes back as "a shape the page doesn’t know"', () => {
    const parsed = parseDiagnostics(report!)
    for (const [name, section] of Object.entries(parsed.sections)) {
      assert.notEqual(section.status, 'error', `${name}: ${'message' in section ? section.message : ''}`)
    }
  })

  it('has a schema in the page for every section it reports, and the page has none the module dropped', () => {
    const reported = Object.keys(report!.sections)
    // The page never draws the cameras (they are not read), so it has no schema for them.
    for (const name of reported) if (name !== 'camera') assert.ok(name in SECTION_SCHEMAS, `the page has no schema for the section "${name}"`)
    for (const name of Object.keys(SECTION_SCHEMAS)) assert.ok(reported.includes(name), `the module no longer reports "${name}"`)
  })

  it('leaves out cameras and private details, whatever the page asks for', () => {
    assert.equal(report?.sections.camera?.status, 'skipped')
    assert.equal(report?.options.include_cameras, false)
    assert.equal(report?.options.include_private, false)
    const text = JSON.stringify(report)
    assert.ok(!text.includes(process.env.HOME ?? '/nonexistent-home'), 'the home directory is shown as ~')
  })

  it('has a plan the page accepts, that lists the same sections', () => {
    const plan = parseDiagnosticsPlan(DiagnosticsRunner.parsePlan(run(['--plan'])))
    assert.deepEqual(plan.sections.map((s) => s.name), Object.keys(report!.sections))
    assert.ok(plan.sections.some((s) => s.slow) && plan.sections.some((s) => !s.slow), 'both a quick and a slow part')
  })
})

describe('a report that is wrong', () => {
  it('keeps a good section and turns a badly shaped one into an error for that section alone', () => {
    const parsed = parseDiagnostics(reportWith({ battery: ok({ present: false }), display: ok({ displays: 'not a list' }) }))
    assert.equal(parsed.sections.battery?.status, 'ok')
    assert.equal(parsed.sections.display?.status, 'error')
    assert.match((parsed.sections.display as { message: string }).message, /shape the page doesn’t know/)
  })

  it('turns a section whose envelope is wrong into an error too', () => {
    const parsed = parseDiagnostics(reportWith({ memory: { status: 'perhaps' }, battery: 'nope' }))
    assert.equal(parsed.sections.memory?.status, 'error')
    assert.equal(parsed.sections.battery?.status, 'error')
  })

  it('passes missing, error and skipped through untouched', () => {
    const parsed = parseDiagnostics(
      reportWith({
        memory: { status: 'missing', message: 'psutil is not installed', elapsed_ms: 2 },
        pytorch: { status: 'error', message: 'OSError: boom', elapsed_ms: 3 },
        opencv: { status: 'skipped', message: 'not asked for' },
      }),
    )
    assert.deepEqual(parsed.sections.memory, { status: 'missing', message: 'psutil is not installed', elapsed_ms: 2 })
    assert.deepEqual(parsed.sections.pytorch, { status: 'error', message: 'OSError: boom', elapsed_ms: 3 })
    assert.deepEqual(parsed.sections.opencv, { status: 'skipped', message: 'not asked for' })
  })

  it('leaves out a section it has never heard of (a newer module) and keeps the time it was read', () => {
    const parsed = parseDiagnostics(reportWith({ from_the_future: ok({}), battery: ok({ present: true, percentage: 50, charging: true, seconds_remaining: null }) }))
    assert.deepEqual(Object.keys(parsed.sections), ['battery'])
    assert.equal(parsed.readAt, '2026-09-20T12:00:00')
  })

  it('accepts what Python calls "not known" (null) where a value is optional, and extra fields it has not heard of', () => {
    const cpu = { model: null, architecture: 'arm64', physical_cores: null, logical_cores: 8, usage_percent: null, per_core_usage: null, frequency: null, load_average: null, a_new_field: 1 }
    assert.equal(parseDiagnostics(reportWith({ cpu: ok(cpu) })).sections.cpu?.status, 'ok')
  })

  it('refuses a plan in the wrong shape', () => {
    assert.throws(() => parseDiagnosticsPlan({ schema_version: 1 } as never))
  })
})
