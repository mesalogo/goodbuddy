import { useEffect, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from './WorkspacePrimitives'
import { createSharingDistributionStore } from './sharing-distribution-store'

/** Read-only status of model configurations distributed by ShareServer and applied by Main. */
export function SharingModelConfigs(): React.JSX.Element {
  const { t } = useTranslation('app')
  const [store] = useState(() => createSharingDistributionStore(window.goodbuddy.sharing))
  const { status, loaded, error, checking, checkError } = useSyncExternalStore(store.subscribe, store.getState)
  useEffect(() => store.start(), [store])
  const items = status?.items ?? []
  return <section className="device-sharing__section" aria-labelledby="sharing-models" aria-busy={!loaded}>
    <div className="device-sharing__section-heading">
      <h2 id="sharing-models">{t('sharing.models.title')}</h2>
      <button type="button" className="secondary-button" disabled={checking} onClick={() => void store.checkNow()}>{checking ? t('sharing.models.checking') : t('sharing.models.checkNow')}</button>
    </div>
    <p>{t('sharing.models.help')}</p>
    {checkError && <p role="alert">{t('sharing.models.checkFailed', { message: checkError })}</p>}
    {error && <p role="alert">{t('sharing.models.loadFailed', { message: error })}</p>}
    {loaded && !error && !status && <EmptyState title={t('sharing.models.waitingTitle')} description={t('sharing.models.waiting')} />}
    {status && <p>{t('sharing.models.lastSync', { time: new Date(status.checkedAt).toLocaleString() })}</p>}
    {status?.message && <p role="status">{t('sharing.models.syncFailed', { message: status.message })}</p>}
    {status && items.length === 0 && <EmptyState title={t('sharing.models.emptyTitle')} description={t('sharing.models.empty')} />}
    {items.map(item => <article key={item.id}>
      <h3>{item.name} · {item.model}</h3>
      <p>{t(`sharing.models.${item.routeType}`)} · {t(`sharing.models.${item.status}`)}</p>
      {item.message && <p>{item.message}</p>}
    </article>)}
    {items.some(item => item.routeType === 'custom') && <p>{t('sharing.models.customKey')}</p>}
  </section>
}
