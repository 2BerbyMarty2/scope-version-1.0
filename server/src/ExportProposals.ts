import { randomUUID } from 'node:crypto'
import type { ExportProposal, ExportProposalSettings } from '@scope/shared/agentSchema'

export const PROPOSAL_MINUTES = 30
export const PROPOSAL_LIMIT = 10

// Export settings an agent app suggests, for the person to review in the app. Kept in memory only and
// never acted on here: an export starts only from the app, with a folder confirmed in the picker.
// One per project, the newest; a few in all; each gone after half an hour.
export function exportProposals(now: () => number = Date.now) {
  // Oldest first.
  const proposals = new Map<string, ExportProposal>()

  function prune() {
    for (const [id, proposal] of proposals) if (Date.parse(proposal.expiresAt) <= now()) proposals.delete(id)
  }

  function add(projectId: string, settings: ExportProposalSettings): ExportProposal {
    prune()
    for (const [id, proposal] of proposals) if (proposal.projectId === projectId) proposals.delete(id)
    while (proposals.size >= PROPOSAL_LIMIT) proposals.delete(proposals.keys().next().value!)
    const proposal: ExportProposal = {
      id: randomUUID(), projectId, settings,
      createdAt: new Date(now()).toISOString(),
      expiresAt: new Date(now() + PROPOSAL_MINUTES * 60_000).toISOString(),
    }
    proposals.set(proposal.id, proposal)
    return proposal
  }

  function list(projectId: string): ExportProposal[] {
    prune()
    return [...proposals.values()].filter((proposal) => proposal.projectId === projectId)
  }

  // Only within its own project.
  function remove(id: string, projectId: string) {
    if (proposals.get(id)?.projectId === projectId) proposals.delete(id)
  }

  return { add, list, remove }
}
