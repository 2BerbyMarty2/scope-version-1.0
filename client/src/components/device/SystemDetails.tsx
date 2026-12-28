import { useEffect, type ReactNode } from 'react'
import type { GpuInfo, Probe, PythonInfo } from '../../device/types'
import { NEEDS_THE_SERVER } from '../../device/types'
import { useDeviceStore } from '../../store/device'
import { btnPrimary, btnSecondary } from '../../styles'
import { Row, muted } from './MoreDetails'

// The things a browser can never see, read by the S.C.O.P.E. server on this computer: the processor
// model, the exact memory, the graphics cards and their drivers, the free disk space and the Python /
// PyTorch install. Like the extra details, nothing is read until the user agrees, and they are told
// which commands will run before they do.
export function SystemDetails({ reason }: { reason?: string }) {
  const allowed = useDeviceStore((s) => s.systemAllowed)
  const plan = useDeviceStore((s) => s.plan)
  const system = useDeviceStore((s) => s.system)
  const reading = useDeviceStore((s) => s.readingSystem)
  const loadPlan = useDeviceStore((s) => s.loadPlan)
  const allow = useDeviceStore((s) => s.allowSystem)
  const refresh = useDeviceStore((s) => s.refreshSystem)
  const stop = useDeviceStore((s) => s.stopSystem)

  useEffect(() => {
    void loadPlan()
  }, [loadPlan])

  // Agreed on an earlier visit: read again now.
  useEffect(() => {
    if (allowed && !system) void refresh(false)
    // Only when the agreement is there at the start (or given), not on every change to what was read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed])

  const serverMissing = plan?.status === 'unavailable'

  return (
    <div className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">System details</h3>
          <p className="text-xs text-muted">
            {allowed
              ? 'Read by the S.C.O.P.E. server on this computer. Nothing leaves it.'
              : 'A browser can’t read these, but the S.C.O.P.E. server on this computer can.'}
          </p>
          {reason && <p className="mt-1 text-xs text-warn">The detailed report couldn’t run here ({reason}), so this reads the computer directly instead.</p>}
        </div>
        {allowed ? (
          <div className="flex gap-2">
            {!serverMissing && (
              <button type="button" onClick={() => void refresh(true)} disabled={reading} aria-busy={reading} className={btnSecondary}>
                {reading ? 'Reading…' : 'Read again'}
              </button>
            )}
            <button type="button" onClick={stop} className={btnSecondary}>
              Stop
            </button>
          </div>
        ) : (
          !serverMissing && (
            <button type="button" onClick={() => void allow()} disabled={plan?.status !== 'ok' || reading} className={btnPrimary}>
              Read from this computer
            </button>
          )
        )}
      </div>

      {serverMissing ? (
        <p role="status" className="mt-3 text-sm text-muted">
          {plan.message} These details are read by the server, so run the app with its server (for now, <code className="font-mono text-xs">pnpm dev</code> in
          the client folder) to see them.
        </p>
      ) : allowed ? (
        <Values system={system} reading={reading} />
      ) : (
        <Before plan={plan} />
      )}
    </div>
  )
}

// Before the user agrees: what would be read, and exactly which commands would run.
function Before({ plan }: { plan: ReturnType<typeof useDeviceStore.getState>['plan'] }) {
  return (
    <>
      <p className="mt-3 text-sm text-muted">
        If you allow it, the server runs a few read-only commands on this computer and sends what they print to this
        page. Nothing leaves this computer, and you can stop at any time.
      </p>
      <ul aria-label="What would be read" className="mt-3 grid gap-x-6 gap-y-1 text-sm text-muted sm:grid-cols-2">
        {NEEDS_THE_SERVER.map((item) => (
          <li key={item} className="flex gap-2">
            <span aria-hidden="true" className="text-faint">
              –
            </span>
            {item}
          </li>
        ))}
      </ul>
      {plan?.status === 'ok' && (
        <details className="mt-3 text-xs text-muted">
          <summary className="cursor-pointer text-sm text-fg marker:text-faint">The commands it would run</summary>
          <ul aria-label="Commands" className="mt-2 flex flex-col gap-1 font-mono">
            {plan.value.commands.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </details>
      )}
    </>
  )
}

function Values({ system, reading }: { system: ReturnType<typeof useDeviceStore.getState>['system']; reading: boolean }) {
  if (!system) return <p className="mt-3 text-sm text-muted">{reading ? 'Reading… (Python can take a few seconds)' : ''}</p>
  if (system.status !== 'ok') return <p role="alert" className="mt-3 text-sm text-danger-soft">{system.message}</p>
  const info = system.value
  return (
    <>
      <dl className="mt-3 divide-y divide-line rounded-md border border-line bg-field/40">
        <Row label={NEEDS_THE_SERVER[0]}>{probe(info.cpu, (c) => `${c.model} · ${c.physicalCores ? `${c.physicalCores} cores, ` : ''}${c.logicalCores} threads`)}</Row>
        <Row label={NEEDS_THE_SERVER[1]}>{probe(info.memory, (m) => `${m.totalGB} GB in total · ${m.availableGB} GB available now`)}</Row>
        <Row label={NEEDS_THE_SERVER[2]}>{probe(info.gpus, (gpus) => (gpus.length === 0 ? 'No graphics card found' : <Lines items={gpus.map(gpuMemory)} />))}</Row>
        <Row label={NEEDS_THE_SERVER[3]}>{probe(info.gpus, (gpus) => (gpus.length === 0 ? 'No graphics driver found' : <Lines items={gpus.map(gpuDriver)} />))}</Row>
        <Row label={NEEDS_THE_SERVER[4]}>
          {probe(info.disk, (d) => (
            <>
              {d.freeGB} GB free of {d.totalGB} GB
              <span className="block break-all text-xs text-muted">The disk that holds {d.path}</span>
            </>
          ))}
        </Row>
        <Row label={NEEDS_THE_SERVER[5]}>{probe(info.python, (p) => <PythonText python={p} />)}</Row>
      </dl>
      <details className="mt-3 text-xs text-muted">
        <summary className="cursor-pointer text-sm text-fg marker:text-faint">What ran</summary>
        <p className="mt-2">
          Read on {new Date(info.readAt).toLocaleString()} · {info.osName} · {info.arch}
        </p>
        <ul aria-label="Commands that ran" className="mt-1 flex flex-col gap-1 font-mono">
          {info.commands.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </details>
    </>
  )
}

// What a reading says, or why there isn't one.
function probe<T>(reading: Probe<T>, render: (value: T) => ReactNode): ReactNode {
  if (reading.status === 'ok') return render(reading.value)
  return muted(reading.status === 'missing' ? reading.message : `Couldn’t be read: ${reading.message}`)
}

function Lines({ items }: { items: ReactNode[] }) {
  return (
    <ul className="flex flex-col gap-1">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  )
}

function gpuMemory(g: GpuInfo): string {
  const memory = g.memoryGB !== undefined ? `${g.memoryGB} GB` : g.sharedMemory ? 'shares the computer’s memory' : 'memory not reported'
  return `${g.name}: ${memory}${g.cores ? ` · ${g.cores} GPU cores` : ''}`
}

function gpuDriver(g: GpuInfo): string {
  const parts = [g.driver && `driver ${g.driver}`, g.cudaVersion && `CUDA up to ${g.cudaVersion}`, g.metal && `${g.metal}, part of macOS`].filter(Boolean)
  return `${g.name}: ${parts.length > 0 ? parts.join(' · ') : 'no driver information'}`
}

function PythonText({ python: p }: { python: PythonInfo }) {
  const acceleration = p.torch
    ? p.torch.cudaAvailable
      ? `CUDA available${p.torch.devices.length > 0 ? ` (${p.torch.devices.join(', ')})` : ''}`
      : p.torch.mpsAvailable
        ? 'Apple GPU (MPS) available'
        : 'no GPU acceleration'
    : null
  return (
    <>
      Python {p.version}
      <span className="block text-xs text-muted">{p.command}</span>
      <span className="mt-1 block">
        {p.torch ? `PyTorch ${p.torch.version} · ${acceleration}` : 'PyTorch is not installed'}
        {p.torchvision ? ` · torchvision ${p.torchvision}` : ''}
        {p.ultralytics ? ` · Ultralytics ${p.ultralytics}` : ' · Ultralytics is not installed'}
      </span>
    </>
  )
}
