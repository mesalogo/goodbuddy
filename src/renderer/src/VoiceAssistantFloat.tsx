import { Hand, MessageSquare, Mic, MicOff, PhoneOff } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { voiceAssistantWindowName } from '../../shared/voice-assistant-contracts'
import { MarkdownRenderer } from './MarkdownRenderer'
import { endVoiceSession, interruptVoiceAnswer, setVoiceMuted, type VoiceSessionSnapshot } from './voice-session-store'
import { canInterrupt, useVoiceSession, VoiceIndicator, voiceState } from './VoiceSessionBar'

const positionKey = 'goodbuddy.voice-assistant-window'

/** `left` and `top` for window.open; Main moves the window onto a connected display. */
function loadPosition(): string {
  try {
    const value = localStorage.getItem(positionKey) ?? ''
    return /^left=-?\d+,top=-?\d+$/u.test(value) ? value : ''
  } catch {
    return ''
  }
}

function savePosition({ screenX, screenY }: Window): void {
  try {
    localStorage.setItem(positionKey, `left=${Math.round(screenX)},top=${Math.round(screenY)}`)
  } catch {
    // The window opens in its default place when browser storage is unavailable.
  }
}

/** Gives the floating window the styles, theme and language of this one. */
function mirrorDocument(target: Document): () => void {
  for (const style of document.querySelectorAll('style, link[rel="stylesheet"]')) {
    const copy = target.importNode(style, true)
    if (style instanceof HTMLLinkElement) (copy as HTMLLinkElement).href = style.href
    target.head.append(copy)
  }
  const copyAttributes = (): void => {
    for (const { name, value } of document.documentElement.attributes) target.documentElement.setAttribute(name, value)
  }
  copyAttributes()
  const observer = new MutationObserver(copyAttributes)
  observer.observe(document.documentElement, { attributes: true })
  return () => observer.disconnect()
}

/** What the assistant hears, does and says, on the desktop while the main window is not in use. */
export function VoiceAssistantFloat({ onOpenConversation }: {
  onOpenConversation: (conversationId: string) => void
}): React.JSX.Element | null {
  const session = useVoiceSession()
  const active = session?.assistant ?? false
  // Moves into the window once that is open. A closed window takes the event listeners of its elements
  // with it, so each window needs a new one.
  const container = useMemo(() => active ? document.createElement('div') : undefined, [active])

  useEffect(() => {
    if (!container) return
    // Main decides when it is visible.
    const popup = window.open('about:blank', voiceAssistantWindowName, loadPosition())
    if (!popup) return
    const stopMirroring = mirrorDocument(popup.document)
    popup.document.body.append(container)
    return () => {
      stopMirroring()
      savePosition(popup)
      popup.close()
    }
  }, [container])

  if (!session || !container) return null
  const open = (conversationId: string): void => {
    onOpenConversation(conversationId)
    void window.goodbuddy.voiceAssistant?.showWindow()
  }
  return createPortal(<FloatContent onOpen={open} session={session} />, container)
}

function FloatContent({ onOpen, session }: {
  onOpen: (conversationId: string) => void
  session: VoiceSessionSnapshot
}): React.JSX.Element {
  const { t } = useTranslation('app')
  const { action, answer, conversationId, muted, notice, phase, prompt } = session
  const content = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (content.current) content.current.scrollTop = content.current.scrollHeight
  }, [action, answer, notice, prompt])
  const button = (label: string, icon: React.ReactNode, onClick: () => void, props?: React.ComponentProps<'button'>): React.JSX.Element =>
    <button aria-label={label} className="icon-button" onClick={onClick} title={label} type="button" {...props}>{icon}</button>
  return (
    <section aria-label={t('voiceSession.name.assistant')} className="voice-float" data-phase={phase}>
      <header className="voice-float__header">
        <VoiceIndicator session={session} />
        <span role="status">{t(`voiceSession.phase.${voiceState(session)}`)}</span>
        {conversationId && button(t('voiceSession.openAssistant'), <MessageSquare aria-hidden="true" size={16} />, () => onOpen(conversationId))}
        {button(t(muted ? 'voiceSession.unmute' : 'voiceSession.mute'),
          muted ? <MicOff aria-hidden="true" size={16} /> : <Mic aria-hidden="true" size={16} />,
          () => setVoiceMuted(!muted), { 'aria-pressed': muted })}
        {button(t('voiceSession.interrupt'), <Hand aria-hidden="true" size={16} />, interruptVoiceAnswer, { disabled: !canInterrupt(session) })}
        {button(t('voiceSession.end'), <PhoneOff aria-hidden="true" size={16} />, () => endVoiceSession(true), { className: 'icon-button danger-ghost' })}
      </header>
      <div className="voice-float__content" ref={content}>
        {prompt && <p className="voice-float__prompt">{prompt}</p>}
        {answer?.trim() && <div className="markdown-content"><MarkdownRenderer>{answer.trim()}</MarkdownRenderer></div>}
        {action && (
          <button
            className="voice-session__action"
            onClick={() => onOpen(action.conversationId)}
            title={t('voiceSession.openTarget', { title: action.title })}
            type="button"
          >
            {t(`voiceSession.action.${action.action}`, { title: action.title })}
          </button>
        )}
        {notice && (
          <small role={notice.kind === 'error' ? 'alert' : 'status'}>
            {notice.kind === 'error' ? notice.message : t(`voiceSession.notice.${notice.kind}`)}
          </small>
        )}
      </div>
    </section>
  )
}
