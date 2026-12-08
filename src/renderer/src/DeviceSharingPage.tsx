import { Network } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { SharingCatalog, SharingSettings } from '../../shared/device-sharing-contracts'
import { sharingSettingsInputSchema } from '../../shared/device-sharing-contracts'
import { EmptyState, PageHeader, PageTabs, SegmentedControl } from './WorkspacePrimitives'
import type { AppNotificationInput } from './notifications'
import './device-sharing.css'
import { SharingModelConfigs } from './SharingModelConfigs'
import { SharingPersonas } from './SharingPersonas'
import { SharingKnowledge } from './SharingKnowledge'

export function DeviceSharingPage({ notify }: { notify: (input: AppNotificationInput) => void }): React.JSX.Element {
  const { t } = useTranslation('app')
  const [activeTab, setActiveTab] = useState<'mine' | 'shared' | 'knowledge' | 'personas'>('mine')
  const [settings, setSettings] = useState<SharingSettings>()
  const [name, setName] = useState('')
  const [serverUrl, setServerUrl] = useState('')
  const [authenticationMode, setAuthenticationMode] = useState<'anonymous' | 'account'>('anonymous')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [catalog, setCatalog] = useState<SharingCatalog>()
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const pending = useRef(false)
  useEffect(() => {
    let active = true
    void window.goodbuddy.sharing.getSettings().then(async next => {
      if (!active) return
      setSettings(next); setName(next.name); setServerUrl(next.serverUrl)
      const snapshot = await window.goodbuddy.sharing.getCatalog()
      if (active) { setCatalog(snapshot); setError(''); if (snapshot.authenticationMode) setAuthenticationMode(snapshot.authenticationMode); if (snapshot.member) setUsername(snapshot.member.username) }
    }).catch((reason: unknown) => { if (active) setError(String(reason)) })
      .finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [reload])

  const refresh = async (): Promise<void> => {
    try {
      const snapshot = await window.goodbuddy.sharing.getCatalog()
      setCatalog(snapshot)
      if (snapshot.authenticationMode) setAuthenticationMode(snapshot.authenticationMode)
      if (snapshot.member) setUsername(snapshot.member.username)
      setError('')
    } catch (reason) {
      setCatalog(undefined)
      setError(String(reason))
    }
  }
  const run = async (action: () => Promise<unknown>, message?: string): Promise<void> => {
    if (pending.current) return
    pending.current = true; setBusy(true)
    try {
      await action()
      if (message) notify({ tone: 'success', message })
    } catch (reason) {
      notify({ tone: 'error', message: String(reason), dedupeKey: 'device-sharing-action' })
    } finally { pending.current = false; setBusy(false) }
  }
  const dirty = settings && (name !== settings.name || serverUrl !== settings.serverUrl)
  const registered = catalog?.registrationStatus === 'approved'
  const validSettings = sharingSettingsInputSchema.safeParse({ name, serverUrl }).success
  const validRegistration = authenticationMode === 'anonymous' || (/^[a-zA-Z0-9_.@-]{3,64}$/.test(username.trim()) && Boolean(password))
  const register = async (): Promise<void> => {
    if (busy || dirty || !validRegistration) return
    await run(async () => {
      const authentication = authenticationMode === 'account' ? { mode: 'account' as const, username: username.trim(), password } : { mode: 'anonymous' as const }
      setPassword('')
      const device = await window.goodbuddy.sharing.registerDevice(authentication)
      notify({ tone: device.registrationStatus === 'approved' ? 'success' : 'info', message: t(`sharing.registrationStatus.${device.registrationStatus ?? 'unregistered'}`) })
      await refresh()
    })
  }
  const myDevices = catalog?.devices.filter(device => device.id === settings?.deviceId) ?? []
  const sharedDevices = catalog?.devices.filter(device => device.id !== settings?.deviceId) ?? []
  const tabs = [
    { id: 'mine' as const, label: t('sharing.tabs.mine') },
    { id: 'shared' as const, label: t('sharing.tabs.shared') },
    { id: 'knowledge' as const, label: t('sharing.tabs.knowledge') },
    { id: 'personas' as const, label: t('sharing.tabs.personas') }
  ]

  return <>
    <PageHeader headingId="device-sharing-title" icon={<Network size={20} />} title={t('sharing.title')} help={t('sharing.boundary')}
      actions={<button className="secondary-button" disabled={busy} onClick={() => {
        if (!settings) { setBusy(true); setReload(value => value + 1) }
        else void run(refresh)
      }}>{t('sharing.refresh')}</button>} />
    <div className="device-sharing" aria-busy={busy}>
      <PageTabs ariaLabel={t('sharing.tabsLabel')} idPrefix="sharing" variant="segmented" onChange={setActiveTab} tabs={tabs} value={activeTab} />
      {busy && <p role="status">{t('sharing.working')}</p>}
      {catalog?.registrationStatus && <p role="status">{t(`sharing.registrationStatus.${catalog.registrationStatus}`)}</p>}
      {error && <div role="alert" className="device-sharing__alert">{t('sharing.loadFailed')} {error}</div>}
      {activeTab === 'personas' && <div id="sharing-panel-personas" className="device-sharing__panel" role="tabpanel" aria-labelledby="sharing-tab-personas">{settings && registered && !dirty ? <SharingPersonas key={settings.serverUrl} serverUrl={settings.serverUrl} deviceId={settings.deviceId} notify={notify} /> : <p>{t('sharing.requireRegistration')}</p>}</div>}
      {activeTab === 'knowledge' && <div id="sharing-panel-knowledge" className="device-sharing__panel" role="tabpanel" aria-labelledby="sharing-tab-knowledge">{!settings || !registered || dirty ? <p>{t('sharing.requireRegistration')}</p> : catalog?.authenticationMode !== 'account' || !catalog.member ? <p>{t('sharing.knowledge.accountRequired')}</p> : <SharingKnowledge key={settings.serverUrl} notify={notify} />}</div>}
      {activeTab === 'mine' && <div id="sharing-panel-mine" className="device-sharing__panel" role="tabpanel" aria-labelledby="sharing-tab-mine">
      {settings && <section className="device-sharing__section" aria-labelledby="sharing-settings">
        <h2 id="sharing-settings">{t('sharing.thisDevice')}</h2>
        <p>{t('sharing.deviceId')}: <code>{settings.deviceId}</code></p>
          <form className="device-sharing__settings-form" onSubmit={event => { event.preventDefault(); void run(async () => {
          const next = await window.goodbuddy.sharing.saveSettings({ name, serverUrl })
          setSettings(next); setName(next.name); setServerUrl(next.serverUrl); setCatalog(undefined)
          await refresh()
        }, t('sharing.saved')) }}>
          <label className="field"><span>{t('sharing.serverUrl')}</span><input type="url" required value={serverUrl} disabled={busy} onChange={event => { setServerUrl(event.target.value); setPassword('') }} /></label>
          <label className="field"><span>{t('sharing.deviceName')}</span><input required maxLength={200} value={name} disabled={busy} onChange={event => setName(event.target.value)} /></label>
          <fieldset className="device-sharing__authentication" disabled={busy}>
            <legend>{t('sharing.authentication.title')}</legend>
            <SegmentedControl ariaLabel={t('sharing.authentication.title')} disabled={busy} value={authenticationMode} onChange={value => { setAuthenticationMode(value); setPassword('') }} options={[{ value: 'anonymous', label: t('sharing.authentication.anonymous') }, { value: 'account', label: t('sharing.authentication.account') }]} />
            <p>{t(authenticationMode === 'account' ? 'sharing.authentication.accountHelp' : 'sharing.authentication.anonymousHelp')}</p>
            {authenticationMode === 'account' && <div className="device-sharing__account-fields">
              <label className="field"><span>{t('sharing.authentication.username')}</span><input autoComplete="username" maxLength={64} value={username} onChange={event => setUsername(event.target.value)} /></label>
              <label className="field"><span>{t('sharing.authentication.password')}</span><input type="password" autoComplete="current-password" maxLength={1024} value={password} onChange={event => setPassword(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void register() } }} /></label>
            </div>}
          </fieldset>
          <div className="device-sharing__actions">
            <button className="secondary-button" disabled={busy || !dirty || !validSettings}>{t('sharing.save')}</button>
            <button type="button" className="secondary-button" disabled={busy || Boolean(dirty) || !validRegistration} onClick={() => void register()}>{t('sharing.register')}</button>
          </div>
          {dirty && <p>{t('sharing.saveFirst')}</p>}
          {catalog?.member && <p>{t('sharing.authentication.linked', { name: catalog.member.displayName, username: catalog.member.username })}</p>}
        </form>
      </section>}
      {settings && <SharingModelConfigs key={settings.serverUrl} />}
      <section className="device-sharing__section" aria-labelledby="sharing-devices">
        <h2 id="sharing-devices">{t('sharing.devices')}</h2>
        {myDevices.length === 0 && <EmptyState title={t('sharing.noDevices')} description={t('sharing.registerFirst')} />}
        {myDevices.map(device => <article key={device.id}>
          <h3>{device.name} {device.id === settings?.deviceId && <small>({t('sharing.thisDevice')})</small>}</h3>
          <p>{device.platform} · {device.appVersion} · <code>{device.id}</code></p>
          <p>{t('sharing.updatedAt')}: {device.updatedAt}</p>
        </article>)}
      </section>
      </div>}
      {activeTab === 'shared' && <div id="sharing-panel-shared" className="device-sharing__panel" role="tabpanel" aria-labelledby="sharing-tab-shared">
        <section className="device-sharing__section" aria-labelledby="sharing-shared-devices">
          <h2 id="sharing-shared-devices">{t('sharing.sharedDevices')}</h2>
          {sharedDevices.length === 0 && <EmptyState title={t('sharing.noSharedDevices')} description={t('sharing.sharedDevicesHelp')} />}
          {sharedDevices.map(device => <article key={device.id}>
            <h3>{device.name}</h3>
            <p>{device.platform} · {device.appVersion} · <code>{device.id}</code></p>
            <p>{t('sharing.updatedAt')}: {device.updatedAt}</p>
          </article>)}
        </section>
      </div>}
    </div>
  </>
}
