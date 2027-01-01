import { directoryName } from '@scope/shared/directories'
import type { ProjectDirectory } from '@scope/shared/types'
import { Dropdown } from '../ui/Dropdown'
import { FolderIcon } from '../ui/icons'

interface DirectoryMenuProps {
  directories: ProjectDirectory[]
  value: string
  onChange: (id: string) => void
  // The accessible name of the button, e.g. what it is choosing a directory for.
  label: string
  placeholder?: string
  showFolderIcon?: boolean
}

export function DirectoryMenu({ directories, value, onChange, label, showFolderIcon, placeholder = 'Choose a directory…' }: DirectoryMenuProps) {
  const current = directories.find((d) => d.id === value)
  return (
    <Dropdown
      options={directories.map((d) => ({
        value: d.id,
        label: directoryName(d.path),
        description: d.path,
        descriptionMono: true,
        title: d.path,
      }))}
      value={value}
      onChange={onChange}
      label={label}
      placeholder={placeholder}
      title={current?.path}
      icon={showFolderIcon ? <FolderIcon width={16} height={16} className="text-muted" /> : undefined}
      align="right"
      menuWidth={320}
      className="w-full"
    />
  )
}
