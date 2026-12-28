import { models } from '../../data/models'

export const modelName = (id: string) => models.find((model) => model.id === id)?.name ?? id
export const when = (date: string) => new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
