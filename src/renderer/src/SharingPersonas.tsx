import { useEffect, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { personaKnowledgeMaxBytes, personaMaxKnowledgeBases, personaMaxSkills, type PersonaDraft, type PersonaKnowledgeFile, type PersonaSourceAccess, type SharedPersona } from '../../shared/sharing-personas'
import type { AppNotificationInput } from './notifications'
import { createSharingPersonasStore } from './sharing-personas-store'
import './device-sharing.css'

const MAX_SOURCES = 8
type PendingFile = PersonaKnowledgeFile & { access: PersonaSourceAccess }
const empty = (): PersonaDraft => ({ name: '', description: '', instructions: '', modelId: '', sourceIds: [], memberIds: [], groupIds: [], status: 'draft', skillVersionIds: [], knowledgeBaseIds: [], sourceAccess: {} })
export function SharingPersonas({ serverUrl, deviceId, notify }: { serverUrl: string; deviceId: string; notify: (input: AppNotificationInput) => void }): React.JSX.Element {
  const { t } = useTranslation('app')
  const [store] = useState(() => createSharingPersonasStore(window.goodbuddy.sharing))
  const state = useSyncExternalStore(store.subscribe, store.getState)
  const [draft, setDraft] = useState<PersonaDraft>()
  const [pending, setPending] = useState<PendingFile[]>([])
  const [reviewing, setReviewing] = useState(false)
  const [progress, setProgress] = useState('')
  const [selected, setSelected] = useState<SharedPersona>()
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [withdraw, setWithdraw] = useState<string>()
  const [query, setQuery] = useState('')
  useEffect(() => { void store.load().catch(() => undefined); return () => store.dispose() }, [store])
  const run = async (action: () => Promise<void>, success?: string): Promise<void> => {
    if (saving) return
    setSaving(true)
    try { await action(); if (success) notify({ tone: 'success', message: success }) }
    catch (error) { notify({ tone: 'error', message: String(error), dedupeKey: 'sharing-personas' }) }
    finally { setSaving(false); setProgress('') }
  }
  const open = (value: PersonaDraft | undefined): void => { setDraft(value); setPending([]); setReviewing(false) }
  const edit = (item: SharedPersona): void => open({ id: item.id, revision: item.revision, name: item.name, description: item.description, instructions: item.instructions ?? '', modelId: item.modelId, sourceIds: item.sourceIds, memberIds: item.memberIds ?? [], groupIds: item.groupIds ?? [], status: item.status === 'revoked' ? 'draft' : item.status, skillVersionIds: item.skillVersionIds, knowledgeBaseIds: item.knowledgeBaseIds, sourceAccess: item.sourceAccess ?? {} })
  const catalog = state.catalog
  const sourceName = (id: string): string => catalog?.sources.find(item => item.id === id)?.name ?? id
  const accessText = (value: PersonaSourceAccess | undefined): string => t(`sharing.personas.access.${value ?? 'own'}`)
  const setAccess = (id: string, value: string): void => {
    if (!draft) return
    const next = { ...draft.sourceAccess }
    if (value === 'answer' || value === 'download') next[id] = value; else delete next[id]
    setDraft({ ...draft, sourceAccess: next })
  }
  const selection = (label: string, field: 'sourceIds' | 'memberIds' | 'groupIds' | 'skillVersionIds' | 'knowledgeBaseIds', items: { id: string; name: string }[], help?: string): React.JSX.Element => {
    const current = draft?.[field] ?? []
    // Bound items the server no longer offers stay listed so they can be removed.
    const options = [...items, ...current.filter(id => !items.some(item => item.id === id)).map(id => ({ id, name: t('sharing.personas.unavailable', { id: id.slice(0, 8) }) }))]
    return <label className="field"><span>{label}</span><select multiple value={current} onChange={event => {
      const chosen = Array.from(event.target.selectedOptions, option => option.value)
      // Keep the order of selection; for Skills it is the priority.
      if (draft) setDraft({ ...draft, [field]: [...current.filter(id => chosen.includes(id)), ...chosen.filter(id => !current.includes(id))] })
    }}>{options.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>{help && <small>{help}</small>}</label>
  }
  const addLocal = async (): Promise<void> => {
    const files = await window.goodbuddy.sharing.pickPersonaKnowledge()
    const accepted: PendingFile[] = []
    for (const file of files) {
      if (file.size > personaKnowledgeMaxBytes) notify({ tone: 'error', message: t('sharing.personas.fileTooLarge', { name: file.name }) })
      else accepted.push({ ...file, access: 'answer' })
    }
    setPending(current => [...current, ...accepted])
  }
  const tooMany = (draft?.sourceIds.length ?? 0) + pending.length > MAX_SOURCES
  const tooManySkills = (draft?.skillVersionIds.length ?? 0) > personaMaxSkills
  const tooManyBases = (draft?.knowledgeBaseIds.length ?? 0) > personaMaxKnowledgeBases
  const invalid = tooMany || tooManySkills || tooManyBases
  /** Uploads pending files one by one, merging each into the draft at once so a retry does not upload it again. */
  const confirm = (): Promise<void> => run(async () => {
    let next = draft!
    for (const file of pending) {
      setProgress(t('sharing.personas.preview.uploading', { name: file.name }))
      const source = await window.goodbuddy.sharing.uploadPersonaKnowledge(file.token)
      next = { ...next, sourceIds: [...next.sourceIds, source.id], sourceAccess: { ...next.sourceAccess, [source.id]: file.access } }
      setDraft(next); setPending(current => current.filter(item => item.token !== file.token))
    }
    setProgress('')
    await store.save(next)
    open(undefined)
  }, t('sharing.personas.savedNotice'))
  const names = (ids: string[], items: { id: string; name: string }[] | undefined): string[] => ids.map(id => items?.find(item => item.id === id)?.name ?? id)
  const audience = draft ? [...names(draft.memberIds, catalog?.subjects.members), ...names(draft.groupIds, catalog?.subjects.groups)] : []
  const skills = catalog?.skills.map(item => ({ id: item.versionId, name: `${item.name} · ${item.version}` })) ?? []
  return <section className="device-sharing__section" aria-labelledby="sharing-personas-heading">
    <h2 id="sharing-personas-heading">{t('sharing.personas.title')}</h2>
    <p>{t('sharing.personas.help', { serverUrl })}</p>
    <div className="device-sharing__actions"><button className="primary-button" disabled={saving || state.busy || !catalog?.canCreate} onClick={() => open(empty())}>{t('sharing.personas.create')}</button><button className="secondary-button" disabled={saving || state.busy} onClick={() => void store.load().catch(() => undefined)}>{t('sharing.personas.refresh')}</button></div>
    {state.busy && <p role="status">{t('sharing.personas.loading')}</p>}
    {state.error && <div role="alert" className="device-sharing__alert">{state.error}</div>}
    <label className="field"><span>{t('sharing.personas.search')}</span><input value={query} onChange={event => setQuery(event.target.value)} /></label>
    {catalog?.personas.length === 0 && <p>{t('sharing.personas.empty')}</p>}
    {catalog?.personas.filter(item => `${item.name} ${item.description}`.toLowerCase().includes(query.toLowerCase())).map(item => <article key={item.id}>
      <h3>{item.name} · AI · {t(`sharing.personas.status.${item.status}`)}</h3><p>{item.description}</p>
      <p>{item.origin === 'device' ? t('sharing.personas.originDevice', { device: item.sourceDeviceName ?? item.sourceDeviceId }) : t('sharing.personas.originAdmin')} · {t('sharing.personas.serverHosted')}</p>
      <div className="device-sharing__actions">
        <button className="secondary-button" disabled={state.asking || item.status !== 'published'} onClick={() => { setSelected(item); setMessage(''); store.clearAnswer() }}>{t('sharing.personas.chat')}</button>
        {item.sourceDeviceId === deviceId && item.canEdit && <><button className="secondary-button" disabled={saving} onClick={() => edit(item)}>{t('sharing.personas.configure')}</button><button className="secondary-button" disabled={saving || item.status !== 'published'} onClick={() => void run(() => store.transition(item.id, item.revision, 'pause'), t('sharing.personas.pausedNotice'))}>{t('sharing.personas.pause')}</button><button className="danger-ghost" disabled={saving || item.status === 'revoked'} onClick={() => setWithdraw(item.id)}>{t('sharing.personas.withdraw')}</button></>}
      </div>
      {withdraw === item.id && <div><p>{t('sharing.personas.withdrawHelp')}</p><button className="danger-solid" disabled={saving} onClick={() => void run(async () => { await store.transition(item.id, item.revision, 'revoke'); setWithdraw(undefined) }, t('sharing.personas.withdrawnNotice'))}>{t('sharing.personas.confirmWithdraw')}</button><button className="secondary-button" disabled={saving} onClick={() => setWithdraw(undefined)}>{t('sharing.personas.cancelWithdraw')}</button></div>}
    </article>)}
    {draft && !reviewing && <form className="device-sharing__form" onSubmit={event => { event.preventDefault(); if (!invalid) setReviewing(true) }}>
      <h3>{draft.id ? t('sharing.personas.edit') : t('sharing.personas.create')}</h3>
      <fieldset disabled={saving}>
        <label className="field"><span>{t('sharing.personas.fields.name')}</span><input required maxLength={120} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
        <label className="field"><span>{t('sharing.personas.fields.description')}</span><input maxLength={2000} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} /></label>
        <label className="field"><span>{t('sharing.personas.fields.instructions')}</span><textarea required maxLength={8000} rows={4} value={draft.instructions} onChange={event => setDraft({ ...draft, instructions: event.target.value })} /></label>
        <label className="field"><span>{t('sharing.personas.fields.model')}</span><select required value={draft.modelId} onChange={event => setDraft({ ...draft, modelId: event.target.value })}><option value="">{t('sharing.personas.fields.modelPlaceholder')}</option>{catalog?.models.map(item => <option key={item.id} value={item.id}>{item.alias}</option>)}</select></label>
        {selection(t('sharing.personas.skill'), 'skillVersionIds', skills, t('sharing.personas.skillHelp', { count: personaMaxSkills }))}
        {tooManySkills && <p role="alert">{t('sharing.personas.tooManySkills', { count: personaMaxSkills })}</p>}
        <fieldset>
          <legend>{t('sharing.personas.knowledge')}</legend>
          {selection(t('sharing.personas.fields.sources'), 'sourceIds', catalog?.sources ?? [])}
          {draft.sourceIds.filter(id => catalog?.sources.find(item => item.id === id)?.owned).map(id => <label key={id} className="field"><span>{t('sharing.personas.accessLabel', { name: sourceName(id) })}</span><select value={draft.sourceAccess?.[id] ?? 'own'} onChange={event => setAccess(id, event.target.value)}><option value="own">{t('sharing.personas.access.own')}</option><option value="answer">{t('sharing.personas.access.answer')}</option><option value="download">{t('sharing.personas.access.download')}</option></select></label>)}
          {pending.map(file => <div key={file.token} className="field"><span>{file.name} · {t('sharing.personas.localSize', { size: Math.max(1, Math.round(file.size / 1024)) })}</span><div className="device-sharing__actions"><select aria-label={t('sharing.personas.accessLabel', { name: file.name })} value={file.access} onChange={event => setPending(current => current.map(item => item.token === file.token ? { ...item, access: event.target.value as PersonaSourceAccess } : item))}><option value="answer">{t('sharing.personas.access.answer')}</option><option value="download">{t('sharing.personas.access.download')}</option></select><button type="button" className="secondary-button" onClick={() => setPending(current => current.filter(item => item.token !== file.token))}>{t('sharing.personas.removeLocal')}</button></div></div>)}
          <div className="device-sharing__actions"><button type="button" className="secondary-button" onClick={() => void addLocal().catch(error => notify({ tone: 'error', message: String(error) }))}>{t('sharing.personas.addLocal')}</button></div>
          {tooMany && <p role="alert">{t('sharing.personas.tooManySources')}</p>}
          <p>{t('sharing.personas.sourcesHelp')}</p>
          <p>{t('sharing.personas.accessHelp')}</p>
          {(catalog?.knowledgeBases.length || draft.knowledgeBaseIds.length) ? selection(t('sharing.personas.knowledgeBases'), 'knowledgeBaseIds', catalog?.knowledgeBases ?? [], t('sharing.personas.knowledgeBasesHelp')) : null}
          {tooManyBases && <p role="alert">{t('sharing.personas.tooManyBases', { count: personaMaxKnowledgeBases })}</p>}
        </fieldset>
        {selection(t('sharing.personas.fields.members'), 'memberIds', catalog?.subjects.members ?? [])}
        {selection(t('sharing.personas.fields.groups'), 'groupIds', catalog?.subjects.groups ?? [])}
        <label className="field"><span>{t('sharing.personas.fields.status')}</span><select value={draft.status} onChange={event => setDraft({ ...draft, status: event.target.value as PersonaDraft['status'] })}><option value="draft">{t('sharing.personas.status.draft')}</option><option value="published">{t('sharing.personas.status.published')}</option><option value="paused">{t('sharing.personas.status.paused')}</option></select></label>
      </fieldset>
      <div className="device-sharing__actions"><button className="primary-button" disabled={saving || !draft.modelId || invalid}>{t('sharing.personas.review')}</button><button type="button" className="secondary-button" disabled={saving} onClick={() => open(undefined)}>{t('sharing.personas.cancelEdit')}</button></div>
    </form>}
    {draft && reviewing && <section className="device-sharing__form" aria-labelledby="persona-preview-heading">
      <h3 id="persona-preview-heading">{t('sharing.personas.preview.title')}</h3>
      <p>{t('sharing.personas.preview.server', { serverUrl })}</p>
      <dl className="device-sharing__preview">
        <dt>{t('sharing.personas.fields.name')}</dt><dd>{draft.name}</dd>
        {draft.description && <><dt>{t('sharing.personas.fields.description')}</dt><dd>{draft.description}</dd></>}
        <dt>{t('sharing.personas.preview.instructions')}</dt><dd className="device-sharing__answer">{draft.instructions}</dd>
        <dt>{t('sharing.personas.preview.model')}</dt><dd>{catalog?.models.find(item => item.id === draft.modelId)?.alias ?? draft.modelId}</dd>
        <dt>{t('sharing.personas.preview.skill')}</dt><dd>{draft.skillVersionIds.length ? <ol>{names(draft.skillVersionIds, skills).map((name, index) => <li key={draft.skillVersionIds[index]}>{name}</li>)}</ol> : t('sharing.personas.noSkill')}</dd>
        <dt>{t('sharing.personas.knowledgeBases')}</dt><dd>{draft.knowledgeBaseIds.length ? <ul>{names(draft.knowledgeBaseIds, catalog?.knowledgeBases).map((name, index) => <li key={draft.knowledgeBaseIds[index]}>{name}</li>)}</ul> : t('sharing.personas.preview.none')}</dd>
        <dt>{t('sharing.personas.preview.sources')}</dt><dd>{draft.sourceIds.length ? <ul>{draft.sourceIds.map(id => <li key={id}>{sourceName(id)} · {accessText(draft.sourceAccess?.[id])}</li>)}</ul> : t('sharing.personas.preview.none')}</dd>
        <dt>{t('sharing.personas.preview.uploads')}</dt><dd>{pending.length ? <ul>{pending.map(file => <li key={file.token}>{file.name} · {accessText(file.access)}</li>)}</ul> : t('sharing.personas.preview.none')}</dd>
        <dt>{t('sharing.personas.preview.audience')}</dt><dd>{audience.length ? audience.join('、') : t('sharing.personas.preview.noAudience')}</dd>
        <dt>{t('sharing.personas.preview.status')}</dt><dd>{t(`sharing.personas.status.${draft.status}`)}</dd>
      </dl>
      <p>{t('sharing.personas.preview.privacy')}</p>
      {progress && <p role="status">{progress}</p>}
      <div className="device-sharing__actions"><button className="primary-button" disabled={saving} onClick={() => void confirm()}>{t('sharing.personas.preview.confirm')}</button><button type="button" className="secondary-button" disabled={saving} onClick={() => setReviewing(false)}>{t('sharing.personas.preview.back')}</button></div>
    </section>}
    {selected && <section aria-label={t('sharing.personas.chatLabel')}><h3>{t('sharing.personas.chatTitle', { name: selected.name })}</h3><p>{t('sharing.personas.chatHelp')}</p><form onSubmit={event => { event.preventDefault(); void store.chat(selected.id, message).catch(() => undefined) }}><label className="field"><span>{t('sharing.personas.question')}</span><textarea required maxLength={8000} value={message} disabled={state.asking} onChange={event => setMessage(event.target.value)} /></label><button className="primary-button" disabled={state.asking || !message.trim()}>{t('sharing.personas.send')}</button>{state.asking && <button className="secondary-button" type="button" onClick={() => void store.cancel().catch(error => notify({ tone: 'error', message: String(error) }))}>{t('sharing.personas.cancelAnswer')}</button>}</form>{state.answer && <article><h4>{t('sharing.personas.answerTitle', { model: state.answer.model })}</h4>{state.answer.skills.map(item => <p key={item.versionId}>{t('sharing.personas.loadedSkill', { name: item.name, version: item.version })}</p>)}{state.answer.knowledge.map(item => item.status === 'failed' ? <p key={item.id} role="alert">{t('sharing.personas.baseFailed', { name: item.name, reason: item.reason })}</p> : item.status === 'empty' ? <p key={item.id}>{t('sharing.personas.baseEmpty', { name: item.name })}</p> : item.queryTruncated ? <p key={item.id}>{t('sharing.personas.baseTruncated', { name: item.name })}</p> : null)}<div className="device-sharing__answer">{state.answer.answer}</div>{state.answer.sources.map((source, index) => <p key={source.id}>{t('sharing.personas.source', { index: index + 1, name: source.name, filename: source.filename, version: source.versionId })}{source.downloadable === false ? ` · ${t('sharing.personas.answerOnly')}` : ''}</p>)}{state.answer.citations.map(item => <details key={item.index}><summary>{t('sharing.personas.citation', { index: item.index, base: item.knowledgeBase, document: item.document })}</summary><p className="device-sharing__answer">{item.snippet}</p></details>)}</article>}</section>}
  </section>
}
