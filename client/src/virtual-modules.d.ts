// Provided by vite/model-folders.ts.
declare module 'virtual:model-folders' {
  const folders: {
    // The folder's name, which is the model's id.
    id: string
    files: { name: string; size: number }[]
    // The parsed contents of the folder's model.json, or null if it has none.
    info: unknown
    // Set when model.json exists but isn't valid JSON.
    error: string | null
  }[]
  export default folders
}
