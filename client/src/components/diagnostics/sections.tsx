import type { ReactNode } from 'react'
import type { DiagnosticsSectionName, DiagnosticsValues } from '@scope/shared/diagnostics'
import { Bar, Chips, Fact, Facts, Muted, gigabytes, milliseconds, shortVersion } from './parts'

// What each section of the detailed report looks like once it has been read. One function per section; each gets
// the section's checked value (see shared/src/diagnostics.ts) and returns what to show inside its card.

type Renderers = { [K in DiagnosticsSectionName]: (value: DiagnosticsValues[K]) => ReactNode }

// Cards that need the room of two columns.
export const WIDE: ReadonlySet<DiagnosticsSectionName> = new Set(['gpu', 'storage', 'python_packages', 'development_tools', 'image_processing_benchmark'])

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return plural(minutes, 'minute')
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

const VENDORS: Record<string, string> = { apple: 'Apple', nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel' }

// A package or tool that isn't installed, or is installed but won't start, in words.
function unusable(v: { installed: boolean; importable?: boolean; error?: string }): ReactNode | null {
  if (!v.installed) return <Muted>Not installed</Muted>
  if (v.importable === false) return <span className="text-danger-soft">Installed, but it fails to start{v.error ? `: ${v.error}` : ''}</span>
  return null
}

function acceleration(cudaAvailable: boolean | undefined, mpsAvailable: boolean | undefined, devices: string[] = []): string {
  if (cudaAvailable) return `CUDA${devices.length > 0 ? ` (${devices.join(', ')})` : ''}`
  if (mpsAvailable) return 'Apple GPU (MPS)'
  return 'the processor only'
}

export const RENDERERS: Renderers = {
  system: (v) => (
    <Facts>
      <Fact label="Version">
        {v.os_name ?? `${v.os} ${v.os_release}`} · {v.architecture}
      </Fact>
      <Fact label="Python">
        {v.python_implementation} {v.python_version}
      </Fact>
      {v.boot_time && <Fact label="Started">{new Date(v.boot_time).toLocaleString()}</Fact>}
      <Fact label="Python runs from">
        <span className="font-mono text-xs">{v.python_executable}</span>
      </Fact>
    </Facts>
  ),

  cpu: (v) => (
    <Facts>
      <Fact label="Model">{v.model ?? <Muted>Not reported by this system</Muted>}</Fact>
      <Fact label="Cores">
        {v.physical_cores ? `${plural(v.physical_cores, 'core')}, ` : ''}
        {v.logical_cores ? plural(v.logical_cores, 'thread') : <Muted>thread count not reported</Muted>}
        {v.frequency?.max_mhz ? ` · up to ${(v.frequency.max_mhz / 1000).toFixed(1)} GHz` : ''}
      </Fact>
      <Fact label="Busy now">
        {v.usage_percent == null ? <Muted>Not measured</Muted> : <Bar percent={v.usage_percent} label="Processor busy" text={`${Math.round(v.usage_percent)}%`} />}
      </Fact>
      {v.load_average && v.load_average.length === 3 && (
        <Fact label="Load">
          {v.load_average.map((n) => n.toFixed(2)).join(' · ')} <Muted>(1, 5 and 15 minutes)</Muted>
        </Fact>
      )}
      {v.errors && Object.keys(v.errors).length > 0 && <Fact label="Not read">{Object.keys(v.errors).join(', ')}</Fact>}
    </Facts>
  ),

  cpu_features: (v) => {
    const has = Object.entries(v.simd).filter(([, on]) => on === true).map(([name]) => name)
    const unknown = Object.values(v.simd).filter((on) => on === null).length
    return (
      <div className="flex flex-col gap-2 text-sm">
        {has.length > 0 ? <Chips items={has} /> : <Muted>{unknown > 0 ? 'Not known on this computer.' : 'None of the checked instruction sets (SSE, AVX, NEON).'}</Muted>}
        {has.length > 0 && unknown > 0 && <Muted>{plural(unknown, 'other set')} not known here.</Muted>}
      </div>
    )
  },

  memory: (v) => (
    <Facts>
      <Fact label="Memory">
        <Bar percent={v.ram.usage_percent} label="Memory used" text={`${Math.round(v.ram.usage_percent)}% used`} />
        <span className="text-xs text-muted">
          {gigabytes(v.ram.used_gb)} GB used of {gigabytes(v.ram.total_gb)} GB · {gigabytes(v.ram.available_gb)} GB available
        </span>
      </Fact>
      {v.swap.total_gb > 0 && (
        <Fact label="Swap">
          <Bar percent={v.swap.usage_percent} label="Swap used" text={`${Math.round(v.swap.usage_percent)}% used`} />
          <span className="text-xs text-muted">
            {gigabytes(v.swap.used_gb)} GB of {gigabytes(v.swap.total_gb)} GB{v.swap.usage_percent >= 75 ? '. Heavy use means memory is short and things slow down.' : ''}
          </span>
        </Fact>
      )}
    </Facts>
  ),

  gpu: (v) => (
    <div className="flex flex-col gap-3 text-sm">
      {v.gpus.length === 0 ? (
        <Muted>No graphics card found.</Muted>
      ) : (
        <ul className="flex flex-col gap-2">
          {v.gpus.map((g) => {
            const details = [
              g.vendor && VENDORS[g.vendor],
              g.cores ? `${g.cores} GPU cores` : null,
              g.memory_gb !== undefined ? `${gigabytes(g.memory_gb)} GB memory` : g.shared_memory ? 'shares the computer’s memory' : null,
              g.metal ?? null,
              g.driver ? `driver ${g.driver}` : null,
              g.cuda_driver_version ? `CUDA up to ${g.cuda_driver_version}` : null,
            ].filter(Boolean)
            return (
              <li key={`${g.name}-${g.source}`}>
                {g.name}
                {details.length > 0 && <span className="block text-xs text-muted">{details.join(' · ')}</span>}
              </li>
            )
          })}
        </ul>
      )}
      <p className="text-xs text-muted">
        PyTorch can use: {acceleration(v.cuda.available, v.mps.available, v.cuda.devices.map((d) => d.name))}
        {v.pytorch.installed ? '' : ' (PyTorch isn’t installed)'}
      </p>
      {v.warnings && v.warnings.length > 0 && <p className="text-xs text-warn">{v.warnings.join(' · ')}</p>}
    </div>
  ),

  storage: (v) => (
    <div className="flex flex-col gap-3 text-sm">
      {v.partitions.length === 0 ? (
        <Muted>No disks found.</Muted>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {v.partitions.map((p) => (
            <li key={p.mountpoint}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="break-all font-mono text-xs">{p.mountpoint}</span>
                <span className="text-xs text-muted">
                  {gigabytes(p.free_gb)} GB free of {gigabytes(p.total_gb)} GB · {p.filesystem}
                </span>
              </div>
              <Bar percent={p.usage_percent} label={`Disk ${p.mountpoint} used`} text={`${Math.round(p.usage_percent)}% used`} />
            </li>
          ))}
        </ul>
      )}
      {v.error && <p className="text-xs text-warn">Partly read: {v.error}</p>}
    </div>
  ),

  network: (v) => {
    const all = Object.entries(v.interfaces)
    // The ones in use with an IPv4 address: what a person would call "my network". Loopback, tunnels and the
    // operating system's own helper interfaces mostly have none of that, so they are counted, not listed.
    const inUse = (name: string, i: (typeof all)[number][1]) => i.status === true && !/^lo\d*$/.test(name)
    const listed = all.filter(([name, i]) => inUse(name, i) && i.address_families.includes('AF_INET'))
    const others = all.length - listed.length
    return (
      <div className="flex flex-col gap-2 text-sm">
        {listed.length === 0 ? (
          <Muted>No connected network with an address.</Muted>
        ) : (
          <ul className="flex flex-col gap-1">
            {listed.map(([name, i]) => (
              <li key={name}>
                <span className="font-mono text-xs">{name}</span>
                <span className="text-xs text-muted">
                  {i.speed_mbps ? ` · ${i.speed_mbps} Mbps` : ''} · {i.address_families.map((f) => f.replace('AF_', '')).join(', ')}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted">{others > 0 ? `${plural(others, 'other interface')} (loopback, tunnels or not connected) not listed. ` : ''}Addresses aren’t shown.</p>
      </div>
    )
  },

  battery: (v) =>
    !v.present ? (
      <Muted>No battery: this computer runs on mains power.</Muted>
    ) : (
      <Facts>
        <Fact label="Charge">
          {v.percentage == null ? <Muted>Not reported</Muted> : <Bar percent={v.percentage} label="Battery charge" text={`${Math.round(v.percentage)}%`} charge />}
        </Fact>
        <Fact label="State">
          {v.charging ? 'Charging' : 'On battery'}
          {!v.charging && v.seconds_remaining ? ` · about ${duration(v.seconds_remaining)} left` : ''}
        </Fact>
      </Facts>
    ),

  sensors: (v) => {
    const temps = Object.entries(v.temperatures).flatMap(([group, entries]) => entries.map((e) => `${e.label || group}: ${Math.round(e.current_c)} °C`))
    const fans = Object.entries(v.fans).flatMap(([group, entries]) => entries.map((e) => `${e.label || group}: ${e.rpm} rpm`))
    if (!v.supported.temperatures && !v.supported.fans) return <Muted>This operating system doesn’t share temperatures or fan speeds.</Muted>
    if (temps.length + fans.length === 0) return <Muted>No sensors reported anything.</Muted>
    return <Chips items={[...temps, ...fans]} />
  },

  display: (v) =>
    v.displays.length === 0 ? (
      <Muted>No display found.</Muted>
    ) : (
      <ul className="flex flex-col gap-2 text-sm">
        {v.displays.map((d, i) => (
          <li key={`${d.name}-${i}`}>
            {d.name ?? 'Display'}
            <span className="block text-xs text-muted">
              {[
                d.resolution,
                d.native_resolution && d.native_resolution !== d.resolution ? `${d.native_resolution} pixels` : null,
                d.refresh_hz ? `${d.refresh_hz} Hz` : null,
                d.main ? 'main display' : null,
                d.built_in ? 'built in' : null,
                d.retina ? 'Retina' : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </li>
        ))}
      </ul>
    ),

  python_packages: (v) => {
    const entries = Object.entries(v)
    const installed = entries.filter(([, p]) => p.installed)
    const absent = entries.filter(([, p]) => !p.installed).map(([name]) => name)
    return (
      <div className="flex flex-col gap-2 text-sm">
        <Chips items={installed.map(([name, p]) => `${p.distribution ?? name} ${p.version ?? ''}`.trim())} />
        {absent.length > 0 && <p className="text-xs text-muted">Not installed: {absent.join(', ')}</p>}
        <p className="text-xs text-faint">Read from each package’s own information, without starting any of them.</p>
      </div>
    )
  },

  development_tools: (v) => {
    const entries = Object.entries(v)
    const installed = entries.filter(([, t]) => t.installed)
    const absent = entries.filter(([, t]) => !t.installed).map(([name]) => name)
    return (
      <div className="flex flex-col gap-2 text-sm">
        <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
          {installed.map(([name, t]) => (
            <li key={name} className="min-w-0">
              <span className="font-mono text-xs">{name}</span>
              <span className="text-xs text-muted"> · {t.version ? shortVersion(t.version.replace(new RegExp(`^${name}\\s+`, 'i'), '')) : 'version not reported'}</span>
            </li>
          ))}
        </ul>
        {absent.length > 0 && <p className="text-xs text-muted">Not installed: {absent.join(', ')}</p>}
      </div>
    )
  },

  filesystem: (v) => (
    <Facts>
      {Object.entries(v).map(([name, f]) => (
        <Fact key={name} label={name === 'current_directory' ? 'Working folder' : name === 'home' ? 'Home folder' : 'Root folder'}>
          {f.readable && f.writable ? 'Can read and write' : f.readable ? 'Read only' : 'No access'}
          <span className="block break-all font-mono text-xs text-muted">{f.path}</span>
        </Fact>
      ))}
    </Facts>
  ),

  environment: (v) => {
    const proxies = [v.http_proxy && `http: ${v.http_proxy}`, v.https_proxy && `https: ${v.https_proxy}`].filter(Boolean)
    return (
      <Facts>
        <Fact label="Shell">{v.shell ?? <Muted>Not set</Muted>}</Fact>
        <Fact label="Python environment">
          {v.virtual_environment ? <span className="break-all font-mono text-xs">{v.virtual_environment}</span> : v.conda_environment ? `conda: ${v.conda_environment}` : <Muted>None active</Muted>}
        </Fact>
        <Fact label="Proxy">{proxies.length > 0 ? proxies.join(' · ') : <Muted>None. (Passwords are never shown.)</Muted>}</Fact>
      </Facts>
    )
  },

  opencv: (v) =>
    unusable(v) ?? (
      <p className="text-sm">
        OpenCV {v.version}
        <span className="block text-xs text-muted">
          {[v.threads ? `${plural(v.threads, 'thread')}` : null, v.optimized ? 'optimised code on' : null, v.opencl ? 'OpenCL available' : null].filter(Boolean).join(' · ')}
        </span>
      </p>
    ),

  pytorch: (v) =>
    unusable(v) ?? (
      <p className="text-sm">
        PyTorch {v.version}
        <span className="block text-xs text-muted">Can use {acceleration(v.cuda_available, v.mps?.available)}</span>
      </p>
    ),

  inference_benchmark: (v) => (
    <ul className="flex flex-col gap-1 text-sm">
      {v.devices.map((d) => (
        <li key={d.device} className="flex items-baseline justify-between gap-3">
          <span className="text-xs text-muted">{d.name}</span>
          <span className="tabular-nums">{d.error ? <span className="text-danger-soft">{d.error}</span> : d.median_ms !== undefined ? milliseconds(d.median_ms / 1000) : 'not timed'}</span>
        </li>
      ))}
    </ul>
  ),

  image_processing_benchmark: (v) => (
    <div className="flex flex-col gap-2 text-sm">
      <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
        {Object.entries(v.results).map(([name, step]) => (
          <li key={name} className="flex items-baseline justify-between gap-3">
            <span className="text-xs text-muted">{name.replace(/_/g, ' ')}</span>
            <span className="tabular-nums">{milliseconds(step.median_seconds)}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-faint">
        OpenCV on a {v.resolution[0]} × {v.resolution[1]} picture, the middle of {v.iterations} runs, on {plural(v.threads, 'thread')}. Shorter is faster. A rough guide: it times
        OpenCV itself, not S.C.O.P.E.’s own steps.
      </p>
    </div>
  ),
}
