import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { sharedKnowledgeMaxBytes, type SharedKnowledgeItem, type SharingLocalKnowledge } from '../../shared/device-sharing-contracts'
import { EmptyState } from './WorkspacePrimitives'
import type { AppNotificationInput } from './notifications'
import './device-sharing.css'

/** Shares local knowledge base files to ShareServer as this member's shared files. */
export function SharingKnowledge({ notify }: { notify: (input: AppNotificationInput) => void }): React.JSX.Element {
  const { t } = useTranslation('app')
  const [local, setLocal] = useState<SharingLocalKnowledge>()
  const [shared, setShared] = useState<SharedKnowledgeItem[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [failures, setFailures] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [unshareId, setUnshareId] = useState<string>()
  const pending = useRef(false)
  const load = async (knowledgeBaseId?: string): Promise<void> => {
    const [nextLocal, nextShared] = await Promise.all([
      window.goodbuddy.sharing.listLocalKnowledge(knowledgeBaseId),
      window.goodbuddy.sharing.listSharedKnowledge()
    ])
    setLocal(nextLocal); setShared(nextShared); setError('')
  }
  const run = async (action: () => Promise<void>): Promise<void> => {
    if (pending.current) return
    pending.current = true; setBusy(true)
    try { await action() }
    catch (reason) { notify({ tone: 'error', message: String(reason), dedupeKey: 'sharing-knowledge' }) }
    finally { pending.current = false; setBusy(false) }
  }
  useEffect(() => {
    let active = true
    void Promise.all([window.goodbuddy.sharing.listLocalKnowledge(), window.goodbuddy.sharing.listSharedKnowledge()])
      .then(([nextLocal, nextShared]) => { if (active) { setLocal(nextLocal); setShared(nextShared) } })
      .catch((reason: unknown) => { if (active) setError(String(reason)) })
      .finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [])

  /** Shares the selected documents; failures stay next to each document. */
  const shareSelected = (knowledgeBaseId: string, documentIds: string[]): Promise<void> => run(async () => {
    const results = await window.goodbuddy.sharing.shareKnowledgeDocuments({ knowledgeBaseId, documentIds })
    const failed: Record<string, string> = Object.fromEntries(results.flatMap(item => item.ok ? [] : [[item.documentId, item.error ?? '']]))
    setFailures(failed)
    setSelected(documentIds.filter(id => failed[id] !== undefined))
    const count = results.length - Object.keys(failed).length
    if (count) notify({ tone: 'success', message: t('sharing.knowledge.sharedNotice', { count }) })
    await load(knowledgeBaseId)
  })
  /** Re-shares one changed document from the shared list. */
  const update = (key: string): Promise<void> => run(async () => {
    const index = key.indexOf(':')
    const [result] = await window.goodbuddy.sharing.shareKnowledgeDocuments({ knowledgeBaseId: key.slice(0, index), documentIds: [key.slice(index + 1)] })
    if (result?.ok) notify({ tone: 'success', message: t('sharing.knowledge.updatedNotice') })
    else notify({ tone: 'error', message: t('sharing.knowledge.failed', { message: result?.error ?? '' }), dedupeKey: 'sharing-knowledge' })
    await load(libraryId)
  })
  const sharedByKey = new Map(shared.map(item => [item.key, item]))
  const libraryId = local?.selectedLibraryId
  const collections = new Map<string, SharedKnowledgeItem[]>()
  for (const item of shared) collections.set(item.collection, [...collections.get(item.collection) ?? [], item])

  return <section className="device-sharing__section" aria-labelledby="sharing-knowledge-heading" aria-busy={busy}>
    <h2 id="sharing-knowledge-heading">{t('sharing.knowledge.title')}</h2>
    <p>{t('sharing.knowledge.help')}</p>
    {busy && <p role="status">{t('sharing.working')}</p>}
    {error && <div role="alert" className="device-sharing__alert">{error} <button className="secondary-button" onClick={() => void run(() => load(libraryId))}>{t('sharing.knowledge.retry')}</button></div>}
    {local && local.libraries.length === 0 && <EmptyState title={t('sharing.knowledge.noLibraries')} description={t('sharing.knowledge.noLibrariesHelp')} />}
    {local && local.libraries.length > 0 && <form className="device-sharing__knowledge-form" onSubmit={event => { event.preventDefault(); if (libraryId && selected.length) void shareSelected(libraryId, selected) }}>
      <label className="field"><span>{t('sharing.knowledge.library')}</span><select value={libraryId ?? ''} disabled={busy} onChange={event => { const id = event.target.value; setSelected([]); setFailures({}); void run(() => load(id)) }}>
        {local.libraries.map(library => <option key={library.id} value={library.id}>{library.name}</option>)}
      </select></label>
      <fieldset disabled={busy}>
        <legend>{t('sharing.knowledge.documents')}</legend>
        {local.documents.length === 0 && <p>{t('sharing.knowledge.noDocuments')}</p>}
        {local.documents.map(document => {
          const resource = sharedByKey.get(`${libraryId}:${document.id}`)
          const tooLarge = document.size !== undefined && document.size > sharedKnowledgeMaxBytes
          return <div key={document.id} className="device-sharing__document">
            <label className="device-sharing__permission"><input type="checkbox" disabled={tooLarge} checked={selected.includes(document.id)} onChange={event => setSelected(current => event.target.checked ? [...current, document.id] : current.filter(id => id !== document.id))} />{document.name}</label>
            <small>{document.filename}{resource ? ` · ${t('sharing.knowledge.sharedVersion', { version: resource.version })}` : ''}{tooLarge ? ` · ${t('sharing.knowledge.tooLarge')}` : ''}</small>
            {failures[document.id] !== undefined && <small role="alert" className="device-sharing__error">{t('sharing.knowledge.failed', { message: failures[document.id] })}</small>}
          </div>
        })}
      </fieldset>
      <button className="primary-button" disabled={busy || selected.length === 0}>{t('sharing.knowledge.shareSelected')}</button>
    </form>}
    <h3 className="device-sharing__subheading">{t('sharing.knowledge.shared')}</h3>
    {!busy && !error && shared.length === 0 && <p>{t('sharing.knowledge.noShared')}</p>}
    {[...collections].map(([collection, items]) => <div key={collection} role="group" aria-labelledby={`sharing-collection-${items[0]!.id}`}>
      <h4 id={`sharing-collection-${items[0]!.id}`} className="device-sharing__collection">{collection}</h4>
      {items.map(item => <article key={item.id}>
          <p><strong>{item.name}</strong> <small>v{item.version}</small></p>
          <p>{item.filename} · {t('sharing.updatedAt')}: {new Date(item.updatedAt).toLocaleString()}{item.localStatus && item.localStatus !== 'current' ? ` · ${t(`sharing.knowledge.status.${item.localStatus}`)}` : ''}</p>
          {unshareId === item.id ? <div>
            <p>{t('sharing.knowledge.unshareHelp')}</p>
            <div className="device-sharing__actions">
              <button className="secondary-button" disabled={busy} onClick={() => setUnshareId(undefined)}>{t('sharing.knowledge.cancel')}</button>
              <button className="danger-solid" disabled={busy} onClick={() => void run(async () => {
                await window.goodbuddy.sharing.unshareKnowledge(item.id); setUnshareId(undefined)
                notify({ tone: 'success', message: t('sharing.knowledge.unsharedNotice') })
                await load(libraryId)
              })}>{t('sharing.knowledge.confirmUnshare')}</button>
            </div>
          </div> : <div className="device-sharing__actions">
            {item.localStatus === 'changed' && <button className="secondary-button" disabled={busy} onClick={() => void update(item.key)}>{t('sharing.knowledge.update')}</button>}
            <button className="danger-ghost" disabled={busy} onClick={() => setUnshareId(item.id)}>{t('sharing.knowledge.unshare')}</button>
          </div>}
        </article>)}
    </div>)}
  </section>
}
