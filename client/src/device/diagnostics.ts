import { z } from 'zod'
import type { DiagnosticSection, DiagnosticsPlan, DiagnosticsReport } from '../../../server/src/types'

// What the computer_diagnostics Python module reports (see computer_diagnostics/README.md), and a check of it.
//
// The server passes the report through untouched, so this is where its shape is described and enforced. Each
// section is checked on its own: a section that comes back in a shape this page doesn't know becomes an `error`
// for that section only, and the rest of the report is still shown. Sections the page doesn't know (a newer
// Python module) are left out. Field names are the Python module's (snake_case).

const num = z.number()
// Python writes null for "not known", and leaves some fields out altogether.
const maybe = <T extends z.ZodType>(schema: T) => schema.nullish()
const record = <T extends z.ZodType>(schema: T) => z.record(z.string(), schema)

const packageProblem = { installed: z.boolean(), version: z.string().nullish(), importable: z.boolean().optional(), error: z.string().optional() }

// One schema per section, by the name the module gives it.
export const SECTION_SCHEMAS = {
  system: z.looseObject({
    os: z.string(),
    // "macOS 26.4.1", "Windows 11", "Ubuntu 24.04 LTS".
    os_name: maybe(z.string()),
    os_release: z.string(),
    os_version: z.string(),
    architecture: z.string(),
    processor: maybe(z.string()),
    platform: z.string(),
    python_version: z.string(),
    python_implementation: z.string(),
    python_executable: z.string(),
    current_directory: z.string(),
    boot_time: maybe(z.string()),
  }),
  cpu: z.looseObject({
    model: maybe(z.string()),
    architecture: z.string(),
    physical_cores: maybe(num),
    logical_cores: maybe(num),
    usage_percent: maybe(num),
    per_core_usage: maybe(z.array(num)),
    frequency: maybe(z.object({ current_mhz: num, min_mhz: maybe(num), max_mhz: maybe(num) })),
    load_average: maybe(z.array(num)),
    errors: record(z.string()).optional(),
  }),
  cpu_features: z.looseObject({
    flags: z.array(z.string()),
    flags_source: maybe(z.string()),
    // true, false, or null when it isn't known here.
    simd: record(z.boolean().nullable()),
  }),
  memory: z.looseObject({
    ram: z.object({ total_gb: num, available_gb: num, used_gb: num, usage_percent: num }),
    swap: z.object({ total_gb: num, used_gb: num, free_gb: num, usage_percent: num }),
  }),
  gpu: z.looseObject({
    gpus: z.array(
      z.looseObject({
        name: z.string(),
        vendor: maybe(z.string()),
        source: z.string(),
        cores: num.optional(),
        memory_gb: num.optional(),
        shared_memory: z.boolean().optional(),
        metal: z.string().optional(),
        driver: z.string().optional(),
        cuda_driver_version: z.string().optional(),
      }),
    ),
    cuda: z.looseObject({
      available: z.boolean(),
      version: maybe(z.string()),
      devices: z.array(z.looseObject({ name: z.string(), memory_gb: num })),
    }),
    mps: z.looseObject({ available: z.boolean() }),
    metal: z.looseObject({ available: z.boolean().nullable(), version: maybe(z.string()) }),
    opencl: z.looseObject({ available: z.boolean() }),
    pytorch: z.looseObject(packageProblem),
    warnings: z.array(z.string()).optional(),
  }),
  storage: z.looseObject({
    partitions: z.array(z.looseObject({ mountpoint: z.string(), mountpoints: z.array(z.string()), filesystem: z.string(), total_gb: num, used_gb: num, free_gb: num, usage_percent: num })),
    // The disk that holds each folder asked about (the models folder), or why it couldn't be read.
    paths: z.array(z.looseObject({ path: z.string(), total_gb: num.optional(), used_gb: num.optional(), free_gb: num.optional(), usage_percent: num.optional(), error: z.string().optional() })).optional(),
    error: z.string().optional(),
  }),
  network: z.looseObject({
    interfaces: record(z.looseObject({ status: maybe(z.boolean()), speed_mbps: maybe(num), address_families: z.array(z.string()) })),
    error: z.string().optional(),
  }),
  battery: z.looseObject({
    present: z.boolean(),
    percentage: maybe(num),
    charging: maybe(z.boolean()),
    seconds_remaining: maybe(num),
  }),
  sensors: z.looseObject({
    temperatures: record(z.array(z.looseObject({ label: z.string(), current_c: num }))),
    fans: record(z.array(z.looseObject({ label: z.string(), rpm: num }))),
    supported: z.object({ temperatures: z.boolean(), fans: z.boolean() }),
    errors: record(z.string()).optional(),
  }),
  display: z.looseObject({
    displays: z.array(
      z.looseObject({
        name: maybe(z.string()),
        resolution: maybe(z.string()),
        native_resolution: maybe(z.string()),
        refresh_hz: maybe(num),
        main: z.boolean(),
        built_in: z.boolean().optional(),
        retina: z.boolean().optional(),
      }),
    ),
  }),
  python_packages: record(z.looseObject({ installed: z.boolean(), distribution: maybe(z.string()), version: maybe(z.string()) })),
  development_tools: record(z.looseObject({ installed: z.boolean(), version: maybe(z.string()) })),
  filesystem: record(z.looseObject({ path: z.string(), readable: z.boolean(), writable: z.boolean() })),
  environment: z.looseObject({
    shell: maybe(z.string()),
    virtual_environment: maybe(z.string()),
    conda_environment: maybe(z.string()),
    http_proxy: maybe(z.string()),
    https_proxy: maybe(z.string()),
  }),
  opencv: z.looseObject({ ...packageProblem, threads: num.optional(), optimized: z.boolean().optional(), opencl: z.boolean().optional() }),
  pytorch: z.looseObject({
    ...packageProblem,
    cuda_available: z.boolean().optional(),
    cuda_device_count: num.optional(),
    mps: z.looseObject({ available: z.boolean() }).optional(),
  }),
  image_processing_benchmark: z.looseObject({
    resolution: z.tuple([num, num]),
    iterations: num,
    threads: num,
    results: record(z.looseObject({ median_seconds: num, best_seconds: num, operations_per_second: maybe(num) })),
  }),
  // A real model timed through Ultralytics. Only read when the user runs the speed test.
  inference_benchmark: z.looseObject({
    model: z.string(),
    image_size: num,
    model_gflops: maybe(num),
    torch_threads: num,
    devices: z.array(
      z.looseObject({
        device: z.string(),
        name: z.string(),
        runs: num.optional(),
        median_ms: num.optional(),
        best_ms: num.optional(),
        // The model's own arithmetic per second: its GFLOPs over the time.
        effective_gflops: maybe(num),
        error: z.string().optional(),
      }),
    ),
  }),
} satisfies Record<string, z.ZodType>

export type DiagnosticsSectionName = keyof typeof SECTION_SCHEMAS
export type DiagnosticsValues = { [K in DiagnosticsSectionName]: z.infer<(typeof SECTION_SCHEMAS)[K]> }

export const isSectionName = (name: string): name is DiagnosticsSectionName => Object.hasOwn(SECTION_SCHEMAS, name)

// The report as the page holds it: each section, checked, by name.
export interface Diagnostics {
  readAt: string
  sections: { [K in DiagnosticsSectionName]?: DiagnosticSection<DiagnosticsValues[K]> }
}

const envelope = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok'), value: z.unknown(), elapsed_ms: num }),
  z.object({ status: z.enum(['missing', 'error']), message: z.string(), elapsed_ms: num }),
  z.object({ status: z.literal('skipped'), message: z.string() }),
])

// Checks a report and keeps what it understands. A section in a shape this page doesn't know comes out as an
// error for that section.
export function parseDiagnostics(report: DiagnosticsReport): Diagnostics {
  const sections: Record<string, DiagnosticSection<unknown>> = {}
  for (const [name, raw] of Object.entries(report.sections)) {
    if (!isSectionName(name)) continue
    const outer = envelope.safeParse(raw)
    if (!outer.success) {
      sections[name] = { status: 'error', message: 'The server sent this in a shape the page doesn’t know.', elapsed_ms: 0 }
    } else if (outer.data.status !== 'ok') {
      sections[name] = outer.data
    } else {
      const inner = SECTION_SCHEMAS[name].safeParse(outer.data.value)
      sections[name] = inner.success
        ? { status: 'ok', value: inner.data, elapsed_ms: outer.data.elapsed_ms }
        : { status: 'error', message: 'The server sent this in a shape the page doesn’t know.', elapsed_ms: outer.data.elapsed_ms }
    }
  }
  return { readAt: report.timestamp, sections: sections as Diagnostics['sections'] }
}

// What a report would run, checked: this is what the user reads before they agree.
const planSchema = z.object({
  schema_version: num,
  platform: z.string(),
  private_adds: z.array(z.string()),
  raw_adds: z.array(z.string()),
  sections: z.array(
    z.object({
      name: z.string(),
      title: z.string(),
      description: z.string(),
      slow: z.boolean(),
      included: z.boolean(),
      runs: z.array(z.string()),
      reason: z.string().optional(),
    }),
  ),
})

export function parseDiagnosticsPlan(plan: DiagnosticsPlan): DiagnosticsPlan {
  const checked = planSchema.parse(plan)
  return { ...plan, ...checked }
}
