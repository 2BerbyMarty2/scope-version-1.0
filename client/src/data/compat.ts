import { hasGpu, type BenchmarkResult, type DeviceInfo, type SystemInfo } from '../device/types'
import type { Model } from '@scope/shared/types'

// A compatibility report: how a model is expected to run on this computer. It combines what the
// catalog says about the model (its size and how much computing it needs) with what is known about
// the computer (the Python check first, then the server's own reading, then the browser: see
// device/merge.ts) and the last speed test. Much of it is a rough estimate, and the `ASSUMPTIONS`
// below are the numbers behind the estimates, in one place to tune.
// Anything that nothing has read is reported as "unknown", never guessed.

export const ASSUMPTIONS = {
  // Running a model needs about this much memory plus a couple of times the size of its weights.
  memoryBaseGB: 0.75,
  memoryPerWeightGB: 2,
  // How much faster real inference software is than the browser's benchmark, per backend. The CPU benchmark is
  // plain JavaScript, while real software uses vector instructions and tuned libraries; the GPU one is a simple
  // shader, so the gap is small. Both are calibration guesses, good to within a factor of a few. (A speed test
  // that times a real model through Ultralytics needs no such factor: see `estimateMs`.)
  cpuSpeedFactor: 20,
  gpuSpeedFactor: 1.5,
  // Time per image: fast enough for interactive use up to here, usable up to here, slower after that.
  fastMs: 250,
  slowMs: 1500,
  // A model's compute (billions of operations per image) sorts it into a size class, and each class has a
  // rule-of-thumb amount of GPU memory for fine-tuning it (it varies with batch size and image size).
  smallGflops: 15,
  mediumGflops: 80,
  trainingGpuGB: { small: 4, medium: 8, large: 16 },
  // A GPU that shares the computer's memory (Apple silicon) can use about this share of it.
  unifiedGpuShare: 0.65,
} as const

export type CheckStatus = 'ok' | 'warn' | 'no' | 'unknown'

export interface Check {
  id: 'support' | 'memory' | 'speed' | 'training' | 'runtime'
  title: string
  status: CheckStatus
  // One short line, then the reasoning.
  summary: string
  detail: string
}

export interface CompatReport {
  checks: Check[]
  verdict: 'ok' | 'warn' | 'no'
  verdictLabel: string
  // Checks that can't be made from a browser.
  unknownCount: number
}

export function parseSizeMB(size: string): number | null {
  const m = size.match(/([\d.]+)\s*(KB|MB|GB)/i)
  if (!m) return null
  const value = Number(m[1])
  const unit = m[2].toUpperCase()
  return unit === 'GB' ? value * 1024 : unit === 'KB' ? value / 1024 : value
}

// Billions of operations for one image, from the catalog's own figures; a model you trained has
// none of its own, so it uses the model it was trained from.
export function modelGflops(model: Model, all: Model[]): number | null {
  for (const b of model.benchmarks ?? []) {
    if (b.label === 'GFLOPS' || /^FLOPs at \d+ px$/.test(b.label)) {
      const value = Number.parseFloat(b.value)
      if (Number.isFinite(value)) return value
    }
  }
  const base = model.basedOn ? all.find((m) => m.id === model.basedOn) : undefined
  return base ? modelGflops(base, all) : null
}

export function sizeClass(gflops: number): 'small' | 'medium' | 'large' {
  return gflops < ASSUMPTIONS.smallGflops ? 'small' : gflops < ASSUMPTIONS.mediumGflops ? 'medium' : 'large'
}

export function formatDuration(ms: number): string {
  if (ms < 10) return `${ms.toFixed(1)} ms`
  if (ms < 1000) return `${Math.round(ms)} ms`
  return `${(ms / 1000).toFixed(1)} s`
}

// Browsers round the memory they report and (in most) stop counting at 8 GB, so 8 can mean "8 or more".
export function formatMemory(gb: number): string {
  return `${gb} GB`
}

export function memoryNote(gb: number): string {
  return gb === 8 ? 'Browsers stop counting at 8 GB, so it may have more' : 'Rounded by the browser'
}

// Estimated milliseconds per image on the GPU and on the CPU, from the last speed test. The browser's test is a
// matrix multiplication, so it is scaled by the guessed factors. A test that timed a real model reports that
// model's own arithmetic per second, which already includes everything real inference software does, so the
// other model's operations are divided by it directly.
export function estimateMs(gflops: number, bench: BenchmarkResult) {
  const measured = bench.source === 'model'
  const cpuFactor = measured ? 1 : ASSUMPTIONS.cpuSpeedFactor
  const gpuFactor = measured ? 1 : ASSUMPTIONS.gpuSpeedFactor
  return {
    cpuMs: (gflops / (bench.cpuMulti * cpuFactor)) * 1000,
    gpuMs: bench.gpu ? (gflops / (bench.gpu * gpuFactor)) * 1000 : null,
  }
}

// What a speed test measured, in words, for the reasoning under a check.
function measuredText(bench: BenchmarkResult, gpuMs: number | null, cpuMs: number): string {
  if (bench.source !== 'model' || !bench.model) {
    return `Estimated from the speed test: ${gpuMs !== null ? `${formatDuration(gpuMs)} on the GPU and ` : 'no GPU result, and '}${formatDuration(cpuMs)} on the CPU. A rough guide, likely off by a factor of a few.`
  }
  const { name, gflops, cpuMs: timedCpu, gpuMs: timedGpu, gpuName } = bench.model
  const timed = [timedCpu !== null && `${formatDuration(timedCpu)} on the CPU`, timedGpu !== null && `${formatDuration(timedGpu)} on the GPU${gpuName ? ` (${gpuName})` : ''}`].filter(Boolean).join(' and ')
  return `Estimated from timing ${name}${gflops ? ` (${gflops} billion operations)` : ''} on this computer through Ultralytics: ${timed}. Scaled to this model: ${gpuMs !== null ? `${formatDuration(gpuMs)} on the GPU and ` : 'no GPU result, and '}${formatDuration(cpuMs)} on the CPU. Larger models usually run a little more efficiently than the small one that was timed, so this errs on the slow side. A rough guide.`
}

const SUPPORT_LABEL = { supported: 'Yes', partial: 'Partly', unsupported: 'Not yet' } as const

// Whether a model runs on Ultralytics (the YOLO models) or on torchvision (the rest).
export function needsUltralytics(model: Model): boolean {
  return /^YOLO/i.test(model.family ?? '') || /ultralytics/i.test(model.details.source)
}

// `system` is what the computer itself said (processor, exact memory, GPUs, Python), from the Python check or the
// server's own reading; without it those checks fall back to what a browser can say, or say they can't be made.
export function checkCompatibility(
  model: Model,
  all: Model[],
  device: DeviceInfo | null,
  bench: BenchmarkResult | null,
  system: SystemInfo | null = null,
): CompatReport {
  const checks: Check[] = []
  const gflops = modelGflops(model, all)
  const sizeMB = parseSizeMB(model.size)

  // 1. Whether this version of S.C.O.P.E. can work with the model at all.
  checks.push({
    id: 'support',
    title: 'Supported by S.C.O.P.E.',
    status: model.support.status === 'supported' ? 'ok' : model.support.status === 'partial' ? 'warn' : 'no',
    summary: SUPPORT_LABEL[model.support.status],
    detail: model.support.reason,
  })

  // 2. Memory to run it.
  if (sizeMB === null) {
    checks.push({ id: 'memory', title: 'Memory to run it', status: 'unknown', summary: 'No size in the catalog', detail: 'The model has no file size, so the memory it needs can’t be estimated.' })
  } else {
    const need = Math.round((ASSUMPTIONS.memoryBaseGB + (sizeMB / 1024) * ASSUMPTIONS.memoryPerWeightGB) * 10) / 10
    // The server's exact figure beats the browser's rounded one.
    const exact = system?.memory.status === 'ok' ? system.memory.value.totalGB : undefined
    const have = exact ?? device?.memoryGB
    const needText = `Running it needs roughly ${need} GB (${ASSUMPTIONS.memoryBaseGB} GB for the software plus ${ASSUMPTIONS.memoryPerWeightGB}× the ${model.size} of weights).`
    if (have === undefined) {
      checks.push({ id: 'memory', title: 'Memory to run it', status: 'unknown', summary: `About ${need} GB`, detail: `${needText} This browser doesn’t say how much memory the computer has.` })
    } else {
      const status: CheckStatus = have >= need * 2 ? 'ok' : have >= need ? 'warn' : 'no'
      checks.push({
        id: 'memory',
        title: 'Memory to run it',
        status,
        summary: `About ${need} GB of ${formatMemory(have)}`,
        detail: `${needText} ${
          exact !== undefined
            ? `This computer has ${formatMemory(exact)} in total (read from the computer itself).`
            : `This computer reports ${formatMemory(have)}${have === 8 ? ' (browsers stop counting at 8 GB, so it may have more)' : ''}.`
        }`,
      })
    }
  }

  // 3. Speed, from the benchmark.
  if (gflops === null) {
    checks.push({ id: 'speed', title: 'Speed on this computer', status: 'unknown', summary: 'No compute figure', detail: 'The catalog has no figure for how much computing this model needs, so its speed can’t be estimated.' })
  } else if (!bench) {
    checks.push({ id: 'speed', title: 'Speed on this computer', status: 'unknown', summary: 'Run the speed test first', detail: `The model needs about ${gflops} billion operations per image. Run the speed test above to turn that into an estimated time on this computer.` })
  } else {
    const { cpuMs, gpuMs } = estimateMs(gflops, bench)
    const best = gpuMs === null ? cpuMs : Math.min(cpuMs, gpuMs)
    const status: CheckStatus = best <= ASSUMPTIONS.fastMs ? 'ok' : best <= ASSUMPTIONS.slowMs ? 'warn' : 'no'
    const where = gpuMs !== null && gpuMs <= cpuMs ? 'on the GPU' : 'on the CPU'
    checks.push({
      id: 'speed',
      title: 'Speed on this computer',
      status,
      summary: `About ${formatDuration(best)} per image ${where}`,
      detail: `The model needs about ${gflops} billion operations per image. ${measuredText(bench, gpuMs, cpuMs)}`,
    })
  }

  // 4. Fine-tuning it on this computer.
  const band = gflops === null ? null : sizeClass(gflops)
  const serverGpus = system?.gpus.status === 'ok' ? system.gpus.value : null
  if (!device) {
    checks.push({ id: 'training', title: 'Training on this computer', status: 'unknown', summary: 'Reading the computer…', detail: 'The computer hasn’t been read yet.' })
  } else if (serverGpus && serverGpus.length > 0 && band) {
    // The server can see the graphics card's memory, which a browser can't.
    const need = ASSUMPTIONS.trainingGpuGB[band]
    const totalGB = system?.memory.status === 'ok' ? system.memory.value.totalGB : 0
    const options = serverGpus.map((g) => ({
      gpu: g,
      gb: g.memoryGB ?? (g.sharedMemory ? Math.round(totalGB * ASSUMPTIONS.unifiedGpuShare * 10) / 10 : 0),
    }))
    const best = options.reduce((a, b) => (b.gb > a.gb ? b : a))
    const status: CheckStatus = best.gb >= need ? 'ok' : best.gb >= need / 2 ? 'warn' : 'no'
    const has = best.gpu.sharedMemory
      ? `${best.gpu.name} shares the computer’s ${totalGB} GB, and about ${best.gb} GB of that (${Math.round(ASSUMPTIONS.unifiedGpuShare * 100)}%) can be used by the GPU.`
      : `${best.gpu.name} has ${best.gb} GB.`
    checks.push({
      id: 'training',
      title: 'Training on this computer',
      status,
      summary: `${best.gpu.name}: ${best.gb} GB${best.gpu.sharedMemory ? ' usable' : ''} for about ${need} GB needed`,
      detail: `Fine-tuning a model this size usually needs about ${need} GB of GPU memory (it depends on batch size and image size). ${has} Read from the computer itself.`,
    })
  } else if (!hasGpu(device) && !(serverGpus && serverGpus.length > 0)) {
    checks.push({
      id: 'training',
      title: 'Training on this computer',
      status: band === 'small' || band === null ? 'warn' : 'no',
      summary: 'No GPU found',
      detail: `Training on the processor alone works for the smallest models but is very slow${band === 'small' || band === null ? '' : `, and isn’t practical for a model this size`}.${device.gpu.software ? ' The browser only offers a software renderer, not a real graphics card.' : ''}`,
    })
  } else if (band === 'small') {
    checks.push({
      id: 'training',
      title: 'Training on this computer',
      status: 'ok',
      summary: `GPU found: ${device.gpu.name ?? 'unnamed'}`,
      detail: `Fine-tuning a model this size usually needs about ${ASSUMPTIONS.trainingGpuGB.small} GB of GPU memory.`,
    })
  } else {
    const gb = band ? ASSUMPTIONS.trainingGpuGB[band] : null
    checks.push({
      id: 'training',
      title: 'Training on this computer',
      status: 'unknown',
      summary: `GPU found: ${device.gpu.name ?? 'unnamed'}`,
      detail: `${gb ? `Fine-tuning a model this size usually needs about ${gb} GB of GPU memory` : 'How much GPU memory fine-tuning needs isn’t known for this model'}, and a browser can’t read the graphics card’s memory, so this can’t be confirmed yet.`,
    })
  }

  // 5. The software the model runs on. Only the server can look.
  const python = system?.python
  const format = model.details.format
  if (!python) {
    checks.push({
      id: 'runtime',
      title: 'Runtime and drivers',
      status: 'unknown',
      summary: 'Needs the server to check',
      detail: `The model is a ${format} file. Whether the Python environment and the GPU driver it needs (CUDA or Metal) are installed can’t be seen from a browser. Read the detailed report above to check.`,
    })
  } else if (python.status === 'missing') {
    checks.push({ id: 'runtime', title: 'Runtime and drivers', status: 'no', summary: 'Python not found', detail: `The model is a ${format} file and needs Python to run. ${python.message}` })
  } else if (python.status === 'error') {
    checks.push({ id: 'runtime', title: 'Runtime and drivers', status: 'unknown', summary: 'Python could not be checked', detail: python.message })
  } else {
    const p = python.value
    const ultra = needsUltralytics(model)
    const gpuSeen = (serverGpus?.length ?? 0) > 0 || (device ? hasGpu(device) : false)
    const acceleration = p.torch?.cudaAvailable ? 'CUDA' : p.torch?.mpsAvailable ? 'the Apple GPU (MPS)' : null
    if (!p.torch) {
      checks.push({ id: 'runtime', title: 'Runtime and drivers', status: 'no', summary: 'PyTorch is not installed', detail: `Python ${p.version} is there (${p.command}), but PyTorch isn’t. ${ultra ? 'pip install ultralytics' : 'pip install torch torchvision'} brings it.` })
    } else if (ultra && !p.ultralytics) {
      checks.push({ id: 'runtime', title: 'Runtime and drivers', status: 'no', summary: 'Ultralytics is not installed', detail: `PyTorch ${p.torch.version} is there, but this YOLO model runs on Ultralytics. pip install ultralytics adds it.` })
    } else if (!ultra && !p.torchvision) {
      checks.push({ id: 'runtime', title: 'Runtime and drivers', status: 'no', summary: 'torchvision is not installed', detail: `PyTorch ${p.torch.version} is there, but this model comes from torchvision. pip install torchvision adds it.` })
    } else if (!acceleration && gpuSeen) {
      checks.push({
        id: 'runtime',
        title: 'Runtime and drivers',
        status: 'warn',
        summary: `PyTorch ${p.torch.version} can’t use the graphics card`,
        detail: 'This computer has a graphics card, but PyTorch here would run on the processor: it is probably a processor-only build, or the driver is missing. See the Set it up steps for this operating system.',
      })
    } else {
      checks.push({
        id: 'runtime',
        title: 'Runtime and drivers',
        status: 'ok',
        summary: `Python ${p.version}, PyTorch ${p.torch.version}${ultra ? `, Ultralytics ${p.ultralytics}` : `, torchvision ${p.torchvision}`}`,
        detail: `${acceleration ? `PyTorch can use ${acceleration}.` : 'PyTorch will run on the processor (no graphics card was found).'} Found in ${p.command}. Read from the computer itself.`,
      })
    }
  }

  const verdict = checks.some((c) => c.status === 'no') ? 'no' : checks.some((c) => c.status === 'warn') ? 'warn' : 'ok'
  return {
    checks,
    verdict,
    verdictLabel: verdict === 'no' ? 'Not compatible' : verdict === 'warn' ? 'Works with limits' : 'Looks compatible',
    unknownCount: checks.filter((c) => c.status === 'unknown').length,
  }
}
