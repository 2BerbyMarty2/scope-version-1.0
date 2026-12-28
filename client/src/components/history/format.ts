import { models } from '../../data/models'

export const modelName = (id: string) => models.find((model) => model.id === id)?.name ?? id
export const when = (date: string) => new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
export const formatBytes = (bytes: number | null) =>
  bytes === null ? 'size unknown' : bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
