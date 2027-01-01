// Selection offsets and maxLength use UTF-16 code units, like the input itself.
export function insertToken(pattern: string, token: string, start: number, end: number) {
  const next = pattern.slice(0, start) + token + pattern.slice(end)
  if (next.length > 120) return undefined
  return { pattern: next, caret: start + token.length }
}
