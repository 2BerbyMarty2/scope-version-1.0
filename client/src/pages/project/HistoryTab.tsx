import { HistoryPanel } from '../../components/history/HistoryPanel'
import { useProject } from './useProject'

export function HistoryTab() {
  return <HistoryPanel project={useProject()} />
}
