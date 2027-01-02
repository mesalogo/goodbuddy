import { Download, Upload } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { dataTransferManifestSchema, type DataTransferBundle, type DataTransferSection } from '../../shared/data-transfer-contracts'
import type { LocalConversationSaveBatch } from '../../shared/assistant-contracts'
import type { AppNotificationInput } from './notifications'

type Props = {
  onClearLocalData: () => Promise<void>
  onNotify?: (notification: AppNotificationInput) => void
}

const sections: DataTransferSection[] = ['projects', 'conversations', 'platformSettings']

export function DataSecuritySettingsSection({ onClearLocalData, onNotify }: Props): React.JSX.Element {
  const { t } = useTranslation('settingsSections')
  const { t: settingsT } = useTranslation('settings')
  const [selected, setSelected] = useState<Record<DataTransferSection, boolean>>({ projects: true, conversations: true, platformSettings: true })
  const [busy, setBusy] = useState<'export' | 'import' | 'clear' | undefined>()
  const [preview, setPreview] = useState<{ payload: DataTransferBundle }>()
  const [importSelected, setImportSelected] = useState<Record<DataTransferSection, boolean>>({ projects: true, conversations: true, platformSettings: true })
  const [error, setError] = useState<string>()
  const [confirmingClear, setConfirmingClear] = useState(false)

  const toggle = (section: DataTransferSection): void => setSelected(current => ({ ...current, [section]: !current[section] }))

  const exportData = async (): Promise<void> => {
    const chosen = sections.filter(section => selected[section])
    if (!chosen.length) return
    setBusy('export'); setError(undefined)
    try {
      const info = await window.goodbuddy.app.getInfo()
      const bundle: DataTransferBundle = {
        manifest: { format: 'goodbuddy-data-export', version: 1, exportedAt: new Date().toISOString(), appVersion: info.version, sections: chosen, containsCredentials: false }
      }
      if (selected.projects) bundle.projects = await window.goodbuddy.projects.list(true)
      if (selected.conversations) bundle.conversations = await window.goodbuddy.conversations.list()
      if (selected.platformSettings) {
        const applicationSettings = await window.goodbuddy.updates!.getSettings()
        const application = { ...applicationSettings }
        delete (application as Record<string, unknown>).warnings
        bundle.platformSettings = { application }
        if (window.goodbuddy.shortcuts) {
          const shortcuts = await window.goodbuddy.shortcuts.getSettings()
          bundle.platformSettings.shortcut = shortcuts.settings
          bundle.platformSettings.inAppShortcut = shortcuts.inApp
        }
      }
      if (!window.goodbuddy.app.exportData) throw new Error(t('platformFeatures.errors.serviceUnavailable'))
      const saved = await window.goodbuddy.app.exportData(JSON.stringify(bundle))
      if (saved) onNotify?.({ tone: 'success', message: t('platformFeatures.dataSecurity.notifications.exported'), dedupeKey: 'data-exported' })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('platformFeatures.dataSecurity.errors.exportFailed'))
    } finally { setBusy(undefined) }
  }

  const importData = async (): Promise<void> => {
    setBusy('import'); setError(undefined)
    try {
      if (!window.goodbuddy.app.importData) throw new Error(t('platformFeatures.errors.serviceUnavailable'))
      const text = await window.goodbuddy.app.importData()
      if (!text) return
      const parsed = JSON.parse(text) as DataTransferBundle
      const manifest = dataTransferManifestSchema.parse(parsed.manifest)
      const available = new Set(manifest.sections)
      setImportSelected({
        projects: available.has('projects'),
        conversations: available.has('conversations'),
        platformSettings: available.has('platformSettings')
      })
      setPreview({ payload: { ...parsed, manifest } })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('platformFeatures.dataSecurity.errors.importFailed'))
    } finally { setBusy(undefined) }
  }

  const applyImport = async (): Promise<void> => {
    if (!preview) return
    setBusy('import'); setError(undefined)
    try {
      const projectIds = new Map<string, string>()
      const existingProjects = await window.goodbuddy.projects.list(true)
      const existingProjectIds = new Map(existingProjects.map(project => [project.id, project.id]))
      const defaultProjectId = existingProjects.find(item => item.builtInDefault)?.id
      for (const project of importSelected.projects ? preview.payload.projects ?? [] : []) {
        if (project.builtInDefault) {
          const currentDefault = existingProjects.find(item => item.builtInDefault)
          if (currentDefault) projectIds.set(project.id, currentDefault.id)
          continue
        }
        const created = await window.goodbuddy.projects.create({ name: `${project.name}（导入）`, description: project.description, rootPath: project.rootPath, runtimeSelection: project.runtimeSelection })
        projectIds.set(project.id, created.id)
      }
      const conversations = importSelected.conversations ? preview.payload.conversations ?? [] : []
      const conversationIds = new Map(conversations.map(conversation => [conversation.id, crypto.randomUUID()]))
      const messageIds = new Map(conversations.flatMap(conversation => conversation.messages).map(message => [message.id, crypto.randomUUID()]))
      const batch: LocalConversationSaveBatch = conversations.map(conversation => {
        const conversationId = conversationIds.get(conversation.id) as string
        const { messages, ...header } = conversation
        delete (header as Record<string, unknown>).activeRequest
        delete (header as Record<string, unknown>).remote
        delete (header as Record<string, unknown>).pinned
        delete (header as Record<string, unknown>).knowledgeLibraryIds
        const projectId = conversation.projectId
          ? projectIds.get(conversation.projectId) ?? existingProjectIds.get(conversation.projectId) ?? defaultProjectId
          : undefined
        const branch = header.branch
        const mappedBranch = branch ? {
          ...branch,
          sourceConversationId: conversationIds.get(branch.sourceConversationId) ?? branch.sourceConversationId,
          sourceMessageId: branch.sourceMessageId ? messageIds.get(branch.sourceMessageId) ?? branch.sourceMessageId : undefined
        } : undefined
        return {
          header: { ...header, id: conversationId, projectId, branch: mappedBranch } as never,
          messages: messages.map(message => ({
            ...message,
            id: messageIds.get(message.id) as string,
            copiedFromMessageId: message.copiedFromMessageId ? messageIds.get(message.copiedFromMessageId) ?? message.copiedFromMessageId : undefined
          }) as never)
        }
      })
      for (let index = 0; index < batch.length; index += 100) await window.goodbuddy.conversations.saveLocal(batch.slice(index, index + 100))
       if (importSelected.platformSettings && preview.payload.platformSettings?.application) await window.goodbuddy.updates!.updateSettings(preview.payload.platformSettings.application)
       if (importSelected.platformSettings && preview.payload.platformSettings && window.goodbuddy.shortcuts) {
        if (preview.payload.platformSettings.shortcut) await window.goodbuddy.shortcuts.updateSettings(preview.payload.platformSettings.shortcut)
        if (preview.payload.platformSettings.inAppShortcut) await window.goodbuddy.shortcuts.updateInAppSettings(preview.payload.platformSettings.inAppShortcut)
      }
       setPreview(undefined)
      onNotify?.({ tone: 'success', message: t('platformFeatures.dataSecurity.notifications.imported', { projects: projectIds.size, conversations: conversations.length }), dedupeKey: 'data-imported' })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('platformFeatures.dataSecurity.errors.importFailed'))
    } finally { setBusy(undefined) }
  }

  return <>
    <section className="settings-section" aria-labelledby="platform-data-security-heading">
      <div className="settings-section__title"><strong id="platform-data-security-heading">{t('platformFeatures.dataSecurity.transferTitle')}</strong><small>{t('platformFeatures.dataSecurity.transferDescription')}</small></div>
      {sections.map(section => <label className="toggle-row" key={section}><input type="checkbox" checked={selected[section]} onChange={() => toggle(section)} /><span>{t(`platformFeatures.dataSecurity.sections.${section}`)}</span></label>)}
      <div className="update-settings__actions">
        <button className="secondary-button" disabled={busy !== undefined} onClick={() => void importData()} type="button"><Upload aria-hidden="true" size={13} />{busy === 'import' ? t('platformFeatures.dataSecurity.importing') : t('platformFeatures.dataSecurity.import')}</button>
        <button className="primary-button" disabled={busy !== undefined || !sections.some(section => selected[section])} onClick={() => void exportData()} type="button"><Download aria-hidden="true" size={13} />{busy === 'export' ? t('platformFeatures.dataSecurity.exporting') : t('platformFeatures.dataSecurity.export')}</button>
      </div>
      <p className="settings-notice">{t('platformFeatures.dataSecurity.credentialNotice')}</p>
      {error && <p className="settings-warning" role="alert">{error}</p>}
    </section>
     {preview && <section className="settings-section" aria-labelledby="platform-data-import-preview-heading"><div className="settings-section__title"><strong id="platform-data-import-preview-heading">{t('platformFeatures.dataSecurity.previewTitle')}</strong><small>{t('platformFeatures.dataSecurity.previewSummary', { projects: preview.payload.projects?.length ?? 0, conversations: preview.payload.conversations?.length ?? 0 })}</small></div>{preview.payload.manifest.sections.map(section => <label className="toggle-row" key={`import-${section}`}><input type="checkbox" checked={importSelected[section]} onChange={() => setImportSelected(current => ({ ...current, [section]: !current[section] }))} /><span>{t(`platformFeatures.dataSecurity.sections.${section}`)}</span></label>)}<div className="update-settings__actions"><button className="secondary-button" disabled={busy !== undefined} onClick={() => setPreview(undefined)} type="button">{settingsT('actions.cancel')}</button><button className="primary-button" disabled={busy !== undefined || !preview.payload.manifest.sections.some(section => importSelected[section])} onClick={() => void applyImport()} type="button">{t('platformFeatures.dataSecurity.confirmImport')}</button></div></section>}
    <section className="settings-section settings-section--danger" aria-labelledby="platform-clear-data-heading"><div><strong id="platform-clear-data-heading">{settingsT('localData.title')}</strong><p>{settingsT('localData.description')}</p></div>{confirmingClear ? <div className="danger-actions"><button className="secondary-button" disabled={busy === 'clear'} onClick={() => setConfirmingClear(false)} type="button">{settingsT('actions.cancel')}</button><button className="danger-button" disabled={busy === 'clear'} onClick={() => { setBusy('clear'); void onClearLocalData().then(() => setConfirmingClear(false)).catch(reason => setError(reason instanceof Error ? reason.message : settingsT('errors.clearLocalData'))).finally(() => setBusy(undefined)) }} type="button">{busy === 'clear' ? settingsT('actions.clearing') : settingsT('actions.clearLocalData')}</button></div> : <button className="danger-button" onClick={() => setConfirmingClear(true)} type="button">{settingsT('actions.clearLocalData')}</button>}</section>
  </>
}
