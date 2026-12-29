import { useCallback, useEffect, useState } from 'react'
import { agentAccessReply, type AgentAccessReply, type AgentLevel } from '@scope/shared/agentSchema'
import { claudeCodeCommand, claudeDesktopConfig } from '../../data/agentSetup'
import { btnSecondary } from '../../styles'
import { CopyButton } from '../os/parts'

// What an agent app may do with S.C.O.P.E. The setting is kept by the server, not by this browser.

const CHOICES = [
  { level: 'off', label: 'Off', hint: 'No agent app can read or change anything through S.C.O.P.E.' },
  { level: 'look', label: 'Look only', hint: 'Agent apps can list projects, datasets, models and training runs, count images, and check what an export would hold.' },
  {
    level: 'train', label: 'Look and train',
    hint: 'Also lets them start, cancel and publish training, without asking in S.C.O.P.E. Whether the agent app asks you first depends on that app. They can propose a dataset export too, which you review and start yourself on the project’s Overview.',
  },
] as const

async function request(level?: AgentLevel): Promise<AgentAccessReply> {
  const response = await fetch('/api/agent-access', level && {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ level }),
  })
  if (!response.ok) throw new Error(`Agent access answered ${response.status}`)
  return agentAccessReply.parse(await response.json())
}

export function AgentAccess() {
  // Undefined while loading, null when the server can't be asked.
  const [access, setAccess] = useState<AgentAccessReply | null>()
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)

  const load = useCallback(() => request().then(setAccess, () => setAccess(null)), [])
  useEffect(() => { void load() }, [load])

  async function choose(level: AgentLevel) {
    // The radios stay enabled while saving, so a keyboard user keeps their place.
    if (saving) return
    setSaving(true)
    setFailed(false)
    try {
      setAccess(await request(level))
    } catch {
      setFailed(true)
      // Show what the server really has, not what was asked for.
      await load()
    } finally {
      setSaving(false)
    }
  }

  return (
    <section aria-labelledby="agent-access">
      <h2 id="agent-access" className="mb-3 text-sm font-semibold">Agent access</h2>
      <div className="divide-y divide-line rounded-lg border border-line bg-panel">
        <div id="agent-access-shared" className="space-y-2 px-5 py-4 text-sm leading-5 text-muted">
          <p>Let an agent app on this computer, such as Claude Code or Claude Desktop, ask about your work and, if you choose, train models.</p>
          <p>
            With a cloud model, project, tag, folder, class, dataset and model names, counts and cleaned training
            logs <strong className="font-medium text-fg">leave this computer</strong>. Pictures and full paths are not sent.
          </p>
          <p>This is not a sandbox: a program running as you, including an agent with a shell, can still read the database.</p>
        </div>

        {access === undefined && <p role="status" className="px-5 py-4 text-sm text-muted">Loading…</p>}

        {access === null && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <p role="alert" className="min-w-0 flex-1 basis-52 text-sm leading-5 text-muted">
              S.C.O.P.E.’s server isn’t answering, so agent access can’t be shown or changed. Start it, then try again.
            </p>
            <button type="button" className={btnSecondary} onClick={() => { setAccess(undefined); setFailed(false); void load() }}>
              Try again
            </button>
          </div>
        )}

        {access && (
          <fieldset aria-describedby="agent-access-shared" aria-busy={saving} className="py-2">
            <legend className="sr-only">Agent access level</legend>
            {CHOICES.map(({ level, label, hint }) => (
              <label key={level} className="flex cursor-pointer items-start gap-3 px-5 py-2 transition-colors hover:bg-white/5">
                <input type="radio" name="agent-access" value={level} aria-describedby={`agent-${level}`}
                  checked={access.level === level} onChange={() => void choose(level)}
                  className="mt-0.5 size-4 shrink-0 cursor-pointer accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-soft" />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{label}</span>
                  <span id={`agent-${level}`} className="mt-0.5 block text-sm leading-5 text-muted">{hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}

        {access && (saving || failed) && (
          <p role={failed ? 'alert' : 'status'} className={`px-5 py-3 text-sm ${failed ? 'text-danger-soft' : 'text-muted'}`}>
            {saving ? 'Saving…' : 'The change could not be saved. The choice above is what the server has now.'}
          </p>
        )}

        {access && access.level !== 'off' && (
          <div className="space-y-4 px-5 py-4">
            <Snippet title="Claude Code" hint={`Run this in ${access.setup.windows ? 'PowerShell' : 'a terminal'}, once.`}
              text={claudeCodeCommand(access.setup)} />
            <Snippet title="Claude Desktop" text={claudeDesktopConfig(access.setup)}
              hint="In its Settings, open Developer, choose Edit Config and add this. If the file already has mcpServers, add only the scope entry to it. Then restart Claude Desktop." />
            <p className="text-sm leading-5 text-muted">
              Keep S.C.O.P.E. running, then ask your agent: <span className="text-fg">“Which projects do I have, and how many images are in each?”</span>
            </p>
          </div>
        )}
      </div>
    </section>
  )
}

function Snippet({ title, hint, text }: { title: string; hint: string; text: string }) {
  return (
    <div>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-medium">{title}</h3>
          <p className="mt-1 text-sm leading-5 text-muted">{hint}</p>
        </div>
        <CopyButton text={text} label={title} />
      </div>
      <pre tabIndex={0} role="group" aria-label={`Setup for ${title}`}
        className="mt-2 whitespace-pre-wrap rounded-md border border-line bg-field px-3 py-2 font-mono text-xs leading-5 [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-accent-soft">{text}</pre>
    </div>
  )
}
