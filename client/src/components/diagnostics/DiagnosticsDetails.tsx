import { useEffect, type ReactNode } from 'react'
import { isSectionName, type Diagnostics, type DiagnosticsSectionName } from '@scope/shared/diagnostics'
import type { DiagnosticsPlanSection, ServerReading } from '../../device/types'
import { useDeviceStore } from '../../store/device'
import { btnPrimary, btnSecondary } from '../../styles'
import { AlertIcon, HelpIcon } from '../ui/icons'
import { RENDERERS, WIDE } from './sections'

// The detailed report on this computer, read by a Python check (the computer_diagnostics module) that the
// S.C.O.P.E. server runs: how busy the processor and memory are, the disks, graphics, displays, the installed
// packages and tools, and how fast OpenCV runs here. Like the other details, nothing is read until the user
// agrees, and they see what would run first. It never looks for cameras and leaves out the computer's name, the
// user name and network addresses, and the page has no way to ask for them.
export function DiagnosticsDetails() {
  const allowed = useDeviceStore((s) => s.diagnosticsAllowed)
  const plan = useDeviceStore((s) => s.diagnosticsPlan)
  const diagnostics = useDeviceStore((s) => s.diagnostics)
  const reading = useDeviceStore((s) => s.readingDiagnostics)
  const loadPlan = useDeviceStore((s) => s.loadDiagnosticsPlan)
  const allow = useDeviceStore((s) => s.allowDiagnostics)
  const refresh = useDeviceStore((s) => s.refreshDiagnostics)
  const stop = useDeviceStore((s) => s.stopDiagnostics)

  useEffect(() => {
    void loadPlan()
  }, [loadPlan])

  // Agreed on an earlier visit: read again now.
  useEffect(() => {
    if (allowed && !diagnostics.quick) void refresh(false)
    // Only when the agreement is there at the start (or given), not on every change to what was read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed])

  const serverMissing = plan?.status === 'unavailable' || diagnostics.quick?.status === 'unavailable'
  const problem = plan?.status === 'unavailable' ? plan.message : diagnostics.quick?.status === 'unavailable' ? diagnostics.quick.message : ''

  return (
    <div className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">Detailed report</h3>
          <p className="text-xs text-muted">
            {allowed
              ? 'Read by a Python check the S.C.O.P.E. server runs on this computer. Nothing leaves it.'
              : 'How busy this computer is, its disks, graphics and displays, and the tools installed on it.'}
          </p>
        </div>
        {allowed ? (
          <div className="flex gap-2">
            {!serverMissing && (
              <button type="button" onClick={() => void refresh(true)} disabled={reading !== null} aria-busy={reading !== null} className={btnSecondary}>
                {reading ? 'Reading…' : 'Read again'}
              </button>
            )}
            <button type="button" onClick={stop} className={btnSecondary}>
              Stop
            </button>
          </div>
        ) : (
          !serverMissing && (
            <button type="button" onClick={() => void allow()} disabled={plan?.status !== 'ok' || reading !== null} className={btnPrimary}>
              Read a detailed report
            </button>
          )
        )}
      </div>

      {serverMissing ? (
        <p role="status" className="mt-3 text-sm text-muted">
          {problem} This report is read by the server, so run the app with its server (for now, <code className="font-mono text-xs">pnpm dev</code> in the client
          folder) to see it.
        </p>
      ) : allowed ? (
        <Results plan={plan} diagnostics={diagnostics} reading={reading} />
      ) : (
        <Before plan={plan} />
      )}
    </div>
  )
}

// Before the user agrees: what would be read, and exactly which programs would run.
function Before({ plan }: { plan: ReturnType<typeof useDeviceStore.getState>['diagnosticsPlan'] }) {
  if (plan?.status === 'error') return <p role="alert" className="mt-3 text-sm text-danger-soft">{plan.message}</p>
  const sections = plan?.status === 'ok' ? plan.value.sections.filter((s) => s.included) : []
  const running = sections.filter((s) => s.runs.length > 0)
  return (
    <>
      <p className="mt-3 text-sm text-muted">
        If you allow it, the server runs a Python check on this computer and sends what it finds to this page. It doesn’t turn on a camera, and it leaves out the
        computer’s name, your user name and its network addresses. Nothing leaves this computer, and you can stop at any time.
      </p>
      {sections.length > 0 && (
        <ul aria-label="What would be read" className="mt-3 grid gap-x-6 gap-y-1 text-sm text-muted sm:grid-cols-2">
          {sections.map((s) => (
            <li key={s.name} className="flex gap-2">
              <span aria-hidden="true" className="text-faint">
                –
              </span>
              <span>
                <span className="text-fg">{s.title}.</span> {s.description}
              </span>
            </li>
          ))}
        </ul>
      )}
      {running.length > 0 && (
        <details className="mt-3 text-xs text-muted">
          <summary className="cursor-pointer text-sm text-fg marker:text-faint">The programs it would run</summary>
          <p className="mt-2">Everything else is read from Python itself. Each program is run with fixed arguments, without a shell.</p>
          <dl className="mt-2 flex flex-col gap-2">
            {running.map((s) => (
              <div key={s.name}>
                <dt className="text-fg">{s.title}</dt>
                <dd>
                  <ul aria-label={`${s.title}: programs`} className="flex flex-col gap-0.5 font-mono">
                    {s.runs.map((r) => (
                      <li key={r} className="break-all">
                        {r}
                      </li>
                    ))}
                  </ul>
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </>
  )
}

type State = ReturnType<typeof useDeviceStore.getState>

function Results({ plan, diagnostics, reading }: { plan: State['diagnosticsPlan']; diagnostics: State['diagnostics']; reading: State['readingDiagnostics'] }) {
  const { quick, slow } = diagnostics
  const failure = [quick, slow].find((r): r is Extract<ServerReading<Diagnostics>, { status: 'error' }> => r?.status === 'error')
  const parts = [quick, slow].flatMap((r) => (r?.status === 'ok' ? [r.value] : []))
  const sections: Diagnostics['sections'] = Object.assign({}, ...parts.map((p) => p.sections))
  const planned = plan?.status === 'ok' ? plan.value.sections.filter((s) => s.included) : []

  // What to say in words, for people who can't see the cards fill in.
  const status = reading === 'quick' ? 'Reading the quick checks…' : reading === 'slow' ? 'Quick checks done. Reading the slower ones (graphics, tools, PyTorch)…' : quick ? 'Done.' : ''

  if (!quick?.status && !failure) {
    return (
      <p role="status" className="mt-3 text-sm text-muted">
        {status || 'Reading…'}
      </p>
    )
  }

  return (
    <div className="mt-3 flex flex-col gap-3">
      <p role="status" className="text-xs text-muted">
        {status}
      </p>
      {failure && <p role="alert" className="text-sm text-danger-soft">{failure.message}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {planned.map((section) => (
          <Card key={section.name} section={section} sections={sections} loading={reading !== null && !(section.name in sections)} />
        ))}
      </div>
      <Timings parts={parts} />
    </div>
  )
}

function Card({ section, sections, loading }: { section: DiagnosticsPlanSection; sections: Diagnostics['sections']; loading: boolean }) {
  const name = section.name
  if (!isSectionName(name)) return null
  const result = sections[name]
  // Sections the Python module says it left out on purpose (skipped) are not shown.
  if (result?.status === 'skipped') return null
  if (!result && !loading) return null

  let content: ReactNode
  if (!result) content = <Note>Reading…{section.slow ? ' (this one can take a few seconds)' : ''}</Note>
  else if (result.status === 'ok') content = <Body name={name} value={result.value} />
  else if (result.status === 'missing') content = <Note icon="help">Not available on this computer: {result.message}</Note>
  else content = <Note icon="error">Couldn’t be read: {result.message}</Note>

  return (
    <section aria-labelledby={`diag-${name}`} className={`min-w-0 rounded-md border border-line bg-field/40 p-3 ${WIDE.has(name) ? 'sm:col-span-2' : ''}`}>
      <h4 id={`diag-${name}`} className="mb-2 text-xs font-semibold text-faint">
        {section.title}
      </h4>
      <div className="text-sm">{content}</div>
    </section>
  )
}

// One section's value, drawn by that section's own function. The value was checked against the section's schema
// when it was read (shared/src/diagnostics.ts), so the function gets the shape it expects.
function Body({ name, value }: { name: DiagnosticsSectionName; value: unknown }) {
  const render = RENDERERS[name] as (v: unknown) => ReactNode
  return <>{render(value)}</>
}

function Note({ icon, children }: { icon?: 'help' | 'error'; children: ReactNode }) {
  const Icon = icon === 'error' ? AlertIcon : HelpIcon
  return (
    <p className={`flex items-start gap-2 text-sm ${icon === 'error' ? 'text-danger-soft' : 'text-muted'}`}>
      {icon && <Icon width={16} height={16} className="mt-0.5 shrink-0" aria-hidden="true" />}
      <span>{children}</span>
    </p>
  )
}

// How long each check took, for anyone wondering why it isn't instant.
function Timings({ parts }: { parts: Diagnostics[] }) {
  const rows = parts.flatMap((p) => Object.entries(p.sections).flatMap(([name, s]) => (s.status === 'skipped' ? [] : [[name, s.elapsed_ms] as const])))
  if (rows.length === 0) return null
  const total = rows.reduce((sum, [, ms]) => sum + ms, 0)
  return (
    <details className="text-xs text-muted">
      <summary className="cursor-pointer text-sm text-fg marker:text-faint">How long it took</summary>
      <p className="mt-2">
        Read on {new Date(parts[0].readAt).toLocaleString()} · {(total / 1000).toFixed(1)} s in all
      </p>
      <ul aria-label="Time for each check" className="mt-1 grid gap-x-6 gap-y-0.5 sm:grid-cols-2">
        {rows.map(([name, ms]) => (
          <li key={name} className="flex justify-between gap-3">
            <span>{name.replace(/_/g, ' ')}</span>
            <span className="tabular-nums">{ms} ms</span>
          </li>
        ))}
      </ul>
    </details>
  )
}
