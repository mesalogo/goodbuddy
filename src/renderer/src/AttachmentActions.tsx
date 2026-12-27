import { useContext, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Ellipsis, LoaderCircle, RotateCcw, SkipForward } from 'lucide-react'
import { maximumParseBytes } from '../../shared/attachment-limits'
import type { ContextAttachment } from '../../shared/contracts'
import { AnchoredMenu } from './AnchoredMenu'
import { DocumentConversationContext } from './DocumentConversationContext'
import { officeStore } from './office-store'
import type { ImageInputCapability } from './use-image-input-capability'
import { isOfficeFile } from '../../shared/office-contracts'

function canParse(attachment: ContextAttachment): boolean {
  return (attachment.kind !== 'file' || Boolean(attachment.parsingState)) && (attachment.originalSize ?? attachment.size) <= maximumParseBytes
}

const imageModeLabels = { supported: 'imageMode', unsupported: 'imageUnsupported', unconfirmed: 'imageUnconfirmed', checking: undefined } as const

/** `imageInput` is the draft's image capability; sent and queued attachments omit it. */
export function AttachmentStatus({ attachment, imageInput = 'supported' }: { attachment: ContextAttachment; imageInput?: ImageInputCapability | 'checking' }): React.JSX.Element {
  const { t } = useTranslation('settings')
  const imageModeLabel = imageModeLabels[imageInput]
  return <>
    {attachment.parsingState === 'parsing' && <small className="attachment-parsing" role="status"><LoaderCircle aria-hidden="true" className="context-chip__spinner" size={12} />{t('documentParsing.attachmentStatus.parsing')}</small>}
    {attachment.kind === 'file' && attachment.parsingState !== 'parsing' && <small>{t(`documentParsing.attachmentStatus.${attachment.parsingState ?? 'original'}`)}</small>}
    {attachment.parsingState === 'failed' && attachment.parsingError && <small className="attachment-parsing-error" title={attachment.parsingError}>{attachment.parsingError}</small>}
    {attachment.completeness && <small>{t(`documentParsing.attachmentStatus.${attachment.completeness}`)}</small>}
    {attachment.sendMode === 'text' && <small>{t('documentParsing.attachmentStatus.textMode')}</small>}
    {attachment.sendMode === 'image' && imageModeLabel && <small role={imageInput === 'supported' ? undefined : 'status'}>{t(`documentParsing.attachmentStatus.${imageModeLabel}`)}</small>}
  </>
}

/** Skips a running parse, or parses again after it was skipped, failed or interrupted. */
export function AttachmentParsingControl({ attachment }: { attachment: ContextAttachment }): React.JSX.Element | null {
  const { t } = useTranslation('settings')
  const [error, setError] = useState('')
  if (!attachment.parsingState || !canParse(attachment)) return null
  const action = attachment.parsingState === 'parsing' ? 'skipParsing' : 'retryParsing'
  const label = t(`documentParsing.attachmentActions.${action}`)
  return <>
    <button type="button" className="icon-button attachment-action" title={label} data-tooltip={label}
      aria-label={t(`documentParsing.attachmentActions.${action}Named`, { name: attachment.name })} onClick={() => {
        setError('')
        void window.goodbuddy.context[action](attachment.id).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : t('documentParsing.attachmentActions.actionFailed')))
      }}>{action === 'skipParsing' ? <SkipForward size={16} aria-hidden="true" /> : <RotateCcw size={16} aria-hidden="true" />}</button>
    {error && <span role="alert">{error}</span>}
  </>
}

export function AttachmentActions({ attachment, conversationId, onBusyChange, readOnly = false }: {
  attachment: ContextAttachment; conversationId?: string; onBusyChange?: (busy: boolean) => void; readOnly?: boolean
}): React.JSX.Element {
  const target = useContext(DocumentConversationContext)
  const { t } = useTranslation('settings')
  const [menu, setMenu] = useState(false)
  const [operation, setOperation] = useState('')
  const [error, setError] = useState('')
  const [provider, setProvider] = useState('')
  const anchor = useRef<HTMLButtonElement>(null)
  const id = useId()
  if (!attachment.resourceId) return <></>
  const run = (action: (operationId: string) => Promise<unknown>): void => {
    const operationId = crypto.randomUUID()
    setMenu(false); setError(''); setOperation(operationId); onBusyChange?.(true)
    void action(operationId).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : t('documentParsing.attachmentActions.actionFailed')))
      .finally(() => { setOperation(''); onBusyChange?.(false) })
  }
  const more = t('documentParsing.attachmentActions.more')
  return <>
    {!readOnly && conversationId && <AttachmentParsingControl attachment={attachment} />}
    <button type="button" className="icon-button attachment-action" title={more} data-tooltip={more} ref={anchor} aria-haspopup="menu" aria-expanded={menu} aria-controls={menu ? id : undefined}
      aria-label={t('documentParsing.attachmentActions.moreNamed', { name: attachment.name })} disabled={Boolean(operation)} onClick={() => {
        if (!menu && !readOnly) {
          setProvider(t('documentParsing.attachmentActions.readingSource'))
          void window.goodbuddy.documentParsing!.getSnapshot().then((snapshot) => setProvider(snapshot.settings.ocrProvider === 'paddleocr-vl' ? t('documentParsing.attachmentActions.sourceHttp') : t('documentParsing.attachmentActions.sourceLocal')), () => setProvider(t('documentParsing.attachmentActions.sourceReadFailed')))
        }
        setMenu((value) => !value)
      }}><Ellipsis size={16} aria-hidden="true" /></button>
    {menu && <AnchoredMenu anchorRef={anchor} id={id} label={t('documentParsing.attachmentActions.menuLabel', { name: attachment.name })} onClose={() => setMenu(false)}>
      {!readOnly && <small>{provider}</small>}
      <button type="button" role="menuitem" onClick={() => run(() => window.goodbuddy.context.openOriginal(attachment.resourceId!))}>{t('documentParsing.attachmentActions.openOriginal', { name: attachment.originalName ?? attachment.name })}</button>
      {isOfficeFile(attachment.originalName ?? attachment.name) && <button type="button" role="menuitem" onClick={() => {
        setMenu(false); officeStore.requestOpen({ kind: 'attachment', resourceId: attachment.resourceId! }, attachment.originalName ?? attachment.name)
      }}>{t('documentParsing.attachmentActions.editInDocumentTab')}</button>}
      {!readOnly && conversationId && attachment.kind !== 'file' && <button type="button" role="menuitem" onClick={() => run((operationId) => window.goodbuddy.context.reparseDraft(conversationId, attachment.id, operationId))}>
        {t(attachment.sendMode ? 'documentParsing.attachmentActions.extractText' : 'documentParsing.attachmentActions.reparse', { name: attachment.originalName ?? attachment.name })}
      </button>}
      {!readOnly && conversationId && attachment.sendMode === 'text' && <button type="button" role="menuitem" onClick={() => run(() => window.goodbuddy.context.sendOriginal(conversationId, attachment.id))}>{t('documentParsing.attachmentActions.sendOriginal', { name: attachment.originalName ?? '' })}</button>}
      {!readOnly && !conversationId && target?.activeId && canParse(attachment) && <button type="button" role="menuitem" onClick={() => run(async (operationId) => {
        await window.goodbuddy.context.copyToDraft(target.activeId!, attachment.resourceId!, operationId)
        target.notify(t('documentParsing.attachmentActions.copiedToDraft'))
      })}>{t(attachment.sendMode ? 'documentParsing.attachmentActions.copyAndExtract' : 'documentParsing.attachmentActions.copyAndReparse', { name: attachment.originalName ?? attachment.name })}</button>}
      {!readOnly && <button type="button" role="menuitem" onClick={() => { setMenu(false); void window.goodbuddy.localInference.openSettings('document-parsing') }}>{t('documentParsing.attachmentActions.openSettings')}</button>}
    </AnchoredMenu>}
    {operation && <span role="status">{t('documentParsing.attachmentActions.processing')}<button type="button" className="secondary-button" onClick={() => void window.goodbuddy.context.cancelParsing(operation)}>{t('documentParsing.attachmentActions.cancelParsing')}</button></span>}
    {error && <span role="alert">{error}</span>}
  </>
}
