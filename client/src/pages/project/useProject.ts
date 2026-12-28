import { useOutletContext } from 'react-router-dom'
import type { Project } from '../../types'

// The project being viewed, handed down by ProjectPage to whichever tab is showing.
export function useProject(): Project {
  return useOutletContext<{ project: Project }>().project
}
