import type { PipelineStep } from '../components/preprocess/types.ts'

export type RecipeStep = Omit<PipelineStep, 'id'>

// A project's named preprocessing steps. Each save of the steps makes a new revision, and earlier
// ones are kept, so an export can say exactly which steps it used.
export interface Recipe {
  id: string
  name: string
  revision: number
  steps: RecipeStep[]
}
