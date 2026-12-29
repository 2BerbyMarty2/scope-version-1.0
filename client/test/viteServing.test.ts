import { fileURLToPath } from 'node:url'
import { isFileLoadingAllowed, resolveConfig } from 'vite'
import { expect, test } from 'vitest'

const repo = (relative: string) => fileURLToPath(new URL('../../' + relative, import.meta.url))

test('the dev server serves the app and nothing of a workspace', async () => {
  const config = await resolveConfig({ configFile: repo('client/vite.config.ts'), logLevel: 'silent' }, 'serve')
  const allowed = (file: string) => isFileLoadingAllowed(config, file)
  for (const file of ['client/src/main.tsx', 'shared/src/types.ts', 'model-info/README.md']) {
    expect(allowed(repo(file)), file).toBe(true)
  }
  for (const file of [
    'data/.scope/projects.sqlite', 'data/.scope/agent.json', 'data/.scope/workspace.json', '.scope-workspace.json',
    'data/elsewhere/runs/a/status.json', 'other/projects.sqlite',
  ]) {
    expect(allowed(repo(file)), file).toBe(false)
  }
  expect(allowed('/somewhere/outside/workspace.json')).toBe(false)
})
