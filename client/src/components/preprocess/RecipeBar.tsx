import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { parseSteps, type PipelineStep } from '@scope/shared/preprocessSteps'
import type { Recipe, RecipeRevision, RecipeStep } from '@scope/shared/recipe'
import { projectRequest } from '../../store/projects'
import { btnDanger, btnPrimary, btnSecondary, inputField } from '../../styles'
import { Dialog } from '../ui/Dialog'
import { Dropdown, type DropdownOption } from '../ui/Dropdown'
import { MoreIcon } from '../ui/icons'

interface RecipeBarProps {
  children: ReactNode
  /** Rendered inside the non-scrolling header below the recipe bar (e.g. Original / Preview compare). */
  headerExtra?: ReactNode
  projectId: string
  steps: PipelineStep[]
  onStepsChange: (steps: PipelineStep[]) => void
  // The recipe the steps came from. Kept by the editor, because this panel unmounts with its tab.
  recipe: Recipe | undefined
  onRecipeChange: (recipe: Recipe | undefined) => void
}

const toRecipeSteps = (steps: PipelineStep[]): RecipeStep[] => steps.map(({ op, enabled, params }) => ({ op, enabled, params }))
const menuItem =
  'w-full cursor-pointer rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-white/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft disabled:cursor-default disabled:opacity-40'

export function RecipeBar({ children, headerExtra, projectId, steps, onStepsChange, recipe, onRecipeChange }: RecipeBarProps) {
  const [recipes, setRecipes] = useState<Recipe[]>()
  const [dialog, setDialog] = useState<'new' | 'rename' | 'delete'>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const nameId = useId()
  const actionsMenuId = useId()
  const actionsBtnRef = useRef<HTMLButtonElement>(null)
  const actionsMenuRef = useRef<HTMLDivElement>(null)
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
    const menu = actionsMenuRef.current
    if (!menu) return
    function place(event: Event) {
      const button = actionsBtnRef.current
      if (!button || (event as ToggleEvent).newState !== 'open') return
      const box = button.getBoundingClientRect()
      const width = 168
      menu!.style.width = `${width}px`
      menu!.style.left = `${Math.max(8, box.right - width)}px`
      menu!.style.top = `${box.bottom + 6}px`
    }
    menu.addEventListener('beforetoggle', place)
    return () => menu.removeEventListener('beforetoggle', place)
  }, [recipeId])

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

  function chooseVersion(value: string) {
    const revision = Number(value)
    if (!Number.isFinite(revision)) return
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

  const open = (next: typeof dialog) => {
    actionsMenuRef.current?.hidePopover()
    setError('')
    setDialog(next)
  }

  const recipeOptions: DropdownOption[] = [
    { value: '', label: recipes?.length === 0 ? 'No saved recipes' : 'No saved recipe' },
    ...(recipes?.map(({ id, name, revision }) => ({
      value: id,
      label: name,
      meta: `v${revision}`,
    })) ?? []),
    ...(recipe && !recipes?.some(({ id }) => id === recipe.id) ? [{ value: recipe.id, label: recipe.name, meta: `v${recipe.revision}` }] : []),
  ]

  const versionOptions: DropdownOption[] = recipe && recipe.revision > 1 ? [
    ...((shown === undefined || !revisions)
      ? [{ value: String(shown ?? ''), label: revisions ? 'Unsaved changes' : loadedHistory ? 'Not available' : 'Loading…', disabled: true }]
      : []),
    ...(revisions?.map(({ revision, savedAt }) => ({
      value: String(revision),
      label: `Version ${revision}${revision === recipe.revision ? ' (latest)' : ''}`,
      description: new Date(savedAt).toLocaleString(),
    })) ?? []),
  ] : []

  const statusText = !recipe
    ? (steps.length ? 'Unsaved steps' : 'Add steps, then save as a recipe.')
    : earlier
      ? `Viewing v${shown} · latest is v${recipe.revision}`
      : `v${recipe.revision}${changed ? ' · unsaved changes' : ' · saved'}`

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Non-scrolling top header: Recipe row + optional Version + Compare strip */}
      <div className="shrink-0 space-y-2 border-b border-line p-3">
        <div className="flex items-center gap-1.5">
          <div className="min-w-0 flex-1">
            <Dropdown
              options={recipeOptions}
              value={recipe?.id ?? ''}
              onChange={choose}
              label="Recipe"
              disabled={!recipes || busy}
              size="sm"
              className="w-full"
            />
          </div>

          {recipe ? (
            <>
              <button
                type="button"
                disabled={busy || !changed || !steps.length}
                onClick={() => void save()}
                title={earlier ? 'Save as latest version' : 'Save changes'}
                className="shrink-0 cursor-pointer rounded-md border border-line bg-field px-2.5 py-1.5 text-xs font-medium text-fg transition-colors hover:bg-line focus-visible:outline-2 focus-visible:outline-accent-soft disabled:cursor-default disabled:opacity-40"
              >
                {earlier ? 'Save latest' : 'Save'}
              </button>
              <button
                ref={actionsBtnRef}
                type="button"
                popoverTarget={actionsMenuId}
                aria-label="Recipe actions"
                title="Recipe actions"
                disabled={busy}
                className="grid size-[30px] shrink-0 cursor-pointer place-items-center rounded-md border border-line bg-field text-muted transition-colors hover:bg-line hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft disabled:opacity-40"
              >
                <MoreIcon width={14} height={14} />
              </button>
              <div
                ref={actionsMenuRef}
                id={actionsMenuId}
                popover="auto"
                className="fixed m-0 rounded-lg border border-line bg-canvas p-1 text-fg shadow-2xl"
              >
                <button type="button" disabled={busy || !steps.length} className={menuItem} onClick={() => open('new')}>
                  Save as new…
                </button>
                <button type="button" disabled={busy} className={menuItem} onClick={() => open('rename')}>
                  Rename…
                </button>
                <button type="button" disabled={busy} className={`${menuItem} text-danger-soft hover:bg-danger/15`} onClick={() => open('delete')}>
                  Delete recipe…
                </button>
              </div>
            </>
          ) : (
            <button
              type="button"
              disabled={busy || !steps.length}
              onClick={() => open('new')}
              className="shrink-0 cursor-pointer rounded-md border border-line bg-field px-2.5 py-1.5 text-xs font-medium text-fg transition-colors hover:bg-line focus-visible:outline-2 focus-visible:outline-accent-soft disabled:cursor-default disabled:opacity-40"
            >
              Save new
            </button>
          )}
        </div>

        {recipe && recipe.revision > 1 && (
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-[11px] text-faint">Version</span>
            <div className="min-w-0 flex-1">
              <Dropdown
                options={versionOptions}
                value={String(shown ?? '')}
                onChange={chooseVersion}
                label="Recipe version"
                disabled={!revisions || busy}
                size="sm"
                className="w-full"
              />
            </div>
          </div>
        )}

        {loadedHistory?.error && <p role="alert" className="text-xs text-danger-soft">{loadedHistory.error}</p>}
        {error && !dialog && <p role="alert" className="text-xs text-danger-soft">{error}</p>}

        {headerExtra ? (
          headerExtra
        ) : (
          <p role="status" className="text-[11px] text-faint">{statusText}</p>
        )}

        {headerExtra && (changed || earlier) && (
          <p role="status" className="text-[11px] text-faint">{statusText}</p>
        )}
      </div>

      {/* Middle scrollable pipeline spine */}
      <div className="min-h-24 max-h-[55vh] flex-1 overflow-y-auto px-3 py-3 lg:max-h-none lg:[scrollbar-width:thin]">
        {children}
      </div>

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
