import { useEffect, type ReactNode } from 'react'
import type { DisplayInfo, ExtraInfo, GpuDetails, PressureState, Reading } from '../../device/types'
import { useDeviceStore, useEffective } from '../../store/device'
import { btnPrimary, btnSecondary } from '../../styles'
import { CheckIcon, CloseIcon } from '../ui/icons'

// What is read, and what it would say, before the user has agreed.
const ITEMS = [
  { id: 'displays', label: 'Displays', what: 'Every screen and its size. The browser asks you separately for this one.' },
  { id: 'load', label: 'Processor load', what: 'How busy the processor is right now.' },
  { id: 'gpuDetails', label: 'Graphics card details', what: 'What WebGL and WebGPU say about it, and their limits.' },
  { id: 'capabilities', label: 'What this browser can do', what: 'WebGPU, WebAssembly SIMD and threads, and more: the things that decide how fast models can run in it.' },
  { id: 'storage', label: 'Storage', what: 'How much room the browser gives this app.' },
  { id: 'battery', label: 'Battery', what: 'The charge, and whether it is charging.' },
  { id: 'network', label: 'Network', what: 'The connection type and speed.' },
  { id: 'browserFacts', label: 'Browser and screen facts', what: 'JavaScript memory limit, colour depth, HDR, touch, language and time zone.' },
] as const

// The detailed report (the Python check) reads these from the computer itself, better than a browser can: the displays
// without a browser permission question, the real disks instead of the browser's storage quota, the battery with its
// time left, and how busy the processor is as a percentage. So once it has been read, the browser's versions are not
// asked for or shown; they are the fallback for when it can't run.
const REPLACED_BY_THE_REPORT = new Set<(typeof ITEMS)[number]['id']>(['displays', 'load', 'storage', 'battery'])

const PRESSURE_TEXT: Record<PressureState, string> = {
  nominal: 'Nominal: plenty of headroom',
  fair: 'Fair: busy, but fine',
  serious: 'Serious: heavy load, models may run slower',
  critical: 'Critical: the computer is likely slowing itself down',
}

// Extra details about the computer that a browser only shares once you say so: it asks first, and
// the answer is remembered. The browser then asks about the ones it protects (display details).
export function MoreDetails() {
  const allowed = useDeviceStore((s) => s.extrasAllowed)
  const extras = useDeviceStore((s) => s.extras)
  const reading = useDeviceStore((s) => s.readingExtras)
  const allow = useDeviceStore((s) => s.allowExtras)
  const refresh = useDeviceStore((s) => s.refreshExtras)
  const stop = useDeviceStore((s) => s.stopExtras)
  const { python } = useEffective()
  const items = python ? ITEMS.filter((item) => !REPLACED_BY_THE_REPORT.has(item.id)) : ITEMS

  // Agreed on an earlier visit: read them again now, without asking the browser anything new.
  useEffect(() => {
    if (allowed && !extras) void refresh(false)
    // Only when the agreement is there at the start (or given), not on every change to what was read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed])

  return (
    <div className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">More details</h3>
          <p className="text-xs text-muted">
            {allowed
              ? 'You allowed these to be read. Nothing leaves this computer.'
              : 'Your browser keeps these private until you agree.'}
          </p>
        </div>
        {allowed ? (
          <div className="flex gap-2">
            <button type="button" onClick={() => void refresh(false)} disabled={reading} aria-busy={reading} className={btnSecondary}>
              {reading ? 'Reading…' : 'Read again'}
            </button>
            <button type="button" onClick={stop} className={btnSecondary}>
              Stop
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => void allow()} className={btnPrimary}>
            Allow more details
          </button>
        )}
      </div>

      {allowed ? (
        <dl className="mt-3 divide-y divide-line rounded-md border border-line bg-field/40">
          {items.map((item) => (
            <Row key={item.id} label={item.label}>
              <Value id={item.id} extras={extras} onAsk={() => void refresh(true)} />
            </Row>
          ))}
        </dl>
      ) : (
        <>
          <p className="mt-3 text-sm text-muted">
            If you allow it, S.C.O.P.E. reads the items below on this page.{' '}
            {python
              ? 'The displays, battery, disk space and how busy the processor is are in the detailed report above, which reads them from the computer itself.'
              : 'For the display details your browser will ask you as well, and you can say no there.'}{' '}
            It all stays on this computer, and you can stop at any time.
          </p>
          <ul className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {items.map((item) => (
              <li key={item.id} className="text-sm">
                <span className="font-medium">{item.label}</span>
                <span className="block text-xs text-muted">{item.what}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-4 gap-y-1 px-3 py-2.5 sm:grid-cols-[11rem_minmax(0,1fr)]">
      <dt className="text-xs text-faint sm:pt-0.5">{label}</dt>
      <dd className="min-w-0 text-sm">{children}</dd>
    </div>
  )
}

export const muted = (text: string) => <span className="text-muted">{text}</span>

// What a reading says, or why there isn't one.
function Read<T>({ reading, onAsk, children }: { reading: Reading<T> | undefined; onAsk: () => void; children: (value: T) => ReactNode }) {
  if (!reading) return muted('Reading…')
  if (reading.status === 'ok') return <>{children(reading.value)}</>
  if (reading.status === 'unsupported') return muted('This browser doesn’t offer it')
  if (reading.status === 'error') return muted(`Couldn’t be read: ${reading.message}`)
  if (reading.state === 'denied') return muted('Blocked. Allow it in your browser’s site settings, then read again.')
  return (
    <span className="flex flex-wrap items-center gap-2">
      {muted('Needs your permission.')}
      <button type="button" onClick={onAsk} className="rounded-md border border-line bg-field px-2 py-0.5 text-xs hover:bg-line">
        Ask the browser
      </button>
    </span>
  )
}

function Value({ id, extras, onAsk }: { id: (typeof ITEMS)[number]['id']; extras: ExtraInfo | null; onAsk: () => void }) {
  switch (id) {
    case 'displays':
      return (
        <Read reading={extras?.displays} onAsk={onAsk}>
          {(screens) => (
            <ul className="flex flex-col gap-1">
              {screens.map((s, i) => (
                <li key={`${s.label}-${i}`}>
                  {displayText(s)}
                </li>
              ))}
            </ul>
          )}
        </Read>
      )
    case 'load':
      return <Read reading={extras?.load} onAsk={onAsk}>{(state) => PRESSURE_TEXT[state]}</Read>
    case 'gpuDetails':
      return <Read reading={extras?.gpuDetails} onAsk={onAsk}>{(d) => <GpuDetailsView details={d} />}</Read>
    case 'capabilities':
      return (
        <Read reading={extras?.capabilities} onAsk={onAsk}>
          {(list) => (
            <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
              {list.map((c) => (
                <li key={c.id} className="flex items-start gap-2">
                  <span className={`mt-0.5 shrink-0 ${c.available ? 'text-accent-soft' : 'text-faint'}`}>
                    {c.available ? <CheckIcon width={14} height={14} /> : <CloseIcon width={14} height={14} />}
                    <span className="sr-only">{c.available ? 'Available: ' : 'Not available: '}</span>
                  </span>
                  <span className="min-w-0">
                    {c.label}
                    {c.note && <span className="block text-xs text-muted">{c.note}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Read>
      )
    case 'storage':
      return (
        <Read reading={extras?.storage} onAsk={onAsk}>
          {(s) => (
            <>
              About {s.quotaGB} GB allowed for this app, {s.usedMB} MB used
              <span className="block text-xs text-muted">The browser’s own limit. It follows the free space on the disk but is not the free space.</span>
            </>
          )}
        </Read>
      )
    case 'battery':
      return <Read reading={extras?.battery} onAsk={onAsk}>{(b) => `${b.level}%, ${b.charging ? 'charging' : 'on battery'}`}</Read>
    case 'network':
      return (
        <Read reading={extras?.network} onAsk={onAsk}>
          {(n) =>
            [n.type ? n.type.toUpperCase() : 'Unknown type', n.downlinkMbps !== undefined && `${n.downlinkMbps} Mbps`, n.rttMs !== undefined && `${n.rttMs} ms round trip`, n.saveData && 'data saver on']
              .filter(Boolean)
              .join(' · ')
          }
        </Read>
      )
    case 'browserFacts':
      return (
        <Read reading={extras?.browserFacts} onAsk={onAsk}>
          {(f) =>
            [
              f.jsHeapLimitGB !== undefined && `JavaScript may use up to ${f.jsHeapLimitGB} GB`,
              `${f.colorDepth}-bit colour${f.hdr ? ', HDR' : ''}`,
              f.touchPoints > 0 ? `touch (${f.touchPoints} points)` : 'no touch',
              f.languages.slice(0, 3).join(', '),
              f.timezone,
            ]
              .filter(Boolean)
              .join(' · ')
          }
        </Read>
      )
  }
}

function displayText(s: DisplayInfo): string {
  return [`${s.label}: ${s.width} × ${s.height}, ${s.scale}× scale`, s.primary && 'main', s.internal && 'built-in'].filter(Boolean).join(' · ')
}

function GpuDetailsView({ details }: { details: GpuDetails }) {
  const w = details.webgl
  const g = details.webgpu
  return (
    <div className="flex flex-col gap-2">
      {w && (
        <p>
          <span className="text-muted">WebGL:</span> {[w.vendor, w.renderer].filter(Boolean).join(' · ') || 'no name'}
          {w.maxTextureSize ? ` · textures up to ${w.maxTextureSize} px` : ''}
          {w.version && <span className="block text-xs text-muted">{w.version}</span>}
        </p>
      )}
      {g && (
        <div>
          <p>
            <span className="text-muted">WebGPU limits:</span>{' '}
            {[
              g.maxBufferSizeGB !== undefined && `buffers up to ${g.maxBufferSizeGB} GB`,
              g.maxStorageBufferBindingSizeGB !== undefined && `storage bindings up to ${g.maxStorageBufferBindingSizeGB} GB`,
              g.maxComputeInvocationsPerWorkgroup !== undefined && `${g.maxComputeInvocationsPerWorkgroup} invocations per workgroup`,
              g.maxTextureDimension2D !== undefined && `textures up to ${g.maxTextureDimension2D} px`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {g.features.length > 0 && (
            <ul aria-label="WebGPU features" className="mt-1 flex flex-wrap gap-1.5">
              {g.features.map((f) => (
                <li key={f} className="rounded border border-line bg-field px-1.5 py-0.5 text-xs text-muted">
                  {f}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
