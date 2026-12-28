import type { Project } from '@scope/shared/types'

export const seedProjects: Project[] = [
  {
    id: 'seed-tea-leaf-detection',
    name: 'Tea leaf detection',
    createdAt: '2026-09-10T09:00:00.000Z',
    modelIds: ['leaf-detection-v1'],
    directories: [
      { id: 'seed-tea-images', path: '~/datasets/tea-leaves', access: 'read' },
      { id: 'seed-tea-labels', path: '~/datasets/tea-leaves-labels', access: 'write' },
    ],
  },
  {
    id: 'seed-leaf-disease-classes',
    name: 'Leaf disease classes',
    createdAt: '2026-09-14T09:00:00.000Z',
    modelIds: ['yolo11n-cls', 'yolo11s-cls'],
    directories: [{ id: 'seed-disease-images', path: '~/datasets/leaf-diseases', access: 'both' }],
  },
]

