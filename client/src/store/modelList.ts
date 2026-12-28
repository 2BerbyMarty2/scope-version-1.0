import { create } from 'zustand'
import type { KindFilterValue } from '../components/models/KindFilter'
import type { ModelFilterValue } from '../components/models/ModelFilter'

// The search text and filters of the models list. They live here, not in the
// list component, so they survive moving between model pages and between the
// phone list page and a model's page.
interface ModelListState {
  query: string
  kind: KindFilterValue
  type: ModelFilterValue
  // Whether the filters are showing (they are behind the filter button). Not cleared by reset().
  filtersOpen: boolean
  setQuery: (query: string) => void
  setKind: (kind: KindFilterValue) => void
  setType: (type: ModelFilterValue) => void
  setFiltersOpen: (open: boolean) => void
  reset: () => void
}

export const useModelListStore = create<ModelListState>()((set) => ({
  query: '',
  kind: 'all',
  type: 'all',
  filtersOpen: false,
  setQuery: (query) => set({ query }),
  setKind: (kind) => set({ kind }),
  setType: (type) => set({ type }),
  setFiltersOpen: (filtersOpen) => set({ filtersOpen }),
  reset: () => set({ query: '', kind: 'all', type: 'all' }),
}))
