import { Check, Copy, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ModelConnectionTestEvent } from '../../shared/contracts'

export type ModelConnectionTestRun = {
  testId: string
  profileId: string
  status: 'running' | 'succeeded' | 'failed'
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
        lines.push({
          at: event.at,
          tone: 'error',
          label: t('model.test.failed'),
          text: `${formatMs(event.elapsedMs)} · ${t(`model.test.phase.${event.phase}`)} · ${event.message}`
        })
        break
    }
  }
  if (run.error && !run.events.some((event) => event.type === 'error')) {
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

export function ModelConnectionTestLog({
  run,
  onDismiss
}: {
  run: ModelConnectionTestRun
  onDismiss(): void
}): React.JSX.Element {
  const { t } = useTranslation('settings')
  const lines = useLogLines(run)
  const [clock, setClock] = useState(() => ({
    elapsed: performance.now(),
    wall: Date.now()
  }))
  const [copied, setCopied] = useState(false)
  const running = run.status === 'running'

  useEffect(() => {
    if (!running) return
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

  return (
    <section
      aria-label={t('model.test.title')}
      className={`model-test-log model-test-log--${run.status}`}
    >
      <header className="model-test-log__header">
        <span className="model-test-log__title">
          <span aria-hidden="true" className="model-test-log__indicator" />
          {t(`model.test.status.${run.status}`)}
        </span>
        <span className="model-test-log__actions">
          <button
            aria-label={t('model.test.copy')}
            className="icon-button"
            disabled={running || lines.length === 0}
            onClick={() => {
              void navigator.clipboard?.writeText(plainText).then(() => {
                setCopied(true)
                window.setTimeout(() => setCopied(false), 1_500)
              })
            }}
            title={t('model.test.copy')}
            type="button"
          >
            {copied ? <Check aria-hidden="true" size={13} /> : <Copy aria-hidden="true" size={13} />}
          </button>
          <button
            aria-label={t('model.test.dismiss')}
            className="icon-button"
            disabled={running}
            onClick={onDismiss}
            title={t('model.test.dismiss')}
            type="button"
          >
            <X aria-hidden="true" size={13} />
          </button>
        </span>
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
              {t(`model.test.waiting.${pendingPhase(run)}`)}
            </span>
            <span className="model-test-log__text">
              {(Math.max(0, clock.elapsed - run.startedAt) / 1_000).toFixed(1)} s
            </span>
          </li>
        )}
      </ol>
    </section>
  )
}
