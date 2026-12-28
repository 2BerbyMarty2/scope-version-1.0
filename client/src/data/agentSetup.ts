import type { AgentSetup } from '@scope/shared/agentSchema'

// The two ways of telling an agent app about S.C.O.P.E.: a command for Claude Code and a block of
// settings for Claude Desktop.

// Quoted for a POSIX shell, or for PowerShell on Windows. Both take text in single quotes as it is.
export function quote(value: string, windows: boolean): string {
  if (/^[\w./:=+-]+$/.test(value) || (windows && /^[\w.\\/:=+-]+$/.test(value))) return value
  // PowerShell doubles a quote, curly ones included; a POSIX shell closes the text around it.
  return `'${windows ? value.replace(/['‘’‚‛]/g, '$&$&') : value.replaceAll("'", "'\\''")}'`
}

export function claudeCodeCommand({ node, program, env, windows }: AgentSetup): string {
  const q = (value: string) => quote(value, windows)
  // -e takes several values, so it has to come after the name.
  const variables = Object.entries(env).flatMap(([name, value]) => ['-e', q(`${name}=${value}`)])
  return ['claude mcp add --scope user scope', ...variables, '--', q(node), q(program)].join(' ')
}

export function claudeDesktopConfig({ node, program, env }: AgentSetup): string {
  const scope = { command: node, args: [program], ...(Object.keys(env).length > 0 && { env }) }
  return JSON.stringify({ mcpServers: { scope } }, null, 2)
}
