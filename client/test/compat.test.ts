import { describe, expect, test } from 'vitest'
import type { Model } from '@scope/shared/types'
import { ASSUMPTIONS, checkCompatibility, estimateMs, modelGflops, parseSizeMB, sizeClass } from '../src/data/compat'
import type { BenchmarkResult, DeviceInfo, SystemInfo } from '../src/device/types'

const model = (over: Partial<Model> = {}): Model => ({
  schemaVersion: 1,
  order: 1,
  id: 'yolo11n',
  name: 'YOLO11n',
  type: 'detection',
  description: '',
  size: '5.4 MB',
  kind: 'standard',
  family: 'YOLO11',
  support: { status: 'supported', reason: 'Yes.' },
  details: { summary: '', architecture: '', parameters: '', inputSize: '', format: '.pt', classes: '', license: '', source: 'Ultralytics' },
  benchmarks: [{ label: 'GFLOPS', value: '6.5' }],
  status: 'downloaded',
  hasFolder: true,
  ...(over as object),
} as Model)

const device: DeviceInfo = {
  os: 'macOS',
  memoryGB: 8,
  gpu: { name: 'Apple M3', hasWebGPU: true, software: false },
  browser: 'Chrome',
  screen: '1x1',
  detectedAt: '',
}

const bench: BenchmarkResult = { ranAt: '', cpuSingle: 1, cpuMulti: 5, threads: 8, gpu: 100 }

const check = (report: ReturnType<typeof checkCompatibility>, id: string) => report.checks.find((c) => c.id === id)!

describe('figures', () => {
  test('sizes are read in any unit', () => {
    expect(parseSizeMB('512 KB')).toBe(0.5)
    expect(parseSizeMB('5.4 MB')).toBe(5.4)
    expect(parseSizeMB('2 GB')).toBe(2048)
    expect(parseSizeMB('unknown')).toBeNull()
  })

  test('a trained model without a compute figure uses its base model’s', () => {
    const base = model()
    const trained = model({ id: 'mine', basedOn: 'yolo11n', benchmarks: undefined })
    expect(modelGflops(trained, [base, trained])).toBe(6.5)
    expect(modelGflops(model({ benchmarks: undefined }), [base])).toBeNull()
  })

  test('size classes change at their limits', () => {
    expect(sizeClass(ASSUMPTIONS.smallGflops - 1)).toBe('small')
    expect(sizeClass(ASSUMPTIONS.smallGflops)).toBe('medium')
    expect(sizeClass(ASSUMPTIONS.mediumGflops)).toBe('large')
  })

  test('the guessed factors apply to the browser test, not to a timed model', () => {
    expect(estimateMs(100, bench).cpuMs).toBe((100 / (5 * ASSUMPTIONS.cpuSpeedFactor)) * 1000)
    expect(estimateMs(100, { ...bench, source: 'model' })).toEqual({ cpuMs: 20000, gpuMs: 1000 })
    expect(estimateMs(100, { ...bench, gpu: null }).gpuMs).toBeNull()
  })
})

describe('checkCompatibility', () => {
  test('unknown checks are counted and do not fail a model', () => {
    const report = checkCompatibility(model(), [], null, null)
    expect(report.verdict).toBe('ok')
    expect(report.unknownCount).toBe(4)
  })

  test('an unsupported model is not compatible, whatever the computer', () => {
    const report = checkCompatibility(model({ support: { status: 'unsupported', reason: 'No.' } }), [], device, bench)
    expect(report.verdict).toBe('no')
    expect(check(report, 'support').detail).toBe('No.')
  })

  test('the exact memory from the computer beats the browser’s figure', () => {
    const system = { memory: { status: 'ok', value: { totalGB: 0.5 } }, gpus: { status: 'missing', message: '' }, python: { status: 'missing', message: '' } } as unknown as SystemInfo
    const report = checkCompatibility(model(), [], device, bench, system)
    expect(check(report, 'memory').status).toBe('no')
    expect(check(report, 'runtime').status).toBe('no')
  })

  test('the GPU’s own memory decides the training check', () => {
    const system = (memoryGB: number) => ({
      memory: { status: 'ok', value: { totalGB: 32 } },
      gpus: { status: 'ok', value: [{ name: 'Card', memoryGB }] },
      python: { status: 'error', message: '' },
    }) as unknown as SystemInfo
    const need = ASSUMPTIONS.trainingGpuGB.small
    const status = (gb: number) => check(checkCompatibility(model(), [], device, bench, system(gb)), 'training').status
    expect(status(need)).toBe('ok')
    expect(status(need / 2)).toBe('warn')
    expect(status(1)).toBe('no')
  })
})
