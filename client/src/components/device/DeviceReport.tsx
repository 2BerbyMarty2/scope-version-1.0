import { useEffect, type ReactNode } from 'react'
import type { BenchmarkStep, DeviceInfo, GpuInfo } from '../../device/types'
import { formatDuration, formatMemory, memoryNote } from '../../data/compat'
import { mainGpu } from '../../device/merge'
import { useDeviceStore, useEffective } from '../../store/device'
import { useSettings } from '../../store/settings'
import { DiagnosticsDetails } from '../diagnostics/DiagnosticsDetails'
import { MoreDetails } from './MoreDetails'
import { SystemDetails } from './SystemDetails'
import { btnPrimary, btnSecondary } from '../../styles'

const STEP_TEXT: Record<BenchmarkStep, (threads: number) => string> = {
  model: () => 'Timing a small YOLO model on the processor and the graphics card (this can take 10 seconds or more)…',
  'cpu-single': () => 'Testing one processor thread…',
  'cpu-multi': (threads) => `Testing all ${threads} processor threads…`,
  gpu: () => 'Testing the graphics card…',
}

const gflops = (n: number) => (n >= 100 ? String(Math.round(n)) : n.toFixed(1))

// The report on the computer the app is open on: what is known about it (the computer's own figures from the
// detailed report or the server where they have been read, the browser's guesses where they haven't), a short
// speed test, and the panels that read more.
export function DeviceReport() {
  // The browser's guesses with the computer's own figures put over them (see device/merge.ts).
  const { device, system } = useEffective()
  const benchmark = useDeviceStore((s) => s.benchmark)
  const speedNote = useDeviceStore((s) => s.speedNote)
  const browserOnly = useSettings((s) => s.browserOnly)
  const canTimeModel = useDeviceStore((s) => s.diagnosticsPlan?.status === 'ok') && !browserOnly
  const pythonFailed = useDeviceStore((s) => s.diagnosticsPlan?.status === 'error' || s.diagnostics.quick?.status === 'error')
  const pythonMessage = useDeviceStore((s) => (s.diagnosticsPlan?.status === 'error' ? s.diagnosticsPlan.message : s.diagnostics.quick?.status === 'error' ? s.diagnostics.quick.message : ''))
  const running = useDeviceStore((s) => s.running)
  const error = useDeviceStore((s) => s.error)
  const detect = useDeviceStore((s) => s.detect)
  const runBenchmark = useDeviceStore((s) => s.runBenchmark)

  useEffect(() => {
    void detect()
  }, [detect])

  const threads = Math.min(device?.cpuThreads ?? navigator.hardwareConcurrency ?? 1, 16)

  return (
    <section aria-labelledby="device-heading" className="flex flex-col gap-3">
      <div>
        <h2 id="device-heading" className="text-base font-semibold tracking-tight">
          This computer
        </h2>
        <p className="text-sm text-muted">What is known about it, and a short speed test.</p>
      </div>

      <div className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-panel">
        {device ? (
          <dl className="grid gap-x-6 gap-y-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
            <Spec label="Operating system" value={device.os} note={device.architecture} />
            <Spec
              label="Processor"
              value={device.cpuModel ?? (device.cpuThreads ? `${device.cpuThreads} threads` : 'Not reported')}
              note={
                device.cpuModel
                  ? [device.cpuCores ? `${device.cpuCores} cores` : null, device.cpuThreads ? `${device.cpuThreads} threads` : null].filter(Boolean).join(', ')
                  : 'The model name appears once the detailed report has been read'
              }
            />
            <Spec
              label="Memory"
              value={device.memoryGB === undefined ? 'Not reported by this browser' : formatMemory(device.memoryGB)}
              note={
                device.memoryGB === undefined
                  ? undefined
                  : device.sources?.memory
                    ? `Exact: read by the ${device.sources.memory === 'python' ? 'Python check' : 'server'}`
                    : memoryNote(device.memoryGB)
              }
            />
            <Spec
              label="Graphics"
              value={gpuText(device)}
              note={gpuNote(device, system?.gpus.status === 'ok' && device.sources?.gpu ? mainGpu(system.gpus.value) : undefined)}
              className="sm:col-span-2 lg:col-span-1"
            />
            <Spec label="Browser" value={device.browser} />
            <Spec label="Screen" value={device.screen} />
          </dl>
        ) : (
          <p className="p-4 text-sm text-muted">Reading this computer…</p>
        )}
        {device && sourcesNote(device) && <p className="px-4 pb-3 text-xs text-faint">{sourcesNote(device)}</p>}

        <div className="flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold">Speed test</h3>
              <p className="text-xs text-muted">
                {canTimeModel
                  ? 'Times a small YOLO model on the processor and the graphics card with Ultralytics, the software S.C.O.P.E. runs its models with. Takes several seconds. Nothing is uploaded.'
                  : 'Multiplies matrices for a few seconds on the processor and the graphics card. Nothing is uploaded.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void runBenchmark()}
              disabled={running !== null}
              aria-busy={running !== null}
              className={benchmark ? btnSecondary : btnPrimary}
            >
              {running ? 'Testing…' : benchmark ? 'Run again' : 'Run speed test'}
            </button>
          </div>

          <p role="status" className="text-sm text-muted empty:hidden">
            {running ? STEP_TEXT[running](threads) : ''}
          </p>
          {speedNote && !running && (
            <p role="status" className="text-xs text-muted">
              Timing a model wasn’t possible ({speedNote}), so the browser’s own test was run instead.
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-danger-soft">
              {error}
            </p>
          )}

          {benchmark ? (
            benchmark.source === 'model' && benchmark.model ? (
              <>
                <dl className="grid gap-3 sm:grid-cols-3">
                  <Stat label="Processor" value={benchmark.model.cpuMs === null ? null : formatDuration(benchmark.model.cpuMs)} unit="per image" fallback="Not timed" />
                  <Stat
                    label={`Graphics card${benchmark.model.gpuName ? ` (${benchmark.model.gpuName})` : ''}`}
                    value={benchmark.model.gpuMs === null ? null : formatDuration(benchmark.model.gpuMs)}
                    unit="per image"
                    fallback="No GPU found"
                  />
                  <Stat label="Model timed" value={benchmark.model.name} unit={benchmark.model.gflops ? `${benchmark.model.gflops} billion operations` : ''} fallback="" />
                </dl>
                <p className="text-xs text-faint">
                  Timed with Ultralytics on {new Date(benchmark.ranAt).toLocaleString()}, at 640 pixels, the middle of several runs. Shorter is faster, and it depends on what else the
                  computer is doing. The compatibility report below scales these times to each model by its size.
                </p>
              </>
            ) : (
              <>
                <dl className="grid gap-3 sm:grid-cols-3">
                  <Stat label="Processor, one thread" value={gflops(benchmark.cpuSingle)} />
                  <Stat label={`Processor, all ${benchmark.threads} threads`} value={gflops(benchmark.cpuMulti)} />
                  <Stat label="Graphics card (WebGPU)" value={benchmark.gpu === null ? null : gflops(benchmark.gpu)} fallback="No GPU found" />
                </dl>
                <p className="text-xs text-faint">
                  Billions of operations per second (GFLOPS), measured in the browser {new Date(benchmark.ranAt).toLocaleString()}. A rough yardstick for the hardware, not the speed
                  of any model; the compatibility report below turns it into estimates.
                </p>
              </>
            )
          ) : (
            <p className="text-sm text-muted">
              Run the speed test to get estimated speeds for each model in the report below.
            </p>
          )}
        </div>

        <MoreDetails />

        <DiagnosticsDetails />

        {/* The detailed report covers everything System details reads, and more, so System details is only the fallback for
            when the Python check can't run on this computer (no Python, ...). */}
        {pythonFailed && <SystemDetails reason={pythonMessage} />}
      </div>
    </section>
  )
}

function gpuText(device: DeviceInfo): string {
  if (device.gpu.software) return 'Software rendering only'
  return device.gpu.name ?? (device.gpu.hasWebGPU ? 'A GPU (name not reported)' : 'No GPU found')
}

function gpuNote(device: DeviceInfo, main?: GpuInfo): string {
  const webgpu = device.gpu.hasWebGPU ? 'WebGPU available' : 'WebGPU not available'
  if (main) {
    const memory = main.memoryGB !== undefined ? `${main.memoryGB} GB memory` : main.sharedMemory ? 'shares the computer’s memory' : null
    return [memory, main.cores ? `${main.cores} GPU cores` : null, main.metal ?? null, webgpu].filter(Boolean).join(' · ')
  }
  if (device.gpu.software) return 'No real graphics card is available to the browser'
  return `${webgpu} · memory isn’t readable`
}

// Which of the figures above come from the computer itself, and from what.
function sourcesNote(device: DeviceInfo): string | null {
  const fields = { os: 'operating system', cpu: 'processor', memory: 'memory', gpu: 'graphics' } as const
  const from = (source: 'python' | 'server') =>
    (Object.keys(fields) as (keyof typeof fields)[]).filter((key) => device.sources?.[key] === source).map((key) => fields[key])
  const parts = [
    from('python').length > 0 && `${from('python').join(', ')} from the detailed report`,
    from('server').length > 0 && `${from('server').join(', ')} from the server’s own reading`,
  ].filter(Boolean)
  return parts.length > 0 ? `Read from the computer itself, not guessed by the browser: ${parts.join('; ')}.` : null
}

function Spec({ label, value, note, className = '' }: { label: string; value: ReactNode; note?: string; className?: string }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <dt className="text-xs text-faint">{label}</dt>
      <dd className="break-words text-sm">{value}</dd>
      {note && <dd className="text-xs text-muted">{note}</dd>}
    </div>
  )
}

function Stat({ label, value, fallback, unit = 'GFLOPS' }: { label: string; value: string | null; fallback?: string; unit?: string }) {
  return (
    <div className="rounded-md border border-line bg-field px-3 py-2">
      <dt className="text-xs text-faint">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">
        {value === null ? <span className="text-sm font-normal text-muted">{fallback}</span> : value}
        {value !== null && unit && <span className="ml-1 text-xs font-normal text-muted">{unit}</span>}
      </dd>
    </div>
  )
}
