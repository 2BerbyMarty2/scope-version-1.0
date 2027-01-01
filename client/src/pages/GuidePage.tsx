import { useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { isTabVisible, type ProjectTabId } from '@scope/shared/workflowSchema'
import { ArrowLeftIcon, ArrowRightIcon, ExternalLinkIcon } from '../components/ui/icons'
import { useFocusHeading } from '../hooks/useFocusHeading'
import { usePageTitle } from '../hooks/usePageTitle'
import { useProjectsStore } from '../store/projects'
import { btnPrimary, inputField } from '../styles'

interface Topic {
  id: string
  label: string
  title: string
  intro: string
  steps: [string, string][]
  note: string
  action: string
  path: string
  project?: boolean
  tab?: ProjectTabId
}

const topics: Topic[] = [
  {
    id: 'start', label: 'Getting started', title: 'Take a tour of S.C.O.P.E.',
    intro: 'Use S.C.O.P.E. to organize a computer vision project, explore models and practice labeling images. Try this short tour with a sample project.',
    steps: [
      ['Open a project', 'In Projects, choose Tea leaf detection if it’s available, or pick another project. Overview shows the models and folders assigned to it.'],
      ['Explore a model', 'Select a model in Overview to see what it recognizes, how large it is and which tasks it supports. Open Device to check how it might run on your computer.'],
      ['Try labeling', 'Return to Projects, open the project and choose Annotation & Preprocessing in the top bar. Choose Practice on a sample, add a class and drag a box.'],
    ],
    note: 'Use the links in this guide to open the app in a separate tab. You can keep these instructions open while you practice.',
    action: 'Open Projects', path: '/',
  },
  {
    id: 'projects', label: 'Projects', title: 'Set up a project',
    intro: 'A project groups the models and folders you want to use together. For example, a leaf detection project might have a folder of photos and a model that finds leaves.',
    steps: [
      ['Create a workspace', 'Choose New project, enter a unique name and select Create project. You can assign models and directories later.'],
      ['Choose models', 'Open the project, choose Assign models in Overview and select the models you want to compare. Save your selection.'],
      ['Find your way around', 'A project’s tools are in the bar at the top. On a smaller screen they show as icons; scroll the row sideways if needed. Use Projects at the top left to return to the main menu.'],
    ],
    note: 'To move a project, use Export project in its Settings and Import project file on Projects; images and model weights are not included, and labels come back as you open each image. Back up database is in the app Settings. Names, descriptions, purposes, tags and assignments are saved to the local project database. If you used an earlier version, choose Review browser import on Projects.',
    action: 'Open Projects', path: '/',
  },
  {
    id: 'directories', label: 'Data & folders', title: 'Import datasets or link folders',
    intro: 'Open Data → Import folder or Browse Kaggle to copy images into your project’s local workspace so they work offline even if originals move.',
    steps: [
      ['Import a local folder', 'Open Data and choose Import folder. Review the image count, inert accompanying files, estimated size and free disk space, then confirm the copy.'],
      ['Browse Kaggle', 'Choose Browse Kaggle inside Data to search public datasets, inspect the pinned version, license and file list, and choose Download to your project.'],
      ['Import YOLO labels (optional)', 'Accompanying label files stay inert on import. Choose Import YOLO labels on an imported dataset to validate boxes, map classes and apply them explicitly.'],
      ['Organize datasets', 'Click Organize on any dataset to browse thumbnails, filter by review status, batch rename, move or copy images across datasets, merge sets, or remove duplicates.'],
    ],
    note: 'Imported datasets support nested subfolders with same-named files, keep originals untouched and work offline. Kaggle credentials are read only on this computer (~/.kaggle/kaggle.json or KAGGLE_USERNAME / KAGGLE_KEY) and are never stored in the browser or project files.',
    action: 'Open Data', path: '/data', project: true, tab: 'data',
  },
  {
    id: 'models', label: 'Models', title: 'Find a model for your task',
    intro: 'A model learns patterns from examples. Start by deciding what answer you need from each image.',
    steps: [
      ['Pick a task', 'Open Filters. Object detection draws boxes around objects, segmentation marks their pixels and classification assigns a label to the whole image.'],
      ['Compare candidates', 'Choose a model and read its support status, strengths and limitations. Compare accuracy figures only when the task, dataset and metric match.'],
      ['Assign a model', 'Under Used by, select Assign to project. Open the project’s Overview to check that the model appears.'],
    ],
    note: 'Downloaded means a weights file is present. Check support separately. Download works for the YOLO11 detection models; Import weights adds your own .pt file. Removing a model moves its folder to the Trash.',
    action: 'Browse Models', path: '/models',
  },
  {
    id: 'device', label: 'Device', title: 'Check your computer’s capabilities',
    intro: 'Device estimates whether your computer can run a model. Running an existing model to make predictions usually needs less memory than training one.',
    steps: [
      ['Choose your operating system', 'The tab marked “this computer” shows live readings. The other tabs provide setup instructions for those systems.'],
      ['Review optional checks', 'Read which commands the detailed report would run before allowing it. Run speed test separately if you want a performance estimate. It can briefly put your computer under load.'],
      ['Read the compatibility report', 'Select a model under Compatibility. Check memory, speed, training requirements and runtime support. An unknown reading means the app needs more information.'],
    ],
    note: 'These results are estimates. A browser speed test measures general computing performance when a real model test is unavailable.',
    action: 'Open Device', path: '/device',
  },
  {
    id: 'annotation', label: 'Annotation', title: 'Draw your first bounding box',
    intro: 'An annotation tells a model what an object is and where it appears. A class is the name of the object type. A bounding box marks its location.',
    steps: [
      ['Create a class', 'Select a project image or choose Practice on a sample. Use the filmstrip below the canvas to open an image. Under Annotate → Drawing classes, type a name such as Leaf and press Enter. The new class becomes active.'],
      ['Draw a box', 'Choose Draw box. The guides follow your pointer and show the size in pixels. Drag from one corner of the object to the opposite corner, keeping the edges close to the object. Use a separate box for each object.'],
      ['Check the result', 'Select a box to move it. Drag a corner or an edge handle to resize it. Use the eye beside a box to hide it without changing its label. To remove a class, delete every box that uses it first. Use the pencil beside a class to rename it.'],
      ['Zoom and undo', 'Use − and +, or Ctrl or Cmd with the scroll wheel, to zoom; Fit shows the whole image again. Scroll or hold Space and drag to move around. Undo and Redo (Ctrl or Cmd + Z, add Shift to redo) work on the open image.'],
      ['Label faster', 'A and D open the previous and next image, and 1 to 9 pick a class in list order. Ctrl or Cmd + S saves; Ctrl or Cmd + Enter saves and opens the next image. In Images, switch between Unreviewed and Reviewed above the thumbnail list. Open next unreviewed wraps to the start of the folder. A and D step through the whole folder.'],
      ['Try a model', 'On a project image, open Annotate → Suggestions, pick a downloaded model and choose Run model. Lower the minimum confidence to see more boxes. Choose which of your classes each model class means, then Accept the boxes you want. Nothing is added to your labels until you accept it.'],
    ],
    note: 'Real image edits save automatically. Save & next advances after saving. Use Review empty & next for images with no objects. On the last image, use Save or Review empty. Return to the image in the same tab to recover interrupted edits. Practice boxes are temporary. Select a box to edit its class or pixel coordinates. Under Drawing classes, enter a new class name or choose Edit to rename or remove a class.',
    action: 'Open Editor', path: '/annotation', project: true, tab: 'editor',
  },
  {
    id: 'training', label: 'Training', title: 'Train a model on your labels',
    intro: 'Training teaches a copy of a base model to find the classes you labeled. It learns from an exported dataset and leaves the base model and your images as they are.',
    steps: [
      ['Export files', 'If your workflow includes Files & labels, open Export and choose your folders, contents and naming pattern. Check the folder tree or file list, resolve warnings, then save in the project, choose another folder or build a ZIP.'],
      ['Export a dataset', 'Review your images, then open Export, select Training dataset if shown and choose Export dataset. Pick YOLO, COCO JSON or Pascal VOC; only YOLO can be trained here. The export goes on if you leave the page. Training needs a training and a validation share.'],
      ['Choose the settings', 'Open Training, pick the export and a base model, and set epochs, image size and batch. Choose Review, check the settings and choose Start training.'],
      ['Follow the run', 'The page shows progress, losses, accuracy and the log. Training keeps running if you close the page or the app. Cancel run stops it and keeps the checkpoints saved so far.'],
    ],
    note: 'One run can train at a time. A run that was cancelled or cut off can be resumed from its last finished epoch, as long as its dataset export is unchanged. Open History to compare runs that used the same export, to add a completed run’s best weights to the model library, and to delete runs you no longer need.',
    action: 'Open Training', path: '/training', project: true, tab: 'training',
  },
  {
    id: 'preprocess', label: 'Preprocessing', title: 'Preview changes to an image',
    intro: 'Preprocessing changes an image before a model sees it. A pipeline is the sequence of changes applied from top to bottom.',
    steps: [
      ['Start with one step', 'Open a project image, choose Preprocess and add Brightness / Contrast. Adjust one value at a time and watch the result.'],
      ['Compare the effect', 'Use Show original to compare, or toggle a step off and on. Try adding Grayscale and use the arrows to change the order of the steps.'],
      ['Check the boxes', 'Boxes move with the image when you crop, flip, resize or rotate it. The panel says when a box is cut off or no longer in the image. Your saved boxes do not change.'],
      ['Process the whole folder', 'Under Run on folder, choose where to save (a writable directory or any folder) and Run on all images. The copies go into a new numbered folder. You can also use Output to rename, organize and export processed images and labels to a folder or ZIP.'],
      ['Save a recipe', 'Choose Save as new and name the steps. Pick the recipe again later in this project, and use Save to store changes as its next version. The Version list opens earlier ones; Save as latest version brings one back.'],
      ['Return to labeling', 'Switch to Annotate to see the original image. Switch back to Preprocess to continue adjusting the preview.'],
    ],
    note: 'Results come from the same Python steps later tools will use. Original files stay untouched, and steps you have not saved as a recipe reset when you leave the editor. The practice sample only approximates some steps.',
    action: 'Open Editor', path: '/annotation?panel=preprocess', project: true, tab: 'editor',
  },
  {
    id: 'graph', label: 'Graph', title: 'Map models to directories',
    intro: 'A graph is a diagram of your project. Each item represents a model or directory. Lines describe how the items relate.',
    steps: [
      ['Add items', 'Choose Add model and Add directory. If the menus are empty, assign items in Overview first.'],
      ['Draw a relationship', 'Pick a connection type such as Trains on. Drag from a connection point on the model to the directory containing its training images.'],
      ['Organize the diagram', 'Drag items into position or choose Arrange to line them up in two columns.'],
    ],
    note: 'Connections describe an idea. Drawing them never starts training or moves files. Graphs are saved with the project as you edit.',
    action: 'Open Graph', path: '/graph', project: true, tab: 'graph',
  },
  {
    id: 'settings', label: 'Settings', title: 'Customize your workspace',
    intro: 'Settings in the main menu apply across projects in this browser. Each project also has its own Settings tab.',
    steps: [
      ['Set your preferences', 'Pick an accent color, reduce motion or change the order of project cards. Changes save automatically.'],
      ['Expand Advanced settings', 'Choose the distance between graph dots and enable snapping to align nodes while dragging. Browser-only speed test skips YOLO timing the next time you run a test on Device.'],
      ['Set up one project', 'Open a project and choose Settings in its top bar. Customize Workflow & tabs (starting point, visible tabs, tool panels, step order and starting page), edit project details or choose a default image directory.'],
    ],
    note: 'Restore defaults resets app preferences only. Your projects, workflow choices, directory choices, device permissions and speed test results stay intact.',
    action: 'Open Settings', path: '/settings',
  },
  {
    id: 'agent', label: 'Connect an agent', title: 'Ask an agent about your projects',
    intro: 'An agent app on this computer, such as Claude Code or Claude Desktop, can look through your projects and training runs, check what a dataset export would hold, and, if you allow it, train models and propose exports.',
    steps: [
      ['Turn access on', 'Open Settings and, under Agent access, read what is shared and choose Look only, or Look and train to also let it start, cancel and publish training and propose a dataset export. It is off until you do.'],
      ['Set up the agent app', 'Copy the command for Claude Code, or the settings for Claude Desktop, from the same place. They are made for this computer.'],
      ['Ask a question', 'With S.C.O.P.E. running, try “Which projects do I have, and how many images are in each?” A folder is only counted after you have opened it once in Annotation & Preprocessing.'],
      ['Review a proposed export', 'An export the agent proposes waits on the project’s Overview for half an hour. Choose Review & choose folder, pick where to save and press Export, or choose Dismiss. Nothing is written before that.'],
    ],
    note: 'With a cloud model, names, counts and cleaned training logs leave this computer; pictures and full paths are not sent. Choose Off to stop access at once.',
    action: 'Open Settings', path: '/settings',
  },
  {
    id: 'limits', label: 'Saving & limits', title: 'Know what stays saved',
    intro: 'Before working with a dataset, check which parts of the app keep your changes.',
    steps: [
      ['Saved projects and preferences', 'Projects, their assignments and annotations on real images are saved to a local database. App preferences, device permissions and the last speed test are saved in this browser.'],
      ['Temporary tools', 'Practice boxes and unsaved preprocessing steps are temporary. Draft recovery for interrupted annotation saves is available in the same tab. To use your labels elsewhere, open Export and choose Training dataset if shown. Earlier training datasets are listed there.'],
      ['Training runs', 'Runs are saved on this computer. A run continues if you close the page, and History keeps it. A stopped run can be resumed if it finished at least one epoch. Deleting a run or its project moves the run’s folder to the Trash.'],
      ['Moving your data', 'Projects, training runs and agent access are kept together in one workspace folder, data/.scope unless you choose another. If you move it, S.C.O.P.E. asks where it went and offers Locate workspace, Restore backup or Create new workspace. It never starts an empty database in its place. A run made before a move can’t be resumed yet.'],
    ],
    note: 'For projects made before the local database, open your original browser profile and address and use Review browser import.',
    action: 'Open Projects', path: '/',
  },
]

const guidePath = (topic: Topic) => topic === topics[0] ? '/guide' : `/guide/${topic.id}`

function OpenTool({ topic }: { topic: Topic }) {
  const projects = useProjectsStore((s) => s.projects)
  const [selected, setSelected] = useState('')
  const project = projects.find((p) => p.id === selected) ?? projects[0]
  const needsProject = topic.project && !project
  const hiddenInProject = Boolean(project && topic.tab && !isTabVisible(project, topic.tab))
  const path = topic.project
    ? (project ? (hiddenInProject ? `/project/${project.id}/settings#workflow-tabs` : `/project/${project.id}${topic.path}`) : '/')
    : topic.path

  return (
    <div className="flex flex-wrap items-center gap-3">
      {topic.project && project && (
        <select aria-label="Project" value={project.id} onChange={(e) => setSelected(e.target.value)} className={`${inputField} max-w-full truncate`}>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      )}
      {needsProject && <span className="text-sm text-muted">Create a project to try this tool.</span>}
      {hiddenInProject && <span className="text-sm text-muted">This tab is hidden in {project?.name}’s workflow.</span>}
      <Link to={path} target="_blank" rel="noopener noreferrer" className={btnPrimary}>
        {needsProject ? 'Open Projects' : hiddenInProject ? 'Open Workflow & tabs' : topic.action}
        <ExternalLinkIcon className="shrink-0" width={15} height={15} />
        <span className="sr-only"> (opens in a new tab)</span>
      </Link>
    </div>
  )
}

export function GuidePage() {
  const { topic: id = 'start' } = useParams()
  const navigate = useNavigate()
  const index = topics.findIndex((item) => item.id === id)
  const topic = topics[index]
  const previous = topics[index - 1]
  const next = topics[index + 1]
  const heading = useFocusHeading(id)
  usePageTitle(`${topic?.label ?? 'User guide'} · S.C.O.P.E.`)
  if (!topic) return <Navigate to="/guide" replace />

  return (
    <div className="grid items-start gap-6 md:grid-cols-[14rem_minmax(0,1fr)] md:gap-10">
      <div className="min-w-0">
        <h1 className="mb-4 text-xl font-semibold tracking-tight">User guide</h1>
        <nav aria-label="Guide topics" className="hidden space-y-1 md:block">
          {topics.map((item, i) => (
            <Link key={item.id} to={guidePath(item)} aria-current={item === topic ? 'page' : undefined}
              className="flex items-center gap-3 rounded-md px-3 py-2 text-sm text-muted hover:bg-white/5 hover:text-fg aria-[current=page]:bg-white/10 aria-[current=page]:text-fg">
              <span className={`text-xs tabular-nums ${item === topic ? 'text-accent-soft' : 'text-faint'}`}>{String(i + 1).padStart(2, '0')}</span>
              {item.label}
            </Link>
          ))}
        </nav>
        <select aria-label="Guide topic" className={`${inputField} w-full md:hidden`} value={index}
          onChange={(e) => navigate(guidePath(topics[Number(e.target.value)]))}>
          {topics.map((item, i) => <option key={item.id} value={i}>{item.label}</option>)}
        </select>
      </div>
      <article className="min-w-0">
        <div className="rounded-lg border border-line bg-panel p-5 sm:p-8">
          <p className="text-xs font-medium text-accent-soft">Topic {index + 1} of {topics.length}</p>
          <h2 ref={heading} tabIndex={-1} className="mt-2 text-xl font-semibold tracking-tight outline-none">{topic.title}</h2>
          <p className="mt-2 max-w-prose text-sm leading-6 text-muted">{topic.intro}</p>
          <ol className="my-6 space-y-5 border-y border-line py-6">
            {topic.steps.map(([title, body], i) => (
              <li key={title} className="flex gap-3">
                <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-accent/15 text-xs font-medium text-accent-soft">{i + 1}</span>
                <div>
                  <h3 className="text-sm font-semibold leading-6">{title}</h3>
                  <p className="mt-1 max-w-prose text-sm leading-6 text-muted">{body}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="mb-5 border-l-2 border-accent pl-3 text-sm leading-6 text-muted">{topic.note}</p>
          <OpenTool topic={topic} />
        </div>
        <nav aria-label="Guide navigation" className="mt-4 flex justify-between gap-4 text-sm text-muted">
          {previous && <Link to={guidePath(previous)} className="flex items-center gap-2 hover:text-fg"><ArrowLeftIcon />Previous</Link>}
          <Link to={guidePath(next ?? topics[0])} className="ml-auto flex items-center gap-2 text-right hover:text-fg">
            {next ? `Next · ${next.label}` : 'Back to start'} <ArrowRightIcon className="shrink-0" />
          </Link>
        </nav>
      </article>
    </div>
  )
}
