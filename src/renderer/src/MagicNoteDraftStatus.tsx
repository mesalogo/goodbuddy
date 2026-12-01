import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { magicNoteDraftStore } from './magic-note-draft-store'

export function MagicNoteDraftStatus(): React.JSX.Element {
  const { t } = useTranslation('magicNotes')
  const status = useSyncExternalStore(magicNoteDraftStore.subscribe, magicNoteDraftStore.status)
  return <span className="magic-note-draft-status" role="status">
    {t(`drafts.${status}`)}
    {status === 'error' && <button type="button" className="secondary-button"
      onClick={() => { void magicNoteDraftStore.flushAll().catch(() => undefined) }}>{t('actions.retry')}</button>}
  </span>
}
