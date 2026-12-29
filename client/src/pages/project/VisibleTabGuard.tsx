import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { isTabVisible, tabLabel, type OptionalTabId } from '@scope/shared/workflowSchema'
import { useProject } from './useProject'

// Redirects hidden deep links back to Overview with a notice pointing to Workflow & tabs.
// Tab visibility is a UI preference and grants no API, file or agent permissions.
export function VisibleTabGuard({ tab, children }: { tab: OptionalTabId; children: ReactNode }) {
  const project = useProject()
  if (!isTabVisible(project, tab)) {
    return (
      <Navigate
        to={`/project/${project.id}`}
        replace
        state={{ hiddenTab: tabLabel(tab, project.workflow) }}
      />
    )
  }
  return <>{children}</>
}
