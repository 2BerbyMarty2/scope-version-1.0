export const APP_NAME = 'S.C.O.P.E.'
export const APP_FULL_NAME = 'Smart Custom Object Project Environment'
export const APP_VERSION = '2.0.0'
export const NEXT_TARGET_VERSION = '2.1.0'
export const APP_RELEASE_DATE = '2026-12-31'

export type FeatureState = 'available' | 'partial' | 'planned'

export interface AppFeature {
  id: string
  area: string
  state: FeatureState
  targetVersion: string
  summary: string
  remaining?: string
}

export interface LaunchTask {
  id: string
  area: string
  label: string
  done: boolean
}

export interface NextReleaseTarget {
  version: string
  summary: string
  tasks: LaunchTask[]
}

export interface ReleaseEntry {
  version: string
  date: string
  title: string
  summary: string
  highlights: string[]
}

export const NEXT_RELEASE: NextReleaseTarget = {
  version: NEXT_TARGET_VERSION,
  summary:
    'Current work in progress before launching v2.1.0. Everything marked in progress below is targeted for this release.',
  tasks: [
    { id: 'organizer', area: 'Data', label: 'Visual Dataset Organizer (grid, filters, batch rename, move/copy, merge, dedup)', done: true },
    { id: 'no-external-links', area: 'Data', label: 'Self-contained in-app data workflow (remove new external folder links)', done: true },
    { id: 'unreview', area: 'Annotation', label: 'Mark unreviewed & instant filmstrip tick updates', done: true },
    { id: 'polygons', area: 'Annotation', label: 'Polygon & segmentation mask annotation tools', done: false },
    { id: 'seg-export', area: 'Export', label: 'Segmentation dataset exports (YOLO-seg / COCO polygons)', done: false },
    { id: 'batch-infer', area: 'Models', label: 'Whole-folder batch inference & assisted pre-labeling', done: false },
    { id: 'video-frames', area: 'Models', label: 'Video frame sampling & deduplicated ingestion', done: false },
    { id: 'graph-exec', area: 'Graph', label: 'Executable project graph pipelines with run lineage', done: false },
    { id: 'agent-verify', area: 'Agent', label: 'Interactive MCP client verification (Claude Desktop & Claude Code)', done: false },
    { id: 'cross-platform', area: 'Platform', label: 'Windows & Linux end-to-end verification', done: false },
  ],
}

export const APP_FEATURES: AppFeature[] = [
  {
    id: 'projects',
    area: 'Projects & workflows',
    state: 'available',
    targetVersion: '2.0.0',
    summary:
      'Create, search, edit, and delete projects stored in SQLite. Customize workflow presets, visible tabs, tool panels, and export/import portable .scope-project.zip archives or database backups.',
  },
  {
    id: 'data',
    area: 'Data & dataset organizer',
    state: 'available',
    targetVersion: '2.0.0',
    summary:
      'Import local folders or pinned Kaggle dataset versions into offline project storage. Visually organize files with thumbnail Grid/List views, filters, duplicate detection, subfolder & batch renaming, move/copy/split across datasets, merge datasets, YOLO label import, and recoverable OS Trash.',
  },
  {
    id: 'annotation',
    area: 'Annotation editor',
    state: 'partial',
    targetVersion: NEXT_TARGET_VERSION,
    summary:
      'Autosaved bounding boxes with restart recovery, empty-image reviews, Mark unreviewed, zoom/pan, undo/redo, pixel-accurate inspector, class renaming, filmstrip navigation, and review-status filtering.',
    remaining: 'Polygon and segmentation mask tools.',
  },
  {
    id: 'preprocessing',
    area: 'Preprocessing & recipes',
    state: 'available',
    targetVersion: '2.0.0',
    summary:
      'Live Python-backed image preprocessing preview where bounding boxes follow geometry transforms. Save versioned recipes, run on whole folders, or materialize derived datasets with double-processing guards.',
  },
  {
    id: 'models',
    area: 'Model library & files',
    state: 'partial',
    targetVersion: NEXT_TARGET_VERSION,
    summary:
      'Browse and compare 36 cataloged models plus your trained weights. Download verified YOLO11 detection weights, import local .pt files, run single-image inference, and accept suggested boxes.',
    remaining: 'Whole-folder batch inference, video frames, and PyTorch/torchvision runtimes.',
  },
  {
    id: 'training',
    area: 'Training & run history',
    state: 'available',
    targetVersion: '2.0.0',
    summary:
      'Train detection models on exported datasets in the background with live logs, hardware warnings, cancel/resume support, side-by-side run comparison, and one-click publishing to the model library.',
  },
  {
    id: 'export',
    area: 'Dataset export & delivery',
    state: 'partial',
    targetVersion: NEXT_TARGET_VERSION,
    summary:
      'Export versioned YOLO, COCO, or Pascal VOC training datasets in the background, plus flexible image/label delivery with live naming templates, collision checks, and streamed ZIP downloads.',
    remaining: 'Segmentation dataset exports.',
  },
  {
    id: 'graph',
    area: 'Project graph',
    state: 'partial',
    targetVersion: NEXT_TARGET_VERSION,
    summary:
      'Build and save visual flow diagrams connecting datasets, recipes, and models per project.',
    remaining: 'End-to-end executable graph flows.',
  },
  {
    id: 'device',
    area: 'Device diagnostics',
    state: 'available',
    targetVersion: '2.0.0',
    summary:
      'Inspect hardware compatibility estimates, run opt-in system diagnostics, and benchmark local inference speed.',
  },
  {
    id: 'agent',
    area: 'MCP agent access',
    state: 'partial',
    targetVersion: NEXT_TARGET_VERSION,
    summary:
      'Opt-in local MCP server so AI assistants can inspect projects, check dataset readiness, propose exports, and manage training runs safely.',
    remaining: 'Expanded interactive client verification.',
  },
  {
    id: 'segmentation',
    area: 'Polygons & segmentation',
    state: 'planned',
    targetVersion: NEXT_TARGET_VERSION,
    summary:
      'Polygon/mask annotation, segmentation training, and mask dataset exports.',
  },
  {
    id: 'batch-video',
    area: 'Batch inference & video',
    state: 'planned',
    targetVersion: NEXT_TARGET_VERSION,
    summary:
      'Auto-label entire unreviewed folders, sample deduplicated frames from video, and run confusion-matrix error analysis on held-out sets.',
  },
]

export const APP_RELEASES: ReleaseEntry[] = [
  {
    version: '2.0.0',
    date: '2026-12-31',
    title: 'S.C.O.P.E. v2 — Local-first TypeScript workbench',
    summary:
      'Ground-up TypeScript + React + Fastify + SQLite rebuild with offline managed datasets, visual dataset organization, preprocessing recipes, YOLO11 training, and MCP agent access.',
    highlights: [
      'Visual Dataset Organizer with thumbnail Grid/List views, filters, duplicate cleanup, batch rename, move/copy/split across datasets, and dataset merge — preserving all annotations.',
      'Offline-ready project datasets with local folder import, Kaggle dataset browser, derived processed sets, and portable .scope-project.zip archives.',
      'Bounding-box annotation editor with autosave, undo/redo, pixel inspector, class management, and live Python preprocessing previews.',
      'Background YOLO11 training, run history comparison, model library publishing, and device speed diagnostics.',
      'Customizable project workflows, YOLO/COCO/VOC exports, and opt-in MCP agent integration.',
    ],
  },
  {
    version: '1.0.0',
    date: '2025-12-01',
    title: 'S.C.O.P.E. v1 (archived)',
    summary:
      'Original Flask + TypeScript prototype for building YOLO object-detection datasets locally. Preserved at the v1 git tag.',
    highlights: [
      'Initial local YOLO annotation and dataset export workflow.',
      'Pre-trained YOLO weights preserved for v2.',
    ],
  },
]
