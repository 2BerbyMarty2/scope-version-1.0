import { DatasetExport } from '../../components/export/DatasetExport'
import { ProjectDirectories } from '../../components/ProjectDirectories'
import { ProjectModels } from '../../components/ProjectModels'
import { TabPlaceholder } from '../../components/TabPlaceholder'
import { useProject } from './useProject'

export function OverviewTab() {
  const project = useProject()

  return (
    <div className="flex flex-col gap-8">
      {(project.description || project.purpose || !!project.tags?.length) && (
        <section aria-label="Project details" className="space-y-3 rounded-lg border border-line bg-panel p-4">
          <h2 className="text-base font-semibold">Project details</h2>
          {project.description && <p className="whitespace-pre-wrap break-words text-sm text-muted">{project.description}</p>}
          {project.purpose && <p className="break-words text-sm text-muted"><strong className="text-fg">Purpose</strong> {project.purpose}</p>}
          {!!project.tags?.length && (
            <ul aria-label="Tags" className="flex flex-wrap gap-2">
              {project.tags.map((tag) => <li key={tag} className="rounded-md bg-field px-2 py-1 text-xs text-muted">{tag}</li>)}
            </ul>
          )}
        </section>
      )}
      <ProjectModels project={project} />
      <ProjectDirectories project={project} />
      <DatasetExport project={project} />
      <TabPlaceholder title="Overview" description="The rest of the project dashboard will go here." />
    </div>
  )
}
