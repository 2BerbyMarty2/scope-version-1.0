import type { Diagnostics, DiagnosticsSectionName, DiagnosticsValues } from '@scope/shared/diagnostics'
import type { BenchmarkResult, CpuInfo, DeviceInfo, GpuInfo, MemoryInfo, Probe, PythonInfo, ServerReading, SystemInfo } from './types'

// The Device page knows about the computer from three places, and this file decides which one wins, field by field:
//
//   1. the computer_diagnostics Python module (the Detailed report): exact, and the same software S.C.O.P.E. runs models with
//   2. the server's own reading (SystemInspector, "System details"): exact, and works without Python
//   3. the browser (DeviceInfo): the only one that needs no server, but it rounds memory, can't see a graphics card's memory, ...
//
// A figure comes from the first of these that has it. So the Python values replace what they can, and the others stay
// as the fallback when Python isn't installed, the server isn't running, or the report hasn't been read yet.
//
// The results come out in the shapes the rest of the page already uses (`SystemInfo`, `DeviceInfo`, `BenchmarkResult`),
// so the compatibility checks, the operating-system panels and the "This computer" card need no changes to use them.
// Pure functions, so they can be tested without a browser.

export type Source = 'python' | 'server'
export type SystemSources = Partial<Record<'os' | 'cpu' | 'memory' | 'disk' | 'gpus' | 'python', Source>>

// Python's `platform.system()`, in Node's names (what SystemInfo.platform uses).
const NODE_PLATFORM: Record<string, string> = { darwin: 'darwin', windows: 'win32', linux: 'linux' }
const VENDORS = new Set(['apple', 'nvidia', 'amd', 'intel'])

// What the Python report said about the system, in the server's shapes. A field is left out when its section hasn't been read (yet).
export interface PythonSystem {
  readAt: string
  platform?: string
  osName?: string
  arch?: string
  cpu?: Probe<CpuInfo>
  memory?: Probe<MemoryInfo>
  disk?: Probe<SystemInfo['disk'] extends Probe<infer D> ? D : never>
  gpus?: Probe<GpuInfo[]>
  python?: Probe<PythonInfo>
}

// A section's value when it was read, else null.
function read<K extends DiagnosticsSectionName>(d: Diagnostics, name: K): DiagnosticsValues[K] | null {
  const section = d.sections[name]
  return section?.status === 'ok' ? section.value : null
}

// Why a section wasn't read, as a reading, or undefined when there was no attempt (it may still come).
function whyNot(d: Diagnostics, name: DiagnosticsSectionName): { status: 'missing' | 'error'; message: string } | undefined {
  const section = d.sections[name]
  return section && (section.status === 'missing' || section.status === 'error') ? { status: section.status, message: section.message } : undefined
}

export function systemFromDiagnostics(d: Diagnostics | null): PythonSystem | null {
  if (!d) return null
  const out: PythonSystem = { readAt: d.readAt }

  const system = read(d, 'system')
  if (system) {
    out.osName = system.os_name ?? `${system.os} ${system.os_release}`
    out.arch = system.architecture
    out.platform = NODE_PLATFORM[system.os.toLowerCase()] ?? system.os.toLowerCase()
  }

  const cpu = read(d, 'cpu')
  if (cpu) {
    // A system that doesn't name its processor gives nothing better than the browser's thread count.
    out.cpu =
      cpu.model && cpu.logical_cores
        ? { status: 'ok', value: { model: cpu.model, logicalCores: cpu.logical_cores, ...(cpu.physical_cores ? { physicalCores: cpu.physical_cores } : {}) } }
        : { status: 'missing', message: 'This system doesn’t say what processor it has.' }
  } else out.cpu = whyNot(d, 'cpu')

  const memory = read(d, 'memory')
  out.memory = memory ? { status: 'ok', value: { totalGB: memory.ram.total_gb, availableGB: memory.ram.available_gb } } : whyNot(d, 'memory')

  const storage = read(d, 'storage')
  const folder = storage?.paths?.[0]
  if (folder) {
    out.disk =
      folder.total_gb !== undefined && folder.free_gb !== undefined
        ? { status: 'ok', value: { path: folder.path, totalGB: folder.total_gb, freeGB: folder.free_gb } }
        : { status: 'error', message: folder.error ?? 'The disk could not be read.' }
  } else if (!storage) out.disk = whyNot(d, 'storage')

  const gpu = read(d, 'gpu')
  if (gpu) {
    out.gpus = {
      status: 'ok',
      value: gpu.gpus.map((g): GpuInfo => ({
        name: g.name,
        ...(g.vendor && VENDORS.has(g.vendor) ? { vendor: g.vendor as GpuInfo['vendor'] } : {}),
        ...(g.memory_gb !== undefined ? { memoryGB: g.memory_gb } : {}),
        ...(g.shared_memory ? { sharedMemory: true } : {}),
        ...(g.driver ? { driver: g.driver } : {}),
        ...(g.cuda_driver_version ? { cudaVersion: g.cuda_driver_version } : {}),
        ...(g.metal ? { metal: g.metal } : {}),
        ...(g.cores ? { cores: g.cores } : {}),
      })),
    }
  } else out.gpus = whyNot(d, 'gpu')

  // Python and PyTorch: needs the system section (which Python, where) and the PyTorch one (slow, so it can arrive later).
  const torch = read(d, 'pytorch')
  if (system && torch) {
    const packages = read(d, 'python_packages')
    const cuda = gpu?.cuda
    if (torch.installed && torch.importable === false) {
      out.python = { status: 'error', message: `PyTorch is installed but fails to start${torch.error ? `: ${torch.error}` : ''}.` }
    } else {
      const version = (name: string) => (packages?.[name]?.installed ? (packages[name].version ?? 'installed') : undefined)
      out.python = {
        status: 'ok',
        value: {
          command: system.python_executable,
          version: system.python_version,
          ...(torch.installed
            ? {
                torch: {
                  version: torch.version ?? '',
                  ...(cuda?.version ? { cudaBuild: cuda.version } : {}),
                  cudaAvailable: torch.cuda_available === true,
                  mpsAvailable: torch.mps?.available === true,
                  devices: cuda?.devices.map((device) => device.name) ?? [],
                },
              }
            : {}),
          ...(version('torchvision') ? { torchvision: version('torchvision') } : {}),
          ...(version('ultralytics') ? { ultralytics: version('ultralytics') } : {}),
        },
      }
    }
  } else if (!system) out.python = whyNot(d, 'system')

  return out
}

// The first reading that has a value: Python's, else the server's. When neither has one, Python's own reason (or the
// server's) is kept, so the page can say why. `usable` lets a reading that is technically fine but empty lose to a fuller one.
function pick<T>(python: Probe<T> | undefined, server: Probe<T> | undefined, usable: (value: T) => boolean = () => true): { probe: Probe<T>; source?: Source } {
  if (python?.status === 'ok' && usable(python.value)) return { probe: python, source: 'python' }
  if (server?.status === 'ok') return { probe: server, source: 'server' }
  return { probe: python ?? server ?? { status: 'missing', message: 'Not read yet.' } }
}

export interface MergedSystem {
  system: SystemInfo | null
  sources: SystemSources
}

// What is known about the system: Python's figures where it has them, the server's where it doesn't.
export function mergeSystem(python: PythonSystem | null, server: SystemInfo | null): MergedSystem {
  if (!python && !server) return { system: null, sources: {} }
  const cpu = pick(python?.cpu, server?.cpu)
  const memory = pick(python?.memory, server?.memory)
  const disk = pick(python?.disk, server?.disk)
  // A graphics card list that comes back empty may only mean a tool wasn't there, so a fuller list from elsewhere wins.
  const gpus = pick(python?.gpus, server?.gpus, (list) => list.length > 0)
  const runtime = pick(python?.python, server?.python)
  const osFromPython = python?.osName !== undefined
  return {
    system: {
      readAt: python?.readAt ?? server?.readAt ?? new Date().toISOString(),
      platform: server?.platform ?? python?.platform ?? '',
      osName: python?.osName ?? server?.osName ?? '',
      arch: python?.arch ?? server?.arch ?? '',
      cpu: cpu.probe,
      memory: memory.probe,
      disk: disk.probe,
      gpus: gpus.probe,
      python: runtime.probe,
      commands: server?.commands ?? [],
    },
    sources: {
      ...(osFromPython ? { os: 'python' as const } : server ? { os: 'server' as const } : {}),
      ...(cpu.source ? { cpu: cpu.source } : {}),
      ...(memory.source ? { memory: memory.source } : {}),
      ...(disk.source ? { disk: disk.source } : {}),
      ...(gpus.source ? { gpus: gpus.source } : {}),
      ...(runtime.source ? { python: runtime.source } : {}),
    },
  }
}

const VENDOR_RANK: Record<string, number> = { nvidia: 0, amd: 1, apple: 2, intel: 3 }

// The card that would do the work: a discrete one over an integrated one, the one with more memory among equals.
export function mainGpu(gpus: GpuInfo[]): GpuInfo | undefined {
  return [...gpus].sort((a, b) => (VENDOR_RANK[a.vendor ?? ''] ?? 4) - (VENDOR_RANK[b.vendor ?? ''] ?? 4) || (b.memoryGB ?? 0) - (a.memoryGB ?? 0))[0]
}

// The browser's guess, with the computer's own figures put over it wherever the system has them.
export function mergeDevice(browser: DeviceInfo | null, system: SystemInfo | null, sources: SystemSources): DeviceInfo | null {
  if (!browser || !system) return browser
  const cpu = system.cpu.status === 'ok' ? system.cpu.value : null
  const memory = system.memory.status === 'ok' ? system.memory.value.totalGB : null
  const gpu = system.gpus.status === 'ok' ? mainGpu(system.gpus.value) : undefined
  return {
    ...browser,
    os: system.osName || browser.os,
    architecture: system.arch || browser.architecture,
    cpuThreads: cpu?.logicalCores ?? browser.cpuThreads,
    memoryGB: memory ?? browser.memoryGB,
    ...(cpu ? { cpuModel: cpu.model } : {}),
    ...(cpu?.physicalCores ? { cpuCores: cpu.physicalCores } : {}),
    gpu: gpu ? { ...browser.gpu, name: gpu.name, software: false } : browser.gpu,
    sources: {
      ...(system.osName && sources.os ? { os: sources.os } : {}),
      ...(cpu && sources.cpu ? { cpu: sources.cpu } : {}),
      ...(memory !== null && sources.memory ? { memory: sources.memory } : {}),
      ...(gpu && sources.gpus ? { gpu: sources.gpus } : {}),
    },
  }
}

// The two parts of the report as one (the quick sections, then the slow ones).
export function combineDiagnostics(parts: (Diagnostics | null | undefined)[]): Diagnostics | null {
  const present = parts.filter((p): p is Diagnostics => !!p)
  if (present.length === 0) return null
  return { readAt: present[0].readAt, sections: Object.assign({}, ...present.map((p) => p.sections)) }
}

// The result of timing a real model, as a speed-test result. Null when the timing can't be scaled to other models
// (no figure for the model's own arithmetic, or the processor wasn't timed).
export function benchmarkFromModelSpeed(speed: DiagnosticsValues['inference_benchmark'], ranAt: string): BenchmarkResult | null {
  const cpu = speed.devices.find((d) => d.device === 'cpu')
  if (!cpu?.effective_gflops) return null
  const gpu = speed.devices.find((d) => d.device !== 'cpu' && d.effective_gflops)
  return {
    ranAt,
    // The model was timed on the processor as a whole, not on one thread.
    cpuSingle: cpu.effective_gflops,
    cpuMulti: cpu.effective_gflops,
    threads: speed.torch_threads,
    gpu: gpu?.effective_gflops ?? null,
    source: 'model',
    model: {
      name: speed.model.replace(/^yolo/i, 'YOLO'),
      gflops: speed.model_gflops ?? null,
      cpuMs: cpu.median_ms ?? null,
      gpuMs: gpu?.median_ms ?? null,
      gpuName: gpu?.name ?? null,
    },
  }
}

// What came back from asking the server to time a model: a result, or why there isn't one, in words for the person.
export function speedFromReading(reading: ServerReading<Diagnostics>): { result: BenchmarkResult } | { note: string } {
  if (reading.status !== 'ok') return { note: reading.message }
  const section = reading.value.sections.inference_benchmark
  if (!section) return { note: 'The server didn’t time a model.' }
  if (section.status === 'missing') return { note: section.message }
  if (section.status !== 'ok') return { note: section.status === 'error' ? section.message : 'The model timing was left out.' }
  const result = benchmarkFromModelSpeed(section.value, reading.value.readAt)
  return result ? { result } : { note: 'The timing couldn’t be scaled to other models (no figure for the model’s own arithmetic, or the processor wasn’t timed).' }
}

// Everything the Device page shows and checks, from whatever has been read: the browser's device, the server's own
// reading, and the two parts of the Python report. `python` is whether the Python report could be read at all.
export interface Effective {
  device: DeviceInfo | null
  system: SystemInfo | null
  sources: SystemSources
  diagnostics: Diagnostics | null
  python: boolean
}

export function computeEffective(
  browser: DeviceInfo | null,
  server: SystemInfo | null,
  quick: ServerReading<Diagnostics> | null,
  slow: ServerReading<Diagnostics> | null,
): Effective {
  const diagnostics = combineDiagnostics([quick?.status === 'ok' ? quick.value : null, slow?.status === 'ok' ? slow.value : null])
  const { system, sources } = mergeSystem(systemFromDiagnostics(diagnostics), server)
  return { device: mergeDevice(browser, system, sources), system, sources, diagnostics, python: quick?.status === 'ok' }
}
