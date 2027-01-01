import { useCallback, useEffect, useState } from 'react'
import type { ExportProposal } from '@scope/shared/agentSchema'
import { FORMAT_LABELS } from '@scope/shared/datasetSchema'
import { dismissExportProposal, listExportProposals } from '../../api/exports'
import { btnPrimary, btnSecondary } from '../../styles'

// The export an agent app suggested for a project, if one is waiting. Looked for now and then, since
// nothing tells the page when one arrives.
export function useExportProposal(projectId: string) {
  const [proposal, setProposal] = useState<ExportProposal>()

  const [failedProject, setFailedProject] = useState<string>()
  const [checkedProject, setCheckedProject] = useState<string>()
  const refresh = useCallback(async () => {
    try {
      const [latest] = await listExportProposals(projectId)
      setFailedProject(undefined)
      setCheckedProject(projectId)
      setProposal((now) => now?.id === latest?.id ? now : latest)
    } catch { setFailedProject(projectId) }
  }, [projectId])

  useEffect(() => {
    setProposal(undefined)
    const look = () => { if (!document.hidden) void refresh() }
    look()
    const timer = setInterval(look, 10_000)
    document.addEventListener('visibilitychange', look)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', look)
    }
  }, [refresh])

  async function dismiss(id: string) {
    try {
      await dismissExportProposal(projectId, id)
      setProposal((now) => now?.id === id ? undefined : now)
    } catch { /* Ignore if already gone or offline. */ }
  }

  return { failed: failedProject === projectId, checked: checkedProject === projectId, proposal: proposal?.projectId === projectId ? proposal : undefined, refresh, dismiss }
}

export function ExportProposalBanner({ proposal, onReview, onDismiss }: {
  proposal: ExportProposal
  onReview: () => void
  onDismiss: () => void
}) {
  const { format, split, seed, keepFrames, skipProblems, recipe } = proposal.settings
  const settings = [
    FORMAT_LABELS[format],
    `split ${split.train}/${split.val}/${split.test}`,
    `seed ${seed}`,
    recipe ? 'with a saved recipe' : 'originals',
    keepFrames && 'numbered images kept together',
    skipProblems && 'images with problems left out',
  ].filter(Boolean).join(' · ')
  return (
    <section aria-label="Export proposed by an agent" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-accent bg-panel p-4">
      <div className="min-w-0">
        <p role="status" className="text-sm font-medium">An agent proposed a dataset export.</p>
        <p className="break-words text-sm text-muted">{settings}</p>
        <p className="text-xs text-faint">
          Nothing is exported until you choose the folders and press Export. Expires at{' '}
          {new Date(proposal.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnPrimary} onClick={onReview}>Review &amp; choose folder…</button>
        <button type="button" className={btnSecondary} onClick={onDismiss}>Dismiss</button>
      </div>
    </section>
  )
}
