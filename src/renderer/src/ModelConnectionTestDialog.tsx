import { Check, Copy, Square, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import {
  cancelledModelConnectionTestMessage,
  type ModelConnectionTestEvent
} from '../../shared/contracts'
import { activateModalFocus, trapTabFocus } from './dialog-focus'

export type ModelConnectionTestRun = {
  testId: string
  profileId: string
  /** `cancelling` means the user asked to stop and the request has not settled yet. */
  status: 'running' | 'cancelling' | 'succeeded' | 'failed' | 'cancelled'
  startedAt: number
  events: ModelConnectionTestEvent[]
  /** Failure that happened outside the streamed events (e.g. before the request was sent). */
  error?: string
  /** Wall-clock time the run finished, used to timestamp `error`. */
  finishedAt?: number
}

type LogLine = {
  at?: number
  tone: 'info' | 'success' | 'error' | 'detail'
  label: string
  text: string
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0')
}

export function formatLogTimestamp(at: number): string {
  const date = new Date(at)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`
}

function formatMs(value: number): string {
  return `${Math.round(value).toLocaleString('en-US')} ms`
}

function quote(text: string, limit = 160): string {
  const flat = text.replace(/\s+/gu, ' ').trim()
  return `"${flat.length > limit ? `${flat.slice(0, limit)}…` : flat}"`
}

function useLogLines(run: ModelConnectionTestRun): LogLine[] {
  const { t } = useTranslation('settings')
  const lines: LogLine[] = []
  for (const event of run.events) {
    switch (event.type) {
      case 'request':
        lines.push({
          at: event.at,
          tone: 'info',
          label: t('model.test.request'),
          text: `POST ${event.endpoint} · ${event.model}${event.stream ? ' · stream' : ''}`
        })
        lines.push({
          tone: 'detail',
          label: t('model.test.prompt'),
          text: quote(event.prompt)
        })
        break
      case 'response':
        lines.push({
          at: event.at,
          tone: event.status >= 400 ? 'error' : 'info',
          label: t('model.test.response'),
          text: `HTTP ${event.status} · TTFB ${formatMs(event.elapsedMs)}${
            event.contentType ? ` · ${event.contentType.split(';')[0]}` : ''
          }`
        })
        break
      case 'first-token':
        lines.push({
          at: event.at,
          tone: 'info',
          label: t('model.test.firstToken'),
          text: `TTFT ${formatMs(event.elapsedMs)} · ${t(
            event.kind === 'reasoning'
              ? 'model.test.kindReasoning'
              : 'model.test.kindText'
          )}`
        })
        break
      case 'complete': {
        const parts = [t('model.test.total', { duration: formatMs(event.elapsedMs) })]
        if (event.ttftMs !== undefined) parts.push(`TTFT ${formatMs(event.ttftMs)}`)
        if (event.inputTokens !== undefined || event.outputTokens !== undefined) {
          parts.push(
            t('model.test.tokens', {
              input: event.inputTokens ?? '-',
              output: event.outputTokens ?? '-'
            })
          )
        }
        if (event.outputTokensPerSecond !== undefined) {
          parts.push(`${event.outputTokensPerSecond} tokens/s`)
        }
        lines.push({
          at: event.at,
          tone: 'success',
          label: t('model.test.complete'),
          text: parts.join(' · ')
        })
        if (event.outputPreview) {
          lines.push({
            tone: 'detail',
            label: t('model.test.reply'),
            text: quote(event.outputPreview, 240)
          })
        }
        if (event.reasoningCharacters > 0) {
          lines.push({
            tone: 'detail',
            label: t('model.test.reasoning'),
            text: t('model.test.reasoningCharacters', {
              count: event.reasoningCharacters
            })
          })
        }
        break
      }
      case 'error':
        lines.push(
          event.message === cancelledModelConnectionTestMessage
            ? {
                at: event.at,
                tone: 'detail',
                label: t('model.test.cancelled'),
                text: `${formatMs(event.elapsedMs)} · ${t('model.test.cancelledByUser')}`
              }
            : {
                at: event.at,
                tone: 'error',
                label: t('model.test.failed'),
                text: `${formatMs(event.elapsedMs)} · ${t(`model.test.phase.${event.phase}`)} · ${event.message}`
              }
        )
        break
    }
  }
  const hasErrorEvent = run.events.some((event) => event.type === 'error')
  if (run.status === 'cancelled' && !hasErrorEvent) {
    lines.push({
      at: run.finishedAt,
      tone: 'detail',
      label: t('model.test.cancelled'),
      text: t('model.test.cancelledByUser')
    })
  } else if (run.error && !hasErrorEvent) {
    lines.push({
      at: run.finishedAt,
      tone: 'error',
      label: t('model.test.failed'),
      text: run.error
    })
  }
  return lines
}

function pendingPhase(run: ModelConnectionTestRun): 'request' | 'response' | 'first-token' | 'stream' {
  const last = run.events.at(-1)
  if (!last) return 'request'
  if (last.type === 'request') return 'response'
  if (last.type === 'response') return 'first-token'
  return 'stream'
}

export function ModelConnectionTestDialog({
  run,
  modelName,
  onDismiss,
  onStop,
  restoreFocusTo
}: {
  run: ModelConnectionTestRun
  modelName: string
  onDismiss(): void
  /** Aborts the running request. The dialog stays open until the run settles. */
  onStop(): void
  restoreFocusTo?: () => HTMLElement | null
}): React.JSX.Element {
  const { t } = useTranslation('settings')
  const lines = useLogLines(run)
  const dialogRef = useRef<HTMLElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const [clock, setClock] = useState(() => ({
    elapsed: performance.now(),
    wall: Date.now()
  }))
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const running = run.status === 'running' || run.status === 'cancelling'
  const cancelling = run.status === 'cancelling'
  // While the request is in flight every close affordance stops it instead.
  const closeOrStop = (): void => {
    if (!running) onDismiss()
    else if (!cancelling) onStop()
  }

  useEffect(() => {
    if (copyState !== 'copied') return
    const timer = window.setTimeout(() => setCopyState('idle'), 2_000)
    return () => window.clearTimeout(timer)
  }, [copyState])

  useEffect(
    () =>
      activateModalFocus(
        () => closeRef.current ?? dialogRef.current,
        restoreFocusTo
      ),
    [restoreFocusTo]
  )

  useEffect(() => {
    if (cancelling) {
      dialogRef.current?.focus()
    } else {
      closeRef.current?.focus()
    }
  }, [cancelling, running])

  useEffect(() => {
    if (!running) {
      return
    }
    const timer = window.setInterval(
      () => setClock({ elapsed: performance.now(), wall: Date.now() }),
      100
    )
    return () => window.clearInterval(timer)
  }, [running])

  const plainText = lines
    .map((line) =>
      `${line.at === undefined ? ' '.repeat(12) : formatLogTimestamp(line.at)}  ${line.label}: ${line.text}`
    )
    .join('\n')

  return createPortal(
    <div className="model-test-dialog-backdrop" role="presentation">
      <section
        aria-labelledby="model-test-dialog-title"
        aria-modal="true"
        className={`model-test-dialog model-test-log--${run.status}`}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === 'Escape') {
            event.preventDefault()
            closeOrStop()
            return
          }
          trapTabFocus(event, event.currentTarget)
        }}
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
      >
        <header className="model-test-dialog__header">
          <div>
            <h2 id="model-test-dialog-title">{t('model.test.title')}</h2>
            <p>{modelName}</p>
          </div>
          <div className="model-test-dialog__header-end">
            <span className="model-test-log__title" role="status">
              <span aria-hidden="true" className="model-test-log__indicator" />
              {t(`model.test.status.${run.status}`)}
            </span>
            <button
              aria-label={running ? t('model.test.stop') : t('model.test.dismiss')}
              className="icon-button"
              disabled={cancelling}
              onClick={closeOrStop}
              title={running ? t('model.test.stop') : t('model.test.dismiss')}
              type="button"
            >
              <X aria-hidden="true" size={17} />
            </button>
          </div>
        </header>
        <ol aria-live="polite" className="model-test-log__lines" role="log">
          {lines.map((line, index) => (
            <li className={`model-test-log__line model-test-log__line--${line.tone}`} key={index}>
              <time className="model-test-log__time">
                {line.at === undefined ? '' : formatLogTimestamp(line.at)}
              </time>
              <span className="model-test-log__label">{line.label}</span>
              <span className="model-test-log__text">{line.text}</span>
            </li>
          ))}
          {running && (
            <li className="model-test-log__line model-test-log__line--pending">
              <time className="model-test-log__time">
                {formatLogTimestamp(clock.wall)}
              </time>
              <span className="model-test-log__label">
                <span aria-hidden="true" className="model-test-log__spinner" />
                {cancelling
                  ? t('model.test.stopping')
                  : t(`model.test.waiting.${pendingPhase(run)}`)}
              </span>
              <span className="model-test-log__text">
                {(Math.max(0, clock.elapsed - run.startedAt) / 1_000).toFixed(1)} s
              </span>
            </li>
          )}
        </ol>
        <footer className="model-test-dialog__actions">
          {copyState !== 'idle' && (
            <span
              className={`model-test-dialog__copy-status model-test-dialog__copy-status--${copyState}`}
              role="status"
            >
              {t(copyState === 'copied' ? 'model.test.copied' : 'model.test.copyFailed')}
            </span>
          )}
          <button
            className="secondary-button"
            disabled={running || lines.length === 0}
            onClick={() => {
              // navigator.clipboard is blocked by the app's permission policy; use the
              // main-process clipboard like the rest of the app.
              void window.goodbuddy.clipboard.writeText(plainText).then(
                () => setCopyState('copied'),
                () => setCopyState('failed')
              )
            }}
            type="button"
          >
            {copyState === 'copied' ? <Check aria-hidden="true" size={14} /> : <Copy aria-hidden="true" size={14} />}
            {t('model.test.copy')}
          </button>
          <button
            className={running ? 'secondary-button' : 'primary-button'}
            disabled={cancelling}
            onClick={closeOrStop}
            ref={closeRef}
            type="button"
          >
            {running && <Square aria-hidden="true" size={13} />}
            {running
              ? t(cancelling ? 'model.test.stopping' : 'model.test.stop')
              : t('model.test.dismiss')}
          </button>
        </footer>
      </section>
    </div>,
    document.body
  )
}
