import { useEffect, useId, useState, type FormEvent } from 'react'
import type { Recipe, RecipeRevision, RecipeStep } from '@scope/shared/recipe'
import { projectRequest } from '../../store/projects'
import { btnDanger, btnPrimary, btnSecondary, inputField } from '../../styles'
import { Dialog } from '../ui/Dialog'
import { parseSteps, type PipelineStep } from '@scope/shared/preprocessSteps'

interface RecipeBarProps {
  projectId: string
  steps: PipelineStep[]
  onStepsChange: (steps: PipelineStep[]) => void
  // The recipe the steps came from. Kept by the editor, because this panel unmounts with its tab.
  recipe: Recipe | undefined
  onRecipeChange: (recipe: Recipe | undefined) => void
}

const toRecipeSteps = (steps: PipelineStep[]): RecipeStep[] => steps.map(({ op, enabled, params }) => ({ op, enabled, params }))
const smallButton = `${btnSecondary} px-2 py-1 text-xs`

export function RecipeBar({ projectId, steps, onStepsChange, recipe, onRecipeChange }: RecipeBarProps) {
  const [recipes, setRecipes] = useState<Recipe[]>()
  const [dialog, setDialog] = useState<'new' | 'rename' | 'delete'>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const selectId = useId()
  const nameId = useId()
  const versionId = useId()
  const base = `/${encodeURIComponent(projectId)}/recipes`
  // Settings are compared in one fixed order, whatever order they were edited or stored in.
  const canonical = (list: unknown) => JSON.stringify(parseSteps(list))
  const current = canonical(toRecipeSteps(steps))
  const changed = recipe ? current !== canonical(recipe.steps) : steps.length > 0
  // Which saved version the steps show is worked out from the steps, so it survives this panel unmounting.
  // `picked` only settles which one when several versions have the same steps.
  const [picked, setPicked] = useState<number>()
  const [history, setHistory] = useState<{ key: string; list?: RecipeRevision[]; error?: string }>()
  const recipeId = recipe?.id
  const latest = recipe?.revision
  const historyKey = `${base}/${recipeId}/${latest}`
  const loadedHistory = recipe && history?.key === historyKey ? history : undefined
  const revisions = loadedHistory?.list?.filter((entry) => entry.revision <= recipe!.revision)
  const matches = revisions?.filter((entry) => canonical(entry.steps) === current) ?? []
  const shown = matches.find((entry) => entry.revision === picked)?.revision ?? (changed ? matches[0]?.revision : latest)
  const earlier = shown !== undefined && latest !== undefined && shown < latest
  // Steps that are in no saved version would be lost by loading others.
  const unsaved = changed && shown === undefined

  useEffect(() => {
    if (!recipeId) return
    let active = true
    const key = `${base}/${recipeId}/${latest}`
    projectRequest<RecipeRevision[]>(`${base}/${recipeId}/revisions`).then(
      (list) => { if (active) setHistory({ key, list }) },
      (failure: unknown) => { if (active) setHistory({ key, error: failure instanceof Error ? failure.message : 'Could not load earlier versions.' }) },
    )
    return () => { active = false }
  }, [base, recipeId, latest])

  useEffect(() => {
    let active = true
    projectRequest<Recipe[]>(base).then(
      (list) => { if (active) setRecipes(list) },
      (failure: unknown) => { if (active) setError(failure instanceof Error ? failure.message : 'Could not load recipes.') },
    )
    return () => { active = false }
  }, [base])

  async function perform(action: () => Promise<Recipe | undefined>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      onRecipeChange(await action())
      setDialog(undefined)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save the recipe.')
    }
    try {
      const list = await projectRequest<Recipe[]>(base)
      setRecipes(list)
    } catch {
      // The list keeps what it had. The action's own message says what went wrong.
    }
    setBusy(false)
  }

  // Puts saved steps in the editor, after asking about any that would be lost. False when it did not.
  function load(saved: RecipeStep[]) {
    if (unsaved && !window.confirm('Discard the unsaved changes to these steps?')) return false
    setError('')
    const loaded = parseSteps(saved)
    if (!loaded) {
      setError('These saved steps include some this app does not have.')
      return false
    }
    onStepsChange(loaded.map((step) => ({ ...step, id: crypto.randomUUID() })))
    return true
  }

  function choose(id: string) {
    const next = recipes?.find((entry) => entry.id === id)
    if (!load(next?.steps ?? [])) return
    setPicked(undefined)
    onRecipeChange(next)
  }

  function chooseVersion(revision: number) {
    const entry = revisions?.find((item) => item.revision === revision)
    if (entry && load(entry.steps)) setPicked(revision)
  }

  const save = () => perform(async () => {
    setPicked(undefined)
    try {
      return await projectRequest<Recipe>(`${base}/${encodeURIComponent(recipe!.id)}`, 'PATCH', { revision: recipe!.revision, steps: toRecipeSteps(steps) })
    } catch (failure) {
      // Changed or deleted in another tab: let go of it, so these steps can be saved under a new name.
      const list = await projectRequest<Recipe[]>(base)
      if (list.find((entry) => entry.id === recipe!.id)?.revision !== recipe!.revision) onRecipeChange(undefined)
      throw failure
    }
  })

  function submitName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name') ?? '').trim()
    if (!name) return setError('Give the recipe a name.')
    void perform(() => dialog === 'rename'
      ? projectRequest<Recipe>(`${base}/${encodeURIComponent(recipe!.id)}`, 'PATCH', { name }).then((saved) => ({ ...recipe!, name: saved.name }))
      : projectRequest<Recipe>(base, 'POST', { name, steps: toRecipeSteps(steps) }))
  }

  const open = (next: typeof dialog) => { setError(''); setDialog(next) }

  return (
    <div className="space-y-2 border-b border-line pb-3">
      <label htmlFor={selectId} className="block text-xs font-medium text-muted">Recipe</label>
      <select id={selectId} className={`${inputField} w-full truncate`} disabled={!recipes || busy} value={recipe?.id ?? ''} onChange={(e) => choose(e.target.value)}>
        <option value="">{recipes?.length === 0 ? 'No saved recipes' : 'None'}</option>
        {recipes?.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        {recipe && !recipes?.some(({ id }) => id === recipe.id) && <option value={recipe.id}>{recipe.name}</option>}
      </select>
      {recipe && recipe.revision > 1 && (
        <>
          <label htmlFor={versionId} className="block text-xs font-medium text-muted">Version</label>
          <select id={versionId} className={`${inputField} w-full truncate`} disabled={!revisions || busy} value={shown ?? ''} onChange={(e) => chooseVersion(Number(e.target.value))}>
            {(shown === undefined || !revisions) && <option value={shown ?? ''}>{revisions ? 'Unsaved changes' : loadedHistory ? 'Not available' : 'Loading…'}</option>}
            {revisions?.map(({ revision, savedAt }) => (
              <option key={revision} value={revision}>
                {`Version ${revision}${revision === recipe.revision ? ' (latest)' : ''} · ${new Date(savedAt).toLocaleString()}`}
              </option>
            ))}
          </select>
          {loadedHistory?.error && <p role="alert" className="text-sm text-danger-soft">{loadedHistory.error}</p>}
        </>
      )}
      <p role="status" className="text-xs text-muted">
        {!recipe ? (steps.length ? 'These steps are not saved.' : 'Add steps, then save them as a recipe.')
          : earlier ? `Viewing version ${shown}. The latest is version ${recipe.revision}.`
            : `Version ${recipe.revision}${changed ? ' · unsaved changes' : ' · saved'}`}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {recipe && <button type="button" className={smallButton} disabled={busy || !changed || !steps.length} onClick={() => void save()}>{earlier ? 'Save as latest version' : 'Save'}</button>}
        <button type="button" className={smallButton} disabled={busy || !steps.length} onClick={() => open('new')}>Save as new</button>
        {recipe && <button type="button" className={smallButton} disabled={busy} onClick={() => open('rename')}>Rename</button>}
        {recipe && <button type="button" className={smallButton} disabled={busy} onClick={() => open('delete')}>Delete</button>}
      </div>
      {error && !dialog && <p role="alert" className="text-sm text-danger-soft">{error}</p>}

      <Dialog open={dialog === 'new' || dialog === 'rename'} onClose={() => setDialog(undefined)} title={dialog === 'rename' ? 'Rename recipe' : 'Save as a recipe'}>
        <form onSubmit={submitName} className="mt-4 flex flex-col gap-3">
          <label htmlFor={nameId} className="text-sm font-medium">Name</label>
          <input id={nameId} name="name" autoFocus maxLength={60} defaultValue={dialog === 'rename' ? recipe?.name : ''} placeholder="e.g. Bright outdoor photos" className={inputField} />
          {error && <p role="alert" className="text-sm text-danger-soft">{error}</p>}
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" className={btnSecondary} onClick={() => setDialog(undefined)}>Cancel</button>
            <button type="submit" disabled={busy} className={btnPrimary}>{dialog === 'rename' ? 'Rename' : 'Save recipe'}</button>
          </div>
        </form>
      </Dialog>
      <Dialog open={dialog === 'delete'} onClose={() => setDialog(undefined)} title="Delete recipe?">
        <p className="mt-3 text-sm text-muted">
          <span className="font-medium text-fg">{recipe?.name}</span> and its earlier versions will be deleted. This can’t be undone. The steps stay in the editor.
        </p>
        {error && <p role="alert" className="mt-3 text-sm text-danger-soft">{error}</p>}
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={() => setDialog(undefined)}>Cancel</button>
          <button type="button" disabled={busy} className={btnDanger}
            onClick={() => void perform(() => projectRequest(`${base}/${encodeURIComponent(recipe!.id)}`, 'DELETE').then(() => undefined))}>Delete</button>
        </div>
      </Dialog>
    </div>
  )
}
