// What the server reports about the computer it runs on. Types only, with no Node imports, so the
// client can import them too. The server side is SystemInspector.ts.

// One thing the server tried to read. `missing` means the tool or software isn't there (no Python,
// no nvidia-smi); `error` means it was there but failed or took too long.
export type Probe<T> =
  | { status: 'ok'; value: T }
  | { status: 'missing'; message: string }
  | { status: 'error'; message: string }

export interface CpuInfo {
  model: string
  logicalCores: number
  // Not every operating system offers it.
  physicalCores?: number
}

export interface MemoryInfo {
  totalGB: number
  // Memory that can be used right now without pushing anything out: free plus what is only being kept as cache.
  availableGB: number
}

export interface DiskInfo {
  // The folder measured (where the model weights are kept).
  path: string
  totalGB: number
  freeGB: number
}

export type GpuVendor = 'apple' | 'nvidia' | 'amd' | 'intel'

export interface GpuInfo {
  name: string
  vendor?: GpuVendor
  // The card's own memory (NVIDIA: from nvidia-smi). Not there when it shares the computer's memory.
  memoryGB?: number
  // Apple silicon and some integrated cards use the computer's memory instead of their own.
  sharedMemory?: boolean
  // NVIDIA (or the Windows driver): the driver version.
  driver?: string
  // NVIDIA: the newest CUDA version the driver supports.
  cudaVersion?: string
  // Mac: "Metal 4".
  metal?: string
  // Apple silicon: how many GPU cores.
  cores?: number
}

export interface TorchInfo {
  version: string
  // The CUDA version this PyTorch was built for, if it is a CUDA build.
  cudaBuild?: string
  cudaAvailable: boolean
  mpsAvailable: boolean
  // Names of the GPUs PyTorch can see through CUDA.
  devices: string[]
}

export interface PythonInfo {
  // The interpreter that was used, as it was found (the project's own .venv comes first).
  command: string
  version: string
  torch?: TorchInfo
  torchvision?: string
  ultralytics?: string
}

export interface SystemInfo {
  readAt: string
  // Node's names: darwin, win32, linux.
  platform: string
  // "macOS 26.4.1", "Ubuntu 24.04.1 LTS", "Windows 11 Pro".
  osName: string
  arch: string
  cpu: Probe<CpuInfo>
  memory: Probe<MemoryInfo>
  disk: Probe<DiskInfo>
  // An empty list means it looked and found no graphics card.
  gpus: Probe<GpuInfo[]>
  python: Probe<PythonInfo>
  // What it ran, in the words it is shown to the user.
  commands: string[]
}

// What reading would do, without doing it, so the user can be told before they agree.
export interface SystemPlan {
  platform: string
  commands: string[]
}

// ---- computer_diagnostics (the Python module) -----------------------------------------------------
//
// What `python -m computer_diagnostics` prints, read by DiagnosticsRunner.ts. The field names are the ones the
// Python module writes (snake_case), passed through untouched. The details of each section's value are described
// (and checked) on the client, in client/src/device/diagnostics.ts, since only the Device page shows them.
// See computer_diagnostics/README.md for the whole contract.

// One section of the report, and how it went: it was read (`ok`), it can't be read here (`missing`), it failed
// (`error`), or it was left out on purpose (`skipped`).
export type DiagnosticSection<T> =
  | { status: 'ok'; value: T; elapsed_ms: number }
  | { status: 'missing' | 'error'; message: string; elapsed_ms: number }
  | { status: 'skipped'; message: string }

export interface DiagnosticsOptions {
  include_benchmark: boolean
  include_cameras: boolean
  include_private: boolean
  include_raw: boolean
  // Times a small YOLO model on the processor and graphics card (see DiagnosticsRunner.readSpeed).
  include_inference_benchmark: boolean
  // Folders whose disk space was asked for, with the home directory shown as ~.
  disk_paths: string[]
}

export interface DiagnosticsReport {
  schema_version: number
  timestamp: string
  // darwin, linux or windows (Python's names, not Node's).
  platform: string
  options: DiagnosticsOptions
  sections: Record<string, DiagnosticSection<unknown>>
  sections_with_errors: string[]
  elapsed_ms: number
}

export interface DiagnosticsPlanSection {
  name: string
  title: string
  description: string
  // Slow sections import PyTorch or run many programs, so they are read after the quick ones.
  slow: boolean
  // False when this section would not run with these options (cameras, and the speed test when it is off).
  included: boolean
  // What it runs or reads outside Python, in words for the user (also for a section that is switched off: what
  // it would run). Empty when it only uses Python.
  runs: string[]
  reason?: string
}

// What a report would run, without running any of it (the text the user sees before they agree).
export interface DiagnosticsPlan {
  schema_version: number
  platform: string
  options: DiagnosticsOptions
  private_adds: string[]
  raw_adds: string[]
  sections: DiagnosticsPlanSection[]
}

// The quick sections are read first, so the page has something to show; the slow ones after.
export type DiagnosticsPart = 'quick' | 'slow'


// One folder in models/, as GET /api/model-folders gives it.
export interface ModelFolder {
  // The folder's name, which is the model's id.
  id: string
  files: { name: string; size: number }[]
  // The parsed contents of the folder's model.json, or null if it has none.
  info: unknown
  // Set when model.json exists but isn't valid JSON.
  error: string | null
}
