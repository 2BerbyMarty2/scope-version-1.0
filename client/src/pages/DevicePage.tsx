import { useEffect, useMemo, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { VERDICT_STYLES } from '../components/device/CheckStatusIcon'
import { DeviceReport } from '../components/device/DeviceReport'
import { ModelCompatibility } from '../components/device/ModelCompatibility'
import { ModelsList } from '../components/models/ModelsList'
import { LinuxPanel } from '../components/os/LinuxPanel'
import { MacOsPanel } from '../components/os/MacOsPanel'
import { OS_PANEL_ID, OsTabs, osTabId } from '../components/os/OsTabs'
import { NotThisComputer } from '../components/os/parts'
import { WindowsPanel } from '../components/os/WindowsPanel'
import { checkCompatibility } from '../data/compat'
import { getLastModelId } from '../data/lastModel'
import { models } from '../data/models'
import { isOsId, type OsId } from '../data/osProfiles'
import { DeviceInspector, type NavigatorLike } from '../device/DeviceInspector'
import { useFocusHeading } from '../hooks/useFocusHeading'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { usePageTitle } from '../hooks/usePageTitle'
import { useDeviceStore, useEffective } from '../store/device'

const PANELS = { macos: MacOsPanel, windows: WindowsPanel, linux: LinuxPanel }

// The Device page. One tab for each operating system, each with its own interface (how models run on
// it, the commands to look up what a browser can't read, how to set it up). The tab for the operating
// system this computer runs opens first and holds the live report: what the browser can read about
// this computer, a speed test, and how well each model is expected to run on it. Independent of any project.
export function DevicePage() {
  const headingRef = useFocusHeading('device')
  usePageTitle('Device · S.C.O.P.E.')
  // What the OS panels show (which graphics card this is, ...) follows the computer's own figures where they have been read.
  const { device } = useEffective()
  const [params, setParams] = useSearchParams()

  // From the user-agent text, so the right tab is there on the first paint (no waiting for the full read).
  const detected = useMemo(() => DeviceInspector.osFamily(navigator as unknown as NavigatorLike), [])
  const requested = params.get('os')
  const tab: OsId = isOsId(requested) ? requested : (detected ?? 'macos')
  // When the operating system isn't clear, the live report is shown on every tab.
  const showLive = detected === null || tab === detected

  function selectTab(id: OsId) {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        if (id === detected) next.delete('os')
        else next.set('os', id)
        return next
      },
      { replace: true },
    )
  }

  const Panel = PANELS[tab]

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 ref={headingRef} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">
          Device
        </h1>
        <p className="mt-1 text-sm text-muted">How this computer is doing, and how well it can run each model.</p>
      </div>

      <OsTabs value={tab} current={detected} onChange={selectTab} />

      <div role="tabpanel" id={OS_PANEL_ID} aria-labelledby={osTabId(tab)}>
        <Panel device={device} current={tab === detected}>
          {showLive ? (
            <LiveReport />
          ) : (
            <NotThisComputer viewing={tab} detected={detected!} onGo={() => selectTab(detected!)} />
          )}
        </Panel>
      </div>
    </div>
  )
}

// The report on this computer, then a model list beside the compatibility report for the selected model.
function LiveReport() {
  const wide = useMediaQuery('(min-width: 1024px)')
  // The browser's device and the server's reading with the Python report's figures put over them (device/merge.ts):
  // the compatibility checks below use the computer's own memory, graphics cards and Python wherever they have been read.
  const { device, system } = useEffective()
  const benchmark = useDeviceStore((s) => s.benchmark)
  const [params] = useSearchParams()
  const reportRef = useRef<HTMLDivElement>(null)

  const reports = useMemo(
    () => new Map(models.map((m) => [m.id, checkCompatibility(m, models, device, benchmark, system)])),
    [device, benchmark, system],
  )
  // The model in the address (?model=), else the one you last looked at on a model's page, else the first.
  const selected =
    models.find((m) => m.id === params.get('model')) ?? models.find((m) => m.id === getLastModelId()) ?? models[0]

  // On a phone the report is under the list, so choosing a model brings the report into view.
  const shownId = useRef(selected?.id)
  useEffect(() => {
    if (shownId.current === selected?.id) return
    shownId.current = selected?.id
    if (!wide) reportRef.current?.scrollIntoView({ block: 'start' })
    // Only when the selection changes, not when the window is resized.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id])

  return (
    <div className="flex flex-col gap-8">
      <DeviceReport />

      <section aria-labelledby="compat-heading" className="flex flex-col gap-3">
        <div>
          <h2 id="compat-heading" className="text-base font-semibold tracking-tight">
            Compatibility
          </h2>
          <p className="text-sm text-muted">Pick a model to see how it is expected to run on this computer.</p>
        </div>

        {!selected ? (
          <p className="rounded-lg border border-dashed border-line px-6 py-10 text-center text-sm text-muted">
            No models found.
          </p>
        ) : (
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-6">
            {/* The report comes first in the page (so keyboard and screen-reader users reach it before
                37 links) and the list is shown first: above the report on a phone, on its left otherwise. */}
            <div ref={reportRef} className="min-w-0 lg:flex-1">
              <ModelCompatibility key={selected.id} model={selected} report={reports.get(selected.id)!} />
            </div>
            <aside
              aria-label="Choose a model"
              className="order-first flex max-h-[28rem] flex-col lg:sticky lg:top-20 lg:max-h-[calc(100vh-6.5rem)] lg:w-80 lg:shrink-0"
            >
              <ModelsList
                currentId={selected.id}
                resetWhenHidden
                hrefFor={(m) => ({ pathname: '/device', search: `?model=${m.id}` })}
                marker={(m) => {
                  const report = reports.get(m.id)!
                  return { dot: VERDICT_STYLES[report.verdict].dot, label: report.verdictLabel }
                }}
              />
            </aside>
          </div>
        )}
      </section>
    </div>
  )
}
