// Takes folders and image names out of text that goes to an agent app: training logs and error
// messages. Ordinary replies never put them in to begin with.

// [folder, placeholder]. The folder may be written with either kind of slash.
export type Folder = [folder: string, placeholder: string]

const SEPARATORS = String.raw`[\\/]+`
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]]/g, '\\$&')

// The folders of a full path (/a/b/, C:\a\, \\server\a\), spaces and all. Not the rest of a placeholder
// or of a relative path, which follow a `>`, a letter or a dot.
const NAME = String.raw`(?:[^\\/\n'":<>|]|(?<=\w)'(?=\w))*`
const ANY_FOLDER = new RegExp(
  String.raw`(?<![\w>.\\/-])(?<!https?:)(?:[A-Za-z]:)?[\\/]+(?=[^\\/\s])(?:${NAME}[\\/]+)+`, 'g')

export function redact(text: string, folders: Folder[], names: string[] = [], user = ''): string {
  // Longest first, so a folder inside another one gets its own placeholder.
  for (const [folder, placeholder] of [...folders].sort((a, b) => b[0].length - a[0].length)) {
    const parts = folder.split(/[\\/]+/).filter(Boolean)
    // A drive or a root alone would take every path with it.
    if (parts.length < 2) continue
    const start = /^[\\/]/.test(folder) ? SEPARATORS : ''
    const windows = !folder.startsWith('/')
    text = text.replace(new RegExp(`${start}${parts.map(escapeRegExp).join(SEPARATORS)}(?![\\w.-])`, windows ? 'gi' : 'g'), placeholder)
  }
  // The pictures of a dataset and their label files, spaces and all.
  text = text.replace(/((?:images|labels)[\\/]+(?:train|val|test)[\\/]+)[^\\/\n:'"]+/g, '$1<file>')
  for (const name of [...names].sort((a, b) => b.length - a.length)) if (name) text = text.replaceAll(name, '<image>')
  text = text.replace(/[^\s\\/'"<>():,=[\]]+\.(?:jpe?g|png|bmp|gif|webp|tiff?)\b/gi, '<image>')
  // Any other full path keeps only its last part. Web addresses stay.
  text = text.replace(ANY_FOLDER, '<path>/')
  // What is left of a home folder whose start was cut off.
  if (user.length >= 3) text = text.replace(new RegExp(`(?<![A-Za-z])${escapeRegExp(user)}(?![A-Za-z])`, 'g'), '<user>')
  return text
}
