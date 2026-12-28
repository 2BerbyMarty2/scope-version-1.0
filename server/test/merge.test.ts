import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { describe, it } from 'node:test'
import { DiagnosticsRunner } from '../src/DiagnosticsRunner.ts'
import type { SystemInfo } from '../src/types.ts'
import { parseDiagnostics } from '../../client/src/device/diagnostics.ts'
import type { Diagnostics } from '../../client/src/device/diagnostics.ts'
import { benchmarkFromModelSpeed, combineDiagnostics, mainGpu, mergeDevice, mergeSystem, systemFromDiagnostics } from '../../client/src/device/merge.ts'
import type { DeviceInfo } from '../../client/src/device/types.ts'

// How the Device page decides which reading of the computer wins: Python's, else the server's, else the browser's.
// Run with: node --test server/test/*.test.ts   (from the repository root)

const ok = (value: unknown) => ({ status: 'ok' as const, value, elapsed_ms: 1 })
const sectionsOf = (sections: Record<string, unknown>): Diagnostics => parseDiagnostics({ schema_version: 1, timestamp: '2026-09-20T12:00:00', platform: 'darwin', options: {} as never, sections: sections as never, sections_with_errors: [], elapsed_ms: 1 })

const SYSTEM = { os: 'Darwin', os_name: 'macOS 26.4.1', os_release: '25.4.0', os_version: 'x', architecture: 'arm64', processor: 'Apple M3', platform: 'p', python_version: '3.13.6', python_implementation: 'CPython', python_executable: '~/scope/.venv/bin/python', current_directory: '~', boot_time: null }
const CPU = { model: 'Apple M3', architecture: 'arm64', physical_cores: 8, logical_cores: 8, usage_percent: 10, per_core_usage: [10], frequency: null, load_average: null }
const MEMORY = { ram: { total_bytes: 1, total_gb: 16, available_bytes: 1, available_gb: 3.2, used_bytes: 1, used_gb: 12.8, free_bytes: 1, free_gb: 0.1, usage_percent: 80 }, swap: { total_gb: 0, used_gb: 0, free_gb: 0, usage_percent: 0 } }
const GPU = {
  gpus: [{ name: 'Apple M3', vendor: 'apple', source: 'system_profiler', cores: 10, shared_memory: true, metal: 'Metal 4' }],
  cuda: { available: false, version: null, devices: [] },
  mps: { available: true },
  metal: { available: true, version: 'Metal 4' },
  opencl: { available: false },
  pytorch: { installed: true, version: '2.12.0' },
}
const PYTORCH = { installed: true, version: '2.12.0', cuda_available: false, mps: { built: true, available: true } }
const PACKAGES = { torch: { installed: true, version: '2.12.0' }, torchvision: { installed: true, version: '0.27.0' }, ultralytics: { installed: true, version: '8.4.56' }, pandas: { installed: false } }
const STORAGE = { partitions: [], paths: [{ path: '~/scope/models', total_gb: 460, used_gb: 436, free_gb: 24, usage_percent: 94.8 }] }
// The value of a reading, or undefined when it has none.
const val = <T>(probe: { status: string; value?: T } | undefined): T | undefined => (probe?.status === 'ok' ? probe.value : undefined)
const fullReport = () => sectionsOf({ system: ok(SYSTEM), cpu: ok(CPU), memory: ok(MEMORY), gpu: ok(GPU), pytorch: ok(PYTORCH), python_packages: ok(PACKAGES), storage: ok(STORAGE) })

// What the server's own reader (SystemInspector) says, for the same computer but with different numbers, so it is clear which won.
const SERVER: SystemInfo = {
  readAt: '2026-09-20T11:00:00', platform: 'darwin', osName: 'macOS server', arch: 'arm64',
  cpu: { status: 'ok', value: { model: 'Server CPU', logicalCores: 4 } },
  memory: { status: 'ok', value: { totalGB: 8, availableGB: 2 } },
  disk: { status: 'ok', value: { path: '/models', totalGB: 100, freeGB: 50 } },
  gpus: { status: 'ok', value: [{ name: 'Server GPU', vendor: 'nvidia', memoryGB: 12 }] },
  python: { status: 'ok', value: { command: 'python3', version: '3.9', torch: { version: '1', cudaAvailable: true, mpsAvailable: false, devices: [] } } },
  commands: ['sysctl'],
}

const BROWSER: DeviceInfo = { os: 'macOS', architecture: 'ARM 64-bit', cpuThreads: 8, memoryGB: 8, gpu: { name: 'Browser GPU', webgl: 'x', hasWebGPU: true, software: false }, browser: 'Chrome', screen: '1 × 1', detectedAt: 'now' }

describe('the Python report, in the server’s shapes', () => {
  const python = systemFromDiagnostics(fullReport())!

  it('gives the processor, memory, graphics cards and the operating system', () => {
    assert.deepEqual(python.cpu, { status: 'ok', value: { model: 'Apple M3', logicalCores: 8, physicalCores: 8 } })
    assert.deepEqual(python.memory, { status: 'ok', value: { totalGB: 16, availableGB: 3.2 } })
    assert.deepEqual(python.gpus, { status: 'ok', value: [{ name: 'Apple M3', vendor: 'apple', sharedMemory: true, metal: 'Metal 4', cores: 10 }] })
    assert.deepEqual([python.osName, python.arch, python.platform], ['macOS 26.4.1', 'arm64', 'darwin'])
  })

  it('gives the disk that holds the models folder', () => {
    assert.deepEqual(python.disk, { status: 'ok', value: { path: '~/scope/models', totalGB: 460, freeGB: 24 } })
  })

  it('gives Python, PyTorch, torchvision and Ultralytics with their versions', () => {
    assert.deepEqual(python.python, {
      status: 'ok',
      value: { command: '~/scope/.venv/bin/python', version: '3.13.6', torch: { version: '2.12.0', cudaAvailable: false, mpsAvailable: true, devices: [] }, torchvision: '0.27.0', ultralytics: '8.4.56' },
    })
  })

  it('says PyTorch is not there by leaving it out, and Ultralytics too when it is not installed', () => {
    const bare = systemFromDiagnostics(sectionsOf({ system: ok(SYSTEM), pytorch: ok({ installed: false }), python_packages: ok({ torchvision: { installed: false }, ultralytics: { installed: false } }) }))!
    assert.deepEqual(bare.python, { status: 'ok', value: { command: '~/scope/.venv/bin/python', version: '3.13.6' } })
  })

  it('reports a PyTorch that is installed but will not start as an error, with why', () => {
    const broken = systemFromDiagnostics(sectionsOf({ system: ok(SYSTEM), pytorch: ok({ installed: true, importable: false, error: 'OSError: no libtorch' }) }))!
    assert.deepEqual(broken.python, { status: 'error', message: 'PyTorch is installed but fails to start: OSError: no libtorch.' })
  })

  it('has no opinion about what has not been read yet (the slow part may still be coming)', () => {
    const quick = systemFromDiagnostics(sectionsOf({ system: ok(SYSTEM), cpu: ok(CPU), memory: ok(MEMORY) }))!
    assert.equal(quick.gpus, undefined)
    assert.equal(quick.python, undefined)
    assert.equal(quick.disk, undefined)
  })

  it('does not take a processor with no name for an answer', () => {
    const nameless = systemFromDiagnostics(sectionsOf({ cpu: ok({ ...CPU, model: null }) }))!
    assert.equal(nameless.cpu?.status, 'missing')
  })

  it('carries why a section could not be read', () => {
    const p = systemFromDiagnostics(sectionsOf({ memory: { status: 'missing', message: 'psutil is not installed', elapsed_ms: 1 }, gpu: { status: 'error', message: 'OSError: boom', elapsed_ms: 1 } }))!
    assert.deepEqual(p.memory, { status: 'missing', message: 'psutil is not installed' })
    assert.deepEqual(p.gpus, { status: 'error', message: 'OSError: boom' })
  })

  it('names the platform the way Node does', () => {
    for (const [os, node] of [['Windows', 'win32'], ['Linux', 'linux'], ['Darwin', 'darwin']]) {
      assert.equal(systemFromDiagnostics(sectionsOf({ system: ok({ ...SYSTEM, os }) }))!.platform, node)
    }
  })

  it('falls back to the operating system and its release when there is no friendly name', () => {
    assert.equal(systemFromDiagnostics(sectionsOf({ system: ok({ ...SYSTEM, os_name: null }) }))!.osName, 'Darwin 25.4.0')
  })

  it('has nothing to say without a report', () => {
    assert.equal(systemFromDiagnostics(null), null)
  })
})

describe('which reading wins', () => {
  const python = systemFromDiagnostics(fullReport())

  it('takes Python’s figures over the server’s, and says so', () => {
    const { system, sources } = mergeSystem(python, SERVER)
    assert.equal(val(system?.cpu)?.model, 'Apple M3')
    assert.equal(val(system?.memory)?.totalGB, 16)
    assert.equal(val(system?.gpus)?.[0].name, 'Apple M3')
    assert.equal(val(system?.python)?.ultralytics, '8.4.56')
    assert.deepEqual(sources, { os: 'python', cpu: 'python', memory: 'python', disk: 'python', gpus: 'python', python: 'python' })
  })

  it('falls back to the server for what Python did not give', () => {
    const quickOnly = systemFromDiagnostics(sectionsOf({ system: ok(SYSTEM), cpu: ok(CPU), memory: ok(MEMORY) }))
    const { system, sources } = mergeSystem(quickOnly, SERVER)
    assert.equal(val(system?.cpu)?.model, 'Apple M3') // Python's
    assert.equal(val(system?.gpus)?.[0].name, 'Server GPU') // the slow part hasn't arrived
    assert.equal(val(system?.disk)?.path, '/models')
    assert.deepEqual([sources.cpu, sources.gpus, sources.disk], ['python', 'server', 'server'])
  })

  it('does not let an empty list of graphics cards from Python beat a full one from the server', () => {
    const noCards = systemFromDiagnostics(sectionsOf({ gpu: ok({ ...GPU, gpus: [] }) }))
    assert.equal(val(mergeSystem(noCards, SERVER).system?.gpus)?.length, 1)
    // but when the server has nothing either, "none found" stands
    const bare = mergeSystem(noCards, null).system
    assert.deepEqual(bare?.gpus, { status: 'ok', value: [] })
  })

  it('uses the server’s when Python says the section is missing or failed', () => {
    const p = systemFromDiagnostics(sectionsOf({ memory: { status: 'missing', message: 'psutil is not installed', elapsed_ms: 1 }, cpu: ok(CPU) }))
    assert.equal(val(mergeSystem(p, SERVER).system?.memory)?.totalGB, 8)
  })

  it('keeps Python’s reason when nothing else has a value', () => {
    const p = systemFromDiagnostics(sectionsOf({ memory: { status: 'missing', message: 'psutil is not installed', elapsed_ms: 1 } }))
    assert.deepEqual(mergeSystem(p, null).system?.memory, { status: 'missing', message: 'psutil is not installed' })
  })

  it('says "not read yet" for what nobody has read', () => {
    const p = systemFromDiagnostics(sectionsOf({ cpu: ok(CPU) }))
    assert.deepEqual(mergeSystem(p, null).system?.disk, { status: 'missing', message: 'Not read yet.' })
  })

  it('is the server’s own reading when there is no Python report, and nothing when there is neither', () => {
    const { system, sources } = mergeSystem(null, SERVER)
    assert.equal(system?.osName, 'macOS server')
    assert.deepEqual(sources, { os: 'server', cpu: 'server', memory: 'server', disk: 'server', gpus: 'server', python: 'server' })
    assert.deepEqual(mergeSystem(null, null), { system: null, sources: {} })
  })

  it('prefers the server’s when PyTorch is installed but broken under Python', () => {
    const broken = systemFromDiagnostics(sectionsOf({ system: ok(SYSTEM), pytorch: ok({ installed: true, importable: false, error: 'x' }) }))
    assert.equal(val(mergeSystem(broken, SERVER).system?.python)?.command, 'python3')
  })
})

describe('the browser’s device, with the computer’s own figures put over it', () => {
  const { system, sources } = mergeSystem(systemFromDiagnostics(fullReport()), null)

  it('replaces what the browser rounds or cannot see, and keeps what only the browser knows', () => {
    const device = mergeDevice(BROWSER, system, sources)!
    assert.deepEqual([device.os, device.architecture, device.cpuThreads, device.memoryGB], ['macOS 26.4.1', 'arm64', 8, 16]) // 16, not the browser's 8
    assert.deepEqual([device.cpuModel, device.cpuCores], ['Apple M3', 8])
    assert.equal(device.gpu.name, 'Apple M3')
    assert.equal(device.gpu.hasWebGPU, true) // the browser's own knowledge stays
    assert.deepEqual([device.browser, device.screen], ['Chrome', '1 × 1'])
    assert.deepEqual(device.sources, { os: 'python', cpu: 'python', memory: 'python', gpu: 'python' })
  })

  it('counts a real graphics card as real even where the browser only had a software renderer', () => {
    const software = { ...BROWSER, gpu: { ...BROWSER.gpu, software: true, hasWebGPU: false } }
    assert.equal(mergeDevice(software, system, sources)!.gpu.software, false)
  })

  it('is the browser’s device when the system has not been read, and nothing without a browser device', () => {
    assert.deepEqual(mergeDevice(BROWSER, null, {}), BROWSER)
    assert.equal(mergeDevice(null, system, sources), null)
  })

  it('leaves a figure alone when the system could not give it', () => {
    const p = systemFromDiagnostics(sectionsOf({ memory: { status: 'missing', message: 'psutil is not installed', elapsed_ms: 1 }, cpu: ok({ ...CPU, model: null }) }))
    const merged = mergeSystem(p, null)
    const device = mergeDevice(BROWSER, merged.system, merged.sources)!
    assert.equal(device.memoryGB, 8) // the browser's
    assert.equal(device.cpuModel, undefined)
    assert.equal(device.sources?.memory, undefined)
  })

  it('picks the card that would do the work: discrete over integrated, then more memory', () => {
    const intel = { name: 'Intel UHD', vendor: 'intel' as const }
    const nvidia = { name: 'RTX 3060', vendor: 'nvidia' as const, memoryGB: 12 }
    const amd = { name: 'RX 6800', vendor: 'amd' as const, memoryGB: 16 }
    assert.equal(mainGpu([intel, nvidia])?.name, 'RTX 3060')
    assert.equal(mainGpu([intel, amd])?.name, 'RX 6800')
    assert.equal(mainGpu([{ name: 'A', vendor: 'nvidia', memoryGB: 8 }, { name: 'B', vendor: 'nvidia', memoryGB: 24 }])?.name, 'B')
    assert.equal(mainGpu([]), undefined)
  })
})

describe('the speed test that times a real model', () => {
  const speed = (devices: unknown[], gflops: number | null = 6.6) => sectionsOf({ inference_benchmark: ok({ model: 'yolo11n', image_size: 640, model_gflops: gflops, torch_threads: 7, devices }) }).sections.inference_benchmark
  const value = (devices: unknown[], gflops: number | null = 6.6) => {
    const s = speed(devices, gflops)
    assert.equal(s?.status, 'ok')
    return (s as { value: Parameters<typeof benchmarkFromModelSpeed>[0] }).value
  }
  const CPU_RUN = { device: 'cpu', name: 'Processor', median_ms: 47.4, effective_gflops: 139.5 }
  const MPS_RUN = { device: 'mps', name: 'Apple GPU', median_ms: 13.9, effective_gflops: 475.9 }

  it('turns the timing into a speed-test result: the model’s own arithmetic per second, on the processor and the graphics card', () => {
    assert.deepEqual(benchmarkFromModelSpeed(value([CPU_RUN, MPS_RUN]), 'then'), {
      ranAt: 'then', cpuSingle: 139.5, cpuMulti: 139.5, threads: 7, gpu: 475.9, source: 'model',
      model: { name: 'YOLO11n', gflops: 6.6, cpuMs: 47.4, gpuMs: 13.9, gpuName: 'Apple GPU' },
    })
  })

  it('has no graphics result when there is no graphics card, or the card failed', () => {
    assert.equal(benchmarkFromModelSpeed(value([CPU_RUN]), 't')?.gpu, null)
    assert.equal(benchmarkFromModelSpeed(value([CPU_RUN, { device: 'mps', name: 'Apple GPU', error: 'RuntimeError: boom' }]), 't')?.gpu, null)
  })

  it('gives nothing when the timing cannot be scaled to other models', () => {
    assert.equal(benchmarkFromModelSpeed(value([{ ...CPU_RUN, effective_gflops: null }], null), 't'), null)
    assert.equal(benchmarkFromModelSpeed(value([MPS_RUN]), 't'), null) // the processor wasn't timed
  })
})

describe('the two parts of a report as one', () => {
  it('joins the quick and slow sections, and copes with either being missing', () => {
    const quick = sectionsOf({ cpu: ok(CPU) })
    const slow = sectionsOf({ gpu: ok(GPU) })
    assert.deepEqual(Object.keys(combineDiagnostics([quick, slow])!.sections), ['cpu', 'gpu'])
    assert.deepEqual(Object.keys(combineDiagnostics([quick, null])!.sections), ['cpu'])
    assert.equal(combineDiagnostics([null, undefined]), null)
  })
})

// The same, on this computer's real report: whatever the Python module prints, the page can turn into a system.
const root = new URL('../..', import.meta.url).pathname.replace(/\/$/, '')
const python = `${root}/.venv/bin/python`

describe('the real report', { skip: existsSync(python) ? false : 'there is no .venv Python' }, () => {
  const report = DiagnosticsRunner.parseReport(JSON.parse(execFileSync(python, ['-m', 'computer_diagnostics', '--only', 'system,cpu,memory,gpu,storage,python_packages,pytorch', '--disk-of', `${root}/models`], { cwd: root, encoding: 'utf8', timeout: 60_000 })))
  const merged = mergeSystem(systemFromDiagnostics(parseDiagnostics(report)), null)

  it('becomes a system the compatibility checks can use', () => {
    const s = merged.system!
    assert.equal(s.cpu.status, 'ok')
    assert.equal(s.memory.status, 'ok')
    assert.equal(s.memory.status === 'ok' && s.memory.value.totalGB > 0, true)
    assert.equal(s.python.status, 'ok')
    assert.equal(s.gpus.status, 'ok')
    assert.equal(s.disk.status, 'ok') // the models folder's disk was asked for
    assert.ok(s.osName.length > 0)
  })

  it('finds this computer’s own processor name, not just "arm"', () => {
    const s = merged.system!
    assert.ok(s.cpu.status === 'ok' && s.cpu.value.model.length > 3 && !/^(arm|arm64|x86_64)$/i.test(s.cpu.value.model))
  })

  it('gives a free-space figure for the models folder that is not larger than the disk', () => {
    const s = merged.system!
    assert.ok(s.disk.status === 'ok' && s.disk.value.freeGB > 0 && s.disk.value.freeGB <= s.disk.value.totalGB)
  })
})
