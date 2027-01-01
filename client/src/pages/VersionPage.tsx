import { useMemo, useState } from 'react'
import {
  APP_FEATURES,
  APP_FULL_NAME,
  APP_NAME,
  APP_RELEASE_DATE,
  APP_RELEASES,
  APP_VERSION,
  NEXT_RELEASE,
  type FeatureState,
} from '@scope/shared/appInfo'
import { CheckIcon } from '../components/ui/icons'
import { useFocusHeading } from '../hooks/useFocusHeading'
import { usePageTitle } from '../hooks/usePageTitle'

type FilterState = 'all' | FeatureState

const STATE_META: Record<FeatureState, { label: string; badgeClass: string }> = {
  available: {
    label: 'Available',
    badgeClass: 'bg-accent/15 text-accent-soft border border-accent/30',
  },
  partial: {
    label: 'In progress',
    badgeClass: 'bg-warn/15 text-warn border border-warn/30',
  },
  planned: {
    label: 'Planned',
    badgeClass: 'bg-field text-muted border border-line',
  },
}

export function VersionPage() {
  const headingRef = useFocusHeading('version')
  usePageTitle(`Version ${APP_VERSION} · ${APP_NAME}`)

  const [filter, setFilter] = useState<FilterState>('all')

  const counts = useMemo(() => {
    let available = 0
    let partial = 0
    let planned = 0
    for (const f of APP_FEATURES) {
      if (f.state === 'available') available++
      else if (f.state === 'partial') partial++
      else planned++
    }
    return { all: APP_FEATURES.length, available, partial, planned }
  }, [])

  const launchProgress = useMemo(() => {
    const total = NEXT_RELEASE.tasks.length
    const doneTasks = NEXT_RELEASE.tasks.filter((t) => t.done)
    const remainingTasks = NEXT_RELEASE.tasks.filter((t) => !t.done)
    const pct = total > 0 ? Math.round((doneTasks.length / total) * 100) : 0
    return { total, doneTasks, remainingTasks, pct }
  }, [])

  const visibleFeatures = useMemo(
    () => (filter === 'all' ? APP_FEATURES : APP_FEATURES.filter((f) => f.state === filter)),
    [filter],
  )

  const chips: { value: FilterState; label: string; count: number }[] = [
    { value: 'all', label: 'All', count: counts.all },
    { value: 'available', label: 'Available', count: counts.available },
    { value: 'partial', label: 'In progress', count: counts.partial },
    { value: 'planned', label: 'Planned', count: counts.planned },
  ]

  return (
    <div className="flex flex-col gap-10">
      {/* Header / Version summary */}
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-6">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 ref={headingRef} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">
              {APP_NAME}
            </h1>
            <span className="rounded-full border border-accent/40 bg-accent/15 px-2.5 py-0.5 font-mono text-xs font-medium text-accent-soft">
              v{APP_VERSION}
            </span>
            <span className="rounded-full border border-warn/40 bg-warn/10 px-2.5 py-0.5 font-mono text-xs font-medium text-warn">
              Working on v{NEXT_RELEASE.version}
            </span>
          </div>
          <p className="text-sm text-muted">{APP_FULL_NAME}</p>
        </div>
        <div className="flex flex-wrap gap-6 text-xs">
          <div>
            <p className="text-faint">Current version</p>
            <p className="mt-0.5 font-mono font-medium text-fg">v{APP_VERSION}</p>
          </div>
          <div>
            <p className="text-faint">Next launch target</p>
            <p className="mt-0.5 font-mono font-medium text-warn">v{NEXT_RELEASE.version}</p>
          </div>
          <div>
            <p className="text-faint">Last updated</p>
            <p className="mt-0.5 tabular-nums font-medium text-fg">{APP_RELEASE_DATE}</p>
          </div>
        </div>
      </header>

      {/* Launch Target Progress */}
      <section aria-labelledby="launch-target-heading" className="rounded-lg border border-line bg-panel p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h2 id="launch-target-heading" className="text-base font-semibold tracking-tight">
                v{NEXT_RELEASE.version} launch target
              </h2>
              <span className="rounded-full border border-line bg-field px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted">
                {launchProgress.remainingTasks.length} left before launch
              </span>
            </div>
            <p className="text-xs text-muted">{NEXT_RELEASE.summary}</p>
          </div>
          <div className="text-right tabular-nums">
            <p className="text-lg font-semibold text-fg">{launchProgress.pct}%</p>
            <p className="text-[11px] text-faint">
              {launchProgress.doneTasks.length} of {launchProgress.total} completed
            </p>
          </div>
        </div>

        <div
          role="progressbar"
          aria-label={`Progress toward v${NEXT_RELEASE.version} launch`}
          aria-valuenow={launchProgress.doneTasks.length}
          aria-valuemin={0}
          aria-valuemax={launchProgress.total}
          className="mt-4 h-2 w-full overflow-hidden rounded-full bg-field"
        >
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-300"
            style={{ width: `${launchProgress.pct}%` }}
          />
        </div>

        <div className="mt-5 grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <h3 className="text-xs font-medium text-muted">
              Remaining before v{NEXT_RELEASE.version} ({launchProgress.remainingTasks.length})
            </h3>
            <ul className="space-y-1.5">
              {launchProgress.remainingTasks.map((task) => (
                <li key={task.id} className="flex items-start gap-2 text-xs text-fg">
                  <span aria-hidden="true" className="mt-1 size-2 shrink-0 rounded-full border border-warn" />
                  <span>
                    <span className="font-medium text-muted">{task.area}:</span> {task.label}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-medium text-muted">
              Ready for v{NEXT_RELEASE.version} ({launchProgress.doneTasks.length})
            </h3>
            <ul className="space-y-1.5">
              {launchProgress.doneTasks.map((task) => (
                <li key={task.id} className="flex items-start gap-2 text-xs text-muted">
                  <CheckIcon width={13} height={13} className="mt-0.5 shrink-0 text-accent-soft" />
                  <span>
                    <span className="font-medium text-fg">{task.area}:</span> {task.label}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Feature Status */}
      <section aria-labelledby="features-heading" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="features-heading" className="text-base font-semibold tracking-tight">Features</h2>
            <p className="mt-0.5 text-xs text-muted">
              Available in v{APP_VERSION}, plus in-progress and planned capabilities targeted for v{NEXT_RELEASE.version}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter features by status">
            {chips.map((chip) => {
              const active = filter === chip.value
              return (
                <button
                  key={chip.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(chip.value)}
                  className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? 'border-accent bg-accent/15 text-accent-soft'
                      : 'border-line bg-field text-muted hover:border-line-hover hover:text-fg'
                  }`}
                >
                  {chip.label} <span className="ml-0.5 tabular-nums opacity-75">{chip.count}</span>
                </button>
              )
            })}
          </div>
        </div>

        <ul className="grid gap-3 sm:grid-cols-2">
          {visibleFeatures.map((feature) => {
            const meta = STATE_META[feature.state]
            return (
              <li
                key={feature.id}
                className="flex flex-col gap-2 rounded-lg border border-line bg-panel p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-semibold text-fg">{feature.area}</h3>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {feature.state !== 'available' && (
                      <span className="rounded-full border border-line bg-field px-2 py-0.5 font-mono text-[10px] text-faint">
                        v{feature.targetVersion}
                      </span>
                    )}
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}>
                      {meta.label}
                    </span>
                  </div>
                </div>
                <p className="text-xs leading-relaxed text-muted">{feature.summary}</p>
                {feature.remaining && (
                  <p className="mt-auto pt-1 text-[11px] text-faint">
                    <strong className="font-medium text-muted">Target v{feature.targetVersion}:</strong> {feature.remaining}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      </section>

      {/* Release Notes */}
      <section aria-labelledby="releases-heading" className="flex flex-col gap-4 border-t border-line pt-8">
        <div>
          <h2 id="releases-heading" className="text-base font-semibold tracking-tight">Release history</h2>
          <p className="mt-0.5 text-xs text-muted">Version milestones and highlights.</p>
        </div>

        <ol className="flex flex-col gap-4">
          {APP_RELEASES.map((release) => (
            <li key={release.version} className="rounded-lg border border-line bg-panel p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="rounded-full border border-line bg-field px-2.5 py-0.5 font-mono text-xs font-medium text-fg">
                    v{release.version}
                  </span>
                  <h3 className="text-sm font-semibold text-fg">{release.title}</h3>
                </div>
                <span className="text-xs tabular-nums text-faint">{release.date}</span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted">{release.summary}</p>
              <ul className="mt-3 list-disc space-y-1.5 pl-4 text-xs text-muted">
                {release.highlights.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}
