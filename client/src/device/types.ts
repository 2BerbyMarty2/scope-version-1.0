// What the Device page knows about the computer, in three groups: the basics a browser gives
// freely (DeviceInfo), extra details that are read only after the user agrees (ExtraInfo), and
// the result of the speed test (BenchmarkResult). DeviceInspector reads all of it.

export interface DeviceInfo {
  os: string
  // e.g. "ARM 64-bit"; only from browsers that report it.
  architecture?: string
  // Logical processor threads.
  cpuThreads?: number
  // Browsers round this (and most stop counting at 8, so 8 can mean "8 GB or more"); Safari and Firefox don't report it.
  memoryGB?: number
  gpu: {
    // The GPU's name as well as the browser will say it.
    name?: string
    // The raw graphics renderer string (WebGL), and the WebGPU adapter's description.
    webgl?: string
    webgpu?: string
    hasWebGPU: boolean
    // A software renderer (such as SwiftShader) is not a real GPU.
    software: boolean
  }
  browser: string
  screen: string
  detectedAt: string
  // Filled in from the computer itself (the Python check, or the server's own reading) when it has been read, in
  // place of what the browser guessed; see device/merge.ts. `sources` says which figures those are.
  cpuModel?: string
  cpuCores?: number
  sources?: Partial<Record<'os' | 'cpu' | 'memory' | 'gpu', 'python' | 'server'>>
}

// How fast this computer is at a simple, well-known job (multiplying matrices), in billions of
// floating-point operations per second. It is a rough yardstick of the hardware, run in the
// browser, not the speed of any particular model; data/compat.ts turns it into estimates.
export interface BenchmarkResult {
  ranAt: string
  // One thread, and all the threads the browser offers.
  cpuSingle: number
  cpuMulti: number
  threads: number
  // Through WebGPU; null when there was no real GPU to run it on.
  gpu: number | null
  // Where the figures come from. `browser` (also what a result saved before this field existed is): matrix
  // multiplication in the browser, in GFLOPS, which data/compat.ts scales by a guessed factor. `model`: a real
  // model (YOLO11n) timed through Ultralytics on this computer, so `cpuMulti` and `gpu` are the model's own
  // arithmetic per second (its "effective GFLOPS") and need no factor.
  source?: 'browser' | 'model'
  // Only for `model`: what was timed, for showing.
  model?: { name: string; gflops: number | null; cpuMs: number | null; gpuMs: number | null; gpuName: string | null }
}

export type BenchmarkStep = 'cpu-single' | 'cpu-multi' | 'gpu' | 'model'

// One extra detail. It may be there, missing from this browser, or behind a permission the user
// hasn't given (`prompt`: the browser will ask when we do; `denied`: they said no).
export type Reading<T> =
  | { status: 'ok'; value: T }
  | { status: 'unsupported' }
  | { status: 'needs-permission'; state: 'prompt' | 'denied' }
  | { status: 'error'; message: string }

export interface DisplayInfo {
  label: string
  width: number
  height: number
  scale: number
  primary: boolean
  internal?: boolean
}

export interface StorageInfo {
  usedMB: number
  quotaGB: number
}

export interface BatteryInfo {
  // 0 to 100
  level: number
  charging: boolean
}

export interface NetworkInfo {
  // "4g", "3g", …
  type?: string
  downlinkMbps?: number
  rttMs?: number
  saveData?: boolean
}

// From the browser's Compute Pressure API: how busy the processor is right now.
export type PressureState = 'nominal' | 'fair' | 'serious' | 'critical'

export interface GpuDetails {
  webgl?: { vendor?: string; renderer?: string; version?: string; maxTextureSize?: number }
  webgpu?: {
    features: string[]
    maxBufferSizeGB?: number
    maxStorageBufferBindingSizeGB?: number
    maxComputeInvocationsPerWorkgroup?: number
    maxTextureDimension2D?: number
  }
}

export interface BrowserFacts {
  // Chrome only: the most memory a page's JavaScript may use.
  jsHeapLimitGB?: number
  colorDepth: number
  hdr: boolean
  touchPoints: number
  languages: string[]
  timezone: string
}

// What the browser can do that matters for running models in it.
export interface Capability {
  id: string
  label: string
  available: boolean
  note?: string
}

export interface ExtraInfo {
  readAt: string
  displays: Reading<DisplayInfo[]>
  storage: Reading<StorageInfo>
  battery: Reading<BatteryInfo>
  network: Reading<NetworkInfo>
  load: Reading<PressureState>
  gpuDetails: Reading<GpuDetails>
  capabilities: Reading<Capability[]>
  browserFacts: Reading<BrowserFacts>
}

// What the S.C.O.P.E. server reports about this computer (see server/src/SystemInspector.ts).
export type {
  CpuInfo,
  DiskInfo,
  GpuInfo,
  MemoryInfo,
  Probe,
  PythonInfo,
  SystemInfo,
  SystemPlan,
  TorchInfo,
} from '@scope/shared/systemInfo'

// What the computer_diagnostics Python module reports, through the server (see shared/src/diagnostics.ts).
export type { DiagnosticSection, DiagnosticsPart, DiagnosticsPlan, DiagnosticsPlanSection, DiagnosticsReport } from '@scope/shared/systemInfo'

// One call to the server: it answered, or it can't be reached (no server behind this page, or the network
// call failed), or it answered with an error.
export type ServerReading<T> =
  | { status: 'ok'; value: T }
  | { status: 'unavailable'; message: string }
  | { status: 'error'; message: string }

// Things a good report would have that a browser can't read at all, even with permission. The
// server reads them.
export const NEEDS_THE_SERVER = [
  'The processor model',
  'The exact amount of memory',
  'The graphics card’s memory',
  'GPU drivers (CUDA on NVIDIA, Metal on Mac)',
  'Free disk space',
  'Python and the Ultralytics / PyTorch install',
] as const

export function hasGpu(device: DeviceInfo): boolean {
  return !device.gpu.software && (device.gpu.hasWebGPU || !!device.gpu.webgl)
}
