import { useEffect, useRef, useState } from 'react'
import { imageUrl, requestProjectImage } from '../../api/images'
import { CheckIcon, ChevronDownIcon } from '../ui/icons'
import type { ImageSelection, ProjectImage } from './ProjectImageList'

interface Props {
  selected: ImageSelection
  displayedName?: string
  project: string
  directory: string
  disabled: boolean
  total: number
  reviewVersion: number
  onSelect: (selection: ImageSelection) => void
  onWindowImages?: (images: ProjectImage[]) => void
  step: (delta: -1 | 1) => void
}

// Load a window around the open file independently of the review queue.
// Keep it while stepping within the window to avoid reloading thumbnails,
// and refresh statuses whenever reviewVersion changes.
export function Filmstrip({
  selected,
  displayedName,
  project,
  directory,
  disabled,
  total,
  reviewVersion,
  onSelect,
  onWindowImages,
  step,
}: Props) {
  const [images, setImages] = useState<ProjectImage[]>([])
  const [error, setError] = useState('')
  const strip = useRef<HTMLDivElement>(null)
  const loadedReviewVersion = useRef(-1)
  const reportWindow = useRef(onWindowImages)
  reportWindow.current = onWindowImages
  const { name, grant, index } = selected
  const at = images.findIndex((item) => item.name === name)
  const covered = at !== -1 && images[at].index === index && (at >= 4 || images[0].index === 0) &&
    (at < images.length - 4 || images.at(-1)?.index === total - 1)
  const windowStart = covered ? images[0].index : Math.max(0, index - 10)

  useEffect(() => {
    if (covered && loadedReviewVersion.current === reviewVersion) {
      setError('')
      return
    }
    const controller = new AbortController()
    setError('')
    void requestProjectImage<{ images: ProjectImage[] }>('list', {
      grant, project, directory, filter: 'all', offset: String(windowStart),
    }, { signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted) {
        loadedReviewVersion.current = reviewVersion
        setImages(result.images)
        reportWindow.current?.(result.images)
      }
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not load thumbnails.')
    })
    return () => controller.abort()
  }, [grant, project, directory, index, covered, windowStart, reviewVersion])

  useEffect(() => {
    const list = strip.current
    const current = list?.querySelector<HTMLElement>('[data-requested="true"]') ?? list?.querySelector<HTMLElement>('[aria-current="true"]')
    if (list && current) list.scrollLeft = current.offsetLeft - (list.clientWidth - current.offsetWidth) / 2
  }, [name, images])

  return (
    <div role="group" aria-label="Image filmstrip" className="flex h-16 w-full items-center gap-1 border-t border-line bg-canvas/70 px-1.5 sm:h-[72px]">
      <button
        type="button"
        aria-label="Previous image"
        title="Previous image (A)"
        aria-keyshortcuts="A"
        disabled={disabled || index === 0}
        onClick={() => step(-1)}
        className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted transition-colors hover:bg-field hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft disabled:cursor-default disabled:opacity-25"
      >
        <ChevronDownIcon width={16} height={16} className="rotate-90" />
      </button>

      <div className="relative min-w-0 flex-1 overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 z-10 w-5 bg-gradient-to-r from-canvas/90 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 z-10 w-5 bg-gradient-to-l from-canvas/90 to-transparent"
        />

        <div ref={strip} className="flex items-center gap-1.5 overflow-x-auto px-2 py-1.5 [scrollbar-width:none]">
          {error && <p role="alert" className="text-xs text-danger-soft">{error}</p>}
          {!error && images.map((item) => {
            const params = { grant, name: item.name, revision: item.revision }
            const isRequested = item.name === name
            const isDisplayed = displayedName ? item.name === displayedName : isRequested
            const isPending = isRequested && !isDisplayed
            const isReviewed = item.review === 'reviewed' || item.review === 'empty'
            const needsCheck = item.review === 'check'
            return (
              <button
                key={item.name}
                type="button"
                title={isPending ? `Loading ${item.name}…` : item.name}
                aria-current={isDisplayed || undefined}
                data-requested={isRequested || undefined}
                data-pending={isPending || undefined}
                disabled={disabled}
                onClick={() => onSelect({ ...params, index: item.index })}
                className={`group relative h-12 w-16 shrink-0 cursor-pointer overflow-hidden rounded-md bg-field transition-all focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-soft sm:h-14 sm:w-[74px] ${
                  isDisplayed
                    ? 'opacity-100 ring-2 ring-accent-soft shadow-sm'
                    : isPending
                      ? 'opacity-95 ring-2 ring-accent-soft/60 ring-offset-1 ring-offset-canvas'
                      : 'opacity-70 ring-1 ring-line hover:opacity-100 hover:ring-line-hover'
                }`}
              >
                <img alt={item.name} src={imageUrl('thumbnail', params)} loading="lazy" className="size-full object-cover" />
                {isReviewed && (
                  <span
                    aria-hidden="true"
                    className="absolute right-1 top-1 grid size-3.5 place-items-center rounded-full bg-canvas/85 text-accent-soft"
                  >
                    <CheckIcon width={9} height={9} strokeWidth={2.75} />
                  </span>
                )}
                {needsCheck && (
                  <span
                    aria-hidden="true"
                    className="absolute right-1 top-1 size-2 rounded-full bg-warn ring-2 ring-canvas"
                  />
                )}
                <span
                  aria-hidden="true"
                  className={`absolute bottom-0.5 left-1 rounded bg-canvas/80 px-1 text-[10px] font-medium tabular-nums text-fg transition-opacity ${
                    isDisplayed || isPending ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                >
                  {item.index + 1}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      <button
        type="button"
        aria-label="Next image"
        title="Next image (D)"
        aria-keyshortcuts="D"
        disabled={disabled || index >= total - 1}
        onClick={() => step(1)}
        className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted transition-colors hover:bg-field hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft disabled:cursor-default disabled:opacity-25"
      >
        <ChevronDownIcon width={16} height={16} className="-rotate-90" />
      </button>
    </div>
  )
}
