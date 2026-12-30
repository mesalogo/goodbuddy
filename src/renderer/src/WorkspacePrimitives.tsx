import {
  FolderKanban,
  Globe2,
  TriangleAlert
} from 'lucide-react'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode
} from 'react'
import { useTranslation } from 'react-i18next'
import { InlineHelp } from './InlineHelp'

/** Shown only where the scope is real data (the chat project, an activity group), never as a page label. */
export type WorkspaceScope =
  | { kind: 'global' }
  | { kind: 'project'; projectName: string }
  | { kind: 'unavailable'; explanation: string }

export type PageTab<T extends string> = {
  id: T
  label: string
  count?: number
  /** Read instead of the bare number, for example "1 update". */
  countLabel?: string
  icon?: ReactNode
}

export type SegmentedOption<T extends string> = {
  value: T
  label: string
  disabled?: boolean
}

/** One background follows the committed selection, including content-driven widths. */
function useSegmentedIndicator(enabled: boolean) {
  const rootRef = useRef<HTMLDivElement>(null)
  const indicatorRef = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const root = rootRef.current
    const indicator = indicatorRef.current
    if (!enabled || !root || !indicator) return

    let frame = 0
    const update = () => {
      const selected = root.querySelector<HTMLButtonElement>(
        '[aria-selected="true"], [aria-pressed="true"]'
      )
      if (!selected || !selected.offsetWidth || !selected.offsetHeight) {
        indicator.hidden = true
        delete indicator.dataset.ready
        return
      }
      // Integer offset metrics can round the background beyond a fractional tab
      // edge and create a native scrollbar even when all labels fit.
      const bounds = selected.getBoundingClientRect()
      const rootBounds = root.getBoundingClientRect()
      const style = getComputedStyle(root)
      const left = bounds.left - rootBounds.left - parseFloat(style.borderLeftWidth) + root.scrollLeft
      const top = bounds.top - rootBounds.top - parseFloat(style.borderTopWidth) + root.scrollTop
      indicator.style.transform = `translate(${left}px, ${top}px)`
      indicator.style.width = `${bounds.width}px`
      indicator.style.height = `${bounds.height}px`
      indicator.hidden = false
      if (!indicator.dataset.ready) {
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(() => { indicator.dataset.ready = 'true' })
      }
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(root)
    root.querySelectorAll('button').forEach(button => observer.observe(button))
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  })

  return { rootRef, indicatorRef }
}

function nextControlIndex(
  event: KeyboardEvent<HTMLButtonElement>,
  currentIndex: number,
  itemCount: number
): number | undefined {
  if (event.key === 'Home') {
    return 0
  }
  if (event.key === 'End') {
    return itemCount - 1
  }
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    return (currentIndex + 1) % itemCount
  }
  if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    return (currentIndex - 1 + itemCount) % itemCount
  }
  return undefined
}

export function PageShell({
  children,
  variant
}: {
  children: ReactNode
  variant: 'reading' | 'standard' | 'dashboard' | 'supervisor' | 'master-detail'
}): React.JSX.Element {
  return (
    <div
      className={`workspace-panel-scroll page-shell page-shell--${variant}`}
    >
      {children}
    </div>
  )
}

export function ScopeBadge({
  scope
}: {
  scope: WorkspaceScope
}): React.JSX.Element {
  const { t } = useTranslation('workspace')
  const explanationId = useId()
  const content =
    scope.kind === 'global'
      ? {
          icon: <Globe2 size={12} />,
          label: t('primitives.scope.global')
        }
      : scope.kind === 'project'
        ? {
            icon: <FolderKanban size={12} />,
            label: t('primitives.scope.project', {
              projectName: scope.projectName
            })
          }
        : {
            icon: <TriangleAlert size={12} />,
            label: t('primitives.scope.unavailable')
          }

  return (
    <span
      aria-label={content.label}
      aria-describedby={
        scope.kind === 'unavailable' ? explanationId : undefined
      }
      className="scope-badge"
      title={scope.kind === 'unavailable' ? scope.explanation : undefined}
    >
      <span aria-hidden="true">{content.icon}</span>
      {content.label}
      {scope.kind === 'unavailable' && (
        <span className="sr-only" id={explanationId}>
          {scope.explanation}
        </span>
      )}
    </span>
  )
}

export function PageHeader({
  actions,
  compact = false,
  description,
  eyebrow,
  headingId,
  help,
  icon,
  title
}: {
  actions?: ReactNode
  compact?: boolean
  description?: ReactNode
  eyebrow?: string
  headingId: string
  help?: ReactNode
  icon?: ReactNode
  title: string
}): React.JSX.Element {
  return (
    <header
      className={
        compact ? 'page-header page-header--compact' : 'page-header'
      }
    >
      <div className="page-header__content">
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <div className="page-header__title-row">
          {icon && (
            <span aria-hidden="true" className="page-header__icon">
              {icon}
            </span>
          )}
          <h1 id={headingId}>{help != null ? <span className="inline-help-label">{title}<InlineHelp label={title}>{help}</InlineHelp></span> : title}</h1>
        </div>
        {description && (
          <p className="page-header__description">{description}</p>
        )}
      </div>
      {actions && <div className="page-header__actions">{actions}</div>}
    </header>
  )
}

export function PageTabs<T extends string>({
  ariaLabel,
  idPrefix,
  onChange,
  tabs,
  value,
  variant = 'default'
}: {
  ariaLabel: string
  idPrefix: string
  onChange: (value: T) => void | boolean
  tabs: readonly PageTab<T>[]
  value: T
  /** `underline`: top-level categories of a dialog, drawn as a text row over a divider. */
  variant?: 'default' | 'segmented' | 'underline'
}): React.JSX.Element {
  const { rootRef, indicatorRef } = useSegmentedIndicator(variant === 'segmented')
  return (
    <nav
      ref={rootRef}
      aria-label={ariaLabel}
      className={`page-tabs page-tabs--${variant}`}
      role="tablist"
    >
      {variant === 'segmented' && <span aria-hidden="true" className="segmented-indicator" ref={indicatorRef} />}
      {tabs.map((tab, index) => (
        <button
          aria-controls={`${idPrefix}-panel-${tab.id}`}
          aria-selected={value === tab.id}
          className={
            value === tab.id
              ? 'page-tabs__tab page-tabs__tab--active'
              : 'page-tabs__tab'
          }
          id={`${idPrefix}-tab-${tab.id}`}
          key={tab.id}
          onClick={() => onChange(tab.id)}
          onKeyDown={(event) => {
            const nextIndex = nextControlIndex(
              event,
              index,
              tabs.length
            )
            if (nextIndex === undefined) {
              return
            }
            event.preventDefault()
            if (onChange(tabs[nextIndex]!.id) === false) return
            const controls =
              event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                '[role="tab"]'
              )
            controls?.[nextIndex]?.focus()
          }}
          role="tab"
          tabIndex={value === tab.id ? 0 : -1}
          type="button"
        >
          {tab.icon && (
            <span aria-hidden="true" className="page-tabs__icon">
              {tab.icon}
            </span>
          )}
          {tab.label}
          {tab.count ? (
            <>
              <span aria-hidden={tab.countLabel ? true : undefined} className="page-tabs__count">{tab.count}</span>
              {tab.countLabel && <span className="sr-only">{tab.countLabel}</span>}
            </>
          ) : null}
        </button>
      ))}
    </nav>
  )
}

export function SegmentedControl<T extends string>({
  ariaLabel,
  disabled = false,
  onChange,
  options,
  value
}: {
  ariaLabel: string
  disabled?: boolean
  onChange: (value: T) => void
  options: readonly SegmentedOption<T>[]
  value: T
}): React.JSX.Element {
  const { rootRef, indicatorRef } = useSegmentedIndicator(true)
  return (
    <div
      ref={rootRef}
      aria-label={ariaLabel}
      className="segmented-control"
      role="group"
    >
      <span aria-hidden="true" className="segmented-indicator" ref={indicatorRef} />
      {options.map((option, index) => (
        <button
          aria-pressed={value === option.value}
          className={
            value === option.value
              ? 'segmented-control__option segmented-control__option--active'
              : 'segmented-control__option'
          }
          disabled={disabled || option.disabled}
          key={option.value}
          onClick={() => onChange(option.value)}
          onKeyDown={(event) => {
            let nextIndex = nextControlIndex(
              event,
              index,
              options.length
            )
            if (nextIndex === undefined) {
              return
            }
            const direction =
              event.key === 'ArrowLeft' ||
              event.key === 'ArrowUp' ||
              event.key === 'End'
                ? -1
                : 1
            for (
              let attempts = 0;
              attempts < options.length &&
              options[nextIndex]?.disabled;
              attempts += 1
            ) {
              nextIndex =
                (nextIndex + direction + options.length) %
                options.length
            }
            if (options[nextIndex]?.disabled) {
              return
            }
            event.preventDefault()
            onChange(options[nextIndex]!.value)
            const controls =
              event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                'button'
              )
            controls?.[nextIndex]?.focus()
          }}
          type="button"
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function EmptyState({
  action,
  description,
  icon,
  level = 'section',
  title,
  variant = 'default'
}: {
  action?: ReactNode
  description: ReactNode
  icon?: ReactNode
  level?: 'page' | 'section' | 'table'
  title?: string
  variant?: 'default' | 'loading'
}): React.JSX.Element {
  return (
    <div
      aria-busy={variant === 'loading' ? 'true' : undefined}
      aria-live={variant === 'loading' ? 'polite' : undefined}
      className={`empty-state empty-state--${level}`}
      role={variant === 'loading' ? 'status' : undefined}
    >
      {icon && (
        <span aria-hidden="true" className="empty-state__icon">
          {icon}
        </span>
      )}
      {title && <strong>{title}</strong>}
      <p>{description}</p>
      {action && <div className="empty-state__action">{action}</div>}
    </div>
  )
}

export function DestructiveConfirmActions({
  cancelAriaLabel,
  confirmAriaLabel,
  confirmLabel,
  confirming,
  disabled = false,
  icon,
  message,
  onCancel,
  onConfirm,
  onRequestConfirm,
  triggerAriaLabel,
  triggerRole,
  triggerLabel
}: {
  cancelAriaLabel?: string
  confirmAriaLabel?: string
  confirmLabel: string
  confirming: boolean
  disabled?: boolean
  icon?: ReactNode
  message?: ReactNode
  onCancel: () => void
  onConfirm: () => void
  onRequestConfirm: () => void
  triggerAriaLabel?: string
  triggerRole?: 'menuitem'
  triggerLabel: string
}): React.JSX.Element {
  const { t } = useTranslation('workspace')
  const cancelRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const wasConfirming = useRef(confirming)
  const shouldRestoreTrigger = useRef(false)
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    if (confirming && !wasConfirming.current) {
      if (disabled) {
        dialogRef.current?.focus()
      } else {
        cancelRef.current?.focus()
      }
    } else if (confirming && disabled) {
      dialogRef.current?.focus()
    } else if (
      confirming &&
      !disabled &&
      document.activeElement === dialogRef.current
    ) {
      cancelRef.current?.focus()
    } else if (!confirming && wasConfirming.current) {
      shouldRestoreTrigger.current = true
    }

    if (
      !confirming &&
      shouldRestoreTrigger.current &&
      !triggerRef.current?.disabled
    ) {
      triggerRef.current?.focus()
      shouldRestoreTrigger.current = false
    }
    wasConfirming.current = confirming
  }, [confirming, disabled])

  return confirming ? (
    <div
      aria-describedby={descriptionId}
      aria-labelledby={titleId}
      aria-live="assertive"
      className="danger-confirm"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !disabled) {
          event.preventDefault()
          onCancel()
        }
      }}
      ref={dialogRef}
      role="alertdialog"
      tabIndex={-1}
    >
      <span className="sr-only" id={titleId}>
        {confirmAriaLabel ?? confirmLabel}
      </span>
      <span className={message ? undefined : 'sr-only'} id={descriptionId}>
        {message ??
          t('primitives.destructive.defaultMessage', {
            triggerLabel
          })}
      </span>
      <button
        aria-label={cancelAriaLabel}
        className="secondary-button"
        disabled={disabled}
        onClick={onCancel}
        ref={cancelRef}
        type="button"
      >
        {t('primitives.destructive.cancel')}
      </button>
      <button
        aria-label={confirmAriaLabel}
        className="danger-button"
        disabled={disabled}
        onClick={onConfirm}
        type="button"
      >
        {confirmLabel}
      </button>
    </div>
  ) : (
    <button
      aria-label={triggerAriaLabel}
      role={triggerRole}
      className="danger-button danger-button--quiet"
      disabled={disabled}
      onClick={onRequestConfirm}
      ref={triggerRef}
      type="button"
    >
      {icon && <span aria-hidden="true">{icon}</span>}
      {triggerLabel}
    </button>
  )
}
