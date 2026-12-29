import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ACCELERATOR_STATUS_TEXT, OS_NAMES, type AcceleratorStatus, type OsId, type OsProfile } from '../../data/osProfiles'
import type { DeviceInfo } from '../../device/types'
import { btnSecondary } from '../../styles'
import { CheckIcon, CopyIcon } from '../ui/icons'

// The pieces the operating-system panels are built from. Each panel (MacOsPanel, WindowsPanel,
// LinuxPanel) picks and orders them, so each can be changed without touching the others.

// Copies a command. The prompt is not part of what is copied.
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      // Clipboard access can be blocked; fall back to selecting text in a hidden box.
      const box = document.createElement('textarea')
      box.value = text
      box.style.position = 'fixed'
      box.style.opacity = '0'
      document.body.appendChild(box)
      box.select()
      document.execCommand('copy')
      box.remove()
    }
    setCopied(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(false), 1500)
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={`Copy the command for ${label}`}
        title={copied ? 'Copied' : 'Copy'}
        className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-muted transition-colors hover:bg-white/10 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-soft"
      >
        {copied ? <CheckIcon width={16} height={16} className="text-accent-soft" /> : <CopyIcon width={16} height={16} />}
      </button>
      <span role="status" className="sr-only">
        {copied ? 'Copied' : ''}
      </span>
    </>
  )
}

// A command as it is typed in this operating system's window (its prompt is faint and not selectable).
function Command({ profile, command }: { profile: OsProfile; command: string }) {
  return (
    <code
      tabIndex={0}
      role="group"
      aria-label={`${profile.shell} command: ${command}`}
      className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-md border border-line bg-canvas px-2.5 py-1.5 font-mono text-xs focus-visible:outline-2 focus-visible:outline-accent-soft"
    >
      <span aria-hidden="true" className="select-none text-faint">
        {profile.prompt}{' '}
      </span>
      {command}
    </code>
  )
}

// The name of the operating system, whether this computer runs it, and a few facts about this computer
// that matter here (only when it does).
export function OsIntro({ profile, current, facts }: { profile: OsProfile; current: boolean; facts: string[] }) {
  return (
    <div className="rounded-lg border border-line bg-panel p-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-base font-semibold tracking-tight">{profile.name}</p>
        {current && (
          <span className="rounded border border-accent/40 bg-accent/15 px-1.5 py-px text-xs text-accent-soft">This computer</span>
        )}
      </div>
      <p className="mt-1 text-sm text-muted">{profile.intro}</p>
      {current && facts.length > 0 && (
        <ul aria-label={`About this computer on ${profile.name}`} className="mt-3 flex flex-wrap gap-2">
          {facts.map((fact) => (
            <li key={fact} className="rounded border border-line bg-field px-2 py-0.5 text-xs text-muted">
              {fact}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function Callout({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-r-lg border-l-2 border-accent bg-accent/10 px-4 py-3">
      <p className="text-sm font-medium">{title}</p>
      <p className="mt-0.5 text-sm text-muted">{body}</p>
    </div>
  )
}

const STATUS_STYLE: Record<AcceleratorStatus, string> = {
  likely: 'border-accent/40 bg-accent/15 text-accent-soft',
  possible: 'border-warn/40 bg-warn/15 text-warn',
  no: 'border-line bg-field text-faint',
  always: 'border-line bg-field text-muted',
  unknown: 'border-line bg-field text-faint',
}

// The ways of running models on this operating system. For the operating system this computer runs,
// each says whether this computer probably has it.
export function AcceleratorList({ profile, device, live }: { profile: OsProfile; device: DeviceInfo | null; live: boolean }) {
  return (
    <section aria-labelledby={`accel-${profile.id}`} className="flex flex-col gap-3">
      <div>
        <h2 id={`accel-${profile.id}`} className="text-base font-semibold tracking-tight">
          How models run on {profile.name}
        </h2>
        <p className="text-sm text-muted">
          {live ? 'And which of these this computer probably has, from what the browser can read.' : 'The choices, and what each one needs.'}
        </p>
      </div>
      <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-panel">
        {profile.accelerators.map((a) => {
          const status = a.status(device)
          return (
            <li key={a.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3">
              <div className="min-w-0 flex-1 basis-64">
                <p className="text-sm font-medium">{a.name}</p>
                <p className="text-sm text-muted">{a.use}</p>
                <p className="mt-0.5 text-xs text-faint">Needs: {a.needs}</p>
              </div>
              {live && (
                <span className={`shrink-0 rounded border px-2 py-0.5 text-xs ${STATUS_STYLE[status]}`}>
                  {ACCELERATOR_STATUS_TEXT[status]}
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// The details a browser can't read, each with the command that shows it here.
export function LookItUp({ profile }: { profile: OsProfile }) {
  return (
    <section aria-labelledby={`lookup-${profile.id}`} className="flex flex-col gap-3">
      <div>
        <h2 id={`lookup-${profile.id}`} className="text-base font-semibold tracking-tight">
          Look it up yourself
        </h2>
        <p className="text-sm text-muted">
          A browser can’t read these. Open {profile.shell} and run the commands, or let the server read them for you
          (System details, on this computer’s own tab).
        </p>
      </div>
      <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-panel">
        {profile.lookups.map((l) => (
          <li key={l.item} className="px-4 py-3">
            <p className="text-sm font-medium">{l.item}</p>
            {l.note && <p className="text-xs text-muted">{l.note}</p>}
            <div className="mt-2 flex items-center gap-1.5">
              <Command profile={profile} command={l.command} />
              <CopyButton text={l.command} label={l.item} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function SetupSteps({ profile }: { profile: OsProfile }) {
  return (
    <section aria-labelledby={`setup-${profile.id}`} className="flex flex-col gap-3">
      <div>
        <h2 id={`setup-${profile.id}`} className="text-base font-semibold tracking-tight">
          Set it up on {profile.name}
        </h2>
        <p className="text-sm text-muted">
          What it takes to run models here. Newer versions change the details; pytorch.org/get-started has the current
          commands.
        </p>
      </div>
      <ol className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-panel">
        {profile.setup.map((step, i) => (
          <li key={step.title} className="flex gap-3 px-4 py-3">
            <span
              aria-hidden="true"
              className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-field text-xs text-muted"
            >
              {i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{step.title}</p>
              <p className="text-sm text-muted">{step.body}</p>
              {step.command && (
                <div className="mt-2 flex items-center gap-1.5">
                  <Command profile={profile} command={step.command} />
                  <CopyButton text={step.command} label={step.title} />
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

// Shown in place of the live report when the tab isn't for the operating system this computer runs.
export function NotThisComputer({ viewing, detected, onGo }: { viewing: OsId; detected: OsId; onGo: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-line px-4 py-4">
      <p className="text-sm text-muted">
        This computer runs {OS_NAMES[detected]}, not {OS_NAMES[viewing]}. This tab shows how {OS_NAMES[viewing]} computers
        are checked and set up; the live report for this computer is on the {OS_NAMES[detected]} tab.
      </p>
      <button type="button" onClick={onGo} className={btnSecondary}>
        Show {OS_NAMES[detected]}
      </button>
    </div>
  )
}

export interface OsPanelProps {
  device: DeviceInfo | null
  // Whether this computer runs this operating system.
  current: boolean
  // The live report for this computer (or the notice that it isn't on this tab), placed by the panel.
  children: ReactNode
}
