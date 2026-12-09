import { CircleUserRound, FileText, Library } from 'lucide-react'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { ChannelIcon } from './ChannelIcon'
import {
  referenceKey,
  referencesInDraft,
  type ExternalDocumentReference,
  type ExternalReferenceProvider,
  type ExternalReferenceSources
} from './external-references'
import { filterPersonaReferences, type PersonaReferenceState, type PersonaReferenceStore } from './persona-reference-store'
import './external-references.css'

type DocumentProvider = Exclude<ExternalReferenceProvider, 'persona'>
const SEARCH_DELAY_MS = 250
const providers: readonly DocumentProvider[] = ['local', 'feishu', 'wecom']
const noPersonaState: PersonaReferenceState = { state: 'done', items: [] }
const noSubscription = (): (() => void) => () => undefined
const getNoPersonaState = (): PersonaReferenceState => noPersonaState
const noLibraryIds: readonly string[] = []
// Stable empties: a fresh object or array each render would loop through onItemsChange.
const noResults: Partial<Record<ExternalReferenceProvider, ProviderResult>> = {}
const noItems: readonly ExternalDocumentReference[] = []

type ProviderResult =
  | { state: 'loading' }
  | { state: 'done'; items: ExternalDocumentReference[] }
  | { state: 'failed'; message: string }

async function search(provider: DocumentProvider, query: string, libraryIds: readonly string[]): Promise<ExternalDocumentReference[]> {
  if (provider === 'local') {
    const docs = await window.goodbuddy.knowledge.searchDocuments({ libraryIds: [...libraryIds], query })
    return docs.map(doc => ({ provider, ...doc, title: /^https?:/u.test(doc.path) ? doc.title : doc.path.split(/[\\/]/u).pop() || doc.title }))
  }
  if (provider === 'wecom') {
    const docs = await window.goodbuddy.wecom!.searchDocuments({ query })
    return docs.map((doc) => ({ provider, id: doc.id, title: doc.name, type: doc.type, ...(doc.url ? { url: doc.url } : {}) }))
  }
  const items = await window.goodbuddy.feishu!.searchDocuments({ query })
  return items.flatMap((item): ExternalDocumentReference[] => item.kind === 'node' || item.kind === 'file'
    ? [{ provider, id: item.token, title: item.name, kind: item.kind, ...(item.type ? { type: item.type } : {}), ...(item.url ? { url: item.url } : {}) }]
    : [])
}

/**
 * The `@` popup above the composer: searches each ready platform with the
 * typed text and lists unready ones with a way to fix them. Keyboard input
 * stays in the textarea; the parent forwards arrow keys through `activeIndex`.
 */
const MENU_WIDTH = 440
const MENU_GAP = 6

export function ExternalReferenceMenu({
  anchor,
  query,
  sources,
  libraryIds = noLibraryIds,
  selected,
  draft,
  activeIndex,
  personas,
  onActiveIndexChange,
  onItemsChange,
  onPick,
  onResolve
}: {
  /** The "@" position inside the input box; without it the menu sits at the input's top-left. */
  anchor?: { top: number; left: number; height: number; containerWidth: number }
  query: string
  sources: ExternalReferenceSources
  libraryIds?: readonly string[]
  selected: readonly ExternalDocumentReference[]
  draft?: string
  activeIndex: number
  /** Published ShareServer personas; listed when `sources.persona` is set. */
  personas?: PersonaReferenceStore
  onActiveIndexChange: (index: number) => void
  onItemsChange: (items: readonly ExternalDocumentReference[]) => void
  onPick: (reference: ExternalDocumentReference) => void
  onResolve: (provider: DocumentProvider) => void
}): React.JSX.Element {
  const { t } = useTranslation('app')
  const ready = useMemo(() => providers.filter((provider) => sources[provider]?.state === 'ready'), [sources])
  const term = query.trim()
  const personaStore = sources.persona ? personas : undefined
  const personaState = useSyncExternalStore(personaStore?.subscribe ?? noSubscription, personaStore?.getState ?? getNoPersonaState)
  const [results, setResults] = useState<{ term: string; libraryIds: readonly string[]; byProvider: Partial<Record<ExternalReferenceProvider, ProviderResult>> }>({ term: '', libraryIds: noLibraryIds, byProvider: {} })

  useEffect(() => {
    if (!term) return
    let active = true
    const timer = setTimeout(() => {
      setResults({ term, libraryIds, byProvider: Object.fromEntries(ready.map((provider) => [provider, { state: 'loading' }])) })
      for (const provider of ready) {
        void search(provider, term, libraryIds).then(
          (items) => { if (active) setResults((current) => current.term === term ? { term, libraryIds, byProvider: { ...current.byProvider, [provider]: { state: 'done', items } } } : current) },
          (reason: unknown) => {
            if (active) setResults((current) => current.term === term ? { term, libraryIds, byProvider: { ...current.byProvider, [provider]: { state: 'failed', message: reason instanceof Error ? reason.message : String(reason) } } } : current)
          }
        )
      }
    }, SEARCH_DELAY_MS)
    return () => { active = false; clearTimeout(timer) }
  }, [ready, term, libraryIds])

  const byProvider = results.term === term && results.libraryIds === libraryIds ? results.byProvider : noResults
  const inDraft = useMemo(() => draft === undefined ? selected : referencesInDraft(draft, selected), [draft, selected])
  const selectedKeys = useMemo(() => new Set(inDraft.map(referenceKey)), [inDraft])
  // A message asks at most one persona, so the group hides once one is in the draft.
  const showPersonas = personaStore !== undefined && !inDraft.some((reference) => reference.provider === 'persona')
  // Visible items per platform, numbered in display order for keyboard focus.
  const { groups, items } = useMemo(() => {
    const visible: Partial<Record<ExternalReferenceProvider, { item: ExternalDocumentReference; index: number }[]>> = {}
    const flat: ExternalDocumentReference[] = []
    if (term) {
      for (const provider of ready) {
        const result = byProvider[provider]
        if (result?.state !== 'done') continue
        visible[provider] = result.items
          .filter((item) => !selectedKeys.has(referenceKey(item)))
          .map((item) => ({ item, index: flat.push(item) - 1 }))
      }
    }
    if (showPersonas && personaState.state === 'done') {
      visible.persona = filterPersonaReferences(personaState.items, term).map((item) => ({ item, index: flat.push(item) - 1 }))
    }
    return { groups: visible, items: flat.length > 0 ? flat : noItems }
  }, [byProvider, personaState, ready, selectedKeys, showPersonas, term])
  useEffect(() => { onItemsChange(items) }, [items, onItemsChange])

  // Open just above the line holding the "@", starting at the "@" and kept inside the input box.
  const position = anchor
    ? {
        bottom: `calc(100% - ${Math.round(anchor.top)}px + ${MENU_GAP}px)`,
        left: `${Math.round(Math.max(0, Math.min(anchor.left, anchor.containerWidth - Math.min(MENU_WIDTH, anchor.containerWidth))))}px`
      }
    : undefined
  const option = ({ item, index: itemIndex }: { item: ExternalDocumentReference; index: number }): React.JSX.Element => (
    <li
      aria-selected={itemIndex === activeIndex}
      className="external-reference-menu__item"
      id={`external-reference-option-${itemIndex}`}
      key={referenceKey(item)}
      onClick={() => onPick(item)}
      onMouseEnter={() => onActiveIndexChange(itemIndex)}
      role="option"
    >
      {item.provider === 'persona' ? <CircleUserRound aria-hidden="true" size={14} /> : <FileText aria-hidden="true" size={14} />}
      <span title={item.path ?? item.description}>
        {item.title}
        {item.provider === 'local' && <small className="external-reference-menu__detail">{item.libraryName} · {item.path} · {t(`composer.references.status.${item.status}`)}</small>}
        {item.description && <small className="external-reference-menu__detail">{item.description}</small>}
      </span>
      {item.type && <small>{item.type}</small>}
    </li>
  )
  const personaLabel = t('composer.references.providers.persona')
  return (
    <div className="external-reference-menu" role="presentation" style={position} onMouseDown={(event) => event.preventDefault()}>
      <p className="external-reference-menu__hint">
        {term ? t('composer.references.searching', { query: term }) : t('composer.references.typeToSearch')}
      </p>
      <ul aria-label={t('composer.references.listLabel')} className="external-reference-menu__list" id="external-reference-menu" role="listbox">
        {providers.map((provider) => {
          const source = sources[provider]
          if (!source) return null
          const label = t(`composer.references.providers.${provider}`)
          const result = byProvider[provider]
          return (
            <li className="external-reference-menu__group" key={provider} role="presentation">
              <span className="external-reference-menu__group-label">
                {provider === 'local' ? <Library size={14} /> : <ChannelIcon channel={provider} size={14} />}
                {label}
              </span>
              {source.state === 'unavailable' ? (
                <div className="external-reference-menu__unavailable">
                  <small>{source.reason}</small>
                  <button className="secondary-button" onClick={() => onResolve(provider)} type="button">
                    {t('composer.references.resolve')}
                  </button>
                </div>
              ) : !term ? null : !result || result.state === 'loading' ? (
                <small className="external-reference-menu__status" role="status">{t('composer.references.loading')}</small>
              ) : result.state === 'failed' ? (
                <small className="external-reference-menu__status" role="alert">{result.message}</small>
              ) : !groups[provider]?.length ? (
                <small className="external-reference-menu__status">
                  {t(provider === 'feishu' ? 'composer.references.emptyFeishu' : 'composer.references.empty')}
                </small>
              ) : (
                <ul className="external-reference-menu__items" role="group" aria-label={label}>
                  {groups[provider].map(option)}
                </ul>
              )}
            </li>
          )
        })}
        {showPersonas && (
          <li className="external-reference-menu__group" role="presentation">
            <span className="external-reference-menu__group-label">
              <CircleUserRound aria-hidden="true" size={14} />
              {personaLabel}
            </span>
            {personaState.state === 'loading' ? (
              <small className="external-reference-menu__status" role="status">{t('composer.references.personaLoading')}</small>
            ) : personaState.state === 'failed' ? (
              <small className="external-reference-menu__status" role="alert">{personaState.message}</small>
            ) : !groups.persona?.length ? (
              <small className="external-reference-menu__status">{t('composer.references.personaEmpty')}</small>
            ) : (
              <ul className="external-reference-menu__items" role="group" aria-label={personaLabel}>
                {groups.persona.map(option)}
              </ul>
            )}
          </li>
        )}
      </ul>
    </div>
  )
}
