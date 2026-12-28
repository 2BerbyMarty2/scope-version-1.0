import { useMemo } from 'react'
import { create } from 'zustand'
import { useSettings } from './settings'
import { persist } from 'zustand/middleware'
import { DeviceInspector } from '../device/DeviceInspector'
import type { Diagnostics } from '@scope/shared/diagnostics'
import { computeEffective, speedFromReading } from '../device/merge'
import type { BenchmarkResult, BenchmarkStep, DeviceInfo, DiagnosticsPart, DiagnosticsPlan, ExtraInfo, ServerReading, SystemInfo, SystemPlan } from '../device/types'

// One inspector for the page. It reads the computer; this store keeps what it found.
const inspector = new DeviceInspector()
// The plan is asked for once however many components ask (React runs an effect twice in development).
let planRequest: Promise<void> | null = null
let diagnosticsPlanRequest: Promise<void> | null = null

interface DeviceState {
  // Read from the browser each visit (it is quick), so it isn't saved.
  device: DeviceInfo | null
  // The last speed test is saved, so the compatibility report still has speed figures after a reload.
  benchmark: BenchmarkResult | null
  running: BenchmarkStep | null
  error: string | null
  // Why the speed test that times a real model wasn't used (Ultralytics isn't installed, ...), when the browser's was run instead.
  speedNote: string | null

  // Whether the user has agreed to the extra details being read. Saved, so they are only asked once;
  // the extra details themselves are read again each visit and not saved.
  extrasAllowed: boolean
  extras: ExtraInfo | null
  readingExtras: boolean

  // What only the server can read (processor model, exact memory, GPUs and drivers, disk space, Python).
  // Same idea as the extras: the user agrees once (saved), and the values are read again each visit.
  systemAllowed: boolean
  // What reading would run; fetched up front so the user can see it before agreeing.
  plan: ServerReading<SystemPlan> | null
  system: ServerReading<SystemInfo> | null
  readingSystem: boolean

  // The detailed report (the computer_diagnostics Python module, through the server). Its own agreement, since it
  // runs other programs than the system details do. Read in two parts, the quick sections first.
  diagnosticsAllowed: boolean
  diagnosticsPlan: ServerReading<DiagnosticsPlan> | null
  diagnostics: { [P in DiagnosticsPart]: ServerReading<Diagnostics> | null }
  // The part being read now, or null.
  readingDiagnostics: DiagnosticsPart | null

  detect: () => Promise<void>
  runBenchmark: () => Promise<void>
  // The user agrees: read the extras now, letting the browser ask its own permission questions.
  allowExtras: () => Promise<void>
  // Read the extras again (or, on a later visit, for the first time), without asking the browser
  // anything it hasn't been told yes to.
  refreshExtras: (askForDisplays?: boolean) => Promise<void>
  // The user takes their agreement back: forget the extras.
  stopExtras: () => void

  loadPlan: () => Promise<void>
  allowSystem: () => Promise<void>
  refreshSystem: (force?: boolean) => Promise<void>
  stopSystem: () => void

  loadDiagnosticsPlan: () => Promise<void>
  allowDiagnostics: () => Promise<void>
  refreshDiagnostics: (force?: boolean) => Promise<void>
  stopDiagnostics: () => void
}

export const useDeviceStore = create<DeviceState>()(
  persist(
    (set, get) => ({
      device: null,
      benchmark: null,
      running: null,
      error: null,
      speedNote: null,
      extrasAllowed: false,
      extras: null,
      readingExtras: false,
      systemAllowed: false,
      plan: null,
      system: null,
      readingSystem: false,
      diagnosticsAllowed: false,
      diagnosticsPlan: null,
      diagnostics: { quick: null, slow: null },
      readingDiagnostics: null,

      detect: async () => {
        set({ device: await inspector.readBasics() })
      },
      // The speed test. When the Python check can run, it times a real model through Ultralytics (what S.C.O.P.E. runs
      // models with); if it can't (no Ultralytics, ...) or there is no server, the browser's own test runs instead.
      runBenchmark: async () => {
        if (get().running) return
        const model = !useSettings.getState().browserOnly && get().diagnosticsPlan?.status === 'ok'
        set({ running: model ? 'model' : 'cpu-single', error: null, speedNote: null })
        try {
          if (model) {
            const answer = speedFromReading(await inspector.readModelSpeed())
            if ('result' in answer) {
              set({ benchmark: answer.result, running: null })
              return
            }
            set({ speedNote: answer.note, running: 'cpu-single' })
          }
          const benchmark = await inspector.runSpeedTest((running) => set({ running }))
          set({ benchmark, running: null })
        } catch (e) {
          set({ running: null, error: e instanceof Error ? e.message : 'The speed test could not run.' })
        }
      },
      // Once the Python report is there it gives the displays, so the browser isn't asked to (its permission question is skipped).
      allowExtras: async () => {
        set({ extrasAllowed: true })
        await get().refreshExtras(get().diagnostics.quick?.status !== 'ok')
      },
      refreshExtras: async (askForDisplays = false) => {
        if (get().readingExtras) return
        set({ readingExtras: true })
        try {
          set({ extras: await inspector.readExtras({ askForDisplays }) })
        } finally {
          set({ readingExtras: false })
        }
      },
      stopExtras: () => set({ extrasAllowed: false, extras: null }),

      loadPlan: () => {
        if (get().plan?.status === 'ok') return Promise.resolve()
        if (planRequest) return planRequest
        const request: Promise<void> = inspector.readServerPlan().then((plan) => {
          set({ plan })
          planRequest = null
        })
        planRequest = request
        return request
      },
      allowSystem: async () => {
        set({ systemAllowed: true })
        await get().refreshSystem(true)
      },
      refreshSystem: async (force = false) => {
        if (get().readingSystem) return
        set({ readingSystem: true })
        try {
          set({ system: await inspector.readServerSystem(force) })
        } finally {
          set({ readingSystem: false })
        }
      },
      stopSystem: () => set({ systemAllowed: false, system: null }),

      loadDiagnosticsPlan: () => {
        if (get().diagnosticsPlan?.status === 'ok') return Promise.resolve()
        if (diagnosticsPlanRequest) return diagnosticsPlanRequest
        const request: Promise<void> = inspector.readDiagnosticsPlan().then((diagnosticsPlan) => {
          set({ diagnosticsPlan })
          diagnosticsPlanRequest = null
        })
        diagnosticsPlanRequest = request
        return request
      },
      allowDiagnostics: async () => {
        set({ diagnosticsAllowed: true })
        await get().refreshDiagnostics(true)
      },
      // The quick part first, so there is something to show, then the slow one. If the server can't be reached the
      // slow part isn't tried.
      refreshDiagnostics: async (force = false) => {
        if (get().readingDiagnostics) return
        try {
          for (const part of ['quick', 'slow'] as const) {
            set({ readingDiagnostics: part })
            const reading = await inspector.readDiagnostics(part, force)
            // Stopped while this was being read: the answer is not wanted, and must not fill the page in again.
            if (!get().diagnosticsAllowed) break
            set((s) => ({ diagnostics: { ...s.diagnostics, [part]: reading } }))
            if (reading.status === 'unavailable') break
          }
        } finally {
          set({ readingDiagnostics: null })
        }
      },
      // Taking the agreement back also forgets what was read (a read under way checks for this before it fills anything in).
      stopDiagnostics: () => set({ diagnosticsAllowed: false, diagnostics: { quick: null, slow: null } }),
    }),
    {
      name: 'scope-device',
      version: 1,
      partialize: (s) => ({ benchmark: s.benchmark, extrasAllowed: s.extrasAllowed, systemAllowed: s.systemAllowed, diagnosticsAllowed: s.diagnosticsAllowed }),
    },
  ),
)

// What the Device page shows and checks: the browser's device and the server's reading, with the Python report's
// figures put over them wherever it has them (see device/merge.ts). Use this, not the raw `device` and `system`.
export function useEffective() {
  const device = useDeviceStore((s) => s.device)
  const server = useDeviceStore((s) => s.system)
  const quick = useDeviceStore((s) => s.diagnostics.quick)
  const slow = useDeviceStore((s) => s.diagnostics.slow)
  return useMemo(() => computeEffective(device, server?.status === 'ok' ? server.value : null, quick, slow), [device, server, quick, slow])
}
