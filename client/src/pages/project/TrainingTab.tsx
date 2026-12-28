import { TrainingPanel } from '../../components/training/TrainingPanel'
import { useProject } from './useProject'

export function TrainingTab() {
  return <TrainingPanel project={useProject()} />
}
