import { gpuGflops } from '../benchmark/webgpu'
import { parseDiagnostics, parseDiagnosticsPlan, type Diagnostics } from '@scope/shared/diagnostics'
import type {
  BatteryInfo,
  BenchmarkResult,
  BenchmarkStep,
  BrowserFacts,
  Capability,
  DeviceInfo,
  DiagnosticsPart,
  DiagnosticsPlan,
  DiagnosticsReport,
  DisplayInfo,
  ExtraInfo,
  GpuDetails,
  NetworkInfo,
  PressureState,
  Reading,
  ServerReading,
  StorageInfo,
  SystemInfo,
  SystemPlan,
} from './types'

// Browser features that aren't in TypeScript's DOM types yet, or whose types here don't match what
// browsers really do. Only what is used below.
interface UserAgentData {
  platform: string
  brands: { brand: string; version: string }[]
  getHighEntropyValues: (hints: string[]) => Promise<Record<string, string>>
}
interface GpuAdapterLike {
  info?: { vendor?: string; architecture?: string; device?: string; description?: string }
  isFallbackAdapter?: boolean
  features?: Iterable<string>
  limits?: Record<string, number>
}
interface ScreenLike {
  label?: string
  width: number
  height: number
  devicePixelRatio?: number
  isPrimary?: boolean
  isInternal?: boolean
}
// (`gpu` is left out of Navigator so the small shape below is the one that applies.)
export type NavigatorLike = Omit<Navigator, 'gpu'> & {
  deviceMemory?: number
  userAgentData?: UserAgentData
  gpu?: { requestAdapter: () => Promise<GpuAdapterLike | null> }
  getBattery?: () => Promise<{ level: number; charging: boolean }>
  connection?: { effectiveType?: string; downlink?: number; rtt?: number; saveData?: boolean }
  ml?: unknown
}
export type WindowLike = Window & {
  getScreenDetails?: () => Promise<{ screens: ScreenLike[] }>
  PressureObserver?: new (callback: (records: { state: string }[]) => void) => {
    observe: (source: 'cpu', options?: { sampleInterval: number }) => Promise<void>
    disconnect: () => void
  }
  crossOriginIsolated?: boolean
}

const SOFTWARE_RENDERER = /swiftshader|llvmpipe|software|basic render|softpipe/i
const MAX_BENCHMARK_THREADS = 16
const CPU_TEST_MS = 600
const GB = 1024 ** 3

// Reads everything the Device page shows about the computer, from the browser.
//
// Four kinds of methods:
//  - `read…` methods that need nothing: the basics (`readBasics`).
//  - `read…` methods for extra details, which the page only calls after the user has agreed
//    (`readExtras`). Some of them are ones the browser protects and asks about itself
//    (`readDisplays`); each says why it has no value (`unsupported`, `needs-permission`, `error`).
//  - `readServerSystem` and `readServerPlan`, which ask the S.C.O.P.E. server on this computer for what
//    a browser can never see (NEEDS_THE_SERVER in ./types); the page calls them after the user agrees too.
//  - `runSpeedTest`, which measures instead of asks.
//
// The constructor takes the navigator, window and fetch so a test can pretend to be another computer.
export class DeviceInspector {
  private adapter: Promise<GpuAdapterLike | null> | null = null

  constructor(
    private readonly nav: NavigatorLike = navigator as unknown as NavigatorLike,
    private readonly win: WindowLike = window as WindowLike,
    private readonly fetcher: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  // ---- 1. The basics: nothing to ask ------------------------------------------------------

  async readBasics(): Promise<DeviceInfo> {
    const { os, architecture, browser } = await this.readSystem()
    const gpu = await this.readGraphics()
    return {
      os,
      architecture,
      cpuThreads: this.nav.hardwareConcurrency || undefined,
      memoryGB: this.nav.deviceMemory,
      gpu,
      browser,
      screen: `${screen.width} × ${screen.height} (${this.win.devicePixelRatio}× scale)`,
      detectedAt: new Date().toISOString(),
    }
  }

  // The operating system, its architecture and the browser: from the modern user-agent data where
  // the browser has it, else from the user-agent text.
  async readSystem(): Promise<{ os: string; architecture?: string; browser: string }> {
    const fromText = DeviceInspector.parseUserAgent(this.nav.userAgent)
    let { os, browser } = fromText
    let architecture: string | undefined

    const data = this.nav.userAgentData
    if (data) {
      const high = await data
        .getHighEntropyValues(['platformVersion', 'architecture', 'bitness'])
        .catch(() => ({}) as Record<string, string>)
      const version = high.platformVersion
      if (data.platform === 'Windows' && version) os = Number.parseInt(version, 10) >= 13 ? 'Windows 11' : 'Windows 10'
      else if (data.platform === 'macOS' && version) os = `macOS ${version.replace(/(\.0)+$/, '')}`
      else if (data.platform) os = data.platform
      const brand = data.brands.find((b) => b.brand !== 'Chromium' && !/not.?a.?brand/i.test(b.brand))
      if (brand) browser = `${brand.brand} ${brand.version}`
      if (high.architecture) {
        const name = high.architecture === 'arm' ? 'ARM' : high.architecture === 'x86' ? 'x86' : high.architecture
        architecture = `${name}${high.bitness ? ` ${high.bitness}-bit` : ''}`
      }
    }
    return { os, architecture, browser }
  }

  // The graphics card: the name from WebGL's renderer text, and whether WebGPU offers a real adapter.
  async readGraphics(): Promise<DeviceInfo['gpu']> {
    const renderer = this.webglRenderer()
    const adapter = await this.gpuAdapter()
    const info = adapter?.info
    const description = adapter
      ? info?.description || [info?.vendor, info?.architecture, info?.device].filter(Boolean).join(' ') || undefined
      : undefined
    const fallback = adapter?.isFallbackAdapter === true
    // With a WebGPU adapter, it says whether it is a software fallback; without one, the WebGL renderer's name does.
    const software = adapter ? fallback : renderer ? SOFTWARE_RENDERER.test(renderer) : false
    return {
      name: renderer ? DeviceInspector.cleanGpuName(renderer) : description,
      webgl: renderer,
      webgpu: description,
      hasWebGPU: adapter !== null && !fallback,
      software,
    }
  }

  // ---- 2. Extra details: read only after the user agrees ----------------------------------

  // Reads every extra detail. With `askForDisplays` the browser's own permission prompt may appear
  // for the display details; without it they are read only if it was allowed before.
  async readExtras({ askForDisplays }: { askForDisplays: boolean }): Promise<ExtraInfo> {
    const [displays, storage, battery, load, gpuDetails, capabilities] = await Promise.all([
      this.readDisplays(askForDisplays),
      this.readStorage(),
      this.readBattery(),
      this.readProcessorLoad(),
      this.readGpuDetails(),
      this.readCapabilities(),
    ])
    return {
      readAt: new Date().toISOString(),
      displays,
      storage,
      battery,
      network: this.readNetwork(),
      load,
      gpuDetails,
      capabilities,
      browserFacts: this.readBrowserFacts(),
    }
  }

  // Every screen and its size. The browser protects this ("window management"), so it asks the user
  // the first time; `ask: false` reads it only when that was already allowed.
  async readDisplays(ask: boolean): Promise<Reading<DisplayInfo[]>> {
    if (typeof this.win.getScreenDetails !== 'function') return { status: 'unsupported' }
    const state = await this.displaysPermission()
    if (state === 'denied') return { status: 'needs-permission', state: 'denied' }
    if (state === 'prompt' && !ask) return { status: 'needs-permission', state: 'prompt' }
    return this.attempt(async () => {
      try {
        const details = await this.win.getScreenDetails!()
        return {
          status: 'ok' as const,
          value: details.screens.map((s, i) => ({
            label: s.label || `Display ${i + 1}`,
            width: s.width,
            height: s.height,
            scale: s.devicePixelRatio ?? 1,
            primary: s.isPrimary === true,
            internal: s.isInternal,
          })),
        }
      } catch (e) {
        if (e instanceof DOMException && e.name === 'NotAllowedError') return { status: 'needs-permission' as const, state: 'denied' as const }
        throw e
      }
    })
  }

  // Whether the browser has been told yes or no about display details already, or will ask.
  async displaysPermission(): Promise<'granted' | 'prompt' | 'denied'> {
    for (const name of ['window-management', 'window-placement']) {
      try {
        const status = await this.nav.permissions.query({ name: name as PermissionName })
        return status.state
      } catch {
        // This name isn't known to the browser; try the older one.
      }
    }
    return 'prompt'
  }

  // The room the browser gives this site to store things. It follows the free space on the disk but
  // is not the same as it, so it is a hint, not the free space.
  async readStorage(): Promise<Reading<StorageInfo>> {
    if (!this.nav.storage?.estimate) return { status: 'unsupported' }
    return this.attempt(async () => {
      const { usage = 0, quota = 0 } = await this.nav.storage.estimate()
      return { status: 'ok' as const, value: { usedMB: Math.round(usage / 1024 ** 2), quotaGB: Math.round((quota / GB) * 10) / 10 } }
    })
  }

  // Battery level and whether it is charging (a laptop on battery often runs slower).
  async readBattery(): Promise<Reading<BatteryInfo>> {
    if (typeof this.nav.getBattery !== 'function') return { status: 'unsupported' }
    return this.attempt(async () => {
      const battery = await this.nav.getBattery!()
      return { status: 'ok' as const, value: { level: Math.round(battery.level * 100), charging: battery.charging } }
    })
  }

  // The connection the browser reports (matters for downloading models).
  readNetwork(): Reading<NetworkInfo> {
    const c = this.nav.connection
    if (!c) return { status: 'unsupported' }
    return { status: 'ok', value: { type: c.effectiveType, downlinkMbps: c.downlink, rttMs: c.rtt, saveData: c.saveData } }
  }

  // How busy the processor is right now, from the Compute Pressure API. Gives up after a few seconds.
  async readProcessorLoad(): Promise<Reading<PressureState>> {
    const Observer = this.win.PressureObserver
    if (!Observer) return { status: 'unsupported' }
    return this.attempt(
      () =>
        new Promise<Reading<PressureState>>((resolve, reject) => {
          const observer = new Observer((records) => {
            const state = records.at(-1)?.state as PressureState | undefined
            observer.disconnect()
            clearTimeout(timer)
            if (state) resolve({ status: 'ok', value: state })
            else reject(new Error('The browser gave no reading.'))
          })
          const timer = setTimeout(() => {
            observer.disconnect()
            reject(new Error('The browser gave no reading.'))
          }, 3000)
          observer.observe('cpu', { sampleInterval: 1000 }).catch((e: unknown) => {
            clearTimeout(timer)
            reject(e instanceof Error ? e : new Error('The browser would not share this.'))
          })
        }),
    )
  }

  // More about the graphics card: what WebGL and WebGPU say about it and their limits.
  async readGpuDetails(): Promise<Reading<GpuDetails>> {
    const details: GpuDetails = {}
    const webgl = this.webglDetails()
    if (webgl) details.webgl = webgl
    const adapter = await this.gpuAdapter()
    if (adapter) {
      const l = adapter.limits ?? {}
      details.webgpu = {
        features: [...(adapter.features ?? [])].sort(),
        maxBufferSizeGB: l.maxBufferSize === undefined ? undefined : Math.round((l.maxBufferSize / GB) * 10) / 10,
        maxStorageBufferBindingSizeGB: l.maxStorageBufferBindingSize === undefined ? undefined : Math.round((l.maxStorageBufferBindingSize / GB) * 10) / 10,
        maxComputeInvocationsPerWorkgroup: l.maxComputeInvocationsPerWorkgroup,
        maxTextureDimension2D: l.maxTextureDimension2D,
      }
    }
    return details.webgl || details.webgpu ? { status: 'ok', value: details } : { status: 'unsupported' }
  }

  // What this browser can do that matters for running models in it.
  async readCapabilities(): Promise<Reading<Capability[]>> {
    return this.attempt(async () => {
      const adapter = await this.gpuAdapter()
      const features = new Set(adapter?.features ?? [])
      const isolated = this.win.crossOriginIsolated === true && typeof SharedArrayBuffer !== 'undefined'
      const list: Capability[] = [
        { id: 'webgpu', label: 'WebGPU', available: adapter !== null && adapter.isFallbackAdapter !== true, note: 'runs models on the graphics card' },
        { id: 'f16', label: 'Half-precision shaders', available: features.has('shader-f16'), note: 'faster, smaller GPU maths' },
        { id: 'webgl2', label: 'WebGL 2', available: this.hasWebgl2() },
        { id: 'simd', label: 'WebAssembly SIMD', available: DeviceInspector.supportsWasmSimd(), note: 'faster processor maths' },
        { id: 'threads', label: 'WebAssembly threads', available: isolated, note: isolated ? undefined : 'needs the page to be served with cross-origin isolation headers' },
        { id: 'webnn', label: 'WebNN', available: 'ml' in this.nav, note: 'the browser’s own neural-network API' },
      ]
      return { status: 'ok' as const, value: list }
    })
  }

  // A few facts about the browser and the screen.
  readBrowserFacts(): Reading<BrowserFacts> {
    const memory = (performance as Performance & { memory?: { jsHeapSizeLimit: number } }).memory
    return {
      status: 'ok',
      value: {
        jsHeapLimitGB: memory ? Math.round((memory.jsHeapSizeLimit / GB) * 10) / 10 : undefined,
        colorDepth: screen.colorDepth,
        hdr: this.win.matchMedia('(dynamic-range: high)').matches,
        touchPoints: this.nav.maxTouchPoints,
        languages: [...this.nav.languages],
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    }
  }

  // ---- 3. What only the S.C.O.P.E. server can read ---------------------------------------------
  //
  // The processor model, the exact memory, graphics cards and their drivers, free disk space and the
  // Python / PyTorch install are out of a browser's reach. The server on this computer reads them
  // (server/src/SystemInspector.ts); these two calls ask it. Like the extras, the page only calls
  // `readServerSystem` after the user has agreed.

  // What reading would do, without doing it: the commands the server would run.
  readServerPlan(): Promise<ServerReading<SystemPlan>> {
    return this.getJson<SystemPlan>('/api/system/plan')
  }

  // Reads the system now. The server keeps an answer for a few seconds; `refresh` asks for a new one.
  readServerSystem(refresh = false): Promise<ServerReading<SystemInfo>> {
    return this.getJson<SystemInfo>(refresh ? '/api/system?refresh=1' : '/api/system')
  }

  // ---- 3b. The detailed report: the computer_diagnostics Python module, through the server ---------
  //
  // Load, disks, graphics, displays, installed packages and tools, and how fast OpenCV runs here. It comes in two
  // parts so the page has something to show quickly: the quick sections, then the slow ones (they import PyTorch
  // or run many programs). The page only reads either after the user has agreed, and never asks for cameras or
  // private details (the server would not pass them on).

  // What a report would run, per section, without running it.
  readDiagnosticsPlan(): Promise<ServerReading<DiagnosticsPlan>> {
    return this.checked(this.getJson<DiagnosticsPlan>('/api/diagnostics/plan'), parseDiagnosticsPlan)
  }

  // One part of the report, each section checked. The server keeps an answer for a few seconds; `refresh` asks for a new one.
  readDiagnostics(part: DiagnosticsPart, refresh = false): Promise<ServerReading<Diagnostics>> {
    return this.checked(this.getJson<DiagnosticsReport>(`/api/diagnostics?part=${part}${refresh ? '&refresh=1' : ''}`), parseDiagnostics)
  }

  // Times a small YOLO model on the processor and the graphics card, through the server (Ultralytics, the software
  // S.C.O.P.E. runs models with). It takes several seconds. Only the user asking for a speed test calls this.
  readModelSpeed(): Promise<ServerReading<Diagnostics>> {
    return this.checked(this.getJson<DiagnosticsReport>('/api/diagnostics/speed', 120_000), parseDiagnostics)
  }

  // An answer that came, run through a check. A check that fails is an error, not a crash.
  private async checked<A, B>(reading: Promise<ServerReading<A>>, check: (value: A) => B): Promise<ServerReading<B>> {
    const result = await reading
    if (result.status !== 'ok') return result
    try {
      return { status: 'ok', value: check(result.value) }
    } catch {
      return { status: 'error', message: 'The server answered in a shape this page doesn’t understand.' }
    }
  }

  private async getJson<T>(url: string, timeoutMs = 60_000): Promise<ServerReading<T>> {
    try {
      const response = await this.fetcher(url, { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) })
      // A page served without the server (a static host, or the app's own fallback page) answers with HTML.
      if (!(response.headers.get('content-type') ?? '').includes('application/json')) {
        return { status: 'unavailable', message: 'The S.C.O.P.E. server isn’t running behind this page.' }
      }
      const body = (await response.json()) as T & { error?: string }
      if (!response.ok) return { status: 'error', message: body.error ?? `The server answered ${response.status}.` }
      return { status: 'ok', value: body }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'TimeoutError') return { status: 'error', message: 'The server took too long to answer.' }
      return { status: 'unavailable', message: 'The S.C.O.P.E. server couldn’t be reached.' }
    }
  }

  // ---- 4. Measuring: the speed test --------------------------------------------------------

  // Multiplies matrices on one processor thread, on all of them, and on the graphics card, and
  // reports billions of operations per second for each. Needs no permission; takes a few seconds.
  async runSpeedTest(onStep: (step: BenchmarkStep) => void = () => {}): Promise<BenchmarkResult> {
    const threads = Math.max(1, Math.min(this.nav.hardwareConcurrency || 1, MAX_BENCHMARK_THREADS))
    onStep('cpu-single')
    const cpuSingle = await this.cpuGflops(1)
    onStep('cpu-multi')
    const cpuMulti = threads === 1 ? cpuSingle : await this.cpuGflops(threads)
    onStep('gpu')
    const gpu = await gpuGflops().catch(() => null)
    return { ranAt: new Date().toISOString(), cpuSingle, cpuMulti, threads, gpu }
  }

  // Runs the matrix test on this many worker threads at once and adds their results.
  private cpuGflops(threads: number): Promise<number> {
    return Promise.all(
      Array.from(
        { length: threads },
        () =>
          new Promise<number>((resolve, reject) => {
            const worker = new Worker(new URL('../benchmark/cpu.worker.ts', import.meta.url), { type: 'module' })
            worker.onmessage = (e: MessageEvent<{ gflops: number }>) => {
              worker.terminate()
              resolve(e.data.gflops)
            }
            worker.onerror = (e) => {
              worker.terminate()
              reject(new Error(e.message || 'The speed test worker failed'))
            }
            worker.postMessage({ ms: CPU_TEST_MS })
          }),
      ),
    ).then((all) => all.reduce((sum, v) => sum + v, 0))
  }

  // ---- helpers -------------------------------------------------------------------------------

  // "ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)" -> "Apple M2 Pro".
  static cleanGpuName(renderer: string): string {
    const inner = renderer.match(/^ANGLE \((.*)\)$/)?.[1]
    if (!inner) return renderer
    const parts = inner.split(', ')
    const name = (parts.length > 1 ? parts[1] : parts[0])
      .replace(/^ANGLE Metal Renderer:\s*/, '')
      .replace(/\s*\(0x[0-9a-f]+\)/gi, '')
      .replace(/\s+(Direct3D\d*|OpenGL).*$/i, '')
    return name.trim() || renderer
  }

  // Which family of operating system this is, for choosing what to show: macOS, Windows, or Linux
  // (which here includes Android and ChromeOS); null when it isn't clear (or on an iPhone or iPad).
  static osFamily(nav: NavigatorLike): 'macos' | 'windows' | 'linux' | null {
    const platform = nav.userAgentData?.platform ?? ''
    const ua = nav.userAgent ?? ''
    if (/iPhone|iPad|iPod/.test(ua)) return null
    if (/windows/i.test(platform) || (!platform && /Windows NT/.test(ua))) return 'windows'
    if (/mac/i.test(platform) || (!platform && /Mac OS X|Macintosh/.test(ua))) return 'macos'
    if (/linux|android|chrome ?os|cros/i.test(platform) || (!platform && /Android|Linux|CrOS/.test(ua))) return 'linux'
    return null
  }

  static parseUserAgent(ua: string): { os: string; browser: string } {
    const os = /Windows NT/.test(ua)
      ? 'Windows'
      : /Mac OS X/.test(ua)
        ? `macOS ${(ua.match(/Mac OS X ([\d_]+)/)?.[1] ?? '').replace(/_/g, '.')}`.trim()
        : /Android/.test(ua)
          ? 'Android'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'Unknown'
    const browser =
      ua.match(/(Firefox|Edg|OPR)\/([\d.]+)/)?.slice(1, 3).join(' ').replace('Edg ', 'Edge ').replace('OPR ', 'Opera ') ??
      (/Chrome\/([\d.]+)/.test(ua)
        ? `Chrome ${ua.match(/Chrome\/(\d+)/)?.[1]}`
        : /Version\/([\d.]+).*Safari/.test(ua)
          ? `Safari ${ua.match(/Version\/([\d.]+)/)?.[1]}`
          : 'Unknown browser')
    return { os, browser }
  }

  // A tiny WebAssembly module that only compiles where SIMD is supported.
  static supportsWasmSimd(): boolean {
    try {
      return WebAssembly.validate(
        new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]),
      )
    } catch {
      return false
    }
  }

  // The WebGPU adapter, asked for once and remembered.
  private gpuAdapter(): Promise<GpuAdapterLike | null> {
    this.adapter ??= (async () => {
      try {
        return (await this.nav.gpu?.requestAdapter()) ?? null
      } catch {
        return null
      }
    })()
    return this.adapter
  }

  private webglContext(kind: 'webgl' | 'webgl2'): WebGLRenderingContext | null {
    try {
      return document.createElement('canvas').getContext(kind) as WebGLRenderingContext | null
    } catch {
      return null
    }
  }

  private hasWebgl2(): boolean {
    return this.webglContext('webgl2') !== null
  }

  private webglRenderer(): string | undefined {
    const gl = this.webglContext('webgl')
    if (!gl) return undefined
    try {
      const ext = gl.getExtension('WEBGL_debug_renderer_info')
      const value = gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)
      return typeof value === 'string' && value ? value : undefined
    } catch {
      return undefined
    }
  }

  private webglDetails(): GpuDetails['webgl'] | undefined {
    const gl = this.webglContext('webgl')
    if (!gl) return undefined
    try {
      const ext = gl.getExtension('WEBGL_debug_renderer_info')
      const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined)
      return {
        vendor: text(gl.getParameter(ext ? ext.UNMASKED_VENDOR_WEBGL : gl.VENDOR)),
        renderer: text(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
        version: text(gl.getParameter(gl.VERSION)),
        maxTextureSize: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || undefined,
      }
    } catch {
      return undefined
    }
  }

  // Turns a thrown error into a reading, so one failing detail never stops the others.
  private async attempt<T>(read: () => Promise<Reading<T>>): Promise<Reading<T>> {
    try {
      return await read()
    } catch (e) {
      return { status: 'error', message: e instanceof Error ? e.message : 'It could not be read.' }
    }
  }
}
