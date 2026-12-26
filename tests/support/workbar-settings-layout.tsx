import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { SettingsPanel } from '../../src/renderer/src/SettingsPanel'
import { ApplicationCenter } from '../../src/renderer/src/ApplicationCenter'
import { DEFAULT_WORKBAR_INSTANCES, WorkbarShell } from '../../src/renderer/src/WorkbarShell'
import { UiLocaleProvider } from '../../src/renderer/src/i18n/UiLocaleProvider'
import { changeUiLocale } from '../../src/renderer/src/i18n'
import { applyAppearanceTheme } from '../../src/renderer/src/theme'
import { installBundledUiFonts } from '../../src/renderer/src/fonts'
import { defaultRuntimeSettings, type DesktopApi } from '../../src/shared/contracts'
import type { WorkbarTabInstance } from '../../src/shared/workbar-contracts'
import type { ApplicationSettingsUpdate, ModelDownloadSource } from '../../src/shared/application-settings-contracts'
import '../../src/renderer/src/styles.css'
import { defaultHttpOcrSettings } from '../../src/shared/document-parsing-contracts'
import { defaultVoiceAssistantShortcutSettings } from '../../src/shared/shortcut'

const query = new URLSearchParams(location.search)
const locale = query.get('locale') === 'en-US' ? 'en-US' : 'zh-CN'
const longName = locale === 'en-US'
  ? 'Organization shared model connection for document processing and analysis'
  : '\u7ec4\u7ec7\u5185\u90e8\u6587\u6863\u5904\u7406\u4e0e\u5206\u6790\u4e13\u7528\u5171\u4eab\u6a21\u578b\u8fde\u63a5'
const profileId = '10000000-0000-4000-8000-000000000001'
const sourceFixture = { source: 'modelscope' as ModelDownloadSource, writes: [] as ApplicationSettingsUpdate[] }
Object.defineProperty(window, 'sourceFixture', { value: sourceFixture })
Object.defineProperty(window, 'goodbuddy', { value: {
  documentParsing: {
    getSnapshot: async () => ({
      settings: { chatWorkflow: 'auto', knowledgeWorkflow: 'complete-index', localOcrModelId: 'pp-ocrv6-tiny',
        maximumPages: 100, pageTimeoutSeconds: 60, ocrProvider: 'local', httpOcr: defaultHttpOcrSettings },
      status: { nativeParsingAvailable: true, conversionAvailable: false,
        localOcr: { id: 'pp-ocrv6-tiny', displayName: 'PP-OCRv6 Tiny', available: false } },
      warnings: [], httpCredentialConfigured: false,
      ocrModels: { rootDirectory: '', selectedDownloadSource: 'modelscope', installed: [], operations: [], catalog: [{
        id: 'pp-ocrv6-tiny', displayName: 'PP-OCRv6 Tiny', description: 'Local OCR', languages: ['zh', 'en'],
        runtime: 'onnxruntime-web-wasm', quality: 'basic', speed: 'fast', recommended: true,
        license: { name: 'Apache-2.0' }, files: [],
        downloadAvailability: [{ source: 'modelscope', available: true, totalBytes: 12500000 }]
      }] }
    }),
    getOcrModelProgress: async () => ({ operations: [] })
  },
  updates: {
    getSettings: async () => ({ modelDownloadSource: sourceFixture.source, desktopNotificationsEnabled: true, conversationHtmlRenderingEnabled: true }),
    onSettingsChanged: () => () => {},
    updateSettings: async (input: ApplicationSettingsUpdate) => {
      sourceFixture.writes.push(input)
      if (input.modelDownloadSource) sourceFixture.source = input.modelDownloadSource
      return { modelDownloadSource: sourceFixture.source }
    }
  },
  shortcuts: {
    getSettings: async () => ({ settings: { enabled: true, accelerator: 'Alt+Space' },
      defaultSettings: { enabled: true, accelerator: 'Alt+Space' }, status: 'registered', displayAccelerator: 'Alt+Space' }),
    getVoiceAssistantSettings: async () => ({ settings: { ...defaultVoiceAssistantShortcutSettings },
      defaultSettings: { ...defaultVoiceAssistantShortcutSettings }, status: 'disabled', displayAccelerator: 'Ctrl+Alt+Space' })
  },
  settings: {
    getRuntime: async () => ({ ...defaultRuntimeSettings, modelProfiles: [{
      id: profileId, name: longName, baseUrl: 'http://fixture.invalid/v1', modelName: 'fixture-model',
      protocol: 'openai-chat-completions', authentication: 'none', imageGenerationQuality: 'auto',
      apiKeyConfigured: false, credentialSource: 'none'
    }], defaultModelProfileId: profileId, embeddingConnections: [],
    opencodeModelSource: { kind: 'platform' }, continueModelSource: { kind: 'platform' },
    deepseekHarnessModelSource: { kind: 'platform' } }),
    detectAgentRuntimes: async () => ({
      opencode: { available: true, path: 'bundled://opencode', version: '1.19.3', source: 'bundled', detail: '' },
      continue: { available: true, path: 'bundled://continue', version: '1.5.47', source: 'bundled', detail: '' },
      deepseekHarness: { available: true, path: 'bundled://dsh', version: '0.3.0-rc.2', source: 'bundled', detail: '' }
    })
  },
  marketplaceRuntimes: {
    getInventory: async () => ({ runtimes: [
      { runtimeId: 'pi', state: 'installed', version: '1.7.0',
        installedVersion: '1.7.0', source: 'bundled', bundledVersion: '1.7.0', selectable: true,
        installedBytes: 17_960_000, inUse: false, error: null, progress: null },
      { runtimeId: 'dsh', state: 'installed', version: '0.3.0-rc.2',
        installedVersion: '0.3.0-rc.2', source: 'bundled', bundledVersion: '0.3.0-rc.2', selectable: true,
        installedBytes: 517_000_000, inUse: false, error: null, progress: null }
    ] }),
    onChanged: () => () => {}
  },
  runtimeCustomization: {
    getSettings: async () => ({ opencode: {}, continue: { presets: [] } }),
    getNativeSnapshot: async () => ({ provider: 'opencode', available: false, inventoryStatus: 'unavailable',
      agents: [], tools: [], commands: [], lsp: [], formatters: [], mcpServers: [], skills: [], rules: [], prompts: [], resources: [],
      context: { strategy: 'goodbuddy-summary', manualCompact: false, compressionReport: 'none', detail: 'Fixture' } })
  }
} as unknown as DesktopApi })

function WorkbarFixture(): React.JSX.Element {
  const [instances, setInstances] = useState<readonly WorkbarTabInstance[]>(DEFAULT_WORKBAR_INSTANCES.map((item, index) => ({
    ...item, title: locale === 'en-US' ? ['Task center', 'Workspace', 'Browser', 'Results'][index]! : item.title
  })))
  const [active, setActive] = useState<string | null>(instances[0]!.id)
  return <>
    <button id="many-tabs" onClick={() => setInstances(current => [...current, ...Array.from({ length: 12 }, (_, index) => ({
      id: `extra-${index}`, appId: 'browser' as const, title: `${longName} ${index + 1}`
    }))])}>More tabs</button>
    <aside className="assistant-sidebar assistant-sidebar--open" style={{ width: 300, flexBasis: 300, height: 480 }}>
      <WorkbarShell instances={instances} activeInstanceId={active} onActiveInstanceChange={setActive}
        onCreateInstance={({ appId }) => {
          const id = `created-${instances.length}`
          setInstances(current => [...current, { id, appId, title: `${appId} ${instances.length}` }])
          setActive(id)
        }}
        onCloseInstance={instance => setInstances(current => current.filter(item => item.id !== instance.id))}
        onResolveTerminalTarget={() => ({ type: 'local' })} renderPanel={instance => <p>{instance.title}</p>} />
    </aside>
  </>
}

function Fixture(): React.JSX.Element {
  return <UiLocaleProvider initialPreference={locale}>
    {query.get('surface') === 'settings'
      ? <SettingsPanel open initialCategory={query.get('category') === 'platform-features' ? 'platform-features' : 'model'} projects={[]} onClose={() => {}} onSaved={() => {}}
          onUpdateProject={async () => { throw new Error('Unused fixture API') }} onClearLocalData={async () => {}} />
      : query.get('surface') === 'runtimes'
        // Runtime settings live in the Application Center Runtime tab.
        ? <ApplicationCenter capabilities={{ magicNotesEnabled: false, onOpenImageModelSettings: () => {} }}
            initialTab="runtimes" onClose={() => {}} onOpen={() => {}} onRetry={() => {}}
            onUpdate={async () => true} pending={false} />
        : <WorkbarFixture />}
  </UiLocaleProvider>
}

installBundledUiFonts()
applyAppearanceTheme(query.get('theme') === 'dark' ? 'dark' : 'light')
void changeUiLocale(locale).then(() => createRoot(document.getElementById('root')!).render(<Fixture />))
