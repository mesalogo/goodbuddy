import type { PersonaCatalog } from '../../shared/sharing-personas'
import type { ExternalDocumentReference } from './external-references'

export type PersonaReferenceState =
  | { state: 'loading' }
  | { state: 'done'; items: readonly ExternalDocumentReference[] }
  | { state: 'failed'; message: string }

const MAX_PERSONA_RESULTS = 8
const loading: PersonaReferenceState = { state: 'loading' }

/**
 * Published personas offered by the `@` menu. The first subscriber (an opened
 * menu) reloads the catalog; only the latest request may publish its result,
 * and the last list stays visible while a reload runs.
 */
export function createPersonaReferenceStore(load: () => Promise<PersonaCatalog>) {
  let state: PersonaReferenceState = loading
  let generation = 0
  const listeners = new Set<() => void>()
  const publish = (current: number, next: PersonaReferenceState): void => {
    if (current !== generation) return
    state = next
    for (const listener of [...listeners]) listener()
  }
  const refresh = (): void => {
    const current = ++generation
    if (state.state === 'failed') publish(current, loading)
    void load().then(
      catalog => publish(current, {
        state: 'done',
        items: catalog.personas
          .filter(persona => persona.status === 'published')
          .map(persona => ({
            provider: 'persona' as const,
            id: persona.id,
            title: persona.name,
            ...(persona.description ? { description: persona.description } : {})
          }))
      }),
      (reason: unknown) => publish(current, { state: 'failed', message: reason instanceof Error ? reason.message : String(reason) })
    )
  }
  return {
    getState: (): PersonaReferenceState => state,
    subscribe(listener: () => void): () => void {
      if (listeners.size === 0) refresh()
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    }
  }
}

export type PersonaReferenceStore = ReturnType<typeof createPersonaReferenceStore>

/** Personas whose name or description contains the typed query; all of them for an empty query. */
export function filterPersonaReferences(items: readonly ExternalDocumentReference[], query: string): ExternalDocumentReference[] {
  const term = query.trim().toLocaleLowerCase()
  return (term
    ? items.filter(item => item.title.toLocaleLowerCase().includes(term) || item.description?.toLocaleLowerCase().includes(term))
    : items).slice(0, MAX_PERSONA_RESULTS)
}
