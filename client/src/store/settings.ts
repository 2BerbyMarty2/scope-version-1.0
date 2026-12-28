import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export interface Preferences {
  accent: 'green' | 'blue' | 'violet'
  reduceMotion: boolean
  projectOrder: 'newest' | 'oldest' | 'name'
  expandSidebar: boolean
  snapToGrid: boolean
  gridSize: number
  browserOnly: boolean
}

const defaults: Preferences = {
  accent: 'green',
  reduceMotion: false,
  projectOrder: 'newest',
  expandSidebar: false,
  snapToGrid: false,
  gridSize: 22,
  browserOnly: false,
}

interface Settings extends Preferences {
  update: (changes: Partial<Preferences>) => void
  reset: () => void
}

export const useSettings = create<Settings>()(
  persist(
    (set) => ({
      ...defaults,
      update: (changes) => set(changes),
      reset: () => set(defaults),
    }),
    { name: 'scope-settings' },
  ),
)

// The guide opens tools in separate tabs. Keep their preferences in sync.
window.addEventListener('storage', (event) => {
  if (event.key === 'scope-settings' && event.newValue) void useSettings.persist.rehydrate()
})
