import { useState, type ReactNode } from 'react'
import { Dialog } from '../components/ui/Dialog'
import { ChevronDownIcon, SettingsIcon } from '../components/ui/icons'
import { AgentAccess } from '../components/settings/AgentAccess'
import { DatabaseBackup } from '../components/settings/DatabaseBackup'
import { useFocusHeading } from '../hooks/useFocusHeading'
import { usePageTitle } from '../hooks/usePageTitle'
import { useSettings, type Preferences } from '../store/settings'
import { btnPrimary, btnSecondary, inputField } from '../styles'

const panel = 'divide-y divide-line rounded-lg border border-line bg-panel'

function Row({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is the `children`.
    <label className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 px-5 py-4">
      <span className="min-w-0 flex-1 basis-40">
        <span className="block text-sm font-medium">{title}</span>
        <span className="mt-1 block text-sm leading-5 text-muted">{hint}</span>
      </span>
      {children}
    </label>
  )
}

function Toggle({ title, hint, checked, onChange }: {
  title: string
  hint: string
  checked: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <Row title={title} hint={hint}>
      {/* biome-ignore lint/a11y/useAriaPropsForRole: a checkbox gives the switch its checked state itself. */}
      <input type="checkbox" role="switch" aria-label={title} checked={checked} onChange={(e) => onChange(e.target.checked)}
        className="h-5 w-9 shrink-0 cursor-pointer appearance-none rounded-full bg-line-hover p-0.5 transition-colors before:block before:size-4 before:rounded-full before:bg-white before:transition-transform checked:bg-accent checked:before:translate-x-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-soft" />
    </Row>
  )
}

export function SettingsPage() {
  usePageTitle('Settings · S.C.O.P.E.')
  const heading = useFocusHeading('settings')
  const prefs = useSettings()
  const [confirmReset, setConfirmReset] = useState(false)

  return (
    <div className="mx-auto max-w-3xl space-y-7">
      <div>
        <h1 ref={heading} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">Settings</h1>
        <p className="mt-1 text-sm text-muted">These apply across projects. Preferences save automatically in this browser; agent access is saved by S.C.O.P.E.’s server.</p>
      </div>

      <section>
        <h2 className="mb-3 text-sm font-semibold">Appearance</h2>
        <div className={panel}>
          <Row title="Accent color" hint="Highlight buttons, links and selected items.">
            <span className="flex items-center gap-3">
              <span className="size-3 rounded-full bg-accent-soft" />
              <select className={inputField} aria-label="Accent color" value={prefs.accent}
                onChange={(e) => prefs.update({ accent: e.target.value as Preferences['accent'] })}>
                <option value="green">Green</option>
                <option value="blue">Blue</option>
                <option value="violet">Violet</option>
              </select>
            </span>
          </Row>
          <Toggle title="Reduce motion" hint="Skip interface transitions and graph view animations."
            checked={prefs.reduceMotion} onChange={(reduceMotion) => prefs.update({ reduceMotion })} />
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold">Projects</h2>
        <div className={panel}>
          <Row title="Project order" hint="Choose how projects appear on the home page.">
            <select className={inputField} aria-label="Project order" value={prefs.projectOrder}
              onChange={(e) => prefs.update({ projectOrder: e.target.value as Preferences['projectOrder'] })}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="name">Name (A–Z)</option>
            </select>
          </Row>
          <Toggle title="Expand project sidebar" hint="Show tool names when opening a project on a larger screen."
            checked={prefs.expandSidebar} onChange={(expandSidebar) => prefs.update({ expandSidebar })} />
        </div>
      </section>

      <DatabaseBackup />

      <AgentAccess />

      <details className={`group ${panel}`}>
        <summary className="flex cursor-pointer list-none items-center gap-3 rounded-lg px-5 py-4 focus-visible:outline-accent-soft [&::-webkit-details-marker]:hidden">
          <SettingsIcon className="shrink-0 text-muted" />
          <span className="flex-1">
            <span className="block text-sm font-semibold">Advanced settings</span>
            <span className="mt-1 block text-sm text-muted">Graph grid and device speed tests</span>
          </span>
          <ChevronDownIcon className="shrink-0 text-muted transition-transform group-open:rotate-180" />
        </summary>
        <Toggle title="Snap to grid" hint="Align nodes to the dots as you drag them in Graph."
          checked={prefs.snapToGrid} onChange={(snapToGrid) => prefs.update({ snapToGrid })} />
        <Row title="Grid spacing" hint="Distance between graph dots at 100% zoom.">
          <select aria-label="Grid spacing" className={inputField} value={prefs.gridSize}
            onChange={(e) => prefs.update({ gridSize: Number(e.target.value) })}>
            {[12, 16, 22, 32, 48].map((size) => <option key={size} value={size}>{size} px</option>)}
          </select>
        </Row>
        <Toggle title="Browser-only speed test" hint="Skip local YOLO timing and use a browser calculation the next time you run a speed test on Device."
          checked={prefs.browserOnly} onChange={(browserOnly) => prefs.update({ browserOnly })} />
      </details>

      <button type="button" className={btnSecondary} onClick={() => setConfirmReset(true)}>Restore defaults</button>
      <Dialog title="Restore default settings?" open={confirmReset} onClose={() => setConfirmReset(false)}>
        <p className="my-4 text-sm text-muted">This resets the preferences on this page, including advanced settings. Agent access, projects, device permissions and test results stay as they are.</p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={() => setConfirmReset(false)}>Cancel</button>
          <button type="button" className={btnPrimary} onClick={() => { prefs.reset(); setConfirmReset(false) }}>Restore defaults</button>
        </div>
      </Dialog>
    </div>
  )
}
