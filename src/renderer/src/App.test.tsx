import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AgentEvent,
  BrowserLiveState,
  BrowserTabId,
  ContextAttachment,
  ConversationQueueDispatch,
  DesktopApi,
} from "../../shared/contracts";
import {
  defaultLocalToolEnvironmentSettings,
  defaultApplicationNavigation,
  type ApplicationSettings,
} from "../../shared/application-settings-contracts";
import type { VoiceAssistantCommand } from "../../shared/voice-assistant-contracts";
import { defaultInAppShortcutSettings, defaultVoiceAssistantShortcutSettings, type GlobalShortcutSettingsSnapshot } from "../../shared/shortcut";
import { cancelledResponseMarker } from "../../shared/runtime-history";
import type { TerminalSnapshot } from "../../shared/terminal-contracts";
import type { RuntimeNativeClientApi } from "./RuntimeNativeClientActions";
import { formatPersonaFooter } from "./external-references";
import { loadBrandingPreferences, saveBrandingPreferences } from "./branding";
import type {
  AssistantProject,
  AssistantSchedule,
  AssistantTask,
  ConversationSnapshot,
} from "../../shared/assistant-contracts";
import {
  builtInDefaultProjectSeedDescription,
  builtInDefaultProjectSeedName,
} from "../../shared/assistant-contracts";
import type { RuntimeSelectionLayer } from "../../shared/runtime-selection-contracts";

/** Pre-layer stored selections, which the renderer and Main upgrade on read. */
const legacySelection = (value: Record<string, string>): RuntimeSelectionLayer =>
  value as unknown as RuntimeSelectionLayer;

const defaultTestApplicationNavigation: ApplicationSettings["applicationNavigation"] = {
  ...defaultApplicationNavigation,
  pinned: { ...defaultApplicationNavigation.pinned, heartbeat: true },
};

const speechRecognitionMocks = vi.hoisted(() => ({
  startPcmRecording: vi.fn(),
}));

const messageRenderProbe = vi.hoisted(() => vi.fn());
const assistantTasksProbe = vi.hoisted(() => vi.fn());
const activityRenderProbe = vi.hoisted(() => vi.fn());
const historyRenderProbes = vi.hoisted(() => ({
  pane: vi.fn(), task: vi.fn(), checklist: vi.fn(),
  instrument<T>(component: T, probe: () => void): T {
    const wrap = (render: (...args: never[]) => unknown) => new Proxy(render, {
      apply(target, receiver, args) {
        probe();
        return Reflect.apply(target, receiver, args);
      },
    });
    // Preserve the production memo boundary, and count calls inside it.
    return (typeof component === 'function'
      ? wrap(component as (...args: never[]) => unknown)
      : { ...component, type: wrap((component as { type: (...args: never[]) => unknown }).type) }) as T;
  },
}));

vi.mock('./ChatHistoryPane', async (importOriginal) => {
  const original = await importOriginal<typeof import('./ChatHistoryPane')>();
  return { ...original, ChatHistoryPane: historyRenderProbes.instrument(original.ChatHistoryPane, historyRenderProbes.pane) };
});
vi.mock('./ConversationTaskStrip', async (importOriginal) => {
  const original = await importOriginal<typeof import('./ConversationTaskStrip')>();
  return { ...original, ConversationTaskStrip: historyRenderProbes.instrument(original.ConversationTaskStrip, historyRenderProbes.task) };
});
const sidebarRenderProbes = vi.hoisted(() => ({ row: vi.fn(), projectActivity: vi.fn() }));
vi.mock('./OverflowMarquee', async (importOriginal) => {
  const original = await importOriginal<typeof import('./OverflowMarquee')>();
  return { ...original, OverflowMarquee: historyRenderProbes.instrument(original.OverflowMarquee, sidebarRenderProbes.row) };
});
vi.mock('./ProjectActivity', async (importOriginal) => {
  const original = await importOriginal<typeof import('./ProjectActivity')>();
  return { ...original, ProjectActivity: historyRenderProbes.instrument(original.ProjectActivity, sidebarRenderProbes.projectActivity) };
});
vi.mock('./RuntimeChecklistStrip', async (importOriginal) => {
  const original = await importOriginal<typeof import('./RuntimeChecklistStrip')>();
  return { ...original, RuntimeChecklistStrip: historyRenderProbes.instrument(original.RuntimeChecklistStrip, historyRenderProbes.checklist) };
});

vi.mock("./WorkspacePrimitives", async (importOriginal) => {
  const original = await importOriginal<typeof import("./WorkspacePrimitives")>();
  return {
    ...original,
    PageHeader: (props: Parameters<typeof original.PageHeader>[0]) => {
      if (props.headingId === "activity-panel-title") activityRenderProbe();
      return <original.PageHeader {...props} />;
    },
  };
});

vi.mock("./use-unviewed-completions", async (importOriginal) => {
  const original = await importOriginal<typeof import("./use-unviewed-completions")>();
  return {
    ...original,
    useUnviewedCompletions: (...args: Parameters<typeof original.useUnviewedCompletions>) => {
      assistantTasksProbe(args[0]);
      return original.useUnviewedCompletions(...args);
    },
  };
});

vi.mock("./MarkdownRenderer", async (importOriginal) => {
  const original = await importOriginal<typeof import("./MarkdownRenderer")>();
  return {
    ...original,
    MarkdownRenderer: (props: { children: string; renderHtml?: boolean }) => {
      messageRenderProbe(props.children);
      return <original.MarkdownRenderer {...props} />;
    },
  };
});

const lazyRouteMocks = vi.hoisted(() => {
  let pending: Promise<void> | undefined;
  let releasePending: (() => void) | undefined;
  return {
    suspendKnowledgeRoute(): void {
      pending = new Promise((resolve) => {
        releasePending = resolve;
      });
    },
    releaseKnowledgeRoute(): void {
      releasePending?.();
      releasePending = undefined;
      pending = undefined;
    },
    async waitForKnowledgeRoute(): Promise<void> {
      await pending;
    },
  };
});

const routeModuleLoads = vi.hoisted(() => ({
  activity: 0,
  heartbeat: 0,
  knowledge: 0,
  magicNotes: 0,
  settings: 0,
}));

vi.mock("./speech-recognition", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./speech-recognition")>()),
  startPcmRecording: speechRecognitionMocks.startPcmRecording,
}));

vi.mock("./KnowledgeWorkspace", async (importOriginal) => {
  await lazyRouteMocks.waitForKnowledgeRoute();
  routeModuleLoads.knowledge += 1;
  return importOriginal<typeof import("./KnowledgeWorkspace")>();
});

vi.mock("./HeartbeatCenter", async (importOriginal) => {
  routeModuleLoads.heartbeat += 1;
  return importOriginal<typeof import("./HeartbeatCenter")>();
});

vi.mock("./MagicNotesWorkspace", async (importOriginal) => {
  routeModuleLoads.magicNotes += 1;
  return importOriginal<typeof import("./MagicNotesWorkspace")>();
});

vi.mock("./SettingsPanel", async (importOriginal) => {
  routeModuleLoads.settings += 1;
  return importOriginal<typeof import("./SettingsPanel")>();
});

vi.mock("./ActivityPanel", async (importOriginal) => {
  routeModuleLoads.activity += 1;
  return importOriginal<typeof import("./ActivityPanel")>();
});

vi.mock("./TerminalPanel", () => ({
  TerminalPanel: ({ title }: { title?: string }) => (
    <section aria-label={`用户终端：${title ?? "终端"}`} />
  ),
}));

import App from "./App";
import { ACTIVITY_STORAGE_KEY, type ActivityRecord } from "./activity-store";
import {
  applyActivityChanges,
  referenceActivityPage,
  referenceActivitySummary,
} from "../../shared/activity-history-reference";
import type { ActivityHistoryUpdate } from "../../shared/assistant-contracts";
import { changeUiLocale } from "./i18n";
import { UiLocaleProvider } from "./i18n/UiLocaleProvider";

/** What the activity history mock holds after replace/update/clear calls. */
let savedActivity: ActivityRecord[] = [];

let agentListener: ((event: AgentEvent) => void) | undefined;
let browserListener: ((state: BrowserLiveState) => void) | undefined;
const browserListeners = new Set<(state: BrowserLiveState) => void>();
let fileSelectionProgressListener:
  Parameters<DesktopApi["context"]["onFileSelectionProgress"]>[0] | undefined;
let newConversationListener: (() => void) | undefined;
let magicTodoStatusChangedListener: (() => void) | undefined;
let maximizedChangedListener: ((maximized: boolean) => void) | undefined;
let beforeQuitListener: (() => Promise<void>) | undefined;
let conversationQueueDispatchListener:
  ((dispatch: ConversationQueueDispatch) => void) | undefined;
let conversationQueueChangeListener:
  Parameters<DesktopApi["conversationQueue"]["onChanged"]>[0] | undefined;
let remoteProjectSaveProgressListener:
  Parameters<DesktopApi["projects"]["remote"]["onSaveProgress"]>[0] | undefined;
let remoteProjectRecoveryProgressListener:
  | Parameters<DesktopApi["projects"]["remote"]["onRecoveryProgress"]>[0]
  | undefined;
const removeMaximizedChangedListener = vi.fn();
const removeProjectRecoveryListener = vi.fn();
const run = vi.fn<DesktopApi["agent"]["run"]>();
const modelProfileId = "00000000-0000-4000-8000-000000000001";
const browserTabId = "00000000-0000-4000-8000-000000000701" as BrowserTabId;
const otherBrowserTabId =
  "00000000-0000-4000-8000-000000000702" as BrowserTabId;
const projectId = "00000000-0000-4000-8000-000000000101";
const project = {
  id: projectId,
  name: builtInDefaultProjectSeedName,
  description: builtInDefaultProjectSeedDescription,
  rootPath: "C:\\Users\\test",
  executionSpace: {
    kind: "local" as const,
    rootPath: "C:\\Users\\test",
  },
  kind: "user" as const,
  builtInDefault: true,
  status: "active" as const,
  createdAt: "2026-07-31T00:00:00.000Z",
  updatedAt: "2026-07-31T00:00:00.000Z",
};

const terminalSnapshot: TerminalSnapshot = {
  sessionId: "00000000-0000-4000-8000-000000000901",
  target: { type: "local" },
  targetLabel: "本机",
  title: "终端 1",
  state: "running",
  shell: "PowerShell 7",
  workingDirectory: "C:\\Users\\test",
  size: { cols: 80, rows: 24 },
  lastSequence: 0,
  exit: null,
  error: null,
};

const api: DesktopApi & RuntimeNativeClientApi = {
  sharing: {
    getPersonas: vi.fn(async () => ({ personas: [], canCreate: true, models: [], skills: [], knowledgeBases: [], sources: [], subjects: { members: [], groups: [] } })),
    savePersona: vi.fn(async () => { throw new Error('Unconfigured fixture') }),
    transitionPersona: vi.fn(async () => { throw new Error('Unconfigured fixture') }),
    chatPersona: vi.fn(async () => { throw new Error('Unconfigured fixture') }),
    cancelPersonaChat: vi.fn(async () => undefined),
    pickPersonaKnowledge: vi.fn(async () => []),
    uploadPersonaKnowledge: vi.fn(async () => { throw new Error('unused') }),
    getDistributionStatus: vi.fn(async () => null),
    onDistributionChanged: vi.fn(() => () => undefined),
    checkDistributionNow: vi.fn(async () => null),
    getSettings: vi.fn(async () => ({ deviceId: 'test-device', name: 'Test device', serverUrl: 'http://127.0.0.1:8787' })),
    saveSettings: vi.fn(), registerDevice: vi.fn(),
    getCatalog: vi.fn(async () => ({ devices: [] })),
    listLocalKnowledge: vi.fn(async () => ({ libraries: [], documents: [] })),
    listSharedKnowledge: vi.fn(async () => []),
    shareKnowledgeDocuments: vi.fn(async () => []),
    unshareKnowledge: vi.fn(async () => undefined)
  },
  openRuntimeNativeClient: vi.fn(async () => ({ kind: "terminal" as const, terminal: terminalSnapshot })),
  getRuntimeNativeClient: vi.fn(async () => null),
  stopRuntimeNativeClient: vi.fn(async () => undefined),
  localInference: {
    openSettings: vi.fn(async () => undefined),
    getSnapshot: vi.fn(async () => ({ services: [], tasks: [] })),
    act: vi.fn(async () => undefined),
    cancel: vi.fn(async () => undefined)
  },
  storageUpgrade: {
    getProgress: vi.fn(),
    act: vi.fn(async () => undefined)
  },
  app: {
    getInfo: vi.fn(async () => ({
      name: "GoodBuddy",
      version: "0.1.0",
      platform: "win32",
      arch: "x64",
      shortcut: "Ctrl+Shift+Space",
    })),
    show: vi.fn(async () => {}),
    showConversationWindow: vi.fn(async () => {}),
    hide: vi.fn(async () => {}),
    minimize: vi.fn(async () => {}),
    toggleMaximize: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    isMaximized: vi.fn(async () => false),
    onPreviewEscape: vi.fn(() => () => undefined),
    onMaximizedChanged: vi.fn((listener) => {
      maximizedChangedListener = listener;
      return removeMaximizedChangedListener;
    }),
    onBeforeQuit: vi.fn((listener) => {
      beforeQuitListener = listener;
      return () => {
        beforeQuitListener = undefined;
      };
    }),
    clearLocalData: vi.fn(async () => {}),
    onNewConversation: vi.fn((listener) => {
      newConversationListener = listener;
      return () => {
        newConversationListener = undefined;
      };
    }),
    onOpenSettings: vi.fn(() => () => {}),
  },
  clipboard: {
    readText: vi.fn(async () => ""),
    writeText: vi.fn(async () => {}),
  },
  feedback: {
    submit: vi.fn<DesktopApi["feedback"]["submit"]>(async () => ({
      ok: true,
      reference: "GOODBUDDY-000001",
      duplicate: false,
    })),
  },
  agent: {
    getStatus: vi.fn<DesktopApi["agent"]["getStatus"]>(async () => ({
      id: "model" as const,
      label: "sonnet-5",
      available: true,
      supportsToolExecution: true,
      detail: "Ready",
    })),
    run,
    runPersona: vi.fn<DesktopApi["agent"]["runPersona"]>(async () => ({ status: "cancelled" as const })),
    cancel: vi.fn(async () => {}),
    respondQuestion: vi.fn(async () => {}),
    compactConversation: vi.fn(async () => ({
      provider: "continue" as const,
      strategy: "goodbuddy-summary" as const,
      compacted: false,
      detail: "No context to compact",
    })),
    onEvent: vi.fn((listener) => {
      agentListener = listener;
      return () => {
        agentListener = undefined;
      };
    }),
  },
  browser: {
    createTab: vi.fn(async ({ conversationId }) => ({
      conversationId,
      tabId: browserTabId,
      primary: true,
      status: "ready" as const,
      isLoading: false,
      canGoBack: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    })),
    listTabs: vi.fn(async () => []),
    closeTab: vi.fn(async () => {}),
    navigate: vi.fn(async () => {}),
    back: vi.fn(async () => {}),
    reload: vi.fn(async () => {}),
    stopLoading: vi.fn(async () => {}),
    setViewport: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    onState: vi.fn((listener) => {
      browserListeners.add(listener);
      browserListener = (state) => {
        for (const notify of browserListeners) notify(state);
      };
      return () => {
        browserListeners.delete(listener);
      };
    }),
  },
  terminal: {
    create: vi.fn(async (request) => ({
      ...terminalSnapshot,
      target: request.target,
      size: { cols: request.cols, rows: request.rows },
    })),
    write: vi.fn(async () => undefined),
    resize: vi.fn(async () => undefined),
    close: vi.fn(async () => ({
      ...terminalSnapshot,
      state: "exited" as const,
      exit: { exitCode: 0, signal: null },
    })),
    getSnapshot: vi.fn(async () => terminalSnapshot),
    ack: vi.fn(async () => undefined),
    onEvent: vi.fn(() => () => {}),
  },
  speech: {
    transcribe: vi.fn(async () => ({ text: "本地语音结果" })),
    cancel: vi.fn(async () => true),
  },
  settings: {
    getRuntime: vi.fn<DesktopApi["settings"]["getRuntime"]>(async () => ({
      provider: "auto",
      modelBaseUrl: "https://bigtoken.ai",
      modelName: "sonnet-5",
      modelProtocol: "anthropic-messages",
      modelAuthentication: "api-key",
      imageGenerationQuality: "auto",
      opencodeBaseUrl: "",
      opencodeEmbedded: false,
      opencodeBinaryPath: "",
      opencodeConfigPath: "",
      continueBinaryPath: "",
      continueConfigPath: "",
      continueMode: "chat",
      subagentSmartRoutingEnabled: false,
      knowledgeEmbeddingEnabled: false,
      knowledgeEmbeddingBaseUrl: "http://127.0.0.1:11434/v1/embeddings",
      knowledgeEmbeddingModel: "nomic-embed-text",
      knowledgeEmbeddingApiKeyConfigured: false,
      knowledgeEmbeddingCredentialSource: "none",
      workspacePath: "C:\\Users\\test",
      apiKeyConfigured: false,
      credentialSource: "none",
      modelProfiles: [
        {
          id: modelProfileId,
          name: "默认模型",
          baseUrl: "https://bigtoken.ai",
          modelName: "sonnet-5",
          protocol: "anthropic-messages",
          authentication: "api-key",
          imageGenerationQuality: "auto",
          apiKeyConfigured: false,
          credentialSource: "none",
        },
      ],
      defaultModelProfileId: modelProfileId,
      opencodeModelSource: {
        kind: "profile",
        profileId: modelProfileId,
      },
      continueModelSource: {
        kind: "profile",
        profileId: modelProfileId,
      },
      secureStorageAvailable: true,
    })),
    updateRuntime: vi.fn<DesktopApi["settings"]["updateRuntime"]>(
      async (input) => ({
        // Runtime fields are optional (Application Center owns them); keep defaults when omitted.
        provider: input.provider ?? "auto",
        modelBaseUrl: input.modelBaseUrl,
        modelName: input.modelName,
        modelProtocol: input.modelProtocol,
        modelAuthentication: input.modelAuthentication,
        imageGenerationQuality: input.imageGenerationQuality,
        opencodeBaseUrl: input.opencodeBaseUrl ?? "",
        opencodeEmbedded: input.opencodeEmbedded ?? false,
        opencodeBinaryPath: input.opencodeBinaryPath ?? "",
        opencodeConfigPath: input.opencodeConfigPath ?? "",
        continueBinaryPath: input.continueBinaryPath ?? "",
        continueConfigPath: input.continueConfigPath ?? "",
        continueMode: input.continueMode ?? "chat",
        subagentSmartRoutingEnabled: input.subagentSmartRoutingEnabled ?? false,
        knowledgeEmbeddingEnabled: input.knowledgeEmbeddingEnabled,
        knowledgeEmbeddingBaseUrl: input.knowledgeEmbeddingBaseUrl,
        knowledgeEmbeddingModel: input.knowledgeEmbeddingModel,
        knowledgeEmbeddingApiKeyConfigured:
          input.knowledgeEmbeddingApiKey?.action === "replace",
        knowledgeEmbeddingCredentialSource:
          input.knowledgeEmbeddingApiKey?.action === "replace"
            ? "encrypted"
            : "none",
        workspacePath: input.workspacePath,
        apiKeyConfigured: input.apiKey.action === "replace",
        credentialSource:
          input.apiKey.action === "replace" ? "encrypted" : "none",
        modelProfiles: (
          input.modelProfiles ?? [
            {
              id: modelProfileId,
              name: "默认模型",
              baseUrl: input.modelBaseUrl,
              modelName: input.modelName,
              protocol: input.modelProtocol,
              authentication: input.modelAuthentication,
              imageGenerationQuality: input.imageGenerationQuality,
              apiKey: input.apiKey,
            },
          ]
        ).map(({ apiKey, ...profile }) => ({
          ...profile,
          apiKeyConfigured: apiKey.action === "replace",
          credentialSource:
            apiKey.action === "replace"
              ? ("encrypted" as const)
              : ("none" as const),
        })),
        defaultModelProfileId: input.defaultModelProfileId ?? modelProfileId,
        opencodeModelSource: input.opencodeModelSource ?? { kind: "platform" },
        continueModelSource: input.continueModelSource ?? { kind: "platform" },
        secureStorageAvailable: true,
      }),
    ),
    updateAgentRuntimes: vi.fn<DesktopApi["settings"]["updateAgentRuntimes"]>(
      async (input) => ({
        ...(await api.settings.getRuntime()),
        ...Object.fromEntries(
          Object.entries(input).filter(([, value]) => value !== undefined),
        ),
      }),
    ),
    selectWorkspace: vi.fn(async () => undefined),
    detectAgentRuntimes: vi.fn<DesktopApi["settings"]["detectAgentRuntimes"]>(
      async () => ({
        opencode: {
          available: false,
          detail: "未检测到 OpenCode",
        },
        continue: {
          available: false,
          detail: "未检测到 Continue",
        },
        deepseekHarness: {
          available: true,
          path: "bundled://deepseek-harness",
          detail: "Bundled Harness Adapter ready",
        },
      }),
    ),
    selectRuntimeFile: vi.fn(async () => undefined),
    openRuntimeConfig: vi.fn(async () => {}),
    testModelConnection: vi.fn<DesktopApi["settings"]["testModelConnection"]>(
      async () => ({
        id: "model",
        label: "sonnet-5",
        available: true,
        supportsToolExecution: true,
        detail: "Ready",
      }),
    ),
    testRuntime: vi.fn<DesktopApi["settings"]["testRuntime"]>(async () => ({
      id: "model",
      label: "sonnet-5",
      available: true,
      supportsToolExecution: true,
      detail: "Ready",
    })),
  },
  projects: {
    list: vi.fn(async () => [project]),
    create: vi.fn(async (input) => ({
      ...project,
      ...input,
      id: crypto.randomUUID(),
    })),
    update: vi.fn(async (_projectId, input) => ({
      ...project,
      ...input,
      id: _projectId,
    })),
    setArchived: vi.fn(async () => {}),
    delete: vi.fn(async () => {}),
    remote: {
      save: vi.fn<DesktopApi["projects"]["remote"]["save"]>(),
      cancelCurrent: vi.fn<DesktopApi["projects"]["remote"]["cancelCurrent"]>(),
      onSaveProgress: vi.fn((listener) => {
        remoteProjectSaveProgressListener = listener;
        return () => {
          if (remoteProjectSaveProgressListener === listener) {
            remoteProjectSaveProgressListener = undefined;
          }
        };
      }),
      getRecoverySnapshot: vi.fn(async () => ({
        recoveries: [],
      })),
      retryRecovery: vi.fn(),
      onRecoveryProgress: vi.fn((listener) => {
        remoteProjectRecoveryProgressListener = listener;
        return removeProjectRecoveryListener;
      }),
    },
  },
  conversations: {
    imageOperations: {
      cancel: vi.fn(),
      regenerate: vi.fn(),
      onChanged: vi.fn(() => () => undefined),
    },
    list: vi.fn(async () => []),
    // Existing full-history fixtures remain valid list projections. The lazy
    // history regressions below explicitly supply summaries and detail replies.
    listSummaries: vi.fn(async () => api.conversations.list()),
    get: vi.fn(),
    search: vi.fn(async () => []),
    saveLocal: vi.fn(async () => {}),
    setPinned: vi.fn(async () => {}),
    setStoryGraph: vi.fn(async () => {}),
    branchLocal: vi.fn(async (input) => ({
      id: crypto.randomUUID(),
      branch: {
        sourceConversationId: input.sourceConversationId,
        sourceTitle: "新对话",
      },
      title: input.title,
      updatedAt: Date.now(),
      messages: [],
    })),
    deleteLocal: vi.fn(async () => true),
    onChanged: vi.fn(() => () => undefined),
  },
  conversationQueue: {
    getAttachments: vi.fn(async () => []),
    restoreToDraft: vi.fn(async () => ({ conversationId: '', prompt: '', attachments: [] })),
    list: vi.fn(async () => []),
    enqueueUser: vi.fn(async (input) => {
      const item = {
        id: crypto.randomUUID(),
        conversationId: input.conversationId,
        source: "user" as const,
        label: input.prompt,
        createdAt: "2026-07-31T00:00:00.000Z",
      };
      queueMicrotask(() =>
        conversationQueueDispatchListener?.({ item, input }),
      );
      return item;
    }),
    remove: vi.fn(async () => {}),
    interruptAndRun: vi.fn(async () => {}),
    releaseUser: vi.fn(async () => {}),
    ready: vi.fn(async () => {}),
    onChanged: vi.fn((listener) => {
      conversationQueueChangeListener = listener;
      return () => {
        conversationQueueChangeListener = undefined;
      };
    }),
    onDispatch: vi.fn((listener) => {
      conversationQueueDispatchListener = listener;
      return () => {
        conversationQueueDispatchListener = undefined;
      };
    }),
  },
  workspace: {
    importFiles: vi.fn(async () => ({ imported: [], failed: [] })),
    manage: vi.fn(async () => ({ kind: 'branches' as const, current: 'main', branches: [] })),
    getFileDiff: vi.fn(),
    getChanges: vi.fn(async () => ({
      rootPath: "C:\\Workspace",
      available: true,
      status: "",
      patch: "",
      files: [],
      truncated: false,
    })),
    listDirectory: vi.fn(async (path: string) => ({
      path,
      entries: [],
      truncated: false,
    })),
    readFile: vi.fn(async (path: string) => ({
      path,
      name: path.split("/").at(-1) ?? path,
      content: "",
      mimeType: "text/plain" as const,
      size: 0,
      offsetBytes: 0,
      nextOffsetBytes: 0,
      truncated: false,
    })),
    openPath: vi.fn(async () => {}),
  },
  tasks: {
    list: vi.fn(async () => []),
    listPage: vi.fn(async () => ({ tasks: [] })),
    getExecutionStats: vi.fn(async () => ({
      durationMs: 0, runningCount: 0, incomplete: false,
      asOf: Date.now(), taskDurations: [],
    })),
    onExecutionStatsChanged: vi.fn(() => () => {}),
    setStatus: vi.fn(async () => {}),
  },
  activityHistory: {
    get: vi.fn(async () => ({
      records: [],
      legacyHistoryMayBeIncomplete: false,
    })),
    replace: vi.fn(async (records: ActivityRecord[]) => {
      savedActivity = [...records];
    }),
    update: vi.fn(async (update: ActivityHistoryUpdate) => {
      savedActivity = applyActivityChanges(savedActivity, update.changes);
    }),
    clear: vi.fn(async () => {
      savedActivity = [];
    }),
    page: vi.fn(async (request) => referenceActivityPage(savedActivity, request)),
    summary: vi.fn(async (request) =>
      referenceActivitySummary(savedActivity, request.conversationIds)),
    reconcile: vi.fn(async () => 0),
  },
  usage: {
    getTokenSummary: vi.fn(async () => ({
      totals: {
        callCount: 0,
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
      },
      records: [],
    })),
    onChanged: vi.fn(() => () => undefined),
  },
  artifacts: {
    list: vi.fn(async () => []),
    listPage: vi.fn(async () => ({ artifacts: [] })),
    get: vi.fn(async () => {
      throw new Error("Artifact not found");
    }),
    importFiles: vi.fn(async () => []),
  },
  memory: {
    list: vi.fn(async () => []),
    create: vi.fn(async (input) => ({
      ...input,
      id: crypto.randomUUID(),
      confidence: 1,
      salience: 1,
      status: "confirmed" as const,
      createdAt: "2026-07-31T00:00:00.000Z",
      updatedAt: "2026-07-31T00:00:00.000Z",
    })),
    setStatus: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
  },
  schedules: {
    list: vi.fn(async () => []),
    create: vi.fn(async (input) => ({
      ...input,
      id: crypto.randomUUID(),
      taskId: crypto.randomUUID(),
      conversationId: input.conversationId ?? crypto.randomUUID(),
      enabled: true,
      createdAt: "2026-07-31T00:00:00.000Z",
      updatedAt: "2026-07-31T00:00:00.000Z",
    })),
    setEnabled: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    runNow: vi.fn(async () => {}),
  },
  heartbeats: {
    list: vi.fn(async () => []),
    create: vi.fn(async (input) => ({
      ...input,
      id: crypto.randomUUID(),
      nextRunAt: "2026-08-01T09:00:00.000Z",
      createdAt: "2026-08-01T00:00:00.000Z",
      updatedAt: "2026-08-01T00:00:00.000Z",
    })),
    update: vi.fn(async (heartbeatId, input) => ({
      ...input,
      id: heartbeatId,
      nextRunAt: "2026-08-01T09:00:00.000Z",
      createdAt: "2026-08-01T00:00:00.000Z",
      updatedAt: "2026-08-01T00:00:00.000Z",
    })),
    setPaused: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    runNow: vi.fn(async (heartbeatId) => ({
      id: crypto.randomUUID(),
      configId: heartbeatId,
      trigger: "manual" as const,
      scheduledFor: "2026-08-01T00:00:00.000Z",
      status: "completed" as const,
      attemptCount: 1,
      createdAt: "2026-08-01T00:00:00.000Z",
      updatedAt: "2026-08-01T00:00:00.000Z",
    })),
    history: vi.fn(async () => ({ runs: [], entries: [] })),
  },
  supervision: {
    cancel: vi.fn(async () => undefined),
    execution: vi.fn(async () => ({ active: false })),
    pause: vi.fn(async () => undefined),
    resume: vi.fn(async () => undefined),
    batches: vi.fn(async () => []),
    activity: vi.fn(async () => []),
    overview: vi.fn(async () => []),
    run: vi.fn(async () => undefined),
    graph: vi.fn(async () => ({ storyLine: null, events: [], entities: [], relations: [], sources: [] })),
    source: vi.fn(async () => undefined),
    entityAction: vi.fn(async () => undefined),
    relationAction: vi.fn(async () => undefined),
    sourceContext: vi.fn(async () => ({})),
    continueContext: vi.fn(async () => ({})),
    continue: vi.fn(async () => undefined),
    knowledgePreview: vi.fn(async () => ({})),
    knowledgeCommit: vi.fn(async () => ({})),
    suggestions: vi.fn(async () => []),
    suggestionAction: vi.fn(async () => { throw new Error('unused') }),
    retrySuggestions: vi.fn(async () => 0),
    stories: vi.fn(async () => ({ stories: [], experiences: [], unassigned: 0, canUndo: false })),
    storyAction: vi.fn(async () => undefined),
    retryStories: vi.fn(async () => { throw new Error('unused') })
  },
  experts: {
    list: vi.fn(async () => []),
    create: vi.fn(async (input) => ({
      ...input,
      id: crypto.randomUUID(),
      enabled: true,
      createdAt: "2026-07-31T00:00:00.000Z",
      updatedAt: "2026-07-31T00:00:00.000Z",
    })),
    update: vi.fn(async (expertId, input) => ({
      ...input,
      id: expertId,
      enabled: true,
      createdAt: "2026-07-31T00:00:00.000Z",
      updatedAt: "2026-08-04T00:00:00.000Z",
    })),
    remove: vi.fn(async () => {}),
  },
  capabilities: {
    getSnapshot: vi.fn(async () => ({
      skills: [],
      mcpServers: [],
      obsidian: { vaultPath: "" },
    })),
    importSkill: vi.fn(async () => ({
      skills: [],
      mcpServers: [],
      obsidian: { vaultPath: "" },
    })),
    installStoreMcp: vi.fn(async () => ({
      skills: [],
      mcpServers: [],
      obsidian: { vaultPath: "" },
    })),
    installStoreSkill: vi.fn(async () => ({
      skills: [],
      mcpServers: [],
      obsidian: { vaultPath: "" },
    })),
    removeSkill: vi.fn(async () => ({
      skills: [],
      mcpServers: [],
      obsidian: { vaultPath: "" },
    })),
    setSkillEnabled: vi.fn(async () => ({
      skills: [],
      mcpServers: [],
      obsidian: { vaultPath: "" },
    })),
    setSkillAssignments: vi.fn(async () => ({
      skills: [],
      mcpServers: [],
      obsidian: { vaultPath: "" },
    })),
    setBuiltinMcpServerEnabled: vi.fn(async () => ({
      skills: [],
      mcpServers: [],
      obsidian: { vaultPath: "" },
    })),
    setBuiltinMcpServerAssignments: vi.fn(async () => ({
      skills: [],
      mcpServers: [],
      obsidian: { vaultPath: "" },
    })),
    saveMcpServer: vi.fn(async () => ({
      skills: [],
      mcpServers: [],
      obsidian: { vaultPath: "" },
    })),
    removeMcpServer: vi.fn(async () => ({
      skills: [],
      mcpServers: [],
      obsidian: { vaultPath: "" },
    })),
    updateObsidianSettings: vi.fn(async (obsidian) => ({
      skills: [],
      mcpServers: [],
      obsidian,
    })),
    testObsidianConnection: vi.fn(async () => ({ vaults: [], toolCount: 0 })),
    selectObsidianVault: vi.fn(async () => null),
    testMcpServer: vi.fn(async () => ({
      dynamicToolsSupported: false,
      toolCount: 0,
      tools: [],
    })),
  },
  runtimeExtensions: {
    getSnapshot: vi.fn(async () => ({
      marketplaceEnabled: false,
      catalog: [],
      installed: [],
    })),
    apply: vi.fn(async () => ({
      marketplaceEnabled: false,
      catalog: [],
      installed: [],
    })),
  },
  runtimeCustomization: {
    getSettings: vi.fn(async () => ({
      opencode: {},
      continue: { presets: [] },
    })),
    updateSettings: vi.fn(async (settings) => settings),
    getNativeSnapshot: vi.fn(async (input) => ({
      provider: input.provider,
      available: true,
      inventoryStatus: "available" as const,
      detail: "Ready",
      agents: [],
      tools: [],
      toolsSupported: input.provider !== "continue",
      commands: [],
      lsp: [],
      formatters: [],
      mcpServers: [],
      skills: [],
      rules: [],
      prompts: [],
      resources: [],
      resourcesSupported: false,
      context: {
        strategy: "unsupported" as const,
        manualCompact: false,
        compressionReport: "none" as const,
        detail: "Unsupported",
      },
    })),
  },
  context: {
    imageCapability: vi.fn(async () => ({ supported: true })),
    copyToDraft: vi.fn(async () => []),
    skipParsing: vi.fn(async () => undefined),
    retryParsing: vi.fn(async () => undefined),
    onAttachmentChanged: vi.fn(() => () => undefined),
    cancelImport: vi.fn(async () => undefined),
    reparseDraft: vi.fn(async () => []),
    cancelParsing: vi.fn(async () => undefined),
    sendOriginal: vi.fn(async () => []),
    openOriginal: vi.fn(async () => undefined),
    readOutput: vi.fn(async () => ({ content: '', cursor: 0, nextCursor: 0, totalBytes: 0, eof: true })),
    addResultImages: vi.fn(async () => []),
    onDraftChanged: vi.fn(() => () => undefined),
    getDraft: vi.fn(async () => []),
    saveDraft: vi.fn(async () => undefined),
    getFilePath: vi.fn(() => ""),
    importFiles: vi.fn(async () => []),
    selectFiles: vi.fn(async () => []),
    selectDirectories: vi.fn(async () => []),
    onFileSelectionProgress: vi.fn((listener) => {
      fileSelectionProgressListener = listener;
      return () => {
        fileSelectionProgressListener = undefined;
      };
    }),
    addPastedImage: vi.fn(async () => {
      throw new Error("not used");
    }),
    captureScreen: vi.fn(async () => {
      throw new Error("not used");
    }),
    listWindows: vi.fn(async () => []),
    captureWindow: vi.fn(async () => {
      throw new Error("not used");
    }),
    readClipboard: vi.fn(async () => {
      throw new Error("not used");
    }),
    remove: vi.fn(async () => {}),
  },
  magicNotes: {
    getDraft: vi.fn(async () => null),
    saveDraft: vi.fn(async () => undefined),
    getAsset: vi.fn(async () => new Uint8Array()),
    search: vi.fn(async () => []),
    list: vi.fn(async () => ({ notes: [], tags: [] })),
    createTag: vi.fn(async () => ({ id: 'unused-tag', name: 'unused', noteCount: 0 })),
    renameTag: vi.fn(async () => {
      throw new Error("not used");
    }),
    removeTag: vi.fn(async () => undefined),
    get: vi.fn(async () => {
      throw new Error("not used");
    }),
    create: vi.fn(async () => {
      throw new Error("not used");
    }),
    update: vi.fn(async () => {
      throw new Error("not used");
    }),
    remove: vi.fn(async () => {}),
    createEntry: vi.fn(async () => {
      throw new Error("not used");
    }),
    updateEntry: vi.fn(async () => {
      throw new Error("not used");
    }),
    removeEntry: vi.fn(async () => {
      throw new Error("not used");
    }),
    analyze: vi.fn(async () => {
      throw new Error("not used");
    }),
    analyzeDraft: vi.fn(async () => {
      throw new Error("not used");
    }),
    ask: vi.fn(async () => ({ requestId: 'unused-request', answer: '' })),
    cancelQuestion: vi.fn(async () => undefined),
    onQuestionEvent: vi.fn(() => vi.fn()),
    listTodos: vi.fn(async () => ({ todos: [] })),
    getTodoStatus: vi.fn(async () => ({ incompleteCount: 0 })),
    updateTodo: vi.fn(async () => {
      throw new Error("not used");
    }),
    analyzeTodo: vi.fn(async () => {
      throw new Error("not used");
    }),
    onAnalysisEvent: vi.fn(() => vi.fn()),
    onChanged: vi.fn(() => vi.fn()),
    onTodoStatusChanged: vi.fn((listener) => {
      magicTodoStatusChangedListener = listener;
      return () => {
        magicTodoStatusChangedListener = undefined;
      };
    }),
  },
  knowledge: {
    searchDocuments: vi.fn(async () => []),
    externalInstancesList: vi.fn(async () => []),
    externalInstancesSave: vi.fn(),
    externalInstancesTest: vi.fn(),
    externalInstancesSetEnabled: vi.fn(),
    externalInstancesDelete: vi.fn(),
    externalCatalogList: vi.fn(async () => ({ items: [], hasMore: false })),
    externalCatalogGet: vi.fn(),
    externalBindingsCreate: vi.fn(),
    externalBindingsUpdate: vi.fn(),
    externalRetrievalTest: vi.fn(async () => ({ results: [], durationMs: 1 })),
    getSnapshot: vi.fn(async () => ({
      libraries: [],
      sources: [],
      documents: [],
      graphNodes: [],
      graphRelations: [],
      evidence: [],
    })),
    createLibrary: vi.fn(async (input) => ({
      ...input,
      id: crypto.randomUUID(),
      sourceCount: 0,
      documentCount: 0,
      indexedDocumentCount: 0,
    })),
    updateLibrary: vi.fn(async () => {}),
    deleteLibrary: vi.fn(async () => {}),
    reextractGraph: vi.fn(async () => {}),
    selectFiles: vi.fn(async () => {}),
    selectDirectory: vi.fn(async () => {}),
    importDroppedFiles: vi.fn(async () => {}),
    importUrl: vi.fn(async () => {}),
    syncSource: vi.fn(async () => {}),
    pauseSource: vi.fn(async () => {}),
    retrySource: vi.fn(async () => {}),
    removeSource: vi.fn(async () => {}),
    search: vi.fn(async () => []),
    retrieve: vi.fn(async (input) => ({
      query: input.query,
      durationMs: 0,
      settings: input.settings ?? {
        version: 1,
        topK: 6,
        minimumVectorSimilarity: 0,
        ftsWeight: 1,
        vectorWeight: 1,
        graphWeight: 0.8,
        candidateMultiplier: 4,
        contextMaxCharacters: 16_000,
        adjacentChunkCount: 0,
        localRerankEnabled: false,
        rerankMode: "none",
      },
      diagnostics: {
        requestedChannels: [],
        usedChannels: [],
        degradedChannels: [],
        candidateCounts: {},
        channelDurationMs: {},
        vectorScannedCount: 0,
        filteredByThresholdCount: 0,
        filteredByBudgetCount: 0,
        rerank: {
          requested: "none" as const,
          used: "none" as const,
          status: "skipped" as const,
          candidateCount: 0,
          durationMs: 0,
        },
      },
      results: [],
      context: {
        characterCount: 0,
        truncated: false,
        groups: [],
      },
    })),
    updateSettings: vi.fn(async () => {
      throw new Error("not used");
    }),
    listChunks: vi.fn(async () => ({
      items: [],
      page: 1,
      pageSize: 50,
      totalItems: 0,
    })),
    updateChunk: vi.fn(async () => {}),
    deleteChunk: vi.fn(async () => {}),
    rebuildDocument: vi.fn(async () => ({
      libraries: [],
      sources: [],
      documents: [],
      graphNodes: [],
      graphRelations: [],
      evidence: [],
    })),
    openDocumentSource: vi.fn(async () => {}),
    rebuildLibrary: vi.fn(async () => ({
      rebuilt: 0,
      failed: 0,
    })),
    cancelRebuild: vi.fn(async () => true),
    getEmbeddingIndex: vi.fn(async (knowledgeBaseId: string) => ({
      knowledgeBaseId,
      enabled: false,
      coverage: { total: 0, indexed: 0, missing: 0, error: 0 },
      indexStatus: { job: null },
    })),
    rebuildEmbeddingIndex: vi.fn(async (knowledgeBaseId: string) => ({
      knowledgeBaseId,
      enabled: false,
      coverage: { total: 0, indexed: 0, missing: 0, error: 0 },
      indexStatus: { job: null },
    })),
    cancelEmbeddingIndex: vi.fn(async () => false),
    cancelTask: vi.fn(async () => false),
    retryTask: vi.fn(async () => {}),
    getReferenceContext: vi.fn(async () => {
      throw new Error("not used");
    }),
    openReferenceSource: vi.fn(async () => {}),
    createEntity: vi.fn(async () => {}),
    updateEntity: vi.fn(async () => {}),
    moveEntity: vi.fn(async () => {}),
    deleteEntity: vi.fn(async () => {}),
    mergeEntities: vi.fn(async () => {}),
    createRelation: vi.fn(async () => {}),
    updateRelation: vi.fn(async () => {}),
    deleteRelation: vi.fn(async () => {}),
  },
};

async function clickSendWhenReady(): Promise<void> {
  await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
  fireEvent.click(screen.getByLabelText("发送"));
}

function composerMenuTrigger(
  label: "专家角色",
): HTMLButtonElement {
  return screen.getByRole("button", {
    name: new RegExp(`^${label}：`, "u"),
  });
}

function openComposerOptions(): void {
  const trigger = screen.getByRole("button", { name: "故事图谱与知识库" });
  if (trigger.getAttribute("aria-expanded") !== "true") fireEvent.click(trigger);
}

async function openRuntimeOptions(runtime = "OpenCode"): Promise<void> {
  const trigger = await screen.findByRole("button", { name: `${runtime} 专属功能` });
  if (trigger.getAttribute("aria-expanded") !== "true") fireEvent.click(trigger);
}

function openComposerMenu(label: "专家角色"): HTMLElement {
  fireEvent.click(composerMenuTrigger(label));
  return screen.getByRole("menu", { name: label });
}

function selectComposerOption(
  label: "专家角色",
  optionLabel: string,
): void {
  const menu = openComposerMenu(label);
  const option = within(menu)
    .getByText(optionLabel, { selector: "span" })
    .closest<HTMLButtonElement>("button");
  if (!option) {
    throw new Error(`Missing ${label} option: ${optionLabel}`);
  }
  fireEvent.click(option);
}

function runtimeMenuColumns(): { menu: HTMLElement; providers: HTMLElement; models: HTMLElement } {
  const menu = screen.getByRole("menu", { name: "执行方式和模型" });
  return {
    menu,
    providers: within(menu).getByRole("group", { name: "执行方式" }),
    models: within(menu).getByRole("group", { name: "模型" }),
  };
}

/** Opens the composer picker and picks an execution mode, then optionally a model. */
function pickRuntime(
  provider: "直连模型" | "OpenCode" | "Continue" | "DeepSeek Harness",
  model?: RegExp,
): void {
  if (!screen.queryByRole("menu", { name: "执行方式和模型" })) {
    fireEvent.click(document.querySelector<HTMLButtonElement>(".composer__configuration > .runtime-picker:not(.composer-picker) > button")!);
  }
  const { providers, models } = runtimeMenuColumns();
  const item = within(providers).getByRole("menuitemradio", { name: provider });
  if (!model) {
    fireEvent.click(item);
    return;
  }
  fireEvent.pointerMove(item);
  fireEvent.click(within(models).getByRole("menuitemradio", { name: model }));
}

function selectProjectOption(projectName: string): void {
  fireEvent.click(screen.getByRole("button", { name: "当前项目" }));
  const menu = screen.getByRole("menu", { name: "当前项目" });
  const option = within(menu)
    .getByText(projectName, { selector: "b" })
    .closest<HTMLButtonElement>('[role="menuitemradio"]');
  if (!option) {
    throw new Error(`Missing project option: ${projectName}`);
  }
  fireEvent.click(option);
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function createBrowserState(
  conversationId: string,
  overrides: Partial<BrowserLiveState> = {},
): BrowserLiveState {
  return {
    conversationId,
    tabId: browserTabId,
    status: "ready",
    sessionActive: true,
    isLoading: false,
    canGoBack: false,
    updatedAt: Date.now(),
    ...overrides,
  };
}

function installRemoteProjectsSetting(enabled: boolean): {
  updateSettings: NonNullable<DesktopApi["updates"]>["updateSettings"];
} {
  let settings: ApplicationSettings = {
    checkUpdatesOnStartup: false,
    desktopNotificationsEnabled: true,
    transparentFrostedEffectEnabled: false,
    chatMinimapEnabled: true,
    updateSource: "github",
    modelDownloadSource: "modelscope",
    localToolEnvironment: defaultLocalToolEnvironmentSettings,
    applicationNavigation: defaultTestApplicationNavigation, localInferenceEnabled: true, deviceSharingEnabled: false,
    heartbeatEnabled: true,
    conversationHtmlRenderingEnabled: true,
    remoteProjectsEnabled: enabled,
    magicNotesEnabled: false,
    magicNotesShowIncompleteTodoCount: true,
    magicNoteCommentMode: "immediate",
    magicNoteCommentFormat: "combined",
    magicNoteCanvasPageCount: 1,
  };
  const updateSettings = vi.fn<
    NonNullable<DesktopApi["updates"]>["updateSettings"]
  >(async (input) => {
    settings = { ...settings, ...input };
    return { ...settings };
  });
  api.updates = {
    getSettings: vi.fn(async () => ({ ...settings })),
    updateSettings,
    check: vi.fn(),
    openReleasePage: vi.fn(),
    onResult: vi.fn(() => () => {}),
    onSettingsChanged: vi.fn(() => () => {}),
  };
  return { updateSettings };
}

import { magicNoteDraftStore } from './magic-note-draft-store';

describe("App", () => {
  beforeEach(() => {
    magicNoteDraftStore.dispose();
    localStorage.clear();
    // Most tests describe the single-project sidebar; the all-projects default has its own tests.
    localStorage.setItem("goodbuddy.sidebar-scope.v1", "project");
    delete document.documentElement.dataset.theme;
    document.documentElement.style.colorScheme = "";
    vi.clearAllMocks();
    vi.mocked(api.magicNotes.search).mockReset().mockResolvedValue([]);
    vi.mocked(api.openRuntimeNativeClient).mockReset().mockResolvedValue({ kind: "terminal", terminal: terminalSnapshot });
    vi.mocked(api.getRuntimeNativeClient).mockReset().mockResolvedValue(null);
    vi.mocked(api.stopRuntimeNativeClient).mockReset().mockResolvedValue();
    vi.mocked(api.knowledge.getSnapshot).mockReset();
    vi.mocked(api.knowledge.externalInstancesList).mockReset();
    vi.mocked(api.agent.respondQuestion).mockReset().mockResolvedValue();
    magicTodoStatusChangedListener = undefined;
    vi.mocked(api.magicNotes.getTodoStatus)
      .mockReset()
      .mockResolvedValue({ incompleteCount: 0 });
    vi.mocked(api.magicNotes.onTodoStatusChanged)
      .mockReset()
      .mockImplementation((listener) => {
        magicTodoStatusChangedListener = listener;
        return () => {
          magicTodoStatusChangedListener = undefined;
        };
      });
    vi.mocked(api.conversations.list).mockReset().mockResolvedValue([]);
    vi.mocked(api.conversations.setPinned).mockReset().mockResolvedValue();
    const conversationFixtures = new Map<string, Awaited<ReturnType<DesktopApi["conversations"]["get"]>>>();
    vi.mocked(api.conversations.listSummaries).mockReset()
      .mockImplementation(async () => {
        const snapshots = await api.conversations.list();
        snapshots.forEach(snapshot => conversationFixtures.set(snapshot.id, snapshot));
        return snapshots;
      });
    vi.mocked(api.conversations.get).mockReset().mockImplementation(async id => {
      const snapshot = conversationFixtures.get(id);
      if (!snapshot) throw new Error("Missing conversation fixture");
      return snapshot;
    });
    vi.mocked(api.conversations.search).mockReset().mockImplementation(async query =>
      [...conversationFixtures.values()].filter(snapshot =>
        snapshot.title.toLocaleLowerCase().includes(query) ||
        snapshot.messages.some(message => message.content.toLocaleLowerCase().includes(query))
      ).map(snapshot => snapshot.id));
    vi.mocked(api.conversations.saveLocal).mockReset().mockImplementation(async batch => {
      for (const { header, messages } of batch) {
        const existing = conversationFixtures.get(header.id);
        const byId = new Map(existing?.messages.map(message => [message.id, message]));
        messages.forEach(message => byId.set(message.id, message));
        conversationFixtures.set(header.id, { ...header, messages: [...byId.values()] });
      }
    });
    vi.mocked(api.conversations.branchLocal)
      .mockReset()
      .mockImplementation(async (input) => ({
        id: crypto.randomUUID(),
        branch: {
          sourceConversationId: input.sourceConversationId,
          sourceTitle: "新对话",
        },
        title: input.title,
        updatedAt: Date.now(),
        messages: [],
      }));
    vi.mocked(api.conversations.deleteLocal)
      .mockReset()
      .mockResolvedValue(true);
    vi.mocked(api.conversations.onChanged)
      .mockReset()
      .mockReturnValue(() => undefined);
    vi.mocked(api.projects.remote.cancelCurrent)
      .mockReset()
      .mockResolvedValue();
    remoteProjectSaveProgressListener = undefined;
    vi.mocked(api.projects.remote.onSaveProgress)
      .mockReset()
      .mockImplementation((listener) => {
        remoteProjectSaveProgressListener = listener;
        return () => {
          if (remoteProjectSaveProgressListener === listener) {
            remoteProjectSaveProgressListener = undefined;
          }
        };
      });
    remoteProjectRecoveryProgressListener = undefined;
    removeProjectRecoveryListener.mockReset();
    vi.mocked(api.projects.remote.getRecoverySnapshot)
      .mockReset()
      .mockResolvedValue({ recoveries: [] });
    vi.mocked(api.projects.remote.retryRecovery).mockReset();
    vi.mocked(api.projects.remote.onRecoveryProgress)
      .mockReset()
      .mockImplementation((listener) => {
        remoteProjectRecoveryProgressListener = listener;
        return removeProjectRecoveryListener;
      });
    conversationQueueChangeListener = undefined;
    conversationQueueDispatchListener = undefined;
    vi.mocked(api.conversationQueue.list).mockReset().mockResolvedValue([]);
    vi.mocked(api.conversationQueue.enqueueUser)
      .mockReset()
      .mockImplementation(async (input) => {
        const item = {
          id: crypto.randomUUID(),
          conversationId: input.conversationId,
          source: "user" as const,
          label: input.prompt,
          createdAt: "2026-07-31T00:00:00.000Z",
        };
        queueMicrotask(() =>
          conversationQueueDispatchListener?.({ item, input }),
        );
        return item;
      });
    vi.mocked(api.conversationQueue.remove).mockReset().mockResolvedValue();
    vi.mocked(api.conversationQueue.restoreToDraft).mockReset().mockResolvedValue({
      conversationId: "", prompt: "", attachments: [],
    });
    vi.mocked(api.conversationQueue.interruptAndRun)
      .mockReset()
      .mockResolvedValue();
    vi.mocked(api.conversationQueue.releaseUser)
      .mockReset()
      .mockResolvedValue();
    vi.mocked(api.conversationQueue.ready).mockReset().mockResolvedValue();
    const queueChangeListeners = new Set<
      Parameters<DesktopApi["conversationQueue"]["onChanged"]>[0]
    >();
    vi.mocked(api.conversationQueue.onChanged)
      .mockReset()
      .mockImplementation((listener) => {
        queueChangeListeners.add(listener);
        conversationQueueChangeListener = (conversationId) => {
          queueChangeListeners.forEach((callback) => callback(conversationId));
        };
        return () => {
          queueChangeListeners.delete(listener);
          if (queueChangeListeners.size === 0) {
            conversationQueueChangeListener = undefined;
          }
        };
      });
    vi.mocked(api.conversationQueue.onDispatch)
      .mockReset()
      .mockImplementation((listener) => {
        conversationQueueDispatchListener = listener;
        return () => {
          conversationQueueDispatchListener = undefined;
        };
      });
    vi.mocked(api.tasks.list).mockReset().mockResolvedValue([]);
    vi.mocked(api.tasks.getExecutionStats).mockReset().mockImplementation(async () => ({
      durationMs: 0, runningCount: 0, incomplete: false, asOf: Date.now(), taskDurations: [],
    }));
    vi.mocked(api.tasks.onExecutionStatsChanged).mockReset().mockReturnValue(() => {});
    vi.mocked(api.activityHistory.get).mockReset().mockResolvedValue({
      records: [],
      legacyHistoryMayBeIncomplete: false,
    });
    vi.mocked(api.activityHistory.replace).mockClear();
    vi.mocked(api.activityHistory.update).mockClear();
    vi.mocked(api.activityHistory.clear).mockClear();
    savedActivity = [];
    vi.mocked(api.schedules.list).mockReset().mockResolvedValue([]);
    api.channels = undefined;
    installRemoteProjectsSetting(false);
    newConversationListener = undefined;
    beforeQuitListener = undefined;
    browserListener = undefined;
    browserListeners.clear();
    fileSelectionProgressListener = undefined;
    maximizedChangedListener = undefined;
    speechRecognitionMocks.startPcmRecording.mockResolvedValue({
      result: Promise.resolve({
        audio: new Float32Array([0, 0.25, -0.25]).buffer,
        sampleRate: 16_000,
      }),
      stop: vi.fn(),
      cancel: vi.fn(),
    });
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: vi.fn() },
    });
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      value: class AudioContextMock {},
    });
    vi.mocked(api.speech!.transcribe).mockResolvedValue({
      text: "本地语音结果",
    });
    vi.mocked(api.speech!.cancel).mockResolvedValue(true);
    vi.mocked(api.agent.getStatus).mockResolvedValue({
      id: "model",
      label: "sonnet-5",
      available: true,
      supportsToolExecution: true,
      detail: "Ready",
    });
    vi.stubGlobal(
      "requestIdleCallback",
      vi.fn(() => 1),
    );
    vi.stubGlobal("cancelIdleCallback", vi.fn());
    Object.defineProperty(window, "goodbuddy", {
      configurable: true,
      value: api,
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("skips attachment draft reads for empty channel projects and restores local drafts", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000471";
    const attachment = {
      id: "00000000-0000-4000-8000-000000000472",
      name: "restored-draft.txt",
      size: 12,
      preview: "Saved draft",
      kind: "text" as const,
    };
    const channelProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000473",
      name: "Empty channel",
      kind: "channel" as const,
      channel: "weixin" as const,
    };
    vi.mocked(api.projects.list).mockResolvedValueOnce([project, channelProject]);
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      { id: conversationId, projectId, title: "Saved conversation", updatedAt: 100, messages: [] },
    ]);
    render(<App />);
    await waitFor(() => expect(api.context.getDraft).toHaveBeenCalledWith(conversationId));
    vi.mocked(api.context.getDraft).mockClear();
    selectProjectOption(channelProject.name);
    expect(screen.getAllByText("尚无远程会话").length).toBeGreaterThan(0);
    expect(api.context.getDraft).not.toHaveBeenCalled();

    vi.mocked(api.context.getDraft).mockResolvedValueOnce([attachment]);
    selectProjectOption(project.name);
    await waitFor(() => {
      expect(api.context.getDraft).toHaveBeenCalledExactlyOnceWith(conversationId);
      expect(screen.getByText(attachment.name)).toBeInTheDocument();
    });
  });

  describe("conversation view panel", () => {
    const otherProject = { ...project, id: "00000000-0000-4000-8000-000000000480", name: "Other project" };
    const saved = (index: number, title: string, owner = projectId) => ({
      id: `00000000-0000-4000-8000-00000000049${index}`, projectId: owner, title, updatedAt: 100 - index,
      messages: [{
        id: `00000000-0000-4000-8000-00000000050${index}`, role: "user" as const, content: `Message ${title}`,
        createdAt: 100, state: "complete" as const,
      }],
    });
    const [first, second, third] = [saved(1, "First"), saved(2, "Second"), saved(3, "Third")];
    const shownTitles = (): (string | null)[] =>
      [...document.querySelectorAll(".conversation-view-cell__title strong")].map((title) => title.textContent);
    const row = (title: string): HTMLElement =>
      within(document.querySelector<HTMLElement>(".sidebar")!).getByText(title).closest("button")!;
    const openPanel = async (): Promise<void> => {
      localStorage.setItem("goodbuddy.conversation-view-layout.v1", JSON.stringify({
        type: "split", direction: "horizontal", sizes: [0.5, 0.5],
        children: [{ type: "leaf", id: "left", conversationId: first!.id }, { type: "leaf", id: "right", conversationId: second!.id }],
      }));
      vi.mocked(api.projects.list).mockResolvedValueOnce([project, otherProject]);
      vi.mocked(api.conversations.list).mockResolvedValueOnce([
        first!, second!, third!, saved(4, "Elsewhere", otherProject.id),
      ]);
      render(<App />);
      const entry = screen.getByRole("button", { name: "视图面板" });
      await waitFor(() => expect(entry).toBeEnabled());
      await screen.findAllByText("First");
      fireEvent.click(entry);
      await waitFor(() => expect(shownTitles()).toEqual(["First", "Second"]));
    };

    it("asks for a cell only for a conversation the user chose, and has no workspace to open without one", async () => {
      await openPanel();
      const workspace = screen.getByRole("button", { name: "切换助手工作栏" });
      expect(workspace).toBeEnabled();
      fireEvent.keyDown(document.body, { key: "b", ctrlKey: true });
      selectProjectOption(otherProject.name);
      await waitFor(() => expect(workspace).toBeDisabled());
      expect(shownTitles()).toEqual(["First", "Second"]);
      expect(screen.queryByRole("dialog", { name: "面板已满" })).toBeNull();

      selectProjectOption(project.name);
      await waitFor(() => expect(workspace).toBeEnabled());
      fireEvent.click(row("Third"));
      fireEvent.click(within(await screen.findByRole("dialog", { name: "面板已满" })).getByRole("button", { name: "替换当前格" }));
      await waitFor(() => expect(shownTitles()).toEqual(["Third", "Second"]));
    });

    it("leaves the cell of a deleted conversation empty instead of moving another one there", async () => {
      await openPanel();
      fireEvent.keyDown(document.body, { key: "b", ctrlKey: true });
      fireEvent.click(screen.getByLabelText("更多会话操作 First"));
      fireEvent.click(screen.getByRole("menuitem", { name: "删除对话 First" }));
      fireEvent.click(screen.getByRole("button", { name: "确认永久删除对话 First" }));
      await waitFor(() => expect(shownTitles()).toEqual(["Second"]));
      expect(screen.getByRole("group", { name: "空格子" })).toBeInTheDocument();
      expect(screen.getByRole("group", { name: /^Second/u })).toHaveAttribute("data-active", "false");
    });

    it("keeps the search of the list while the user moves between cells", async () => {
      await openPanel();
      fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
      const search = await screen.findByPlaceholderText("搜索标题或消息");
      expect(document.querySelector(".sidebar")).not.toHaveAttribute("inert");
      fireEvent.change(search, { target: { value: "second" } });
      fireEvent.click(within(screen.getByRole("group", { name: /^Second/u })).getByRole("button", { name: /^Second/u }));
      await waitFor(() => expect(screen.getByRole("group", { name: /^Second/u })).toHaveAttribute("data-active", "true"));
      expect(search).toHaveValue("second");
    });

    it("returns to the single conversation with the conversations entry", async () => {
      await openPanel();
      const entry = screen.getByRole("button", { name: "对话", hidden: true });
      expect(entry).not.toHaveAttribute("aria-current");
      fireEvent.click(entry);
      await waitFor(() => expect(shownTitles()).toEqual([]));
      expect(entry).toHaveAttribute("aria-current", "page");
    });
  });

  describe("project activity integration", () => {
    const otherProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000102",
      name: "Background project",
      builtInDefault: false,
    };
    const conversations: ConversationSnapshot[] = [
      { id: "activity-current", projectId, title: "Current discussion", updatedAt: 300, messages: [] },
      { id: "activity-other-latest", projectId: otherProject.id, title: "Other latest", updatedAt: 200, messages: [] },
      { id: "activity-target", projectId: otherProject.id, title: "Exact background discussion", updatedAt: 100,
        messages: [{ id: "activity-message", role: "assistant", content: "Exact conversation content", createdAt: 100, state: "complete" }] },
    ];
    const task: AssistantTask = {
      id: "activity-task", projectId: otherProject.id,
      conversationId: "activity-target", title: "Background scheduled task",
      instructions: "Check background progress", origin: "schedule", status: "running",
      createdAt: "2026-08-19T00:00:00.000Z",
    };

    beforeEach(() => {
      vi.mocked(api.projects.list).mockResolvedValueOnce([project, otherProject]);
      vi.mocked(api.conversations.list).mockResolvedValue(conversations);
      vi.mocked(api.tasks.list).mockResolvedValue([task]);
    });

    it("keeps cross-project counts independent of search and retains completion until opened", async () => {
      const initialTasks = deferred<AssistantTask[]>();
      vi.mocked(api.tasks.list).mockReturnValueOnce(initialTasks.promise);
      render(<App />);
      fireEvent.click(await screen.findByRole("button", { name: "搜索对话" }));
      const search = await screen.findByLabelText("搜索对话");
      fireEvent.change(search, { target: { value: "no matching conversation" } });
      await act(async () => initialTasks.resolve([task, { ...task, id: "duplicate-task" }]));
      const summary = await screen.findByRole("button", { name: "当前项目" });
      expect(summary).toHaveTextContent("1 个运行中");
      expect(screen.queryByTitle("Exact background discussion")).not.toBeInTheDocument();
      fireEvent.change(search, { target: { value: "Current discussion" } });
      expect(summary).toHaveTextContent("1 个运行中");
      fireEvent.click(screen.getByRole("button", { name: "当前项目" }));
      const projectRow = within(screen.getByRole("menu", { name: "当前项目" }))
        .getByRole("menuitemradio", { name: /Background project/u });
      expect(projectRow).toHaveTextContent("1 个运行中");
      fireEvent.click(screen.getByRole("button", { name: "当前项目" }));
      fireEvent.click(summary);
      fireEvent.pointerOver(screen.getByRole("menuitemradio", { name: /Background project/u }), { pointerType: 'mouse' });
      const running = screen.getByRole("list", { name: "会话" });
      expect(within(running).getAllByRole("button")).toHaveLength(2);
      expect(within(running).getByRole("button", { name: /Exact background discussion/u })).toHaveTextContent("运行中");
      expect(within(running).getByRole("button", { name: /Exact background discussion/u })
        .querySelector(".project-activity__running > .workspace-menu__running-dot")).not.toBeNull();

      vi.mocked(api.tasks.list).mockResolvedValue([{ ...task, status: "completed" }]);
      act(() => conversationQueueChangeListener?.(task.conversationId!));
      await waitFor(() => expect(summary).toHaveTextContent("1 个已完成"));
      expect(summary).not.toHaveTextContent("待处理");
      fireEvent.click(within(running).getByRole("button", { name: /Exact background discussion/u }));
      expect(await screen.findByText("Exact conversation content")).toBeInTheDocument();
      await waitFor(() => expect(summary).toHaveTextContent("暂无活动"));
      expect(screen.queryByRole("dialog", { name: "项目与活动" })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "当前项目" }));
      expect(within(screen.getByRole("menu")).getByRole("menuitemradio", { name: /Background project/u }))
        .not.toHaveTextContent("个运行中");
      expect(within(screen.getByRole('list', { name: '会话' })).getByRole('button', { name: /^Exact background discussion /u })).not.toHaveTextContent('已完成');
    });

    it.each((["foreground", "background"] as const).flatMap((location) =>
      (["done", "persisted"] as const).map((source) => ({ location, source })),
    ))("acknowledges $location local success from $source only when its chat is viewed", async ({ location, source }) => {
      vi.mocked(api.tasks.list).mockResolvedValue([]);
      const { container } = render(<App />);
      await screen.findByLabelText("更多会话操作 Current discussion");
      fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), { target: { value: "Complete local activity" } });
      await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
      fireEvent.click(screen.getByLabelText("发送"));
      await waitFor(() => expect(run).toHaveBeenCalledOnce());
      const request = run.mock.calls[0]![0];
      expect(request.conversationId).toBe("activity-current");
      const summary = screen.getByRole("button", { name: "当前项目" });
      expect(summary).toHaveTextContent("1 个运行中");
      await waitFor(() => expect(api.conversations.saveLocal).toHaveBeenCalledWith(expect.arrayContaining([
        expect.objectContaining({ header: expect.objectContaining({ id: request.conversationId }), messages: expect.arrayContaining([
          expect.objectContaining({ role: "assistant", state: "streaming" }),
        ]) }),
      ])));
      const saved = vi.mocked(api.conversations.saveLocal).mock.calls.at(-1)![0]
        .find((conversation) => conversation.header.id === request.conversationId)!;
      if (location === "background") {
        selectProjectOption(otherProject.name);
        fireEvent.click(await screen.findByTitle("Exact background discussion"));
        await screen.findByText("Exact conversation content");
      }

      if (source === "done") {
        act(() => {
          agentListener?.({ requestId: request.requestId, type: "text", delta: "Local completion result" });
          agentListener?.({ requestId: request.requestId, type: "done" });
        });
      } else {
        vi.mocked(api.conversations.list).mockResolvedValue([
          { ...saved.header, updatedAt: saved.header.updatedAt + 120_000,
            messages: saved.messages.map((message) => message.role === "assistant"
              ? { ...message, state: "complete", content: "Local completion result" } : message) },
          ...conversations.filter((conversation) => conversation.id !== request.conversationId),
        ]);
        act(() => conversationQueueChangeListener?.(request.conversationId!));
      }

      if (location === "background") {
        await waitFor(() => expect(summary).toHaveTextContent("1 个已完成"));
        expect(summary).not.toHaveTextContent("运行中");
        expect(screen.getByText("Exact conversation content")).toBeVisible();
        fireEvent.click(summary);
        fireEvent.pointerOver(screen.getByRole("menuitemradio", { name: new RegExp(project.name, "u") }), { pointerType: 'mouse' });
        expect(screen.getByRole("list", { name: '会话' })).toHaveTextContent("已完成");
        fireEvent.click(summary);
        expect(summary).toHaveTextContent("1 个已完成");
        selectProjectOption(project.name);
        fireEvent.click(await within(container.querySelector<HTMLElement>(".conversation-list")!)
          .findByTitle(saved.header.title));
      }
      expect(await screen.findByText("Local completion result")).toBeVisible();
      await waitFor(() => expect(screen.getByRole("button", { name: "当前项目" })).toHaveTextContent("暂无活动"));
      selectProjectOption(otherProject.name);
      await within(container.querySelector<HTMLElement>('.conversation-list')!).findByTitle("Exact background discussion");
      expect(screen.getByRole("button", { name: "当前项目" })).toHaveTextContent("暂无活动");
    });

    it.each(["failed", "cancelled"] as const)("does not mark a background local run completed after %s", async (status) => {
      vi.mocked(api.tasks.list).mockResolvedValue([]);
      render(<App />);
      await screen.findByLabelText("更多会话操作 Current discussion");
      fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), { target: { value: "Unsuccessful local activity" } });
      await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
      fireEvent.click(screen.getByLabelText("发送"));
      await waitFor(() => expect(run).toHaveBeenCalledOnce());
      const request = run.mock.calls[0]![0];
      selectProjectOption(otherProject.name);
      fireEvent.click(await screen.findByTitle("Exact background discussion"));
      await screen.findByText("Exact conversation content");
      expect(screen.getByRole("button", { name: "当前项目" })).toHaveTextContent("1 个运行中");
      act(() => agentListener?.({
        requestId: request.requestId, type: "error", status, message: `Local activity ${status}`,
      }));
      await waitFor(() => expect(screen.getByRole("button", { name: "当前项目" })).toHaveTextContent("暂无活动"));
      expect(screen.getByText("Exact conversation content")).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "当前项目" }));
      expect(within(screen.getByRole("menu", { name: "当前项目" }))
        .getByRole("menuitemradio", { name: new RegExp(project.name, "u") })).not.toHaveTextContent("已完成");
    });

    it("retains completion for the selected conversation while Settings is open until chat is actually viewed", async () => {
      const currentTask = { ...task, projectId, conversationId: "activity-current" };
      vi.mocked(api.tasks.list).mockResolvedValue([currentTask]);
      const { container } = render(<App />);
      const selected = (await within(container.querySelector<HTMLElement>(".conversation-list")!)
        .findByTitle("Current discussion")).closest("button")!;
      expect(selected).toHaveClass("conversation-item--active");
      const summary = await screen.findByRole("button", { name: "当前项目" });
      expect(summary).toHaveTextContent("1 个运行中");
      fireEvent.click(screen.getByRole("button", { name: /^设置$/u }));
      const settings = await screen.findByRole("dialog", { name: "设置中心" }, { timeout: 5000 });
      expect(selected).toHaveClass("conversation-item--active");
      vi.mocked(api.tasks.list).mockResolvedValue([{ ...currentTask, status: "completed" }]);
      act(() => conversationQueueChangeListener?.(currentTask.conversationId));
      await waitFor(() => expect(summary).toHaveTextContent("1 个已完成"));
      expect(settings).toBeVisible();
      expect(selected).toHaveClass("conversation-item--active");
      fireEvent.click(within(settings).getByRole("button", { name: "关闭设置" }));
      await waitFor(() => expect(settings).not.toBeInTheDocument());
      expect(screen.getByLabelText("向 GoodBuddy 提问")).toBeVisible();
      await waitFor(() => expect(screen.getByRole("button", { name: "当前项目" })).toHaveTextContent("暂无活动"));
    });

    it('promotes an old history visit into the first of ten recent workspace conversations', async () => {
      vi.mocked(api.tasks.list).mockResolvedValue([]);
      const history = Array.from({ length: 12 }, (_, index) => ({
        id: `recent-${index}`, projectId, title: `Recent ${index}`, updatedAt: 1000 - index, messages: [],
      }));
      vi.mocked(api.conversations.list).mockResolvedValue([...history, {
        id: 'old-visit', projectId, title: 'Older visit', updatedAt: 1,
        messages: [{ id: 'old-message', role: 'assistant', content: 'Opened old history', createdAt: 1, state: 'complete' }],
      }]);
      render(<App />);
      fireEvent.click(await screen.findByTitle('Older visit'));
      await screen.findByText('Opened old history');
      fireEvent.click(screen.getByRole('button', { name: '当前项目' }));
      const rows = within(screen.getByRole('list', { name: '会话' })).getAllByRole('button');
      expect(rows).toHaveLength(10);
      expect(rows[0]).toHaveTextContent('Older visit');
    });

    it('promotes a background completion above newer-message history in the recent ten', async () => {
      const newerHistory = Array.from({ length: 12 }, (_, index) => ({
        id: `other-recent-${index}`, projectId: otherProject.id, title: `Other recent ${index}`, updatedAt: 1000 - index, messages: [],
      }));
      vi.mocked(api.conversations.list).mockResolvedValue([...conversations, ...newerHistory]);
      render(<App />);
      const summary = await screen.findByRole('button', { name: '当前项目' });
      await waitFor(() => expect(summary).toHaveTextContent('1 个运行中'));
      vi.mocked(api.tasks.list).mockResolvedValue([{ ...task, status: 'completed' }]);
      act(() => conversationQueueChangeListener?.(task.conversationId!));
      await waitFor(() => expect(summary).toHaveTextContent('1 个已完成'));
      fireEvent.click(summary);
      fireEvent.pointerOver(screen.getByRole('menuitemradio', { name: /Background project/u }), { pointerType: 'mouse' });
      const rows = within(screen.getByRole('list', { name: '会话' })).getAllByRole('button');
      expect(rows).toHaveLength(10);
      expect(rows[0]).toHaveTextContent('Exact background discussion');
      expect(rows[0]).toHaveTextContent('已完成');
    });

    it("restores each project's last opened conversation and its composer draft", async () => {
      render(<App />);
      await screen.findByLabelText('更多会话操作 Current discussion');
      fireEvent.change(screen.getByLabelText('向 GoodBuddy 提问'), { target: { value: 'Keep this local draft' } });
      fireEvent.click(screen.getByRole('button', { name: '当前项目' }));
      fireEvent.click(within(screen.getByRole('group', { name: '项目类型' })).getByRole('button', { name: '全部' }));
      fireEvent.click(within(screen.getByRole('list', { name: '会话' })).getByRole('button', { name: /Exact background discussion/u }));
      await screen.findByText('Exact conversation content');
      fireEvent.change(screen.getByLabelText('向 GoodBuddy 提问'), { target: { value: 'Keep this background draft' } });
      selectProjectOption(project.name);
      await waitFor(() => expect(screen.getByLabelText('向 GoodBuddy 提问')).toHaveValue('Keep this local draft'));
      selectProjectOption(otherProject.name);
      await waitFor(() => {
        expect(screen.getByText('Exact conversation content')).toBeVisible();
        expect(screen.getByLabelText('向 GoodBuddy 提问')).toHaveValue('Keep this background draft');
      });
    });

    it('starts upgraded users in all projects, keeps it when projects are deleted and remembers a single-project choice', async () => {
      localStorage.removeItem('goodbuddy.sidebar-scope.v1');
      const { container } = render(<App />);
      const trigger = await screen.findByRole('button', { name: '当前项目' });
      await waitFor(() => expect(trigger).toHaveTextContent('全部项目'));
      const sidebar = container.querySelector<HTMLElement>('.conversation-list')!;
      expect(await within(sidebar).findByRole('group', { name: '全部项目的会话' })).toBeInTheDocument();
      expect(localStorage.getItem('goodbuddy.sidebar-scope.v1')).toBe('all');

      fireEvent.click(trigger);
      fireEvent.click(screen.getByRole('menuitem', { name: `管理项目 ${otherProject.name}` }));
      const dialog = screen.getByRole('dialog', { name: '项目设置' });
      fireEvent.click(within(dialog).getByRole('button', { name: '删除项目' }));
      fireEvent.change(within(dialog).getByLabelText(`输入“${otherProject.name}”确认删除`), { target: { value: otherProject.name } });
      fireEvent.click(within(dialog).getByRole('button', { name: '永久删除项目' }));
      await waitFor(() => expect(api.projects.delete).toHaveBeenCalledWith(otherProject.id, otherProject.name));
      // One project left: the same mode, shown as that project's plain list.
      await waitFor(() => expect(within(sidebar).queryByRole('group', { name: '全部项目的会话' })).toBeNull());
      expect(within(sidebar).queryByTitle('Exact background discussion')).toBeNull();
      expect(trigger).toHaveTextContent('全部项目');
      expect(localStorage.getItem('goodbuddy.sidebar-scope.v1')).toBe('all');

      selectProjectOption(project.name);
      await waitFor(() => expect(trigger).not.toHaveTextContent('全部项目'));
      expect(localStorage.getItem('goodbuddy.sidebar-scope.v1')).toBe('project');
    });

    it('lists every project in the sidebar until a single project is chosen again', async () => {
      const { container } = render(<App />);
      await screen.findByLabelText('更多会话操作 Current discussion');
      const trigger = screen.getByRole('button', { name: '当前项目' });
      fireEvent.click(trigger);
      fireEvent.click(within(document.querySelector<HTMLElement>('.workspace-menu__header')!).getByRole('button', { name: /^全部项目/u }));
      expect(screen.queryByRole('dialog', { name: '项目与活动' })).toBeNull();
      expect(trigger).toHaveTextContent('全部项目');
      const sidebar = container.querySelector<HTMLElement>('.conversation-list')!;
      const tree = within(sidebar).getByRole('group', { name: '全部项目的会话' });
      expect(within(tree).getByRole('button', { name: new RegExp(`^${otherProject.name}`, 'u'), expanded: true })).toBeVisible();
      // Opening another project's conversation stays in the all-projects view and moves new conversations there.
      fireEvent.click(await within(tree).findByTitle('Exact background discussion'));
      await screen.findByText('Exact conversation content');
      expect(trigger).toHaveTextContent('全部项目');
      expect(within(sidebar).getByRole('group', { name: '全部项目的会话' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '新建对话' })).toHaveAttribute('title', `在 ${otherProject.name} 中新建会话`);
      selectProjectOption(project.name);
      await waitFor(() => expect(trigger).not.toHaveTextContent('全部项目'));
      expect(within(sidebar).queryByRole('group', { name: '全部项目的会话' })).toBeNull();
    });

    it.each(['project', 'new conversation', 'new project'] as const)('guards the workspace %s action before changing project', async (action) => {
      const createdProject = { ...otherProject, id: 'workspace-created', name: 'Created workspace' };
      if (action === 'new project') vi.mocked(api.projects.create).mockResolvedValueOnce(createdProject);
      render(<App />);
      await screen.findByRole('button', { name: '当前项目' });
      fireEvent.click(screen.getByRole('button', { name: '设置' }));
      await screen.findByRole('heading', { name: '设置中心' });
      fireEvent.click(screen.getByRole('tab', { name: '平台功能' }));
      fireEvent.change(await screen.findByLabelText('默认工作区目录'), { target: { value: 'C:\\Unsaved workspace draft' } });
      fireEvent.click(screen.getByRole('button', { name: '当前项目' }));
      const target = screen.getByRole('menuitemradio', { name: /Background project/u });
      if (action === 'project') fireEvent.click(target);
      else if (action === 'new conversation') {
        fireEvent.pointerOver(target, { pointerType: 'mouse' });
        fireEvent.click(screen.getByRole('button', { name: '新建会话' }));
      } else {
        fireEvent.click(screen.getByRole('button', { name: '新建项目' }));
        const dialog = screen.getByRole('dialog', { name: '新建项目' });
        fireEvent.change(within(dialog).getByLabelText('名称'), { target: { value: createdProject.name } });
        vi.mocked(api.settings.selectWorkspace).mockResolvedValueOnce('C:\\Created');
        fireEvent.click(within(dialog).getByRole('button', { name: '选择项目根目录' }));
        await waitFor(() => expect(within(dialog).getByRole('button', { name: '创建' })).toBeEnabled());
        fireEvent.click(within(dialog).getByRole('button', { name: '创建' }));
      }
      const discard = await screen.findByRole('button', { name: '放弃更改并关闭' });
      expect(screen.getByRole('button', { name: '当前项目' })).not.toHaveTextContent('Background project');
      expect(screen.getByLabelText('默认工作区目录')).toHaveValue('C:\\Unsaved workspace draft');
      fireEvent.click(discard);
      await waitFor(() => {
        expect(screen.getByRole('button', { name: '当前项目' })).toHaveTextContent(action === 'new project' ? createdProject.name : 'Background project');
        expect(screen.queryByRole('dialog', { name: '设置中心' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: '放弃更改并关闭' })).not.toBeInTheDocument();
        expect(screen.getByLabelText('向 GoodBuddy 提问')).toBeVisible();
        expect(screen.getByRole('button', { name: '对话' })).toHaveAttribute('aria-current', 'page');
      });
      if (action === 'new conversation') expect(screen.getByLabelText('向 GoodBuddy 提问')).toHaveValue('');
    });

    it("opens the exact off-project conversation and clears task selection, search, menu and narrow sidebar", async () => {
      vi.mocked(api.tasks.list).mockResolvedValue([task, {
        ...task, id: "current-task", projectId, conversationId: "activity-current", title: "Current task", status: "idle",
      }]);
      const { container } = render(<App />);
      fireEvent.click(await screen.findByLabelText("展开或折叠“Current discussion”中的 1 个任务"));
      fireEvent.click(screen.getByText("Current task", { selector: ".conversation-task-child__title" }).closest("button")!);
      expect(await screen.findByRole("region", { name: "当前会话的任务" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "搜索对话" }));
      fireEvent.change(screen.getByLabelText("搜索对话"), { target: { value: "Current discussion" } });
      const originalWidth = window.innerWidth;
      try {
        Object.defineProperty(window, "innerWidth", { configurable: true, value: 680 });
        act(() => window.dispatchEvent(new Event("resize")));
        const sidebar = container.querySelector<HTMLElement>(".sidebar")!;
        await waitFor(() => expect(sidebar).toHaveClass("sidebar--closed"));
        fireEvent.click(screen.getByRole("button", { name: "切换侧栏" }));
        await waitFor(() => expect(sidebar.querySelector(".conversation-more")).toBeInTheDocument());
        fireEvent.click(sidebar.querySelector<HTMLButtonElement>(".conversation-more")!);
        expect(screen.getByRole("menu")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "当前项目" }));
        fireEvent.click(within(screen.getByRole('group', { name: '项目类型' })).getByRole('button', { name: '全部' }));
        fireEvent.click(within(screen.getByRole('list', { name: '会话' })).getByRole("button", { name: /Exact background discussion/u }));
        expect(await screen.findByText("Exact conversation content")).toBeInTheDocument();
        expect(sidebar).toHaveClass("sidebar--closed");
        expect(within(screen.getByRole("region", { name: "当前会话的任务" }))
          .getByRole("button", { name: /会话任务/u })).toHaveAttribute("aria-expanded", "false");
        expect(screen.queryByRole("dialog", { name: "项目与活动" })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "切换侧栏" }));
        expect(screen.getByLabelText("搜索对话")).toHaveValue("");
        expect(screen.getByRole("button", { name: "当前项目" })).toHaveTextContent("Background project");
        expect((await within(sidebar).findByTitle("Exact background discussion")).closest("button"))
          .toHaveClass("conversation-item--active");
        expect(screen.queryByRole("menu")).not.toBeInTheDocument();
        selectProjectOption(project.name);
        expect(screen.queryByRole("menu")).not.toBeInTheDocument();
      } finally {
        Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
      }
    });

    it("keeps keyboard focus inside activity without dismissing the narrow sidebar", async () => {
      const { container } = render(<App />);
      await screen.findByRole("button", { name: "当前项目" });
      const originalWidth = window.innerWidth;
      try {
        Object.defineProperty(window, "innerWidth", { configurable: true, value: 680 });
        act(() => window.dispatchEvent(new Event("resize")));
        fireEvent.click(screen.getByRole("button", { name: "切换侧栏" }));
        const trigger = screen.getByRole("button", { name: "当前项目" });
        fireEvent.click(trigger);
        const all = within(screen.getByRole('group', { name: '项目类型' })).getByRole('button', { name: '全部' });
        expect(all).toHaveFocus();
        fireEvent.click(all);
        const conversation = within(screen.getByRole('list', { name: '会话' })).getByRole('button', { name: /Exact background discussion/u });
        act(() => conversation.focus());
        expect(conversation).toHaveFocus();
        fireEvent.keyDown(document.activeElement!, { key: "Escape" });
        expect(screen.queryByRole("dialog", { name: "项目与活动" })).not.toBeInTheDocument();
        expect(container.querySelector(".sidebar")).not.toHaveClass("sidebar--closed");
        expect(trigger).toHaveFocus();
      } finally {
        Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
      }
    });

    it("respects the Settings leave guard before changing project and conversation", async () => {
      render(<App />);
      await screen.findByRole("button", { name: "当前项目" });
      fireEvent.click(await screen.findByRole('button', { name: '设置' }));
      await screen.findByRole("heading", { name: "设置中心" });
      fireEvent.click(screen.getByRole("tab", { name: "平台功能" }));
      fireEvent.change(await screen.findByLabelText("默认工作区目录"), { target: { value: "C:\\Unsaved activity draft" } });
      fireEvent.click(screen.getByRole("button", { name: "当前项目" }));
      fireEvent.click(within(screen.getByRole('group', { name: '项目类型' })).getByRole('button', { name: '全部' }));
      fireEvent.click(within(screen.getByRole('list', { name: '会话' })).getByRole("button", { name: /Exact background discussion/u }));
      expect(screen.getByRole("heading", { name: "设置中心" })).toBeVisible();
      expect(screen.getAllByRole("alert").some((alert) =>
        alert.textContent?.includes("当前设置有未保存更改")
      )).toBe(true);
      expect(screen.getByRole("button", { name: "当前项目" })).not.toHaveTextContent("Background project");
      expect(screen.getByLabelText("默认工作区目录")).toHaveValue("C:\\Unsaved activity draft");
      fireEvent.click(screen.getByRole("button", { name: "放弃更改并关闭" }));
      expect(await screen.findByText("Exact conversation content")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "当前项目" })).toHaveTextContent("Background project");
      expect(screen.queryByRole("dialog", { name: "项目与活动" })).not.toBeInTheDocument();
    });

    it.each(["question", "approval"] as const)("preserves live %s across snapshot refresh and clears persisted terminal prompts", async (kind) => {
      render(<App />);
      await screen.findByLabelText("更多会话操作 Current discussion");
      fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), { target: { value: "Refresh pending prompt" } });
      await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
      fireEvent.click(screen.getByLabelText("发送"));
      await waitFor(() => expect(run).toHaveBeenCalledOnce());
      const request = run.mock.calls[0]![0];
      act(() => agentListener?.(kind === "question" ? {
        requestId: request.requestId, type: "question", questionId: "refresh-question",
        questions: [{ header: "Scope", question: "Refresh question?", options: [], multiple: false, custom: true }],
      } : {
        requestId: request.requestId, type: "approval", approvalId: "refresh-approval",
        title: "Refresh approval", description: "Confirm refresh", toolName: "Bash", argumentSummary: "echo refresh", allowPermanent: false,
      }));
      if (kind === "question") act(() => agentListener?.({
        requestId: request.requestId, type: "question", questionId: "refresh-queued",
        questions: [{ header: "Scope", question: "Queued across refresh?", options: [], multiple: false, custom: true }],
      }));
      await waitFor(() => expect(api.conversations.saveLocal).toHaveBeenCalledWith(expect.arrayContaining([
        expect.objectContaining({ header: expect.objectContaining({ id: request.conversationId }), messages: expect.arrayContaining([
          expect.objectContaining({ role: "assistant", state: "streaming", status: undefined }),
        ]) }),
      ])));
      // saveLocal writes deltas; list returns the accumulated transcript in message order.
      const saved = await api.conversations.get(request.conversationId!);
      for (const updatedAt of [saved.updatedAt, saved.updatedAt + 60_000]) {
        const refreshed = { ...saved, updatedAt, title: `Snapshot ${updatedAt}` };
        vi.mocked(api.conversations.list).mockResolvedValue([refreshed]);
        act(() => conversationQueueChangeListener?.(request.conversationId!));
        await screen.findAllByText(refreshed.title);
        if (kind === "question") expect(screen.getByText("还有 2 个待答问题，请依次回答。")).toBeInTheDocument();
        if (kind === "question") expect(screen.getByRole("button", { name: "提交回答" })).toBeInTheDocument();
        else expect(screen.queryByRole("button", { name: "仅此次" })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "当前项目" })).toHaveTextContent("1 个待处理");
      }
      let resolveReply: (() => void) | undefined;
      if (kind === "question") {
        vi.mocked(api.agent.respondQuestion).mockImplementationOnce(() => new Promise<void>((resolve) => { resolveReply = resolve; }));
        fireEvent.click(screen.getByRole("button", { name: "跳过" }));
        await waitFor(() => expect(resolveReply).toBeDefined());
      }
      vi.mocked(api.conversations.list).mockResolvedValue([{
        ...saved, updatedAt: saved.updatedAt + 120_000,
        messages: saved.messages.map((message) => message.role === "assistant"
          ? {
            ...message, state: "complete", content: "Persisted terminal result",
            blocks: [...(message.blocks ?? []), {
              id: crypto.randomUUID(), type: "text" as const, content: "Persisted terminal result",
            }],
          } : message),
      }]);
      act(() => conversationQueueChangeListener?.(request.conversationId!));
      await screen.findByText("Persisted terminal result");
      await act(async () => resolveReply?.());
      expect(screen.getByText("Persisted terminal result")).toBeInTheDocument();
      if (kind === "question") expect(screen.getByText("问题与回答")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: kind === "question" ? "提交回答" : "仅此次" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "当前项目" })).not.toHaveTextContent("待处理");
    });

    it.each((["question"] as const).flatMap((kind) =>
      (["success", "question", "approval", "done", "failure"] as const).map((outcome) => ({ kind, outcome })),
    ))("settles $kind response activity safely on $outcome", async ({ kind, outcome }) => {
      let resolve!: () => void;
      let reject!: (error: Error) => void;
      vi.mocked(api.agent.respondQuestion)
        .mockImplementationOnce(() => new Promise<void>((yes, no) => { resolve = yes; reject = no; }));
      render(<App />);
      await screen.findByLabelText("更多会话操作 Current discussion");
      fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), { target: { value: "Response activity" } });
      await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
      fireEvent.click(screen.getByLabelText("发送"));
      await waitFor(() => expect(run).toHaveBeenCalledOnce());
      const request = run.mock.calls[0]![0];
      const questionEvent = {
        requestId: request.requestId, type: "question" as const, questionId: "first-question",
        questions: [{ header: "Scope", question: "Response question?", options: [], multiple: false, custom: true }],
      };
      const approvalEvent = {
        requestId: request.requestId, type: "approval" as const, approvalId: "first-approval",
        title: "Response approval", description: "Confirm response", toolName: "Bash", argumentSummary: "echo response", allowPermanent: false,
      };
      act(() => agentListener?.(kind === "question" ? questionEvent : approvalEvent));
      expect(screen.getByRole("button", { name: "当前项目" })).toHaveTextContent("1 个待处理 1 个运行中");
      fireEvent.click(screen.getByRole("button", { name: kind === "question" ? "跳过" : "仅此次" }));
      await waitFor(() => expect(api.agent.respondQuestion).toHaveBeenCalled());
      await act(async () => {
        if (outcome === "failure") reject(new Error("Response failed"));
        else {
          if (outcome === "question") agentListener?.({ ...questionEvent, questionId: "next-question", questions: [{ ...questionEvent.questions[0]!, question: "Next question?" }] });
          if (outcome === "approval") agentListener?.({ ...approvalEvent, approvalId: "next-approval", title: "Next approval" });
          if (outcome === "done") agentListener?.({ requestId: request.requestId, type: "done" });
          resolve();
        }
      });
      const summary = screen.getByRole("button", { name: "当前项目" });
      expect(summary).toHaveTextContent(outcome === "success" ? "2 个运行中"
        : outcome === "done" ? "1 个运行中" : "1 个待处理 1 个运行中");
      if (outcome === "success" || outcome === "done") expect(summary).not.toHaveTextContent("待处理");
      if (outcome === "question") expect(screen.getByText("Next question?")).toBeInTheDocument();
      if (outcome === "approval") expect(screen.getAllByText("Next approval").length).toBeGreaterThan(0);
      if (outcome === "failure") expect(screen.getByRole("button", { name: kind === "question" ? "跳过" : "仅此次" })).toBeEnabled();
    });

    it.each(["question", "approval"] as const)("groups pending %s ahead of running, deduplicates live and task activity, and clears terminal events", async (kind) => {
      render(<App />);
      await screen.findByLabelText("更多会话操作 Current discussion");
      fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), { target: { value: "Track live activity" } });
      await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
      fireEvent.click(screen.getByLabelText("发送"));
      await waitFor(() => expect(run).toHaveBeenCalledOnce());
      const request = run.mock.calls[0]![0];
      expect(screen.getByRole("button", { name: "当前项目" })).toHaveTextContent("2 个运行中");
      vi.mocked(api.tasks.list).mockResolvedValue([task, {
        ...task, id: "live-task", projectId, conversationId: request.conversationId, status: "waiting_approval",
      }]);
      act(() => {
        agentListener?.(kind === "question" ? {
          requestId: request.requestId, type: "question", questionId: "activity-question",
          questions: [{ header: "范围", question: "继续吗？", options: [], multiple: false, custom: true }],
        } : {
          requestId: request.requestId, type: "approval", approvalId: "activity-approval",
          title: "Approve activity", description: "Confirm execution", toolName: "Bash", argumentSummary: "echo activity", allowPermanent: true,
        });
        conversationQueueChangeListener?.(request.conversationId!);
      });
      await waitFor(() => expect(screen.getByRole("button", { name: "当前项目" })).toHaveTextContent("1 个待处理 1 个运行中"));
      fireEvent.click(screen.getByRole("button", { name: "当前项目" }));
      const menu = screen.getByRole("dialog", { name: "项目与活动" });
      fireEvent.click(within(screen.getByRole('group', { name: '筛选会话状态' })).getByRole('button', { name: '待处理' }));
      const pending = screen.getByRole("list", { name: '会话' });
      expect(within(pending).getAllByRole("button")).toHaveLength(1);
      expect(pending).toHaveTextContent(kind === "question" ? "等待你的回答" : "等待审批");
      fireEvent.click(within(screen.getByRole('group', { name: '筛选会话状态' })).getByRole('button', { name: '运行中' }));
      fireEvent.pointerOver(within(menu).getByRole("menuitemradio", { name: /Background project/u }), { pointerType: 'mouse' });
      expect(screen.getByRole("list", { name: '会话' })).toHaveTextContent("Exact background discussion");
      vi.mocked(api.tasks.list).mockResolvedValue([]);
      act(() => {
        agentListener?.(kind === "question"
          ? { requestId: request.requestId, type: "done" }
          : { requestId: request.requestId, type: "error", status: "failed", message: "Activity execution failed" });
        conversationQueueChangeListener?.(request.conversationId!);
      });
      await waitFor(() => expect(screen.getByRole("button", { name: "当前项目" })).toHaveTextContent("暂无活动"));
      expect(menu).toBeInTheDocument();
      fireEvent.keyDown(menu, { key: 'Escape' });
    });
  });

  it("loads only the opened history and saves no unchanged messages after a real-shaped list refresh", async () => {
    const snapshots = Array.from({ length: 100 }, (_, index) => ({
      id: crypto.randomUUID(), projectId, title: `History ${index}`, updatedAt: 100 - index,
      messages: Array.from({ length: 16 }, (_, messageIndex) => ({
        id: crypto.randomUUID(), role: "assistant" as const, state: "complete" as const,
        content: `History body ${index}/${messageIndex}`, createdAt: messageIndex,
        reasoning: "Retained process output".repeat(100),
      })),
    }));
    vi.mocked(api.conversations.listSummaries).mockImplementation(async (detailIds = []) =>
      JSON.parse(JSON.stringify(snapshots.map(snapshot => detailIds.includes(snapshot.id)
        ? snapshot : { ...snapshot, messages: [], messageSummary: { count: 16, firstRole: "assistant" } }))));
    vi.mocked(api.conversations.get).mockImplementation(async id => snapshots.find(snapshot => snapshot.id === id)!);
    render(<App />);
    expect(await screen.findByText("History body 0/15")).toBeInTheDocument();
    await waitFor(() => expect(api.conversations.onChanged).toHaveBeenCalled());
    expect(api.conversations.get).toHaveBeenCalledExactlyOnceWith(snapshots[0]!.id);
    expect(api.conversations.list).not.toHaveBeenCalled();
    vi.mocked(api.conversations.saveLocal).mockClear();
    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(api.conversations.listSummaries).toHaveBeenCalledTimes(2));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 650)); });
    const saved = vi.mocked(api.conversations.saveLocal).mock.calls.flatMap(([batch]) => batch)
      .flatMap(item => item.messages);
    expect(saved).toHaveLength(0);
    expect(api.conversations.get).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("History body 99/15")).not.toBeInTheDocument();
  });

  it("shows only the active history loader when switching between pending conversations", async () => {
    const opened = { id: crypto.randomUUID(), projectId, title: "Opened", updatedAt: 3, messages: [] };
    const first = { ...opened, id: crypto.randomUUID(), title: "Pending A", updatedAt: 2 };
    const second = { ...opened, id: crypto.randomUUID(), title: "Pending B", updatedAt: 1 };
    vi.mocked(api.conversations.listSummaries).mockResolvedValue([opened, ...[first, second].map(item => ({
      ...item, messageSummary: { count: 1, firstRole: "user" as const },
    }))]);
    const a = deferred<ConversationSnapshot>();
    const b = deferred<ConversationSnapshot>();
    vi.mocked(api.conversations.get).mockImplementation(id => id === first.id ? a.promise : b.promise);
    render(<App />);
    fireEvent.click(await screen.findByText(first.title));
    expect(await screen.findByText("正在加载对话记录…")).toBeInTheDocument();
    fireEvent.click(screen.getByText(second.title));
    await waitFor(() => expect(api.conversations.get).toHaveBeenCalledWith(second.id));
    expect(screen.getAllByText("正在加载对话记录…")).toHaveLength(1);
    await act(async () => a.resolve(first));
    expect(screen.getByText("正在加载对话记录…")).toBeInTheDocument();
    await act(async () => b.resolve(second));
    expect(screen.queryByText("正在加载对话记录…")).not.toBeInTheDocument();
  });

  it("searches unloaded history and retries a failed detail load without losing the conversation", async () => {
    const first = { id: crypto.randomUUID(), projectId, title: "Opened", updatedAt: 2, messages: [
      { id: crypto.randomUUID(), role: "assistant" as const, state: "complete" as const, content: "Opened body", createdAt: 1 },
    ] };
    const second = { id: crypto.randomUUID(), projectId, title: "Unopened", updatedAt: 1, messages: [
      { id: crypto.randomUUID(), role: "user" as const, state: "complete" as const, content: "Rare searchable history", createdAt: 1 },
    ] };
    vi.mocked(api.conversations.listSummaries).mockResolvedValue([first, {
      ...second, messages: [], messageSummary: { count: 1, firstRole: "user" },
    }]);
    vi.mocked(api.conversations.search).mockResolvedValue([second.id]);
    vi.mocked(api.conversations.get).mockRejectedValueOnce(new Error("Temporary history read failure"))
      .mockResolvedValueOnce(second);
    const { container } = render(<App />);
    expect(await screen.findByText("Opened body")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "搜索对话" }));
    fireEvent.change(screen.getByLabelText("搜索对话"), { target: { value: "rare searchable" } });
    const list = within(container.querySelector<HTMLElement>(".conversation-list")!);
    fireEvent.click(await list.findByText("Unopened"));
    expect(await screen.findByText("Temporary history read failure")).toBeInTheDocument();
    expect(screen.queryByText("Rare searchable history")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重新加载" }));
    expect(await screen.findByText("Rare searchable history")).toBeInTheDocument();
    expect(api.conversations.get).toHaveBeenNthCalledWith(1, second.id);
    expect(api.conversations.get).toHaveBeenNthCalledWith(2, second.id);
  });

  it("copies a complete unopened conversation instead of exporting its empty summary", async () => {
    const first = { id: crypto.randomUUID(), projectId, title: "Opened", updatedAt: 2, messages: [] };
    const second = { id: crypto.randomUUID(), projectId, title: "Copy unopened", updatedAt: 1, messages: [
      { id: crypto.randomUUID(), role: "user" as const, state: "complete" as const, content: "All retained text", createdAt: 1 },
    ] };
    vi.mocked(api.conversations.listSummaries).mockResolvedValue([first, {
      ...second, messages: [], messageSummary: { count: 1, firstRole: "user" },
    }]);
    vi.mocked(api.conversations.get).mockResolvedValue(second);
    render(<App />);
    fireEvent.click(await screen.findByLabelText("更多会话操作 Copy unopened"));
    fireEvent.click(screen.getByRole("menuitem", { name: "复制完整会话" }));
    await waitFor(() => expect(api.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining("All retained text")));
    expect(api.conversations.get).toHaveBeenCalledExactlyOnceWith(second.id);
    fireEvent.click(screen.getByLabelText("更多会话操作 Copy unopened"));
    fireEvent.click(screen.getByRole("menuitem", { name: "复制完整会话" }));
    await waitFor(() => expect(api.conversations.get).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("All retained text")).not.toBeInTheDocument();
  });

  describe("custom task creation", () => {
    const currentId = "00000000-0000-4000-8000-000000000811";
    const otherId = "00000000-0000-4000-8000-000000000812";
    const snapshots: ConversationSnapshot[] = [
      { id: currentId, projectId, title: "Task current", updatedAt: 300, messages: [] },
      { id: otherId, projectId, title: "Task other", updatedAt: 200, messages: [] },
      { id: "00000000-0000-4000-8000-000000000813", projectId, title: "Task remote", updatedAt: 100, messages: [],
        remote: { channel: "weixin", accountDisplay: "Remote account", conversationType: "direct" } },
      { id: "00000000-0000-4000-8000-000000000814", projectId: "other-project", title: "Task elsewhere", updatedAt: 50, messages: [] },
    ];

    beforeEach(() => {
      vi.mocked(api.conversations.list).mockResolvedValue(snapshots);
      vi.mocked(api.schedules.create).mockReset().mockImplementation(async (input) => ({
        ...input,
        id: "00000000-0000-4000-8000-000000000815",
        taskId: "00000000-0000-4000-8000-000000000816",
        conversationId: input.conversationId ?? "00000000-0000-4000-8000-000000000817",
        enabled: !input.runImmediately,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }));
    });

    async function openDialog(): Promise<HTMLElement> {
      render(<App />);
      fireEvent.click(await screen.findByRole("button", { name: "切换助手工作栏" }));
      fireEvent.click(await screen.findByRole("tab", { name: "任务中心" }));
      fireEvent.click(await screen.findByRole("button", { name: "新建任务" }));
      return screen.getByRole("dialog", { name: "新建定制任务" });
    }

    it("creates immediately in the current conversation with one IPC call and no follow-up runNow", async () => {
      const dialog = await openDialog();
      expect(within(dialog).getByLabelText("关联会话")).toHaveValue("current");
      fireEvent.change(within(dialog).getByLabelText("任务内容"), { target: { value: "立即检查项目" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "创建任务" }));
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "新建定制任务" })).not.toBeInTheDocument());
      expect(api.schedules.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        conversationId: currentId, projectId, title: "立即检查项目", prompt: "立即检查项目",
        recurrence: "once", runImmediately: true,
      }));
      expect(api.schedules.runNow).not.toHaveBeenCalled();
    });

    it.each([otherId, "new"])("creates in the selected destination %s while excluding remote and other-project conversations", async (destination) => {
      const dialog = await openDialog();
      expect(within(dialog).getByRole("option", { name: "Task other" })).toBeInTheDocument();
      expect(within(dialog).queryByRole("option", { name: "Task remote" })).not.toBeInTheDocument();
      expect(within(dialog).queryByRole("option", { name: "Task elsewhere" })).not.toBeInTheDocument();
      fireEvent.change(within(dialog).getByLabelText("关联会话"), { target: { value: destination } });
      fireEvent.change(within(dialog).getByLabelText("任务内容"), { target: { value: "检查所选会话" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "创建任务" }));
      await waitFor(() => expect(api.schedules.create).toHaveBeenCalledOnce());
      const input = vi.mocked(api.schedules.create).mock.calls[0]![0];
      if (destination === "new") expect(input).not.toHaveProperty("conversationId");
      else expect(input.conversationId).toBe(otherId);
      expect(input.runImmediately).toBe(true);
      expect(api.schedules.runNow).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "新建定制任务" })).not.toBeInTheDocument());
    });

    it("validates future scheduled time before creating and retains recurrence", async () => {
      const dialog = await openDialog();
      fireEvent.change(within(dialog).getByLabelText("任务内容"), { target: { value: "每周检查" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "定时执行" }));
      fireEvent.change(within(dialog).getByLabelText("运行频率"), { target: { value: "weekly" } });
      fireEvent.change(within(dialog).getByLabelText("首次运行"), { target: { value: "2020-01-01T12:00" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "创建任务" }));
      expect(await within(dialog).findByRole("alert")).toHaveTextContent("首次运行时间必须晚于当前时间");
      expect(api.schedules.create).not.toHaveBeenCalled();
      fireEvent.change(within(dialog).getByLabelText("首次运行"), { target: { value: "2099-01-01T12:00" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "创建任务" }));
      await waitFor(() => expect(api.schedules.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        recurrence: "weekly", runImmediately: false, nextRunAt: new Date("2099-01-01T12:00").toISOString(),
      })));
      expect(api.schedules.runNow).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "新建定制任务" })).not.toBeInTheDocument());
    });

    it("retains the draft after create failure and does not retry creation after a refresh failure", async () => {
      const dialog = await openDialog();
      vi.mocked(api.schedules.create).mockRejectedValueOnce(new Error("队列写入失败"));
      fireEvent.change(within(dialog).getByLabelText("任务内容"), { target: { value: "保留任务内容" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "创建任务" }));
      expect(await within(dialog).findByRole("alert")).toHaveTextContent("队列写入失败");
      expect(within(dialog).getByLabelText("任务内容")).toHaveValue("保留任务内容");
      expect(api.schedules.create).toHaveBeenCalledOnce();
      vi.mocked(api.conversations.listSummaries).mockRejectedValueOnce(new Error("刷新失败"));
      vi.mocked(api.tasks.list).mockRejectedValueOnce(new Error("刷新失败"));
      vi.mocked(api.schedules.list).mockRejectedValueOnce(new Error("刷新失败"));
      fireEvent.click(within(dialog).getByRole("button", { name: "创建任务" }));
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "新建定制任务" })).not.toBeInTheDocument());
      expect(api.schedules.create).toHaveBeenCalledTimes(2);
      expect(api.schedules.runNow).not.toHaveBeenCalled();
    });
  });

  it("provides custom minimize, maximize, and close controls", async () => {
    const { unmount } = render(<App />);

    fireEvent.click(screen.getByLabelText("最小化窗口"));
    fireEvent.click(screen.getByLabelText("最大化窗口"));
    fireEvent.click(screen.getByLabelText("关闭窗口"));

    await waitFor(() => {
      expect(api.app.minimize).toHaveBeenCalledOnce();
      expect(api.app.toggleMaximize).toHaveBeenCalledOnce();
      expect(api.app.close).toHaveBeenCalledOnce();
    });
    act(() => maximizedChangedListener?.(true));
    expect(await screen.findByLabelText("还原窗口")).toBeInTheDocument();
    act(() => maximizedChangedListener?.(false));
    expect(screen.getByLabelText("最大化窗口")).toBeInTheDocument();

    unmount();
    expect(removeMaximizedChangedListener).toHaveBeenCalledOnce();
  });

  it("renders the core app shell in English", async () => {
    await changeUiLocale("en-US");
    try {
      render(<App />);

      expect(
        await screen.findByText("New conversation", {
          selector: ".new-chat span",
        }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("navigation", {
          name: "Main navigation",
        }),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Chat" })).toBeInTheDocument();
      expect(screen.queryByText("Desktop workspace")).not.toBeInTheDocument();
      expect(screen.queryByText("GOODBUDDY WORKSPACE")).not.toBeInTheDocument();
      expect(
        screen.getByRole("heading", {
          level: 1,
          name: "Conversation",
        }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("heading", {
          level: 2,
          name: "What would you like to accomplish today?",
        }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Current project" }),
      ).toHaveTextContent("Default project");
      expect(screen.getByLabelText("Project: Default project")).toHaveClass(
        "scope-badge",
      );
      expect(
        screen.getByText(
          /Hi, I’m GoodBuddy\. Ask a question or give me a task/u,
        ),
      ).toBeInTheDocument();
      expect(screen.getByLabelText("Message GoodBuddy")).toHaveAttribute(
        "placeholder",
        "Enter to send · Shift+Enter for a new line · Ctrl+V to paste\nCtrl+N for a new conversation · Ctrl+Shift+Space for quick access",
      );
      expect(screen.getByLabelText("Message GoodBuddy")).toHaveAttribute(
        "title",
        "Enter to send · Shift+Enter for a new line · Ctrl+V to paste\nCtrl+N for a new conversation · Ctrl+Shift+Space for quick access",
      );
    } finally {
      cleanup();
      await changeUiLocale("zh-CN");
    }
  });

  it("localizes untouched project labels but keeps settings and destructive values raw", async () => {
    const secondProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000102",
      name: "Second project",
      description: "Another workspace",
      rootPath: "C:\\Second",
      executionSpace: {
        kind: "local" as const,
        rootPath: "C:\\Second",
      },
    };
    vi.mocked(api.projects.list).mockResolvedValueOnce([
      project,
      secondProject,
    ]);
    vi.mocked(api.tasks.list).mockResolvedValueOnce([
      {
        id: "00000000-0000-4000-8000-000000000901",
        projectId,
        title: "Seed project task",
        instructions: "Verify the project label",
        origin: "schedule",
        status: "queued",
        createdAt: "2026-07-31T01:00:00.000Z",
      },
    ]);
    await changeUiLocale("en-US");
    try {
      render(<App />);

      const projectTrigger = await screen.findByRole("button", {
        name: "Current project",
      });
      expect(projectTrigger).toHaveTextContent("Default project");
      fireEvent.click(projectTrigger);
      expect(
        within(screen.getByRole("menu", { name: "Current project" })).getByText(
          "Default project",
          { selector: "b" },
        ),
      ).toBeInTheDocument();
      fireEvent.click(projectTrigger);

      fireEvent.click(screen.getByLabelText("Toggle assistant workspace"));
      fireEvent.click(await screen.findByRole("tab", { name: "Task center" }));
      const assistantSidebar = screen.getByLabelText("Assistant workspace");
      expect(
        within(assistantSidebar).getByText("Project: Default project"),
      ).toBeInTheDocument();
      const taskIndexHeading = within(assistantSidebar).getByRole("heading", {
        name: /Project tasks/,
      });
      const newTaskButton = within(assistantSidebar).getByRole("button", {
        name: "New task",
      });
      expect(taskIndexHeading.parentElement).toContainElement(newTaskButton);
      fireEvent.click(newTaskButton);
      const taskDialog = screen.getByRole("dialog", {
        name: "New custom task",
      });
      expect(
        within(taskDialog).getByText("Default project"),
      ).toBeInTheDocument();
      expect(
        within(taskDialog).getByLabelText("Conversation"),
      ).toHaveValue("current");
      fireEvent.click(
        within(taskDialog).getByRole("button", {
          name: "Close new custom task",
        }),
      );
      fireEvent.click(screen.getByLabelText("Toggle assistant workspace"));

      fireEvent.click(projectTrigger);
      fireEvent.click(screen.getByRole("menuitem", {
        name: "Manage project Default project",
      }));
      const settingsDialog = screen.getByRole("dialog", {
        name: "Project settings",
      });
      expect(within(settingsDialog).getByLabelText("Name")).toHaveValue(
        builtInDefaultProjectSeedName,
      );
      expect(within(settingsDialog).getByLabelText("Description")).toHaveValue(
        builtInDefaultProjectSeedDescription,
      );

      fireEvent.click(
        within(settingsDialog).getByRole("button", {
          name: "Delete project",
        }),
      );
      const confirmation = within(settingsDialog).getByLabelText(
        `Enter “${builtInDefaultProjectSeedName}” to confirm deletion`,
      );
      const deleteButton = within(settingsDialog).getByRole("button", {
        name: "Permanently delete project",
      });
      fireEvent.change(confirmation, {
        target: { value: "Default project" },
      });
      expect(deleteButton).toBeDisabled();
      fireEvent.change(confirmation, {
        target: { value: builtInDefaultProjectSeedName },
      });
      expect(deleteButton).toBeEnabled();
      fireEvent.click(
        within(settingsDialog).getByRole("button", {
          name: "Cancel deletion",
        }),
      );
      fireEvent.click(
        within(settingsDialog).getByRole("button", {
          name: "Save project",
        }),
      );

      await waitFor(() =>
        expect(api.projects.update).toHaveBeenCalledWith(
          projectId,
          expect.objectContaining({
            name: builtInDefaultProjectSeedName,
            description: builtInDefaultProjectSeedDescription,
          }),
        ),
      );
      expect(
        screen.getByRole("button", { name: "Current project" }),
      ).toHaveTextContent("Default project");
      expect(api.projects.delete).not.toHaveBeenCalled();
    } finally {
      cleanup();
      await changeUiLocale("zh-CN");
    }
  });

  it("renders localized workspace branding in Chinese", async () => {
    render(<App />);

    await screen.findByRole("heading", {
      name: "今天想一起完成什么？",
    });
    expect(document.querySelector(".runtime-status")).not.toBeInTheDocument();
    expect(document.getElementById("topbar-runtime-detail")).toBeNull();
    expect(
      screen.getByText(
        /你好，我是 GoodBuddy。可以直接提问或交给我任务/u,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("智能工作台")).toBeInTheDocument();
    expect(screen.queryByText("GOODBUDDY 工作台")).not.toBeInTheDocument();
    expect(
      document.querySelector(".composer__runtime-toolbar"),
    ).not.toBeInTheDocument();
  });

  it("notifies when automatic Runtime status checks fail", async () => {
    vi.mocked(api.conversations.list).mockResolvedValue([{
      id: "00000000-0000-4000-8000-000000000951",
      projectId,
      title: "Runtime check",
      updatedAt: Date.now(),
      messages: [],
      runtimeSelection: { provider: "opencode" },
    }]);
    vi.mocked(api.agent.getStatus).mockImplementation(async (selection) => {
      if (selection) throw new Error("Runtime status check failed");
      return { id: "model", label: "sonnet-5", available: true, supportsToolExecution: true, detail: "Ready" };
    });
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Runtime status check failed");
    const sendButton = screen.getByRole("button", { name: "发送" });
    expect(sendButton).toBeDisabled();
    expect(sendButton).toHaveAccessibleDescription("Runtime status check failed");
  });

  it("loads customized branding into the primary sidebar", async () => {
    expect(
      saveBrandingPreferences({
        name: "研发伙伴",
        subtitleZhCN: "团队工作台",
        subtitleEnUS: "Team Workspace",
        logoDataUrl: "data:image/png;base64,iVBORw0KGgo=",
      }),
    ).toBe(true);

    render(<App />);

    await screen.findByRole("heading", {
      name: "今天想一起完成什么？",
    });
    const brand = document.querySelector(".brand");
    expect(brand).not.toBeNull();
    expect(
      within(brand as HTMLElement).getByText("研发伙伴"),
    ).toBeInTheDocument();
    expect(
      within(brand as HTMLElement).getByText("团队工作台"),
    ).toBeInTheDocument();
    expect(brand?.querySelector("img")).toHaveAttribute(
      "src",
      "data:image/png;base64,iVBORw0KGgo=",
    );
  });

  it("renders the unified user and Scheduled Task queue above the Composer", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000951";
    vi.mocked(api.conversations.list).mockResolvedValue([
      {
        id: conversationId,
        projectId,
        title: "排队对话",
        updatedAt: Date.now(),
        messages: [],
      },
    ]);
    vi.mocked(api.conversationQueue.list).mockResolvedValue([
      {
        id: "00000000-0000-4000-8000-000000000952",
        conversationId,
        source: "schedule",
        label: "每日汇总",
        createdAt: "2026-08-20T09:00:00.000Z",
      },
      {
        id: "00000000-0000-4000-8000-000000000953",
        conversationId,
        source: "user",
        label: "补充说明",
        createdAt: "2026-08-20T09:01:00.000Z",
      },
    ]);

    render(<App />);

    const queue = await screen.findByRole("region", {
      name: "对话待发送队列",
    });
    expect(queue.parentElement).toHaveClass("composer-wrap");
    expect(queue.closest(".composer")).toBeNull();
    expect(queue.nextElementSibling).toHaveClass("composer");
    expect(within(queue).queryByText("待发送（2）")).not.toBeInTheDocument();
    expect(within(queue).getByText("每日汇总")).toBeInTheDocument();
    expect(within(queue).getByText("补充说明")).toBeInTheDocument();
    fireEvent.click(
      within(queue).getByRole("button", {
        name: "立即运行“每日汇总”",
      }),
    );
    await waitFor(() =>
      expect(api.conversationQueue.interruptAndRun).toHaveBeenCalledWith(
        "00000000-0000-4000-8000-000000000952",
      ),
    );
    fireEvent.click(
      within(queue).getByRole("button", {
        name: "从待发送队列删除“补充说明”",
      }),
    );
    await waitFor(() =>
      expect(api.conversationQueue.remove).toHaveBeenCalledWith(
        "00000000-0000-4000-8000-000000000953",
      ),
    );
  });

  it.each(["empty", "existing", "edited", "cleared"] as const)(
    "merges restored queued text into the latest %s draft",
    async (draftState) => {
      const conversationId = "00000000-0000-4000-8000-000000000951";
      const itemId = "00000000-0000-4000-8000-000000000953";
      vi.mocked(api.conversations.list).mockResolvedValue([{
        id: conversationId, projectId, title: "恢复草稿", updatedAt: Date.now(), messages: [],
      }]);
      vi.mocked(api.conversationQueue.list).mockResolvedValue([{
        id: itemId, conversationId, source: "user", label: "待恢复输入",
        createdAt: "2026-09-19T00:00:00.000Z",
      }]);
      const response = deferred<Awaited<ReturnType<DesktopApi["conversationQueue"]["restoreToDraft"]>>>();
      vi.mocked(api.conversationQueue.restoreToDraft).mockReset().mockReturnValue(response.promise);
      render(<App />);
      const restore = await screen.findByRole("button", { name: "恢复到草稿：待恢复输入" });
      const input = screen.getByLabelText("向 GoodBuddy 提问");
      const original = draftState === "empty" ? "" : "Original draft";
      fireEvent.change(input, { target: { value: original } });
      fireEvent.click(restore);
      await waitFor(() => expect(api.conversationQueue.restoreToDraft).toHaveBeenCalledWith(itemId, ""));
      expect(input).not.toBeDisabled();
      const latest = draftState === "edited" ? "Edited while restoring"
        : draftState === "cleared" ? "" : original;
      fireEvent.change(input, { target: { value: latest } });
      await act(async () => response.resolve({
        conversationId, prompt: "Queued prompt", attachments: [],
      }));
      await waitFor(() => expect(input).toHaveValue([latest, "Queued prompt"].filter(Boolean).join("\n\n")));
    },
  );

  it("preserves draft text when queued restoration fails", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000951";
    vi.mocked(api.conversations.list).mockResolvedValue([{
      id: conversationId, projectId, title: "恢复失败", updatedAt: Date.now(), messages: [],
    }]);
    vi.mocked(api.conversationQueue.list).mockResolvedValue([{
      id: "00000000-0000-4000-8000-000000000953", conversationId,
      source: "user", label: "不可恢复输入", createdAt: "2026-09-19T00:00:00.000Z",
    }]);
    const response = deferred<Awaited<ReturnType<DesktopApi["conversationQueue"]["restoreToDraft"]>>>();
    vi.mocked(api.conversationQueue.restoreToDraft).mockReset().mockReturnValue(response.promise);
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "恢复到草稿：不可恢复输入" }));
    await waitFor(() => expect(api.conversationQueue.restoreToDraft).toHaveBeenCalled());
    const input = screen.getByLabelText("向 GoodBuddy 提问");
    fireEvent.change(input, { target: { value: "Retained draft" } });
    await act(async () => response.reject(new Error("Restore failed")));
    expect(input).toHaveValue("Retained draft");
    expect(await screen.findByText("Restore failed")).toBeInTheDocument();
  });

  it("keeps queued restoration attached to its original conversation after switching", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000951";
    const otherId = "00000000-0000-4000-8000-000000000954";
    const item = {
      id: "00000000-0000-4000-8000-000000000953", conversationId,
      source: "user" as const, label: "原会话输入", createdAt: "2026-09-19T00:00:00.000Z",
    };
    vi.mocked(api.conversations.list).mockResolvedValue([
      { id: conversationId, projectId, title: "Original draft conversation", updatedAt: 200, messages: [] },
      { id: otherId, projectId, title: "Other draft conversation", updatedAt: 100, messages: [] },
    ]);
    vi.mocked(api.conversationQueue.list).mockImplementation(async id => !id || id === conversationId ? [item] : []);
    const response = deferred<Awaited<ReturnType<DesktopApi["conversationQueue"]["restoreToDraft"]>>>();
    vi.mocked(api.conversationQueue.restoreToDraft).mockReset().mockReturnValue(response.promise);
    render(<App />);
    const restore = await screen.findByRole("button", { name: "恢复到草稿：原会话输入" });
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), { target: { value: "Original draft" } });
    fireEvent.click(restore);
    await waitFor(() => expect(api.conversationQueue.restoreToDraft).toHaveBeenCalled());
    fireEvent.click(screen.getByText("Other draft conversation").closest("button")!);
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), { target: { value: "Other draft" } });
    await act(async () => response.resolve({ conversationId, prompt: "Queued prompt", attachments: [] }));
    expect(screen.getByLabelText("向 GoodBuddy 提问")).toHaveValue("Other draft");
    fireEvent.click(screen.getByText("Original draft conversation").closest("button")!);
    await waitFor(() => expect(screen.getByLabelText("向 GoodBuddy 提问")).toHaveValue("Original draft\n\nQueued prompt"));
  });

  it("preserves scoped queue updates that arrive during another refresh", async () => {
    const firstConversationId = "00000000-0000-4000-8000-000000000954";
    const secondConversationId = "00000000-0000-4000-8000-000000000955";
    vi.mocked(api.conversations.list).mockResolvedValue([
      {
        id: firstConversationId,
        projectId,
        title: "第一条排队对话",
        updatedAt: Date.now(),
        messages: [],
      },
      {
        id: secondConversationId,
        projectId,
        title: "第二条排队对话",
        updatedAt: Date.now() - 1,
        messages: [],
      },
    ]);
    const firstRefresh =
      deferred<Awaited<ReturnType<DesktopApi["conversationQueue"]["list"]>>>();
    vi.mocked(api.conversationQueue.list).mockImplementation(
      async (conversationId) => {
        if (conversationId === firstConversationId) {
          return firstRefresh.promise;
        }
        return [];
      },
    );

    render(<App />);
    await waitFor(() => expect(conversationQueueChangeListener).toBeDefined());
    act(() => {
      conversationQueueChangeListener?.(firstConversationId);
    });
    await waitFor(() =>
      expect(api.conversationQueue.list).toHaveBeenCalledWith(
        firstConversationId,
      ),
    );
    await act(async () => {
      conversationQueueChangeListener?.(secondConversationId);
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });
    act(() => {
      firstRefresh.resolve([
        {
          id: "00000000-0000-4000-8000-000000000956",
          conversationId: firstConversationId,
          source: "user",
          label: "不能被后续刷新丢弃",
          createdAt: "2026-08-20T09:03:00.000Z",
        },
      ]);
    });

    expect(await screen.findByText("不能被后续刷新丢弃")).toBeInTheDocument();
    await waitFor(() =>
      expect(api.conversationQueue.list).toHaveBeenCalledWith(
        secondConversationId,
      ),
    );
  });

  it("discovers product Tasks through their Conversation without exposing Runs", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000821";
    const taskId = "00000000-0000-4000-8000-000000000822";
    const scheduleId = "00000000-0000-4000-8000-000000000823";
    const conversation: ConversationSnapshot = {
      id: conversationId,
      projectId,
      title: "产品发布讨论",
      updatedAt: Date.now(),
      messages: [],
    };
    const task: AssistantTask = {
      id: taskId,
      projectId,
      conversationId,
      scheduleId,
      title: "每周发布总结",
      instructions: "总结本周发布进度",
      origin: "schedule",
      status: "idle",
      createdAt: "2026-08-19T00:00:00.000Z",
    };
    const schedule: AssistantSchedule = {
      id: scheduleId,
      projectId,
      taskId,
      conversationId,
      title: task.title,
      prompt: task.instructions,
      recurrence: "weekly",
      nextRunAt: "2026-08-21T09:00:00.000Z",
      enabled: true,
      createdAt: task.createdAt,
      updatedAt: task.createdAt,
    };
    vi.mocked(api.conversations.list).mockResolvedValue([conversation]);
    vi.mocked(api.tasks.list).mockResolvedValue([task]);
    vi.mocked(api.schedules.list).mockResolvedValue([schedule]);

    render(<App />);

    const toggle = await screen.findByLabelText(
      "展开或折叠“产品发布讨论”中的 1 个任务",
    );
    const conversationButton =
      toggle.parentElement?.querySelector(".conversation-item");
    expect(toggle.nextElementSibling).toBe(conversationButton);
    expect(
      conversationButton?.querySelector(".conversation-item__title"),
    ).toHaveAttribute("title", "产品发布讨论");
    expect(screen.queryByText("任务 1")).not.toBeInTheDocument();
    fireEvent.click(toggle);
    const taskTitle = await screen.findByText("每周发布总结", {
      selector: ".conversation-task-child__title",
    });
    const taskChild = taskTitle.closest("button");
    expect(taskChild).not.toBeNull();
    expect(taskChild?.querySelector(".task-status-dot")).toHaveClass(
      "task-status-dot--idle",
    );
    expect(
      taskChild?.querySelector(".lucide-clock-fading"),
    ).not.toBeInTheDocument();
    expect(
      taskChild?.querySelector(".conversation-task-child__meta"),
    ).toHaveTextContent("每周 · 空闲");
    expect(screen.queryByText("Run")).not.toBeInTheDocument();
    fireEvent.click(taskChild!);
    const taskRegion = await screen.findByRole("region", {
      name: "当前会话的任务",
    });
    expect(within(taskRegion).queryByText(/^(Ask|Execute)$/u)).not.toBeInTheDocument();
  });

  it("refreshes scheduled Task state on queue-only events and guards manual runs through completion", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000821";
    const task: AssistantTask = {
      id: "00000000-0000-4000-8000-000000000822",
      projectId,
      conversationId,
      scheduleId: "00000000-0000-4000-8000-000000000823",
      title: "Scheduled lifecycle regression",
      instructions: "Check scheduled task lifecycle",
      origin: "schedule",
      status: "idle",
      createdAt: "2026-08-19T00:00:00.000Z",
    };
    const schedule: AssistantSchedule = {
      id: task.scheduleId!,
      projectId,
      taskId: task.id,
      conversationId,
      title: task.title,
      prompt: task.instructions,
      recurrence: "weekly",
      nextRunAt: "2026-08-21T09:00:00.000Z",
      enabled: true,
      createdAt: task.createdAt,
      updatedAt: task.createdAt,
    };
    vi.mocked(api.conversations.list).mockResolvedValue([
      {
        id: conversationId,
        projectId,
        title: "Scheduled lifecycle conversation",
        updatedAt: Date.now(),
        messages: [],
      },
    ]);
    vi.mocked(api.tasks.list).mockResolvedValue([task]);
    vi.mocked(api.schedules.list).mockResolvedValue([schedule]);

    render(<App />);

    fireEvent.click(
      await screen.findByLabelText(
        "展开或折叠“Scheduled lifecycle conversation”中的 1 个任务",
      ),
    );
    fireEvent.click(
      (await screen.findByText(task.title, {
        selector: ".conversation-task-child__title",
      })).closest("button")!,
    );
    const taskRegion = await screen.findByRole("region", {
      name: "当前会话的任务",
    });
    const runNow = within(taskRegion).getByRole("button", { name: "立即运行" });
    expect(runNow).toBeEnabled();

    const runRequest = deferred<
      Awaited<ReturnType<DesktopApi["schedules"]["runNow"]>>
    >();
    const taskRefresh = deferred<AssistantTask[]>();
    vi.mocked(api.schedules.runNow).mockReturnValueOnce(runRequest.promise);
    vi.mocked(api.tasks.list).mockReturnValueOnce(taskRefresh.promise);
    vi.mocked(api.tasks.list).mockClear();
    fireEvent.click(runNow);
    expect(runNow).toBeDisabled();
    expect(api.schedules.runNow).toHaveBeenCalledWith(schedule.id);
    expect(api.tasks.list).not.toHaveBeenCalled();

    await act(async () => {
      runRequest.resolve(undefined);
    });
    expect(api.tasks.list).toHaveBeenCalledOnce();
    expect(within(taskRegion).getAllByText("空闲").length).toBeGreaterThan(0);
    expect(runNow).toBeDisabled();

    await act(async () => {
      taskRefresh.resolve([{ ...task, status: "queued" }]);
    });
    expect(taskRegion.querySelector(".task-status-dot")).toHaveClass(
      "task-status-dot--queued",
    );
    expect(runNow).toBeDisabled();

    for (const [status, label] of [
      ["running", "运行中"],
      ["waiting_approval", "等待审批"],
      ["completed", "已完成"],
    ] as const) {
      vi.mocked(api.tasks.list).mockResolvedValue([{ ...task, status }]);
      vi.mocked(api.schedules.list).mockClear();
      act(() => {
        conversationQueueChangeListener?.(conversationId);
      });
      expect((await within(taskRegion).findAllByText(label)).length).toBeGreaterThan(0);
      expect(api.schedules.list).toHaveBeenCalled();
      if (status === "completed") {
        expect(runNow).toBeEnabled();
      } else {
        expect(runNow).toBeDisabled();
        fireEvent.click(runNow);
      }
    }
    expect(api.schedules.runNow).toHaveBeenCalledOnce();
  });

  it("keeps completed Conversation Task metadata compact and accessible", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000824";
    const scheduleId = "00000000-0000-4000-8000-000000000828";
    const conversation: ConversationSnapshot = {
      id: conversationId,
      projectId,
      title: "任务状态会话",
      updatedAt: Date.now(),
      messages: [],
    };
    const tasks: AssistantTask[] = [
      {
        id: "00000000-0000-4000-8000-000000000825",
        projectId,
        conversationId,
        scheduleId,
        title: "归档任务",
        instructions: "检查完成状态",
        origin: "schedule",
        status: "completed",
        createdAt: "2026-08-19T03:00:00.000Z",
      },
      {
        id: "00000000-0000-4000-8000-000000000826",
        projectId,
        conversationId,
        title: "运行中任务",
        instructions: "检查运行状态",
        origin: "schedule",
        status: "running",
        createdAt: "2026-08-19T02:00:00.000Z",
      },
      {
        id: "00000000-0000-4000-8000-000000000827",
        projectId,
        conversationId,
        title: "失败任务",
        instructions: "检查失败状态",
        origin: "schedule",
        status: "failed",
        createdAt: "2026-08-19T01:00:00.000Z",
      },
    ];
    const schedule: AssistantSchedule = {
      id: scheduleId,
      projectId,
      taskId: tasks[0]!.id,
      conversationId,
      title: tasks[0]!.title,
      prompt: tasks[0]!.instructions,
      recurrence: "once",
      nextRunAt: "2026-08-19T03:00:00.000Z",
      enabled: false,
      createdAt: tasks[0]!.createdAt,
      updatedAt: tasks[0]!.createdAt,
    };
    vi.mocked(api.conversations.list).mockResolvedValue([conversation]);
    vi.mocked(api.tasks.list).mockResolvedValue(tasks);
    vi.mocked(api.schedules.list).mockResolvedValue([schedule]);

    render(<App />);

    fireEvent.click(
      await screen.findByLabelText("展开或折叠“任务状态会话”中的 3 个任务"),
    );
    const completedTitle = await screen.findByText("归档任务", {
      selector: ".conversation-task-child__title",
    });
    const completedTask = completedTitle.closest("button");
    const completedStatus = completedTask?.querySelector(
      ".conversation-task-child__completed-status",
    );
    expect(completedStatus).toHaveClass(
      "task-status-dot",
      "task-status-dot--completed",
    );
    expect(completedStatus).toHaveAttribute("title", "已完成");
    expect(completedStatus?.querySelector(".lucide-check")).toBeInTheDocument();
    expect(completedTask?.firstElementChild).toBe(completedTitle);
    expect(completedTask?.lastElementChild).toBe(completedStatus);
    expect(completedTask).toHaveAccessibleName(/已完成/u);
    expect(
      completedTask?.querySelector(".conversation-task-child__meta"),
    ).toHaveTextContent("仅一次");
    expect(
      completedTask?.querySelector(".conversation-task-child__meta"),
    ).not.toHaveTextContent("已完成");

    for (const [title, status, label] of [
      ["运行中任务", "running", "运行中"],
      ["失败任务", "failed", "失败"],
    ] as const) {
      const taskTitle = await screen.findByText(title, {
        selector: ".conversation-task-child__title",
      });
      const taskChild = taskTitle.closest("button");
      expect(taskChild?.querySelector(".task-status-dot")).toHaveClass(
        `task-status-dot--${status}`,
      );
      expect(taskChild?.firstElementChild).toBe(taskTitle);
      expect(taskChild?.lastElementChild).toBe(
        taskChild?.querySelector(".task-status-dot"),
      );
      expect(
        taskChild?.querySelector(".conversation-task-child__meta"),
      ).toHaveTextContent(label);
    }
    expect(
      document.querySelector(".conversation-task-child__icon"),
    ).not.toBeInTheDocument();
  });

  it("preserves a scheduled approval arriving after an unopened summary refresh began", async () => {
    const taskId = crypto.randomUUID();
    const target = {
      id: crypto.randomUUID(), projectId, title: "Unopened scheduled history", updatedAt: 1,
      messages: [{ id: crypto.randomUUID(), role: "user" as const, state: "complete" as const,
        content: "Retained scheduled history", createdAt: 1 }],
    };
    const snapshots = [
      { id: crypto.randomUUID(), projectId, title: "Opened history", updatedAt: 2, messages: [] },
      { ...target, messages: [], messageSummary: { count: 1, firstRole: "user" as const } },
    ];
    vi.mocked(api.conversations.listSummaries).mockResolvedValueOnce(snapshots);
    let finishRefresh: ((value: typeof snapshots) => void) | undefined;
    vi.mocked(api.conversations.listSummaries).mockImplementationOnce(() => new Promise(resolve => { finishRefresh = resolve; }));
    vi.mocked(api.conversations.get).mockResolvedValue(target);
    vi.mocked(api.tasks.list).mockResolvedValue([{
      id: taskId, projectId, conversationId: target.id, origin: "schedule", status: "running",
      title: "Scheduled approval", instructions: "Ask before writing", createdAt: "2026-09-15T00:00:00Z",
    }]);
    const { container } = render(<App />);
    await screen.findAllByText("Opened history");
    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(finishRefresh).toBeDefined());
    act(() => {
      agentListener?.({
        requestId: taskId, type: "approval", approvalId: crypto.randomUUID(),
        title: "Keep this approval", description: "A scheduled write", toolName: "write_file",
        argumentSummary: "test.txt", allowPermanent: false,
      });
    });
    await act(async () => { finishRefresh!(snapshots); });
    expect(screen.getByRole("button", { name: "当前项目" })).toHaveTextContent("1 个待处理");
    fireEvent.click(within(container.querySelector<HTMLElement>(".conversation-list")!).getByText(target.title));
    expect(await screen.findByText("Retained scheduled history")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "仅此次" })).not.toBeInTheDocument();
  });

  it("routes scheduled Task approvals to the associated Conversation", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000831";
    const taskId = "00000000-0000-4000-8000-000000000832";
    vi.mocked(api.conversations.list).mockResolvedValue([
      {
        id: conversationId,
        projectId,
        title: "发布审批会话",
        updatedAt: Date.now(),
        messages: [],
      },
    ]);
    vi.mocked(api.tasks.list).mockResolvedValue([
      {
        id: taskId,
        projectId,
        conversationId,
        scheduleId: "00000000-0000-4000-8000-000000000833",
        title: "发布任务",
        instructions: "更新发布文件",
        origin: "schedule",
        status: "running",
        createdAt: "2026-08-19T00:00:00.000Z",
      },
    ]);
    render(<App />);
    await screen.findAllByText("发布审批会话");
    await waitFor(() => expect(api.tasks.list).toHaveBeenCalled());

    act(() => {
      agentListener?.({
        requestId: taskId,
        type: "approval",
        approvalId: "00000000-0000-4000-8000-000000000834",
        title: "请求写入工作区",
        description: "更新发布文件",
        toolName: "write_file",
        argumentSummary: "release.md",
        allowPermanent: false,
      });
    });

    expect(await screen.findAllByText("请求写入工作区")).not.toHaveLength(0);
    expect(screen.queryByRole("button", { name: "仅此次" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("任务结果：发布任务")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "当前项目" })).toHaveTextContent("1 个待处理");
    fireEvent.click(screen.getByRole("button", { name: "切换助手工作栏" }));
    fireEvent.click(screen.getByRole("tab", { name: /任务中心/u }));
    fireEvent.click(screen.getByRole("button", { name: /项目任务/u }));
    const taskRow = screen.getByRole("button", { name: /发布任务发布审批会话/u }).closest("article")!;
    expect(within(taskRow).getByLabelText("等待审批: write_file")).toBeVisible();
    expect(screen.queryByRole("heading", { name: "等待审批" })).not.toBeInTheDocument();
    expect(within(taskRow).queryByRole("button", { name: "仅此次允许" })).not.toBeInTheDocument();
    expect(within(taskRow).queryByRole("button", { name: "拒绝" })).not.toBeInTheDocument();
  });

  it("idle-preloads only the small Heartbeat route at startup", async () => {
    const previousLoads = { ...routeModuleLoads };
    render(<App />);

    expect(window.requestIdleCallback).toHaveBeenCalledWith(
      expect.any(Function),
      { timeout: 2000 },
    );
    const idleCallback = vi.mocked(window.requestIdleCallback).mock
      .calls[0]?.[0];
    await act(async () => {
      idleCallback?.({
        didTimeout: false,
        timeRemaining: () => 50,
      });
    });
    await waitFor(() => expect(routeModuleLoads.heartbeat).toBe(1));
    expect(routeModuleLoads).toMatchObject({
      activity: previousLoads.activity,
      knowledge: previousLoads.knowledge,
      magicNotes: previousLoads.magicNotes,
      settings: previousLoads.settings,
    });
  });

  it("saves branding from Appearance and updates the sidebar immediately", async () => {
    render(<App />);

    fireEvent.click(
      await screen.findByRole("button", {
        name: /^设置$/u,
      }),
    );
    await screen.findByRole("heading", { name: "设置中心" }, { timeout: 3000 });
    fireEvent.click(screen.getByRole("tab", { name: "外观" }));
    fireEvent.change(screen.getByLabelText("品牌名称"), {
      target: { value: "研发伙伴" },
    });
    fireEvent.change(screen.getByLabelText("中文副标题"), {
      target: { value: "团队工作台" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存品牌设置" }));

    expect(await screen.findByText("品牌设置已保存")).toBeInTheDocument();
    const brand = document.querySelector(".brand");
    expect(brand).not.toBeNull();
    expect(
      within(brand as HTMLElement).getByText("研发伙伴"),
    ).toBeInTheDocument();
    expect(
      within(brand as HTMLElement).getByText("团队工作台"),
    ).toBeInTheDocument();
    expect(loadBrandingPreferences()).toMatchObject({
      name: "研发伙伴",
      subtitleZhCN: "团队工作台",
    });
  });

  it("preloads a heavy route once across repeated pointer and focus intent", async () => {
    render(<App />);
    const activity = await screen.findByRole("button", {
      name: "运行记录",
    });

    fireEvent.pointerEnter(activity);
    fireEvent.focus(activity);
    fireEvent.pointerEnter(activity);

    await waitFor(() => expect(routeModuleLoads.activity).toBe(1));
  });

  it("waits for project bootstrap before project-scoped startup loads", async () => {
    const projects = deferred<(typeof project)[]>();
    vi.mocked(api.projects.list).mockImplementationOnce(() => projects.promise);

    render(<App />);

    expect(api.projects.list).toHaveBeenCalledOnce();
    expect(api.memory.list).not.toHaveBeenCalled();
    expect(api.schedules.list).not.toHaveBeenCalled();
    expect(api.heartbeats.list).not.toHaveBeenCalled();

    await act(async () => projects.resolve([project]));

    await waitFor(() => {
      expect(api.memory.list).toHaveBeenCalledTimes(2);
      expect(api.memory.list).toHaveBeenCalledWith(projectId);
      expect(api.memory.list).toHaveBeenCalledWith();
      expect(api.schedules.list).toHaveBeenCalledOnce();
      expect(api.schedules.list).toHaveBeenCalledWith();
      expect(api.heartbeats.list).toHaveBeenCalledOnce();
    });
  });

  it("shows an accessible fallback while a lazy route loads", async () => {
    lazyRouteMocks.suspendKnowledgeRoute();
    try {
      render(<App />);

      fireEvent.click(await screen.findByRole("button", { name: "知识库" }));

      const loading = screen.getByRole("status", {
        name: "正在加载页面…",
      });
      expect(loading).toHaveAttribute("aria-live", "polite");
      expect(loading).toHaveAttribute("aria-busy", "true");
      await act(async () => lazyRouteMocks.releaseKnowledgeRoute());
      expect(
        await screen.findByRole(
          "heading",
          {
            level: 1,
            name: "知识库",
          },
          { timeout: 3000 },
        ),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("status", { name: "正在加载页面…" }),
      ).not.toBeInTheDocument();
    } finally {
      lazyRouteMocks.releaseKnowledgeRoute();
    }
  });

  it("keeps a recently visited workspace page mounted", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "知识库" }));
    const heading = await screen.findByRole("heading", {
      level: 1,
      name: "知识库",
    });
    const route = heading.closest<HTMLElement>('[data-route="knowledge"]');
    expect(route).not.toHaveAttribute("hidden");

    fireEvent.click(screen.getByRole("button", { name: "对话" }));
    expect(heading).toBeInTheDocument();
    expect(route).toHaveAttribute("hidden");

    fireEvent.click(screen.getByRole("button", { name: "知识库" }));
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "知识库",
      }),
    ).toBe(heading);
    expect(route).not.toHaveAttribute("hidden");
  });

  it("opens conversation search, toggles the sidebar and opens settings from global shortcuts", async () => {
    render(<App />);
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    expect(await screen.findByLabelText("搜索对话")).toHaveFocus();
    fireEvent.keyDown(document, { key: "b", ctrlKey: true });
    expect(screen.getByRole("button", { name: "切换侧栏" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    fireEvent.keyDown(document, { key: ",", ctrlKey: true });
    expect(
      await screen.findByRole("heading", { name: "设置中心" }),
    ).toBeVisible();
  });

  it("runs in-app shortcuts while typing in the composer, but not during IME composition", async () => {
    render(<App />);
    const composer = await screen.findByLabelText("向 GoodBuddy 提问");
    fireEvent.change(composer, { target: { value: "草稿" } });
    fireEvent.keyDown(composer, { key: "b", ctrlKey: true, isComposing: true });
    expect(screen.getByRole("button", { name: "切换侧栏" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    fireEvent.keyDown(composer, { key: "b", ctrlKey: true });
    expect(screen.getByRole("button", { name: "切换侧栏" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(composer).toHaveValue("草稿");
    fireEvent.keyDown(composer, { key: "k", ctrlKey: true });
    expect(await screen.findByLabelText("搜索对话")).toHaveFocus();
  });

  it("uses customized in-app shortcuts from the main process", async () => {
    const getInfo = vi.mocked(api.app.getInfo);
    const original = getInfo.getMockImplementation();
    getInfo.mockImplementation(async () => ({
      name: "GoodBuddy",
      version: "0.0.0",
      platform: "win32",
      arch: "x64",
      shortcut: "Ctrl+Shift+Space",
      inAppShortcuts: { ...defaultInAppShortcutSettings, openSettings: "CommandOrControl+Shift+," },
    }));
    try {
      render(<App />);
      const composer = await screen.findByLabelText("向 GoodBuddy 提问");
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "设置" })).toHaveAttribute("title", expect.stringContaining("Ctrl+Shift+,")),
      );
      fireEvent.keyDown(composer, { key: ",", ctrlKey: true });
      expect(screen.queryByRole("heading", { name: "设置中心" })).not.toBeInTheDocument();
      fireEvent.keyDown(composer, { key: "<", code: "Comma", ctrlKey: true, shiftKey: true });
      expect(await screen.findByRole("heading", { name: "设置中心" })).toBeVisible();
    } finally {
      getInfo.mockImplementation(original!);
    }
  });

  it("shows the conversation column only on the chat page in the workbench layout", async () => {
    localStorage.setItem("goodbuddy.interface-layout", "workbench");
    try {
      const { container } = render(<App />);
      const sidebar = container.querySelector<HTMLElement>(".sidebar")!;
      const frame = container.querySelector<HTMLElement>(".app-frame")!;
      expect(sidebar).not.toHaveClass("sidebar--closed");
      expect(screen.getByRole("button", { name: "切换侧栏" })).toHaveAttribute("aria-expanded", "true");

      fireEvent.click(await screen.findByRole("button", { name: "知识库" }));
      await screen.findByRole("heading", { level: 1, name: "知识库" });
      expect(frame).toHaveAttribute("data-view", "knowledge");
      expect(sidebar).toHaveClass("sidebar--closed");
      expect(sidebar).toHaveAttribute("inert");
      expect(screen.queryByRole("button", { name: "切换侧栏" })).not.toBeInTheDocument();
      expect(container.querySelector(".primary-sidebar-resize-handle")).toBeNull();

      // The column was hidden, not closed: chat restores it with its state.
      fireEvent.click(screen.getByRole("button", { name: "对话" }));
      expect(frame).toHaveAttribute("data-view", "chat");
      expect(sidebar).not.toHaveClass("sidebar--closed");

      // A column the user closed on chat stays closed after visiting a page.
      fireEvent.click(screen.getByRole("button", { name: "切换侧栏" }));
      expect(sidebar).toHaveClass("sidebar--closed");
      fireEvent.click(screen.getByRole("button", { name: "知识库" }));
      fireEvent.click(screen.getByRole("button", { name: "对话" }));
      expect(sidebar).toHaveClass("sidebar--closed");
    } finally {
      localStorage.removeItem("goodbuddy.interface-layout");
    }
  });

  it("keeps the conversation column beside other pages in the classic layout", async () => {
    const { container } = render(<App />);
    const sidebar = container.querySelector<HTMLElement>(".sidebar")!;
    fireEvent.click(await screen.findByRole("button", { name: "知识库" }));
    await screen.findByRole("heading", { level: 1, name: "知识库" });
    expect(sidebar).not.toHaveClass("sidebar--closed");
    expect(screen.getByRole("button", { name: "切换侧栏" })).toBeInTheDocument();
  });

  it("isolates hidden Activity renders from composer and streaming updates", async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), { target: { value: "Activity render isolation" } });
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const requestId = run.mock.calls[0]![0].requestId;
    fireEvent.click(screen.getByRole("button", { name: "运行记录" }));
    const heading = await screen.findByRole("heading", { name: "运行记录" });
    fireEvent.click(screen.getByRole("tab", { name: "活动时间线" }));
    const node = document.querySelector<HTMLButtonElement>(".activity-track__node")!;
    fireEvent.click(node);
    const detail = screen.getByLabelText("选中的活动节点详情");
    fireEvent.click(screen.getByRole("button", { name: "对话" }));
    const route = heading.closest('[data-route="activity"]')!;
    expect(route).toHaveAttribute("hidden");
    activityRenderProbe.mockClear();
    for (const value of ["a", "ab", "abc"]) {
      fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), { target: { value } });
    }
    expect.soft(activityRenderProbe).toHaveBeenCalledTimes(0);
    activityRenderProbe.mockClear();
    for (const delta of ["Stream", " response", " updated"]) {
      act(() => agentListener?.({ requestId, type: "text", delta }));
      await screen.findByText(new RegExp(delta.trim(), "u"));
    }
    expect.soft(activityRenderProbe).toHaveBeenCalledTimes(0);
    activityRenderProbe.mockClear();
    act(() => agentListener?.({ requestId, type: "done" }));
    await waitFor(() => expect(screen.queryByLabelText("停止生成")).not.toBeInTheDocument());
    // The hidden page keeps its snapshot; it refreshes when shown again.
    expect.soft(activityRenderProbe).toHaveBeenCalledTimes(0);
    expect(route).toHaveAttribute("hidden");
    fireEvent.click(screen.getByRole("button", { name: "运行记录" }));
    expect(screen.getByRole("heading", { name: "运行记录" })).toBe(heading);
    expect(screen.getByRole("tab", { name: "活动时间线" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByLabelText("选中的活动节点详情")).toBe(detail);
    expect(node).toHaveAttribute("aria-pressed", "true");
    expect(document.querySelectorAll(".activity-track__node")).toHaveLength(2);
    fireEvent.click(within(detail).getByRole("button", { name: "打开所属对话" }));
    expect(route).toHaveAttribute("hidden");
    expect(screen.getByLabelText("向 GoodBuddy 提问")).toHaveValue("abc");
  });

  it("keeps Settings outside the workspace KeepAlive cache", async () => {
    let now = 2_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => ++now);
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: "知识库" }));
    await screen.findByRole("heading", { name: "知识库" });
    fireEvent.click(screen.getByRole("button", { name: "监督者" }));
    await screen.findByRole("heading", { name: "监督者" });
    fireEvent.click(screen.getByRole("button", { name: "运行记录" }));
    await screen.findByRole("heading", { name: "运行记录" });
    fireEvent.click(screen.getByRole("button", { name: "对话" }));
    fireEvent.click(screen.getByRole("button", { name: /^设置$/u }));
    await screen.findByRole("heading", { name: "设置中心" });

    expect(document.querySelectorAll(".workspace-route-cache")).toHaveLength(4);
    expect(
      document.querySelector('[data-route="knowledge"]'),
    ).toBeInTheDocument();
    expect(document.querySelector('[data-route="settings"]')).toBeNull();
  });

  it("keeps the chat workspace resident while other workspaces rotate", async () => {
    await api.updates!.updateSettings({ magicNotesEnabled: true });
    let now = 3_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => ++now);
    render(<App />);
    const composer = await screen.findByLabelText("向 GoodBuddy 提问");
    const chatRoute = composer.closest('[data-route="chat"]');
    expect(chatRoute).not.toBeNull();

    for (const label of ["魔法笔记", "知识库", "监督者", "运行记录"]) {
      fireEvent.click(await screen.findByRole("button", { name: label }));
      await screen.findByRole("heading", { name: label }, { timeout: 5_000 });
    }

    expect(document.querySelector('[data-route="chat"]')).toBe(chatRoute);
    expect(document.querySelector('[data-route="magic-notes"]')).toBeNull();
    expect(document.querySelectorAll(".workspace-route-cache")).toHaveLength(4);
  });

  it("preserves title, message, and project filtering with deferred search", async () => {
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: "00000000-0000-4000-8000-000000000411",
        projectId,
        title: "标题里的 Alpha",
        updatedAt: 1_775_000_000_003,
        messages: [
          {
            id: "00000000-0000-4000-8000-000000000412",
            role: "assistant",
            content: "普通正文",
            createdAt: 1_775_000_000_003,
            state: "complete",
          },
        ],
      },
      {
        id: "00000000-0000-4000-8000-000000000413",
        projectId,
        title: "正文命中的会话",
        updatedAt: 1_775_000_000_002,
        messages: [
          {
            id: "00000000-0000-4000-8000-000000000414",
            role: "user",
            content: "这里包含 Beta Needle",
            createdAt: 1_775_000_000_002,
            state: "complete",
          },
        ],
      },
      {
        id: "00000000-0000-4000-8000-000000000415",
        projectId: "00000000-0000-4000-8000-000000000999",
        title: "其他项目里的 Alpha",
        updatedAt: 1_775_000_000_001,
        messages: [
          {
            id: "00000000-0000-4000-8000-000000000416",
            role: "user",
            content: "Beta Needle",
            createdAt: 1_775_000_000_001,
            state: "complete",
          },
        ],
      },
    ]);
    const { container } = render(<App />);
    const trigger = await screen.findByRole("button", { name: "搜索对话" });
    expect(screen.queryByRole("textbox", { name: "搜索对话" })).not.toBeInTheDocument();
    const controls = trigger.closest(".sidebar-conversation-controls")!;
    const create = within(controls as HTMLElement).getByRole("button", { name: "新建对话" });
    expect(create).toHaveTextContent("新建对话");
    expect(create.querySelector(".lucide-message-square-plus")).not.toBeNull();
    fireEvent.click(trigger);
    let search = screen.getByRole("textbox", { name: "搜索对话" });
    expect(search).toHaveFocus();
    expect(create).toHaveAttribute("title", "新建对话");
    expect(create).toHaveTextContent(/^$/);
    expect(create.querySelector(".lucide-message-square-plus")).not.toBeNull();
    expect(search.closest(".sidebar-conversation-controls")).toBe(controls);
    expect(container.querySelector(".sidebar-conversations__header")).toBeNull();
    expect(search.closest(".sidebar-conversations")).toBeNull();
    expect(search.closest(".conversation-list")).toBeNull();
    expect(screen.getByRole("button", { name: "关闭并清除搜索" })).toBeInTheDocument();
    const conversationList =
      container.querySelector<HTMLElement>(".conversation-list");
    if (!conversationList) {
      throw new Error("Missing conversation list");
    }
    expect(
      await within(conversationList).findByText("标题里的 Alpha"),
    ).toBeInTheDocument();
    expect(
      within(conversationList).queryByText("其他项目里的 Alpha"),
    ).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "beta needle" } });
    expect(search).toHaveValue("beta needle");
    await waitFor(() => {
      expect(
        within(conversationList).getByText("正文命中的会话"),
      ).toBeInTheDocument();
      expect(
        within(conversationList).queryByText("标题里的 Alpha"),
      ).not.toBeInTheDocument();
    });

    fireEvent.change(search, { target: { value: "ALPHA" } });
    await waitFor(() => {
      expect(
        within(conversationList).getByText("标题里的 Alpha"),
      ).toBeInTheDocument();
      expect(
        within(conversationList).queryByText("正文命中的会话"),
      ).not.toBeInTheDocument();
      expect(
        within(conversationList).queryByText("其他项目里的 Alpha"),
      ).not.toBeInTheDocument();
    });

    fireEvent.blur(search);
    fireEvent.click(within(conversationList).getByText("标题里的 Alpha"));
    expect(search).toHaveValue("ALPHA");
    expect(search).toBeInTheDocument();

    const clearSearch = screen.getByRole("button", {
      name: "关闭并清除搜索",
    });
    clearSearch.focus();
    fireEvent.click(clearSearch);
    expect(search).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "搜索对话" })).toHaveFocus());
    expect(create).toHaveTextContent("新建对话");
    await waitFor(() => {
      expect(
        within(conversationList).getByText("标题里的 Alpha"),
      ).toBeInTheDocument();
      expect(
        within(conversationList).getByText("正文命中的会话"),
      ).toBeInTheDocument();
      expect(
        within(conversationList).queryByText("其他项目里的 Alpha"),
      ).not.toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "搜索对话" }));
    search = screen.getByRole("textbox", { name: "搜索对话" });
    expect(search).toHaveValue("");
    fireEvent.change(search, { target: { value: "   " } });
    fireEvent.keyDown(search, { key: "Escape" });
    await waitFor(() => expect(screen.getByRole("button", { name: "搜索对话" })).toHaveFocus());
    fireEvent.click(screen.getByRole("button", { name: "搜索对话" }));
    search = screen.getByRole("textbox", { name: "搜索对话" });
    expect(search).toHaveValue("");

    fireEvent.change(search, { target: { value: "missing topic" } });
    expect(
      await within(conversationList).findByText("没有匹配的对话"),
    ).toBeInTheDocument();
    expect(
      within(conversationList).getByText(
        "请修改搜索关键词，或清除搜索后查看全部会话。",
      ),
    ).toBeInTheDocument();
    fireEvent.click(
      within(conversationList).getByRole("button", {
        name: "清除搜索",
      }),
    );
    expect(search).toHaveValue("");
    expect(
      await within(conversationList).findByText("标题里的 Alpha"),
    ).toBeInTheDocument();
    fireEvent.click(create);
    await waitFor(() => expect(container.querySelector(".conversation-item--active")).toHaveTextContent("新对话"));
    expect(search).toBeInTheDocument();
  });

  it("keeps Settings open when the interface language changes", async () => {
    api.updates = {
      getSettings: vi.fn(async () => ({
        checkUpdatesOnStartup: false,
        desktopNotificationsEnabled: true,
        transparentFrostedEffectEnabled: false,
        chatMinimapEnabled: true,
        updateSource: "github" as const,
        modelDownloadSource: "modelscope" as const,
        localToolEnvironment: defaultLocalToolEnvironmentSettings,
       applicationNavigation: defaultTestApplicationNavigation, localInferenceEnabled: true, deviceSharingEnabled: false,
       heartbeatEnabled: true,
        conversationHtmlRenderingEnabled: true,
        remoteProjectsEnabled: false,
        magicNotesEnabled: false,
        magicNotesShowIncompleteTodoCount: true,
        magicNoteCommentMode: "immediate" as const,
        magicNoteCommentFormat: "combined" as const,
        magicNoteCanvasPageCount: 1,
      })),
      updateSettings: vi.fn(),
      check: vi.fn(),
      openReleasePage: vi.fn(),
      onResult: vi.fn(() => () => {}),
      onSettingsChanged: vi.fn(() => () => {}),
    };
    try {
      render(
        <UiLocaleProvider initialPreference="zh-CN">
          <App />
        </UiLocaleProvider>,
      );

      fireEvent.click(
        await screen.findByRole("button", {
          name: /^设置$/u,
        }),
      );
      await screen.findByRole(
        "heading",
        { name: "设置中心" },
        { timeout: 3000 },
      );
      fireEvent.click(screen.getByRole("tab", { name: "外观" }));
      const projectsList = vi.mocked(api.projects.list);
      const expertsList = vi.mocked(api.experts.list);
      const tasksList = vi.mocked(api.tasks.list);
      await waitFor(() => {
        expect(projectsList).toHaveBeenCalled();
        expect(expertsList).toHaveBeenCalled();
        expect(tasksList).toHaveBeenCalled();
      });
      const loadCounts = {
        projects: projectsList.mock.calls.length,
        experts: expertsList.mock.calls.length,
        tasks: tasksList.mock.calls.length,
      };
      fireEvent.click(
        screen.getByRole("radio", {
          name: /^English/u,
        }),
      );

      expect(
        await screen.findByRole("dialog", {
          name: "Settings",
        }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("heading", {
          level: 1,
          name: "Settings",
        }),
      ).toBeInTheDocument();
      expect(api.updates.getSettings).toHaveBeenCalledOnce();
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(projectsList).toHaveBeenCalledTimes(loadCounts.projects);
      expect(expertsList).toHaveBeenCalledTimes(loadCounts.experts);
      expect(tasksList).toHaveBeenCalledTimes(loadCounts.tasks);
    } finally {
      delete api.updates;
      cleanup();
      await changeUiLocale("zh-CN");
    }
  });

  it("checks for updates silently on startup and only reports a new version", async () => {
    const check = vi.fn(async () => ({
      updateAvailable: true,
      currentVersion: "0.8.4",
      latestVersion: "0.9.0",
      releaseUrl: "https://github.com/mesalogo/goodbuddy/releases/tag/v0.9.0",
      target: {
        platform: "windows" as const,
        arch: "x64" as const,
        formats: ["nsis", "portable"],
        files: [
          {
            name: "GoodBuddy-0.9.0-windows-x64-portable.zip",
            size: 1,
            sha256: "a".repeat(64),
          },
        ],
      },
    }));
    api.updates = {
      getSettings: vi.fn(async () => ({
        checkUpdatesOnStartup: true,
        desktopNotificationsEnabled: true,
        transparentFrostedEffectEnabled: false,
        chatMinimapEnabled: true,
        updateSource: "github" as const,
        modelDownloadSource: "modelscope" as const,
        localToolEnvironment: defaultLocalToolEnvironmentSettings,
       applicationNavigation: defaultTestApplicationNavigation, localInferenceEnabled: true, deviceSharingEnabled: false,
       heartbeatEnabled: true,
        conversationHtmlRenderingEnabled: true,
        remoteProjectsEnabled: false,
        magicNotesEnabled: true,
        magicNotesShowIncompleteTodoCount: true,
        magicNoteCommentMode: "immediate" as const,
        magicNoteCommentFormat: "combined" as const,
        magicNoteCanvasPageCount: 1,
      })),
      updateSettings: vi.fn(async () => ({
        checkUpdatesOnStartup: true,
        desktopNotificationsEnabled: true,
        transparentFrostedEffectEnabled: false,
        chatMinimapEnabled: true,
        updateSource: "github" as const,
        modelDownloadSource: "modelscope" as const,
        localToolEnvironment: defaultLocalToolEnvironmentSettings,
       applicationNavigation: defaultTestApplicationNavigation, localInferenceEnabled: true, deviceSharingEnabled: false,
       heartbeatEnabled: true,
        conversationHtmlRenderingEnabled: true,
        remoteProjectsEnabled: false,
        magicNotesEnabled: true,
        magicNotesShowIncompleteTodoCount: true,
        magicNoteCommentMode: "immediate" as const,
        magicNoteCommentFormat: "combined" as const,
        magicNoteCanvasPageCount: 1,
      })),
      check,
      openReleasePage: vi.fn(async () => {}),
      onResult: vi.fn(() => () => {}),
      onSettingsChanged: vi.fn(() => () => {}),
    };
    try {
      render(<App />);
      await waitFor(() => expect(check).toHaveBeenCalledOnce());
      expect(
        await screen.findByText("发现 GoodBuddy 0.9.0，可在“关于与更新”中查看"),
      ).toBeInTheDocument();
      expect(api.updates.onResult).not.toHaveBeenCalled();
    } finally {
      delete api.updates;
    }
  });

  it("shows and acknowledges pending release notes on startup", async () => {
    const acknowledge = vi.fn(async () => {});
    api.releaseNotes = {
      getPending: vi.fn(async () => ({
        currentVersion: "0.8.18",
        releases: [
          {
            version: "0.8.18",
            releasedAt: "2026-08-11",
            notes: {
              "zh-CN": {
                highlights: ["多 Runtime 工作流更加连贯"],
                features: ["新增版本更新说明"],
                fixes: ["修复重复显示"],
                notices: ["Ask 模式保持只读"],
              },
              "en-US": {
                highlights: ["Multi-Runtime workflows are more cohesive"],
                features: ["Added release notes"],
                fixes: ["Fixed repeated display"],
                notices: ["Ask remains read-only"],
              },
            },
          },
        ],
      })),
      acknowledge,
    };
    try {
      render(<App />);

      expect(
        await screen.findByRole("dialog", {
          name: "GoodBuddy 0.8.18 更新内容",
        }),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "开始使用" }));

      await waitFor(() => expect(acknowledge).toHaveBeenCalledWith("0.8.18"));
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );
    } finally {
      delete api.releaseNotes;
    }
  });

  it("keeps current-version checks quiet and reports startup check failures", async () => {
    const currentResult = {
      updateAvailable: false,
      currentVersion: "0.8.4",
      latestVersion: "0.8.4",
      releaseUrl: "https://github.com/mesalogo/goodbuddy/releases/tag/v0.8.4",
      target: {
        platform: "windows" as const,
        arch: "x64" as const,
        formats: ["nsis", "portable"],
        files: [],
      },
    };
    const check = vi
      .fn()
      .mockResolvedValueOnce(currentResult)
      .mockRejectedValueOnce(
        new Error(
          "Error invoking remote method 'application:update:check': TypeError: fetch failed",
        ),
      );
    api.updates = {
      getSettings: vi.fn(async () => ({
        checkUpdatesOnStartup: true,
        desktopNotificationsEnabled: true,
        transparentFrostedEffectEnabled: false,
        chatMinimapEnabled: true,
        updateSource: "github" as const,
        modelDownloadSource: "modelscope" as const,
        localToolEnvironment: defaultLocalToolEnvironmentSettings,
       applicationNavigation: defaultTestApplicationNavigation, localInferenceEnabled: true, deviceSharingEnabled: false,
       heartbeatEnabled: true,
        conversationHtmlRenderingEnabled: true,
        remoteProjectsEnabled: false,
        magicNotesEnabled: true,
        magicNotesShowIncompleteTodoCount: true,
        magicNoteCommentMode: "immediate" as const,
        magicNoteCommentFormat: "combined" as const,
        magicNoteCanvasPageCount: 1,
      })),
      updateSettings: vi.fn(async () => ({
        checkUpdatesOnStartup: true,
        desktopNotificationsEnabled: true,
        transparentFrostedEffectEnabled: false,
        chatMinimapEnabled: true,
        updateSource: "github" as const,
        modelDownloadSource: "modelscope" as const,
        localToolEnvironment: defaultLocalToolEnvironmentSettings,
       applicationNavigation: defaultTestApplicationNavigation, localInferenceEnabled: true, deviceSharingEnabled: false,
       heartbeatEnabled: true,
        conversationHtmlRenderingEnabled: true,
        remoteProjectsEnabled: false,
        magicNotesEnabled: true,
        magicNotesShowIncompleteTodoCount: true,
        magicNoteCommentMode: "immediate" as const,
        magicNoteCommentFormat: "combined" as const,
        magicNoteCanvasPageCount: 1,
      })),
      check,
      openReleasePage: vi.fn(async () => {}),
      onResult: vi.fn(() => () => {}),
      onSettingsChanged: vi.fn(() => () => {}),
    };
    try {
      const first = render(<App />);
      await waitFor(() => expect(check).toHaveBeenCalledTimes(1));
      expect(
        screen.queryByText(/发现 GoodBuddy|版本检查失败/u),
      ).not.toBeInTheDocument();

      first.unmount();
      render(<App />);
      await waitFor(() => expect(check).toHaveBeenCalledTimes(2));
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "启动更新检查失败（GitHub）：无法连接更新源，请检查网络或代理后重试",
      );
    } finally {
      delete api.updates;
    }
  });

  it("shows a recoverable recent-conversation load failure", async () => {
    vi.mocked(api.projects.list)
      .mockRejectedValueOnce(new Error("database busy"))
      .mockResolvedValueOnce([project]);

    render(<App />);

    const loadError = await screen.findByRole("alert");
    expect(loadError).toHaveTextContent("最近会话加载失败");
    expect(loadError).toHaveTextContent("database busy");
    fireEvent.click(
      within(loadError).getByRole("button", {
        name: "重新读取会话",
      }),
    );
    await waitFor(() => expect(api.projects.list).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.queryByText("最近会话加载失败")).not.toBeInTheDocument(),
    );
  });

  it("keeps rendering when an older preload has no browser bridge", async () => {
    Object.defineProperty(window, "goodbuddy", {
      configurable: true,
      value: {
        ...api,
        browser: undefined,
      },
    });

    render(<App />);

    expect(
      await screen.findByLabelText("向 GoodBuddy 提问"),
    ).toBeInTheDocument();
  });

  it("uses local transcription when Electron has no Web Speech API", async () => {
    Object.defineProperty(window, "SpeechRecognition", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(window, "webkitSpeechRecognition", {
      configurable: true,
      value: undefined,
    });

    render(<App />);
    fireEvent.click(await screen.findByLabelText("语音输入"));

    await waitFor(() =>
      expect(api.speech?.transcribe).toHaveBeenCalledWith(
        expect.objectContaining({
          sampleRate: 16_000,
          audio: expect.any(ArrayBuffer),
        }),
      ),
    );
    expect(await screen.findByDisplayValue("本地语音结果")).toBeInTheDocument();
    expect(screen.getByLabelText("向 GoodBuddy 提问")).toHaveAttribute(
      "placeholder", expect.stringContaining("Ctrl+Shift+Space 快捷唤起"),
    );
    expect(screen.queryByText(/CommandOrControl/)).not.toBeInTheDocument();
  });

  it("measures composer height once per input and resizes after sending", async () => {
    render(<App />);
    const input = await screen.findByLabelText("向 GoodBuddy 提问");
    const measureHeight = vi.fn((): number =>
      (input as HTMLTextAreaElement).value ? 300 : 0,
    );
    Object.defineProperty(input, "scrollHeight", {
      configurable: true,
      get: measureHeight,
    });

    fireEvent.input(input, { target: { value: "First line\nSecond line" } });
    expect(measureHeight).toHaveBeenCalledTimes(1);
    expect(input).toHaveStyle({ height: "220px" });

    // Appending at the maximum height cannot change the size.
    measureHeight.mockClear();
    fireEvent.input(input, { target: { value: "First line\nSecond line!" } });
    expect(measureHeight).not.toHaveBeenCalled();
    expect(input).toHaveStyle({ height: "220px" });

    // Deleting text may shrink the box, so it is measured again.
    measureHeight.mockImplementation(() => 100);
    fireEvent.input(input, { target: { value: "First" } });
    expect(measureHeight).toHaveBeenCalledTimes(1);
    expect(input).toHaveStyle({ height: "100px" });

    measureHeight.mockImplementation(() =>
      (input as HTMLTextAreaElement).value ? 300 : 0,
    );
    measureHeight.mockClear();
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(input).toHaveValue(""));
    expect(measureHeight).toHaveBeenCalledTimes(1);
    expect(input).toHaveStyle({ height: "72px" });
  });

  it("shows a red recording state until microphone capture stops", async () => {
    let resolveRecording!: (value: {
      audio: ArrayBuffer;
      sampleRate: 16_000;
    }) => void;
    const stop = vi.fn();
    speechRecognitionMocks.startPcmRecording.mockResolvedValueOnce({
      result: new Promise((resolve) => {
        resolveRecording = resolve;
      }),
      stop,
      cancel: vi.fn(),
    });

    render(<App />);
    const input = await screen.findByLabelText("向 GoodBuddy 提问");
    expect(input).toHaveAttribute("rows", "3");
    expect(input).toHaveStyle({ height: "72px" });

    fireEvent.click(screen.getByLabelText("语音输入"));
    const recordingButton = await screen.findByRole("button", {
      name: "停止录音",
    });
    expect(recordingButton).toHaveAttribute("data-state", "recording");
    expect(recordingButton).toHaveAttribute("aria-pressed", "true");
    expect(recordingButton).toHaveClass("composer__voice-button--recording");

    fireEvent.click(recordingButton);
    expect(stop).toHaveBeenCalledOnce();
    resolveRecording({
      audio: new Float32Array([0, 0.25, -0.25]).buffer,
      sampleRate: 16_000,
    });
    expect(await screen.findByDisplayValue("本地语音结果")).toBeInTheDocument();
  });

  it("clamps the conversation portal and supports keyboard and outside dismissal", async () => {
    render(<App />);
    const trigger = await screen.findByLabelText("更多会话操作 新对话");
    vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue({ right: 5000, bottom: 5000 } as DOMRect);
    fireEvent.click(trigger);
    const menu = screen.getByRole("menu");
    expect(menu.parentElement).toBe(document.body);
    expect(parseFloat(menu.style.left)).toBeLessThanOrEqual(window.innerWidth - 8);
    expect(parseFloat(menu.style.top)).toBeLessThanOrEqual(window.innerHeight - 8);
    expect(within(menu).getByRole("menuitem", { name: "置顶会话" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(within(menu).getByRole("menuitem", { name: "删除对话 新对话" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(within(menu).getByRole("menuitem", { name: "添加到视图面板" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
    fireEvent.click(trigger);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    fireEvent.click(trigger);
    act(() => screen.getByLabelText("向 GoodBuddy 提问").focus());
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("dismisses the conversation portal and delete confirmation when resizing closes the sidebar", async () => {
    const originalWidth = window.innerWidth;
    const { container } = render(<App />);
    const trigger = await screen.findByLabelText("更多会话操作 新对话");
    fireEvent.click(trigger);
    const menu = screen.getByRole("menu");
    expect(menu.parentElement).toBe(document.body);
    fireEvent.click(within(menu).getByRole("menuitem", { name: "删除对话 新对话" }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();

    try {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 899 });
      fireEvent(window, new Event("resize"));
      expect(container.querySelector(".sidebar")).toHaveAttribute("inert");
      expect(menu).not.toBeInTheDocument();
      expect(screen.queryByRole("alertdialog", { hidden: true })).not.toBeInTheDocument();
      expect(trigger).toHaveAttribute("aria-expanded", "false");

      fireEvent.click(screen.getByRole("button", { name: "切换侧栏" }));
      expect(screen.queryByRole("menu", { hidden: true })).not.toBeInTheDocument();
      await waitFor(() => expect(screen.getByRole("button", { name: "对话" })).toHaveFocus());
      fireEvent.click(trigger);
      expect(screen.getByRole("menuitem", { name: "删除对话 新对话" })).toBeVisible();
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      expect(api.conversations.deleteLocal).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
    }
  });

  it("persists a draft before pinning and reports pin failures without changing its state", async () => {
    vi.mocked(api.conversations.list).mockResolvedValue([{ id: "saved", projectId, title: "Saved discussion", updatedAt: 100, messages: [] }]);
    const { container } = render(<App />);
    await screen.findByLabelText("更多会话操作 Saved discussion");
    fireEvent.click(container.querySelector(".new-chat")!);
    await waitFor(() => expect(screen.getByLabelText("向 GoodBuddy 提问")).toHaveFocus());
    const trigger = await screen.findByLabelText("更多会话操作 新对话");
    fireEvent.click(trigger);
    const pin = screen.getByRole("menuitem", { name: "置顶会话" });
    await waitFor(() => expect(pin).toBeEnabled());
    let persistedBeforePin = false;
    vi.mocked(api.conversations.setPinned).mockImplementationOnce(async ({ conversationId }) => {
      persistedBeforePin = vi.mocked(api.conversations.saveLocal).mock.calls.flatMap(([batch]) => batch)
        .some(entry => entry.header.id === conversationId);
    });
    fireEvent.click(pin);
    await waitFor(() => expect(api.conversations.setPinned).toHaveBeenCalledOnce());
    expect(persistedBeforePin).toBe(true);
    expect(await screen.findByRole("img", { name: "已置顶" })).toBeVisible();
    expect(api.conversations.setPinned).toHaveBeenCalledWith({ conversationId: expect.any(String), pinned: true });
    vi.mocked(api.conversations.setPinned).mockRejectedValueOnce(new Error("storage failed"));
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("menuitem", { name: "取消置顶" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("无法更新会话置顶状态，请重试");
    expect(screen.getByRole("img", { name: "已置顶" })).toBeVisible();
  });

  it("sorts pinned conversations first and ignores a refresh started before unpinning", async () => {
    const snapshots: ConversationSnapshot[] = [
      { id: "pin-new", projectId, title: "Newer discussion", updatedAt: 300, messages: [] },
      { id: "pin-old", projectId, title: "Pinned discussion", updatedAt: 100, pinned: true, messages: [] },
    ];
    vi.mocked(api.conversations.list).mockResolvedValue(snapshots);
    const { container } = render(<App />);
    await screen.findByLabelText("更多会话操作 Pinned discussion");
    await waitFor(() => expect(api.conversations.onChanged).toHaveBeenCalled());
    const titles = (): string[] => Array.from(container.querySelectorAll(".conversation-item__title")).map(item => item.textContent!);
    expect(titles()).toEqual(["Pinned discussion", "Newer discussion"]);
    let resolveRefresh!: (value: ConversationSnapshot[]) => void;
    vi.mocked(api.conversations.listSummaries).mockImplementationOnce(() => new Promise(resolve => { resolveRefresh = resolve; }));
    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(resolveRefresh).toBeDefined());
    fireEvent.click(screen.getByLabelText("更多会话操作 Pinned discussion"));
    fireEvent.click(screen.getByRole("menuitem", { name: "取消置顶" }));
    await waitFor(() => expect(titles()).toEqual(["Newer discussion", "Pinned discussion"]));
    vi.mocked(api.conversations.list).mockResolvedValue(snapshots.map(item => ({ ...item, pinned: false })));
    await act(async () => resolveRefresh(snapshots));
    await waitFor(() => expect(api.conversations.listSummaries).toHaveBeenCalledTimes(3));
    expect(titles()).toEqual(["Newer discussion", "Pinned discussion"]);
    expect(screen.queryByRole("img", { name: "已置顶" })).not.toBeInTheDocument();
  });

  it("keeps parallel streaming conversations in message order while persisting fresh deltas", async () => {
    const realSetInterval = window.setInterval.bind(window);
    const orderingTicks: Array<() => void> = [];
    vi.spyOn(window, "setInterval").mockImplementation(((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
      if (timeout === 5_000 && typeof handler === "function") {
        orderingTicks.push(handler as () => void);
        return realSetInterval(() => {}, timeout);
      }
      return realSetInterval(handler, timeout, ...args);
    }) as typeof window.setInterval);
    const snapshots: ConversationSnapshot[] = ["First", "Second"].map((title, index) => ({
      id: `parallel-${index}`, projectId, title, updatedAt: 100 - index, messages: [],
    }));
    vi.mocked(api.conversations.list).mockResolvedValue(snapshots);
    const { container } = render(<App />);
    await screen.findByLabelText("更多会话操作 First");
    const titles = (): string[] => Array.from(container.querySelectorAll(".conversation-item__title")).map(item => item.textContent!);
    for (const [index, title] of ["First", "Second"].entries()) {
      fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${title}`) }));
      fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), { target: { value: `Request ${title}` } });
      await clickSendWhenReady();
      await waitFor(() => expect(run).toHaveBeenCalledTimes(index + 1));
    }
    expect(titles()).toEqual(["First", "Second"]);
    act(() => screen.getByLabelText("向 GoodBuddy 提问").focus());
    expect(orderingTicks.length).toBeGreaterThan(0);
    await act(async () => orderingTicks.forEach(tick => tick()));
    expect(titles()).toEqual(["Second", "First"]);
    const first = run.mock.calls[0]![0];
    const second = run.mock.calls[1]![0];
    const savedBefore = vi.mocked(api.conversations.saveLocal).mock.calls.flatMap(([batch]) => batch)
      .filter(entry => entry.header.id === first.conversationId).at(-1)!;
    for (const [request, delta] of [[first, "First output"], [second, "Second output"], [first, " continued"]] as const) {
      act(() => agentListener?.({ requestId: request.requestId, type: "text", delta }));
      await waitFor(() => {
        expect(vi.mocked(api.conversations.saveLocal).mock.calls.flatMap(([batch]) => batch)
          .some(entry => entry.header.id === request.conversationId && entry.messages.some(message => message.content.includes(delta)))).toBe(true);
        expect(titles()).toEqual(["Second", "First"]);
      });
    }
    const savedAfter = vi.mocked(api.conversations.saveLocal).mock.calls.flatMap(([batch]) => batch)
      .filter(entry => entry.header.id === first.conversationId).at(-1)!;
    expect(savedAfter.header.updatedAt).toBeGreaterThan(savedBefore.header.updatedAt);
    act(() => agentListener?.({ requestId: first.requestId, type: "done" }));
    expect(titles()).toEqual(["Second", "First"]);
    act(() => agentListener?.({ requestId: second.requestId, type: "done" }));
    await waitFor(() => expect(screen.queryByLabelText("停止生成")).not.toBeInTheDocument());
    expect(titles()).toEqual(["Second", "First"]);
  });

  it.each([false, true].flatMap(channel =>
    (["none", "mouse", "focus", "menu"] as const).map(pause => ({ channel, pause })),
  ))("batches summary and detail ordering every 5 seconds with live rows (channel: $channel, pause: $pause)", async ({ channel, pause }) => {
    const realSetInterval = window.setInterval.bind(window);
    const orderingTicks: Array<() => void> = [];
    vi.spyOn(window, "setInterval").mockImplementation(((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
      if (timeout === 5_000 && typeof handler === "function") {
        orderingTicks.push(handler as () => void);
        // Keep async Testing Library waits real, but advance five-second ticks explicitly.
        return realSetInterval(() => {}, timeout);
      }
      return realSetInterval(handler, timeout, ...args);
    }) as typeof window.setInterval);
    const snapshots: ConversationSnapshot[] = ["Earlier", "Later"].map((title, index) => ({
      id: `stable-${index}`, projectId, title, updatedAt: 900 - index,
      ...(channel ? { remote: { channel: "weixin" as const, accountDisplay: "Account", conversationType: "direct" as const } } : {}),
      messages: [{ id: `message-${index}`, role: "assistant", state: "complete", content: `Body ${title}`, createdAt: 100 + index }],
    }));
    vi.mocked(api.conversations.get).mockImplementation(async id => snapshots.find(item => item.id === id)!);
    vi.mocked(api.conversations.listSummaries).mockImplementation(async (input) => snapshots.map(item =>
      input?.includes(item.id) ? item : { ...item, messages: [], messageSummary: { count: item.messages.length, firstRole: "assistant", latestMessageAt: Math.max(...item.messages.map(message => message.createdAt)) } }));
    const { container } = render(<App />);
    const titles = (): string[] => Array.from(container.querySelectorAll(".conversation-item__title")).map(item => item.textContent!);
    await waitFor(() => expect(titles()).toEqual(["Later", "Earlier"]));
    fireEvent.click(container.querySelectorAll(".conversation-item")[0]!);
    await screen.findByText("Body Later");
    snapshots[0] = { ...snapshots[0]!, updatedAt: 1000, title: "Refreshed Earlier" };
    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(titles()).toEqual(["Later", "Refreshed Earlier"]));
    fireEvent.click(container.querySelectorAll(".conversation-item")[1]!);
    await screen.findByText("Body Earlier");
    expect(titles()).toEqual(["Later", "Refreshed Earlier"]);
    const list = container.querySelector<HTMLElement>(".conversation-list")!;
    const composer = screen.getByLabelText("向 GoodBuddy 提问");
    act(() => composer.focus());
    if (pause === "mouse") fireEvent.mouseEnter(list);
    if (pause === "focus") act(() => screen.getByLabelText("更多会话操作 Refreshed Earlier").focus());
    if (pause === "menu") {
      fireEvent.click(screen.getByLabelText("更多会话操作 Refreshed Earlier"));
      await waitFor(() => expect(screen.getByRole("menu")).toContainElement(document.activeElement as HTMLElement));
      expect(list).not.toContainElement(screen.getByRole("menu"));
    }
    snapshots[0] = { ...snapshots[0]!, updatedAt: 1100, messages: [...snapshots[0]!.messages,
      { id: "new-message", role: "user", state: "complete", content: "New turn", createdAt: 200 }], title: "Live Earlier" };
    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(titles()).toEqual(["Later", "Live Earlier"]));
    expect(await screen.findByText("New turn")).toBeInTheDocument();
    expect(orderingTicks.length).toBeGreaterThan(0);
    await act(async () => orderingTicks.forEach(tick => tick()));
    if (pause !== "none") {
      expect(titles()).toEqual(["Later", "Live Earlier"]);
      if (pause === "mouse") fireEvent.mouseLeave(list);
      if (pause === "menu") {
        fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
        await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
        await waitFor(() => expect(screen.getByLabelText("更多会话操作 Live Earlier")).toHaveFocus());
      }
      act(() => composer.focus());
      expect(titles()).toEqual(["Later", "Live Earlier"]);
      await act(async () => orderingTicks.forEach(tick => tick()));
    }
    expect(titles()).toEqual(["Live Earlier", "Later"]);
  });

  it("uses the dedicated pin update for channel conversations", async () => {
    vi.mocked(api.conversations.list).mockResolvedValue([{
      id: "pin-channel", projectId, title: "Channel discussion", updatedAt: 100, messages: [],
      remote: { channel: "weixin", accountDisplay: "Channel account", conversationType: "direct" },
    }]);
    render(<App />);
    fireEvent.click(await screen.findByLabelText("更多会话操作 Channel discussion"));
    expect(screen.queryByRole("menuitem", { name: "重命名会话" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "置顶会话" }));
    await waitFor(() => expect(api.conversations.setPinned).toHaveBeenCalledWith({ conversationId: "pin-channel", pinned: true }));
    expect(api.conversations.saveLocal).not.toHaveBeenCalled();
    expect(await screen.findByRole("img", { name: "已置顶" })).toBeVisible();
  });

  it.each([false, true])("merges persisted pin metadata into a newer local conversation (summary: %s)", async (summary) => {
    const snapshot: ConversationSnapshot = { id: "pin-merge", projectId, title: "Original discussion", updatedAt: 100, messages: [] };
    vi.mocked(api.conversations.list).mockResolvedValue([snapshot]);
    render(<App />);
    fireEvent.click(await screen.findByLabelText("更多会话操作 Original discussion"));
    fireEvent.click(screen.getByRole("menuitem", { name: "重命名会话" }));
    const input = screen.getByLabelText("重命名会话 Original discussion");
    fireEvent.change(input, { target: { value: "Locally renamed" } });
    fireEvent.keyDown(input, { key: 'Enter' });
    vi.mocked(api.conversations.listSummaries).mockResolvedValue([{
      ...snapshot, pinned: true, ...(summary ? { messageSummary: { count: 0 } } : {}),
    }]);
    fireEvent(window, new Event("focus"));
    expect(await screen.findByRole("img", { name: "已置顶" })).toBeVisible();
    expect(screen.getByLabelText("更多会话操作 Locally renamed")).toBeInTheDocument();
  });

  it("anchors conversation actions in a body portal and preserves rename and copy", async () => {
    const { container } = render(<App />);
    const topbar = container.querySelector<HTMLElement>(".topbar");
    const conversationList =
      container.querySelector<HTMLElement>(".conversation-list");
    expect(topbar).not.toBeNull();
    expect(conversationList).not.toBeNull();
    if (!topbar || !conversationList) {
      return;
    }

    expect(
      within(topbar).queryByRole("button", {
        name: /^专家角色：/u,
      }),
    ).not.toBeInTheDocument();
    expect(composerMenuTrigger("专家角色").closest(".composer")).not.toBeNull();

    const themeToggle = within(topbar).getByRole("button", {
      name: "切换深色主题",
    });
    fireEvent.click(themeToggle);
    await waitFor(() =>
      expect(document.documentElement.dataset.theme).toBe("dark"),
    );
    expect(
      screen.queryByRole("menuitem", { name: "重命名会话" }),
    ).not.toBeInTheDocument();
    expect(
      within(topbar).getByRole("button", {
        name: "切换浅色主题",
      }),
    ).toBe(themeToggle);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    const conversationMenuTrigger =
      within(conversationList).getByLabelText("更多会话操作 新对话");
    fireEvent.click(conversationMenuTrigger);
    const menu = screen.getByRole("menu");
    expect(menu.parentElement).toBe(document.body);
    expect(conversationList).not.toContainElement(menu);
    const renameButton = within(menu).getByRole("menuitem", {
      name: "重命名会话",
    });
    expect(renameButton).toBeVisible();
    expect(
      within(menu).getByRole("menuitem", {
        name: "复制完整会话",
      }),
    ).toBeVisible();
    expect(
      within(menu).getByRole("menuitem", {
        name: "导出 Markdown",
      }),
    ).toBeVisible();

    fireEvent.click(renameButton);
    const renameInput =
      within(conversationList).getByLabelText("重命名会话 新对话");
    fireEvent.change(renameInput, {
      target: { value: "重命名后的会话" },
    });
    fireEvent.keyDown(renameInput, { key: 'Enter' });
    expect(
      within(conversationList).getByText("重命名后的会话"),
    ).toBeInTheDocument();
    await waitFor(() => expect(conversationMenuTrigger).toHaveFocus());

    fireEvent.click(screen.getByRole("button", { name: "知识库" }));
    fireEvent.click(
      within(conversationList).getByLabelText("更多会话操作 重命名后的会话"),
    );
    fireEvent.click(
      screen.getByRole("menuitem", {
        name: "复制完整会话",
      }),
    );
    await waitFor(() => expect(api.clipboard.writeText).toHaveBeenCalledOnce());
    expect(await screen.findByRole("status")).toBeVisible();
  });

  it("copies a completed assistant reply through the desktop bridge", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "复制此回复" }));

    await waitFor(() =>
      expect(api.clipboard.writeText).toHaveBeenCalledWith(
        expect.stringContaining("你好，我是 GoodBuddy"),
      ),
    );
    expect(await screen.findByRole("button", { name: "回复已复制到剪贴板" })).toBeVisible();
    expect(screen.queryByText("回复已复制到剪贴板")).not.toBeInTheDocument();
  });

  it("reports a desktop clipboard write failure", async () => {
    vi.mocked(api.clipboard.writeText).mockRejectedValueOnce(
      new Error("clipboard unavailable"),
    );
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "复制此回复" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "无法访问剪贴板，请检查系统权限",
    );
    expect(screen.getByRole("button", { name: "复制此回复" })).toBeVisible();
  });

  it("edits a historical user message into a branch and sends only its prefix without replacing the source draft", async () => {
    const sourceId = crypto.randomUUID(), branchId = crypto.randomUUID();
    const messages: ConversationSnapshot['messages'] = ['前缀问题', '前缀回答', '原问题', '不能进入新上下文的旧回复'].map((content, i) => ({ id: crypto.randomUUID(), role: i % 2 ? 'assistant' : 'user', content, createdAt: Date.now() + i, state: 'complete' }));
    const source: ConversationSnapshot = { id: sourceId, projectId, title: '编辑测试', updatedAt: Date.now(), messages,
      contextCompressionState: { summary: '旧压缩摘要', coveredHistoryDigest: 'a'.repeat(64), coveredMessageCount: 4 } };
    vi.mocked(api.conversations.list).mockResolvedValueOnce([source]);
    vi.mocked(api.conversations.branchLocal).mockImplementationOnce(async input => ({
      id: branchId, projectId, title: input.title, updatedAt: Date.now(),
      branch: { sourceConversationId: sourceId, sourceTitle: source.title, sourceMessageId: messages[2]!.id },
      messages: messages.slice(0, 2).map(message => ({ ...message, id: crypto.randomUUID(), copiedFromMessageId: message.id })),
    }));
    render(<App />);
    const original = await screen.findByText('原问题');
    fireEvent.change(screen.getByLabelText('向 GoodBuddy 提问'), { target: { value: '保留的下一条草稿' } });
    fireEvent.click(within(original.closest('article')!).getByRole('button', { name: '编辑消息' }));
    const dialog = screen.getByRole('dialog', { name: '编辑消息' });
    expect(within(dialog).getByLabelText('消息内容')).toHaveFocus();
    fireEvent.change(within(dialog).getByLabelText('消息内容'), { target: { value: '修改后的问题' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '保存并重新回复' }));
    await waitFor(() => expect(api.agent.run).toHaveBeenCalledWith(expect.objectContaining({
      conversationId: branchId, prompt: '修改后的问题', contextCompressionState: undefined,
      history: [{ role: 'user', content: '前缀问题' }, { role: 'assistant', content: '前缀回答' }],
    })));
    expect(api.conversations.branchLocal).toHaveBeenCalledWith({ sourceConversationId: sourceId, beforeMessageId: messages[2]!.id, title: '编辑测试 · 分支' });
    expect(api.conversationQueue.enqueueUser).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '编辑消息' })).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: '返回原会话：编辑测试' }));
    await waitFor(() => expect(screen.getByLabelText('向 GoodBuddy 提问')).toHaveValue('保留的下一条草稿'));
    expect(await screen.findByText('不能进入新上下文的旧回复')).toBeVisible();
  });

  it("flushes and opens an independent conversation branch with provenance badges", async () => {
    const sourceConversationId = "00000000-0000-4000-8000-000000000421";
    const branchConversationId = "00000000-0000-4000-8000-000000000422";
    const sourceConversation: ConversationSnapshot = {
      id: sourceConversationId,
      projectId,
      title: "方案讨论",
      updatedAt: 1_775_000_000_000,
      messages: [
        {
          id: "00000000-0000-4000-8000-000000000423",
          role: "user",
          content: "探索不同发布方案",
          createdAt: 1_775_000_000_000,
          state: "complete",
        },
        {
          id: "00000000-0000-4000-8000-000000000424",
          role: "assistant",
          content: "可以比较风险、成本和回滚路径。",
          createdAt: 1_775_000_001_000,
          state: "complete",
        },
      ],
    };
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      sourceConversation,
    ]);
    vi.mocked(api.conversations.branchLocal).mockImplementationOnce(
      async (input) => ({
        ...sourceConversation,
        id: branchConversationId,
        branch: {
          sourceConversationId,
          sourceTitle: "方案讨论更新",
        },
        contextMetrics: undefined,
        contextCompressionState: undefined,
        title: input.title,
        updatedAt: 1_775_000_002_000,
        messages: sourceConversation.messages.map((message, index) => ({
          ...message,
          id: `00000000-0000-4000-8000-${String(430 + index).padStart(
            12,
            "0",
          )}`,
        })),
      }),
    );
    const { container } = render(<App />);
    expect(await screen.findByText("探索不同发布方案")).toBeInTheDocument();

    fireEvent.click(await screen.findByLabelText("更多会话操作 方案讨论"));
    fireEvent.click(screen.getByRole("menuitem", { name: "重命名会话" }));
    const renameInput = screen.getByLabelText("重命名会话 方案讨论");
    fireEvent.change(renameInput, {
      target: { value: "方案讨论更新" },
    });
    fireEvent.keyDown(renameInput, { key: 'Enter' });
    expect(
      await within(container.querySelector(".conversation-list") as HTMLElement)
        .findByText("方案讨论更新"),
    ).toBeInTheDocument();
    expect(container.querySelector(".conversation-title")).toHaveTextContent(
      /^方案讨论更新$/,
    );
    vi.mocked(api.conversations.saveLocal).mockClear();

    fireEvent.click(screen.getByLabelText("更多会话操作 方案讨论更新"));
    const branchButton = screen.getByRole("menuitem", {
      name: "在新会话中继续",
    });
    await waitFor(() => expect(branchButton).toBeEnabled());
    fireEvent.click(branchButton);

    await waitFor(() =>
      expect(api.conversations.saveLocal).toHaveBeenCalledWith([
        expect.objectContaining({
          header: expect.objectContaining({
            id: sourceConversationId,
            title: "方案讨论更新",
          }),
        }),
      ]),
    );
    await waitFor(() =>
      expect(api.conversations.branchLocal).toHaveBeenCalledWith({
        sourceConversationId,
        title: "方案讨论更新 · 分支",
      }),
    );
    expect(
      vi.mocked(api.conversations.saveLocal).mock.invocationCallOrder.at(-1),
    ).toBeLessThan(
      vi.mocked(api.conversations.branchLocal).mock.invocationCallOrder[0]!,
    );
    expect(
      await screen.findAllByLabelText("分支会话，来源：方案讨论更新"),
    ).toHaveLength(2);
    const sidebar = container.querySelector(".conversation-list");
    const badge = within(sidebar as HTMLElement).getByLabelText(
      "分支会话，来源：方案讨论更新",
    );
    expect(badge).toHaveClass("conversation-branch-badge");
    expect(badge.querySelector(".lucide-git-fork")).toBeInTheDocument();
    expect(container.querySelector(".conversation-title")).toHaveTextContent(
      "方案讨论更新 · 分支",
    );
    await waitFor(() =>
      expect(screen.getByLabelText("向 GoodBuddy 提问")).toHaveFocus(),
    );
    expect(
      screen.getAllByText("可以比较风险、成本和回滚路径。").length,
    ).toBeGreaterThan(0);
    expect(await screen.findByText("已创建并打开分支会话")).toBeInTheDocument();
  });

  it("keeps the source conversation open when branch persistence fails", async () => {
    const sourceConversationId = "00000000-0000-4000-8000-000000000441";
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: sourceConversationId,
        projectId,
        title: "保留的来源会话",
        updatedAt: 1_775_000_000_000,
        messages: [
          {
            id: "00000000-0000-4000-8000-000000000442",
            role: "user",
            content: "不能丢失的来源内容",
            createdAt: 1_775_000_000_000,
            state: "complete",
          },
        ],
      },
    ]);
    vi.mocked(api.conversations.branchLocal).mockRejectedValueOnce(
      new Error("分支数据写入失败"),
    );
    const { container } = render(<App />);
    expect(await screen.findByText("不能丢失的来源内容")).toBeInTheDocument();

    const actionTrigger =
      await screen.findByLabelText("更多会话操作 保留的来源会话");
    fireEvent.click(actionTrigger);
    const branchButton = screen.getByRole("menuitem", {
      name: "在新会话中继续",
    });
    await waitFor(() => expect(branchButton).toBeEnabled());
    fireEvent.click(branchButton);

    expect(await screen.findByText("分支数据写入失败")).toBeInTheDocument();
    expect(container.querySelector(".conversation-title")).toHaveTextContent(
      "保留的来源会话",
    );
    expect(screen.getByText("不能丢失的来源内容")).toBeInTheDocument();
    expect(
      screen.queryByLabelText(/^分支会话，来源：/u),
    ).not.toBeInTheDocument();
    await waitFor(() => expect(actionTrigger).toHaveFocus());
  });

  it("explains why a queued conversation cannot be branched", async () => {
    const sourceConversationId = "00000000-0000-4000-8000-000000000451";
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: sourceConversationId,
        projectId,
        title: "等待队列的会话",
        updatedAt: 1_775_000_000_000,
        messages: [
          {
            id: "00000000-0000-4000-8000-000000000452",
            role: "user",
            content: "还有待发送内容",
            createdAt: 1_775_000_000_000,
            state: "complete",
          },
        ],
      },
    ]);
    vi.mocked(api.conversationQueue.list).mockResolvedValue([
      {
        id: "00000000-0000-4000-8000-000000000453",
        conversationId: sourceConversationId,
        source: "user",
        label: "待发送",
        createdAt: "2026-08-20T08:00:00.000Z",
      },
    ]);
    render(<App />);
    expect(await screen.findByText("还有待发送内容")).toBeInTheDocument();

    fireEvent.click(
      await screen.findByLabelText("更多会话操作 等待队列的会话"),
    );
    const branchButton = screen.getByRole("menuitem", {
      name: "在新会话中继续",
    });
    await waitFor(() =>
      expect(branchButton).toHaveAttribute("aria-disabled", "true"),
    );
    expect(branchButton).toHaveAccessibleDescription(
      "会话运行或待发送内容处理完后才能创建分支",
    );
    fireEvent.click(branchButton);
    await waitFor(() =>
      expect(
        screen.getAllByText("会话运行或待发送内容处理完后才能创建分支"),
      ).toHaveLength(2),
    );
    expect(api.conversations.branchLocal).not.toHaveBeenCalled();
  });

  it("offers a floating control when more messages remain below", async () => {
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: "00000000-0000-4000-8000-000000000401",
        projectId,
        title: "长会话",
        updatedAt: 1_775_000_000_000,
        messages: [
          {
            id: "00000000-0000-4000-8000-000000000402",
            role: "assistant",
            content: "较早的会话内容",
            createdAt: 1_775_000_000_000,
            state: "complete",
          },
        ],
      },
    ]);
    const { container } = render(<App />);

    expect(await screen.findByText("较早的会话内容")).toBeInTheDocument();
    const chat = container.querySelector<HTMLElement>(".chat");
    if (!chat) {
      throw new Error("Missing chat scroll container");
    }
    Object.defineProperties(chat, {
      clientHeight: { configurable: true, value: 400 },
      scrollHeight: { configurable: true, value: 1_200 },
      scrollTop: { configurable: true, writable: true, value: 100 },
    });
    const scrollTo = vi.fn();
    chat.scrollTo = scrollTo;

    fireEvent.scroll(chat);
    const scrollButton = screen.getByRole("button", {
      name: "到底部",
    });
    expect(chat.id).not.toBe("");
    expect(scrollButton).toHaveAttribute("aria-controls", chat.id);
    expect(scrollButton).toHaveAttribute("title", "到底部");
    expect(scrollButton).toHaveTextContent("");

    fireEvent.click(scrollButton);
    expect(scrollTo).toHaveBeenLastCalledWith({
      top: 1_200,
      behavior: "smooth",
    });

    chat.scrollTop = 750;
    fireEvent.scroll(chat);
    expect(
      screen.queryByRole("button", { name: "到底部" }),
    ).not.toBeInTheDocument();
  });

  it("keeps a newly opened persisted conversation at the bottom while its content settles", async () => {
    let resizeCallback: ResizeObserverCallback | undefined;
    const disconnect = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private callback: ResizeObserverCallback) {}

        observe(target: Element): void {
          if (target.classList.contains("chat")) resizeCallback = this.callback;
        }
        unobserve(): void {}
        disconnect(): void {
          disconnect();
        }
      },
    );
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: "00000000-0000-4000-8000-000000000417",
        projectId,
        title: "已有会话",
        updatedAt: 1_775_000_000_000,
        messages: [
          {
            id: "00000000-0000-4000-8000-000000000418",
            role: "user",
            content: "最后一个用户问题",
            createdAt: 1_775_000_000_000,
            state: "complete",
          },
          {
            id: "00000000-0000-4000-8000-000000000419",
            role: "assistant",
            content: "加载后会继续完成布局的回复",
            createdAt: 1_775_000_000_001,
            state: "complete",
          },
        ],
      },
    ]);
    const { container } = render(<App />);

    expect(
      await screen.findByText("加载后会继续完成布局的回复"),
    ).toBeInTheDocument();
    const chat = container.querySelector<HTMLElement>(".chat");
    if (!chat || !resizeCallback) {
      throw new Error("Missing chat resize observer");
    }
    let scrollHeight = 1_200;
    Object.defineProperties(chat, {
      clientHeight: { configurable: true, value: 400 },
      scrollHeight: {
        configurable: true,
        get: () => scrollHeight,
      },
      scrollTop: { configurable: true, writable: true, value: 800 },
    });
    const scrollTo = vi.fn();
    chat.scrollTo = scrollTo;

    scrollHeight = 1_800;
    act(() => resizeCallback?.([], {} as ResizeObserver));
    expect(scrollTo).toHaveBeenLastCalledWith({
      top: 1_800,
      behavior: "auto",
    });

    chat.scrollTop = 100;
    fireEvent.scroll(chat);
    scrollTo.mockClear();
    scrollHeight = 2_200;
    act(() => resizeCallback?.([], {} as ResizeObserver));
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("exposes the full loaded history while keeping the DOM windowed", async () => {
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: "00000000-0000-4000-8000-000000000421",
        projectId,
        title: "超长会话",
        updatedAt: 1_775_000_000_000,
        messages: Array.from({ length: 161 }, (_, index) => ({
          id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
          role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
          content: `历史消息 ${String(index).padStart(3, "0")}`,
          createdAt: 1_775_000_000_000 + index,
          state: "complete" as const,
        })),
      },
    ]);
    const { container } = render(<App />);

    expect(await screen.findByText("历史消息 160")).toBeInTheDocument();
    // Only the rows near the bottom are mounted (PERF-14); spacers stand in
    // for the rest of the loaded history.
    const mounted = container.querySelectorAll(".message").length;
    expect(mounted).toBeGreaterThan(0);
    expect(mounted).toBeLessThan(80);
    expect(screen.queryByRole("button", { name: /加载更早的消息/u })).not.toBeInTheDocument();
    expect(screen.queryByText("历史消息 080")).not.toBeInTheDocument();
    expect(container.querySelector('[data-window-spacer="top"]')).toBeInTheDocument();
  });

  it("opens a long conversation in one bounded commit without a history gate", async () => {
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: "00000000-0000-4000-8000-000000000422",
        projectId,
        title: "分步渲染会话",
        updatedAt: 1_775_000_000_000,
        messages: Array.from({ length: 161 }, (_, index) => ({
          id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
          role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
          content: `分步消息 ${String(index).padStart(3, "0")}`,
          createdAt: 1_775_000_000_000 + index,
          state: "complete" as const,
        })),
      },
    ]);
    const { container } = render(<App />);
    const counts: number[] = [];
    const record = (): void => {
      const count = container.querySelectorAll(".message").length;
      if (count > 0 && counts.at(-1) !== count) counts.push(count);
    };
    const observer = new MutationObserver(record);
    observer.observe(container, { childList: true, subtree: true });
    try {
      expect(await screen.findByText("分步消息 160")).toBeInTheDocument();
      record();
      await act(
        () =>
          new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 20))),
      );
      record();
    } finally {
      observer.disconnect();
    }

    expect(counts).toHaveLength(1);
    expect(counts[0]).toBeLessThan(80);
    expect(screen.queryByRole("button", { name: /加载更早的消息/u })).not.toBeInTheDocument();
    expect(container.querySelector('[data-window-spacer="top"]')).toBeInTheDocument();
  });

  it("keeps the reader position while a response continues below", async () => {
    render(<App />);
    fireEvent.change(await screen.findByLabelText("向 GoodBuddy 提问"), {
      target: { value: "继续生成较长回复" },
    });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }
    await act(
      () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );

    const chat = document.querySelector<HTMLElement>(".chat");
    if (!chat) {
      throw new Error("Missing chat scroll container");
    }
    Object.defineProperties(chat, {
      clientHeight: { configurable: true, value: 400 },
      scrollHeight: { configurable: true, value: 1_200 },
      scrollTop: { configurable: true, writable: true, value: 100 },
    });
    const scrollTo = vi.fn();
    chat.scrollTo = scrollTo;
    fireEvent.scroll(chat);

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "text",
        delta: "新增的回复内容",
      });
    });
    expect(await screen.findByText("新增的回复内容")).toBeInTheDocument();
    await act(
      () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );

    expect(scrollTo).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "到底部" })).toBeInTheDocument();
  });

  it("follows streaming output at the bottom once per frame", async () => {
    render(<App />);
    fireEvent.change(await screen.findByLabelText("向 GoodBuddy 提问"), {
      target: { value: "生成流式回复" },
    });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }
    await act(
      () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
    const chat = document.querySelector<HTMLElement>(".chat");
    if (!chat) {
      throw new Error("Missing chat scroll container");
    }
    let scrollHeight = 1_200;
    Object.defineProperties(chat, {
      clientHeight: { configurable: true, value: 400 },
      scrollHeight: { configurable: true, get: () => scrollHeight },
      scrollTop: { configurable: true, writable: true, value: 800 },
    });
    const scrollTo = vi.fn();
    chat.scrollTo = scrollTo;

    for (const delta of ["第一段", "第二段", "第三段"]) {
      scrollHeight += 100;
      act(() => {
        agentListener?.({ requestId: request.requestId, type: "text", delta });
      });
    }
    expect(await screen.findByText(/第三段/u)).toBeInTheDocument();
    // Deltas render live; App state absorbs them on the next flush, which
    // follows the bottom once.
    await waitFor(() => expect(scrollTo).toHaveBeenCalled(), { timeout: 2_000 });
    await act(
      () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );

    expect(scrollTo.mock.calls.length).toBeLessThanOrEqual(2);
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 1_500, behavior: "auto" });
  });

  it("restores the reader position after activity continues on another page", async () => {
    const { container } = render(<App />);
    fireEvent.change(await screen.findByLabelText("向 GoodBuddy 提问"), {
      target: { value: "离开页面后继续生成" },
    });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }
    const conversationList =
      container.querySelector<HTMLElement>(".conversation-list");
    if (!conversationList) {
      throw new Error("Missing conversation list");
    }
    const activeIndicator = within(conversationList).getByRole("status", {
      name: "会话正在活动",
    });
    expect(activeIndicator).toHaveClass("conversation-activity-indicator");
    expect(activeIndicator.closest(".conversation-row")).toHaveTextContent(
      "离开页面后继续生成",
    );
    await act(
      () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );

    const chat = container.querySelector<HTMLElement>(".chat");
    if (!chat) {
      throw new Error("Missing chat scroll container");
    }
    Object.defineProperties(chat, {
      clientHeight: { configurable: true, value: 400 },
      scrollHeight: { configurable: true, value: 1_200 },
      scrollTop: { configurable: true, writable: true, value: 175 },
    });
    fireEvent.scroll(chat);

    fireEvent.click(screen.getByRole("button", { name: "知识库" }));
    expect(chat).toBeInTheDocument();
    expect(chat.closest('[data-route="chat"]')).toHaveAttribute("hidden");
    expect(
      within(conversationList).getByRole("status", {
        name: "会话正在活动",
      }),
    ).toBeInTheDocument();
    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "text",
        delta: "后台新增的回复内容",
      });
    });
    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "done",
      });
    });
    await waitFor(() =>
      expect(
        within(conversationList).queryByRole("status", {
          name: "会话正在活动",
        }),
      ).not.toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole("button", { name: "对话" }));
    expect(await screen.findByText("后台新增的回复内容")).toBeInTheDocument();
    const restoredChat = container.querySelector<HTMLElement>(".chat");
    expect(restoredChat).toBe(chat);
    expect(restoredChat?.scrollTop).toBe(175);
    expect(screen.getByRole("button", { name: "到底部" })).toBeInTheDocument();
  });

  it('retries into the active draft after warm conversation switches', async () => {
    const histories: ConversationSnapshot[] = ['First retry', 'Second retry'].map((title, index) => ({
      id: crypto.randomUUID(), projectId, title, updatedAt: 2 - index,
      messages: [
        { id: crypto.randomUUID(), role: 'user', content: `${title} prompt`, createdAt: 1, state: 'complete' },
        { id: crypto.randomUUID(), role: 'assistant', content: `${title} failed`, createdAt: 2, state: 'error' },
      ],
    }));
    vi.mocked(api.conversations.list).mockResolvedValueOnce(histories);
    render(<App />);
    await screen.findByText('First retry failed');
    fireEvent.click(screen.getByText('Second retry').closest('button')!);
    await screen.findByText('Second retry failed');
    fireEvent.click(screen.getByRole('button', { name: '重新编辑' }));
    const composer = screen.getByLabelText('向 GoodBuddy 提问');
    expect(composer).toHaveValue('Second retry prompt');
    expect(composer).toHaveFocus();
    fireEvent.click(screen.getByText('First retry').closest('button')!);
    expect(composer).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: '重新编辑' }));
    expect(composer).toHaveValue('First retry prompt');
    fireEvent.click(screen.getByText('Second retry').closest('button')!);
    expect(composer).toHaveValue('Second retry prompt');
    expect(run).not.toHaveBeenCalled();
  });

  it("re-renders only the streaming conversation row and keeps sidebar actions live", async () => {
    const otherConversations = Array.from({ length: 30 }, (_, c) => ({
      id: `00000000-0000-4000-9${String(c).padStart(3, "0")}-000000000000`,
      projectId, title: `Sidebar row ${c}`, updatedAt: 1_000 + c,
      messages: Array.from({ length: 40 }, (_, index) => ({
        id: `00000000-0000-4000-9${String(c).padStart(3, "0")}-${String(index).padStart(12, "0")}`,
        role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
        content: `history ${index}`, createdAt: 1_000 + index, state: "complete" as const,
      })),
    }));
    vi.mocked(api.conversations.list).mockResolvedValueOnce(otherConversations);
    render(<App />);
    const composer = await screen.findByLabelText("向 GoodBuddy 提问");
    await screen.findByText("Sidebar row 29");
    fireEvent.change(composer, { target: { value: "Row isolation" } });
    await clickSendWhenReady();
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const requestId = run.mock.calls[0]![0].requestId;
    act(() => agentListener?.({ requestId, type: "text", delta: "Streaming" }));
    await screen.findByText("Streaming");
    const rows = () => [...document.querySelectorAll<HTMLElement>(".conversation-entry")];
    expect(rows().length).toBeGreaterThanOrEqual(30);
    const rowNodes = rows().map((row) => row.querySelector(".conversation-item__title")!);
    sidebarRenderProbes.row.mockClear();
    sidebarRenderProbes.projectActivity.mockClear();
    for (const delta of [" one", " two", " three"]) {
      act(() => agentListener?.({ requestId, type: "text", delta }));
    }
    await screen.findByText("Streaming one two three");
    // Only the streaming conversation's own row may re-render per delta.
    expect(sidebarRenderProbes.row.mock.calls.length).toBeLessThanOrEqual(3);
    expect(sidebarRenderProbes.projectActivity).toHaveBeenCalledTimes(0);
    expect(rows().map((row) => row.querySelector(".conversation-item__title"))).toEqual(rowNodes);
    // The 250 ms flush re-renders the streaming row; let it land so only typing is counted.
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    sidebarRenderProbes.row.mockClear();
    for (const value of ["a", "ab", "abc"]) {
      fireEvent.change(composer, { target: { value } });
    }
    expect(sidebarRenderProbes.row).toHaveBeenCalledTimes(0);

    // Row actions still run the latest App state after the rows were skipped.
    const target = screen.getByText("Sidebar row 3").closest(".conversation-entry")!;
    fireEvent.click(within(target as HTMLElement).getByRole("button", { name: "更多会话操作 Sidebar row 3" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /^重命名/u }));
    const renameInput = within(target as HTMLElement).getByRole("textbox");
    fireEvent.change(renameInput, { target: { value: "Renamed while streaming" } });
    fireEvent.keyDown(renameInput, { key: 'Enter' });
    const renamedTitle = () => within(target as HTMLElement).getByText("Renamed while streaming");
    await waitFor(() => expect(renamedTitle()).toBeInTheDocument());
    fireEvent.click(renamedTitle());
    await waitFor(() => expect(renamedTitle().closest(".conversation-item")).toHaveClass("conversation-item--active"));
    expect(document.querySelector(".conversation-title__text")).toHaveTextContent("Renamed while streaming");
    expect(composer).toHaveValue("");
  });

  it("re-renders only the previous and next sidebar rows when switching conversations", async () => {
    const conversations = Array.from({ length: 30 }, (_, c) => ({
      id: `00000000-0000-4000-9${String(c).padStart(3, "0")}-000000000000`,
      projectId, title: `Switch row ${c}`, updatedAt: 1_000 + c,
      messages: [{
        id: `00000000-0000-4000-9${String(c).padStart(3, "0")}-000000000001`,
        role: "assistant" as const, content: `Switch body ${c}`, createdAt: 1_000 + c, state: "complete" as const,
      }],
    }));
    vi.mocked(api.conversations.list).mockResolvedValueOnce(conversations);
    render(<App />);
    fireEvent.click((await screen.findByText("Switch row 3")).closest("button")!);
    await screen.findByText("Switch body 3");
    sidebarRenderProbes.row.mockClear();
    fireEvent.click(screen.getByText("Switch row 7").closest("button")!);
    await screen.findByText("Switch body 7");
    expect(document.querySelector(".conversation-item--active")).toHaveTextContent("Switch row 7");
    // Each row renders one title marquee; unrelated rows must be skipped.
    expect(sidebarRenderProbes.row.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it("renders the App root once when switching between kept conversations (PERF-13)", async () => {
    const conversations = Array.from({ length: 3 }, (_, c) => ({
      id: `00000000-0000-4000-9${String(c).padStart(3, "0")}-000000000100`,
      projectId, title: `Warm switch ${c}`, updatedAt: 2_000 + c,
      messages: [{
        id: `00000000-0000-4000-9${String(c).padStart(3, "0")}-000000000101`,
        role: "assistant" as const, content: `Warm body ${c}`, createdAt: 2_000 + c, state: "complete" as const,
      }],
    }));
    vi.mocked(api.conversations.list).mockResolvedValueOnce(conversations);
    const { container } = render(<App />);
    const list = (): HTMLElement => container.querySelector<HTMLElement>(".conversation-list")!;
    fireEvent.click((await within(list()).findByText("Warm switch 0")).closest("button")!);
    await screen.findByText("Warm body 0");
    fireEvent.click(within(list()).getByText("Warm switch 1").closest("button")!);
    await screen.findByText("Warm body 1");
    // Let deferred loads (attachment drafts, artifact hydration) settle.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    // useUnviewedCompletions runs once per App render: it counts App renders.
    assistantTasksProbe.mockClear();
    act(() => {
      fireEvent.click(within(list()).getByText("Warm switch 0").closest("button")!);
    });
    expect(document.querySelector(".conversation-item--active")).toHaveTextContent("Warm switch 0");
    // The pane order and composer popups no longer update state during render.
    expect(assistantTasksProbe).toHaveBeenCalledTimes(1);
    // A conversation not kept yet adds a pane; that is still one App render.
    assistantTasksProbe.mockClear();
    act(() => {
      fireEvent.click(within(list()).getByText("Warm switch 2").closest("button")!);
    });
    expect(document.querySelector(".conversation-item--active")).toHaveTextContent("Warm switch 2");
    expect(assistantTasksProbe).toHaveBeenCalledTimes(1);
  });

  it("copies and exports a streaming conversation with the text shown on screen", async () => {
    const { container } = render(<App />);
    const composer = await screen.findByLabelText("向 GoodBuddy 提问");
    fireEvent.change(composer, { target: { value: "Copy while streaming" } });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const requestId = run.mock.calls[0]![0].requestId;
    // Let the first delta's flush land, then stream more within one flush window.
    act(() => agentListener?.({ requestId, type: "text", delta: "Live" }));
    await screen.findByText("Live");
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    for (const delta of [" alpha", " omega"]) {
      act(() => agentListener?.({ requestId, type: "text", delta }));
    }
    expect(await screen.findByText("Live alpha omega")).toBeInTheDocument();
    const list = container.querySelector<HTMLElement>(".conversation-list")!;
    fireEvent.click(within(list).getByLabelText(/^更多会话操作 /u));
    fireEvent.click(screen.getByRole("menuitem", { name: "复制完整会话" }));
    await waitFor(() => expect(api.clipboard.writeText).toHaveBeenCalledOnce());
    expect(api.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining("Live alpha omega"));

    const blobs: Blob[] = [];
    const createObjectURL = vi.fn((blob: Blob) => { blobs.push(blob); return "blob:export"; });
    const originalUrl = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    try {
      act(() => agentListener?.({ requestId, type: "text", delta: " tail" }));
      fireEvent.click(within(list).getByLabelText(/^更多会话操作 /u));
      fireEvent.click(screen.getByRole("menuitem", { name: "导出 Markdown" }));
      await waitFor(() => expect(createObjectURL).toHaveBeenCalledOnce());
      expect(await blobs[0]!.text()).toContain("Live alpha omega tail");
    } finally {
      click.mockRestore();
      URL.createObjectURL = originalUrl.create;
      URL.revokeObjectURL = originalUrl.revoke;
    }
    fireEvent.click(screen.getByLabelText("停止生成"));
    await waitFor(() => expect(api.agent.cancel).toHaveBeenCalledWith(requestId));
  });

  it("does not re-render the App root when the active conversation's streaming text is flushed", async () => {
    render(<App />);
    const composer = await screen.findByLabelText("向 GoodBuddy 提问");
    fireEvent.change(composer, { target: { value: "Render counter" } });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const requestId = run.mock.calls[0]![0].requestId;
    act(() => agentListener?.({ requestId, type: "text", delta: "First chunk" }));
    await screen.findByText("First chunk");
    // Let the first flush land and the run settle into a steady state.
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    // useUnviewedCompletions runs once per App render: it counts App renders.
    assistantTasksProbe.mockClear();
    historyRenderProbes.pane.mockClear();
    for (const delta of [" second", " third"]) {
      act(() => agentListener?.({ requestId, type: "text", delta }));
    }
    expect(await screen.findByText("First chunk second third")).toBeInTheDocument();
    // The 250 ms flush absorbs the deltas into the conversation store.
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    expect(screen.getByText("First chunk second third")).toBeInTheDocument();
    expect(assistantTasksProbe).not.toHaveBeenCalled();
    // The history pane takes the absorbed conversation through its own subscription.
    expect(historyRenderProbes.pane).toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("停止生成"));
    await waitFor(() => expect(api.agent.cancel).toHaveBeenCalledWith(requestId));
  });

  it("isolates history and task strips while typing during a running request", async () => {
    const conversationId = crypto.randomUUID();
    vi.mocked(api.conversations.list).mockResolvedValueOnce([{
      id: conversationId, projectId, title: 'Running render isolation', updatedAt: 2, messages: [],
    }]);
    vi.mocked(api.tasks.list).mockResolvedValue([{
      id: crypto.randomUUID(), conversationId, projectId, title: 'Running scheduled task',
      instructions: 'Keep task details live', origin: 'schedule', status: 'running',
      createdAt: '2026-09-30T00:00:00.000Z',
    }]);
    render(<App />);
    const taskStrip = await screen.findByRole('region', { name: '当前会话的任务' });
    fireEvent.click(within(taskStrip).getByRole('button'));
    expect(within(taskStrip).getAllByText('运行中').length).toBeGreaterThan(0);
    const composer = await screen.findByLabelText("向 GoodBuddy 提问");
    fireEvent.change(composer, { target: { value: 'Running render isolation' } });
    await waitFor(() => expect(screen.getByLabelText('加入待发送队列')).toBeEnabled());
    fireEvent.click(screen.getByLabelText('加入待发送队列'));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const requestId = run.mock.calls[0]![0].requestId;
    act(() => agentListener?.({ requestId, type: 'text', delta: 'Live response' }));
    await screen.findByText('Live response');
    act(() => agentListener?.({ requestId, type: 'checklist', checklist: {
      source: 'opencode', items: [{ content: 'Working while typing', status: 'in_progress' }],
    } }));
    await screen.findByText('Working while typing');
    expect(taskStrip).toBeVisible();
    historyRenderProbes.pane.mockClear();
    historyRenderProbes.task.mockClear();
    historyRenderProbes.checklist.mockClear();
    messageRenderProbe.mockClear();
    const storageReads = vi.spyOn(Storage.prototype, 'getItem');
    for (const value of ['a', 'ab', 'abc']) {
      fireEvent.change(composer, { target: { value } });
    }
    expect.soft(historyRenderProbes.pane).toHaveBeenCalledTimes(0);
    expect.soft(historyRenderProbes.task).toHaveBeenCalledTimes(0);
    expect.soft(historyRenderProbes.checklist).toHaveBeenCalledTimes(0);
    expect.soft(messageRenderProbe).toHaveBeenCalledTimes(0);
    expect.soft(storageReads.mock.calls.filter(([key]) => key === 'goodbuddy.conversations.v1')).toHaveLength(0);
    storageReads.mockRestore();
    act(() => agentListener?.({ requestId, type: 'text', delta: ' continues' }));
    // Streaming text re-renders only the message row, not the history pane.
    expect(await screen.findByText('Live response continues')).toBeInTheDocument();
    expect(historyRenderProbes.pane).toHaveBeenCalledTimes(0);
    expect(historyRenderProbes.checklist).toHaveBeenCalledTimes(0);
    expect(historyRenderProbes.task).toHaveBeenCalledTimes(0);
    act(() => agentListener?.({ requestId, type: 'checklist', checklist: {
      source: 'opencode', items: [{ content: 'Checklist updated live', status: 'in_progress' }],
    } }));
    await screen.findByText('Checklist updated live');
    expect(composer).toHaveValue('abc');
    fireEvent.click(screen.getByLabelText('停止生成'));
    await waitFor(() => expect(api.agent.cancel).toHaveBeenCalledWith(requestId));
  });

  it("keeps each conversation history window and reader position on warm switches without rerendering messages", async () => {
    const firstConversationId = "00000000-0000-4000-8000-000000000461";
    const secondConversationId = "00000000-0000-4000-8000-000000000462";
    const draftAttachment = {
      id: "00000000-0000-4000-8000-000000000463",
      name: "第一段草稿附件.md",
      size: 1_024,
      preview: "会话级草稿附件",
      kind: "text" as const,
    };
    vi.mocked(api.context.selectFiles).mockResolvedValueOnce([draftAttachment]);
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: firstConversationId,
        projectId,
        title: "第一段长会话",
        updatedAt: 1_775_000_000_002,
        messages: Array.from({ length: 161 }, (_, index) => ({
          id: `00000000-0000-4000-8100-${String(index).padStart(12, "0")}`,
          role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
          content: `第一段历史 ${String(index).padStart(3, "0")}`,
          reasoning: index === 159 ? "需要保留展开状态" : undefined,
          createdAt: 1_775_000_000_000 + index,
          state: "complete" as const,
        })),
      },
      {
        id: secondConversationId,
        projectId,
        title: "第二段会话",
        updatedAt: 1_775_000_000_001,
        messages: [
          {
            id: "00000000-0000-4000-8200-000000000001",
            role: "assistant",
            content: "第二段会话内容",
            createdAt: 1_775_000_000_001,
            state: "complete",
          },
        ],
      },
    ]);
    const { container } = render(<App />);

    expect(await screen.findByText("第一段历史 160")).toBeInTheDocument();
    const firstPane = container.querySelector<HTMLElement>(
      `[data-conversation-id="${firstConversationId}"]`,
    );
    // Windowed (PERF-14): the mounted rows stay bounded and keep their nodes.
    const mountedRows = firstPane?.querySelectorAll(".message").length ?? 0;
    expect(mountedRows).toBeGreaterThan(0);
    expect(mountedRows).toBeLessThan(80);
    const firstChat = firstPane?.querySelector<HTMLElement>(".chat");
    if (!firstChat) {
      throw new Error("Missing first chat scroll container");
    }
    const reasoningDetails =
      firstPane?.querySelector<HTMLDetailsElement>(".message-reasoning");
    if (!reasoningDetails) {
      throw new Error("Missing reasoning details");
    }
    reasoningDetails.open = true;
    Object.defineProperties(firstChat, {
      clientHeight: { configurable: true, value: 400 },
      scrollHeight: { configurable: true, value: 1_600 },
      scrollTop: { configurable: true, writable: true, value: 225 },
    });
    fireEvent.scroll(firstChat);
    messageRenderProbe.mockClear();
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "第一段会话草稿" },
    });
    expect(messageRenderProbe).not.toHaveBeenCalled();
    expect(firstPane?.querySelectorAll(".message")).toHaveLength(mountedRows);
    fireEvent.click(screen.getByLabelText("添加附件"));
    fireEvent.click(screen.getByText('添加文件'));
    expect(await screen.findByText(draftAttachment.name)).toBeInTheDocument();

    fireEvent.click(screen.getByText("第二段会话").closest("button")!);
    expect(await screen.findByText("第二段会话内容")).toBeInTheDocument();
    expect(screen.getByLabelText("向 GoodBuddy 提问")).toHaveValue("");
    expect(screen.queryByText(draftAttachment.name)).not.toBeInTheDocument();
    messageRenderProbe.mockClear();
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "第二段会话草稿" },
    });
    expect(messageRenderProbe).not.toHaveBeenCalled();
    expect(firstPane?.querySelectorAll(".message")).toHaveLength(mountedRows);
    const paneOrder = (): string[] =>
      [...container.querySelectorAll<HTMLElement>(".chat-history-pane")].map(
        (pane) => pane.dataset.conversationId ?? "",
      );
    const warmPaneOrder = paneOrder();
    fireEvent.click(screen.getByText("第一段长会话").closest("button")!);

    expect(await screen.findByText("第一段历史 160")).toBeInTheDocument();
    // Chromium resets scrollTop when React moves a kept pane; jsdom does not.
    expect(paneOrder()).toEqual(warmPaneOrder);
    const restoredFirstPane = container.querySelector<HTMLElement>(
      `[data-conversation-id="${firstConversationId}"]`,
    );
    expect(restoredFirstPane).toBe(firstPane);
    expect(restoredFirstPane?.querySelectorAll(".message")).toHaveLength(mountedRows);
    expect(restoredFirstPane?.querySelector(".chat")).toBe(firstChat);
    expect(firstChat.scrollTop).toBe(225);
    expect(reasoningDetails).toHaveAttribute("open");
    expect(screen.getByLabelText("向 GoodBuddy 提问")).toHaveValue(
      "第一段会话草稿",
    );
    expect(screen.getByText(draftAttachment.name)).toBeInTheDocument();
    messageRenderProbe.mockClear();
    historyRenderProbes.task.mockClear();
    historyRenderProbes.checklist.mockClear();
    fireEvent.click(screen.getByText("第二段会话").closest("button")!);
    await waitFor(() => expect(screen.getByLabelText("向 GoodBuddy 提问")).toHaveValue("第二段会话草稿"));
    fireEvent.click(screen.getByText("第一段长会话").closest("button")!);
    await waitFor(() => expect(screen.getByLabelText("向 GoodBuddy 提问")).toHaveValue("第一段会话草稿"));
    expect(messageRenderProbe).toHaveBeenCalledTimes(0);
    expect(historyRenderProbes.task).toHaveBeenCalledTimes(0);
    expect(historyRenderProbes.checklist).toHaveBeenCalledTimes(0);
    expect(firstChat.scrollTop).toBe(225);
    expect(reasoningDetails).toHaveAttribute('open');
    historyRenderProbes.pane.mockClear();
    fireEvent.change(screen.getByLabelText('向 GoodBuddy 提问'), { target: { value: 'Warm cached draft' } });
    expect(historyRenderProbes.pane).toHaveBeenCalledTimes(0);
  }, 15_000);

  it("requires an accessible confirmation before permanently deleting a conversation", async () => {
    render(<App />);
    const menuTrigger = screen.getByLabelText("更多会话操作 新对话");
    fireEvent.click(menuTrigger);
    const deleteTrigger = screen.getByRole("menuitem", {
      name: "删除对话 新对话",
    });
    fireEvent.click(deleteTrigger);

    const dialog = screen.getByRole("alertdialog", {
      name: "确认永久删除对话 新对话",
    });
      expect(dialog).not.toHaveTextContent("将永久删除此会话的全部内容");
    const cancel = screen.getByRole("button", {
      name: "取消删除对话 新对话",
    });
    expect(cancel).toHaveFocus();

    expect(fireEvent.keyDown(dialog, { key: "Tab" })).toBe(true);
    expect(cancel).toHaveFocus();
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() =>
      expect(
        screen.getByRole("menuitem", { name: "删除对话 新对话" }),
      ).toHaveFocus(),
    );
    expect(
      screen.queryByRole("alertdialog", {
        name: "确认永久删除对话 新对话",
      }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("menuitem", { name: "删除对话 新对话" }));
    fireEvent.click(
      screen.getByRole("button", {
        name: "确认永久删除对话 新对话",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("alertdialog", {
          name: "确认永久删除对话 新对话",
        }),
      ).not.toBeInTheDocument(),
    );
    expect(api.conversations.deleteLocal).toHaveBeenCalledWith(
      expect.any(String),
    );
  });

  it("keeps a local conversation visible when deleting its persisted record fails", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000431";
    const title = "删除失败时保留的本地会话";
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: conversationId,
        projectId,
        title,
        updatedAt: 1_775_000_000_000,
        messages: [
          {
            id: "00000000-0000-4000-8000-000000000432",
            role: "assistant",
            content: "需要保留的消息",
            createdAt: 1_775_000_000_000,
            state: "complete",
          },
        ],
      },
    ]);
    vi.mocked(api.conversations.deleteLocal).mockRejectedValueOnce(
      new Error("delete failed"),
    );
    render(<App />);

    fireEvent.click(await screen.findByLabelText(`更多会话操作 ${title}`));
    fireEvent.click(screen.getByRole("menuitem", { name: `删除对话 ${title}` }));
    fireEvent.click(
      screen.getByRole("button", {
        name: `确认永久删除对话 ${title}`,
      }),
    );

    await waitFor(() =>
      expect(api.conversations.deleteLocal).toHaveBeenCalledWith(
        conversationId,
      ),
    );
    expect(
      await screen.findByText("删除本地会话失败，已保留当前对话"),
    ).toBeInTheDocument();
    expect(screen.getByText("需要保留的消息")).toBeInTheDocument();
    const dialog = screen.getByRole("alertdialog", {
      name: `确认永久删除对话 ${title}`,
    });
    expect(dialog).toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(
      await screen.findByLabelText(`更多会话操作 ${title}`),
    ).toBeInTheDocument();
  });

  it("keeps a conversation when cancelling its active task fails", async () => {
    vi.mocked(api.agent.cancel).mockRejectedValueOnce(
      new Error("cancel failed"),
    );
    render(<App />);
    const title = "取消失败时保留会话";

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: title },
    });
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());

    fireEvent.click(await screen.findByLabelText(`更多会话操作 ${title}`));
    fireEvent.click(screen.getByRole("menuitem", { name: `删除对话 ${title}` }));
    const confirm = screen.getByRole("button", {
      name: `确认永久删除对话 ${title}`,
    });
    fireEvent.click(confirm);

    await waitFor(() => expect(api.agent.cancel).toHaveBeenCalledOnce());
    expect(
      await screen.findByText("停止会话中的运行任务失败，尚未删除对话"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("alertdialog", {
        name: `确认永久删除对话 ${title}`,
      }),
    ).toBeInTheDocument();
    await waitFor(() => expect(confirm).toBeEnabled());

    vi.mocked(api.agent.cancel).mockResolvedValueOnce();
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(
        screen.queryByRole("alertdialog", {
          name: `确认永久删除对话 ${title}`,
        }),
      ).not.toBeInTheDocument(),
    );
  });

  it("renders streamed reasoning, text, and tools in event order", async () => {
    render(<App />);

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "帮我分析项目" },
    });
    await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
    fireEvent.click(screen.getByLabelText("发送"));

    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    expect(request?.prompt).toBe("帮我分析项目");
    // The renderer always sends the concrete model it resolved from the layers.
    expect(request?.runtimeSelection).toEqual({
      provider: "model",
      profileId: modelProfileId,
    });
    expect(
      screen
        .getByRole("status", { name: "正在准备请求" })
        .querySelector(".message__status-dot"),
    ).not.toHaveClass("message__status-dot--active");
    const userMessage = screen
      .getAllByText("帮我分析项目")
      .map((element) => element.closest("article"))
      .find((element) => element?.classList.contains("message--user"));
    expect(userMessage).toHaveClass("message--user");

    act(() => {
      if (!request) {
        throw new Error("Missing request");
      }
      agentListener?.({
        requestId: request.requestId,
        type: "text",
        delta: "这是",
      });
      agentListener?.({
        requestId: request.requestId,
        type: "text",
        delta: "回答内容",
      });
      agentListener?.({
        requestId: request.requestId,
        type: "reasoning",
        delta: "先检查项目结构",
      });
    });

    expect(await screen.findByText("这是回答内容")).toBeInTheDocument();
    const streamingReasoning = screen.getByText("正在推理").closest("details");
    expect(streamingReasoning).toHaveAttribute("open");
    expect(screen.getByText("先检查项目结构")).toBeInTheDocument();
    const reasoningContent = streamingReasoning!.querySelector<HTMLElement>(
      ".message-reasoning__content",
    );
    if (!reasoningContent) {
      throw new Error("Missing reasoning content");
    }
    const reasoningScrollTo = vi.fn();
    reasoningContent.scrollTo = reasoningScrollTo;
    Object.defineProperty(reasoningContent, "scrollHeight", {
      configurable: true,
      value: 640,
    });

    act(() => {
      if (!request) {
        throw new Error("Missing request");
      }
      agentListener?.({
        requestId: request.requestId,
        type: "reasoning",
        delta: "，再确认依赖",
      });
    });

    expect(await screen.findByText("先检查项目结构，再确认依赖")).toBeInTheDocument();
    expect(reasoningScrollTo).toHaveBeenLastCalledWith({
      top: 640,
      behavior: "auto",
    });

    act(() => {
      if (!request) {
        throw new Error("Missing request");
      }
      agentListener?.({
        requestId: request.requestId,
        type: "tool",
        callId: "call-1",
        name: "read",
        state: "running",
        summary: "OpenCode 工具：read",
        input: '{"path":"README.md"}',
      });
      agentListener?.({
        requestId: request.requestId,
        type: "tool",
        callId: "call-2",
        name: "grep",
        state: "completed",
        summary: "OpenCode 工具：grep",
        input: '{"pattern":"runtime"}',
        output: "src/main/agent/runtime.ts",
      });
      agentListener?.({
        requestId: request.requestId,
        type: "reasoning",
        delta: "再检查关键文件",
      });
      agentListener?.({
        requestId: request.requestId,
        type: "text",
        delta: "最终结论",
      });
      agentListener?.({
        requestId: request.requestId,
        type: "tool",
        callId: "call-1",
        name: "read",
        state: "completed",
        summary: "OpenCode 工具：read",
        input: '{"path":"README.md"}',
        output: "README contents\nAuthorization: Bearer visible-token",
      });
    });

    const assistantArticle = screen.getByText("最终结论").closest("article");
    const orderedBlocks = [
      ...assistantArticle!.querySelectorAll(".message-blocks > *"),
    ].map((element) => element.textContent);
    expect(orderedBlocks).toEqual([
      expect.stringContaining("这是回答内容"),
      expect.stringContaining("先检查项目结构"),
      expect.stringContaining("read"),
      expect.stringContaining("再检查关键文件"),
      expect.stringContaining("最终结论"),
    ]);
    expect(screen.queryByText("OpenCode 工具：read")).not.toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "工具执行，共 2 项" }),
    ).toBeInTheDocument();
    const readTool = screen.getByText("read").closest("details");
    const rawToolOutput =
      "README contents\nAuthorization: Bearer visible-token";
    expect(readTool).not.toHaveAttribute("open");
    expect(
      screen.getByText((_, element) => element?.textContent === rawToolOutput),
    ).not.toBeVisible();
    fireEvent.click(screen.getByText("read").closest("summary")!);
    expect(readTool).toHaveAttribute("open");
    expect(within(readTool!).getByText("调用参数", { selector: "summary" })).toBeVisible();
    expect(
      within(readTool!).getByText(
        (_, element) => element?.textContent === rawToolOutput,
      ),
    ).toBeVisible();
    const activeReasoning = screen.getAllByText("正在推理");
    fireEvent.click(within(readTool!).getByRole("button", { name: "复制执行结果" }));
    await waitFor(() => expect(api.clipboard.writeText).toHaveBeenCalledWith(rawToolOutput));
    expect(await screen.findByText("已复制工具详情")).toBeVisible();
    expect(activeReasoning).toHaveLength(2);
    for (const reasoning of activeReasoning) {
      expect(reasoning.closest("details")).toHaveAttribute("open");
    }

    act(() => {
      if (!request) {
        throw new Error("Missing request");
      }
      agentListener?.({
        requestId: request.requestId,
        type: "done",
      });
    });

    const completedReasoning = await screen.findAllByText("推理过程");
    expect(completedReasoning).toHaveLength(2);
    for (const reasoning of completedReasoning) {
      expect(reasoning.closest("details")).not.toHaveAttribute("open");
    }
    expect(screen.getByLabelText("项目：默认项目")).toHaveClass("scope-badge");
  });

  it("keeps every activity detail in a long tool chain", async () => {
    render(<App />);

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "执行长工具链" },
    });
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }

    act(() => {
      for (let index = 0; index < 501; index += 1) {
        agentListener?.({
          requestId: request.requestId,
          type: "tool",
          callId: `call-${index + 1}`,
          name: index === 500 ? `read${"长".repeat(300)}` : "read",
          state: "completed",
          summary:
            index === 500
              ? `OpenCode 工具：read 501 ${"详情".repeat(2_100)}`
              : `OpenCode 工具：read ${index + 1}`,
        });
      }
    });

    expect(
      screen.getByRole("region", { name: "工具执行，共 501 项" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        "活动记录过多，后续详情未在本地保留；Runtime 任务仍继续执行",
      ),
    ).not.toBeInTheDocument();
    await waitFor(
      () => {
        const saved = savedActivity;
        expect(saved.filter((record) => record.kind === "tool")).toHaveLength(
          501,
        );
        const lastTool = saved.find((record) => record.callId === "call-501");
        expect(lastTool?.detail.length).toBeGreaterThan(4_000);
        expect(lastTool?.title).toHaveLength(240);
      },
      { timeout: 3_000 },
    );
  });

  it("keeps adjacent streamed text blocks exact in StrictMode", async () => {
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    );

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "读取验收标记" },
    });
    await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
    fireEvent.click(screen.getByLabelText("发送"));

    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }
    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "text",
        delta: "GO",
      });
      agentListener?.({
        requestId: request.requestId,
        type: "text",
        delta: "ODBUDDY_REMOTE_TOOL_4C6B9D8A",
      });
    });

    const expected = "GOODBUDDY_REMOTE_TOOL_4C6B9D8A";
    const text = await screen.findByText(expected);
    const assistantArticle = text.closest("article");
    expect(assistantArticle).not.toBeNull();
    expect(
      assistantArticle!.querySelectorAll(".message-blocks > .message__content"),
    ).toHaveLength(1);
    expect(
      assistantArticle!.querySelector(".message-blocks"),
    ).toHaveTextContent(expected);

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "done",
      });
    });
  });

  it("persists only the changed conversation and streamed assistant message", async () => {
    const activeConversationId = "00000000-0000-4000-8000-000000000441";
    const activeMessageId = "00000000-0000-4000-8000-000000000442";
    const unrelatedConversationId = "00000000-0000-4000-8000-000000000443";
    const unrelatedMessageId = "00000000-0000-4000-8000-000000000444";
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: activeConversationId,
        projectId,
        title: "增量持久化会话",
        updatedAt: 1_775_000_000_002,
        messages: [
          {
            id: activeMessageId,
            role: "assistant",
            content: "原有消息",
            createdAt: 1_775_000_000_002,
            state: "complete",
          },
        ],
      },
      {
        id: unrelatedConversationId,
        projectId,
        title: "无关会话",
        updatedAt: 1_775_000_000_001,
        messages: [
          {
            id: unrelatedMessageId,
            role: "assistant",
            content: "不应重复保存",
            createdAt: 1_775_000_000_001,
            state: "complete",
          },
        ],
      },
    ]);
    render(<App />);
    expect(await screen.findByText("原有消息")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "只更新当前会话" },
    });
    await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }
    await waitFor(() => expect(api.conversations.saveLocal).toHaveBeenCalled());
    vi.mocked(api.conversations.saveLocal).mockClear();

    const fullOutput = `streamed ${"x".repeat(1_000_001)} tail`;
    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "text",
        delta: fullOutput,
      });
    });

    await waitFor(
      () => {
        const batch = vi
          .mocked(api.conversations.saveLocal)
          .mock.calls.at(-1)?.[0];
        expect(batch).toHaveLength(1);
        expect(batch?.[0]?.header.id).toBe(activeConversationId);
        expect(batch?.[0]?.messages).toEqual([
          expect.objectContaining({
            role: "assistant",
            content: fullOutput,
            state: "streaming",
          }),
        ]);
        expect(
          batch?.some((entry) => entry.header.id === unrelatedConversationId),
        ).toBe(false);
        expect(
          batch
            ?.flatMap((entry) => entry.messages)
            .some(
              (message) =>
                message.id === activeMessageId ||
                message.id === unrelatedMessageId ||
                message.role === "user",
            ),
        ).toBe(false);
      },
      { timeout: 2_000 },
    );
  });

  it("flushes pending local conversation changes before quit", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000445";
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: conversationId,
        projectId,
        title: "退出持久化会话",
        updatedAt: 1_775_000_000_000,
        messages: [
          {
            id: "00000000-0000-4000-8000-000000000446",
            role: "assistant",
            content: "已有内容",
            createdAt: 1_775_000_000_000,
            state: "complete",
          },
        ],
      },
    ]);
    render(<App />);
    expect(await screen.findByText("已有内容")).toBeInTheDocument();
    vi.mocked(api.conversations.saveLocal).mockClear();

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "退出前必须保存" },
    });
    await clickSendWhenReady();
    expect(await screen.findByText("退出前必须保存")).toBeInTheDocument();
    if (!beforeQuitListener) {
      throw new Error("Missing before-quit persistence listener");
    }

    await act(async () => beforeQuitListener?.());

    expect(api.conversations.saveLocal).toHaveBeenCalledWith([
      expect.objectContaining({
        header: expect.objectContaining({ id: conversationId }),
        messages: expect.arrayContaining([
          expect.objectContaining({
            role: "user",
            content: "退出前必须保存",
            state: "complete",
          }),
        ]),
      }),
    ]);
  });

  it("uses normal quit persistence even with an unsent composer draft", async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), { target: { value: "keep this unsent draft" } });
    await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
    await act(async () => { await beforeQuitListener!(); });
    expect(screen.getByLabelText("向 GoodBuddy 提问")).toHaveValue('keep this unsent draft');
  });

  it("replaces the direct-model thinking status with real reasoning", async () => {
    render(<App />);

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "分析这个问题" },
    });
    const send = await screen.findByLabelText("发送");
    await waitFor(() => expect(send).toBeEnabled());
    fireEvent.click(send);
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "status",
        message: "deepseek-v4-flash 正在思考",
      });
    });
    expect(screen.getByText("deepseek-v4-flash 正在思考")).toBeInTheDocument();

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "reasoning",
        delta: "正在分析真实推理内容",
      });
    });

    expect(await screen.findByText("正在分析真实推理内容")).toBeVisible();
    expect(
      screen.queryByText("deepseek-v4-flash 正在思考"),
    ).not.toBeInTheDocument();
    expect(screen.getByText("正在推理").closest("details")).toHaveAttribute(
      "open",
    );
  });

  it.each(["done", "cancelled", "failed"] as const)("keeps runtime checklists request-scoped and persisted after %s, including explicit clears", async (outcome) => {
    render(<App />);
    const send = async (text: string, count: number) => {
      fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), { target: { value: text } });
      await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
      fireEvent.click(screen.getByLabelText("发送"));
      await waitFor(() => expect(run).toHaveBeenCalledTimes(count));
      return run.mock.calls[count - 1]![0].requestId;
    };
    const requestId = await send("清单第一轮", 1);
    const checklist = { source: "opencode" as const, items: [{ content: "尚未完成的工作", status: "pending" as const }] };
    act(() => agentListener?.({ requestId, type: "checklist", checklist }));
    expect(screen.getByRole("button", { name: /执行清单/ })).toHaveTextContent("已完成 0/1");
    expect(screen.getByLabelText("停止生成")).toBeInTheDocument();
    act(() => agentListener?.({ requestId, type: "text", delta: "仍在正常输出" }));
    act(() => agentListener?.(outcome === "done"
      ? { requestId, type: "done" }
      : { requestId, type: "error", status: outcome, message: outcome === "cancelled" ? "已取消" : "执行失败" }));
    expect(screen.getByRole("button", { name: /执行清单/ })).toHaveTextContent("已完成 0/1");
    await waitFor(() => expect(api.conversations.saveLocal).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ messages: expect.arrayContaining([expect.objectContaining({ runtimeChecklist: checklist, state: outcome === "done" ? "complete" : "error" })]) })
    ])));
    const nextId = await send("清单第二轮", 2);
    expect(screen.queryByRole("button", { name: /执行清单/ })).not.toBeInTheDocument();
    act(() => agentListener?.({ requestId, type: "checklist", checklist }));
    expect(screen.queryByRole("button", { name: /执行清单/ })).not.toBeInTheDocument();
    act(() => agentListener?.({ requestId: nextId, type: "checklist", checklist }));
    expect(screen.getByRole("button", { name: /执行清单/ })).toBeVisible();
    const empty = { source: "opencode" as const, items: [] };
    act(() => agentListener?.({ requestId: nextId, type: "checklist", checklist: empty }));
    expect(screen.queryByRole("button", { name: /执行清单/ })).not.toBeInTheDocument();
    act(() => agentListener?.({ requestId: nextId, type: "done" }));
    await waitFor(() => expect(api.conversations.saveLocal).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ messages: expect.arrayContaining([expect.objectContaining({ runtimeChecklist: empty, state: "complete" })]) })
    ])));
  });

  it.each([false, true])("restores saved runtime checklists without a Task (remote=%s)", async (remote) => {
    vi.mocked(api.conversations.list).mockResolvedValue([{
      id: "00000000-0000-4000-8000-000000000881", projectId: project.id,
      title: "Saved checklist", updatedAt: Date.now(),
      ...(remote ? { remote: { channel: "weixin" as const, accountDisplay: "sender", conversationType: "direct" as const } } : {}),
      messages: [{
        id: "00000000-0000-4000-8000-000000000882", role: "assistant", content: "Saved reply",
        createdAt: Date.now(), state: "error", status: "已取消",
        runtimeChecklist: { source: "continue", items: [{ content: "Saved unfinished item", status: "pending" }] }
      }]
    }]);
    render(<App />);
    const toggle = await screen.findByRole("button", { name: /执行清单/ });
    expect(toggle).toHaveTextContent("已完成 0/1");
    expect(toggle).toHaveTextContent("已取消");
    fireEvent.click(toggle);
    expect(screen.getByText("Saved unfinished item")).toBeVisible();
    expect(document.querySelector(".conversation-task-strip")).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });

  it("does not revive a recovered checklist when a new local request starts", async () => {
    const messageId = "00000000-0000-4000-8000-000000000883";
    vi.mocked(api.conversations.list).mockResolvedValue([{
      id: "00000000-0000-4000-8000-000000000884", projectId: project.id,
      title: "Recovered checklist", updatedAt: Date.now(),
      activeRequest: { requestId: "00000000-0000-4000-8000-000000000885", messageId, questions: [] },
      messages: [{ id: messageId, role: "assistant", content: "Previous result", createdAt: 1, state: "complete",
        runtimeChecklist: { source: "opencode", items: [{ content: "Old unfinished item", status: "pending" }] }
      }]
    }]);
    render(<App />);
    await screen.findByRole("button", { name: /执行清单/ });
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), { target: { value: "New request" } });
    await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(screen.queryByRole("button", { name: /执行清单/ })).not.toBeInTheDocument();
    const requestId = run.mock.calls[0]![0].requestId;
    act(() => agentListener?.({ requestId, type: "checklist", checklist: {
      source: "continue", items: [{ content: "Current request item", status: "pending" }]
    } }));
    fireEvent.click(screen.getByRole("button", { name: /执行清单/ }));
    expect(screen.getByText("Current request item")).toBeVisible();
    expect(screen.queryByText("Old unfinished item")).not.toBeInTheDocument();
    act(() => agentListener?.({ requestId, type: "done" }));
    expect(screen.getByText("Current request item")).toBeVisible();
  });

  it("keeps request status truthful through retry, progress, and completion", async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "检查请求状态" },
    });
    await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]![0];
    const retry = "OpenCode 等待第 2 次重试（计划 12:34:56）：HTTP 503";
    expect(screen.getByRole("status", { name: "正在准备请求" })).toBeVisible();
    act(() => agentListener?.({
      requestId: request.requestId, type: "status", message: retry,
    }));
    const footer = screen.getByRole("status", { name: retry });
    expect(footer).toBeVisible();
    expect(footer.querySelector(".message__status-dot--active")).toBeNull();
    expect(screen.queryByText("正在准备请求")).not.toBeInTheDocument();
    act(() => agentListener?.({
      requestId: request.requestId, type: "text", delta: "恢复后的实际回复",
    }));
    expect(await screen.findByRole("status", { name: "等待后续进展" })).toBeVisible();
    expect(screen.queryByText(retry)).not.toBeInTheDocument();
    act(() => agentListener?.({
      requestId: request.requestId, type: "done",
    }));
    expect(screen.queryByText("等待后续进展")).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "任务执行完成" })).toBeVisible();
    act(() => agentListener?.({
      requestId: request.requestId, type: "status", message: retry,
    }));
    expect(screen.queryByText(retry)).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "任务执行完成" })).toBeVisible();
  });

  it("updates context usage after model responses and keeps compression status", async () => {
    const settings = await api.settings.getRuntime();
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      provider: "model",
      modelProfiles: settings.modelProfiles.map((profile) => ({
        ...profile,
        contextWindowTokens: 32_000,
      })),
      contextCompression: {
        enabled: true,
        triggerTokens: 200_000,
        recentRawTokens: 32_000,
        modelSource: { kind: "current" },
        summaryPrompt: "Preserve important facts.",
      },
    });
    render(<App />);

    await screen.findByLabelText("向 GoodBuddy 提问");
    expect(
      screen.queryByRole("progressbar", {
        name: "当前上下文使用量",
      }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("只读问答，不修改文件")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("向 GoodBuddy 提问"))
      .toHaveAttribute("placeholder", expect.stringContaining("Ctrl+Shift+Space 快捷唤起")));

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "中".repeat(1_000) },
    });
    expect(
      screen.queryByRole("progressbar", {
        name: "当前上下文使用量",
      }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "context-metrics",
        contextTokens: 22_000,
        effectiveTriggerTokens: 20_000,
        contextWindowTokens: 32_000,
        compressionEnabled: true,
        source: "provider",
      });
    });
    expect(
      screen.getByText("当前上下文 22.0K / 32.0K · 69%"),
    ).toBeInTheDocument();

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "context-compression",
        scope: "conversation",
        state: "started",
        estimatedBeforeTokens: 22_000,
        effectiveTriggerTokens: 20_000,
        contextWindowTokens: 32_000,
        recentRawTokens: 32_000,
        coveredMessageCount: 2,
      });
    });
    expect(screen.getByText("正在压缩较早对话…")).toBeInTheDocument();

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "status",
        message: "sonnet-5 请求处理中",
      });
    });
    expect(screen.getByText("正在压缩较早对话…")).toBeInTheDocument();
    expect(screen.queryByText("sonnet-5 请求处理中")).not.toBeInTheDocument();

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "context-compression",
        scope: "conversation",
        state: "completed",
        estimatedBeforeTokens: 22_000,
        estimatedAfterTokens: 9_000,
        effectiveTriggerTokens: 20_000,
        contextWindowTokens: 32_000,
        recentRawTokens: 32_000,
        coveredMessageCount: 2,
        summaryTokens: 1_000,
      });
    });

    expect(
      screen.getByText("已压缩较早对话 · ≈22.0K → ≈9.0K"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("当前上下文 ≈9.0K / 32.0K · 28%"),
    ).toBeInTheDocument();

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "context-compression",
        scope: "agent-run",
        state: "started",
        estimatedBeforeTokens: 24_000,
        effectiveTriggerTokens: 20_000,
        contextWindowTokens: 32_000,
        recentRawTokens: 4_000,
        compressionCount: 1,
      });
    });
    expect(screen.getByText("正在整理 Agent 执行上下文…")).toBeInTheDocument();

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "context-compression",
        scope: "agent-run",
        state: "completed",
        estimatedBeforeTokens: 24_000,
        estimatedAfterTokens: 11_000,
        effectiveTriggerTokens: 20_000,
        contextWindowTokens: 32_000,
        recentRawTokens: 4_000,
        compressionCount: 2,
      });
    });
    expect(
      screen.getByText(
        "Agent 执行期间已压缩上下文 2 次 · ≈24.0K → ≈11.0K",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("已压缩较早对话 · ≈22.0K → ≈9.0K"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("当前上下文 ≈9.0K / 32.0K · 28%"),
    ).toBeInTheDocument();

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "context-compression",
        scope: "conversation",
        state: "completed",
        estimatedBeforeTokens: 24_000,
        estimatedAfterTokens: 8_500,
        effectiveTriggerTokens: 20_000,
        contextWindowTokens: 32_000,
        recentRawTokens: 4_000,
        coveredMessageCount: 4,
      });
    });
    expect(
      screen.getByText(
        "Agent 执行期间已压缩上下文 2 次 · ≈24.0K → ≈11.0K",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("已压缩较早对话 · ≈24.0K → ≈8.5K"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("当前上下文 ≈8.5K / 32.0K · 27%"),
    ).toBeInTheDocument();
    // Each divider stays where its compression started: the conversation
    // compression began before the reply, the Agent one during it.
    expect(
      Array.from(
        document.querySelectorAll(".context-compression-event__label"),
      ).map((element) => element.textContent),
    ).toEqual([
      "已压缩较早对话 · ≈24.0K → ≈8.5K",
      "Agent 执行期间已压缩上下文 2 次 · ≈24.0K → ≈11.0K",
    ]);
    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "done",
      });
    });
    expect(
      screen.getByText(
        "Agent 执行期间已压缩上下文 2 次 · ≈24.0K → ≈11.0K",
      ),
    ).toBeInTheDocument();
  });

  it("measures the context ring against the compression line, not the event's trigger", async () => {
    const settings = await api.settings.getRuntime();
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      provider: "model",
      modelProfiles: settings.modelProfiles.map((profile) => ({
        ...profile,
        contextWindowTokens: undefined,
      })),
      contextCompression: {
        enabled: true,
        triggerTokens: 12_000,
        recentRawTokens: 4_000,
        modelSource: { kind: "current" },
        summaryPrompt: "Preserve important facts.",
      },
    });
    render(<App />);

    fireEvent.change(await screen.findByLabelText("向 GoodBuddy 提问"), {
      target: { value: "检查上下文显示" },
    });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }
    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "context-metrics",
        contextTokens: 22_000,
        effectiveTriggerTokens: 20_000,
        compressionEnabled: true,
        source: "provider",
      });
    });

    expect(
      screen.getByText("当前上下文 22.0K · 压缩线 12.0K"),
    ).toBeInTheDocument();
    // With auto-compression on, 100% means the configured compression line
    // (12K here); past it the number keeps counting while the ring stays full.
    expect(
      screen.getByRole("progressbar", {
        name: "当前上下文使用量",
      }),
    ).toHaveAttribute("aria-valuemax", "12000");
    expect(screen.getByText("183%")).toBeInTheDocument();
    expect(screen.queryByText("110%")).not.toBeInTheDocument();

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "context-compression",
        scope: "conversation",
        state: "completed",
        estimatedBeforeTokens: 22_000,
        estimatedAfterTokens: 9_400,
        effectiveTriggerTokens: 20_000,
        recentRawTokens: 4_000,
        coveredMessageCount: 2,
      });
    });

    expect(
      screen.getByText("当前上下文 ≈9.4K · 压缩线 12.0K"),
    ).toBeInTheDocument();
    expect(screen.getByText("78%")).toBeInTheDocument();
    expect(
      screen.queryByText("当前上下文 22.0K · 压缩线 12.0K"),
    ).not.toBeInTheDocument();
  });

  it.each([
    ["deepseek-harness", true, "12000", "75%"],
    ["deepseek-harness", false, "32000", "28%"],
    ["continue", true, "12000", "75%"],
    ["continue", false, "32000", "28%"],
  ] as const)("scales the %s context ring with auto compression %s to %s tokens", async (provider, enabled, scale, percent) => {
    const settings = await api.settings.getRuntime();
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      modelProfiles: settings.modelProfiles.map((profile) => ({
        ...profile,
        contextWindowTokens: 32_000,
      })),
      contextCompression: {
        enabled,
        triggerTokens: 12_000,
        recentRawTokens: 4_000,
        modelSource: { kind: "current" },
        summaryPrompt: "Preserve important facts.",
      },
    });
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: "00000000-0000-4000-8000-000000000741",
        projectId,
        runtimeSelection: {
          provider,
          model: { kind: "profile", profileId: modelProfileId },
        },
        contextMetrics: {
          runtimeSelectionKey: `${provider}:${modelProfileId}`,
          contextTokens: 9_000,
          source: "provider",
          basis: "model-call",
        },
        title: "圆环刻度对话",
        updatedAt: 1,
        messages: [
          {
            id: "00000000-0000-4000-8000-000000000742",
            role: "assistant",
            content: "圆环刻度消息",
            createdAt: 1,
            state: "complete",
          },
        ],
      },
    ]);
    render(<App />);

    expect(
      await screen.findByRole("progressbar", { name: "当前上下文使用量" }),
    ).toHaveAttribute("aria-valuemax", scale);
    expect(screen.getByText(percent)).toBeInTheDocument();
  });

  it("shows no compression line in the context ring for OpenCode on its own configuration", async () => {
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: "00000000-0000-4000-8000-000000000743",
        projectId,
        runtimeSelection: {
          provider: "opencode",
          model: { kind: "runtime-config" },
        },
        contextMetrics: {
          runtimeSelectionKey: "opencode:runtime-config",
          contextTokens: 9_000,
          source: "provider",
          basis: "model-call",
        },
        title: "自带配置对话",
        updatedAt: 1,
        messages: [
          {
            id: "00000000-0000-4000-8000-000000000744",
            role: "assistant",
            content: "自带配置消息",
            createdAt: 1,
            state: "complete",
          },
        ],
      },
    ]);
    render(<App />);

    expect(await screen.findByText(/当前上下文/u)).toBeInTheDocument();
    expect(
      screen.queryByRole("progressbar", { name: "当前上下文使用量" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/自动压缩线/u)).not.toBeInTheDocument();
  });

  it("updates the composer compression line immediately after settings change", async () => {
    const settings = await api.settings.getRuntime();
    const initialSettings = {
      ...settings,
      provider: "model" as const,
      modelProfiles: settings.modelProfiles.map((profile) => ({
        ...profile,
        contextWindowTokens: undefined,
      })),
      contextCompression: {
        enabled: true,
        triggerTokens: 20_000,
        recentRawTokens: 4_000,
        modelSource: { kind: "current" as const },
        summaryPrompt: "Preserve important facts.",
      },
    };
    vi.mocked(api.settings.getRuntime)
      .mockResolvedValueOnce(initialSettings)
      .mockResolvedValueOnce(initialSettings);
    vi.mocked(api.settings.updateRuntime).mockImplementationOnce(
      async (input) => ({
        ...initialSettings,
        contextCompression:
          input.contextCompression ?? initialSettings.contextCompression,
      }),
    );
    render(<App />);

    fireEvent.change(await screen.findByLabelText("向 GoodBuddy 提问"), {
      target: { value: "检查压缩线设置刷新" },
    });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }
    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "context-metrics",
        contextTokens: 9_000,
        effectiveTriggerTokens: 20_000,
        compressionEnabled: true,
        source: "provider",
      });
    });
    expect(
      screen.getByText("当前上下文 9.0K · 压缩线 20.0K"),
    ).toBeInTheDocument();
    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "done",
      });
    });

    fireEvent.click(screen.getByRole("button", { name: /^设置$/u }));
    await screen.findByRole("heading", { name: "设置中心" });
    fireEvent.click(screen.getByRole("tab", { name: "上下文控制" }));
    const trigger = await screen.findByLabelText("压缩触发阈值");
    fireEvent.change(trigger, { target: { value: "12000" } });
    fireEvent.click(screen.getByRole("button", { name: "保存设置" }));
    await waitFor(() =>
      expect(api.settings.updateRuntime).toHaveBeenCalledWith(
        expect.objectContaining({
          contextCompression: expect.objectContaining({
            triggerTokens: 12_000,
          }),
        }),
      ),
    );

    fireEvent.click(screen.getByRole("button", { name: "对话" }));
    expect(
      await screen.findByText("当前上下文 9.0K · 压缩线 12.0K"),
    ).toBeInTheDocument();
  });

  it("guards sidebar navigation away from dirty Settings drafts", async () => {
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: '设置' }));
    await screen.findByRole("heading", { name: "设置中心" });
    fireEvent.click(screen.getByRole("tab", { name: "平台功能" }));
    fireEvent.change(await screen.findByLabelText("默认工作区目录"), {
      target: { value: "C:\\Unsaved from App" },
    });
    const knowledgeNavigation = screen.getByRole("button", {
      name: "知识库",
    });
    fireEvent.click(knowledgeNavigation);

    expect(screen.getByRole("heading", { name: "设置中心" })).toBeVisible();
    expect(screen.getAllByRole("alert").some((alert) =>
      alert.textContent?.includes("当前设置有未保存更改")
    )).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "放弃更改并关闭" }));
    expect(
      await screen.findByRole("heading", { name: "知识库" }),
    ).toBeVisible();
    await waitFor(() => expect(knowledgeNavigation).toHaveFocus());
  });

  it("restores focus outside Settings after closing the modal", async () => {
    render(<App />);

    await screen.findByLabelText("向 GoodBuddy 提问");
    const settingsTrigger = screen.getByRole("button", {
      name: /^设置$/u,
    });
    fireEvent.click(settingsTrigger);
    await screen.findByRole("heading", { name: "设置中心" });

    fireEvent.click(screen.getByRole("button", { name: "关闭设置" }));

    await waitFor(() => expect(settingsTrigger).toHaveFocus());
  });

  it.each([
    ["chat", "对话"],
    ["knowledge", "知识库"],
    ["activity", "运行记录"],
  ])("preserves the %s workspace underneath Settings", async (route, label) => {
    render(<App />);
    const composer = await screen.findByLabelText("向 GoodBuddy 提问");
    fireEvent.change(composer, { target: { value: "Keep this workspace draft" } });
    fireEvent.click(screen.getByRole("button", { name: label }));
    const workspace = document.querySelector(`[data-route="${route}"]`)!;
    workspace.scrollTop = 120;
    const trigger = screen.getByRole("button", { name: /^设置$/u });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "设置中心" });
    expect(dialog.parentElement?.parentElement).toBe(document.body);
    expect(document.querySelector(".app-shell")).toHaveProperty("inert", true);
    expect(workspace).not.toHaveAttribute("hidden");
    expect(document.querySelector(`[data-route="${route}"]`)).toBe(workspace);
    fireEvent.mouseDown(dialog.parentElement!);
    fireEvent.click(dialog.parentElement!);
    expect(dialog).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "关闭设置" })).toHaveFocus();
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(dialog).not.toBeInTheDocument();
    expect(document.querySelector(".app-shell")).toHaveProperty("inert", false);
    expect(workspace).not.toHaveAttribute("hidden");
    expect(workspace.scrollTop).toBe(120);
    fireEvent.click(screen.getByRole("button", { name: "对话" }));
    expect(screen.getByLabelText("向 GoodBuddy 提问")).toBe(composer);
    expect(composer).toHaveValue("Keep this workspace draft");
  });

  it("focuses the Composer after closing automatically opened Settings", async () => {
    vi.mocked(api.agent.getStatus).mockResolvedValueOnce({
      id: "setup",
      label: "未配置",
      available: false,
      supportsToolExecution: false,
      detail: "尚未配置 Runtime",
    });
    render(<App />);

    await screen.findByRole("heading", { name: "设置中心" });
    const composer = screen.getByLabelText("向 GoodBuddy 提问");
    fireEvent.click(screen.getByRole("button", { name: "关闭设置" }));

    await waitFor(() => expect(composer).toHaveFocus());
  });

  it.each([
    ["darwin", "Command", "Command+Alt+K"],
    ["linux", "Ctrl", ""],
  ])("formats composer shortcuts for %s using the actual available global shortcut", async (platform, modifier, shortcut) => {
    const info = await api.app.getInfo();
    vi.mocked(api.app.getInfo).mockResolvedValueOnce({ ...info, platform, shortcut });
    render(<App />);
    const composer = await screen.findByLabelText("向 GoodBuddy 提问");
    await waitFor(() => expect(composer).toHaveAttribute("placeholder",
      `Enter 发送 · Shift+Enter 换行 · ${modifier}+V 粘贴\n${modifier}+N 新建对话${shortcut ? ` · ${shortcut} 快捷唤起` : ""}`));
    expect(document.querySelector(".composer-meta__shortcut")).toBeNull();
  });

  it.each(["loaded", "failed", "pending"] as const)("updates and removes the composer shortcut hint after saving Settings with %s app info", async (infoState) => {
    const initialInfo = await api.app.getInfo();
    const pendingInfo = deferred<typeof initialInfo>();
    if (infoState === "failed") {
      vi.mocked(api.app.getInfo).mockRejectedValueOnce(new Error("App info unavailable"));
    } else if (infoState === "pending") {
      vi.mocked(api.app.getInfo).mockReturnValueOnce(pendingInfo.promise);
    }
    let applicationSettings: ApplicationSettings = {
      checkUpdatesOnStartup: false,
      desktopNotificationsEnabled: true,
      transparentFrostedEffectEnabled: false,
      chatMinimapEnabled: true,
      updateSource: "github",
      modelDownloadSource: "modelscope",
      localToolEnvironment: defaultLocalToolEnvironmentSettings,
       applicationNavigation: defaultTestApplicationNavigation, localInferenceEnabled: true, deviceSharingEnabled: false,
       heartbeatEnabled: true,
      conversationHtmlRenderingEnabled: true,
      remoteProjectsEnabled: false,
      magicNotesEnabled: false,
      magicNotesShowIncompleteTodoCount: true,
      magicNoteCommentMode: "immediate",
      magicNoteCommentFormat: "combined",
      magicNoteCanvasPageCount: 1,
    };
    let shortcutSnapshot: GlobalShortcutSettingsSnapshot = {
      settings: {
        enabled: true,
        accelerator: "CommandOrControl+Shift+Space",
      },
      defaultSettings: {
        enabled: true,
        accelerator: "CommandOrControl+Shift+Space",
      },
      inApp: { ...defaultInAppShortcutSettings },
      defaultInApp: { ...defaultInAppShortcutSettings },
      platform: "win32",
      displayAccelerator: "Ctrl+Shift+Space",
      registered: true,
      registeredAccelerator: "CommandOrControl+Shift+Space",
      status: "registered",
    };
    api.updates = {
      getSettings: vi.fn(async () => ({ ...applicationSettings })),
      updateSettings: vi.fn(async (input) => {
        applicationSettings = { ...applicationSettings, ...input };
        return { ...applicationSettings };
      }),
      check: vi.fn(),
      openReleasePage: vi.fn(async () => {}),
      onResult: vi.fn(() => () => {}),
      onSettingsChanged: vi.fn(() => () => {}),
    };
    api.shortcuts = {
      getSettings: vi.fn(async () => shortcutSnapshot),
      getVoiceAssistantSettings: vi.fn(async () => ({
        ...shortcutSnapshot, settings: { ...defaultVoiceAssistantShortcutSettings }, status: "disabled" as const,
      })),
      updateVoiceAssistantSettings: vi.fn(),
      updateSettings: vi.fn(async (input) => {
        shortcutSnapshot = {
          ...shortcutSnapshot,
          settings: input,
          displayAccelerator:
            input.accelerator === "CommandOrControl+Alt+K"
              ? "Ctrl+Alt+K"
              : "Ctrl+Shift+Space",
          registered: input.enabled,
          registeredAccelerator: input.enabled ? input.accelerator : undefined,
          status: input.enabled ? "registered" : "disabled",
        };
        return { ok: true as const, snapshot: shortcutSnapshot };
      }),
      updateInAppSettings: vi.fn(async (input) => {
        shortcutSnapshot = { ...shortcutSnapshot, inApp: input };
        return { ok: true as const, snapshot: shortcutSnapshot };
      }),
    };
    try {
      render(<App />);
      const composer = await screen.findByLabelText("向 GoodBuddy 提问");
      await waitFor(() => expect(composer).toHaveAttribute("placeholder",
        `Enter 发送 · Shift+Enter 换行 · Ctrl+V 粘贴\nCtrl+N 新建对话${infoState === "loaded" ? " · Ctrl+Shift+Space 快捷唤起" : ""}`));
      expect(document.querySelector(".composer-meta__shortcut")).toBeNull();
      fireEvent.change(composer, { target: { value: "草稿" } });
      expect(composer).toHaveValue("草稿");
      fireEvent.click(await screen.findByRole('button', { name: '设置' }));
      await screen.findByRole("heading", { name: "设置中心" });
      fireEvent.click(screen.getByRole("tab", { name: "平台功能" }));
      fireEvent.click(screen.getByRole("tab", { name: "快捷键" }));
      const shortcutInput = await screen.findByRole("textbox", { name: "快捷键" });
      fireEvent.keyDown(shortcutInput, { key: "k", ctrlKey: true, altKey: true });
      expect(shortcutInput).toHaveValue("Ctrl+Alt+K");
      fireEvent.click(screen.getByRole("button", { name: "保存快捷键" }));
      await waitFor(() =>
        expect(api.shortcuts?.updateSettings).toHaveBeenCalledWith({
          enabled: true,
          accelerator: "CommandOrControl+Alt+K",
        }),
      );
      fireEvent.click(screen.getByRole("button", { name: "对话" }));
      await waitFor(() => expect(screen.getByLabelText("向 GoodBuddy 提问"))
        .toHaveAttribute("placeholder", expect.stringContaining("Ctrl+N 新建对话 · Ctrl+Alt+K 快捷唤起")));
      expect(screen.getByLabelText("向 GoodBuddy 提问")).toHaveValue("草稿");

      fireEvent.click(await screen.findByRole('button', { name: '设置' }));
      await screen.findByRole("heading", { name: "设置中心" });
      fireEvent.click(screen.getByRole("tab", { name: "平台功能" }));
      fireEvent.click(screen.getByRole("tab", { name: "快捷键" }));
      const shortcutSwitch = await screen.findByRole("switch", {
        name: "启用全局快捷键",
      });
      fireEvent.click(shortcutSwitch);
      fireEvent.click(screen.getByRole("button", { name: "保存快捷键" }));
      await waitFor(() =>
        expect(api.shortcuts?.updateSettings).toHaveBeenCalledWith({
          enabled: false,
          accelerator: "CommandOrControl+Alt+K",
        }),
      );
      fireEvent.click(screen.getByRole("button", { name: "对话" }));
      await screen.findByLabelText("向 GoodBuddy 提问");
      expect(screen.queryByText("Ctrl+Alt+K")).not.toBeInTheDocument();
      await waitFor(() => expect(screen.getByLabelText("向 GoodBuddy 提问"))
        .toHaveAttribute("placeholder", "Enter 发送 · Shift+Enter 换行 · Ctrl+V 粘贴\nCtrl+N 新建对话"));
      if (infoState === "pending") {
        await act(async () => pendingInfo.resolve(initialInfo));
        expect(screen.getByLabelText("向 GoodBuddy 提问")).toHaveAttribute("placeholder",
          "Enter 发送 · Shift+Enter 换行 · Ctrl+V 粘贴\nCtrl+N 新建对话");
      }
    } finally {
      delete api.shortcuts;
      delete api.updates;
    }
  });

  it("restores persisted context usage and compression state after restart", async () => {
    const settings = await api.settings.getRuntime();
    const profile = settings.modelProfiles[0]!;
    const conversationId = "00000000-0000-4000-8000-000000000451";
    const compressionState = {
      coveredHistoryDigest: "a".repeat(64),
      coveredMessageCount: 2,
      coveredFromMessageId: "00000000-0000-4000-8000-000000000452",
      coveredThroughMessageId: "00000000-0000-4000-8000-000000000453",
      summary: "Persisted conversation summary",
    };
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      provider: "model",
      defaultModelProfileId: profile.id,
      modelProfiles: settings.modelProfiles.map((candidate) => ({
        ...candidate,
        contextWindowTokens: undefined,
      })),
      contextCompression: {
        enabled: true,
        triggerTokens: 12_000,
        recentRawTokens: 4_000,
        modelSource: { kind: "current" },
        summaryPrompt: "Preserve important facts.",
      },
    });
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: conversationId,
        projectId,
        runtimeSelection: legacySelection({
          provider: "model",
          profileId: profile.id,
        }),
        contextMetrics: {
          runtimeSelectionKey: `model:${profile.id}`,
          contextTokens: 9_000,
          source: "estimated",
          basis: "conversation",
        },
        contextCompressionState: compressionState,
        title: "已压缩会话",
        updatedAt: 1_775_000_000_000,
        messages: [
          {
            id: "00000000-0000-4000-8000-000000000452",
            role: "user",
            content: "此前问题",
            createdAt: 1_775_000_000_000,
            state: "complete",
          },
          {
            id: "00000000-0000-4000-8000-000000000453",
            role: "assistant",
            content: "此前回答",
            createdAt: 1_775_000_000_001,
            state: "complete",
            contextCompression: {
              state: "completed",
              scope: "conversation",
              estimatedBeforeTokens: 22_000,
              estimatedAfterTokens: 9_000,
            },
          },
        ],
      },
    ]);
    render(<App />);

    expect(
      await screen.findByText("当前上下文 ≈9.0K · 压缩线 12.0K"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("已压缩较早对话 · ≈22.0K → ≈9.0K"),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "继续工作" },
    });
    await clickSendWhenReady();
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(run.mock.calls[0]?.[0].contextCompressionState).toEqual(
      compressionState,
    );
    expect(run.mock.calls[0]?.[0]).toMatchObject({
      historyMessageIds: [
        "00000000-0000-4000-8000-000000000452",
        "00000000-0000-4000-8000-000000000453",
      ],
      currentUserMessageId: expect.any(String),
      currentAssistantMessageId: expect.any(String),
    });
  });

  it("retains all history beyond 500 messages across consecutive sends", async () => {
    const messages = Array.from({ length: 502 }, (_, index) => ({
      id: crypto.randomUUID(),
      role: index % 2 ? "assistant" as const : "user" as const,
      content: `history ${index}`,
      createdAt: 1_775_000_000_000 + index,
      state: "complete" as const,
    }));
    vi.mocked(api.conversations.list).mockResolvedValueOnce([{
      id: crypto.randomUUID(), projectId, title: "Full history",
      updatedAt: 1_775_000_000_502, messages,
    }]);
    render(<App />);
    await screen.findByText("history 501");
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "Continue" },
    });
    await clickSendWhenReady();
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(run.mock.calls[0]?.[0].history).toEqual(
      messages.map(({ role, content }) => ({ role, content })),
    );
    expect(run.mock.calls[0]?.[0].historyMessageIds).toEqual(
      messages.map(({ id }) => id),
    );
    const requestId = run.mock.calls[0]![0].requestId;
    act(() => {
      agentListener?.({ requestId, type: "text", delta: "Continued reply" });
      agentListener?.({ requestId, type: "done" });
    });
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "Continue again" },
    });
    await clickSendWhenReady();
    await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    expect(run.mock.calls[1]?.[0].history).toEqual([
      ...messages.map(({ role, content }) => ({ role, content })),
      { role: "user", content: "Continue" },
      { role: "assistant", content: "Continued reply" },
    ]);
  });

  it("sends a cancelled turn as interrupted instead of an unanswered user message", async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "First question" },
    });
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const requestId = run.mock.calls[0]![0].requestId;
    act(() => {
      agentListener?.({ requestId, type: "text", delta: "Partial reply" });
      agentListener?.({ requestId, type: "error", status: "cancelled", message: "请求已取消" });
    });
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "New question" },
    });
    await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    const history = run.mock.calls[1]?.[0].history ?? [];
    expect(history.slice(-2)).toEqual([
      { role: "user", content: "First question" },
      { role: "assistant", content: `Partial reply\n\n${cancelledResponseMarker}` },
    ]);
    expect(run.mock.calls[1]?.[0].historyMessageIds).toHaveLength(history.length);
  });

  it("keeps a tool failure in details and hides retry after continuing", async () => {
    render(<App />);

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "读取演示文稿" },
    });
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }
    const toolError =
      "Cannot read binary file: D:\\workspace\\presentation.pptx";
    const runtimeError = `OpenCode 工具执行失败（call-1）：${toolError}`;

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "tool",
        callId: "call-1",
        name: "read",
        state: "failed",
        summary: "OpenCode 工具：read",
        input: '{"path":"D:\\\\workspace\\\\presentation.pptx"}',
        error: toolError,
      });
      agentListener?.({
        requestId: request.requestId,
        type: "error",
        status: "failed",
        message: runtimeError,
      });
    });

    expect(screen.getByText(toolError, { selector: ".tool-execution__error-preview" })).toBeVisible();
    expect(screen.queryByText(runtimeError)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "重新编辑" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "重新编辑" }));
    expect(screen.getByLabelText("向 GoodBuddy 提问")).toHaveValue("读取演示文稿");
    expect(run).toHaveBeenCalledOnce();

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "继续处理" },
    });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledTimes(2));

    expect(
      screen.queryByRole("button", { name: "重新编辑" }),
    ).not.toBeInTheDocument();
  });

  it("preserves distinct external chunks with identical snippets across reference events", async () => {
    render(<App />);
    fireEvent.change(await screen.findByLabelText("向 GoodBuddy 提问"), {
      target: { value: "Find evidence" },
    });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]![0];
    const references = ["chunk-a", "chunk-b"].map((remoteChunkId) => ({
      libraryId: "11111111-1111-4111-8111-111111111111",
      libraryName: "External library",
      documentName: "Shared title",
      sourceName: "Shared source",
      snippet: "Identical evidence",
      rank: 1,
      external: {
        kind: "external" as const,
        provider: "dify" as const,
        instanceId: "instance-a",
        remoteKnowledgeBaseId: "dataset-a",
        remoteDocumentId: "document-a",
        remoteChunkId,
      },
    }));
    act(() => {
      for (const reference of [...references, references[0]!]) {
        agentListener?.({
          requestId: request.requestId,
          type: "source-references",
          references: [reference],
        });
      }
      agentListener?.({ requestId: request.requestId, type: "done" });
    });
    expect(await screen.findByText("查看 2 条证据引用")).toBeInTheDocument();
  });

  it("submits knowledge scope without eager search or prompt injection and merges runtime references", async () => {
    const libraryId = "11111111-1111-4111-8111-111111111111";
    vi.mocked(api.knowledge.getSnapshot).mockResolvedValueOnce({
      libraries: [
        {
          id: libraryId,
          name: "产品知识",
          description: "",
          storageMode: "managed",
          graphEnabled: false,
          graphStrategy: "rules",
          sourceCount: 1,
          documentCount: 1,
          indexedDocumentCount: 1,
        },
      ],
      sources: [],
      documents: [],
      graphNodes: [],
      graphRelations: [],
      evidence: [],
    });
    render(<App />);
    await screen.findByRole("button", { name: "故事图谱与知识库" });
    openComposerOptions();
    const knowledgeScopeTrigger = await screen.findByRole("button", {
      name: "选择知识库，本次已启用 0 个",
    });
    expect(knowledgeScopeTrigger).toHaveAttribute("aria-haspopup", "dialog");
    fireEvent.click(knowledgeScopeTrigger);
    expect(knowledgeScopeTrigger).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByRole("dialog", {
        name: "本次对话检索范围",
      }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("checkbox", { name: /产品知识/u })).toHaveFocus(),
    );
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(knowledgeScopeTrigger).toHaveAttribute("aria-expanded", "false");
    expect(knowledgeScopeTrigger).toHaveFocus();

    fireEvent.click(knowledgeScopeTrigger);
    const scopeCheckbox = screen.getByRole("checkbox", {
      name: /产品知识/u,
    });
    await waitFor(() => expect(scopeCheckbox).toHaveFocus());
    fireEvent.focusOut(scopeCheckbox, { relatedTarget: null });
    expect(knowledgeScopeTrigger).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByText("产品知识", { selector: "span" }));
    expect(scopeCheckbox).toBeChecked();
    fireEvent.click(scopeCheckbox.closest("label")!);
    expect(scopeCheckbox).not.toBeChecked();
    fireEvent.click(scopeCheckbox.closest("label")!.querySelector("small")!);
    expect(scopeCheckbox).toBeChecked();
    const composerInput = screen.getByLabelText("向 GoodBuddy 提问");
    fireEvent.focusOut(scopeCheckbox, {
      relatedTarget: composerInput,
    });
    composerInput.focus();
    expect(knowledgeScopeTrigger).toHaveAttribute("aria-expanded", "false");
    expect(composerInput).toHaveFocus();

    fireEvent.change(composerInput, {
      target: { value: "发布流程是什么？" },
    });
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    expect(request).toMatchObject({
      prompt: "发布流程是什么？",
      knowledgeLibraryIds: [libraryId],
      knowledgeRetrievalMode: "auto",
    });
    expect(api.knowledge.search).not.toHaveBeenCalled();
    expect(screen.queryByText(/查看 \d+ 条证据引用/u)).not.toBeInTheDocument();

    act(() => {
      if (!request) {
        throw new Error("Missing request");
      }
      for (let batch = 0; batch < 5; batch += 1) {
        agentListener?.({
          requestId: request.requestId,
          type: "source-references",
          references: Array.from({ length: 25 }, (_, index) => ({
            libraryId,
            libraryName: "产品知识",
            documentId: crypto.randomUUID(),
            chunkId: crypto.randomUUID(),
            documentName: `发布手册 ${batch}-${index}`,
            sourceName: `release-${batch}-${index}.md`,
            locator: `第 ${batch}-${index} 节`,
            snippet: `证据 ${batch}-${index}`,
            rank: index + 1,
          })),
        });
      }
      agentListener?.({
        requestId: request.requestId,
        type: "done",
      });
    });
    // Every distinct reference is kept; none are trimmed to a display cap.
    expect(await screen.findByText("查看 125 条证据引用")).toBeInTheDocument();
    vi.mocked(api.knowledge.getReferenceContext).mockResolvedValueOnce({
      knowledgeBaseId: libraryId,
      documentId: "document-context",
      chunkId: "chunk-context",
      documentTitle: "发布手册",
      sourceDisplayName: "release.md",
      locator: "第 4 节",
      matchedContent: "命中分块内容",
      contextContent: "上文\n\n命中分块内容\n\n下文",
      contextChunkIds: ["chunk-context"],
      truncated: false,
    });
    fireEvent.click(screen.getByText("查看 125 条证据引用"));
    fireEvent.click(screen.getAllByRole("button", { name: "查看上下文" })[0]!);
    expect(
      await screen.findByRole("dialog", { name: "引用上下文" }),
    ).toBeInTheDocument();
    expect(api.knowledge.getReferenceContext).toHaveBeenCalledWith(
      expect.objectContaining({
        knowledgeBaseId: libraryId,
      }),
    );
    fireEvent.click(
      screen.getAllByRole("button", {
        name: "关闭引用上下文",
      })[0]!,
    );
    await waitFor(
      () => {
        const persistedMessages = vi
          .mocked(api.conversations.saveLocal)
          .mock.calls.flatMap(([batch]) =>
            batch.flatMap((conversation) => conversation.messages),
          );
        const persisted = persistedMessages
          .filter((message) => message.role === "assistant")
          .slice()
          .reverse()
          .find((message) => message.sourceReferences?.length === 125);
        expect(persisted?.sourceReferences).toHaveLength(125);
        expect(persisted?.sources).toBeUndefined();
      },
      { timeout: 2_000 },
    );
  });

  it("restores independent knowledge scopes across conversations and the application center", async () => {
    const libraryId = "11111111-1111-4111-8111-111111111111";
    const firstConversationId = "22222222-2222-4222-8222-222222222222";
    const secondConversationId = "33333333-3333-4333-8333-333333333333";
    vi.mocked(api.knowledge.getSnapshot).mockResolvedValueOnce({
      libraries: [
        {
          id: libraryId,
          name: "产品知识",
          description: "",
          storageMode: "managed",
          graphEnabled: false,
          graphStrategy: "rules",
          sourceCount: 1,
          documentCount: 1,
          indexedDocumentCount: 1,
        },
      ],
      sources: [],
      documents: [],
      graphNodes: [],
      graphRelations: [],
      evidence: [],
    });
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: firstConversationId,
        projectId,
        knowledgeLibraryIds: [libraryId],
        knowledgeRetrievalMode: "always",
        title: "带知识范围",
        updatedAt: 200,
        messages: [],
      },
      {
        id: secondConversationId,
        projectId,
        knowledgeLibraryIds: [],
        knowledgeRetrievalMode: "auto",
        title: "空知识范围",
        updatedAt: 100,
        messages: [],
      },
    ]);

    render(<App />);

    await screen.findByRole("button", { name: /^带知识范围/u });
    openComposerOptions();
    expect(
      await screen.findByRole("button", {
        name: "选择知识库，本次已启用 1 个",
      }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^空知识范围/u }));
    openComposerOptions();
    expect(
      screen.getByRole("button", {
        name: "选择知识库，本次已启用 0 个",
      }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^带知识范围/u }));
    openComposerOptions();
    expect(
      screen.getByRole("button", {
        name: "选择知识库，本次已启用 1 个",
      }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '商店' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '管理应用与工具' }));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '知识库' } });
    // 知识库 is always enabled: its card only has a pin switch.
    // Device sharing also matches the search through its description.
    expect(within(screen.getByRole('dialog')).getAllByRole('switch').map(item => item.getAttribute('aria-label')).filter(label => label?.includes('知识库'))).toEqual(['知识库常驻左侧菜单']);
    fireEvent.click(screen.getByRole('button', { name: '关闭商店' }));
    openComposerOptions();
    expect(screen.getByRole('button', { name: '选择知识库，本次已启用 1 个' })).toBeInTheDocument();
    expect(document.querySelector('.composer__option-summary')).toHaveTextContent('每次先检索');
  });

  it("persists and submits always-retrieve mode for the active conversation", async () => {
    const libraryId = "11111111-1111-4111-8111-111111111111";
    vi.mocked(api.knowledge.getSnapshot).mockResolvedValueOnce({
      libraries: [
        {
          id: libraryId,
          name: "产品知识",
          description: "",
          storageMode: "managed",
          graphEnabled: false,
          graphStrategy: "rules",
          sourceCount: 1,
          documentCount: 1,
          indexedDocumentCount: 1,
        },
      ],
      sources: [],
      documents: [],
      graphNodes: [],
      graphRelations: [],
      evidence: [],
    });
    render(<App />);
    await screen.findByRole("button", { name: "故事图谱与知识库" });
    openComposerOptions();
    const knowledgeScope = await screen.findByRole("button", {
      name: "选择知识库，本次已启用 0 个",
    });
    fireEvent.click(knowledgeScope);
    fireEvent.click(screen.getByRole("checkbox", { name: /产品知识/u }));
    const retrievalMode = screen.getByRole("group", {
      name: "知识检索方式",
    });
    fireEvent.click(
      within(retrievalMode).getByRole("button", {
        name: "每次先检索",
      }),
    );

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "必须查询发布流程" },
    });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());

    expect(run.mock.calls[0]?.[0]).toMatchObject({
      prompt: "必须查询发布流程",
      knowledgeLibraryIds: [libraryId],
      knowledgeRetrievalMode: "always",
    });
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }
    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "knowledge-retrieval",
        mode: "always",
        state: "degraded",
        libraryCount: 1,
        resultCount: 2,
        durationMs: 18,
        usedChannels: ["fts", "cjk"],
        warnings: ["向量模型未配置"],
      });
    });
    expect(await screen.findByText("知识检索已降级")).toBeInTheDocument();
    expect(
      screen.getByText(/已检索 1 个知识库，获得 2 条结果/u),
    ).toBeInTheDocument();
    expect(screen.getByText("向量模型未配置")).toBeInTheDocument();
    await waitFor(() => {
      const snapshots = vi
        .mocked(api.conversations.saveLocal)
        .mock.calls.flatMap(([batch]) => batch);
      expect(
        snapshots?.some(
          (conversation) =>
            conversation.header.knowledgeRetrievalMode === "always",
        ),
      ).toBe(true);
    });
  });

  it("keeps a running response visible when cancellation fails", async () => {
    vi.mocked(api.agent.cancel).mockRejectedValueOnce(
      new Error("cancel failed"),
    );
    render(<App />);

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "开始一个长任务" },
    });
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());

    fireEvent.click(await screen.findByLabelText("停止生成"));

    await waitFor(() => expect(api.agent.cancel).toHaveBeenCalledOnce());
    expect(
      await screen.findByText(/停止生成失败，请重试/u),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("停止生成")).toBeInTheDocument();
    vi.useFakeTimers();
    try {
      act(() => vi.advanceTimersByTime(10_000));
      expect(screen.getByText(/停止生成失败，请重试/u)).toBeInTheDocument();
      fireEvent.click(
        screen.getByRole("button", {
          name: "关闭通知",
        }),
      );
      expect(
        screen.queryByText(/停止生成失败，请重试/u),
      ).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("locks agent context controls while a response is running", async () => {
    render(<App />);

    const expertButton = composerMenuTrigger("专家角色");
    const runtimeButton = await screen.findByRole("button", {
      name: /sonnet-5/u,
    });
    expect(expertButton).toBeEnabled();
    expect(runtimeButton).toBeEnabled();

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "检查运行上下文锁定" },
    });
    openComposerMenu("专家角色");
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());

    expect(
      screen.queryByRole("menu", { name: "专家角色" }),
    ).not.toBeInTheDocument();
    expect(expertButton).toBeDisabled();
    expect(runtimeButton).toBeDisabled();

    const request = run.mock.calls[0]?.[0];
    act(() => {
      if (!request) {
        throw new Error("Missing request");
      }
      agentListener?.({
        requestId: request.requestId,
        type: "done",
      });
    });

    await waitFor(() => expect(expertButton).toBeEnabled());
    expect(runtimeButton).toBeEnabled();
  });

  it("renders authoritative duration snapshots and refreshes them from timing notifications", async () => {
    const conversationId = crypto.randomUUID();
    vi.mocked(api.conversations.list).mockResolvedValue([{
      id: conversationId, projectId, title: "Timed conversation", updatedAt: Date.now(), messages: [],
    }]);
    const summary = { durationMs: 2000, runningCount: 0, incomplete: true, asOf: Date.now(), taskDurations: [] };
    vi.mocked(api.tasks.getExecutionStats).mockResolvedValue(summary);
    let changed: (() => void) | undefined;
    const unsubscribe = vi.fn();
    vi.mocked(api.tasks.onExecutionStatsChanged).mockImplementation((listener) => {
      changed = listener;
      return unsubscribe;
    });
    render(<App />);
    await waitFor(() => expect(api.conversationQueue.ready).toHaveBeenCalledWith(conversationId));
    fireEvent.click(screen.getByRole("button", { name: "切换助手工作栏" }));
    fireEvent.click(screen.getByRole("tab", { name: "任务中心" }));
    const statistics = await screen.findByLabelText("当前会话统计");
    expect(await within(statistics).findByText("00:00:02")).toBeVisible();
    expect(within(statistics).getByText("部分回复缺少计时记录，时长仅包含已知记录。")).toBeVisible();
    expect(api.tasks.getExecutionStats).toHaveBeenCalledWith({ conversationId });
    expect(api.tasks.getExecutionStats).toHaveBeenCalledWith({ projectId });
    vi.mocked(api.tasks.getExecutionStats).mockResolvedValue({ ...summary, durationMs: 65_000 });
    act(() => changed?.());
    expect(await within(statistics).findByText("00:01:05")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "切换助手工作栏" }));
    await waitFor(() => expect(unsubscribe).toHaveBeenCalled());
  });

  it("associates live scheduled approvals using the dispatched task rather than another task in the conversation", async () => {
    const conversationId = crypto.randomUUID();
    const taskId = crypto.randomUUID();
    const runId = crypto.randomUUID();
    const approvalId = crypto.randomUUID();
    vi.mocked(api.conversations.list).mockResolvedValue([{
      id: conversationId, projectId, title: "Scheduled approval target", updatedAt: Date.now(), messages: [],
    }]);
    const task = { id: taskId, conversationId, projectId, title: "Dispatched task", instructions: "Write", origin: "schedule" as const, status: "idle" as const, createdAt: new Date().toISOString() };
    vi.mocked(api.tasks.list).mockResolvedValue([task, { ...task, id: crypto.randomUUID(), title: "Another task" }]);
    render(<App />);
    await waitFor(() => expect(api.conversationQueue.ready).toHaveBeenCalledWith(conversationId));
    act(() => conversationQueueDispatchListener?.({
      scheduled: true,
      item: { id: runId, scheduleRunId: runId, taskId, conversationId, source: "schedule", label: "Timed message", createdAt: new Date().toISOString() },
      input: { conversationId, projectId, prompt: "Write a scheduled file" },
    }));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    act(() => agentListener?.({ requestId: runId, type: "approval", approvalId, title: "Scheduled write", description: "Confirm write", toolName: "write_file", argumentSummary: "file.md", allowPermanent: false }));
    fireEvent.click(screen.getByRole("button", { name: "切换助手工作栏" }));
    fireEvent.click(screen.getByRole("tab", { name: /任务中心/u }));
    fireEvent.click(screen.getByRole("button", { name: /项目任务/u }));
    const row = screen.getByRole("button", { name: /Dispatched taskScheduled approval target/u }).closest("article")!;
    expect(within(row).getByLabelText("等待审批: write_file")).toBeVisible();
    const otherRow = screen.getByRole("button", { name: /Another taskScheduled approval target/u }).closest("article")!;
    expect(within(otherRow).queryByLabelText("等待审批: write_file")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "等待审批" })).not.toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: "拒绝" })).not.toBeInTheDocument();
  });

  it("sends scheduled instructions with the target conversation's current settings and history", async () => {
    const conversationId = crypto.randomUUID();
    const runId = crypto.randomUUID();
    const knowledgeId = crypto.randomUUID();
    const historyId = crypto.randomUUID();
    vi.mocked(api.knowledge.getSnapshot).mockResolvedValueOnce({
      libraries: [{
        id: knowledgeId, name: "Scheduled knowledge", description: "",
        storageMode: "managed", graphEnabled: false, graphStrategy: "rules",
        sourceCount: 1, documentCount: 1, indexedDocumentCount: 1,
      }],
      sources: [], documents: [], graphNodes: [], graphRelations: [], evidence: [],
    });
    vi.mocked(api.conversations.list).mockResolvedValue([{
      id: conversationId, projectId, title: "Scheduled target", updatedAt: Date.now(),
      runtimeSelection: { provider: "continue" },
      knowledgeLibraryIds: [knowledgeId], knowledgeRetrievalMode: "always",
      messages: [{ id: historyId, role: "user", content: "Existing context", state: "complete", createdAt: Date.now() }],
    }]);
    render(<App />);
    await waitFor(() => expect(api.conversationQueue.ready).toHaveBeenCalledWith(conversationId));
    act(() => conversationQueueDispatchListener?.({
      scheduled: true,
      item: { id: runId, scheduleRunId: runId, conversationId, source: "schedule", label: "Timed message", createdAt: new Date().toISOString() },
      input: { conversationId, projectId, prompt: "Use existing context" },
    }));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(run.mock.calls[0]![0]).toMatchObject({
      requestId: runId, queueItemId: runId, conversationId,
      runtimeSelection: { provider: "continue" },
      knowledgeLibraryIds: [knowledgeId], knowledgeRetrievalMode: "always",
      history: [{ role: "user", content: "Existing context" }], historyMessageIds: [historyId],
      contextIds: [],
    });
    expect(api.conversationQueue.enqueueUser).not.toHaveBeenCalled();
    expect(await screen.findByText("Use existing context")).toBeInTheDocument();
    act(() => {
      agentListener?.({ requestId: runId, type: "text", delta: "Latest reply" });
      agentListener?.({ requestId: runId, type: "done" });
    });
    await screen.findByText("Latest reply");
    const nextRunId = crypto.randomUUID();
    act(() => conversationQueueDispatchListener?.({
      scheduled: true,
      item: { id: nextRunId, scheduleRunId: nextRunId, conversationId, source: "schedule", label: "Timed message", createdAt: new Date().toISOString() },
      input: { conversationId, projectId, prompt: "Continue again" },
    }));
    await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    expect(run.mock.calls[1]![0]).toMatchObject({
      conversationId,
      history: [
        { role: "user", content: "Existing context" },
        { role: "user", content: "Use existing context" },
        { role: "assistant", content: "Latest reply" },
      ],
    });
  });

  it("uses normal project defaults for a new scheduled conversation without another conversation's context", async () => {
    const targetId = crypto.randomUUID();
    const runId = crypto.randomUUID();
    vi.mocked(api.projects.list).mockResolvedValueOnce([{ ...project, runtimeSelection: { provider: "opencode" } }]);
    vi.mocked(api.conversations.list).mockResolvedValue([
      { id: crypto.randomUUID(), projectId, title: "Other conversation", updatedAt: Date.now(), runtimeSelection: { provider: "model" }, messages: [{ id: crypto.randomUUID(), role: "user", content: "Do not inherit this source history", state: "complete", createdAt: Date.now() }] },
      { id: targetId, projectId, title: "New scheduled conversation", updatedAt: Date.now(), messages: [] },
    ]);
    render(<App />);
    await waitFor(() => expect(api.conversationQueue.ready).toHaveBeenCalledWith(targetId));
    act(() => conversationQueueDispatchListener?.({
      scheduled: true,
      item: { id: runId, scheduleRunId: runId, conversationId: targetId, source: "schedule", label: "Timed message", createdAt: new Date().toISOString() },
      input: { conversationId: targetId, projectId, prompt: "Independent message" },
    }));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(run.mock.calls[0]![0]).toMatchObject({
      conversationId: targetId, runtimeSelection: { provider: "opencode" },
      history: [], knowledgeLibraryIds: [], contextIds: [],
    });
  });

  it("loads a conversation that Main just created before it runs its first message", async () => {
    render(<App />);
    await screen.findByLabelText("向 GoodBuddy 提问");
    await waitFor(() => expect(conversationQueueDispatchListener).toBeDefined());
    const dispatchTo = (conversationId: string): string => {
      const itemId = crypto.randomUUID();
      act(() => conversationQueueDispatchListener?.({
        item: { id: itemId, conversationId, source: "user", label: "写一份报价", createdAt: new Date().toISOString() },
        input: { conversationId, projectId, prompt: "写一份报价", attachments: [] } as never,
      }));
      return itemId;
    };
    const created = crypto.randomUUID();
    vi.mocked(api.conversations.get).mockResolvedValueOnce({
      id: created, projectId, title: "新报价", updatedAt: Date.now(), messages: [],
    });
    const itemId = dispatchTo(created);
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(api.conversations.get).toHaveBeenCalledWith(created);
    expect(run.mock.calls[0]![0]).toMatchObject({ conversationId: created, queueItemId: itemId, prompt: "写一份报价" });
    expect(api.conversationQueue.releaseUser).not.toHaveBeenCalled();

    vi.mocked(api.conversations.get).mockRejectedValueOnce(new Error("对话不存在"));
    const missingItemId = dispatchTo(crypto.randomUUID());
    await waitFor(() => expect(api.conversationQueue.releaseUser).toHaveBeenCalledWith(missingItemId, expect.any(String)));
    expect(run).toHaveBeenCalledOnce();
  });

  it("queues another ordinary message while the Conversation is running", async () => {
    render(<App />);

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "第一条长消息" },
    });
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());

    const secondItem = {
      id: "00000000-0000-4000-8000-000000000941",
      conversationId: run.mock.calls[0]![0].conversationId,
      source: "user" as const,
      label: "第二条排队消息",
      createdAt: "2026-08-20T09:01:00.000Z",
    };
    vi.mocked(api.conversationQueue.enqueueUser).mockResolvedValueOnce(
      secondItem,
    );
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: secondItem.label },
    });
    fireEvent.click(await screen.findByLabelText("加入待发送队列"));

    await waitFor(() =>
      expect(api.conversationQueue.enqueueUser).toHaveBeenCalledTimes(2),
    );
    expect(run).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByText(/当前对话已有任务正在运行/u),
    ).not.toBeInTheDocument();

    const firstRequest = run.mock.calls[0]![0];
    act(() => {
      agentListener?.({
        requestId: firstRequest.requestId,
        type: "done",
      });
    });
    const secondInput = vi.mocked(api.conversationQueue.enqueueUser).mock
      .calls[1]![0];
    act(() => {
      conversationQueueDispatchListener?.({
        item: secondItem,
        input: secondInput,
      });
    });

    await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    expect(run.mock.calls[1]![0]).toMatchObject({
      queueItemId: secondItem.id,
      prompt: secondItem.label,
    });
    act(() => {
      agentListener?.({ requestId: run.mock.calls[1]![0].requestId, type: "done" });
    });
    await waitFor(() => expect(screen.queryByLabelText("停止生成")).not.toBeInTheDocument());
    expect(screen.getByLabelText("发送")).toBeInTheDocument();
  });

  it("restores a queued message when Agent preflight rejects it", async () => {
    run.mockRejectedValueOnce(
      new Error(
        "Error invoking remote method 'agent:run': Error: Runtime 暂不可用",
      ),
    );
    render(<App />);

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "需要稍后重试的消息" },
    });
    fireEvent.click(await screen.findByLabelText("发送"));

    await waitFor(() =>
      expect(api.conversationQueue.releaseUser).toHaveBeenCalledOnce(),
    );
    expect(await screen.findByText("Runtime 暂不可用")).toBeInTheDocument();
    expect(
      screen.queryByText(/Error invoking remote method/u),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("需要稍后重试的消息")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("停止生成")).not.toBeInTheDocument();
  });

  it("persists the claimed queue identity with a dispatched user message", async () => {
    render(<App />);

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "只发送一次" },
    });
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request?.queueItemId) {
      throw new Error("Missing queued request");
    }

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "error",
        status: "failed",
        message: "Remote Runtime failed",
      });
    });

    await waitFor(() =>
      expect(
        vi
          .mocked(api.conversations.saveLocal)
          .mock.calls.some(([batch]) =>
            batch.some((conversation) =>
              conversation.messages.some(
                (message) =>
                  message.role === "user" &&
                  message.content === "只发送一次" &&
                  message.queueItemId === request.queueItemId,
              ),
            ),
          ),
      ).toBe(true),
    );
  });

  it('sends the selected working directories and keeps them available for follow-ups', async () => {
    vi.mocked(api.context.selectDirectories).mockResolvedValueOnce(['/data/logs', '/data/config', '/data/logs', '/data/scratch']);
    render(<App />);
    fireEvent.click(await screen.findByLabelText('添加附件'));
    fireEvent.click(screen.getByText('添加工作目录'));
    fireEvent.click(await screen.findByLabelText('移除工作目录 /data/scratch'));
    fireEvent.change(screen.getByLabelText('向 GoodBuddy 提问'), { target: { value: '对照日志和配置' } });
    fireEvent.click(screen.getByLabelText('发送'));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(run.mock.calls[0]?.[0].prompt).toContain('["/data/logs","/data/config"]');
    expect(run.mock.calls[0]?.[0].prompt).not.toContain('/data/scratch');
    const sentDirectories = await screen.findByRole('list', { name: '本条消息使用的工作目录' });
    expect(within(sentDirectories).getAllByRole('listitem').map(item => item.getAttribute('title'))).toEqual(['/data/logs', '/data/config']);
    expect(screen.getByLabelText('移除工作目录 /data/logs')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('移除工作目录 /data/logs'));
    fireEvent.click(screen.getByLabelText('移除工作目录 /data/config'));
  });

  it("keeps sent documents and images in conversation history", async () => {
    const documentAttachment = {
      id: "00000000-0000-4000-8000-000000000301",
      name: "需求说明.md",
      size: 2_048,
      preview: "需要保留在用户消息中的文档",
      kind: "text" as const,
    };
    const imageAttachment = {
      id: "00000000-0000-4000-8000-000000000302",
      name: "页面截图.png",
      size: 4_096,
      preview: "1280 × 720",
      kind: "image" as const,
      thumbnailUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",
      contentUrl: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2Q==",
    };
    vi.mocked(api.context.selectFiles).mockResolvedValueOnce([
      documentAttachment,
      imageAttachment,
    ]);
    render(<App />);

    fireEvent.click(await screen.findByLabelText("添加附件"));
    fireEvent.click(screen.getByText('添加文件'));
    const composer = screen
      .getByLabelText("向 GoodBuddy 提问")
      .closest<HTMLElement>(".composer");
    expect(composer).not.toBeNull();
    if (!composer) {
      return;
    }
    expect(
      await within(composer).findByText("需求说明.md"),
    ).toBeInTheDocument();
    expect(within(composer).getByText("页面截图.png")).toBeInTheDocument();
    const draftImage = within(composer).getByRole("button", { name: "查看图片 页面截图.png" });
    fireEvent.click(draftImage);
    const draftViewer = await screen.findByRole("dialog", { name: "页面截图.png" });
    expect(within(draftViewer).getByRole("img")).toHaveAttribute("src", imageAttachment.contentUrl);
    fireEvent.click(within(draftViewer).getByRole("button", { name: "关闭图片查看器" }));
    await waitFor(() => expect(draftImage).toHaveFocus());
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "分析这些附件" },
    });
    fireEvent.click(screen.getByLabelText("发送"));

    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(run.mock.calls[0]?.[0].contextIds).toEqual([
      documentAttachment.id,
      imageAttachment.id,
    ]);
    const userArticle = screen
      .getAllByText("分析这些附件")
      .map((element) => element.closest("article"))
      .find((element) => element?.classList.contains("message--user"));
    expect(userArticle).not.toBeNull();
    if (!userArticle) {
      return;
    }
    const anchorClick = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    expect(within(userArticle).getByText("需求说明.md")).toBeInTheDocument();
    expect(within(userArticle).getByText("2 KB")).toBeInTheDocument();
    expect(
      within(userArticle).getByRole("img", { name: "页面截图.png" }),
    ).toHaveAttribute("src", imageAttachment.contentUrl);
    const viewerTrigger = within(userArticle).getByRole("button", {
      name: "查看图片 页面截图.png",
    });
    fireEvent.click(viewerTrigger);
    const imageDialog = await screen.findByRole("dialog", {
      name: "页面截图.png",
    });
    expect(imageDialog.parentElement?.parentElement).toBe(document.body);
    expect(
      within(imageDialog).getByRole("img", { name: "页面截图.png" }),
    ).toHaveAttribute("src", imageAttachment.contentUrl);
    const closeViewer = within(imageDialog).getByRole("button", {
      name: "关闭图片查看器",
    });
    expect(closeViewer).toHaveFocus();
    expect(document.querySelector<HTMLElement>(".app-shell")?.inert).toBe(true);
    fireEvent.keyDown(closeViewer, { key: "Tab" });
    expect(
      within(imageDialog).getByRole("button", {
        name: "下载图片",
      }),
    ).toHaveFocus();
    fireEvent.keyDown(imageDialog, { key: "Escape" });
    await waitFor(() => expect(viewerTrigger).toHaveFocus());
    expect(
      screen.queryByRole("dialog", { name: "页面截图.png" }),
    ).not.toBeInTheDocument();
    expect(document.querySelector<HTMLElement>(".app-shell")?.inert).toBe(false);
    fireEvent.click(
      within(userArticle).getByRole("button", {
        name: "下载图片 页面截图.png",
      }),
    );
    expect(anchorClick).toHaveBeenCalledOnce();
    await waitFor(
      () =>
        expect(api.conversations.saveLocal).toHaveBeenCalledWith(
          expect.arrayContaining([
            expect.objectContaining({
              messages: expect.arrayContaining([
                expect.objectContaining({
                  role: "user",
                  attachments: [documentAttachment, imageAttachment],
                }),
              ]),
            }),
          ]),
        ),
      { timeout: 2_000 },
    );
  });

  it("shows attachment import progress and prevents duplicate selection", async () => {
    const attachment = {
      id: "00000000-0000-4000-8000-000000000309",
      name: "扫描材料.pdf",
      size: 8_705_692,
      preview: "解析后的文档",
      kind: "text" as const,
    };
    let resolveSelection:
      ((attachments: ContextAttachment[]) => void) | undefined;
    vi.mocked(api.context.selectFiles).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSelection = resolve;
        }),
    );
    render(<App />);

    const addButton = await screen.findByLabelText("添加附件");
    fireEvent.click(addButton);

    fireEvent.click(screen.getByText('添加文件'));
    expect(addButton).toBeDisabled();
    expect(
      screen.getByRole("progressbar", {
        name: "附件添加进度",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("正在添加附件…")).toBeInTheDocument();

    act(() => {
      fileSelectionProgressListener?.({
        phase: "saving",
        fileName: "扫描材料.pdf",
        fileNumber: 1,
        fileCount: 1,
      });
    });
    expect(screen.getByText("正在保存 扫描材料.pdf")).toBeInTheDocument();
    expect(screen.getByText("第 1 / 1 个文件")).toBeInTheDocument();
    const cancelImport = screen.getByRole("button", { name: "取消文件导入" });
    expect(cancelImport).toHaveClass("icon-button", "attachment-action");
    expect(cancelImport.textContent).toBe("");
    expect(cancelImport).toHaveAttribute("title", "取消文件导入");
    fireEvent.click(addButton);
    await waitFor(() => expect(api.context.selectFiles).toHaveBeenCalledOnce());

    act(() => resolveSelection?.([attachment]));
    expect(await screen.findByText("扫描材料.pdf")).toBeInTheDocument();
    await waitFor(() => {
      expect(addButton).toBeEnabled();
      expect(
        screen.queryByRole("progressbar", {
          name: "附件添加进度",
        }),
      ).not.toBeInTheDocument();
    });
  });

  it("blocks sending while an attachment is parsed, and sends its original after the user skips parsing", async () => {
    const attachment: ContextAttachment = {
      id: "00000000-0000-4000-8000-000000000310",
      resourceId: "00000000-0000-4000-8000-000000000310",
      name: "扫描材料.pdf", originalName: "扫描材料.pdf", originalSize: 2_048,
      size: 2_048, preview: "2048 bytes", kind: "file", parsingState: "parsing",
    };
    let changed: ((attachment: ContextAttachment) => void) | undefined;
    vi.mocked(api.context.onAttachmentChanged).mockImplementationOnce((listener) => {
      changed = listener;
      return () => undefined;
    });
    vi.mocked(api.context.selectFiles).mockResolvedValueOnce([attachment]);
    render(<App />);
    const input = await screen.findByLabelText("向 GoodBuddy 提问");
    fireEvent.click(screen.getByLabelText("添加附件"));
    fireEvent.click(screen.getByText("添加文件"));
    expect(await screen.findByText("正在解析")).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "Read the original" } });
    expect(screen.getByLabelText("发送")).toBeDisabled();
    expect(screen.getByLabelText("添加附件")).toBeEnabled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(run).not.toHaveBeenCalled();
    expect(input).toHaveValue("Read the original");

    fireEvent.click(screen.getByRole("button", { name: "跳过解析：扫描材料.pdf" }));
    expect(api.context.skipParsing).toHaveBeenCalledExactlyOnceWith(attachment.id);
    act(() => changed?.({ ...attachment, parsingState: "skipped" }));
    expect(screen.getByText("已跳过解析，仅提供原件")).toBeInTheDocument();
    expect(screen.getByLabelText("发送")).toBeEnabled();
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(run).toHaveBeenCalledWith(expect.objectContaining({
      prompt: "Read the original", contextIds: [attachment.id],
    })));
  });

  it("shows attachment selection failures in application notifications and preserves the draft", async () => {
    vi.mocked(api.context.selectFiles).mockRejectedValueOnce(
      new Error("Error invoking remote method 'context:select-files': Error: 不支持的文件类型：.mp3"),
    );
    render(<App />);

    const addButton = await screen.findByLabelText("添加附件");
    const input = screen.getByLabelText("向 GoodBuddy 提问");
    fireEvent.change(input, { target: { value: "Keep this draft" } });
    fireEvent.click(addButton);

    fireEvent.click(screen.getByText('添加文件'));
    const notifications = await screen.findByRole("region", { name: "应用通知" });
    expect(within(notifications).getByRole("alert")).toHaveTextContent("不支持的文件类型：.mp3");
    expect(screen.queryByText(/Error invoking remote method/u)).not.toBeInTheDocument();
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(input).not.toHaveAttribute("aria-invalid", "true");
    expect(addButton).not.toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveValue("Keep this draft");
    await waitFor(() => expect(addButton).toBeEnabled());
  });

  it("dismisses application errors after five seconds and preserves the draft", async () => {
    vi.mocked(api.context.selectFiles).mockRejectedValueOnce(
      new Error("不支持的文件类型：.mp3"),
    );
    render(<App />);
    const addButton = await screen.findByLabelText("添加附件");
    const input = screen.getByLabelText("向 GoodBuddy 提问");
    fireEvent.change(input, { target: { value: "Keep this draft" } });
    vi.useFakeTimers();
    try {
      fireEvent.click(addButton);
      fireEvent.click(screen.getByText('添加文件'));
      await act(async () => { await Promise.resolve(); });
      expect(screen.getByRole("alert")).toHaveTextContent("不支持的文件类型：.mp3");
      act(() => vi.advanceTimersByTime(4_999));
      expect(screen.getByRole("alert")).toHaveTextContent("不支持的文件类型：.mp3");
      act(() => vi.advanceTimersByTime(1));
      expect(screen.queryByRole("region", { name: "应用通知" })).not.toBeInTheDocument();
      expect(input).toHaveValue("Keep this draft");
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends and renders five selected images together", async () => {
    const imageAttachments = Array.from({ length: 5 }, (_, index) => ({
      id: `00000000-0000-4000-8000-00000000031${index}`,
      name: `参考图-${index + 1}.png`,
      size: 4_096,
      preview: "640 × 480",
      kind: "image" as const,
      thumbnailUrl: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2Q==",
      contentUrl: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2Q==",
    }));
    vi.mocked(api.context.selectFiles).mockResolvedValueOnce(imageAttachments);
    render(<App />);

    fireEvent.click(await screen.findByLabelText("添加附件"));
    fireEvent.click(screen.getByText('添加文件'));
    const composer = screen
      .getByLabelText("向 GoodBuddy 提问")
      .closest<HTMLElement>(".composer");
    expect(composer).not.toBeNull();
    if (!composer) {
      return;
    }
    await waitFor(() =>
      expect(within(composer).getAllByText(/^参考图-\d\.png$/u)).toHaveLength(
        5,
      ),
    );
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "比较这五张图片" },
    });
    fireEvent.click(screen.getByLabelText("发送"));

    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(run.mock.calls[0]?.[0].contextIds).toEqual(
      imageAttachments.map((attachment) => attachment.id),
    );
    const userArticle = screen
      .getAllByText("比较这五张图片")
      .map((element) => element.closest("article"))
      .find((element) => element?.classList.contains("message--user"));
    expect(userArticle).not.toBeNull();
    if (!userArticle) {
      return;
    }
    expect(within(userArticle).getAllByRole("img")).toHaveLength(5);
    expect(within(userArticle).getByLabelText("消息附件")).toHaveClass(
      "message-attachments",
    );
  });

  it("imports copied files with progress, prevents duplicate pastes, and sends their context", async () => {
    const files = [new File(["notes"], "notes.txt"), new File(["doc"], "report.docx")];
    vi.mocked(api.context.getFilePath)
      .mockReturnValueOnce("C:\\notes.txt")
      .mockReturnValueOnce("C:\\report.docx");
    const attachments: ContextAttachment[] = files.map((file, index) => ({
      id: `00000000-0000-4000-8000-00000000032${index}`,
      name: file.name, kind: "text", size: 4, preview: "parsed content",
    }));
    let finish: ((attachments: ContextAttachment[]) => void) | undefined;
    vi.mocked(api.context.importFiles).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    render(<App />);
    const input = await screen.findByLabelText("向 GoodBuddy 提问");
    fireEvent.change(input, { target: { value: "Read these files" } });
    expect(fireEvent.paste(input, { clipboardData: { files } })).toBe(false);
    await waitFor(() => expect(api.context.importFiles).toHaveBeenCalledExactlyOnceWith(["C:\\notes.txt", "C:\\report.docx"], expect.any(String)));
    expect(screen.getByLabelText("添加附件")).toBeDisabled();
    act(() => fileSelectionProgressListener?.({
      phase: "saving", fileName: "report.docx", fileNumber: 2, fileCount: 2,
    }));
    expect(screen.getByText("正在保存 report.docx")).toBeInTheDocument();
    fireEvent.paste(input, { clipboardData: { files } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(api.context.importFiles).toHaveBeenCalledOnce();
    expect(run).not.toHaveBeenCalled();
    act(() => finish?.(attachments));
    expect(await screen.findByText("report.docx")).toBeInTheDocument();
    expect(input).toHaveValue("Read these files");
    await waitFor(() => expect(screen.getByLabelText("添加附件")).toBeEnabled());
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(run).toHaveBeenCalledWith(expect.objectContaining({
      prompt: "Read these files", contextIds: attachments.map(item => item.id),
    })));
    expect(api.context.addPastedImage).not.toHaveBeenCalled();
    expect(api.context.selectFiles).not.toHaveBeenCalled();
  });

  it("shows file paste failures without clearing the draft and imports large batches", async () => {
    render(<App />);
    const input = await screen.findByLabelText("向 GoodBuddy 提问");
    fireEvent.change(input, { target: { value: "Keep this draft" } });
    const file = new File(["archive"], "archive.zip");
    vi.mocked(api.context.getFilePath).mockReturnValueOnce("C:\\archive.zip");
    vi.mocked(api.context.importFiles).mockRejectedValueOnce(new Error("Error invoking remote method 'context:import-files': Error: 不支持的文件类型：.zip"));
    fireEvent.paste(input, { clipboardData: { files: [file] } });
    const notifications = await screen.findByRole("region", { name: "应用通知" });
    expect(within(notifications).getByRole("alert")).toHaveTextContent("不支持的文件类型：.zip");
    expect(screen.queryByText(/Error invoking remote method/u)).not.toBeInTheDocument();
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(input).not.toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveValue("Keep this draft");
    await waitFor(() => expect(screen.getByLabelText("添加附件")).toBeEnabled());
    vi.mocked(api.context.getFilePath).mockReturnValue("C:\\archive.zip");
    fireEvent.paste(input, { clipboardData: { files: Array(9).fill(file) } });
    await waitFor(() => expect(api.context.importFiles).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.context.importFiles).mock.calls[1]![0]).toHaveLength(9);
    await waitFor(() => expect(screen.getByLabelText("添加附件")).toBeEnabled());
    vi.mocked(api.context.getFilePath).mockReturnValue("");
    fireEvent.paste(input, { clipboardData: { files: [file] } });
    expect(await screen.findByRole("alert", {
      name: "无法读取此剪贴板文件，请保存到本地后通过附件按钮添加",
    })).toBeInTheDocument();
  });

  it("accepts pasted images without intercepting pasted text", async () => {
    vi.mocked(api.context.addPastedImage).mockResolvedValueOnce({
      id: "00000000-0000-4000-8000-000000000303",
      name: "粘贴图片.jpg",
      size: 120_000,
      preview: "1280 × 800",
      kind: "image",
      thumbnailUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",
    });
    const pastedImage = new File(
      [Uint8Array.from([0x89, 0x50, 0x4e, 0x47])],
      "pasted.png",
      { type: "image/png" },
    );
    render(<App />);

    const input = await screen.findByLabelText("向 GoodBuddy 提问");
    expect(
      fireEvent.paste(input, {
        clipboardData: {
          files: [],
          items: [
            {
              getAsFile: () => null,
              kind: "string",
              type: "text/plain",
            },
          ],
        },
      }),
    ).toBe(true);
    expect(api.context.addPastedImage).not.toHaveBeenCalled();

    fireEvent.paste(input, {
      clipboardData: {
        files: [pastedImage],
        items: [
          {
            getAsFile: () => pastedImage,
            kind: "file",
            type: "image/png",
          },
        ],
      },
    });

    await waitFor(() =>
      expect(api.context.addPastedImage).toHaveBeenCalledWith({
        data: Uint8Array.from([0x89, 0x50, 0x4e, 0x47]),
        mimeType: "image/png",
      }),
    );
    expect(api.context.addPastedImage).toHaveBeenCalledTimes(1);
    expect(api.context.readClipboard).not.toHaveBeenCalled();
    const composer = input.closest<HTMLElement>(".composer");
    expect(composer).not.toBeNull();
    if (!composer) {
      return;
    }
    expect(
      await within(composer).findByText("粘贴图片.jpg"),
    ).toBeInTheDocument();
    expect(
      within(composer).queryByRole("button", {
        name: "截取当前屏幕",
      }),
    ).not.toBeInTheDocument();
    expect(
      within(composer).queryByRole("button", {
        name: "捕获应用窗口",
      }),
    ).not.toBeInTheDocument();
    expect(
      within(composer).queryByRole("button", {
        name: "读取剪贴板",
      }),
    ).not.toBeInTheDocument();
  });

  it("keeps a draft in chat when Enter is pressed while the runtime loads", async () => {
    vi.mocked(api.agent.getStatus).mockReturnValue(new Promise(() => {}));
    render(<App />);

    const composer = screen.getByLabelText("向 GoodBuddy 提问");
    fireEvent.change(composer, {
      target: { value: "等待 Runtime" },
    });
    fireEvent.keyDown(composer, { key: "Enter" });

    expect(composer).toHaveValue("等待 Runtime");
    expect(
      screen.queryByRole("heading", { name: "设置中心" }),
    ).not.toBeInTheDocument();
    expect(
      await screen.findByText("Agent Runtime 正在加载，请稍后重试"),
    ).toBeInTheDocument();
    expect(run).not.toHaveBeenCalled();
  });

  it("keeps a new-conversation draft in chat when the runtime is unavailable", async () => {
    vi.mocked(api.agent.getStatus).mockResolvedValue({
      id: "setup",
      label: "需要配置模型",
      available: false,
      supportsToolExecution: false,
      detail: "请配置模型",
    });
    render(<App />);

    expect(
      await screen.findByRole("heading", { name: "设置中心" }),
    ).toBeInTheDocument();
    const newConversation = screen.getByRole("button", {
      name: /新建对话/u,
    });
    fireEvent.click(newConversation);

    const composer = screen.getByLabelText("向 GoodBuddy 提问");
    await waitFor(() => expect(composer).toHaveFocus());
    fireEvent.change(composer, {
      target: { value: "保留这条草稿" },
    });
    fireEvent.keyDown(composer, { key: "Enter" });

    expect(composer).toHaveValue("保留这条草稿");
    expect(
      screen.queryByRole("heading", { name: "设置中心" }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("发送")).toBeDisabled();
    expect(run).not.toHaveBeenCalled();
  });

  it("opens chat and focuses the composer for tray conversations", async () => {
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: '设置' }));
    expect(
      await screen.findByRole("heading", { name: "设置中心" }),
    ).toBeInTheDocument();

    act(() => newConversationListener?.());

    const composer = await screen.findByLabelText("向 GoodBuddy 提问");
    await waitFor(() => expect(composer).toHaveFocus());
  });

  it("reuses the active empty conversation and preserves its draft", async () => {
    render(<App />);

    const composer = await screen.findByLabelText("向 GoodBuddy 提问");
    fireEvent.change(composer, {
      target: { value: "尚未发送的草稿" },
    });
    const newConversation = screen.getByRole("button", {
      name: /新建对话/u,
    });
    fireEvent.click(newConversation);
    fireEvent.click(newConversation);

    expect(composer).toHaveValue("尚未发送的草稿");
    expect(
      screen.getAllByRole("button", {
        name: "更多会话操作 新对话",
      }),
    ).toHaveLength(1);
  });

  it("coalesces batched new-conversation requests after a used conversation", async () => {
    render(<App />);

    fireEvent.change(await screen.findByLabelText("向 GoodBuddy 提问"), {
      target: { value: "已有内容" },
    });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(document.querySelector(".message--user")).toHaveTextContent("已有内容"),
    );
    const requestId = run.mock.calls[0]?.[0].requestId;
    act(() => {
      if (requestId) {
        agentListener?.({ requestId, type: "done" });
      }
      newConversationListener?.();
      newConversationListener?.();
    });

    await waitFor(() =>
      expect(
        screen.getAllByRole("button", {
          name: /^更多会话操作/u,
        }),
      ).toHaveLength(2),
    );
  });

  it("opens a workspace Markdown file in the right-side preview", async () => {
    vi.mocked(api.workspace.listDirectory).mockResolvedValue({
      path: "",
      entries: [
        {
          name: "README.md",
          path: "README.md",
          type: "file",
        },
      ],
      truncated: false,
    });
    vi.mocked(api.workspace.readFile).mockResolvedValue({
      path: "README.md",
      name: "README.md",
      content: "# 工作区说明",
      mimeType: "text/markdown",
      size: 19,
      offsetBytes: 0,
      nextOffsetBytes: 19,
      truncated: false,
    });
    render(<App />);

    fireEvent.click(screen.getByLabelText("切换助手工作栏"));
    fireEvent.click(await screen.findByRole("tab", { name: "工作区" }));
    fireEvent.click(await screen.findByRole("button", { name: "README.md" }));

    expect(
      await screen.findByRole("heading", { name: "工作区说明" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "工作区" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.queryByRole("tab", { name: "预览" })).not.toBeInTheDocument();
    expect(api.workspace.readFile).toHaveBeenCalledWith(
      projectId,
      "README.md",
      0,
    );
    fireEvent.click(screen.getByRole("button", { name: "复制相对路径" }));
    await waitFor(() =>
      expect(api.clipboard.writeText).toHaveBeenCalledWith("README.md"),
    );
    fireEvent.click(screen.getByRole("button", { name: "使用系统应用打开" }));
    await waitFor(() =>
      expect(api.workspace.openPath).toHaveBeenCalledWith(projectId, "README.md", "file"),
    );
    fireEvent.click(screen.getByRole("button", { name: "返回工作区" }));
    expect(
      await screen.findByRole("button", { name: "README.md" }),
    ).toBeInTheDocument();
  });

  it("opens multiple current-project terminals without a second target picker", async () => {
    render(<App />);

    fireEvent.click(screen.getByLabelText("切换助手工作栏"));
    const add = await screen.findByRole("button", {
      name: "打开工作栏应用",
    });
    for (let count = 1; count <= 2; count += 1) {
      fireEvent.click(add);
      fireEvent.click(
        await screen.findByRole("button", {
          name: /打开当前项目的用户终端/u,
        }),
      );
      expect(
        await screen.findByRole("tab", {
          name: `终端 ${count}`,
        }),
      ).toHaveAttribute("aria-selected", "true");
    }

    expect(
      screen.getByRole("button", { name: "打开工作栏应用" }),
    ).toBeVisible();
    expect(screen.getAllByRole("tab", { name: /^终端 \d+$/u })).toHaveLength(2);
  });

  it("opens workspace entries from their row actions", async () => {
    vi.mocked(api.workspace.listDirectory).mockResolvedValue({
      path: "",
      entries: [
        { name: "docs", path: "docs", type: "directory" },
        { name: "README.md", path: "README.md", type: "file" },
      ],
      truncated: false,
    });
    render(<App />);

    fireEvent.click(screen.getByLabelText("切换助手工作栏"));
    fireEvent.click(await screen.findByRole("tab", { name: "工作区" }));
    fireEvent.click(await screen.findByLabelText("docs 的更多操作"));
    fireEvent.click(within(screen.getByRole("menu", { name: "docs" })).getByRole("menuitem", { name: "使用系统应用打开" }));
    fireEvent.click(screen.getByLabelText("README.md 的更多操作"));
    fireEvent.click(within(screen.getByRole("menu", { name: "README.md" })).getByRole("menuitem", { name: "使用系统应用打开" }));
    await waitFor(() =>
      expect(api.workspace.openPath).toHaveBeenCalledWith(
        projectId,
        "docs",
        "directory",
      ),
    );
    expect(api.workspace.openPath).toHaveBeenCalledWith(
      projectId,
      "README.md",
      "file",
    );
  });

  it("refreshes generated workspace files when a run completes", async () => {
    vi.mocked(api.workspace.listDirectory).mockImplementation(
      async (_projectId, path) => ({
        path,
        entries:
          vi.mocked(api.workspace.getChanges).mock.calls.length >= 2
            ? [
                {
                  name: "tree-only.txt",
                  path: "tree-only.txt",
                  type: "file" as const,
                },
              ]
            : [],
        truncated: false,
      }),
    );
    vi.mocked(api.workspace.getChanges)
      .mockResolvedValueOnce({
        rootPath: project.rootPath,
        available: true,
        status: "",
        patch: "",
        files: [],
        truncated: false,
      })
      .mockResolvedValueOnce({
        rootPath: project.rootPath,
        available: true,
        status: "?? generated.md",
        patch: "",
        files: [{ path: "generated.md", status: "??" }],
        truncated: false,
      });
    render(<App />);

    fireEvent.click(screen.getByLabelText("切换助手工作栏"));
    fireEvent.click(await screen.findByRole("tab", { name: "工作区" }));
    await waitFor(() =>
      expect(api.workspace.getChanges).toHaveBeenCalledOnce(),
    );
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "生成文件" },
    });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const requestId = run.mock.calls[0]?.[0].requestId;
    act(() => {
      if (requestId) {
        agentListener?.({ requestId, type: "done" });
      }
    });

    expect(await screen.findByText("generated.md")).toBeInTheDocument();
    expect(await screen.findByText("tree-only.txt")).toBeInTheDocument();
  });

  describe("Git project switch detection", () => {
    const secondProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000102",
      name: "Second project",
      rootPath: "C:\\Second",
      executionSpace: { kind: "local" as const, rootPath: "C:\\Second" },
    };
    const repositoryChanges = {
      rootPath: project.rootPath,
      available: true,
      status: "?? first-only.md",
      patch: "",
      files: [{ path: "first-only.md", status: "??" }],
      truncated: false,
    };
    const nonRepositoryChanges = {
      rootPath: secondProject.rootPath,
      available: false,
      status: "",
      patch: "",
      files: [],
      truncated: false,
    };

    beforeEach(() => {
      localStorage.setItem("goodbuddy.active-project.v1", projectId);
      localStorage.setItem("goodbuddy.workbar-layout.v1", JSON.stringify({
        instances: [
          { id: "10000000-0000-4000-8000-000000000001", appId: "tasks", title: "任务中心" },
          { id: "10000000-0000-4000-8000-000000000002", appId: "workspace", title: "工作区" },
        ],
        activeInstanceId: "10000000-0000-4000-8000-000000000002",
        expanded: true,
        dock: "right",
        widthRatio: 0.3,
        taskScope: "current-project",
      }));
      vi.spyOn(api.projects, "list").mockResolvedValue([project, secondProject]);
      vi.spyOn(api.workspace, "listDirectory").mockResolvedValue({
        path: "", entries: [], truncated: false,
      });
    });

    it("detects a Git project with restored workspace selection without refresh", async () => {
      vi.spyOn(api.workspace, "getChanges")
        .mockResolvedValueOnce({ ...nonRepositoryChanges, rootPath: project.rootPath })
        .mockResolvedValueOnce({ ...repositoryChanges, rootPath: secondProject.rootPath });
      render(<App />);
      fireEvent.click(screen.getByLabelText("切换助手工作栏"));
      expect(await screen.findByRole("tab", { name: "工作区" })).toHaveAttribute("aria-selected", "true");
      await waitFor(() => expect(api.workspace.getChanges).toHaveBeenCalledWith(projectId));
      expect(screen.queryByRole("tab", { name: "Git 工作区" })).not.toBeInTheDocument();

      selectProjectOption(secondProject.name);

      expect(await screen.findByRole("tab", { name: "Git 工作区" })).toBeVisible();
      expect(api.workspace.getChanges).toHaveBeenLastCalledWith(secondProject.id);
      expect(api.workspace.getChanges).toHaveBeenCalledTimes(2);
    });

    it.each(["non-repository", "error result", "rejection"] as const)(
      "clears previous Git flags and files when switching to a %s",
      async (outcome) => {
        const next = deferred<Awaited<ReturnType<DesktopApi["workspace"]["getChanges"]>>>();
        vi.spyOn(api.workspace, "getChanges")
          .mockResolvedValueOnce(repositoryChanges)
          .mockReturnValueOnce(next.promise);
        render(<App />);
        fireEvent.click(screen.getByLabelText("切换助手工作栏"));
        fireEvent.click(await screen.findByRole("tab", { name: "Git 工作区" }));
        expect(await screen.findByText("first-only.md")).toBeVisible();

        selectProjectOption(secondProject.name);
        await waitFor(() => expect(api.workspace.getChanges).toHaveBeenLastCalledWith(secondProject.id));
        expect(screen.queryByRole("tab", { name: "Git 工作区" })).not.toBeInTheDocument();
        expect(screen.queryByText("first-only.md")).not.toBeInTheDocument();
        await act(async () => {
          if (outcome === "rejection") next.reject(new Error("Git offline"));
          else next.resolve({ ...nonRepositoryChanges, ...(outcome === "error result" ? { error: "Git offline" } : {}) });
        });

        expect(screen.queryByRole("tab", { name: "Git 工作区" })).not.toBeInTheDocument();
        expect(screen.queryByText("first-only.md")).not.toBeInTheDocument();
      },
    );

    it.each(["error result", "rejection"] as const)(
      "preserves same-project Git flags and files after a refresh %s",
      async (outcome) => {
        const getChanges = vi.spyOn(api.workspace, "getChanges").mockResolvedValueOnce(repositoryChanges);
        render(<App />);
        fireEvent.click(screen.getByLabelText("切换助手工作栏"));
        fireEvent.click(await screen.findByRole("tab", { name: "Git 工作区" }));
        expect(await screen.findByText("first-only.md")).toBeVisible();
        if (outcome === "rejection") getChanges.mockRejectedValueOnce(new Error("Git offline"));
        else getChanges.mockResolvedValueOnce({ ...nonRepositoryChanges, rootPath: project.rootPath, error: "Git offline" });

        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name: "刷新工作区文件" }));
        });

        await waitFor(() => expect(getChanges).toHaveBeenCalledTimes(2));
        expect(screen.getByRole("tab", { name: "Git 工作区" })).toBeVisible();
        expect(screen.getByText("first-only.md")).toBeVisible();
      },
    );
  });

  it("adds a new external binding to the current selection without re-enabling an excluded library", async () => {
    const existing = { id: '11111111-1111-4111-8111-111111111111', name: 'Existing', description: '', storageMode: 'managed' as const, graphEnabled: false, graphStrategy: 'rules' as const, sourceCount: 0, documentCount: 0, indexedDocumentCount: 0 };
    const excluded = { ...existing, id: '22222222-2222-4222-8222-222222222222', name: 'Excluded' };
    const instance = { id: 'instance-1', name: 'Company Dify', provider: 'dify' as const, baseUrl: 'https://knowledge.example', enabled: true, credentialStatus: 'configured' as const, probeStatus: 'catalog-ready' as const, bindingCount: 0 };
    const created = { ...existing, id: '33333333-3333-4333-8333-333333333333', name: 'Remote handbook', external: { knowledgeBaseId: '33333333-3333-4333-8333-333333333333', instanceId: instance.id, provider: 'dify' as const, remoteKnowledgeBaseId: 'remote-1', remoteName: 'Remote handbook', commonConfig: { resultLimit: 6, requestTimeoutMs: 15000, maxSnippetCharacters: 4000 }, providerConfig: { provider: 'dify' as const, useDatasetDefaults: true as const }, lastVerifiedAt: '2026-09-12' } };
    const initial = { libraries: [existing, excluded], selectedLibraryId: existing.id, sources: [], documents: [], graphNodes: [], graphRelations: [], evidence: [] };
    const updated = { ...initial, libraries: [...initial.libraries, created], selectedLibraryId: created.id };
    let persistedSnapshot = initial;
    vi.mocked(api.knowledge.getSnapshot).mockImplementation(async (libraryId) => ({
      ...persistedSnapshot,
      selectedLibraryId: libraryId ?? persistedSnapshot.selectedLibraryId,
    }));
    vi.mocked(api.knowledge.externalInstancesList).mockResolvedValue([instance]);
    vi.mocked(api.knowledge.externalCatalogList).mockResolvedValueOnce({ items: [{ id: 'remote-1', name: 'Remote handbook' }], hasMore: false });
    vi.mocked(api.knowledge.externalCatalogGet).mockResolvedValueOnce({ id: 'remote-1', name: 'Remote handbook' });
    vi.mocked(api.knowledge.externalBindingsCreate).mockImplementationOnce(async () => {
      persistedSnapshot = updated;
      return updated;
    });
    vi.mocked(api.conversations.list).mockResolvedValueOnce([{ id: '44444444-4444-4444-8444-444444444444', projectId, title: 'External scope test', updatedAt: 200, messages: [], knowledgeLibraryIds: [existing.id] }]);
    render(<App />);
    await screen.findByRole('button', { name: /^External scope test/u });
    fireEvent.click(screen.getByRole('button', { name: '知识库' }));
    fireEvent.click(await screen.findByRole('button', { name: '新建知识库' }));
    fireEvent.click(screen.getByRole('button', { name: 'Dify' }));
    fireEvent.click(screen.getByRole('button', { name: '外部实例' }));
    fireEvent.click(within(screen.getByRole('menu', { name: '外部实例' })).getByRole('menuitemradio', { name: /Company Dify/u }));
    fireEvent.click(await screen.findByRole('button', { name: /Remote handbook/u }));
    fireEvent.change(screen.getByLabelText('测试查询'), { target: { value: 'network policy' } });
    fireEvent.click(screen.getByRole('button', { name: '测试检索' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '添加知识库' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '添加知识库' }));
    await screen.findByRole('heading', { name: 'Remote handbook' }, { timeout: 5_000 });
    // Polling can also refresh another selection; every snapshot must retain the created binding.
    await waitFor(() => expect(api.knowledge.getSnapshot).toHaveBeenCalledWith(created.id));
    fireEvent.click(screen.getByRole('button', { name: /^External scope test/u }));
    openComposerOptions();
    fireEvent.click(await screen.findByRole('button', { name: '选择知识库，本次已启用 2 个' }));
    expect(screen.getByRole('checkbox', { name: /Existing/u })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Excluded/u })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Remote handbook.*Dify.*Company Dify/u })).toBeChecked();
  }, 15_000);

  it("ignores stale Git changes after switching projects", async () => {
    const secondProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000102",
      name: "第二项目",
      rootPath: "C:\\Second",
      executionSpace: {
        kind: "local" as const,
        rootPath: "C:\\Second",
      },
    };
    vi.mocked(api.projects.list).mockResolvedValueOnce([
      project,
      secondProject,
    ]);
    let resolveFirst:
      | ((
          value: Awaited<ReturnType<DesktopApi["workspace"]["getChanges"]>>,
        ) => void)
      | undefined;
    let resolveSecond:
      | ((
          value: Awaited<ReturnType<DesktopApi["workspace"]["getChanges"]>>,
        ) => void)
      | undefined;
    vi.mocked(api.workspace.getChanges)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve;
          }),
      );
    render(<App />);

    fireEvent.click(screen.getByLabelText("切换助手工作栏"));
    fireEvent.click(await screen.findByRole("tab", { name: "工作区" }));
    await waitFor(() =>
      expect(api.workspace.getChanges).toHaveBeenCalledWith(projectId),
    );
    fireEvent.click(screen.getByLabelText("切换助手工作栏"));
    selectProjectOption(secondProject.name);
    await waitFor(() =>
      expect(api.workspace.getChanges).toHaveBeenCalledWith(secondProject.id),
    );

    resolveSecond?.({
      rootPath: secondProject.rootPath,
      available: true,
      status: "?? second.md",
      patch: "",
      files: [{ path: "second.md", status: "??" }],
      truncated: false,
    });
    fireEvent.click(screen.getByLabelText("切换助手工作栏"));
    fireEvent.click(await screen.findByRole("tab", { name: "Git 工作区" }));
    expect(await screen.findByText("second.md")).toBeInTheDocument();
    await act(async () => {
      resolveFirst?.({
        rootPath: project.rootPath,
        available: true,
        status: "?? stale.md",
        patch: "",
        files: [{ path: "stale.md", status: "??" }],
        truncated: false,
      });
    });

    await waitFor(() =>
      expect(screen.queryByText("stale.md")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("second.md")).toBeInTheDocument();
  });

  it("applies and persists a dark appearance from Settings", async () => {
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: '设置' }));
    await screen.findByRole("heading", { name: "设置中心" }, { timeout: 3000 });
    fireEvent.click(screen.getByRole("tab", { name: "外观" }));
    fireEvent.click(screen.getByRole("radio", { name: /暗色/u }));

    await waitFor(() =>
      expect(document.documentElement.dataset.theme).toBe("dark"),
    );
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(localStorage.getItem("goodbuddy.appearance-theme")).toBe("dark");
  });

  it('applies frosted glass only after saving and removes it when disabled', async () => {
    const updates = api.updates!
    const { container, unmount } = render(<App />)
    const shell = container.querySelector('.app-shell')
    expect(shell).not.toHaveAttribute('data-frosted-glass')
    expect(document.documentElement).not.toHaveAttribute('data-frosted-glass')
    fireEvent.click(await screen.findByRole('button', { name: '设置' }))
    fireEvent.click(await screen.findByRole('tab', { name: '外观' }))
    const toggle = screen.getByRole('switch', { name: '透明磨砂特效' })
    expect(toggle.closest('.toggle-row')?.firstElementChild).toHaveTextContent('透明磨砂特效')
    expect(toggle.closest('.toggle-row')?.lastElementChild).toBe(toggle)
    await waitFor(() => expect(toggle).toBeEnabled())
    const saved = { ...await updates.getSettings(), transparentFrostedEffectEnabled: true }
    let resolveSave!: (settings: ApplicationSettings) => void
    vi.mocked(updates.updateSettings).mockImplementationOnce(() => new Promise(resolve => { resolveSave = resolve }))
    fireEvent.click(toggle)
    expect(toggle).toBeDisabled()
    expect(toggle).not.toBeChecked()
    expect(shell).not.toHaveAttribute('data-frosted-glass')
    expect(document.documentElement).not.toHaveAttribute('data-frosted-glass')
    expect(updates.updateSettings).toHaveBeenLastCalledWith({ transparentFrostedEffectEnabled: true })
    await act(async () => resolveSave(saved))
    expect(toggle).toBeChecked()
    expect(toggle).toBeEnabled()
    expect(shell).toHaveAttribute('data-frosted-glass', 'true')
    expect(document.documentElement).toHaveAttribute('data-frosted-glass', 'true')
    fireEvent.click(toggle)
    await waitFor(() => {
      expect(toggle).not.toBeChecked()
      expect(toggle).toBeEnabled()
      expect(shell).not.toHaveAttribute('data-frosted-glass')
      expect(document.documentElement).not.toHaveAttribute('data-frosted-glass')
    })
    expect(updates.updateSettings).toHaveBeenLastCalledWith({ transparentFrostedEffectEnabled: false })
    fireEvent.click(toggle)
    await waitFor(() => expect(shell).toHaveAttribute('data-frosted-glass', 'true'))
    unmount()
    expect(document.documentElement).not.toHaveAttribute('data-frosted-glass')
    const reloaded = render(<App />)
    await waitFor(() => expect(reloaded.container.querySelector('.app-shell')).toHaveAttribute('data-frosted-glass', 'true'))
    expect(document.documentElement).toHaveAttribute('data-frosted-glass', 'true')
  })

  it('retains confirmed frosted glass after a failed save and allows rereading locked settings', async () => {
    const updates = api.updates!
    await updates.updateSettings({ transparentFrostedEffectEnabled: true })
    const { container } = render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '设置' }))
    fireEvent.click(await screen.findByRole('tab', { name: '外观' }))
    const toggle = screen.getByRole('switch', { name: '透明磨砂特效' })
    await waitFor(() => {
      expect(toggle).toBeEnabled()
      expect(toggle).toBeChecked()
    })
    vi.mocked(updates.updateSettings).mockRejectedValueOnce(new Error('response lost'))
    vi.mocked(updates.getSettings).mockRejectedValueOnce(new Error('read unavailable'))
    fireEvent.click(toggle)
    await screen.findByText('无法确认保存结果，请重新读取后再修改。')
    expect(toggle).toBeChecked()
    expect(toggle).toBeDisabled()
    expect(container.querySelector('.app-shell')).toHaveAttribute('data-frosted-glass', 'true')
    expect(document.documentElement).toHaveAttribute('data-frosted-glass', 'true')
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(toggle).toBeEnabled())
    fireEvent.click(toggle)
    await waitFor(() => {
      expect(toggle).not.toBeChecked()
      expect(container.querySelector('.app-shell')).not.toHaveAttribute('data-frosted-glass')
    })
  })

  it("loads token usage in activity and refreshes it on demand after a run", async () => {
    vi.mocked(api.usage.getTokenSummary).mockResolvedValueOnce({
      totals: {
        callCount: 1,
        input: 100,
        output: 20,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 120,
      },
      records: [
        {
          requestId: "usage-request-1",
          projectId,
          projectName: project.name,
          conversationId: "usage-conversation-1",
          conversationTitle: "用量会话",
          runtime: "model",
          provider: "anthropic",
          model: "sonnet-5",
          callCount: 1,
          input: 100,
          output: 20,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 120,
        },
      ],
    });

    render(<App />);
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "统计用量" },
    });
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }

    fireEvent.click(screen.getByText("运行记录"));
    fireEvent.click(await screen.findByRole("tab", { name: "用量统计" }));
    const stats = await screen.findByLabelText("Token 用量统计");
    expect(
      screen.getByRole("heading", { level: 1, name: "运行记录" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^专家角色：/u }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText("切换助手工作栏")).toBeInTheDocument();
    await waitFor(() =>
      expect(api.usage.getTokenSummary).toHaveBeenCalledOnce(),
    );
    expect(within(stats).getByText("120")).toBeInTheDocument();

    vi.mocked(api.usage.getTokenSummary).mockResolvedValueOnce({
      totals: {
        callCount: 2,
        input: 300,
        output: 45,
        cacheRead: 10,
        cacheWrite: 5,
        totalTokens: 360,
      },
      records: [
        {
          requestId: request.requestId,
          projectId,
          projectName: project.name,
          conversationId: request.conversationId,
          conversationTitle: "用量会话",
          runtime: "model",
          provider: "anthropic",
          model: "sonnet-5",
          callCount: 2,
          input: 300,
          output: 45,
          cacheRead: 10,
          cacheWrite: 5,
          totalTokens: 360,
        },
      ],
    });
    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "done",
      });
    });
    await waitFor(() =>
      expect(screen.queryByLabelText("停止生成")).not.toBeInTheDocument(),
    );
    expect(api.usage.getTokenSummary).toHaveBeenCalledOnce();
    expect(within(stats).getByText("120")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "刷新" }));
    await waitFor(() =>
      expect(api.usage.getTokenSummary).toHaveBeenCalledTimes(2),
    );
    expect(await within(stats).findByText("345")).toBeInTheDocument();
  });

  it("refreshes visible activity records every 15 seconds without following live updates", async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "定时刷新运行记录" },
    });
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const requestId = run.mock.calls[0]![0].requestId;
    const realSetInterval = window.setInterval.bind(window);
    const refreshTicks: Array<() => void> = [];
    const intervalSpy = vi
      .spyOn(window, "setInterval")
      .mockImplementation(((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
        if (timeout === 15_000 && typeof handler === "function") {
          refreshTicks.push(handler as () => void);
        }
        return realSetInterval(handler, timeout, ...args);
      }) as typeof window.setInterval);
    try {
      fireEvent.click(screen.getByRole("button", { name: "运行记录" }));
      await screen.findByRole("heading", { level: 1, name: "运行记录" });
      await waitFor(() =>
        expect(api.usage.getTokenSummary).toHaveBeenCalledOnce(),
      );
      const items = () =>
        document.querySelectorAll(".activity-list__item").length;
      const baseline = items();
      expect(baseline).toBeGreaterThan(0);
      act(() =>
        agentListener?.({
          requestId,
          type: "tool",
          callId: "interval-tool",
          name: "read",
          state: "running",
          summary: "定时刷新工具",
        }),
      );
      // The page keeps its snapshot until the next periodic refresh.
      expect(items()).toBe(baseline);
      expect(refreshTicks).toHaveLength(2);
      act(() => refreshTicks.forEach((tick) => tick()));
      expect(items()).toBeGreaterThan(baseline);
      await waitFor(() =>
        expect(api.usage.getTokenSummary).toHaveBeenCalledTimes(2),
      );
    } finally {
      intervalSpy.mockRestore();
    }
  });

  it("omits work mode controls from the composer and project form", async () => {
    render(<App />);

    await screen.findByLabelText("向 GoodBuddy 提问");
    expect(screen.queryByRole("button", { name: /工作模式/u })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '当前项目' }));
    fireEvent.click(screen.getByRole('button', { name: '新建项目' }));
    const dialog = screen.getByRole("dialog", { name: "新建项目" });
    expect(within(dialog).queryByRole("group", { name: "默认模式" })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Plan/u })).toBeNull();
  });

  it("matches the expert keyboard menu to the model picker", async () => {
    render(<App />);

    const expertTrigger = await screen.findByRole("button", {
      name: "专家角色：通用助手",
    });
    expect(expertTrigger).toHaveClass("model-button");
    fireEvent.keyDown(expertTrigger, { key: "ArrowDown" });

    const expertMenu = screen.getByRole("menu", {
      name: "专家角色",
    });
    expect(expertMenu).toHaveClass("runtime-picker__menu");
    const generalExpert = within(expertMenu).getByRole("menuitemradio", {
      name: /^通用助手/u,
    });
    const expertTeam = within(expertMenu).getByRole("menuitemradio", {
      name: /^专家团队（并行）/u,
    });
    await waitFor(() => expect(generalExpert).toHaveFocus());
    fireEvent.keyDown(generalExpert, { key: "ArrowDown" });
    expect(expertTeam).toHaveFocus();
    fireEvent.keyDown(expertTeam, { key: "Escape" });
    expect(expertTrigger).toHaveFocus();
    expect(
      screen.queryByRole("menu", { name: "专家角色" }),
    ).not.toBeInTheDocument();

    const contextTrigger = screen.getByRole("button", { name: "故事图谱与知识库" });
    fireEvent.click(contextTrigger);
    expect(screen.getByRole("dialog", { name: "故事图谱与知识库" })).toBeVisible();
    await waitFor(() => expect(screen.getByRole("switch", { name: "使用故事图谱" })).toHaveFocus());
    fireEvent.keyDown(screen.getByRole("switch", { name: "使用故事图谱" }), { key: "Escape" });
    expect(contextTrigger).toHaveFocus();
    expect(contextTrigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(contextTrigger);
    fireEvent.pointerDown(screen.getByLabelText("向 GoodBuddy 提问"));
    expect(contextTrigger).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByRole("menu", { name: "工作模式" }),
    ).not.toBeInTheDocument();
  });

  it("saves the story graph switch through the conversation API and restores it on reload", async () => {
    installRemoteProjectsSetting(false);
    const id = "00000000-0000-4000-8000-000000000311";
    const saved = { id, projectId: project.id, title: "Story preference", updatedAt: 1, messages: [] };
    vi.mocked(api.conversations.list).mockResolvedValue([saved]);
    const pending = deferred<void>();
    vi.mocked(api.conversations.setStoryGraph).mockImplementationOnce(() => pending.promise);
    const view = render(<App />);
    await screen.findByLabelText("向 GoodBuddy 提问");
    openComposerOptions();
    const toggle = await screen.findByRole("switch", { name: "使用故事图谱" });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    await waitFor(() => expect(api.conversations.setStoryGraph).toHaveBeenCalledWith({ conversationId: id, enabled: false }));
    expect(toggle).toBeChecked();
    expect(toggle).toBeDisabled();
    await act(async () => pending.resolve());
    await waitFor(() => { expect(toggle).not.toBeChecked(); expect(toggle).toBeEnabled(); });
    view.unmount();
    vi.mocked(api.conversations.list).mockResolvedValue([{ ...saved, storyGraphEnabled: false }]);
    render(<App />);
    await screen.findByLabelText("向 GoodBuddy 提问");
    openComposerOptions();
    expect(await screen.findByRole("switch", { name: "使用故事图谱" })).not.toBeChecked();
    expect(api.agent.run).not.toHaveBeenCalled();
  });

  it("groups composer tools and exposes clear control descriptions", async () => {
    render(<App />);

    const composer = (
      await screen.findByLabelText("向 GoodBuddy 提问")
    ).closest<HTMLElement>(".composer");
    expect(composer).not.toBeNull();

    const contentTools = within(composer!).getByRole("group", {
      name: "添加内容",
    });
    expect(
      within(contentTools).getByRole("button", { name: "添加附件" }),
    ).toHaveAttribute("title", "添加附件");
    expect(
      within(contentTools).getByRole("button", { name: "语音输入" }),
    ).toHaveAttribute("title", "语音转文字，转写后可编辑再发送");

    const conversationSettings = within(composer!).getByRole("group", {
      name: "对话设置",
    });
    // The role chip sits in the input's top-left corner, before the textarea.
    const inputArea = composer!.querySelector<HTMLElement>(".composer__input")!;
    const expertTrigger = within(inputArea).getByRole("button", { name: "专家角色：通用助手" });
    expect(expertTrigger.compareDocumentPosition(screen.getByLabelText("向 GoodBuddy 提问")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(conversationSettings).queryByRole("button", { name: "专家角色：通用助手" })).not.toBeInTheDocument();
    // Toolbar order: context sources, Runtime, then Runtime-specific settings.
    const contextTrigger = within(conversationSettings).getByRole("button", { name: "故事图谱与知识库" });
    const runtimeTrigger = within(conversationSettings).getByRole("button", { name: /默认模型/u });
    expect(contextTrigger).toHaveAttribute("aria-expanded", "false");
    expect(contextTrigger.compareDocumentPosition(runtimeTrigger) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      within(conversationSettings).queryByRole("button", {
        name: /工作模式/u,
      }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("向 GoodBuddy 提问")).toHaveAttribute(
      "placeholder",
       "Enter 发送 · Shift+Enter 换行 · Ctrl+V 粘贴\nCtrl+N 新建对话 · Ctrl+Shift+Space 快捷唤起",
    );
    expect(
      within(conversationSettings).getByRole("button", {
        name: /默认模型/u,
      }),
    ).toHaveAttribute("title", expect.stringContaining("Runtime 和模型"));
  });

  it("reopens the last local project and persists manual selection", async () => {
    const secondProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000102",
      name: "第二项目",
      rootPath: "C:\\Second",
      executionSpace: {
        kind: "local" as const,
        rootPath: "C:\\Second",
      },
    };
    vi.mocked(api.projects.list).mockResolvedValueOnce([
      project,
      secondProject,
    ]);
    localStorage.setItem("goodbuddy.active-project.v1", secondProject.id);

    render(<App />);

    const trigger = await screen.findByRole("button", { name: "当前项目" });
    await waitFor(() => expect(trigger).toHaveTextContent(secondProject.name));
    expect(
      screen.queryByRole("button", {
        name: /工作模式/u,
      }),
    ).not.toBeInTheDocument();

    selectProjectOption(project.name);
    await waitFor(() =>
      expect(localStorage.getItem("goodbuddy.active-project.v1")).toBe(
        project.id,
      ),
    );
  });

  it("reopens the last channel project", async () => {
    const channelProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000211",
      name: "微信 ClawBot",
      kind: "channel" as const,
      channel: "weixin" as const,
    };
    vi.mocked(api.projects.list).mockResolvedValueOnce([project, channelProject]);
    localStorage.setItem("goodbuddy.active-project.v1", channelProject.id);

    render(<App />);

    const trigger = await screen.findByRole("button", { name: "当前项目" });
    await waitFor(() => expect(trigger).toHaveTextContent(channelProject.name));
  });

  it("persists a new local conversation before queueing its first message", async () => {
    const secondProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000105",
      name: "新本地项目",
      rootPath: "C:\\NewLocal",
      executionSpace: {
        kind: "local" as const,
        rootPath: "C:\\NewLocal",
      },
    };
    const persistence = deferred<void>();
    vi.mocked(api.projects.list).mockResolvedValueOnce([
      project,
      secondProject,
    ]);
    vi.mocked(api.conversations.saveLocal).mockImplementation(async (batch) => {
      if (
        batch.some(
          (conversation) => conversation.header.projectId === secondProject.id,
        )
      ) {
        await persistence.promise;
      }
    });
    render(<App />);
    expect(
      await screen.findByRole("button", { name: "当前项目" }),
    ).toHaveTextContent(project.name);

    selectProjectOption(secondProject.name);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "当前项目" }),
      ).toHaveTextContent(secondProject.name),
    );
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "首条消息必须先保存会话" },
    });
    await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
    fireEvent.click(screen.getByLabelText("发送"));

    await waitFor(() =>
      expect(api.conversations.saveLocal).toHaveBeenCalledWith([
        expect.objectContaining({
          header: expect.objectContaining({
            projectId: secondProject.id,
          }),
        }),
      ]),
    );
    expect(api.conversationQueue.enqueueUser).not.toHaveBeenCalled();

    persistence.resolve(undefined);
    await waitFor(() =>
      expect(api.conversationQueue.enqueueUser).toHaveBeenCalledOnce(),
    );
    const projectSaveIndex = vi
      .mocked(api.conversations.saveLocal)
      .mock.calls.findIndex(([batch]) =>
        batch.some(
          (conversation) => conversation.header.projectId === secondProject.id,
        ),
      );
    expect(projectSaveIndex).toBeGreaterThanOrEqual(0);
    expect(
      vi.mocked(api.conversations.saveLocal).mock.invocationCallOrder[
        projectSaveIndex
      ],
    ).toBeLessThan(
      vi.mocked(api.conversationQueue.enqueueUser).mock.invocationCallOrder[0]!,
    );
  });

  it("starts in the first local project instead of restoring an SSH project", async () => {
    const remoteProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000103",
      name: "远程项目",
      rootPath: "/srv/project",
      runtimeSelection: { provider: "opencode" as const },
      executionSpace: {
        kind: "ssh" as const,
        hostId: "00000000-0000-4000-8000-000000000203",
        remoteRootPath: "/srv/project",
      },
      builtInDefault: false,
    };
    vi.mocked(api.projects.list).mockResolvedValueOnce([
      remoteProject,
      project,
    ]);
    localStorage.setItem("goodbuddy.active-project.v1", remoteProject.id);

    render(<App />);

    expect(
      await screen.findByRole("button", { name: "当前项目" }),
    ).toHaveTextContent(project.name);
    await waitFor(() =>
      expect(localStorage.getItem("goodbuddy.active-project.v1")).toBe(
        project.id,
      ),
    );
  });

  it("switches immediately to a managed SSH project and preserves supported OC and CN choices", async () => {
    installRemoteProjectsSetting(true);
    const remoteProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000119",
      name: "仅 OpenCode 远程项目",
      rootPath: "/srv/project",
      runtimeSelection: { provider: "opencode" as const },
      executionSpace: {
        kind: "ssh" as const,
        hostId: "00000000-0000-4000-8000-000000000219",
        remoteRootPath: "/srv/project",
      },
      builtInDefault: false,
    };
    vi.mocked(api.projects.list).mockResolvedValueOnce([
      project,
      remoteProject,
    ]);
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: "00000000-0000-4000-8000-000000000319",
        projectId: remoteProject.id,
        runtimeSelection: legacySelection({
          provider: "model",
          profileId: modelProfileId,
        }),
        title: "旧直连模型会话",
        updatedAt: 1_775_000_000_000,
        messages: [],
      },
      {
        id: "00000000-0000-4000-8000-000000000419",
        projectId: remoteProject.id,
        runtimeSelection: legacySelection({
          provider: "continue",
          profileId: modelProfileId,
        }),
        title: "旧 Continue 会话",
        updatedAt: 1_774_000_000_000,
        messages: [],
      },
    ]);

    render(<App />);
    await screen.findByRole("button", { name: "当前项目" });
    selectProjectOption(remoteProject.name);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "当前项目" }),
      ).toHaveTextContent(remoteProject.name),
    );
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();

    // A saved direct-model conversation remains selected on a remote project.
    const runtimeButton = await screen.findByRole("button", {
      name: /默认模型/u,
    });
    fireEvent.click(runtimeButton);
    const runtimeMenu = screen.getByRole("menu", {
      name: "执行方式和模型",
    });
    const providers = within(runtimeMenu).getByRole("group", { name: "执行方式" });
    expect(
      within(providers).getAllByRole("menuitemradio").map((item) => item.textContent),
    ).toEqual(["直连模型", "OpenCode", "Continue"]);
    const models = within(runtimeMenu).getByRole("group", { name: "模型" });
    expect(
      // Both the saved execution mode and model remain selected.
      within(models).getByRole("menuitemradio", { name: /^默认模型 · sonnet-5/u }),
    ).toHaveAttribute("aria-checked", "true");
    expect(within(models).queryByText(/自有配置/u)).not.toBeInTheDocument();
    expect(within(runtimeMenu).queryByRole("status")).not.toBeInTheDocument();
    expect(
      within(runtimeMenu).getByRole("menuitem", { name: "Runtime 设置…" }),
    ).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("button", { name: "压缩上下文" })).toBeInTheDocument();
    fireEvent.click(screen.getByText("旧 Continue 会话").closest("button")!);
    expect(
      await screen.findByRole("button", {
        name: /默认模型/u,
      }),
    ).toBeInTheDocument();
  });

  it.each(["opencode", "continue"] as const)("keeps an unselected SSH conversation inheriting the project's %s model", async (provider) => {
    installRemoteProjectsSetting(true);
    const remoteProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000119",
      name: "Fixed remote model",
      rootPath: "/srv/project",
      runtimeSelection: { provider, profileId: modelProfileId },
      executionSpace: {
        kind: "ssh" as const,
        hostId: "00000000-0000-4000-8000-000000000219",
        remoteRootPath: "/srv/project",
      },
      builtInDefault: false,
    };
    const conversationId = "00000000-0000-4000-8000-000000000319";
    vi.mocked(api.projects.list).mockResolvedValueOnce([project, remoteProject]);
    vi.mocked(api.conversations.list).mockResolvedValueOnce([{
      id: conversationId,
      projectId: remoteProject.id,
      title: "Inherited remote model",
      updatedAt: 1_775_000_000_000,
      messages: [],
    }]);

    render(<App />);
    await screen.findByRole("button", { name: "当前项目" });
    selectProjectOption(remoteProject.name);
    await waitFor(() => expect(api.agent.getStatus).toHaveBeenCalledWith(
      { provider, profileId: modelProfileId },
    ));
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "Verify inherited model" },
    });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await waitFor(() => {
      const saved = vi.mocked(api.conversations.saveLocal).mock.calls
        .flatMap(([conversations]) => conversations)
        .filter((conversation) => conversation.header.id === conversationId);
      expect(saved.length).toBeGreaterThan(0);
      expect(saved.every((conversation) => conversation.header.runtimeSelection === undefined)).toBe(true);
    });
  });

  it("keeps managed SSH histories visible while independently blocking recovery projects", async () => {
    installRemoteProjectsSetting(true);
    const first = {
      ...project,
      id: "00000000-0000-4000-8000-000000000131",
      name: "恢复项目一",
      rootPath: "/srv/one",
      runtimeSelection: { provider: "opencode" as const },
      executionSpace: {
        kind: "ssh" as const,
        hostId: "00000000-0000-4000-8000-000000000231",
        remoteRootPath: "/srv/one",
      },
      builtInDefault: false,
    };
    const second = {
      ...first,
      id: "00000000-0000-4000-8000-000000000132",
      name: "恢复项目二",
      rootPath: "/srv/two",
      executionSpace: {
        ...first.executionSpace,
        remoteRootPath: "/srv/two",
      },
    };
    const firstConversationId = "00000000-0000-4000-8000-000000000331";
    const secondConversationId = "00000000-0000-4000-8000-000000000332";
    const firstRequestId = "00000000-0000-4000-8000-000000000431";
    vi.mocked(api.projects.list).mockResolvedValueOnce([
      project,
      first,
      second,
    ]);
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: firstConversationId,
        projectId: first.id,
        runtimeSelection: { provider: "opencode" },
        title: "恢复前的会话",
        updatedAt: 1_775_000_000_000,
        messages: [
          {
            id: "00000000-0000-4000-8000-000000000531",
            role: "assistant",
            content: "恢复期间仍可查看的历史",
            createdAt: 1_775_000_000_000,
            state: "complete",
          },
        ],
      },
      {
        id: secondConversationId,
        projectId: second.id,
        runtimeSelection: { provider: "opencode" },
        title: "第二个恢复会话",
        updatedAt: 1_774_000_000_000,
        messages: [],
      },
    ]);
    vi.mocked(api.projects.remote.getRecoverySnapshot).mockResolvedValueOnce({
      recoveries: [
        {
          projectId: first.id,
          requestId: firstRequestId,
          stage: "cursor",
          current: "125",
        },
        {
          projectId: second.id,
          requestId: "00000000-0000-4000-8000-000000000432",
          stage: "agent",
        },
      ],
    });

    render(<App />);
    await screen.findByRole("button", { name: "当前项目" });
    await waitFor(() =>
      expect(api.projects.remote.getRecoverySnapshot).toHaveBeenCalledOnce(),
    );
    vi.mocked(api.conversationQueue.ready).mockClear();

    selectProjectOption(first.name);
    expect(screen.getByRole("button", { name: "当前项目" })).toHaveTextContent(
      first.name,
    );
    expect(
      await screen.findByText("恢复期间仍可查看的历史"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("正在恢复对话，已同步到事件 125"),
    ).toBeInTheDocument();
    expect(api.conversationQueue.ready).not.toHaveBeenCalledWith(
      firstConversationId,
    );

    const firstComposer = screen.getByLabelText("向 GoodBuddy 提问");
    fireEvent.change(firstComposer, {
      target: { value: "恢复完成后发送" },
    });
    fireEvent.keyDown(firstComposer, { key: "Enter" });
    expect(firstComposer).toHaveValue("恢复完成后发送");
    expect(api.conversationQueue.enqueueUser).not.toHaveBeenCalled();
    expect(screen.getByLabelText("发送")).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "当前项目" }));
    const menu = screen.getByRole("menu", { name: "当前项目" });
    expect(within(menu).getByText("正在恢复远端 Agent…")).toBeInTheDocument();
    fireEvent.click(
      within(menu)
        .getByText(project.name, { selector: "b" })
        .closest('[role="menuitemradio"]')!,
    );
    const localComposer = screen.getByLabelText("向 GoodBuddy 提问");
    fireEvent.change(localComposer, {
      target: { value: "本地项目不受影响" },
    });
    await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
    fireEvent.keyDown(localComposer, { key: "Enter" });
    await waitFor(() =>
      expect(api.conversationQueue.enqueueUser).toHaveBeenCalledOnce(),
    );

    selectProjectOption(first.name);
    act(() => {
      remoteProjectRecoveryProgressListener?.({
        projectId: first.id,
        requestId: "00000000-0000-4000-8000-000000000499",
        stage: "completed",
      });
    });
    expect(screen.getByLabelText("发送")).toBeDisabled();
    expect(firstComposer).toHaveValue("恢复完成后发送");

    act(() => {
      remoteProjectRecoveryProgressListener?.({
        projectId: first.id,
        requestId: firstRequestId,
        stage: "completed",
      });
    });
    await waitFor(() =>
      expect(screen.getByText("恢复完成")).toBeInTheDocument(),
    );
    expect(screen.getByLabelText("发送")).toBeEnabled();
    await waitFor(() =>
      expect(api.conversationQueue.ready).toHaveBeenCalledWith(
        firstConversationId,
      ),
    );
    expect(api.conversationQueue.ready).not.toHaveBeenCalledWith(
      secondConversationId,
    );
  });

  it("restores live question controls and Stop from a Main snapshot without a local run", async () => {
    const requestId = "00000000-0000-4000-8000-000000000891";
    const messageId = "00000000-0000-4000-8000-000000000892";
    const conversationId = "00000000-0000-4000-8000-000000000893";
    vi.mocked(api.conversations.list).mockResolvedValue([{
      id: conversationId, projectId: project.id, title: "Recovered question", updatedAt: Date.now(),
      activeRequest: {
        requestId, messageId, questions: [{
          requestId, type: "question", questionId: "recovered-question",
          questions: [{ header: "Recovered", question: "Answer after restart?",
            options: [{ label: "Continue", description: "Resume only this Session" }], multiple: false, custom: true }],
        }],
      },
      messages: [{ id: messageId, role: "assistant", content: "Retained output", state: "streaming", createdAt: 1 }],
    }]);
    render(<App />);
    await screen.findByText("Answer after restart?");
    fireEvent.click(screen.getByRole("button", { name: "停止生成" }));
    await waitFor(() => expect(api.agent.cancel).toHaveBeenCalledWith(requestId));
    fireEvent.click(screen.getByRole("radio", { name: /Continue/u }));
    fireEvent.click(screen.getByRole("button", { name: "提交回答" }));
    await waitFor(() => expect(api.agent.respondQuestion).toHaveBeenCalledWith(
      "recovered-question", [["Continue"]],
    ));
    expect(run).not.toHaveBeenCalled();
    expect(JSON.stringify(vi.mocked(api.conversations.saveLocal).mock.calls))
      .not.toContain('"activeRequest"');
  });

  describe("persisted terminal state convergence", () => {
    let conversationsChangedListener: (() => void) | undefined;

    const startStreamingRun = async (): Promise<{
      requestId: string;
      conversationId: string;
      assistantMessageId: string;
      userMessageId: string;
    }> => {
      conversationsChangedListener = undefined;
      vi.mocked(api.conversations.onChanged).mockImplementation((listener) => {
        conversationsChangedListener = listener;
        return () => {
          if (conversationsChangedListener === listener) {
            conversationsChangedListener = undefined;
          }
        };
      });
      render(<App />);
      fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
        target: { value: "断网期间继续执行" },
      });
      await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
      fireEvent.click(screen.getByLabelText("发送"));
      await waitFor(() => expect(run).toHaveBeenCalledOnce());
      const request = run.mock.calls[0]?.[0];
      if (
        !request?.currentAssistantMessageId ||
        !request.currentUserMessageId
      ) {
        throw new Error("Missing request");
      }
      expect(
        screen
          .getByRole("status", { name: "正在准备请求" })
          .querySelector(".message__status-dot"),
      ).not.toHaveClass("message__status-dot--active");
      expect(screen.getByLabelText("加入待发送队列")).toBeInTheDocument();
      vi.mocked(api.conversationQueue.ready).mockClear();
      return {
        requestId: request.requestId,
        conversationId: request.conversationId,
        assistantMessageId: request.currentAssistantMessageId,
        userMessageId: request.currentUserMessageId,
      };
    };

    const persistedSnapshot = (
      input: {
        conversationId: string;
        userMessageId: string;
        assistantMessageId: string;
      },
      assistant: {
        state: "streaming" | "complete" | "error";
        content: string;
        status?: string;
      },
    ): ConversationSnapshot => ({
      id: input.conversationId,
      projectId,
      runtimeSelection: legacySelection({ provider: "model", profileId: modelProfileId }),
      title: "断网期间继续执行",
      updatedAt: 1_000,
      messages: [
        {
          id: input.userMessageId,
          role: "user",
          content: "断网期间继续执行",
          createdAt: 900,
          state: "complete",
        },
        {
          id: input.assistantMessageId,
          role: "assistant",
          content: assistant.content,
          createdAt: 950,
          state: assistant.state,
          status: assistant.status,
        },
      ],
    });

    it.each(["complete", "error"] as const)("does not revive a locally %s message from a newer conversation's stale streaming snapshot", async (state) => {
      const started = await startStreamingRun();
      act(() => {
        agentListener?.({ requestId: started.requestId, type: "text", delta: "Retained terminal output" });
        agentListener?.(state === "complete"
          ? { requestId: started.requestId, type: "done" }
          : { requestId: started.requestId, type: "error", status: "cancelled", message: "Cancelled response" });
      });
      await waitFor(() => expect(screen.queryByLabelText("停止生成")).not.toBeInTheDocument());
      const snapshot = persistedSnapshot(started, { state: "streaming", content: "Stale partial output" });
      snapshot.updatedAt = Date.now() + 10_000;
      vi.mocked(api.conversations.list).mockResolvedValue([snapshot]);
      const callsBeforeRefresh = vi.mocked(api.conversations.list).mock.calls.length;
      await act(async () => { conversationsChangedListener?.(); });
      await waitFor(() => expect(api.conversations.list).toHaveBeenCalledTimes(callsBeforeRefresh + 1));
      expect(screen.queryByLabelText("停止生成")).not.toBeInTheDocument();
      expect(screen.getByText("Retained terminal output")).toBeInTheDocument();
      expect(screen.queryByText("Stale partial output")).not.toBeInTheDocument();
      expect(screen.getByLabelText("发送")).toBeInTheDocument();
    });

    it("converges a streaming message onto the persisted completed state after reconnecting", async () => {
      const started = await startStreamingRun();
      expect(conversationsChangedListener).toBeDefined();

      vi.mocked(api.conversations.list).mockResolvedValue([
        persistedSnapshot(started, {
          state: "complete",
          content: "远端在断线期间已经完成的回复",
          status: "任务已完成",
        }),
      ]);
      act(() => {
        conversationsChangedListener?.();
      });

      expect(
        await screen.findByText("远端在断线期间已经完成的回复"),
      ).toBeInTheDocument();
      await waitFor(() =>
        expect(
          screen.queryByText("正在准备请求"),
        ).not.toBeInTheDocument(),
      );
      expect(document.querySelector(".message__status-dot--active")).toBeNull();
      expect(screen.getByLabelText("发送")).toBeInTheDocument();
      await waitFor(() =>
        expect(api.conversationQueue.ready).toHaveBeenCalledWith(
          started.conversationId,
        ),
      );

      // A late terminal event for the settled run must be ignored rather
      // than resurrecting the message or double-releasing the queue.
      vi.mocked(api.conversationQueue.ready).mockClear();
      act(() => {
        agentListener?.({
          requestId: started.requestId,
          type: "error",
          status: "failed",
          message: "迟到的连接中断错误",
        });
      });
      expect(screen.queryByText("迟到的连接中断错误")).not.toBeInTheDocument();
      expect(
        screen.getByText("远端在断线期间已经完成的回复"),
      ).toBeInTheDocument();
      expect(api.conversationQueue.ready).not.toHaveBeenCalled();
    });

    it("converges a streaming message onto the persisted failed state after reconnecting", async () => {
      const started = await startStreamingRun();

      vi.mocked(api.conversations.list).mockResolvedValue([
        persistedSnapshot(started, {
          state: "error",
          content: "",
          status: "远端 Agent 执行失败",
        }),
      ]);
      act(() => {
        conversationsChangedListener?.();
      });

      expect(
        await screen.findByText("远端 Agent 执行失败"),
      ).toBeInTheDocument();
      expect(
        screen.queryByText("正在准备请求"),
      ).not.toBeInTheDocument();
      expect(document.querySelector(".message__status-dot--active")).toBeNull();
      await waitFor(() =>
        expect(screen.getByLabelText("发送")).toBeInTheDocument(),
      );
      await waitFor(() =>
        expect(api.conversationQueue.ready).toHaveBeenCalledWith(
          started.conversationId,
        ),
      );
    });

    it("keeps the run in flight while the persisted message is still streaming and refreshes on focus", async () => {
      const started = await startStreamingRun();

      vi.mocked(api.conversations.list).mockResolvedValue([
        persistedSnapshot(started, {
          state: "streaming",
          content: "",
          status: "远端 Agent 正在处理请求",
        }),
      ]);
      act(() => {
        conversationsChangedListener?.();
      });
      await waitFor(() =>
        expect(api.conversations.list).toHaveBeenCalledTimes(2),
      );
      // The local streaming copy still wins over a non-terminal snapshot.
      expect(screen.getByText("正在准备请求")).toBeInTheDocument();
      expect(screen.getByLabelText("加入待发送队列")).toBeInTheDocument();
      expect(api.conversationQueue.ready).not.toHaveBeenCalled();

      // Regaining focus re-reads the store and converges once the remote
      // terminal state has landed, even without another change event.
      vi.mocked(api.conversations.list).mockResolvedValue([
        persistedSnapshot(started, {
          state: "complete",
          content: "聚焦后读到的最终回复",
          status: "任务已完成",
        }),
      ]);
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(
        await screen.findByText("聚焦后读到的最终回复"),
      ).toBeInTheDocument();
      expect(
        screen.queryByText("正在准备请求"),
      ).not.toBeInTheDocument();
      await waitFor(() =>
        expect(api.conversationQueue.ready).toHaveBeenCalledWith(
          started.conversationId,
        ),
      );

      // The live done event now targets an already-settled run: no-op.
      act(() => {
        agentListener?.({ requestId: started.requestId, type: "done" });
      });
      expect(screen.getByText("聚焦后读到的最终回复")).toBeInTheDocument();
    });

    it("keeps streaming through window switches while the store still reports the run", async () => {
      const started = await startStreamingRun();

      act(() => {
        agentListener?.({
          requestId: started.requestId,
          type: "text",
          delta: "第一段回答",
        });
      });
      expect(await screen.findByText("第一段回答")).toBeInTheDocument();

      // The renderer keeps saving the streaming message, so a refresh reads
      // it back as streaming. That must not be reported as an interruption.
      vi.mocked(api.conversations.list).mockResolvedValue([
        persistedSnapshot(started, {
          state: "streaming",
          content: "第一段回答",
        }),
      ]);
      act(() => {
        window.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
        window.dispatchEvent(new Event("focus"));
      });
      await waitFor(() =>
        expect(api.conversations.list).toHaveBeenCalledTimes(2),
      );

      expect(
        screen.queryByText("上次运行意外中断，可以重新发送问题"),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "重新编辑" }),
      ).not.toBeInTheDocument();
      expect(api.conversationQueue.ready).not.toHaveBeenCalled();

      // The run is still live, so later deltas and the terminal event must
      // still reach the message.
      act(() => {
        agentListener?.({
          requestId: started.requestId,
          type: "text",
          delta: "，第二段回答",
        });
        agentListener?.({
          requestId: started.requestId,
          type: "done",
        });
      });
      expect(
        await screen.findByText("第一段回答，第二段回答"),
      ).toBeInTheDocument();
      await waitFor(() =>
        expect(api.conversationQueue.ready).toHaveBeenCalledWith(
          started.conversationId,
        ),
      );
      expect(screen.getByLabelText("发送")).toBeInTheDocument();
    });
  });

  it.each([false, true])("allows a new message after recovery fails (snapshot=%s)", async snapshot => {
    installRemoteProjectsSetting(true);
    const remoteProject = {
      ...project, id: "00000000-0000-4000-8000-000000000133", name: "恢复失败后继续",
      rootPath: "/srv/failed", runtimeSelection: { provider: "opencode" as const },
      executionSpace: { kind: "ssh" as const, hostId: "00000000-0000-4000-8000-000000000233", remoteRootPath: "/srv/failed" },
      builtInDefault: false,
    };
    const failed = { projectId: remoteProject.id, requestId: "00000000-0000-4000-8000-000000000433",
      stage: "failed" as const, message: "Agent daemon boot changed before controller resume", retryable: true };
    vi.mocked(api.projects.list).mockResolvedValueOnce([project, remoteProject]);
    vi.mocked(api.projects.remote.getRecoverySnapshot).mockResolvedValueOnce({
      recoveries: [snapshot ? failed : { projectId: failed.projectId, requestId: failed.requestId, stage: "network" }],
    });
    render(<App />);
    await screen.findByRole("button", { name: "当前项目" });
    selectProjectOption(remoteProject.name);
    const input = await screen.findByLabelText("向 GoodBuddy 提问");
    fireEvent.change(input, { target: { value: "这是新请求，不要重放旧任务" } });
    if (!snapshot) {
      expect(screen.getByLabelText("发送")).toBeDisabled();
      act(() => remoteProjectRecoveryProgressListener?.(failed));
    }
    expect(await screen.findByRole("alert")).toHaveTextContent(failed.message);
    await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(api.agent.run).toHaveBeenCalledWith(expect.objectContaining({
      projectId: remoteProject.id, prompt: "这是新请求，不要重放旧任务",
    })));
  });

  it("retries a failed recovery with a new request ID and cleans up its listener", async () => {
    installRemoteProjectsSetting(true);
    const remoteProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000133",
      name: "失败的恢复项目",
      rootPath: "/srv/failed",
      runtimeSelection: { provider: "opencode" as const },
      executionSpace: {
        kind: "ssh" as const,
        hostId: "00000000-0000-4000-8000-000000000233",
        remoteRootPath: "/srv/failed",
      },
      builtInDefault: false,
    };
    const oldRequestId = "00000000-0000-4000-8000-000000000433";
    const newRequestId = "00000000-0000-4000-8000-000000000434";
    vi.mocked(api.projects.list).mockResolvedValueOnce([
      project,
      remoteProject,
    ]);
    vi.mocked(api.projects.remote.getRecoverySnapshot).mockResolvedValueOnce({
      recoveries: [
        {
          projectId: remoteProject.id,
          requestId: oldRequestId,
          stage: "failed",
          message: "无法连接 Host",
          retryable: true,
        },
      ],
    });
    vi.mocked(api.projects.remote.retryRecovery).mockResolvedValueOnce({
      projectId: remoteProject.id,
      requestId: newRequestId,
      stage: "network",
    });

    const { unmount } = render(<App />);
    await screen.findByRole("button", { name: "当前项目" });
    selectProjectOption(remoteProject.name);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "恢复失败：无法连接 Host",
    );

    fireEvent.click(screen.getByRole("button", { name: "当前项目" }));
    fireEvent.click(
      screen.getByRole("menuitem", {
        name: `重试恢复项目 ${remoteProject.name}`,
      }),
    );
    await waitFor(() =>
      expect(api.projects.remote.retryRecovery).toHaveBeenCalledWith(
        remoteProject.id,
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "当前项目" }));
    expect(await screen.findByText("正在恢复网络连接…")).toBeInTheDocument();

    act(() => {
      remoteProjectRecoveryProgressListener?.({
        projectId: remoteProject.id,
        requestId: oldRequestId,
        stage: "completed",
      });
    });
    expect(screen.getByText("正在恢复网络连接…")).toBeInTheDocument();
    expect(screen.getByLabelText("发送")).toBeDisabled();

    act(() => {
      remoteProjectRecoveryProgressListener?.({
        projectId: remoteProject.id,
        requestId: newRequestId,
        stage: "completed",
      });
    });
    expect(await screen.findByText("恢复完成")).toBeInTheDocument();
    act(() => {
      remoteProjectRecoveryProgressListener?.({
        projectId: remoteProject.id,
        requestId: newRequestId,
        stage: "network",
      });
    });
    expect(screen.getByText("恢复完成")).toBeInTheDocument();

    unmount();
    expect(removeProjectRecoveryListener).toHaveBeenCalledOnce();
  });

  it("switches between projects on one Host without a connection phase", async () => {
    installRemoteProjectsSetting(true);
    const first = {
      ...project,
      id: "00000000-0000-4000-8000-000000000126",
      name: "Host 项目一",
      rootPath: "/srv/one",
      runtimeSelection: { provider: "opencode" as const },
      executionSpace: {
        kind: "ssh" as const,
        hostId: "00000000-0000-4000-8000-000000000226",
        remoteRootPath: "/srv/one",
      },
      builtInDefault: false,
    };
    const second = {
      ...first,
      id: "00000000-0000-4000-8000-000000000127",
      name: "Host 项目二",
      rootPath: "/srv/two",
      executionSpace: {
        ...first.executionSpace,
        remoteRootPath: "/srv/two",
      },
    };
    vi.mocked(api.projects.list).mockResolvedValueOnce([
      project,
      first,
      second,
    ]);

    render(<App />);
    await screen.findByRole("button", { name: "当前项目" });
    vi.mocked(api.runtimeCustomization.getNativeSnapshot).mockClear();

    for (const remoteProject of [first, second, first]) {
      selectProjectOption(remoteProject.name);
      expect(
        screen.getByRole("button", { name: "当前项目" }),
      ).toHaveTextContent(remoteProject.name);
      expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    }
    expect(api.runtimeCustomization.getNativeSnapshot).not.toHaveBeenCalled();
  });

  it("keeps saved remote projects hidden while the preview is disabled", async () => {
    installRemoteProjectsSetting(false);
    const remoteProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000116",
      name: "已保存远程项目",
      rootPath: "/srv/project",
      runtimeSelection: { provider: "opencode" as const },
      executionSpace: {
        kind: "ssh" as const,
        hostId: "00000000-0000-4000-8000-000000000216",
        remoteRootPath: "/srv/project",
      },
      builtInDefault: false,
    };
    vi.mocked(api.projects.list).mockResolvedValueOnce([
      project,
      remoteProject,
    ]);

    render(<App />);

    const trigger = await screen.findByRole("button", {
      name: "当前项目",
    });
    fireEvent.click(trigger);
    const menu = screen.getByRole("menu", { name: "当前项目" });
    expect(
      within(menu).queryByText(remoteProject.name),
    ).not.toBeInTheDocument();
  });

  it("falls back to a local project when the remote preview is disabled", async () => {
    const { updateSettings } = installRemoteProjectsSetting(true);
    const remoteProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000117",
      name: "预览远程项目",
      rootPath: "/srv/project",
      runtimeSelection: { provider: "opencode" as const },
      executionSpace: {
        kind: "ssh" as const,
        hostId: "00000000-0000-4000-8000-000000000217",
        remoteRootPath: "/srv/project",
      },
      builtInDefault: false,
    };
    vi.mocked(api.projects.list).mockResolvedValueOnce([
      project,
      remoteProject,
    ]);

    render(<App />);
    await screen.findByRole("button", { name: "当前项目" });
    selectProjectOption(remoteProject.name);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "当前项目" }),
      ).toHaveTextContent(remoteProject.name),
    );

    // The switch now lives in the Hosts application settings.
    fireEvent.click(screen.getByRole("button", { name: "商店" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "管理应用与工具" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "主机管理 应用设置" }),
    );
    const remoteProjectsSwitch = await screen.findByRole("switch", {
      name: "启用远程能力",
    });
    expect(remoteProjectsSwitch).toBeChecked();
    fireEvent.click(remoteProjectsSwitch);

    await waitFor(() =>
      expect(updateSettings).toHaveBeenCalledWith({
        remoteProjectsEnabled: false,
      }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "当前项目" }),
      ).toHaveTextContent(project.name),
    );
    fireEvent.click(screen.getByRole("button", { name: "当前项目" }));
    expect(screen.queryByText(remoteProject.name)).not.toBeInTheDocument();
    expect(api.projects.setArchived).not.toHaveBeenCalled();
    expect(api.projects.delete).not.toHaveBeenCalled();
  });

  it("deletes an unreachable non-active remote project without connecting", async () => {
    installRemoteProjectsSetting(true);
    const remoteProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000125",
      name: "目录已丢失的远程项目",
      rootPath: "/srv/missing",
      runtimeSelection: { provider: "opencode" as const },
      executionSpace: {
        kind: "ssh" as const,
        hostId: "00000000-0000-4000-8000-000000000225",
        remoteRootPath: "/srv/missing",
      },
      builtInDefault: false,
    };
    vi.mocked(api.projects.list).mockResolvedValueOnce([
      project,
      remoteProject,
    ]);
    render(<App />);
    await screen.findByRole("button", { name: "当前项目" });

    fireEvent.click(screen.getByLabelText("当前项目"));
    fireEvent.click(
      screen.getByRole("menuitem", {
        name: `管理项目 ${remoteProject.name}`,
      }),
    );
    const dialog = screen.getByRole("dialog", { name: "项目设置" });
    fireEvent.click(within(dialog).getByRole("button", { name: "删除项目" }));
    fireEvent.change(
      within(dialog).getByLabelText(`输入“${remoteProject.name}”确认删除`),
      { target: { value: remoteProject.name } },
    );
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "永久删除项目",
      }),
    );

    await waitFor(() =>
      expect(api.projects.delete).toHaveBeenCalledWith(
        remoteProject.id,
        remoteProject.name,
      ),
    );
    expect(screen.getByRole("button", { name: "当前项目" })).toHaveTextContent(
      project.name,
    );
  });

  it.each(['local', 'ssh'] as const)('restores archived %s projects through the menu and refreshes summaries before deliberate entry', async (kind) => {
    installRemoteProjectsSetting(kind === 'ssh');
    const restored = { ...project, id: '00000000-0000-4000-8000-000000000608', name: 'Restored workspace', builtInDefault: false,
      executionSpace: kind === 'ssh' ? { kind: 'ssh' as const, hostId: '00000000-0000-4000-8000-000000000610', remoteRootPath: '/srv/restored' } : project.executionSpace };
    let archived = true;
    vi.mocked(api.projects.list).mockImplementation(async (includeArchived) => [project, ...(includeArchived || !archived ? [{ ...restored, status: archived ? 'archived' as const : 'active' as const }] : [])]);
    vi.mocked(api.projects.setArchived).mockImplementation(async (_id, value) => { archived = value; });
    const saved = { id: '00000000-0000-4000-8000-000000000609', projectId: restored.id, title: 'Restored history', updatedAt: 10, messages: [] };
    render(<App />);
    const trigger = await screen.findByRole('button', { name: '当前项目' });
    await waitFor(() => expect(trigger).toHaveTextContent(project.name));
    fireEvent.click(trigger);
    expect(api.projects.list).not.toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: '已归档' }));
    const restore = await screen.findByRole('menuitem', { name: '恢复项目 Restored workspace' });
    vi.mocked(api.conversations.listSummaries).mockResolvedValue([saved]);
    if (kind === 'local') {
      vi.mocked(api.conversations.listSummaries).mockRejectedValueOnce(new Error('Restore summaries unavailable'));
      fireEvent.click(restore);
      await screen.findByText('Restore summaries unavailable');
      expect(trigger).toHaveTextContent(project.name);
      await waitFor(() => expect(restore).toBeEnabled());
      expect(screen.queryByRole('menuitemradio', { name: /Restored workspace/ })).not.toBeInTheDocument();
    }
    fireEvent.click(restore);
    await waitFor(() => {
      expect(api.projects.setArchived).toHaveBeenCalledWith(restored.id, false);
      expect(screen.queryByRole('menuitem', { name: '恢复项目 Restored workspace' })).not.toBeInTheDocument();
      expect(trigger).toHaveTextContent(project.name);
    });
    fireEvent.click(screen.getByRole('button', { name: '返回' }));
    fireEvent.click(within(screen.getByRole('group', { name: '项目类型' })).getByRole('button', { name: kind === 'ssh' ? '远程' : '本地' }));
    fireEvent.pointerOver(screen.getByRole('menuitemradio', { name: /Restored workspace/ }), { pointerType: 'mouse' });
    expect(screen.getByRole('button', { name: /Restored history/ })).toBeVisible();
    expect(trigger).toHaveTextContent(project.name);
    fireEvent.click(screen.getByRole('button', { name: '进入项目 Restored workspace' }));
    await waitFor(() => {
      expect(trigger).toHaveTextContent('Restored workspace');
      expect(document.querySelector('.conversation-title')).toHaveTextContent('Restored history');
    });
  });

  it("shows grouped project details and keeps the rich menu keyboard accessible", async () => {
    const channelProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000201",
      name: "微信 ClawBot",
      kind: "channel" as const,
      channel: "weixin" as const,
    };
    vi.mocked(api.projects.list).mockResolvedValueOnce([
      project,
      channelProject,
    ]);
    render(<App />);

    const trigger = await screen.findByRole("button", {
      name: "当前项目",
    });
    fireEvent.keyDown(trigger, { key: "ArrowDown" });

    const menu = screen.getByRole("menu", { name: "当前项目" });
    const categories = within(screen.getByRole('group', { name: '项目类型' }));
    expect(categories.getAllByRole('button').map((button) => button.textContent)).toEqual(['全部', '本地', '消息通道']);
    expect(within(menu).getByRole('menuitemradio', { name: /本地目录/u })).toHaveTextContent("本地目录 · C:\\Users\\test");
    expect(within(menu).getByRole('menuitemradio', { name: /微信 ClawBot/u })).toHaveTextContent("微信 ClawBot · 远程通道 · C:\\Users\\test");
    const selectedProject = within(menu)
      .getByText(project.name, { selector: "b" })
      .closest<HTMLButtonElement>('[role="menuitemradio"]');
    const remoteProjectSettings = within(menu).getByRole("menuitem", {
      name: `管理项目 ${channelProject.name}`,
    });
    expect(selectedProject).toHaveAttribute("aria-checked", "true");
    await waitFor(() => expect(categories.getByRole('button', { name: '全部' })).toHaveFocus());

    fireEvent.keyDown(menu, { key: "End" });
    expect(within(menu).getByRole('menuitemradio', { name: /微信 ClawBot/u })).toHaveFocus();
    act(() => remoteProjectSettings.focus());
    fireEvent.keyDown(remoteProjectSettings, { key: "Escape" });
    expect(trigger).toHaveFocus();
    expect(
      screen.queryByRole("menu", { name: "当前项目" }),
    ).not.toBeInTheDocument();
  });

  it("keeps channel projects empty until a client message creates a remote conversation", async () => {
    const channelProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000201",
      name: "微信 ClawBot",
      kind: "channel" as const,
      channel: "weixin" as const,
      runtimeSelection: {
        provider: "model" as const,
        profileId: modelProfileId,
      },
    };
    vi.mocked(api.projects.list).mockResolvedValueOnce([
      project,
      channelProject,
    ]);
    render(<App />);

    await screen.findByRole("button", { name: "当前项目" });
    selectProjectOption(channelProject.name);

    expect(
      screen.queryByRole("button", { name: /新建对话/u }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Ctrl N")).not.toBeInTheDocument();
    expect(screen.getAllByText("尚无远程会话").length).toBeGreaterThan(0);
    expect(
      screen.getByText(
        "请先连接微信 ClawBot，远程用户发送第一条消息后，会话会自动出现在这里。",
      ),
    ).toBeInTheDocument();

    fireEvent.keyDown(document, {
      key: "n",
      ctrlKey: true,
    });
    expect(
      await screen.findByText("通道项目的会话由客户端收到新消息后自动创建"),
    ).toBeInTheDocument();
    await act(
      () =>
        new Promise((resolve) => {
          setTimeout(resolve, 550);
        }),
    );
    const savedChannelHeaders = vi
      .mocked(api.conversations.saveLocal)
      .mock.calls.flatMap(([batch]) => batch.map((entry) => entry.header));
    expect(
      savedChannelHeaders.some(
        (header) => header.projectId === channelProject.id,
      ),
    ).toBe(false);
    expect(screen.getAllByText("尚无远程会话").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));

    expect(
      await screen.findByRole("dialog", { name: "微信 ClawBot" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "消息通道" })).not.toBeInTheDocument();
  });

  it("keeps channel project settings synchronized between both entry points", async () => {
    let channelProjects: AssistantProject[] = [
      ["weixin", "微信 ClawBot"],
      ["wecom", "企业微信"],
      ["dingtalk", "钉钉"],
      ["telegram", "Telegram"],
    ].map(([channel, name], index) => ({
      ...project,
      id: `00000000-0000-4000-8000-00000000020${index + 1}`,
      name: name!,
      description: `${name}通道项目`,
      kind: "channel" as const,
      channel: channel as AssistantProject["channel"],
      runtimeSelection: {
        provider: "model" as const,
        profileId: modelProfileId,
      },
    }));
    vi.mocked(api.projects.list).mockResolvedValueOnce([
      project,
      ...channelProjects,
    ]);
    vi.mocked(api.projects.update).mockImplementation(
      async (projectToUpdate, input) => {
        const existing = channelProjects.find(
          (candidate) => candidate.id === projectToUpdate,
        );
        if (!existing) {
          return {
            ...project,
            ...input,
            id: projectToUpdate,
          };
        }
        const updated = {
          ...existing,
          ...input,
          updatedAt: "2026-08-14T00:00:00.000Z",
        };
        channelProjects = channelProjects.map((candidate) =>
          candidate.id === updated.id ? updated : candidate,
        );
        return updated;
      },
    );
    api.channels = {
      onStatusChanged: vi.fn(() => () => undefined),
      disconnect: vi.fn(),
      getSnapshot: vi.fn(async () => ({
        telegram: {
          enabled: false,
          secretConfigured: false,
          source: "none" as const,
          readOnly: false,
          allowedSenderIds: [],
          allowGroupMessages: false as const,
          status: { state: "disabled" as const },
        },
        weixin: {
          enabled: false,
          bindingConfigured: false,
          source: "none" as const,
          status: { state: "disabled" as const },
        },
        wecom: {
          enabled: false,
          botId: "",
          secretConfigured: false,
          source: "none" as const,
          readOnly: false,
          allowedSenderIds: [],
          allowGroupMessages: false,
          status: { state: "disabled" as const },
        },
        dingtalk: {
          enabled: false,
          clientId: "",
          secretConfigured: false,
          source: "none" as const,
          readOnly: false,
          allowedSenderIds: [],
          allowGroupMessages: false,
          status: { state: "disabled" as const },
        },
        feishu: {
          enabled: false,
          appId: "",
          domain: "feishu" as const,
          secretConfigured: false,
          source: "none" as const,
          readOnly: false,
          allowedSenderIds: [],
          allowGroupMessages: false,
          status: { state: "disabled" as const },
        },
      })),
      apply: vi.fn(async () => {
        throw new Error("No channel connection settings changed");
      }),
      testConnection: vi.fn(async (channel) => ({
        channel,
        ok: true,
      })),
      getWeixinBinding: vi.fn(async () => ({
        status: "stopped" as const,
      })),
      startWeixinBinding: vi.fn(async () => ({
        status: "starting" as const,
      })),
      submitWeixinVerification: vi.fn(async () => ({
        status: "scanned" as const,
      })),
      disconnectWeixin: vi.fn(async () => ({
        status: "stopped" as const,
      })),
      onWeixinBindingChanged: vi.fn(() => () => undefined),
      onRemoteActivity: vi.fn(() => () => undefined),
    };

    render(<App />);
    const weixinProject = channelProjects[0]!;
    await screen.findByRole("button", { name: "当前项目" });
    selectProjectOption(weixinProject.name);
    fireEvent.click(await screen.findByRole("button", { name: "打开设置" }));
    fireEvent.click(await screen.findByRole("tab", { name: "消息" }));

    expect(await screen.findByLabelText("微信 ClawBot 项目说明")).toHaveValue(
      "微信 ClawBot通道项目",
    );

    fireEvent.click(screen.getByRole("button", { name: "当前项目" }));
    fireEvent.click(screen.getByRole("menuitem", {
      name: `管理项目 ${weixinProject.name}`,
    }));
    let dialog = screen.getByRole("dialog", { name: "项目设置" });
    const dialogDescription =
      within(dialog).getByLabelText("微信 ClawBot 项目说明");
    expect(dialogDescription).toHaveFocus();
    const dialogBackend =
      within(dialog).getByLabelText("微信 ClawBot 执行方式");
    expect(
      within(dialogBackend).getByRole("option", { name: "DeepSeek Harness" }),
    ).toBeInTheDocument();
    fireEvent.change(dialogDescription, { target: { value: "从左上角更新" } });
    fireEvent.change(
      within(dialog).getByLabelText("微信 ClawBot 默认工作目录"),
      { target: { value: "C:\\FromSwitcher" } },
    );
    fireEvent.change(dialogBackend, {
      target: {
        value: "opencode",
      },
    });
    expect(within(dialog).queryByRole("group", { name: "微信 ClawBot 默认模式" })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "保存项目" }));

    await waitFor(() => {
      expect(screen.getByLabelText("微信 ClawBot 项目说明")).toHaveValue(
        "从左上角更新",
      );
      expect(screen.getByLabelText("微信 ClawBot 默认工作目录")).toHaveValue(
        "C:\\FromSwitcher",
      );
      expect(screen.getByLabelText("微信 ClawBot 执行方式")).toHaveValue(
        "opencode",
      );
    });

    fireEvent.change(screen.getByLabelText("微信 ClawBot 项目说明"), {
      target: { value: "从消息通道更新" },
    });
    fireEvent.change(screen.getByLabelText("微信 ClawBot 默认工作目录"), {
      target: { value: "C:\\FromChannels" },
    });
    fireEvent.change(screen.getByLabelText("微信 ClawBot 执行方式"), {
      target: {
        value: "continue",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存通道设置" }));

    await waitFor(() =>
      expect(api.projects.update).toHaveBeenCalledWith(
        weixinProject.id,
        expect.objectContaining({
          description: "从消息通道更新",
          rootPath: "C:\\FromChannels",
          runtimeSelection: { provider: "continue" },
        }),
      ),
    );

    fireEvent.click(screen.getByRole("button", { name: "当前项目" }));
    fireEvent.click(screen.getByRole("menuitem", {
      name: `管理项目 ${weixinProject.name}`,
    }));
    dialog = screen.getByRole("dialog", { name: "项目设置" });
    expect(within(dialog).getByLabelText("微信 ClawBot 项目说明")).toHaveValue(
      "从消息通道更新",
    );
    expect(
      within(dialog).getByLabelText("微信 ClawBot 默认工作目录"),
    ).toHaveValue("C:\\FromChannels");
    expect(
      within(dialog).getByLabelText("微信 ClawBot 执行方式"),
    ).toHaveValue("continue");
    expect(within(dialog).queryByRole("group", { name: "微信 ClawBot 默认模式" })).not.toBeInTheDocument();
  });

  it("shows client-created remote conversations without obsolete approval copy", async () => {
    const channelProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000201",
      name: "微信 ClawBot",
      kind: "channel" as const,
      channel: "weixin" as const,
      runtimeSelection: {
        provider: "model" as const,
        profileId: modelProfileId,
      },
    };
    vi.mocked(api.projects.list).mockResolvedValueOnce([
      project,
      channelProject,
    ]);
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: "00000000-0000-4000-8000-000000000301",
        projectId: channelProject.id,
        runtimeSelection: channelProject.runtimeSelection,
        remote: {
          channel: "weixin",
          accountDisplay: "发送者 ****0001",
          conversationType: "direct",
        },
        title: "微信 ClawBot · ****0001",
        updatedAt: 1_775_000_000_000,
        messages: [],
      },
    ]);
    render(<App />);

    await screen.findByRole("button", { name: "当前项目" });
    selectProjectOption(channelProject.name);

    // The project already names the channel, so the row shows only the sender.
    const list = screen.getByRole("list");
    expect(within(list).getByText("****0001")).toBeInTheDocument();
    expect(within(list).queryByText(/微信 ClawBot/u)).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "请在 微信 ClawBot 客户端继续发送消息。本窗口用于查看历史、任务与执行结果。",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/审批执行/u)).not.toBeInTheDocument();
  });

  it("falls back when the last active project is no longer available", async () => {
    localStorage.setItem(
      "goodbuddy.active-project.v1",
      "00000000-0000-4000-8000-000000000999",
    );

    render(<App />);

    expect(
      await screen.findByRole("button", { name: "当前项目" }),
    ).toHaveTextContent(project.name);
    await waitFor(() =>
      expect(localStorage.getItem("goodbuddy.active-project.v1")).toBe(
        project.id,
      ),
    );
  });

  it.each([
    ["opencode", "OpenCode"],
    ["continue", "Continue CLI"],
  ] as const)("lets %s run without work mode selection", async (runtimeId, label) => {
    vi.mocked(api.agent.getStatus).mockResolvedValue({
      id: runtimeId,
      label,
      available: true,
      supportsToolExecution: true,
      detail: "Ready",
    });
    render(<App />);

    await screen.findByLabelText("向 GoodBuddy 提问");
    expect(screen.queryByRole("button", { name: /工作模式/u })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("向 GoodBuddy 提问"))
      .toHaveAttribute("placeholder", expect.stringContaining("Ctrl+Shift+Space 快捷唤起")));

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "执行任务" },
    });
    fireEvent.click(await screen.findByLabelText("发送"));

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith(
        expect.objectContaining({
          prompt: "执行任务",
        }),
      ),
    );
  });

  it("submits native OpenCode Agent and Command controls", async () => {
    const settings = await api.settings.getRuntime();
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      provider: "opencode",
      opencodeEmbedded: true,
      opencodeModelSource: { kind: "platform" },
    });
    vi.mocked(api.agent.getStatus).mockResolvedValueOnce({
      id: "opencode",
      label: "OpenCode",
      available: true,
      supportsToolExecution: true,
      detail: "Ready",
    });
    vi.mocked(api.runtimeCustomization.getSettings).mockResolvedValueOnce({
      opencode: {},
      continue: { presets: [] },
    });
    vi.mocked(api.runtimeCustomization.getNativeSnapshot).mockResolvedValueOnce(
      {
        provider: "opencode",
        available: true,
        inventoryStatus: "available",
        detail: "Ready",
        agents: [
          {
            id: "planner",
            name: "Planner",
            description: "Plan before editing",
            mode: "primary",
            native: true,
            hidden: false,
          },
        ],
        tools: [],
        toolsSupported: true,
        commands: [
          {
            id: "review",
            name: "review",
            description: "Review a target",
            source: "command",
          },
        ],
        lsp: [],
        formatters: [],
        mcpServers: [],
        skills: [],
        rules: [],
        prompts: [],
        resources: [],
        resourcesSupported: true,
        context: {
          strategy: "native",
          manualCompact: true,
          compressionReport: "tokens" as const,
          detail: "OpenCode native context",
        },
      },
    );

    render(<App />);

    await waitFor(() => expect(api.runtimeCustomization.getNativeSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "opencode", projectId }),
    ));
    // Let startup selection and its focus effects finish before opening these options.
    await act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => resolve())); });
    await openRuntimeOptions();
    const agentPicker = await screen.findByRole("button", {
      name: /OpenCode Runtime Agent/u,
    });
    const runtimeToolbar = screen.getByRole("group", {
      name: "OpenCode 专属功能",
    });
    const options = screen.getByRole("dialog", { name: "OpenCode 专属功能" });
    expect(runtimeToolbar).toHaveClass("composer__runtime-toolbar");
    expect(runtimeToolbar).toContainElement(agentPicker);
    expect(options).toContainElement(agentPicker);
    fireEvent.click(agentPicker);
    fireEvent.click(
      within(
        screen.getByRole("menu", {
          name: "OpenCode Runtime Agent",
        }),
      ).getByRole("menuitemradio", { name: /Planner/u }),
    );
    const actionPicker = screen.getByRole("button", {
      name: /Runtime 快捷操作/u,
    });
    expect(runtimeToolbar).toContainElement(actionPicker);
    fireEvent.click(actionPicker);
    fireEvent.click(
      within(
        screen.getByRole("menu", {
          name: "Runtime 快捷操作",
        }),
      ).getByRole("menuitemradio", { name: /\/review/u }),
    );
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "src/main" },
    });
    fireEvent.pointerDown(screen.getByLabelText("向 GoodBuddy 提问"));
    expect(screen.queryByRole("dialog", { name: "OpenCode 专属功能" })).not.toBeInTheDocument();
    expect(document.querySelector(".composer__option-summary")).toHaveTextContent("Planner");
    expect(document.querySelector(".composer__option-summary")).toHaveTextContent("/review");
    fireEvent.click(screen.getByLabelText("发送"));

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith(
        expect.objectContaining({
          prompt: "/review src/main",
          runtimeControl: {
            provider: "opencode",
            agent: "planner",
            command: {
              name: "review",
              arguments: "src/main",
            },
          },
        }),
      ),
    );
  });

  it.each(["rejected", "unavailable", "partial"] as const)("retries %s native OpenCode controls and keeps them mounted across conversation refreshes", async (failure) => {
    const conversationId = "00000000-0000-4000-8000-000000000761";
    const settings = await api.settings.getRuntime();
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      provider: "opencode",
      opencodeEmbedded: true,
      opencodeModelSource: { kind: "platform" },
    });
    vi.mocked(api.agent.getStatus).mockResolvedValue({
      id: "opencode",
      label: "OpenCode",
      available: true,
      supportsToolExecution: true,
      detail: "Ready",
    });
    vi.mocked(api.runtimeCustomization.getSettings).mockResolvedValueOnce({
      opencode: {},
      continue: { presets: [] },
    });
    const emptySnapshot = await api.runtimeCustomization.getNativeSnapshot({ provider: "opencode" });
    vi.mocked(api.runtimeCustomization.getNativeSnapshot).mockClear();
    if (failure === "rejected") {
      vi.mocked(api.runtimeCustomization.getNativeSnapshot).mockRejectedValueOnce(
        new Error("temporary inventory failure"),
      );
    } else {
      vi.mocked(api.runtimeCustomization.getNativeSnapshot).mockResolvedValueOnce({
        ...emptySnapshot,
        available: failure === "partial",
        inventoryStatus: failure,
      });
    }
    vi.mocked(api.runtimeCustomization.getNativeSnapshot).mockResolvedValueOnce({
        provider: "opencode",
        available: true,
        inventoryStatus: "available",
        detail: "Ready",
        agents: [
          {
            id: "planner",
            name: "Planner",
            description: "Plan before editing",
            mode: "primary",
            native: true,
            hidden: false,
          },
        ],
        tools: [],
        toolsSupported: true,
        commands: [],
        lsp: [],
        formatters: [],
        mcpServers: [],
        skills: [],
        rules: [],
        prompts: [],
        resources: [],
        resourcesSupported: true,
        context: {
          strategy: "native",
          manualCompact: true,
          compressionReport: "tokens" as const,
          detail: "OpenCode native context",
        },
      });
    // Every read returns freshly parsed rows, so the conversation and its
    // nested runtime selection change identity on each refresh even when the
    // selection itself is unchanged. The store keeps the persisted timestamp
    // in step with the local one, so the incoming copy wins each merge.
    vi.mocked(api.conversations.list).mockImplementation(async () => [
      {
        id: conversationId,
        projectId,
        runtimeSelection: { provider: "opencode" },
        title: "OpenCode 会话",
        updatedAt: 1_775_000_000_000,
        messages: [
          {
            id: "00000000-0000-4000-8000-000000000762",
            role: "assistant",
            content: "已就绪",
            createdAt: 1_775_000_000_000,
            state: "complete",
          },
        ],
      },
    ]);
    let conversationsChangedListener: (() => void) | undefined;
    vi.mocked(api.conversations.onChanged).mockImplementation((listener) => {
      conversationsChangedListener = listener;
      return () => {
        if (conversationsChangedListener === listener) {
          conversationsChangedListener = undefined;
        }
      };
    });

    render(<App />);

    await screen.findByText("已就绪");
    await openRuntimeOptions();
    const runtimeToolbar = await screen.findByRole("group", {
      name: "OpenCode 专属功能",
    });
    expect(await screen.findByText("已就绪")).toBeInTheDocument();
    await waitFor(() =>
      expect(api.runtimeCustomization.getNativeSnapshot).toHaveBeenCalledTimes(
        2,
      ),
    );
    vi.mocked(api.runtimeCustomization.getNativeSnapshot).mockClear();

    // The resolved runtime scope is unchanged, so the runtime controls must
    // not unmount and refetch, which visibly shifted the conversation
    // layout on every window switch.
    const refreshesBefore = vi.mocked(api.conversations.list).mock.calls.length;
    act(() => {
      conversationsChangedListener?.();
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() =>
      expect(
        vi.mocked(api.conversations.list).mock.calls.length,
      ).toBeGreaterThan(refreshesBefore),
    );
    // Let the merged conversation render before asserting that the runtime
    // scope stayed stable.
    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByRole("group", { name: "OpenCode 专属功能" })).toBe(
      runtimeToolbar,
    );
    expect(
      screen.getByRole("button", { name: /OpenCode Runtime Agent/u }),
    ).toBeInTheDocument();
    expect(api.runtimeCustomization.getNativeSnapshot).not.toHaveBeenCalled();
  });

  it("shows native agents and commands after an unavailable inventory retries to available partial data", async () => {
    const settings = await api.settings.getRuntime();
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      provider: "opencode",
      opencodeEmbedded: true,
      opencodeModelSource: { kind: "platform" },
    });
    vi.mocked(api.agent.getStatus).mockResolvedValue({
      id: "opencode", label: "OpenCode", available: true,
      supportsToolExecution: true, detail: "Ready",
    });
    const empty = await api.runtimeCustomization.getNativeSnapshot({ provider: "opencode" });
    const retry = deferred<typeof empty>();
    vi.mocked(api.runtimeCustomization.getNativeSnapshot).mockClear();
    vi.mocked(api.runtimeCustomization.getNativeSnapshot)
      .mockResolvedValueOnce({
        ...empty,
        available: false,
        inventoryStatus: "unavailable",
      })
      .mockReturnValueOnce(retry.promise);

    render(<App />);

    await waitFor(() =>
      expect(api.runtimeCustomization.getNativeSnapshot).toHaveBeenCalledTimes(2),
    );
    expect(screen.queryByRole("button", { name: "OpenCode 专属功能" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /OpenCode Runtime Agent/u })).not.toBeInTheDocument();
    await act(async () => {
      retry.resolve({
        ...empty,
        available: true,
        inventoryStatus: "partial",
        agents: [{ id: "planner", name: "Planner", mode: "primary", native: true, hidden: false }],
        commands: [{ id: "review", name: "review", source: "command" }],
      });
      await retry.promise;
    });
    await openRuntimeOptions();
    fireEvent.click(screen.getByRole("button", { name: /OpenCode Runtime Agent/u }));
    expect(screen.getByRole("menuitemradio", { name: /Planner/u })).toBeVisible();
    fireEvent.keyDown(screen.getByRole("menu", { name: "OpenCode Runtime Agent" }), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: /Runtime 快捷操作/u }));
    expect(screen.getByRole("menuitemradio", { name: /review/u })).toBeVisible();
    expect(api.runtimeCustomization.getNativeSnapshot).toHaveBeenCalledTimes(2);
  });

  it.each(["unavailable", "partial"] as const)("retains cached native controls through %s project revalidation with a bounded retry", async (inventoryStatus) => {
    const settings = await api.settings.getRuntime();
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      provider: "opencode",
      opencodeEmbedded: true,
      opencodeModelSource: { kind: "platform" },
    });
    vi.mocked(api.agent.getStatus).mockResolvedValue({
      id: "opencode", label: "OpenCode", available: true,
      supportsToolExecution: true, detail: "Ready",
    });
    const firstProject = { ...project, runtimeSelection: { provider: "opencode" as const } };
    const secondProject = { ...firstProject, id: "00000000-0000-4000-8000-000000000179", name: "Inventory project B" };
    vi.mocked(api.projects.list).mockResolvedValueOnce([firstProject, secondProject]);
    const empty = await api.runtimeCustomization.getNativeSnapshot({ provider: "opencode" });
    const healthy = {
      ...empty,
      agents: [{ id: "planner", name: "Planner", mode: "primary" as const, native: true, hidden: false }],
    };
    vi.mocked(api.runtimeCustomization.getNativeSnapshot).mockClear();
    vi.mocked(api.runtimeCustomization.getNativeSnapshot)
      .mockResolvedValueOnce(healthy)
      .mockResolvedValueOnce(healthy);
    render(<App />);
    await openRuntimeOptions();
    await screen.findByRole("button", { name: /OpenCode Runtime Agent/u });
    selectProjectOption(secondProject.name);
    await waitFor(() => expect(api.runtimeCustomization.getNativeSnapshot).toHaveBeenLastCalledWith(
      expect.objectContaining({ projectId: secondProject.id }),
    ));
    const pending = deferred<typeof empty>();
    const failed = { ...empty, available: inventoryStatus === "partial", inventoryStatus };
    vi.mocked(api.runtimeCustomization.getNativeSnapshot)
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(failed);
    const callsBefore = vi.mocked(api.runtimeCustomization.getNativeSnapshot).mock.calls.length;
    selectProjectOption(firstProject.name);
    // Let the project picker restore focus before opening the dismiss-on-blur options.
    await act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => resolve())); });
    await openRuntimeOptions();
    const toolbar = await screen.findByRole("group", { name: "OpenCode 专属功能" });
    await act(async () => {
      pending.resolve(failed);
      await pending.promise;
    });
    await waitFor(() => expect(api.runtimeCustomization.getNativeSnapshot).toHaveBeenCalledTimes(callsBefore + 2));
    expect(screen.getByRole("group", { name: "OpenCode 专属功能" })).toBe(toolbar);
    fireEvent.click(screen.getByRole("button", { name: /OpenCode Runtime Agent/u }));
    expect(screen.getByRole("menuitemradio", { name: /Planner/u })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("menu", { name: "OpenCode Runtime Agent" }), { key: "Escape" });

    // A successful empty inventory is authoritative, not a transient failure.
    vi.mocked(api.runtimeCustomization.getNativeSnapshot).mockResolvedValueOnce(healthy);
    selectProjectOption(secondProject.name);
    await waitFor(() => expect(api.runtimeCustomization.getNativeSnapshot).toHaveBeenCalledTimes(callsBefore + 3));
    vi.mocked(api.runtimeCustomization.getNativeSnapshot).mockResolvedValueOnce(empty);
    selectProjectOption(firstProject.name);
    await act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => resolve())); });
    await waitFor(() => expect(screen.queryByRole("button", { name: "OpenCode 专属功能" })).not.toBeInTheDocument());
    expect(api.runtimeCustomization.getNativeSnapshot).toHaveBeenCalledTimes(callsBefore + 4);
  });

  it("resets selected native Agent and Command when switching same-scope conversations", async () => {
    const settings = await api.settings.getRuntime();
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      provider: "opencode",
      opencodeEmbedded: true,
      opencodeModelSource: { kind: "platform" },
    });
    vi.mocked(api.agent.getStatus).mockResolvedValue({
      id: "opencode", label: "OpenCode", available: true,
      supportsToolExecution: true, detail: "Ready",
    });
    const snapshot = await api.runtimeCustomization.getNativeSnapshot({ provider: "opencode" });
    vi.mocked(api.runtimeCustomization.getNativeSnapshot).mockClear();
    vi.mocked(api.runtimeCustomization.getNativeSnapshot).mockResolvedValueOnce({
      ...snapshot,
      agents: [{ id: "planner", name: "Planner", mode: "primary", native: true, hidden: false }],
      commands: [{ id: "review", name: "review", source: "command" }],
    });
    const rows = [1, 2].map((index) => ({
      id: `00000000-0000-4000-8000-00000000077${index}`,
      projectId,
      runtimeSelection: { provider: "opencode" as const },
      title: `Native conversation ${index}`,
      updatedAt: 1_775_000_000_000 - index,
      messages: [],
    }));
    vi.mocked(api.conversations.list).mockResolvedValueOnce(rows);
    render(<App />);

    await screen.findByRole("button", { name: new RegExp(`^${rows[0]!.title}`, "u") });
    await openRuntimeOptions();
    const toolbar = await screen.findByRole("group", { name: "OpenCode 专属功能" });
    fireEvent.click(screen.getByRole("button", { name: /OpenCode Runtime Agent/u }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Planner/u }));
    fireEvent.click(screen.getByRole("button", { name: /Runtime 快捷操作/u }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: /\/review/u }));
    const inventoryCalls = vi.mocked(api.runtimeCustomization.getNativeSnapshot).mock.calls.length;
    fireEvent.click(screen.getByText(rows[1]!.title).closest("button")!);
    await openRuntimeOptions();
    expect(screen.getByRole("group", { name: "OpenCode 专属功能" })).toBe(toolbar);
    expect(api.runtimeCustomization.getNativeSnapshot).toHaveBeenCalledTimes(inventoryCalls);
    await waitFor(() => expect(screen.getByRole("button", { name: /OpenCode Runtime Agent/u })).not.toHaveTextContent("Planner"));
    expect(screen.getByRole("button", { name: /Runtime 快捷操作/u })).not.toHaveTextContent("/review");
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), { target: { value: "plain request" } });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(run.mock.calls[0]?.[0]).toMatchObject({ conversationId: rows[1]!.id, prompt: "plain request" });
    expect(run.mock.calls[0]?.[0].runtimeControl).toBeUndefined();
  });

  it("fills editable Continue Prompts and submits the selected preset", async () => {
    const presetId = "00000000-0000-4000-8000-000000000721";
    const promptId = "00000000-0000-4000-8000-000000000722";
    const settings = await api.settings.getRuntime();
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      provider: "continue",
      continueModelSource: { kind: "platform" },
    });
    vi.mocked(api.agent.getStatus).mockResolvedValueOnce({
      id: "continue",
      label: "Continue",
      available: true,
      supportsToolExecution: true,
      detail: "Ready",
    });
    vi.mocked(api.runtimeCustomization.getSettings).mockResolvedValueOnce({
      opencode: {},
      continue: {
        defaultPresetId: presetId,
        presets: [
          {
            id: presetId,
            name: "代码审查",
            rules: [],
            prompts: [
              {
                id: promptId,
                name: "审查草稿",
                description: "检查当前草稿",
                prompt: "请审查当前草稿。",
              },
            ],
          },
        ],
      },
    });
    vi.mocked(api.runtimeCustomization.getNativeSnapshot).mockResolvedValueOnce(
      {
        provider: "continue",
        available: true,
        inventoryStatus: "available",
        detail: "Ready",
        agents: [],
        tools: [],
        toolsSupported: false,
        commands: [],
        lsp: [],
        formatters: [],
        mcpServers: [],
        skills: [],
        rules: [],
        prompts: [
          {
            id: promptId,
            name: "原生同 ID Prompt",
            prompt: "不应填入此原生 Prompt。",
            source: "configuration",
          },
        ],
        resources: [],
        resourcesSupported: false,
        context: {
          strategy: "goodbuddy-summary",
          manualCompact: true,
          compressionReport: "tokens" as const,
          detail: "GoodBuddy summary context",
        },
      },
    );

    render(<App />);

    await openRuntimeOptions("Continue");
    const presetPicker = await screen.findByRole("button", {
      name: /Continue 配置预设.*使用设置默认预设/u,
    });
    const runtimeToolbar = screen.getByRole("group", {
      name: "Continue 专属功能",
    });
    expect(runtimeToolbar).toHaveClass("composer__runtime-toolbar");
    expect(runtimeToolbar).toContainElement(presetPicker);
    expect(
      screen.getByRole("dialog", { name: "Continue 专属功能" }),
    ).toContainElement(presetPicker);
    fireEvent.click(presetPicker);
    fireEvent.click(
      within(
        screen.getByRole("menu", {
          name: "Continue 配置预设",
        }),
      ).getByRole("menuitemradio", { name: /代码审查/u }),
    );
    const actionPicker = screen.getByRole("button", {
      name: /Runtime 快捷操作/u,
    });
    expect(runtimeToolbar).toContainElement(actionPicker);
    fireEvent.click(actionPicker);
    fireEvent.click(
      within(
        screen.getByRole("menu", {
          name: "Runtime 快捷操作",
        }),
      ).getByRole("menuitemradio", { name: /审查草稿/u }),
    );
    const composer = screen.getByLabelText("向 GoodBuddy 提问");
    expect(composer).toHaveValue("请审查当前草稿。");
    fireEvent.change(composer, {
      target: { value: "请审查当前草稿，并优先检查权限。" },
    });
    fireEvent.click(screen.getByLabelText("发送"));

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith(
        expect.objectContaining({
          prompt: "请审查当前草稿，并优先检查权限。",
          runtimeControl: {
            provider: "continue",
            presetId,
          },
        }),
      ),
    );
  });

  it.each(["continue", "opencode"] as const)("opens the %s native terminal without compression or history and persists current settings", async (provider) => {
    const conversationId = "00000000-0000-4000-8000-000000000731";
    vi.mocked(api.conversations.list).mockResolvedValueOnce([{
      id: conversationId, projectId, title: "Native client", updatedAt: Date.now(),
      runtimeSelection: { provider }, messages: [],
    }]);
    render(<App />);
    const open = await screen.findByRole("button", { name: "在终端中打开" });
    expect(open).toBeEnabled();
    expect(screen.queryByRole("button", { name: "压缩上下文" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "向 GoodBuddy 提问" }), { target: { value: "Keep my draft" } });
    fireEvent.click(open);
    await waitFor(() => {
      expect(api.openRuntimeNativeClient).toHaveBeenCalledWith({ conversationId });
      expect(screen.getByRole("tab", { name: /终端 1/ })).toHaveAttribute("aria-selected", "true");
      expect(screen.getByRole("region", { name: "用户终端：终端 1" })).toBeInTheDocument();
    });
    expect(api.conversations.saveLocal).toHaveBeenCalledWith([{
      header: expect.objectContaining({ id: conversationId, runtimeSelection: { provider } }), messages: [],
    }]);
    expect(screen.getByRole("textbox", { name: "向 GoodBuddy 提问" })).toHaveValue("Keep my draft");
    expect(api.terminal.create).not.toHaveBeenCalled();
  });

  it("hides the native client shortcut for the built-in model", async () => {
    render(<App />);
    await screen.findByRole("textbox", { name: "向 GoodBuddy 提问" });
    await waitFor(() => expect(api.settings.getRuntime).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "在终端中打开" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "打开DSH Web" })).not.toBeInTheDocument();
  });

  it("opens local DS in the external browser without opening the workbar", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000731";
    vi.mocked(api.conversations.list).mockResolvedValueOnce([{
      id: conversationId, projectId, title: "DS client", updatedAt: Date.now(),
      runtimeSelection: { provider: "deepseek-harness" }, messages: [],
    }]);
    vi.mocked(api.openRuntimeNativeClient).mockResolvedValue({ kind: "browser", serviceId: "ds-service" });
    render(<App />);
    const open = await screen.findByRole("button", { name: "打开DSH Web" });
    await waitFor(() => expect(api.getRuntimeNativeClient).toHaveBeenCalledWith({ conversationId }));
    fireEvent.click(open);
    await waitFor(() => {
      expect(api.openRuntimeNativeClient).toHaveBeenCalledWith({ conversationId });
      expect(screen.getByRole("button", { name: "打开DSH Web" })).toBeEnabled();
      expect(screen.getByRole("button", { name: "停止DSH服务" })).toBeEnabled();
    });
    expect(screen.getByRole("button", { name: "切换助手工作栏" })).toHaveAttribute("aria-expanded", "false");
    expect(api.terminal.create).not.toHaveBeenCalled();
  });

  it("keeps a late native terminal without opening the workbar after switching conversations", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000731";
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      { id: conversationId, projectId, title: "Original native", updatedAt: 2, runtimeSelection: { provider: "continue" }, messages: [] },
      { id: "00000000-0000-4000-8000-000000000732", projectId, title: "Other conversation", updatedAt: 1, messages: [] },
    ]);
    let finish!: (result: Awaited<ReturnType<RuntimeNativeClientApi['openRuntimeNativeClient']>>) => void;
    vi.mocked(api.openRuntimeNativeClient).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "在终端中打开" }));
    await waitFor(() => expect(api.openRuntimeNativeClient).toHaveBeenCalledWith({ conversationId }));
    fireEvent.click(screen.getByRole("button", { name: /^Other conversation/ }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "正在打开…" })).not.toBeInTheDocument());
    await act(async () => finish({ kind: "terminal", terminal: terminalSnapshot }));
    expect(screen.getByRole("button", { name: "切换助手工作栏" })).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(screen.getByRole("button", { name: "切换助手工作栏" }));
    expect(await screen.findByRole("tab", { name: /终端 1/ })).toHaveAttribute("aria-selected", "false");
  });

  it.each([
    ["continue", false], ["model", false], ["model", true],
  ] as const)("manually compacts %s context below threshold with auto compression %s and persists the summary state", async (provider, enabled) => {
    const conversationId = "00000000-0000-4000-8000-000000000731";
    const messages = [
      {
        id: "00000000-0000-4000-8000-000000000732",
        role: "user" as const,
        content: "第一轮问题",
        createdAt: 1_775_000_000_000,
        state: "complete" as const,
      },
      {
        id: "00000000-0000-4000-8000-000000000733",
        role: "assistant" as const,
        content: "第一轮回答",
        createdAt: 1_775_000_000_001,
        state: "complete" as const,
      },
    ];
    const summaryState = {
      coveredHistoryDigest: "a".repeat(64),
      coveredMessageCount: 1,
      coveredFromMessageId: messages[0]!.id,
      coveredThroughMessageId: messages[0]!.id,
      summary: "用户提出了第一轮问题。",
    };
    const settings = await api.settings.getRuntime();
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      contextCompression: {
        enabled,
        triggerTokens: 20_000,
        recentRawTokens: 4_000,
        modelSource: { kind: "current" },
        summaryPrompt: "Preserve important facts.",
      },
    });
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: conversationId,
        projectId,
        runtimeSelection: { provider },
        title: "手动压缩对话",
        updatedAt: 1_775_000_000_001,
        messages,
      },
    ]);
    vi.mocked(api.agent.getStatus).mockResolvedValueOnce({
      id: provider,
      label: provider,
      available: true,
      supportsToolExecution: true,
      detail: "Ready",
    });
    vi.mocked(api.runtimeCustomization.getNativeSnapshot).mockResolvedValueOnce(
      {
        provider: "continue",
        available: true,
        inventoryStatus: "available",
        detail: "Ready",
        agents: [],
        tools: [],
        toolsSupported: false,
        commands: [],
        lsp: [],
        formatters: [],
        mcpServers: [],
        skills: [],
        rules: [],
        prompts: [],
        resources: [],
        resourcesSupported: false,
        context: {
          strategy: "goodbuddy-summary",
          manualCompact: true,
          compressionReport: "tokens" as const,
          detail: "GoodBuddy summary context",
        },
      },
    );
    vi.mocked(api.agent.compactConversation).mockResolvedValueOnce({
      provider,
      strategy: "goodbuddy-summary",
      compacted: true,
      detail: "已压缩对话历史",
      contextCompressionState: summaryState,
    });

    render(<App />);

    const compactContext = await screen.findByRole("button", {
      name: "压缩上下文",
    });
    // Compact belongs to the context group, apart from the other actions.
    expect(compactContext.parentElement).toHaveClass(
      "composer-meta__context",
    );
    if (provider === "continue") {
      expect(
        screen.getByRole("button", { name: "在终端中打开" }).parentElement,
      ).toHaveClass("composer-meta__actions");
    } else {
      expect(api.runtimeCustomization.getNativeSnapshot).not.toHaveBeenCalled();
    }
    fireEvent.click(compactContext);
    await waitFor(() =>
      expect(api.agent.compactConversation).toHaveBeenCalledWith({
        requestId: expect.any(String),
        conversationId,
        projectId,
        // Main receives the concrete model the conversation resolves to.
        runtimeSelection: { provider, profileId: modelProfileId },
        history: messages.map(({ role, content }) => ({
          role,
          content,
        })),
        historyMessageIds: messages.map((message) => message.id),
        contextCompressionState: undefined,
      }),
    );
    expect(
      await screen.findByText("已压缩对话历史"),
    ).toBeInTheDocument();
    expect(await screen.findByText(/当前上下文/u)).toBeInTheDocument();
    // The ring appears once there is usage, directly right of the compact action.
    expect(
      screen.getByRole("button", { name: "压缩上下文" }).nextElementSibling,
    ).toHaveClass("composer-context-meter");
    expect(
      screen.getByText(/^已压缩较早对话 · ≈.+ → ≈.+$/u),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(api.conversations.saveLocal).toHaveBeenCalledWith([
        expect.objectContaining({
          header: expect.objectContaining({
            contextCompressionState: summaryState,
            contextMetrics: expect.objectContaining({
              basis: "conversation",
              source: "estimated",
            }),
          }),
        }),
      ]),
    );
    fireEvent.change(screen.getByRole("textbox", { name: "向 GoodBuddy 提问" }), {
      target: { value: "继续" },
    });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await waitFor(() => expect(api.agent.run).toHaveBeenCalledWith(
      expect.objectContaining({ contextCompressionState: summaryState }),
    ));
    expect(screen.getByRole("button", { name: "压缩上下文" })).toBeDisabled();
  });

  it("hides manual compaction for the selected image profile even when the default is text", async () => {
    const settings = await api.settings.getRuntime();
    const imageProfile = {
      ...settings.modelProfiles[0]!,
      id: "00000000-0000-4000-8000-000000000739",
      name: "Image model",
      protocol: "openai-images-generations" as const,
    };
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings, modelProfiles: [...settings.modelProfiles, imageProfile],
    });
    vi.mocked(api.conversations.list).mockResolvedValueOnce([{
      id: "00000000-0000-4000-8000-000000000738", projectId,
      runtimeSelection: legacySelection({ provider: "model", profileId: imageProfile.id }),
      title: "Image conversation", updatedAt: Date.now(), messages: [],
    }]);
    render(<App />);
    await waitFor(() => expect(api.agent.getStatus).toHaveBeenCalledWith({ provider: "model", profileId: imageProfile.id }));
    expect(screen.queryByRole("button", { name: "压缩上下文" })).not.toBeInTheDocument();
  });

  it("hides direct model manual compaction for remote channel conversations", async () => {
    vi.mocked(api.conversations.list).mockResolvedValueOnce([{
      id: "00000000-0000-4000-8000-000000000740", projectId,
      runtimeSelection: legacySelection({ provider: "model", profileId: modelProfileId }),
      title: "Remote model conversation", updatedAt: Date.now(), messages: [],
      remote: { channel: "weixin", accountDisplay: "Remote account", conversationType: "direct" },
    }]);
    render(<App />);
    // The resolved selection equals the startup default, so no extra status request is needed.
    await screen.findByRole("button", { name: /sonnet-5/u });
    expect(screen.queryByRole("button", { name: "压缩上下文" })).not.toBeInTheDocument();
    expect(api.agent.compactConversation).not.toHaveBeenCalled();
  });

  it("switches from an Agent Runtime to a direct model without mode controls", async () => {
    const settings = await api.settings.getRuntime();
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      provider: "opencode",
      opencodeEmbedded: true,
      opencodeModelSource: { kind: "platform" },
    });
    vi.mocked(api.agent.getStatus)
      .mockResolvedValueOnce({
        id: "opencode",
        label: "OpenCode",
        available: true,
        supportsToolExecution: true,
        detail: "Ready",
      })
      .mockResolvedValueOnce({
        id: "model",
        label: "sonnet-5",
        available: true,
        supportsToolExecution: false,
        detail: "Ready",
      });
    render(<App />);
    render(<App />);
    await screen.findByRole("button", { name: /^默认模型/u });
    pickRuntime("直连模型");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /sonnet-5/u })).toBeEnabled();
      expect(screen.queryByRole("button", { name: /工作模式/u })).not.toBeInTheDocument();
    });
  });

  it("shows capability guidance without mode controls for a runtime without tools", async () => {
    vi.mocked(api.agent.getStatus).mockResolvedValue({
      id: "model",
      label: "legacy-model",
      available: true,
      supportsToolExecution: false,
      detail: "Ready",
    });
    render(<App />);

    expect(await screen.findByText('当前聊天模型无法自动调用图片工具，可使用已有直连图片工作流。')).toBeVisible();
    expect(screen.queryByRole("button", { name: /工作模式/u })).not.toBeInTheDocument();
  });

  it('opens model settings from no-tool image guidance without losing the request draft', async () => {
    vi.mocked(api.agent.getStatus).mockResolvedValue({ id: 'model', label: 'Legacy chat', available: true, supportsToolExecution: false, capability: 'chat', detail: 'Ready' });
    render(<App />);
    expect(await screen.findByText('当前聊天模型无法自动调用图片工具，可使用已有直连图片工作流。')).toBeVisible();
    fireEvent.change(screen.getByLabelText('向 GoodBuddy 提问'), { target: { value: 'Keep my image request' } });
    fireEvent.click(screen.getByRole('button', { name: /^设置$/u }));
    fireEvent.click(await screen.findByRole('tab', { name: '外观' }));
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));
    fireEvent.click(screen.getByRole('button', { name: '前往图片模型设置' }));
    expect(await screen.findByRole('tab', { name: '模型连接' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));
    expect(screen.getByLabelText('向 GoodBuddy 提问')).toHaveValue('Keep my image request');
    fireEvent.click(screen.getByRole('button', { name: /^设置$/u }));
    expect(await screen.findByRole('tab', { name: '外观' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));
    fireEvent.click(screen.getByRole('button', { name: '前往图片模型设置' }));
    expect(await screen.findByRole('tab', { name: '模型连接' })).toHaveAttribute('aria-selected', 'true');
    expect(run).not.toHaveBeenCalled();
    expect(api.conversations.imageOperations.regenerate).not.toHaveBeenCalled();
  });

  it("submits direct model tool requests without mode fields", async () => {
    vi.mocked(api.agent.getStatus).mockResolvedValue({
      id: "model",
      label: "sonnet-5",
      available: true,
      supportsToolExecution: true,
      detail: "Ready",
    });
    render(<App />);

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "读取项目文件" },
    });
    await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
    fireEvent.click(await screen.findByLabelText("发送"));

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith(
        expect.objectContaining({
          prompt: "读取项目文件",
        }),
      ),
    );
    expect(run.mock.calls[0]![0]).not.toHaveProperty("workMode");
  });

  it.each([
    ["cancelled", ""], ["cancelled", "Partial answer"],
    ["failed", ""], ["failed", "Partial answer"],
  ] as const)("preserves reply content and persists a single %s status (%s)", async (status, content) => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "Test terminal reply" },
    });
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const requestId = run.mock.calls[0]![0].requestId;
    // Deliberately unrelated to cancellation copy: classification uses status.
    const detail = "Terminal event detail";
    act(() => {
      if (content) agentListener?.({ requestId, type: "text", delta: content });
      agentListener?.({ requestId, type: "error", status, message: detail });
    });
    const notice = await screen.findByRole(status === "cancelled" ? "status" : "alert", { name: detail });
    expect(screen.getAllByText(detail)).toHaveLength(1);
    expect(notice.classList.contains("message__status--error")).toBe(status === "failed");
    const article = notice.closest("article")!;
    expect(article.querySelector(".message__content")?.textContent ?? "").toBe(content);
    await waitFor(() => {
      const saved = vi.mocked(api.conversations.saveLocal).mock.calls
        .flatMap(([batch]) => batch).flatMap(item => item.messages ?? [])
        .findLast(message => message.terminalStatus === status);
      expect(saved).toMatchObject({ state: "error", terminalStatus: status, content, status: detail });
      expect(saved?.blocks?.filter(block => block.type === "text").map(block => block.content).join("") ?? "").toBe(content);
    });
    fireEvent.click(screen.getByRole("button", { name: "重新编辑" }));
    expect(screen.getByLabelText("向 GoodBuddy 提问")).toHaveValue("Test terminal reply");
    expect(run).toHaveBeenCalledOnce();
  });

  it("terminalizes tools and activity when a request is cancelled", async () => {
    vi.mocked(api.agent.getStatus).mockResolvedValue({
      id: "opencode",
      label: "OpenCode",
      available: true,
      supportsToolExecution: true,
      detail: "Ready",
    });
    render(<App />);
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "执行长任务" },
    });
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "tool",
        callId: "call-1",
        name: "bash",
        state: "running",
        summary: "OpenCode 工具：bash",
      });
      agentListener?.({
        requestId: request.requestId,
        type: "error",
        status: "cancelled",
        message: "请求已取消",
      });
    });

    expect(await screen.findByText("已取消")).toBeInTheDocument();
    const cancelledStatus = screen.getByRole("status", { name: "请求已取消" });
    expect(screen.getAllByText("请求已取消")).toHaveLength(1);
    expect(cancelledStatus).not.toHaveClass("message__status--error");
    expect(cancelledStatus).toHaveAttribute("aria-live", "polite");
    const cancelledDot = cancelledStatus?.querySelector(".message__status-dot");
    expect(cancelledDot).toHaveClass("message__status-dot");
    expect(cancelledDot).not.toHaveClass("message__status-dot--active");
    fireEvent.click(screen.getByText("运行记录"));
    expect((await screen.findAllByText("已取消")).length).toBeGreaterThan(0);
    expect(await screen.findByText("任务已取消")).toBeInTheDocument();
    expect(screen.queryByText("任务执行失败")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^进行中 \d+$/u }));
    expect(
      screen.getByText("当前没有等待中或正在运行的活动。"),
    ).toBeInTheDocument();
  });

  it("keeps persisted completed message statuses static", async () => {
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: "00000000-0000-4000-8000-000000000210",
        projectId,
        title: "已完成会话",
        updatedAt: 1_775_000_000_000,
        messages: [
          {
            id: "00000000-0000-4000-8000-000000000211",
            role: "assistant",
            content: "任务结果",
            createdAt: 1_775_000_000_000,
            state: "complete",
            status: "任务已完成",
          },
        ],
      },
    ]);

    render(<App />);

    const completedStatus = await screen.findByRole("status", {
      name: "任务已完成",
    });
    expect(completedStatus.querySelector(".message__status-dot")).toHaveClass(
      "message__status-dot",
    );
    expect(
      completedStatus.querySelector(".message__status-dot"),
    ).not.toHaveClass("message__status-dot--active");
  });

  it("opens the current Runtime's settings in the Application Center from the picker", async () => {
    render(<App />);

    fireEvent.click(await screen.findByRole("button", {
      name: /^默认模型\s*\(sonnet-5\)\s*·\s*直连模型$/u,
    }));
    const { menu } = runtimeMenuColumns();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Runtime 设置…" }));

    const center = await screen.findByRole("dialog", { name: "直连模型" });
    expect(within(center).getByRole("heading", { level: 2, name: "直连模型" })).toBeInTheDocument();
    expect(
      within(center).getByRole("tab", { name: "直连模型" }),
    ).toHaveAttribute("aria-selected", "true");
  });

  it("switches runtime profiles from the composer dropdown", async () => {
    render(<App />);

    // The direct model now has its own mark (the GoodBuddy G) and names itself too.
    const runtimeButton = await screen.findByRole("button", {
      name: /^默认模型\s*\(sonnet-5\)\s*·\s*直连模型$/u,
    });
    expect(
      runtimeButton.querySelector('[data-runtime-icon="model"]'),
    ).not.toBeNull();
    fireEvent.click(runtimeButton);
    const { providers, models } = runtimeMenuColumns();
    expect(screen.queryByText(/自动/u)).not.toBeInTheDocument();
    expect(
      within(providers).getAllByRole("menuitemradio").map((item) => item.textContent),
    ).toEqual(["直连模型", "OpenCode", "Continue", "DeepSeek Harness", "Pi"]);
    expect(
      within(providers).getByRole("menuitemradio", { name: "直连模型" }),
    ).toHaveAttribute("aria-checked", "true");
    // With no conversation choice, "Default" is checked and names where it comes from.
    expect(
      within(models).getByRole("menuitemradio", { name: "默认（默认模型） · 全局 · sonnet-5" }),
    ).toHaveAttribute("aria-checked", "true");
    fireEvent.click(
      within(models).getByRole("menuitemradio", { name: /^默认模型 · sonnet-5/u }),
    );

    await waitFor(() =>
      expect(api.agent.getStatus).toHaveBeenLastCalledWith({
        provider: "model",
        profileId: modelProfileId,
      }),
    );
    expect(api.settings.updateRuntime).not.toHaveBeenCalled();
    expect(runtimeButton).not.toHaveClass("model-button--override");
    fireEvent.click(runtimeButton);
    expect(screen.getByText("本会话单独选择")).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "恢复为项目默认" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "设置中心" }),
    ).not.toBeInTheDocument();
  });

  it("shows Runtime switches globally without replacing composer guidance", async () => {
    render(<App />);
    await screen.findByRole("button", { name: /sonnet-5/u });
    vi.useFakeTimers();
    try {
      pickRuntime("OpenCode");
      await act(async () => {
        await Promise.resolve();
      });

      const notification = screen.getByRole("status");
      expect(notification).toHaveTextContent(
        "当前对话已切换到 默认模型",
      );
      expect(
        screen.queryByRole("button", {
          name: /工作模式/u,
        }),
      ).not.toBeInTheDocument();

      pickRuntime("Continue");
      await act(async () => {
        await Promise.resolve();
      });
      expect(screen.getAllByRole("status")).toHaveLength(1);
      expect(screen.getByRole("status")).toHaveTextContent(
        "当前对话已切换到 默认模型",
      );

      act(() => vi.advanceTimersByTime(2_999));
      expect(screen.getByRole("status")).toHaveTextContent(
        "当前对话已切换到 默认模型",
      );
      act(() => vi.advanceTimersByTime(1));
      expect(
        screen.queryByText("当前对话已切换到 Continue · 默认模型"),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", {
          name: /工作模式/u,
        }),
      ).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("navigates the two-column picker by keyboard and lists models for the focused mode", async () => {
    const settings = await api.settings.getRuntime();
    const secondProfileId = "00000000-0000-4000-8000-000000000002";
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      provider: "model",
      modelProfiles: [
        ...settings.modelProfiles,
        {
          id: secondProfileId,
          name: "第二模型",
          baseUrl: "http://127.0.0.1:11434/v1",
          modelName: "qwen3",
          protocol: "openai-chat-completions",
          authentication: "none",
          imageGenerationQuality: "auto",
          apiKeyConfigured: false,
          credentialSource: "none",
        },
      ],
    });
    render(<App />);

    const runtimeButton = await screen.findByRole("button", {
      name: /sonnet-5/u,
    });
    fireEvent.click(runtimeButton);
    const { providers, models } = runtimeMenuColumns();
    const direct = within(providers).getByRole("menuitemradio", { name: "直连模型" });
    await waitFor(() => expect(direct).toHaveFocus());
    expect(within(models).getAllByRole("menuitemradio")).toHaveLength(3);
    expect(within(models).queryByText(/自有配置/u)).not.toBeInTheDocument();

    fireEvent.keyDown(direct, { key: "ArrowDown" });
    const openCode = within(providers).getByRole("menuitemradio", { name: "OpenCode" });
    expect(openCode).toHaveFocus();
    // Focusing a mode previews its models, including its own configuration.
    expect(
      within(models).getByRole("menuitemradio", { name: "使用 OpenCode 自有配置" }),
    ).toBeInTheDocument();
    fireEvent.keyDown(openCode, { key: "ArrowRight" });
    expect(
      within(models).getByRole("menuitemradio", { name: /^默认（默认模型）/u }),
    ).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(
      within(models).getByRole("menuitemradio", { name: /^默认模型 · sonnet-5/u }),
    ).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expect(direct).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(runtimeButton).toHaveFocus();
    expect(
      screen.queryByRole("menu", { name: "执行方式和模型" }),
    ).not.toBeInTheDocument();

    pickRuntime("OpenCode", /^第二模型 · qwen3/u);
    expect(runtimeButton).toHaveFocus();
    await waitFor(() =>
      expect(api.agent.getStatus).toHaveBeenLastCalledWith({
        provider: "opencode",
        profileId: secondProfileId,
      }),
    );

    const openCodeButton = await screen.findByRole("button", { name: /^第二模型/u });
    // The compact button shows the Runtime's official mark; its name ends with the Runtime.
    expect(openCodeButton.querySelector('[data-runtime-icon="opencode"]')).toBeInTheDocument();
    expect(openCodeButton.querySelector(".lucide-sparkles")).toBeNull();
    expect(screen.getByRole("button", { name: /^第二模型\s*\(qwen3\)\s*· OpenCode$/u })).toBe(openCodeButton);
    fireEvent.click(openCodeButton);
    const reopened = runtimeMenuColumns();
    expect(
      within(reopened.models).getByRole("menuitemradio", { name: /^第二模型 · qwen3/u }),
    ).toHaveAttribute("aria-checked", "true");
    expect(within(reopened.menu).getByText("本会话单独选择")).toBeInTheDocument();
    fireEvent.click(
      within(reopened.menu).getByRole("menuitem", { name: "恢复为项目默认" }),
    );
    await waitFor(() =>
      expect(api.agent.getStatus).toHaveBeenLastCalledWith({
        provider: "model",
        profileId: modelProfileId,
      }),
    );
  });

  it("dismisses the Runtime menu on outside pointer and focus changes", async () => {
    render(<App />);

    const runtimeButton = await screen.findByRole("button", {
      name: /sonnet-5/u,
    });
    const composer = screen.getByLabelText("向 GoodBuddy 提问");

    fireEvent.click(runtimeButton);
    expect(
      screen.getByRole("menu", { name: "执行方式和模型" }),
    ).toBeInTheDocument();
    fireEvent.pointerDown(composer);
    expect(
      screen.queryByRole("menu", { name: "执行方式和模型" }),
    ).not.toBeInTheDocument();

    fireEvent.click(runtimeButton);
    const selected = within(runtimeMenuColumns().providers).getByRole("menuitemradio", {
      name: "直连模型",
    });
    await waitFor(() => expect(selected).toHaveFocus());
    fireEvent.keyDown(selected, { key: "Tab" });
    composer.focus();
    expect(composer).toHaveFocus();
    await waitFor(() =>
      expect(
        screen.queryByRole("menu", { name: "执行方式和模型" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("labels explicitly configured Runtime-owned model sources", async () => {
    const settings = await api.settings.getRuntime();
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      provider: "model",
      opencodeModelSource: { kind: "platform" },
      continueModelSource: { kind: "platform" },
    });
    render(<App />);

    await screen.findByRole("button", { name: /sonnet-5/u });
    fireEvent.click(screen.getByRole("button", { name: /sonnet-5/u }));
    const { providers, models } = runtimeMenuColumns();
    fireEvent.pointerMove(within(providers).getByRole("menuitemradio", { name: "Continue" }));
    expect(
      within(models).getByRole("menuitemradio", {
        name: "默认（自有配置） · 全局 · 使用 Continue 自有配置",
      }),
    ).toBeInTheDocument();
    fireEvent.click(within(providers).getByRole("menuitemradio", { name: "Continue" }));
    await waitFor(() =>
      expect(api.agent.getStatus).toHaveBeenLastCalledWith({
        provider: "continue",
        runtimeConfig: true,
      }),
    );
    expect(
      await screen.findByRole("button", { name: /^自有配置/u }),
    ).toBeInTheDocument();
  });

  it("keeps the model list while the pointer aims diagonally at it", async () => {
    render(<App />);

    await screen.findByRole("button", { name: /sonnet-5/u });
    fireEvent.click(screen.getByRole("button", { name: /sonnet-5/u }));
    const { providers, models } = runtimeMenuColumns();
    vi.spyOn(models, "getBoundingClientRect").mockReturnValue(
      { left: 200, right: 480, top: 0, bottom: 300, width: 280, height: 300, x: 200, y: 0, toJSON: () => ({}) } as DOMRect,
    );
    const direct = within(providers).getByRole("menuitemradio", { name: "直连模型" });
    const continueItem = within(providers).getByRole("menuitemradio", { name: "Continue" });
    fireEvent.pointerMove(direct, { pointerType: "mouse", clientX: 40, clientY: 60 });
    expect(direct).toHaveClass("runtime-picker__focused");

    // Heading right toward the model column: crossing Continue must not swap the list yet.
    fireEvent.pointerMove(continueItem, { pointerType: "mouse", clientX: 90, clientY: 80 });
    expect(direct).toHaveClass("runtime-picker__focused");
    expect(continueItem).not.toHaveClass("runtime-picker__focused");

    // Resting there lets the hovered mode win.
    await waitFor(() => expect(continueItem).toHaveClass("runtime-picker__focused"));

    // Straight vertical movement switches immediately.
    fireEvent.pointerMove(direct, { pointerType: "mouse", clientX: 90, clientY: 50 });
    fireEvent.pointerMove(direct, { pointerType: "mouse", clientX: 90, clientY: 40 });
    expect(direct).toHaveClass("runtime-picker__focused");
  });

  it("persists metadata-only retrieval and Runtime changes without rewriting messages", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000451";
    const existingMessageId = "00000000-0000-4000-8000-000000000452";
    const libraryId = "11111111-1111-4111-8111-111111111111";
    const secondProfileId = "00000000-0000-4000-8000-000000000453";
    const settings = await api.settings.getRuntime();
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      modelProfiles: [
        ...settings.modelProfiles,
        {
          id: secondProfileId,
          name: "仅元数据模型",
          baseUrl: "http://127.0.0.1:11434/v1",
          modelName: "qwen3",
          protocol: "openai-chat-completions",
          authentication: "none",
          imageGenerationQuality: "auto",
          apiKeyConfigured: false,
          credentialSource: "none",
        },
      ],
    });
    vi.mocked(api.knowledge.getSnapshot).mockResolvedValueOnce({
      libraries: [
        {
          id: libraryId,
          name: "产品知识",
          description: "",
          storageMode: "managed",
          graphEnabled: false,
          graphStrategy: "rules",
          sourceCount: 1,
          documentCount: 1,
          indexedDocumentCount: 1,
        },
      ],
      sources: [],
      documents: [],
      graphNodes: [],
      graphRelations: [],
      evidence: [],
    });
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: conversationId,
        projectId,
        runtimeSelection: legacySelection({
          provider: "model",
          profileId: modelProfileId,
        }),
        knowledgeLibraryIds: [libraryId],
        knowledgeRetrievalMode: "auto",
        title: "元数据会话",
        updatedAt: 1_775_000_000_000,
        messages: [
          {
            id: existingMessageId,
            role: "assistant",
            content: "现有消息不应重写",
            createdAt: 1_775_000_000_000,
            state: "complete",
          },
        ],
      },
    ]);
    vi.mocked(api.agent.getStatus).mockImplementation(async (selection) => ({
      id: "model",
      label:
        selection?.provider === "model" &&
        selection.profileId === secondProfileId
          ? "qwen3"
          : "sonnet-5",
      available: true,
      supportsToolExecution: true,
      detail: "Ready",
    }));
    render(<App />);

    await screen.findByText("现有消息不应重写");
    openComposerOptions();
    const knowledgeScope = await screen.findByRole("button", {
      name: "选择知识库，本次已启用 1 个",
    });
    fireEvent.click(knowledgeScope);
    fireEvent.click(
      within(screen.getByRole("group", { name: "知识检索方式" })).getByRole(
        "button",
        { name: "每次先检索" },
      ),
    );
    await waitFor(
      () =>
        expect(api.conversations.saveLocal).toHaveBeenCalledWith([
          {
            header: expect.objectContaining({
              id: conversationId,
              knowledgeRetrievalMode: "always",
            }),
            messages: [],
          },
        ]),
      { timeout: 2_000 },
    );

    vi.mocked(api.conversations.saveLocal).mockClear();
    pickRuntime("直连模型", /^仅元数据模型 · qwen3/u);
    await waitFor(
      () =>
        expect(api.conversations.saveLocal).toHaveBeenCalledWith([
          {
            header: expect.objectContaining({
              id: conversationId,
              // The execution mode stays inherited; only the model is chosen here.
              runtimeSelection: {
                model: { kind: "profile", profileId: secondProfileId },
              },
              knowledgeRetrievalMode: "always",
            }),
            messages: [],
          },
        ]),
      { timeout: 2_000 },
    );
    const savedMessages = vi
      .mocked(api.conversations.saveLocal)
      .mock.calls.flatMap(([batch]) =>
        batch.flatMap((entry) => entry.messages),
      );
    expect(
      savedMessages.some((message) => message.id === existingMessageId),
    ).toBe(false);
  });

  it("migrates legacy startup conversations with replace when SQLite has no local conversation", async () => {
    const settings = await api.settings.getRuntime();
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      modelProfiles: settings.modelProfiles.map((profile) => ({
        ...profile,
        contextWindowTokens: undefined,
      })),
      contextCompression: {
        enabled: true,
        triggerTokens: 12_000,
        recentRawTokens: 4_000,
        modelSource: { kind: "current" },
        summaryPrompt: "Preserve important facts.",
      },
    });
    const normalizedContextMetrics = {
      runtimeSelectionKey: `model:${settings.defaultModelProfileId}`,
      contextTokens: 9_000,
      source: "provider" as const,
      basis: "model-call" as const,
    };
    const legacyConversation = {
      id: "00000000-0000-4000-8000-000000000461",
      runtimeSelection: {
        provider: "model" as const,
        profileId: settings.defaultModelProfileId,
      },
      contextMetrics: {
        ...normalizedContextMetrics,
        effectiveTriggerTokens: 20_000,
        contextWindowTokens: 32_000,
        compressionEnabled: true,
      },
      title: "待迁移旧会话",
      updatedAt: 1_775_000_000_000,
      messages: [
        {
          id: "00000000-0000-4000-8000-000000000462",
          role: "assistant" as const,
          content: "旧版浏览器存储消息",
          createdAt: 1_775_000_000_000,
          state: "complete" as const,
        },
      ],
    };
    localStorage.setItem(
      "goodbuddy.conversations.v1",
      JSON.stringify([{
        ...legacyConversation,
        workMode: 'plan',
        messages: [{
          ...legacyConversation.messages[0],
          subagents: [{
            childTaskId: '00000000-0000-4000-8000-000000000463',
            actor: { kind: 'direct-model', label: '编程 Subagent' },
            routingMode: 'native', state: 'completed', workMode: 'execute',
            output: '/ask Keep Execute and workMode in user content',
          }],
        }],
      }]),
    );
    render(<App />);

    expect(await screen.findByText("旧版浏览器存储消息")).toBeInTheDocument();
    expect(
      screen.getByText("当前上下文 9.0K · 压缩线 12.0K"),
    ).toBeInTheDocument();
    const { messages: legacyMessages, ...legacyHeader } = legacyConversation;
    await waitFor(() =>
      expect(api.conversations.saveLocal).toHaveBeenCalledWith(expect.arrayContaining([
        {
          header: expect.objectContaining({
            ...legacyHeader,
            contextMetrics: normalizedContextMetrics,
            projectId,
          }),
          messages: [expect.objectContaining({
            ...legacyMessages[0],
            subagents: [{
              childTaskId: '00000000-0000-4000-8000-000000000463',
              actor: { kind: 'direct-model', label: '编程 Subagent' },
              routingMode: 'native', state: 'completed',
              output: '/ask Keep Execute and workMode in user content',
            }],
          })],
        },
      ])),
    );
    const migrated = vi.mocked(api.conversations.saveLocal).mock.calls.flatMap(([batch]) => batch)
      .find(save => save.header.id === legacyConversation.id)!;
    expect(migrated.header).not.toHaveProperty('workMode');
    await waitFor(() => expect(localStorage.getItem("goodbuddy.conversations.v1")).toBeNull());
    expect(localStorage.getItem("goodbuddy.conversations.v1.unmigrated-backup")).toBeNull();
  });

  it("migrates every legacy conversation beyond 100 without dropping over-cap fields", async () => {
    const id = (prefix: number, index: number) =>
      `00000000-0000-4000-${8000 + prefix}-${String(index).padStart(12, "0")}`;
    const legacyConversations = Array.from({ length: 150 }, (_, index) => ({
      id: id(0, index),
      title: `旧会话 ${index}`,
      updatedAt: 1_775_000_000_000 + index,
      messages: [{
        id: id(1, index),
        role: "assistant" as const,
        content: `旧消息 ${index}`,
        createdAt: 1_775_000_000_000 + index,
        state: "complete" as const,
        artifactIds: Array.from({ length: 12 }, (_, artifact) => id(2, index * 100 + artifact)),
        contextCompressions: Array.from({ length: 3 }, () => ({
          state: "completed" as const, estimatedBeforeTokens: 10,
        })),
      }],
    }));
    localStorage.setItem("goodbuddy.conversations.v1", JSON.stringify(legacyConversations));
    render(<App />);

    await waitFor(() => expect(localStorage.getItem("goodbuddy.conversations.v1")).toBeNull());
    const saved = vi.mocked(api.conversations.saveLocal).mock.calls.flatMap(([batch]) => batch);
    const savedIds = new Set(saved.map(save => save.header.id));
    expect(legacyConversations.every(conversation => savedIds.has(conversation.id))).toBe(true);
    const last = saved.find(save => save.header.id === legacyConversations[149]!.id)!;
    expect(last.messages[0]!.artifactIds).toHaveLength(12);
    expect(last.messages[0]!.contextCompressions).toHaveLength(3);
    expect(localStorage.getItem("goodbuddy.conversations.v1.unmigrated-backup")).toBeNull();
  });

  it("keeps a backup of legacy conversations that could not be migrated", async () => {
    const valid = {
      id: "00000000-0000-4000-8000-000000000481",
      title: "可迁移旧会话",
      updatedAt: 1_775_000_000_000,
      messages: [],
    };
    const payload = JSON.stringify([valid, { id: 7, title: "损坏的旧会话" }]);
    localStorage.setItem("goodbuddy.conversations.v1", payload);
    render(<App />);

    await waitFor(() => expect(localStorage.getItem("goodbuddy.conversations.v1")).toBeNull());
    expect(localStorage.getItem("goodbuddy.conversations.v1.unmigrated-backup")).toBe(payload);
    expect(vi.mocked(api.conversations.saveLocal).mock.calls.flatMap(([batch]) => batch)
      .some(save => save.header.id === valid.id)).toBe(true);
  });

  it("does not let remote rows displace legacy local conversations during migration", async () => {
    const legacyConversations = [0, 1].map((index) => ({
      id: `00000000-0000-4000-8000-${String(470 + index).padStart(12, "0")}`,
      title: `待迁移本地会话 ${index}`,
      updatedAt: 1_775_000_000_000 + index,
      messages: [
        {
          id: `00000000-0000-4000-8001-${String(470 + index).padStart(12, "0")}`,
          role: "assistant" as const,
          content: `待迁移消息 ${index}`,
          createdAt: 1_775_000_000_000 + index,
          state: "complete" as const,
        },
      ],
    }));
    localStorage.setItem(
      "goodbuddy.conversations.v1",
      JSON.stringify(legacyConversations),
    );
    const remoteProjectId = "00000000-0000-4000-8000-000000000499";
    vi.mocked(api.conversations.list).mockResolvedValueOnce(
      Array.from({ length: 100 }, (_, index) => ({
        id: `00000000-0000-4000-8002-${String(index).padStart(12, "0")}`,
        projectId: remoteProjectId,
        remote: {
          channel: "weixin" as const,
          accountDisplay: `远程联系人 ${index}`,
          conversationType: "direct" as const,
        },
        title: `远程会话 ${index}`,
        updatedAt: 1_775_000_100_000 + index,
        messages: [],
      })),
    );
    render(<App />);

    await waitFor(() => expect(api.conversations.saveLocal).toHaveBeenCalled());
    const migrated =
      vi.mocked(api.conversations.saveLocal).mock.calls[0]?.[0] ?? [];
    expect(migrated.map((conversation) => conversation.header.id)).toEqual(
      expect.arrayContaining(
        legacyConversations.map((conversation) => conversation.id),
      ),
    );
  });

  it("preserves a legacy Auto conversation without silently persisting a replacement", async () => {
    const settings = await api.settings.getRuntime();
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      provider: "auto",
      opencodeBaseUrl: "",
      opencodeEmbedded: false,
      modelProfiles: settings.modelProfiles.map((profile) => ({
        ...profile,
        contextWindowTokens: 32_000,
      })),
      contextCompression: {
        enabled: true,
        triggerTokens: 20_000,
        recentRawTokens: 4_000,
        modelSource: { kind: "current" },
        summaryPrompt: "Preserve important facts.",
      },
    });
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: "00000000-0000-4000-8000-000000000020",
        projectId,
        runtimeSelection: legacySelection({ provider: "auto" }),
        contextMetrics: {
          runtimeSelectionKey: "auto:default",
          contextTokens: 9_000,
          source: "provider",
          basis: "model-call",
        },
        title: "旧自动对话",
        updatedAt: 1,
        messages: [
          {
            id: "00000000-0000-4000-8000-000000000021",
            role: "assistant",
            content: "旧消息",
            createdAt: 1,
            state: "complete",
          },
        ],
      },
    ]);
    render(<App />);

    expect(
      // Legacy Auto now reads as "follow the project" and resolves to the direct model.
      await screen.findByRole("button", { name: /^默认模型/u }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/当前上下文 9\.0K/u)).not.toBeInTheDocument();
    expect(screen.queryByText(/压缩线/u)).not.toBeInTheDocument();
    expect(api.conversations.saveLocal).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "刷新自动 Runtime 用量" },
    });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }
    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "context-metrics",
        contextTokens: 9_000,
        effectiveTriggerTokens: 20_000,
        compressionEnabled: false,
        source: "provider",
      });
    });
    expect(screen.getByText(/当前上下文 9\.0K/u)).toBeInTheDocument();
    // The trigger line only lives in the meter's hover card, not in the footer.
    expect(
      screen.getByText(/自动压缩线/u).closest('[role="tooltip"]'),
    ).not.toBeNull();
    expect(screen.queryByText(/当前上下文 9\.0K · 压缩线/u)).not.toBeInTheDocument();
    const currentRuntimeSelectionKey = `model:${modelProfileId}`;
    await waitFor(() =>
      expect(api.conversations.saveLocal).toHaveBeenCalledWith([
        expect.objectContaining({
          header: expect.objectContaining({
            contextMetrics: expect.objectContaining({
              runtimeSelectionKey: currentRuntimeSelectionKey,
            }),
          }),
        }),
      ]),
    );
  });

  it("keeps a removed model selection visible until the user replaces it", async () => {
    const removedProfileId = "00000000-0000-4000-8000-000000000099";
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: "00000000-0000-4000-8000-000000000022",
        projectId,
        runtimeSelection: legacySelection({
          provider: "model",
          profileId: removedProfileId,
        }),
        title: "旧模型对话",
        updatedAt: 1,
        messages: [
          {
            id: "00000000-0000-4000-8000-000000000023",
            role: "assistant",
            content: "旧消息",
            createdAt: 1,
            state: "complete",
          },
        ],
      },
    ]);
    render(<App />);

    expect(await screen.findByText("旧消息")).toBeInTheDocument();
    // The deleted model falls back visibly; the saved choice is kept until the user replaces it.
    fireEvent.click(await screen.findByRole("button", { name: /^默认模型/u }));
    expect(within(runtimeMenuColumns().menu).getByRole("status")).toHaveTextContent(
      "所选模型连接已删除，已回退到 默认模型",
    );
    expect(api.conversations.saveLocal).not.toHaveBeenCalled();
  });

  it("keeps model Runtime selection scoped to its conversation", async () => {
    const secondProfileId = "00000000-0000-4000-8000-000000000002";
    const settings = await api.settings.getRuntime();
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      modelProfiles: [
        ...settings.modelProfiles,
        {
          id: secondProfileId,
          name: "第二模型",
          baseUrl: "http://127.0.0.1:11434/v1",
          modelName: "qwen3",
          protocol: "openai-chat-completions",
          authentication: "none",
          imageGenerationQuality: "auto",
          apiKeyConfigured: false,
          credentialSource: "none",
        },
      ],
    });
    vi.mocked(api.agent.getStatus).mockImplementation(async (selection) => ({
      id: "model",
      label:
        selection?.provider === "model" &&
        selection.profileId === secondProfileId
          ? "qwen3"
          : "sonnet-5",
      available: true,
      supportsToolExecution: true,
      detail: "Ready",
    }));
    render(<App />);

    await screen.findByRole("button", { name: /sonnet-5/u });
    pickRuntime("直连模型", /^第二模型 · qwen3/u);
    expect(
      await screen.findByRole("button", { name: /第二模型/u }),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "第二模型对话" },
    });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    expect(request?.runtimeSelection).toEqual({
      provider: "model",
      profileId: secondProfileId,
    });
    if (!request) {
      throw new Error("Missing request");
    }
    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "done",
      });
    });

    fireEvent.click(screen.getByRole("button", { name: /新建对话/u }));
    expect(
      await screen.findByRole("button", { name: /默认模型/u }),
    ).toBeInTheDocument();
    const previousConversation = screen
      .getAllByText("第二模型对话")
      .map((element) => element.closest("button"))
      .find((button) => button?.classList.contains("conversation-item"));
    if (!previousConversation) {
      throw new Error("Missing previous conversation");
    }
    fireEvent.click(previousConversation);
    await waitFor(() =>
      expect(
        screen
          .getAllByRole("button", { name: /第二模型/u })
          .find((button) => button.classList.contains("model-button")),
      ).toBeInTheDocument(),
    );

    await waitFor(
      () =>
        expect(api.conversations.saveLocal).toHaveBeenLastCalledWith(
          expect.arrayContaining([
            expect.objectContaining({
              header: expect.objectContaining({
                title: "第二模型对话",
                runtimeSelection: {
                  model: { kind: "profile", profileId: secondProfileId },
                },
              }),
              messages: expect.any(Array),
            }),
          ]),
        ),
      { timeout: 2_000 },
    );
  });

  it("ignores a stale picker status after rapidly changing conversations", async () => {
    const secondProfileId = "00000000-0000-4000-8000-000000000002";
    const thirdProfileId = "00000000-0000-4000-8000-000000000003";
    const settings = await api.settings.getRuntime();
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      modelProfiles: [
        ...settings.modelProfiles,
        {
          id: secondProfileId,
          name: "第二模型",
          baseUrl: "http://127.0.0.1:11434/v1",
          modelName: "qwen3",
          protocol: "openai-chat-completions",
          authentication: "none",
          imageGenerationQuality: "auto",
          apiKeyConfigured: false,
          credentialSource: "none",
        },
        {
          id: thirdProfileId,
          name: "第三模型",
          baseUrl: "http://127.0.0.1:11435/v1",
          modelName: "llama3",
          protocol: "openai-chat-completions",
          authentication: "none",
          imageGenerationQuality: "auto",
          apiKeyConfigured: false,
          credentialSource: "none",
        },
      ],
    });
    let resolveThird!: (status: {
      id: "model";
      label: string;
      available: boolean;
      supportsToolExecution: boolean;
      detail: string;
    }) => void;
    const thirdStatus = new Promise<{
      id: "model";
      label: string;
      available: boolean;
      supportsToolExecution: boolean;
      detail: string;
    }>((resolve) => {
      resolveThird = resolve;
    });
    vi.mocked(api.agent.getStatus).mockImplementation(async (selection) => {
      if (
        selection?.provider === "model" &&
        selection.profileId === thirdProfileId
      ) {
        return thirdStatus;
      }
      return {
        id: "model",
        label:
          selection?.provider === "model" &&
          selection.profileId === secondProfileId
            ? "qwen3"
            : "sonnet-5",
        available: true,
        supportsToolExecution: true,
        detail: "Ready",
      };
    });
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: /sonnet-5/u }));
    fireEvent.click(
      screen.getByRole("menuitemradio", {
        name: /^第二模型.*qwen3$/u,
      }),
    );
    await screen.findByRole("button", { name: /第二模型/u });
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "保留第二模型会话" },
    });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }
    act(() => {
      agentListener?.({ requestId: request.requestId, type: "done" });
    });

    const secondModelButton = screen
      .getAllByRole("button", { name: /第二模型/u })
      .find((button) => button.classList.contains("model-button"));
    if (!secondModelButton) {
      throw new Error("Missing second model picker");
    }
    fireEvent.click(secondModelButton);
    fireEvent.click(
      screen.getByRole("menuitemradio", {
        name: /^第三模型.*llama3$/u,
      }),
    );
    await waitFor(() =>
      expect(api.agent.getStatus).toHaveBeenCalledWith({
        provider: "model",
        profileId: thirdProfileId,
      }),
    );
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "状态未完成时不能发送" },
    });
    expect(screen.getByLabelText("发送")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /新建对话/u }));
    await screen.findByRole("button", { name: /默认模型/u });

    await act(async () => {
      resolveThird({
        id: "model",
        label: "llama3",
        available: true,
        supportsToolExecution: true,
        detail: "Ready",
      });
      await thirdStatus;
    });
    expect(
      screen.getByRole("button", { name: /默认模型/u }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /第三模型/u }),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "新对话仍可发送" },
    });
    await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
  });

  it.each(["resolved", "rejected", "returned"] as const)("ignores a %s deferred picker switch after same-runtime conversation navigation", async (outcome) => {
    const settings = await api.settings.getRuntime();
    const selection = { provider: "model" as const, profileId: settings.defaultModelProfileId! };
    const rows = [1, 2].map((index) => ({
      id: `00000000-0000-4000-8000-00000000078${index}`,
      projectId,
      runtimeSelection: selection,
      title: `Picker conversation ${index}`,
      updatedAt: 1_775_000_000_000 - index,
      messages: [],
    }));
    vi.mocked(api.conversations.list).mockResolvedValueOnce(rows);
    render(<App />);
    const picker = await screen.findByRole("button", { name: /sonnet-5/u });
    await waitFor(() => expect(picker).toBeEnabled());
    const pending = deferred<Awaited<ReturnType<typeof api.agent.getStatus>>>();
    vi.mocked(api.agent.getStatus).mockReturnValueOnce(pending.promise);
    fireEvent.click(picker);
    fireEvent.click(await screen.findByRole("menuitemradio", { name: /^OpenCode/u }));
    fireEvent.click(screen.getByText(rows[1]!.title).closest("button")!);
    if (outcome === "returned") {
      fireEvent.click(screen.getByText(rows[0]!.title).closest("button")!);
    }
    const activeRow = rows[outcome === "returned" ? 0 : 1]!;
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), { target: { value: "still usable" } });
    await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
    await act(async () => {
      if (outcome === "rejected") {
        pending.reject(new Error("obsolete picker failure"));
      } else {
        pending.resolve({ id: "opencode", label: "OpenCode", available: true, supportsToolExecution: true, detail: "Ready" });
      }
      await pending.promise.catch(() => undefined);
    });
    expect(screen.queryByText("obsolete picker failure")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sonnet-5/u })).toBeInTheDocument();
    expect(screen.getByLabelText("发送")).toBeEnabled();
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(run.mock.calls[0]?.[0]).toMatchObject({ conversationId: activeRow.id, runtimeSelection: selection });
  });

  it("opens project creation as an unobscured dialog", async () => {
    render(<App />);

    const projectButton = await screen.findByRole('button', { name: '当前项目' });
    fireEvent.click(projectButton);
    fireEvent.click(screen.getByRole('button', { name: '新建项目' }));
    let dialog = screen.getByRole("dialog", { name: "新建项目" });
    expect(dialog).toHaveClass("project-create-card");
    expect(within(dialog).getByRole("button", { name: "创建" })).toBeDisabled();
    expect(within(dialog).getByLabelText("名称")).toHaveFocus();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", { name: "新建项目" }),
    ).not.toBeInTheDocument();
    expect(projectButton).toHaveFocus();

    fireEvent.click(projectButton);
    fireEvent.click(screen.getByRole('button', { name: '新建项目' }));
    dialog = screen.getByRole("dialog", { name: "新建项目" });

    fireEvent.change(within(dialog).getByLabelText("名称"), {
      target: { value: "新项目" },
    });
    vi.mocked(api.settings.selectWorkspace).mockResolvedValueOnce('C:\\NewProject');
    fireEvent.click(within(dialog).getByRole('button', { name: '选择项目根目录' }));
    await waitFor(() => expect(within(dialog).getByRole('button', { name: '创建' })).toBeEnabled());
    fireEvent.click(within(dialog).getByRole("button", { name: "创建" }));

    await waitFor(() =>
      expect(api.projects.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "新项目",
          rootPath: "C:\\NewProject",
        }),
      ),
    );
  });

  it("keeps project input when creation fails", async () => {
    vi.mocked(api.projects.create).mockRejectedValueOnce(
      new Error("项目目录不可用"),
    );
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: '当前项目' }));
    fireEvent.click(screen.getByRole('button', { name: '新建项目' }));
    const dialog = screen.getByRole("dialog", { name: "新建项目" });
    const nameInput = within(dialog).getByLabelText("名称");
    fireEvent.change(nameInput, {
      target: { value: "保留的项目名称" },
    });
    vi.mocked(api.settings.selectWorkspace).mockResolvedValueOnce('C:\\Unavailable');
    fireEvent.click(within(dialog).getByRole('button', { name: '选择项目根目录' }));
    await waitFor(() => expect(within(dialog).getByRole('button', { name: '创建' })).toBeEnabled());
    fireEvent.click(within(dialog).getByRole("button", { name: "创建" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "项目目录不可用",
    );
    expect(nameInput).toHaveValue("保留的项目名称");
    expect(
      screen.getByRole("dialog", { name: "新建项目" }),
    ).toBeInTheDocument();
  });

  it("edits and safely deletes the current project from project settings", async () => {
    const hiddenRemoteProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000119",
      name: "隐藏远程项目",
      rootPath: "/srv/hidden",
      runtimeSelection: { provider: "opencode" as const },
      executionSpace: {
        kind: "ssh" as const,
        hostId: "00000000-0000-4000-8000-000000000219",
        remoteRootPath: "/srv/hidden",
      },
      builtInDefault: false,
    };
    const secondProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000102",
      name: "第二项目",
      rootPath: "C:\\Second",
      executionSpace: {
        kind: "local" as const,
        rootPath: "C:\\Second",
      },
    };
    vi.mocked(api.projects.list).mockResolvedValueOnce([
      hiddenRemoteProject,
      project,
      secondProject,
    ]);
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: "当前项目" }));
    fireEvent.click(screen.getByRole("menuitem", {
      name: "管理项目 默认项目",
    }));
    let dialog = screen.getByRole("dialog", { name: "项目设置" });
    expect(within(dialog).getByLabelText("名称")).toHaveValue(project.name);
    expect(within(dialog).getByLabelText("根目录")).toHaveValue(
      project.rootPath,
    );
    // Projects always show a concrete execution mode (older rows show what they resolve to).
    expect(within(dialog).getByLabelText("执行方式")).toHaveValue("model");
    fireEvent.change(within(dialog).getByLabelText("说明"), {
      target: { value: "更新后的说明" },
    });
    fireEvent.change(within(dialog).getByLabelText("执行方式"), {
      target: {
        value: "continue",
      },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "保存项目" }));
    await waitFor(() =>
      expect(api.projects.update).toHaveBeenCalledWith(
        project.id,
        expect.objectContaining({
          description: "更新后的说明",
          rootPath: project.rootPath,
          runtimeSelection: {
            provider: "continue",
          },
        }),
      ),
    );

    fireEvent.click(screen.getByRole("button", { name: "当前项目" }));
    fireEvent.click(screen.getByRole("menuitem", {
      name: "管理项目 默认项目",
    }));
    dialog = screen.getByRole("dialog", { name: "项目设置" });
    expect(dialog).toHaveTextContent("不会删除磁盘上的项目目录或文件");
    fireEvent.click(within(dialog).getByRole("button", { name: "删除项目" }));
    const confirmation = within(dialog).getByLabelText(
      `输入“${project.name}”确认删除`,
    );
    const deleteButton = within(dialog).getByRole("button", {
      name: "永久删除项目",
    });
    expect(deleteButton).toBeDisabled();
    fireEvent.change(confirmation, {
      target: { value: project.name },
    });
    expect(deleteButton).toBeEnabled();
    fireEvent.click(deleteButton);

    await waitFor(() =>
      expect(api.projects.delete).toHaveBeenCalledWith(
        project.id,
        project.name,
      ),
    );
    expect(screen.getByRole("button", { name: "当前项目" })).toHaveTextContent(
      secondProject.name,
    );
  });

  it("uses the project default Runtime for new conversations", async () => {
    vi.mocked(api.projects.list).mockResolvedValueOnce([
      {
        ...project,
        runtimeSelection: legacySelection({
          provider: "opencode",
          profileId: modelProfileId,
        }),
      },
    ]);
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: "00000000-0000-4000-8000-000000000220",
        projectId,
        runtimeSelection: legacySelection({
          provider: "model",
          profileId: modelProfileId,
        }),
        title: "已有对话",
        updatedAt: 1,
        messages: [],
      },
    ]);
    render(<App />);

    await screen.findAllByText("已有对话");
    fireEvent.click(screen.getByRole("button", { name: /新建对话/u }));

    // The legacy project pin is read as a layer; the new conversation follows it.
    await waitFor(() =>
      expect(api.agent.getStatus).toHaveBeenCalledWith({
        provider: "opencode",
        profileId: modelProfileId,
      }),
    );
    expect(
      screen.getByRole("button", {
        name: /默认模型/u,
      }),
    ).toBeInTheDocument();
  });

  it("uses a message icon for conversation navigation", async () => {
    render(<App />);

    const conversationNavigation = await screen.findByRole("button", {
      name: "对话",
    });
    expect(
      conversationNavigation.querySelector(".lucide-message-square"),
    ).not.toBeNull();
    expect(conversationNavigation.querySelector(".lucide-history")).toBeNull();
  });

  it("marks an image model and renders its generated artifact", async () => {
    const anchorClick = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    vi.mocked(api.agent.getStatus).mockResolvedValueOnce({
      id: "model",
      label: "sub-gpt-image-2",
      available: true,
      supportsToolExecution: false,
      detail: "OpenAI Images Generations",
      capability: "image-generation",
    });
    render(<App />);

    expect((await screen.findAllByText("生图")).length).toBeGreaterThan(0);
    expect(screen.getByLabelText("向 GoodBuddy 提问")).toHaveAttribute(
      "placeholder",
      "描述你想生成的图片…\nEnter 发送 · Shift+Enter 换行 · Ctrl+V 粘贴\nCtrl+N 新建对话 · Ctrl+Shift+Space 快捷唤起",
    );
    await waitFor(() => expect(api.artifacts.list).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "生成一只蓝色的猫" },
    });
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }
    const artifactId = "00000000-0000-4000-8000-000000000301";
    vi.mocked(api.artifacts.get).mockResolvedValueOnce({
      id: artifactId,
      projectId,
      taskId: request.requestId,
      kind: "image",
      title: "生成一只蓝色的猫",
      mimeType: "image/png",
      content: "data:image/png;base64,iVBORw0KGgoAAAAAAAAAAAAA",
      byteSize: 42,
      createdAt: "2026-08-01T00:00:00.000Z",
      updatedAt: "2026-08-01T00:00:00.000Z",
    });

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "artifact",
        artifactId,
        kind: "image",
        title: "生成一只蓝色的猫",
        imageContextNotice: "editing-unavailable",
      });
    });

    expect(
      await screen.findByRole("img", { name: "生成一只蓝色的猫" }),
    ).toHaveAttribute("src", expect.stringMatching(/^data:image\/png/u));
    fireEvent.click(
      screen.getByRole("button", {
        name: "下载图片 生成一只蓝色的猫",
      }),
    );
    expect(anchorClick).toHaveBeenCalledOnce();

    fireEvent.click(
      screen.getByRole("button", {
        name: "查看图片 生成一只蓝色的猫",
      }),
    );
    const imageDialog = await screen.findByRole("dialog", {
      name: "生成一只蓝色的猫",
    });
    expect(
      within(imageDialog).getByRole("img", {
        name: "生成一只蓝色的猫",
      }),
    ).toHaveAttribute("src", expect.stringMatching(/^data:image\/png/u));
    fireEvent.click(
      within(imageDialog).getByRole("button", { name: "下载图片" }),
    );
    expect(anchorClick).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(imageDialog, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", { name: "生成一只蓝色的猫" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("上游不支持图片编辑，本次按文字要求生成，未使用参考图片。")).toBeVisible();
    act(() => agentListener?.({ requestId: request.requestId, type: "done" }));
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "把猫改为红色" },
    });
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    expect(run.mock.calls[1]?.[0].imageContextArtifactIds).toEqual([artifactId]);
    expect(run.mock.calls[1]?.[0].history).toContainEqual({
      role: "user", content: "生成一只蓝色的猫",
    });
    anchorClick.mockRestore();
  });

  it("updates the original image message after leaving its conversation and queues history editing across Runtime switches", async () => {
    const conversationId = crypto.randomUUID();
    const messageId = crypto.randomUUID();
    const otherId = crypto.randomUUID();
    const operation: import('../../shared/image-generation-contracts').ImageOperation = {
      id: crypto.randomUUID(), conversationId, messageId, requestId: crypto.randomUUID(), callId: 'image-call',
      modelProfileId: crypto.randomUUID(), modelName: 'image-model', modelProfileName: '图片连接',
      input: { intent: 'create', prompt: 'Blue circle', sourceArtifactIds: [] }, state: 'running', artifactIds: [], createdAt: 1, updatedAt: 1,
    };
    const secondOperation = { ...operation, id: crypto.randomUUID(), modelProfileName: 'Second image connection' };
    let imageListener: ((value: typeof operation) => void) | undefined;
    vi.mocked(api.conversations.imageOperations.onChanged).mockImplementationOnce(listener => { imageListener = listener; return () => { imageListener = undefined; }; });
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      { id: conversationId, projectId, title: '图片原会话', updatedAt: 2, messages: [
        { id: messageId, role: 'assistant', content: '图片稍后保存', createdAt: 1, state: 'complete', imageOperations: [operation, secondOperation] },
      ] },
      { id: otherId, projectId, title: '另一会话', updatedAt: 1, messages: [
        { id: crypto.randomUUID(), role: 'assistant', content: '另一会话正文', createdAt: 1, state: 'complete' },
      ] },
    ]);
    const artifact = { id: crypto.randomUUID(), kind: 'image' as const, title: 'Blue circle', mimeType: 'image/png',
      content: 'data:image/png;base64,iVBORw0KGgo=', byteSize: 8, createdAt: '2026-09-15T00:00:00Z', updatedAt: '2026-09-15T00:00:00Z' };
    vi.mocked(api.artifacts.get).mockResolvedValueOnce(artifact);
    render(<App />);
    expect(await screen.findByText('图片稍后保存')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /^另一会话/u }));
    expect(await screen.findByText('另一会话正文')).toBeVisible();
    act(() => imageListener?.({ ...operation, state: 'completed', artifactIds: [artifact.id], updatedAt: 3 }));
    expect(screen.queryByRole('img', { name: 'Blue circle' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^图片原会话/u }));
    expect(await screen.findByRole('img', { name: 'Blue circle' })).toBeVisible();
    expect(screen.getByText(/图片已保存/u)).toBeVisible();
    expect(screen.getAllByRole('region', { name: '图片生成' }).map(card => within(card).getByRole('status').textContent)).toEqual([
      '图片已保存 · 图片连接', '正在生成图片 · Second image connection',
    ]);
    expect(run).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '继续修改' }));
    pickRuntime('OpenCode');
    const openCodeSelection = { provider: 'opencode', profileId: modelProfileId };
    await waitFor(() => expect(api.agent.getStatus).toHaveBeenLastCalledWith(openCodeSelection));
    fireEvent.change(screen.getByLabelText('向 GoodBuddy 提问'), { target: { value: 'Turn the circle red' } });
    fireEvent.click(screen.getByLabelText('发送'));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(run.mock.calls[0]![0]).toMatchObject({ runtimeSelection: openCodeSelection, imageContextArtifactIds: [artifact.id] });
    expect(api.conversationQueue.enqueueUser).toHaveBeenCalledWith(expect.objectContaining({ imageContextArtifactIds: [artifact.id] }));
    expect(api.context.addPastedImage).not.toHaveBeenCalled();
  });

  it('recovers failed image editing through settings and composer attachments without resubmitting the operation', async () => {
    const conversationId = crypto.randomUUID();
    const otherId = crypto.randomUUID();
    const operation: import('../../shared/image-generation-contracts').ImageOperation = {
      id: crypto.randomUUID(), conversationId, messageId: crypto.randomUUID(), requestId: crypto.randomUUID(), callId: 'failed-edit',
      modelProfileId: crypto.randomUUID(), modelName: 'original-image-model', modelProfileName: 'Original image connection',
      input: { intent: 'edit', prompt: 'Change the background', sourceArtifactIds: [crypto.randomUUID()] },
      state: 'failed', error: 'Original source unavailable', artifactIds: [], createdAt: 1, updatedAt: 1,
    };
    vi.mocked(api.conversations.list).mockResolvedValueOnce([{ id: conversationId, projectId, title: 'Failed image editing', updatedAt: 2, messages: [
      { id: operation.messageId, role: 'assistant', content: '', createdAt: 1, state: 'complete', imageOperations: [operation] },
    ] }, { id: otherId, projectId, title: 'Other image draft', updatedAt: 1, messages: [] }]);
    const source = { id: crypto.randomUUID(), name: 'replacement.png', size: 64, preview: 'Replacement image', kind: 'image' as const, contentUrl: 'data:image/png;base64,iVBORw0KGgo=' };
    const selection = deferred<ContextAttachment[]>();
    vi.mocked(api.context.selectFiles).mockReturnValueOnce(selection.promise);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: '重新选择素材' }));
    const composer = screen.getByLabelText('向 GoodBuddy 提问');
    expect(composer).toHaveValue('使用图片模型“Original image connection”：Change the background');
    expect(composer).toHaveFocus();
    await waitFor(() => expect(api.context.selectFiles).toHaveBeenCalledWith(conversationId));
    fireEvent.click(screen.getByText('Other image draft').closest('button')!);
    fireEvent.change(composer, { target: { value: 'Keep other image draft' } });
    await act(async () => selection.resolve([source]));
    expect(composer).toHaveValue('Keep other image draft');
    expect(within(composer.closest<HTMLElement>('.composer')!).queryByText('replacement.png')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Failed image editing').closest('button')!);
    expect(composer).toHaveValue('使用图片模型“Original image connection”：Change the background');
    expect(await within(composer.closest<HTMLElement>('.composer')!).findByText('replacement.png')).toBeVisible();
    expect(api.context.selectFiles).toHaveBeenCalledOnce();
    expect(run).not.toHaveBeenCalled();
    expect(api.conversations.imageOperations.regenerate).not.toHaveBeenCalled();
    fireEvent.change(composer, { target: { value: 'My edited image request' } });
    vi.mocked(api.context.selectFiles).mockResolvedValueOnce([]);
    fireEvent.click(screen.getByRole('button', { name: '重新选择素材' }));
    await waitFor(() => expect(api.context.selectFiles).toHaveBeenCalledTimes(2));
    expect(composer).toHaveValue('My edited image request');
    fireEvent.click(screen.getByRole('button', { name: '重新选择模型' }));
    expect(await screen.findByRole('tab', { name: '模型连接' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));
    expect(screen.getByLabelText('向 GoodBuddy 提问')).toHaveValue('My edited image request');
    expect(screen.getByText('Original source unavailable')).toBeVisible();
    expect(api.conversations.imageOperations.regenerate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText('发送'));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    expect(run.mock.calls[0]![0]).toMatchObject({ conversationId, prompt: 'My edited image request', contextIds: [source.id] });
    expect(run.mock.calls[0]![0].imageContextArtifactIds).toBeUndefined();
  });

  it("can dispatch a request to the parallel expert team", async () => {
    render(<App />);
    // The role belongs to the loaded conversation.
    await screen.findByLabelText("发送");
    selectComposerOption("专家角色", "专家团队（并行）");
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "制定发布计划" },
    });
    fireEvent.click(await screen.findByLabelText("发送"));

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith(
        expect.objectContaining({
          teamMode: true,
          expertId: undefined,
          prompt: "制定发布计划",
        }),
      ),
    );
  });

  it("requests smart routing only when enabled without an explicit expert", async () => {
    const settings = await api.settings.getRuntime();
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      subagentSmartRoutingEnabled: true,
    });
    render(<App />);

    fireEvent.change(await screen.findByLabelText("向 GoodBuddy 提问"), {
      target: { value: "分析发布风险" },
    });
    fireEvent.click(screen.getByLabelText("发送"));

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith(
        expect.objectContaining({
          smartRouting: true,
          expertId: undefined,
          teamMode: false,
        }),
      ),
    );
  });

  it("gives an explicitly selected expert priority over smart routing", async () => {
    const expertId = "00000000-0000-4000-8000-000000000501";
    const settings = await api.settings.getRuntime();
    vi.mocked(api.settings.getRuntime).mockResolvedValueOnce({
      ...settings,
      subagentSmartRoutingEnabled: true,
    });
    vi.mocked(api.experts.list).mockResolvedValueOnce([
      {
        id: expertId,
        name: "发布专家",
        description: "检查发布风险",
        systemInstructions: "Review release risks.",
        routingKeywords: ["发布", "风险"],
        enabled: true,
        createdAt: "2026-08-01T00:00:00.000Z",
        updatedAt: "2026-08-01T00:00:00.000Z",
      },
    ]);
    render(<App />);

    await waitFor(() => expect(api.experts.list).toHaveBeenCalled());
    const expertMenu = openComposerMenu("专家角色");
    fireEvent.click(
      (
        await within(expertMenu).findByText("发布专家", {
          selector: "span",
        })
      ).closest<HTMLButtonElement>("button")!,
    );
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "检查发布方案" },
    });
    fireEvent.click(screen.getByLabelText("发送"));

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith(
        expect.objectContaining({
          expertId,
          smartRouting: undefined,
          teamMode: false,
        }),
      ),
    );
  });

  it("keeps the role per conversation and snapshots it on the reply", async () => {
    const expertId = "00000000-0000-4000-8000-000000000511";
    vi.mocked(api.experts.list).mockResolvedValueOnce([
      {
        id: expertId,
        name: "审查专家",
        description: "代码审查",
        systemInstructions: "Review code.",
        routingKeywords: [],
        enabled: true,
        createdAt: "2026-08-01T00:00:00.000Z",
        updatedAt: "2026-08-01T00:00:00.000Z",
      },
    ]);
    const { container } = render(<App />);
    await waitFor(() => expect(api.experts.list).toHaveBeenCalled());
    const firstTitle = container.querySelector(".conversation-item--active .conversation-item__title")?.textContent;
    const expertMenu = openComposerMenu("专家角色");
    fireEvent.click(
      (await within(expertMenu).findByText("审查专家", { selector: "span" })).closest<HTMLButtonElement>("button")!,
    );
    expect(composerMenuTrigger("专家角色")).toHaveAccessibleName("专家角色：审查专家");

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), { target: { value: "审查这个改动" } });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledWith(expect.objectContaining({ expertId })));
    expect(await screen.findByText("审查专家", { selector: ".message__role" })).toBeVisible();

    const create = screen.getAllByRole("button", { name: "新建对话" })[0]!;
    fireEvent.click(create);
    await waitFor(() => expect(composerMenuTrigger("专家角色")).toHaveAccessibleName("专家角色：通用助手"));

    fireEvent.click(within(container.querySelector<HTMLElement>(".conversation-list")!)
      .getByTitle(firstTitle && firstTitle !== "新对话" ? firstTitle : "审查这个改动"));
    await waitFor(() => expect(composerMenuTrigger("专家角色")).toHaveAccessibleName("专家角色：审查专家"));
  });

  it.each([true, false])("shows the System One selection process only with role routing enabled=%s", async (enabled) => {
    const expertId = "00000000-0000-4000-8000-000000000521";
    const settings = await api.settings.getRuntime();
    const profileId = "00000000-0000-4000-8000-0000000000d3";
    vi.mocked(api.settings.getRuntime).mockResolvedValue({
      ...settings,
      modelProfiles: [
        ...settings.modelProfiles,
        { id: profileId, name: "d3", baseUrl: "http://10.7.0.152:11434", modelName: "d3",
          protocol: "system-one", authentication: "none" } as never,
      ],
      roleSelectionModelProfileId: profileId,
      subagentSmartRoutingEnabled: enabled,
    });
    vi.mocked(api.experts.list).mockResolvedValue([
      {
        id: expertId, name: "文档专家", description: "撰写和润色文档",
        systemInstructions: "Polish documents.", routingKeywords: [], enabled: true,
        createdAt: "2026-08-01T00:00:00.000Z", updatedAt: "2026-08-01T00:00:00.000Z",
      },
    ]);
    render(<App />);
    await waitFor(() => expect(api.experts.list).toHaveBeenCalled());
    if (enabled) expect(await screen.findByText("自动 · d3")).toBeVisible();
    else expect(screen.queryByText("自动 · d3")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), { target: { value: "你来润色一下" } });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalled());
    expect(run.mock.calls.at(-1)![0].smartRouting).toBe(enabled ? true : undefined);
    if (!enabled) return;
    const requestId = run.mock.calls.at(-1)![0].requestId;

    act(() => agentListener?.({ requestId, type: "role-selecting", modelName: "d3" }));
    expect(await screen.findByText("正在选择角色… · d3", { selector: ".message__role" })).toBeVisible();
    act(() => agentListener?.({ requestId, type: "role-selected", expertId, expertName: "文档专家", modelName: "d3" }));
    expect(await screen.findByText("文档专家 · 自动 · d3", { selector: ".message__role" })).toBeVisible();
    expect(screen.queryByText("正在选择角色… · d3")).not.toBeInTheDocument();
    expect(screen.getByText("自动 · d3")).toBeVisible();
    expect(screen.queryByText("自动选择：文档专家 · d3")).not.toBeInTheDocument();

    act(() => agentListener?.({ requestId, type: "text", delta: "可以。" }));
    act(() => agentListener?.({ requestId, type: "done" }));
    await waitFor(() => expect(screen.queryByLabelText("停止生成")).not.toBeInTheDocument());
    expect(screen.getByText("文档专家 · 自动 · d3", { selector: ".message__role" })).toBeVisible();
    expect(screen.getByText("自动 · d3")).toBeVisible();
  });
  it("shows Subagent states and records child expert activity", async () => {
    render(<App />);
    fireEvent.change(await screen.findByLabelText("向 GoodBuddy 提问"), {
      target: { value: "分析复杂问题" },
    });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }

    const events = [
      {
        childTaskId: "00000000-0000-4000-8000-000000000601",
        expertId: "00000000-0000-4000-8000-000000000701",
        expertName: "研究专家",
        routingMode: "smart" as const,
        state: "queued" as const,
      },
      {
        childTaskId: "00000000-0000-4000-8000-000000000602",
        expertId: "00000000-0000-4000-8000-000000000702",
        expertName: "代码专家",
        routingMode: "manual" as const,
        state: "running" as const,
      },
      {
        childTaskId: "00000000-0000-4000-8000-000000000603",
        expertId: "00000000-0000-4000-8000-000000000703",
        expertName: "安全专家",
        routingMode: "smart" as const,
        state: "failed" as const,
        error: "无法读取必要上下文",
      },
      {
        childTaskId: "00000000-0000-4000-8000-000000000604",
        expertId: "00000000-0000-4000-8000-000000000704",
        expertName: "第四位专家",
        routingMode: "smart" as const,
        state: "completed" as const,
      },
    ];
    act(() => {
      for (const event of events) {
        agentListener?.({
          requestId: request.requestId,
          type: "subagent",
          ...event,
        });
      }
    });

    const statusRegion = await screen.findByLabelText("子代理状态");
    expect(within(statusRegion).getByText("研究专家")).toBeInTheDocument();
    expect(within(statusRegion).getByText("等待中")).toBeInTheDocument();
    expect(within(statusRegion).getByText("代码专家")).toBeInTheDocument();
    expect(within(statusRegion).getByText("进行中")).toBeInTheDocument();
    expect(within(statusRegion).getByText("安全专家")).toBeInTheDocument();
    expect(within(statusRegion).getByText("失败")).toBeInTheDocument();
    const subagentCards = within(statusRegion).getAllByRole("group");
    fireEvent.click(
      within(subagentCards[2]!).getByText("安全专家", {
        selector: "strong",
      }),
    );
    fireEvent(subagentCards[2]!, new Event("toggle"));
    expect(
      within(statusRegion).getByText("无法读取必要上下文"),
    ).toBeInTheDocument();
    expect(within(statusRegion).getByText("第四位专家")).toBeInTheDocument();

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "subagent",
        ...events[0]!,
        state: "completed",
        output: "研究专家的独立结论",
      });
      agentListener?.({
        requestId: request.requestId,
        type: "subagent",
        ...events[1]!,
        state: "cancelled",
        reason: "父任务已停止",
        output: "代码专家的部分结论",
      });
    });
    expect(within(statusRegion).getAllByText("已完成")).toHaveLength(2);
    expect(within(statusRegion).getByText("已取消")).toBeInTheDocument();
    expect(within(statusRegion).getByText("父任务已停止")).toBeInTheDocument();
    for (const [index, expertName] of ["研究专家", "代码专家"].entries()) {
      fireEvent.click(
        within(subagentCards[index]!).getByText(expertName, {
          selector: "strong",
        }),
      );
      fireEvent(subagentCards[index]!, new Event("toggle"));
    }
    expect(
      within(statusRegion).getByText("研究专家的独立结论"),
    ).toBeInTheDocument();
    expect(
      within(statusRegion).getByText("代码专家的部分结论"),
    ).toBeInTheDocument();
    await waitFor(() => {
      const persistedMessages = vi
        .mocked(api.conversations.saveLocal)
        .mock.calls.flatMap(([batch]) =>
          batch.flatMap((conversation) => conversation.messages),
        );
      expect(
        persistedMessages.some(
          (message) =>
            message.subagents?.[0]?.output === "研究专家的独立结论" &&
            message.subagents?.[1]?.output === "代码专家的部分结论",
        ),
      ).toBe(true);
    });

    fireEvent.click(screen.getByText("运行记录"));
    expect(await screen.findAllByText("子专家")).toHaveLength(4);
    expect(screen.getAllByText(/智能路由/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/指定专家/u).length).toBeGreaterThan(0);
    expect(screen.getByText(/研究专家的独立结论/u)).toBeInTheDocument();
    expect(screen.getByText(/代码专家的部分结论/u)).toBeInTheDocument();
  });

  it("replaces an incremental OpenCode Task tool with a native subagent card", async () => {
    render(<App />);
    fireEvent.change(await screen.findByLabelText("向 GoodBuddy 提问"), {
      target: { value: "检查架构" },
    });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "tool",
        callId: "call-task-1",
        name: "Review application architecture",
        state: "running",
        summary: "远端 Runtime 工具：Review application architecture",
      });
      agentListener?.({
        requestId: request.requestId,
        type: "reasoning",
        delta: "等待子代理结果",
      });
    });
    expect(await screen.findByText("等待子代理结果")).toBeInTheDocument();

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "subagent",
        childTaskId: "00000000-0000-4000-8000-000000000611",
        expertId: "00000000-0000-4000-8000-000000000711",
        expertName: "explorer",
        routingMode: "native",
        runtimeCallId: "call-task-1",
        state: "running",
        reason: "Review application architecture",
      });
      agentListener?.({
        requestId: request.requestId,
        type: "text",
        delta: "父 Agent 最终回复",
      });
    });

    const region = await screen.findByLabelText("子代理状态");
    expect(within(region).getByText("explorer")).toBeInTheDocument();
    expect(within(region).getByText("OpenCode 原生")).toBeInTheDocument();
    expect(
      screen.queryByRole("region", {
        name: "工具执行，共 1 项",
      }),
    ).not.toBeInTheDocument();
    const assistantArticle = screen
      .getByText("父 Agent 最终回复")
      .closest("article");
    const orderedBlocks = [
      ...assistantArticle!.querySelectorAll(".message-blocks > *"),
    ].map((element) => element.textContent);
    expect(orderedBlocks).toEqual([
      expect.stringContaining("Review application architecture"),
      expect.stringContaining("等待子代理结果"),
      expect.stringContaining("父 Agent 最终回复"),
    ]);
    fireEvent.click(screen.getByText("运行记录"));
    expect(await screen.findAllByText("子专家")).toHaveLength(1);
    expect(
      screen.queryByText("远端 Runtime 工具：Review application architecture"),
    ).not.toBeInTheDocument();
  });

  it.each(["completed", "cancelled"] as const)(
    "keeps subagent progress fresh with stable tasks and propagates %s",
    async (state) => {
      render(<App />);
      fireEvent.change(await screen.findByLabelText("向 GoodBuddy 提问"), {
        target: { value: "Check streaming child progress" },
      });
      fireEvent.click(screen.getByLabelText("发送"));
      await waitFor(() => expect(run).toHaveBeenCalledOnce());
      expect(agentListener).toBeTypeOf("function");
      const requestId = run.mock.calls[0]![0].requestId;
      const child = {
        requestId,
        type: "subagent" as const,
        childTaskId: "00000000-0000-4000-8000-000000000614",
        expertId: "00000000-0000-4000-8000-000000000714",
        expertName: "Streaming explorer",
        routingMode: "native" as const,
        runtimeCallId: "streaming-child-call",
        state: "running" as const,
        reason: "Inspect streaming updates",
      };
      act(() => agentListener!({
        requestId, type: "tool", callId: child.runtimeCallId,
        name: "Task", state: "running", summary: "Provisional child tool",
      }));
      act(() => agentListener!(child));
      const region = screen.getByLabelText("子代理状态");
      const card = within(region).getByRole("group");
      fireEvent.click(within(card).getByText(child.expertName, { selector: "strong" }));
      fireEvent(card, new Event("toggle"));
      // App selects only top-level task statuses from the task store
      // (PERF-13), so subagent tasks never reach it.
      const runningTasks = assistantTasksProbe.mock.lastCall![0] as AssistantTask[];
      expect(runningTasks).not.toContainEqual(expect.objectContaining({
        id: child.childTaskId,
      }));

      const progress = (step: number) => [{
        id: "child-progress", type: "text" as const, content: `Progress snapshot ${step}`,
      }, {
        id: "child-tool", type: "tool" as const,
        tool: { callId: "child-read", name: "read", state: "running" as const,
          summary: `Reading file ${step}` },
      }];
      for (const step of [1, 2, 3]) {
        assistantTasksProbe.mockClear();
        act(() => agentListener!({ ...child, progress: progress(step) }));
        const process = within(region).getByRole("region", { name: "执行过程" });
        expect(within(process).getByText(`Progress snapshot ${step}`)).toBeVisible();
        expect(within(process).getByText(`Reading file ${step}`, { selector: "span" })).toBeVisible();
        if (step > 1) {
          expect(within(process).queryByText(`Progress snapshot ${step - 1}`)).not.toBeInTheDocument();
          expect(within(process).queryByText(`Reading file ${step - 1}`)).not.toBeInTheDocument();
        }
        // Progress changes only the message: App may skip rendering entirely
        // (PERF-13), and any render it does make keeps the same task list.
        for (const [tasks] of assistantTasksProbe.mock.calls) {
          expect(tasks).toBe(runningTasks);
        }
      }

      act(() => agentListener!({ ...child, state, progress: progress(3), output: "Latest child result" }));
      const terminalTasks = assistantTasksProbe.mock.lastCall![0] as AssistantTask[];
      expect(terminalTasks).toBe(runningTasks);
      expect(within(card).getByText(state === "completed" ? "已完成" : "已取消", {
        selector: ".subagent-status-card__status",
      })).toBeVisible();
      expect(within(region).getByRole("region", { name: "最终结果" })).toHaveTextContent("Latest child result");
      act(() => agentListener!(state === "completed"
        ? { requestId, type: "done" }
        : { requestId, type: "error", status: "cancelled", message: "已取消" }));
      expect(screen.queryByLabelText("停止生成")).not.toBeInTheDocument();
      await waitFor(() => expect(api.conversations.saveLocal).toHaveBeenCalledWith(
        expect.arrayContaining([expect.objectContaining({
          messages: expect.arrayContaining([expect.objectContaining({
            state: state === "completed" ? "complete" : "error",
            subagents: expect.arrayContaining([expect.objectContaining({
              childTaskId: child.childTaskId, state, progress: progress(3), output: "Latest child result",
            })]),
          })]),
        })]),
      ));
      fireEvent.click(screen.getByText("运行记录"));
      expect(await screen.findAllByText("子专家")).toHaveLength(1);
      expect(screen.queryByText("Provisional child tool")).not.toBeInTheDocument();
      expect(screen.getByText("Latest child result")).toBeInTheDocument();
    },
  );

  it("records direct-model child runs without adding Assistant Tasks", async () => {
    render(<App />);
    fireEvent.change(await screen.findByLabelText("向 GoodBuddy 提问"), {
      target: { value: "修复并验证聚焦变更" },
    });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }
    const childRunId = "00000000-0000-4000-8000-000000000613";

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "subagent",
        childTaskId: childRunId,
        actor: {
          kind: "direct-model",
          label: "编程 Subagent",
        },
        routingMode: "native",
        state: "completed",
        reason: "修复并验证聚焦变更",
        output: "验证通过",
      });
    });

    const region = await screen.findByLabelText("子代理状态");
    expect(
      within(region).getByText("编程 Subagent", {
        selector: "strong",
      }),
    ).toBeInTheDocument();
    expect(within(region).getByText("直连模型")).toBeInTheDocument();
    await waitFor(() => {
      const persistedActivities = vi
        .mocked(api.conversations.saveLocal)
        .mock.calls.flatMap(([batch]) =>
          batch.flatMap((conversation) =>
            conversation.messages.flatMap((message) => message.subagents ?? []),
          ),
        );
      expect(persistedActivities).toContainEqual(
        expect.objectContaining({
          childTaskId: childRunId,
          actor: {
            kind: "direct-model",
            label: "编程 Subagent",
          },
          output: "验证通过",
        }),
      );
    });

    fireEvent.click(screen.getByLabelText("切换助手工作栏"));
    expect(
      await screen.findByText("明确创建的任务会显示在这里。"),
    ).toBeInTheDocument();
  });

  it("fails an unterminated subagent when the parent reports done", async () => {
    render(<App />);
    fireEvent.change(await screen.findByLabelText("向 GoodBuddy 提问"), {
      target: { value: "检查未完成子任务" },
    });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "subagent",
        childTaskId: "00000000-0000-4000-8000-000000000612",
        expertId: "00000000-0000-4000-8000-000000000712",
        expertName: "explorer",
        routingMode: "native",
        runtimeCallId: "call-task-2",
        state: "running",
        reason: "检查未完成路径",
      });
      agentListener?.({
        requestId: request.requestId,
        type: "done",
      });
    });

    const region = await screen.findByLabelText("子代理状态");
    expect(within(region).getByText("失败")).toBeInTheDocument();
    const subagentCard = within(region).getByRole("group");
    fireEvent.click(
      within(subagentCard).getByText("explorer", {
        selector: "strong",
      }),
    );
    fireEvent(subagentCard, new Event("toggle"));
    expect(
      within(region).getByText("父请求已结束，但子 Agent 未报告完成状态。"),
    ).toBeInTheDocument();
    await waitFor(() => {
      const persistedMessages = vi
        .mocked(api.conversations.saveLocal)
        .mock.calls.flatMap(([batch]) =>
          batch.flatMap((conversation) => conversation.messages),
        );
      expect(
        persistedMessages.some(
          (message) =>
            message.subagents?.[0]?.state === "failed" &&
            message.subagents[0].error ===
              "父请求已结束，但子 Agent 未报告完成状态。",
        ),
      ).toBe(true);
    });
  });

  it("preserves approval event details without tool authorization buttons", async () => {
    render(<App />);

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "运行工具" },
    });
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "approval",
        approvalId: crypto.randomUUID(),
        title: "Continue 请求调用 Bash",
        description: "确认工具调用",
        toolName: "Bash",
        argumentSummary: "echo safe",
        allowPermanent: true,
      });
    });

    expect(await screen.findAllByText("Continue 请求调用 Bash")).not.toHaveLength(0);
    expect(screen.getByText("echo safe")).toBeVisible();
    for (const name of ["仅此次", "此会话", "永久允许", "拒绝"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
  });

  it("keeps interactive questions in event order after a late answer response and history reload", async () => {
    const response = deferred<void>();
    vi.mocked(api.agent.respondQuestion).mockReturnValueOnce(response.promise);
    const view = render(<App />);
    fireEvent.change(await screen.findByLabelText("向 GoodBuddy 提问"), {
      target: { value: "Question order regression" },
    });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const requestId = run.mock.calls[0]![0].requestId;
    const question: Extract<AgentEvent, { type: "question" }> = {
      requestId, type: "question", questionId: "ordered-question",
      questions: [{
        header: "休息日", question: "你想怎样安排？",
        options: [{ label: "探索美食", description: "" }], multiple: false, custom: false,
      }],
    };
    act(() => {
      agentListener?.({ requestId, type: "text", delta: "Before question" });
      agentListener?.(question);
      agentListener?.(question);
    });
    expect(document.querySelectorAll(".agent-question-card")).toHaveLength(1);
    fireEvent.click(screen.getByRole("radio", { name: "探索美食" }));
    fireEvent.click(screen.getByRole("button", { name: "提交回答" }));
    await waitFor(() => expect(api.agent.respondQuestion).toHaveBeenCalledWith("ordered-question", [["探索美食"]]));
    act(() => {
      agentListener?.({
        requestId, type: "tool", callId: "after-question", name: "after_question",
        state: "completed", summary: "after_question",
      });
      agentListener?.({ requestId, type: "text", delta: "Selection received" });
      agentListener?.({ requestId, type: "done" });
    });
    await act(async () => response.resolve());
    const assertOrder = () => {
      const card = screen.getByText("问题与回答").closest(".agent-question-review")!;
      expect(card.closest(".message-blocks")).not.toBeNull();
      expect(screen.getByText("Before question").compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
      expect(card.compareDocumentPosition(screen.getByText("Selection received")) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    };
    await waitFor(assertOrder);
    let persisted: ConversationSnapshot | undefined;
    await waitFor(() => {
      const saved = vi.mocked(api.conversations.saveLocal).mock.calls
        .flatMap(([batch]) => batch)
        .filter(item => item.messages.some(message => message.answeredQuestions?.some(answer => answer.questionId === question.questionId)))
        .at(-1);
      expect(saved).toBeDefined();
      const message = saved!.messages.find(message => message.answeredQuestions?.length)!;
      expect(message.blocks?.map(block => block.type)).toEqual(["text", "question", "tool", "text"]);
      expect(message.blocks?.filter(block => block.type === "question")).toHaveLength(1);
      persisted = { ...saved!.header, messages: saved!.messages };
    });
    view.unmount();
    vi.mocked(api.conversations.list).mockResolvedValue([persisted!]);
    render(<App />);
    await waitFor(assertOrder);
  });

  it("queues concurrent task questions by ID without losing drafts on duplicates or failed replies", async () => {
    let reject!: (error: Error) => void;
    vi.mocked(api.agent.respondQuestion).mockImplementationOnce(() => new Promise<void>((_resolve, no) => { reject = no; }));
    render(<App />);
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), { target: { value: "Parallel questions" } });
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const requestId = run.mock.calls[0]![0].requestId;
    const first: Extract<AgentEvent, { type: "question" }> = {
      requestId, type: "question", questionId: "queue-first", childTaskId: "queue-child",
      questions: [{ header: "Scope", question: "First queued question?", options: [], multiple: false, custom: true }],
    };
    const second = { ...first, questionId: "queue-second", childTaskId: undefined,
      questions: [{ ...first.questions[0]!, question: "Second queued question?" }] };
    act(() => {
      agentListener?.({ requestId, type: "subagent", childTaskId: "queue-child", expertId: "expert",
        expertName: "general", routingMode: "native", state: "running", reason: "Inspect queue task" });
      agentListener?.(first);
      agentListener?.(first);
    });
    expect(screen.queryByText("还有 2 个待答问题，请依次回答。")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "其他回答" }), { target: { value: "Keep this draft" } });
    act(() => { agentListener?.(second); agentListener?.(first); });
    expect(screen.getByText("任务：Inspect queue task")).toBeInTheDocument();
    expect(screen.getByText("还有 2 个待答问题，请依次回答。")).toBeInTheDocument();
    expect(screen.queryByText("Second queued question?")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "其他回答" })).toHaveValue("Keep this draft");
    const taskCard = screen.getByText("Inspect queue task").closest("details")!;
    expect(taskCard).toHaveTextContent("等待你的回答");
    taskCard.open = true;
    fireEvent(taskCard, new Event("toggle"));
    const form = document.querySelector<HTMLFormElement>(".agent-question-card")!;
    form.scrollIntoView = vi.fn();
    fireEvent.click(await screen.findByRole("button", { name: "前往问答表单" }));
    expect(document.activeElement).toHaveClass("agent-question-card");
    expect(form.scrollIntoView).toHaveBeenCalledWith({ block: "center" });
    fireEvent.click(screen.getByRole("button", { name: "提交回答" }));
    const third = { ...second, questionId: "queue-third",
      questions: [{ ...first.questions[0]!, question: "Third queued question?" }] };
    await act(async () => { agentListener?.(third); reject(new Error("Queue reply failed")); });
    expect(screen.getByRole("alert")).toHaveTextContent("Queue reply failed");
    expect(screen.getByRole("textbox", { name: "其他回答" })).toHaveValue("Keep this draft");
    fireEvent.click(screen.getByRole("button", { name: "提交回答" }));
    await screen.findByText("Second queued question?");
    expect(api.agent.respondQuestion).toHaveBeenLastCalledWith("queue-first", [["Keep this draft"]]);
    expect(screen.getByRole("textbox", { name: "其他回答" })).toHaveValue("");
    act(() => agentListener?.(first));
    expect(screen.getByText("还有 2 个待答问题，请依次回答。")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "跳过" }));
    await screen.findByText("Third queued question?");
    expect(api.agent.respondQuestion).toHaveBeenLastCalledWith("queue-second", undefined);
    fireEvent.click(screen.getByRole("button", { name: "跳过" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "提交回答" })).not.toBeInTheDocument());
    expect(api.agent.respondQuestion).toHaveBeenLastCalledWith("queue-third", undefined);
    expect(screen.getAllByText("问题与回答")).toHaveLength(3);
    act(() => agentListener?.(first));
    expect(screen.queryByRole("button", { name: "提交回答" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "当前项目" })).not.toHaveTextContent("待处理");
  });

  it("removes remotely resolved questions without recording a skip or blocking the next question", async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), { target: { value: "Remote questions" } });
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const requestId = run.mock.calls[0]![0].requestId;
    act(() => {
      for (const id of ["first", "second"]) agentListener?.({ requestId, type: "question", questionId: id,
        questions: [{ header: "Input", question: `Remote ${id}?`, options: [], multiple: false, custom: true }] });
    });
    expect(screen.getByText("Remote first?")).toBeInTheDocument();
    act(() => agentListener?.({ requestId, type: "question-resolved", questionId: "first" }));
    expect(screen.getByText("Remote second?")).toBeInTheDocument();
    expect(screen.queryByText("问题与回答")).not.toBeInTheDocument();
    expect(api.agent.respondQuestion).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox", { name: "其他回答" }), { target: { value: "Retain draft" } });
    act(() => agentListener?.({ requestId, type: "question-resolved", questionId: "first" }));
    expect(screen.getByRole("textbox", { name: "其他回答" })).toHaveValue("Retain draft");
    act(() => agentListener?.({ requestId, type: "question-resolved", questionId: "second" }));
    expect(screen.queryByRole("button", { name: "提交回答" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "当前项目" })).not.toHaveTextContent("待处理");
  });

  it("does not save a duplicate question-resolved event after the first resolution is persisted", async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), { target: { value: "Persist question resolution" } });
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const requestId = run.mock.calls[0]![0].requestId;
    act(() => agentListener?.({ requestId, type: "question", questionId: "persisted-question",
      questions: [{ header: "Input", question: "Resolve me?", options: [], multiple: false, custom: true }] }));
    expect(screen.getByText("Resolve me?")).toBeInTheDocument();
    await act(async () => { await beforeQuitListener!(); });
    vi.mocked(api.conversations.saveLocal).mockClear();
    act(() => agentListener?.({ requestId, type: "question-resolved", questionId: "persisted-question" }));
    expect(screen.queryByText("Resolve me?")).not.toBeInTheDocument();
    await act(async () => { await beforeQuitListener!(); });
    expect(api.conversations.saveLocal).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.conversations.saveLocal).mock.calls[0]![0].flatMap(item => item.messages)).toHaveLength(1);
    vi.mocked(api.conversations.saveLocal).mockClear();
    act(() => agentListener?.({ requestId, type: "question-resolved", questionId: "persisted-question" }));
    await act(async () => { await beforeQuitListener!(); });
    expect(api.conversations.saveLocal).toHaveBeenCalledTimes(0);
  });

  it("renders, saves and reloads OpenCode answers across question rounds", async () => {
    const view = render(<App />);
    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "需要确认的任务" },
    });
    await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }

    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "question",
        questionId: "question-1",
        questions: [
          {
            header: "实现方式",
            question: "请选择实现方式",
            options: [
              {
                label: "直接修改",
                description: "立即更新现有实现",
              },
              {
                label: "先写测试",
                description: "先增加回归测试",
              },
            ],
            multiple: false,
            custom: true,
          },
        ],
      });
    });

    expect(
      await screen.findByText("OpenCode 需要补充信息"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/先写测试/u));
    fireEvent.click(screen.getByRole("button", { name: "提交回答" }));
    await waitFor(() =>
      expect(api.agent.respondQuestion).toHaveBeenCalledWith("question-1", [
        ["先写测试"],
      ]),
    );
    await waitFor(() =>
      expect(screen.queryByText("OpenCode 需要补充信息")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("请选择实现方式")).toBeInTheDocument();
    expect(screen.getByText("先写测试")).toBeInTheDocument();
    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "question",
        questionId: "question-2",
        questions: [{
          header: "补充", question: "还有补充要求吗？", options: [],
          multiple: false, custom: true,
        }],
      });
    });
    expect(screen.getByText("先写测试")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "跳过" }));
    expect(await screen.findByText("已跳过", { exact: true })).toBeInTheDocument();
    act(() => agentListener?.({ requestId: request.requestId, type: "done" }));
    await waitFor(() => expect(api.conversations.saveLocal).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({
        messages: expect.arrayContaining([expect.objectContaining({
          state: "complete",
          answeredQuestions: [
            expect.objectContaining({ questionId: "question-1", questions: [
              expect.objectContaining({ question: "请选择实现方式", answer: ["先写测试"] }),
            ] }),
            expect.objectContaining({ questionId: "question-2", skipped: true }),
          ],
        })]),
      })]),
    ));
    const saved = vi.mocked(api.conversations.saveLocal).mock.calls
      .flatMap(([batch]) => batch)
      .findLast((entry) => entry.messages.some((message) =>
        message.state === "complete" && message.answeredQuestions?.length === 2));
    if (!saved) throw new Error("Missing saved question reviews");
    view.unmount();
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      { ...saved.header, messages: saved.messages },
    ]);
    render(<App />);
    expect(await screen.findByText("先写测试")).toBeInTheDocument();
    expect(screen.getByText("请选择实现方式")).toBeInTheDocument();
    expect(screen.getByText("还有补充要求吗？")).toBeInTheDocument();
    expect(screen.getByText("已跳过", { exact: true })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "提交回答" })).not.toBeInTheDocument();
  });

  it.each(["done", "cancelled", "error", "question", "resolved", "failure"] as const)(
    "preserves question state when %s occurs during answer submission",
    async (outcome) => {
      let resolve!: () => void;
      let reject!: (error: Error) => void;
      vi.mocked(api.agent.respondQuestion).mockImplementationOnce(() => new Promise<void>((yes, no) => {
        resolve = yes;
        reject = no;
      }));
      render(<App />);
      fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
        target: { value: "确认执行范围" },
      });
      fireEvent.click(await screen.findByLabelText("发送"));
      await waitFor(() => expect(run).toHaveBeenCalledOnce());
      const request = run.mock.calls[0]![0];
      const questions = [{
        header: "范围", question: "执行哪些检查？", options: [],
        multiple: false, custom: true,
      }];
      act(() => agentListener?.({
        requestId: request.requestId, type: "question", questionId: "first", questions,
      }));
      act(() => agentListener?.({
        requestId: request.requestId, type: "question", questionId: "queued",
        questions: [{ ...questions[0]!, question: "Already queued?" }],
      }));
      fireEvent.change(screen.getByRole("textbox", { name: "其他回答" }), {
        target: { value: "保留完整自定义回答\n" + "检查".repeat(600) },
      });
      fireEvent.click(screen.getByRole("button", { name: "提交回答" }));
      await waitFor(() => expect(api.agent.respondQuestion).toHaveBeenCalled());
      await act(async () => {
        if (outcome === "failure") {
          reject(new Error("Answer delivery failed"));
        } else {
          agentListener?.(outcome === "cancelled" || outcome === "error"
            ? { requestId: request.requestId, type: "error", status: outcome === "cancelled" ? "cancelled" : "failed", message: "Terminal queue result" }
             : outcome === "done"
             ? { requestId: request.requestId, type: "done" }
             : outcome === "resolved"
             ? { requestId: request.requestId, type: "question-resolved", questionId: "first" }
            : { requestId: request.requestId, type: "question", questionId: "second",
                questions: [{ ...questions[0]!, question: "是否继续下一步？" }] });
          resolve();
        }
      });
      if (outcome === "failure") {
        expect(screen.getByRole("alert")).toHaveTextContent("Answer delivery failed");
        expect(screen.getByRole("button", { name: "提交回答" })).toBeEnabled();
        expect(screen.queryByText("问题与回答")).not.toBeInTheDocument();
      } else {
        expect(screen.getByText("问题与回答")).toBeInTheDocument();
        await waitFor(() => expect(api.conversations.saveLocal).toHaveBeenCalledWith(
          expect.arrayContaining([expect.objectContaining({
            messages: expect.arrayContaining([expect.objectContaining({
              ...(outcome === "done" ? { state: "complete", status: "任务执行完成" } : {}),
              answeredQuestions: [expect.objectContaining({ questionId: "first" })],
            })]),
          })]),
        ));
        if (outcome === "question" || outcome === "resolved") {
          expect(screen.getByText("Already queued?")).toBeInTheDocument();
          expect(screen.queryByText("是否继续下一步？")).not.toBeInTheDocument();
          expect(screen.getByRole("button", { name: "提交回答" })).toBeInTheDocument();
          if (outcome === "question") {
            fireEvent.click(screen.getByRole("button", { name: "跳过" }));
            expect(await screen.findByText("是否继续下一步？")).toBeInTheDocument();
          }
        } else {
          expect(screen.queryByRole("button", { name: "提交回答" })).not.toBeInTheDocument();
          expect(screen.queryByText("Already queued?")).not.toBeInTheDocument();
          if (outcome !== "done") expect(screen.getByRole(outcome === "cancelled" ? "status" : "alert", { name: "Terminal queue result" })).toHaveTextContent("Terminal queue result");
        }
      }
    },
  );

  it("configures a runtime without reading an existing API key", async () => {
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: '设置' }));
    expect(
      await screen.findByRole("heading", {
        name: "设置中心",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("dialog", { name: "设置中心" }),
    ).toHaveAttribute("aria-modal", "true");
    // Agent Runtime settings moved to the Application Center.
    expect(
      screen.queryByRole("tab", { name: "Agent Runtime" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "安全与数据" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "模型连接" }));

    const apiKeyInput = screen.getByLabelText("API Key");
    expect(apiKeyInput).toHaveValue("");
    fireEvent.change(apiKeyInput, {
      target: { value: "test-api-key" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存设置" }));

    await waitFor(() =>
      expect(api.settings.updateRuntime).toHaveBeenCalledWith(
        expect.objectContaining({
          apiKey: {
            action: "replace",
            value: "test-api-key",
          },
        }),
      ),
    );
    await waitFor(() => expect(apiKeyInput).toHaveValue(""));
  });

  it("opens pages for the voice assistant and tells it what is visible", async () => {
    let command!: (value: VoiceAssistantCommand) => void;
    const voiceAssistant = {
      getProject: vi.fn(async () => undefined),
      prepare: vi.fn(),
      reportScreen: vi.fn(),
      resolveCommand: vi.fn(),
      showWindow: vi.fn(),
      onCommand: vi.fn((listener: typeof command) => {
        command = listener;
        return vi.fn();
      }),
    };
    api.voiceAssistant = voiceAssistant;
    // Only shown with a service address; no conversation is started here.
    api.realtimeVoice = {
      getSettings: vi.fn(async () => ({ provider: "minicpm-o-4.5", providers: { "minicpm-o-4.5": { gatewayUrl: "ws://10.0.0.2:8765", voice: "" } }, speakReplies: true, bargeIn: true, earlyTranscription: true, turnEndSilenceMs: 1000 })),
    } as unknown as NonNullable<typeof api.realtimeVoice>;
    try {
      const { container } = render(<App />);
      await screen.findByLabelText("向 GoodBuddy 提问");
      expect(container.querySelector(".topbar__actions")).toContainElement(
        await screen.findByRole("button", { name: "语音助手" }),
      );
      expect(voiceAssistant.reportScreen).toHaveBeenLastCalledWith(expect.objectContaining({ page: "chat" }));

      act(() => command({ type: "open", id: "settings", target: { kind: "page", page: "settings" } }));
      await screen.findByRole("heading", { name: "设置中心" });
      expect(voiceAssistant.resolveCommand).toHaveBeenLastCalledWith({ id: "settings" });
      expect(voiceAssistant.reportScreen).toHaveBeenLastCalledWith({ page: "settings" });

      act(() => command({ type: "open", id: "missing", target: { kind: "conversation", conversationId: "missing" } }));
      await waitFor(() => expect(voiceAssistant.resolveCommand).toHaveBeenLastCalledWith({
        id: "missing", error: expect.any(String),
      }));

      act(() => command({ type: "open", id: "chat", target: { kind: "page", page: "chat" } }));
      await waitFor(() => expect(voiceAssistant.resolveCommand).toHaveBeenLastCalledWith({ id: "chat" }));
      expect(screen.queryByRole("heading", { name: "设置中心" })).toBeNull();
    } finally {
      delete api.voiceAssistant;
      delete api.realtimeVoice;
    }
  });

  it("opens the global assistant sidebar and switches work tabs", async () => {
    const { container } = render(<App />);

    const sidebar = screen.getByLabelText("助手工作栏");
    expect(sidebar).not.toHaveClass("assistant-sidebar--open");
    const assistantTrigger = screen.getByLabelText("切换助手工作栏");
    expect(assistantTrigger.parentElement).toBe(
      container.querySelector(".topbar__actions"),
    );
    expect(assistantTrigger.nextElementSibling).toBe(
      container.querySelector(".theme-toggle-button"),
    );
    expect(container.querySelector(".sidebar")?.parentElement).toBe(
      container.querySelector(".app-shell"),
    );
    expect(container.querySelector(".app-frame")?.parentElement).toBe(
      container.querySelector(".app-shell"),
    );
    expect(container.querySelector(".topbar")?.parentElement).toBe(
      container.querySelector(".app-frame"),
    );
    expect(assistantTrigger).toHaveClass("assistant-sidebar-toggle");
    expect(assistantTrigger).not.toHaveClass("icon-button--active");
    expect(assistantTrigger).toHaveAttribute("aria-expanded", "false");
    expect(assistantTrigger).toHaveAttribute(
      "aria-controls",
      "assistant-sidebar",
    );
    expect(
      assistantTrigger.querySelector(".lucide-panel-right-open"),
    ).toBeInTheDocument();
    expect(
      assistantTrigger.querySelector(".lucide-panel-right-close"),
    ).not.toBeInTheDocument();
    expect(container.querySelector(".topbar")).toContainElement(
      screen.getByLabelText("关闭窗口"),
    );
    expect(container.querySelector(".topbar")).toContainElement(
      container.querySelector(".conversation-title"),
    );
    expect(container.querySelector(".topbar")).toContainElement(
      assistantTrigger,
    );
    expect(screen.queryByLabelText("关闭助手工作栏")).not.toBeInTheDocument();
    fireEvent.click(assistantTrigger);
    expect(sidebar).toHaveClass("assistant-sidebar--open");
    expect(sidebar).toHaveAttribute("id", "assistant-sidebar");
    expect(sidebar).toHaveAttribute("role", "complementary");
    expect(sidebar).not.toHaveAttribute("aria-modal");
    expect(assistantTrigger).toHaveAttribute("aria-expanded", "true");
    expect(assistantTrigger).not.toHaveClass("icon-button--active");
    expect(
      assistantTrigger.querySelector(".lucide-panel-right-close"),
    ).toBeInTheDocument();
    expect(
      assistantTrigger.querySelector(".lucide-panel-right-open"),
    ).not.toBeInTheDocument();
    const main = document.querySelector("main");
    expect(main).not.toHaveAttribute("inert");
    expect(
      container.querySelector(".assistant-sidebar-backdrop"),
    ).not.toBeInTheDocument();

    expect(screen.getByRole("tab", { name: "任务中心" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(
      screen.getByText("没有活动项目。请先打开一个项目以查看和创建任务。"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "当前会话的任务" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("最近任务")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("tab", { name: "上下文" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "工作区" }));
    expect(screen.getByRole("tab", { name: "工作区" })).toHaveAttribute(
      "title",
      "浏览项目文件、Git 变更与文件内容",
    );
    expect(
      screen.queryByRole("heading", { name: "项目工作区" }),
    ).not.toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: "刷新工作区文件" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/选择文件后在当前工作区内预览/),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /^浏览器/u }));
    expect(screen.queryByText("实时浏览器")).not.toBeInTheDocument();
    expect(screen.getByLabelText("浏览器页面")).toBeInTheDocument();
    expect(screen.getByText(/Agent 打开网页后/)).toBeInTheDocument();
    const fullscreen = screen.getByRole("button", {
      name: "全屏显示浏览器",
    });
    fireEvent.click(fullscreen);
    expect(sidebar).toHaveClass("assistant-sidebar--browser-fullscreen");
    const exitFullscreen = screen.getByRole("button", {
      name: "退出浏览器全屏",
    });
    expect(exitFullscreen).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(exitFullscreen);
    expect(sidebar).not.toHaveClass("assistant-sidebar--browser-fullscreen");
    fireEvent.click(
      screen.getByRole("button", { name: "打开工作栏应用" }),
    );
    expect(screen.queryByText("成果", { selector: "strong" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "工作区" }));
    expect(await screen.findByRole("button", { name: "导入文件" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "预览" })).not.toBeInTheDocument();
    fireEvent.click(assistantTrigger);
    expect(sidebar).not.toHaveClass("assistant-sidebar--open");
    expect(assistantTrigger).toHaveAttribute("aria-expanded", "false");
    expect(
      assistantTrigger.querySelector(".lucide-panel-right-open"),
    ).toBeInTheDocument();
    expect(main).not.toHaveAttribute("inert");
    await waitFor(() => expect(assistantTrigger).toHaveFocus());
  });

  it("keeps completed chat replies in conversation without a results application", async () => {
    render(<App />);

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "普通聊天问题" },
    });
    fireEvent.click(await screen.findByLabelText("发送"));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
    const request = run.mock.calls[0]?.[0];
    if (!request) {
      throw new Error("Missing request");
    }
    act(() => {
      agentListener?.({
        requestId: request.requestId,
        type: "text",
        delta: "这是一条普通聊天回复",
      });
      agentListener?.({
        requestId: request.requestId,
        type: "done",
      });
    });
    expect(await screen.findByText("这是一条普通聊天回复")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("切换助手工作栏"));
    fireEvent.click(
      screen.getByRole("button", { name: "打开工作栏应用" }),
    );
    expect(screen.queryByText("成果", { selector: "strong" })).not.toBeInTheDocument();
    const sidebar = screen.getByLabelText("助手工作栏");
    expect(
      within(sidebar).queryByText("这是一条普通聊天回复"),
    ).not.toBeInTheDocument();
    expect(api.artifacts.importFiles).not.toHaveBeenCalled();
  });

  it("shows the browser toolbar and starts an empty session by address", async () => {
    render(<App />);

    fireEvent.click(screen.getByLabelText("切换助手工作栏"));
    fireEvent.click(screen.getByRole("tab", { name: /^浏览器/u }));
    await waitFor(() => expect(api.browser.createTab).toHaveBeenCalledOnce());
    expect(api.browser.createTab).toHaveBeenCalledWith({
      conversationId: expect.any(String),
      workbarInstanceId: "10000000-0000-4000-8000-000000000003",
    });

    const toolbar = screen.getByRole("form", {
      name: "浏览器工具栏",
    });
    const address = within(toolbar).getByRole("textbox", {
      name: "浏览器地址",
    });
    const go = within(toolbar).getByRole("button", { name: "前往" });
    expect(
      within(toolbar).getByRole("button", { name: "返回" }),
    ).toBeDisabled();
    expect(
      within(toolbar).getByRole("button", { name: "刷新" }),
    ).toBeDisabled();
    expect(
      within(toolbar).queryByRole("button", { name: "交互" }),
    ).not.toBeInTheDocument();
    expect(
      within(toolbar).queryByRole("button", { name: "关闭浏览器" }),
    ).not.toBeInTheDocument();
    expect(go).toBeDisabled();
    expect(screen.getByText(/输入地址并前往可打开页面/u)).toBeInTheDocument();

    fireEvent.change(address, {
      target: { value: "https://example.com/start" },
    });
    expect(go).toBeEnabled();
    fireEvent.click(go);
    await waitFor(() =>
      expect(api.browser.navigate).toHaveBeenLastCalledWith(
        expect.objectContaining({
          conversationId: expect.any(String),
          tabId: browserTabId,
          url: "https://example.com/start",
        }),
      ),
    );
    expect(address).toHaveValue("https://example.com/start");

    fireEvent.change(address, {
      target: { value: "example.com/enter" },
    });
    fireEvent.keyDown(address, { key: "Enter" });
    await waitFor(() =>
      expect(api.browser.navigate).toHaveBeenLastCalledWith(
        expect.objectContaining({
          conversationId: expect.any(String),
          tabId: browserTabId,
          url: "http://example.com/enter",
        }),
      ),
    );
    expect(address).toHaveValue("http://example.com/enter");

    fireEvent.change(address, {
      target: { value: "mailto:user@example.com" },
    });
    fireEvent.keyDown(address, { key: "Enter" });
    await waitFor(() =>
      expect(api.browser.navigate).toHaveBeenLastCalledWith(
        expect.objectContaining({
          conversationId: expect.any(String),
          tabId: browserTabId,
          url: "mailto:user@example.com",
        }),
      ),
    );

    fireEvent.change(address, {
      target: { value: "localhost:3000/path" },
    });
    fireEvent.keyDown(address, { key: "Enter" });
    await waitFor(() =>
      expect(api.browser.navigate).toHaveBeenLastCalledWith(
        expect.objectContaining({
          conversationId: expect.any(String),
          tabId: browserTabId,
          url: "http://localhost:3000/path",
        }),
      ),
    );
    expect(api.browser.navigate).toHaveBeenCalledTimes(4);
  });

  it("removes stopped browser state from the rendered tab", async () => {
    render(<App />);

    fireEvent.click(screen.getByLabelText("切换助手工作栏"));
    fireEvent.click(screen.getByRole("tab", { name: /^浏览器/u }));
    await waitFor(() => expect(api.browser.createTab).toHaveBeenCalledOnce());
    const createRequest = vi.mocked(api.browser.createTab!).mock.calls[0]?.[0];
    if (!createRequest) {
      throw new Error("Missing browser create request");
    }
    const address = screen.getByRole("textbox", { name: "浏览器地址" });

    act(() => {
      browserListener?.(
        createBrowserState(createRequest.conversationId, {
          url: "https://stopped.example/",
          updatedAt: Date.now(),
        }),
      );
    });
    await waitFor(() =>
      expect(address).toHaveValue("https://stopped.example/"),
    );

    act(() => {
      browserListener?.(
        createBrowserState(createRequest.conversationId, {
          status: "stopped",
          sessionActive: false,
          updatedAt: Date.now() + 1,
        }),
      );
    });

    await waitFor(() => expect(address).toHaveValue(""));
    expect(screen.getByText(/输入地址并前往可打开页面/u)).toBeInTheDocument();
  });

  it("suppresses duplicate browser actions while keeping stop loading available", async () => {
    const navigation = deferred<void>();
    vi.mocked(api.browser.navigate).mockReturnValueOnce(navigation.promise);
    render(<App />);

    fireEvent.click(screen.getByLabelText("切换助手工作栏"));
    fireEvent.click(screen.getByRole("tab", { name: /^浏览器/u }));

    const toolbar = screen.getByRole("form", {
      name: "浏览器工具栏",
    });
    const address = within(toolbar).getByRole("textbox", {
      name: "浏览器地址",
    });
    const go = within(toolbar).getByRole("button", { name: "前往" });
    fireEvent.change(address, {
      target: { value: "https://example.com/pending" },
    });
    fireEvent.click(go);
    fireEvent.click(go);
    fireEvent.keyDown(address, { key: "Enter" });

    await waitFor(() => expect(api.browser.navigate).toHaveBeenCalledOnce());
    const firstNavigationRequest =
      vi.mocked(api.browser.navigate).mock.calls[0]?.[0] as unknown as
        | { conversationId: string }
        | undefined;
    const conversationId = firstNavigationRequest?.conversationId ?? "";
    act(() => {
      browserListener?.(
        createBrowserState(conversationId, {
          status: "loading",
          isLoading: true,
          url: "https://example.com/pending",
          updatedAt: Date.now(),
        }),
      );
    });

    expect(
      within(toolbar).getByRole("button", { name: "返回" }),
    ).toBeDisabled();
    expect(address).toBeDisabled();
    expect(go).toBeDisabled();
    expect(
      within(toolbar).queryByRole("button", { name: "交互" }),
    ).not.toBeInTheDocument();
    expect(
      within(toolbar).queryByRole("button", { name: "关闭浏览器" }),
    ).not.toBeInTheDocument();
    const stopLoading = within(toolbar).getByRole("button", {
      name: "停止加载",
    });
    expect(stopLoading).toBeEnabled();
    fireEvent.click(stopLoading);
    await waitFor(() =>
      expect(api.browser.stopLoading).toHaveBeenCalledOnce(),
    );

    await act(async () => {
      navigation.resolve();
      await navigation.promise;
    });
    const back = within(toolbar).getByRole("button", { name: "返回" });
    const backNavigation = deferred<void>();
    vi.mocked(api.browser.back).mockReturnValueOnce(backNavigation.promise);
    act(() => {
      browserListener?.(
        createBrowserState(conversationId, {
          canGoBack: true,
          url: "https://example.com/pending",
          updatedAt: Date.now() + 1,
        }),
      );
    });
    expect(back).toBeEnabled();
    fireEvent.click(back);
    fireEvent.click(back);
    await waitFor(() => expect(api.browser.back).toHaveBeenCalledOnce());

    await act(async () => {
      backNavigation.resolve();
      await backNavigation.promise;
    });
  });

  it("controls the active live browser without overwriting its address draft", async () => {
    render(<App />);

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "打开示例网页" },
    });
    const send = await screen.findByLabelText("发送");
    await waitFor(() => expect(send).toBeEnabled());
    fireEvent.click(send);
    await waitFor(() => expect(run).toHaveBeenCalledOnce(), { timeout: 3000 });
    const conversationId = run.mock.calls[0]?.[0].conversationId;
    expect(conversationId).toBeTruthy();

    act(() => {
      browserListener?.(
        createBrowserState(conversationId ?? "", {
          canGoBack: false,
          url: "https://example.com/",
          updatedAt: Date.now(),
        }),
      );
    });

    expect(screen.getByLabelText("助手工作栏")).toHaveClass(
      "assistant-sidebar--open",
    );
    expect(screen.getByRole("tab", { name: /^浏览器/u })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByLabelText("浏览器页面")).toBeInTheDocument();
    const toolbar = screen.getByRole("form", {
      name: "浏览器工具栏",
    });
    const address = within(toolbar).getByRole("textbox", {
      name: "浏览器地址",
    });
    const back = within(toolbar).getByRole("button", { name: "返回" });
    await waitFor(() => expect(address).toHaveValue("https://example.com/"));
    expect(back).toBeDisabled();

    act(() => {
      browserListener?.(
        createBrowserState(conversationId ?? "", {
          tabId: otherBrowserTabId,
          url: "https://other-tab.example/",
          updatedAt: Date.now() + 1,
        }),
      );
    });
    expect(address).toHaveValue("https://example.com/");

    fireEvent.focus(address);
    fireEvent.change(address, {
      target: { value: "https://typed.example/draft" },
    });
    act(() => {
      browserListener?.(
        createBrowserState(conversationId ?? "", {
          canGoBack: true,
          url: "https://example.com/redirected",
          updatedAt: Date.now() + 1,
        }),
      );
    });
    expect(address).toHaveValue("https://typed.example/draft");
    expect(screen.getByLabelText("浏览器页面")).toBeInTheDocument();

    fireEvent.keyDown(address, { key: "Escape" });
    expect(address).toHaveValue("https://example.com/redirected");
    expect(address).not.toHaveFocus();
    expect(back).toBeEnabled();
    fireEvent.click(back);
    await waitFor(() =>
      expect(api.browser.back).toHaveBeenCalledWith({ conversationId, tabId: browserTabId }),
    );

    fireEvent.click(within(toolbar).getByRole("button", { name: "刷新" }));
    await waitFor(() =>
      expect(api.browser.reload).toHaveBeenCalledWith({ conversationId, tabId: browserTabId }),
    );
    fireEvent.change(address, {
      target: { value: "https://example.com/manual" },
    });
    fireEvent.click(within(toolbar).getByRole("button", { name: "前往" }));
    await waitFor(() =>
      expect(api.browser.navigate).toHaveBeenCalledWith(
        { conversationId, tabId: browserTabId, url: "https://example.com/manual" },
      ),
    );
    expect(address).toHaveValue("https://example.com/redirected");
    act(() => {
      browserListener?.(
        createBrowserState(conversationId ?? "", {
          canGoBack: true,
          url: "https://example.com/canonical/",
          updatedAt: Date.now() + 2,
        }),
      );
    });
    expect(address).toHaveValue("https://example.com/canonical/");
    fireEvent.focus(address);
    fireEvent.change(address, {
      target: { value: "https://example.com/canonical" },
    });
    fireEvent.click(within(toolbar).getByRole("button", { name: "前往" }));
    await waitFor(() =>
      expect(api.browser.navigate).toHaveBeenCalledWith(
        { conversationId, tabId: browserTabId, url: "https://example.com/canonical" },
      ),
    );
    expect(address).toHaveValue("https://example.com/canonical/");
    expect(screen.getByLabelText("浏览器页面")).toBeInTheDocument();

    act(() => {
      browserListener?.(
        createBrowserState(conversationId ?? "", {
          status: "loading",
          isLoading: false,
          canGoBack: true,
          url: "https://example.com/canonical/",
          updatedAt: Date.now() + 3,
        }),
      );
    });
    expect(back).toBeDisabled();
    expect(
      within(toolbar).getByRole("button", { name: "刷新" }),
    ).toBeDisabled();
    expect(address).toBeDisabled();
    expect(
      within(toolbar).queryByRole("button", { name: "交互" }),
    ).not.toBeInTheDocument();
    expect(
      within(toolbar).queryByRole("button", { name: "关闭浏览器" }),
    ).not.toBeInTheDocument();

    act(() => {
      browserListener?.(
        createBrowserState(conversationId ?? "", {
          status: "acting",
          canGoBack: true,
          url: "https://example.com/canonical/",
          updatedAt: Date.now() + 4,
        }),
      );
    });
    expect(back).toBeDisabled();
    expect(
      within(toolbar).getByRole("button", { name: "刷新" }),
    ).toBeDisabled();
    expect(address).toBeDisabled();
    expect(
      within(toolbar).getByRole("button", { name: "前往" }),
    ).toBeDisabled();
    expect(
      within(toolbar).queryByRole("button", { name: "交互" }),
    ).not.toBeInTheDocument();
    expect(
      within(toolbar).queryByRole("button", { name: "关闭浏览器" }),
    ).not.toBeInTheDocument();

    act(() => {
      browserListener?.(
        createBrowserState(conversationId ?? "", {
          status: "acting",
          isLoading: true,
          canGoBack: true,
          url: "https://example.com/canonical/",
          updatedAt: Date.now() + 5,
        }),
      );
    });
    expect(
      within(toolbar).queryByRole("button", { name: "刷新" }),
    ).not.toBeInTheDocument();
    const stopLoading = within(toolbar).getByRole("button", {
      name: "停止加载",
    });
    expect(stopLoading).toBeEnabled();
    expect(
      within(toolbar).queryByRole("button", { name: "关闭浏览器" }),
    ).not.toBeInTheDocument();
    fireEvent.click(stopLoading);
    await waitFor(() =>
      expect(api.browser.stopLoading).toHaveBeenCalledWith({ conversationId, tabId: browserTabId }),
    );

    act(() => {
      browserListener?.(
        createBrowserState(conversationId ?? "", {
          status: "interactive",
          canGoBack: true,
          url: "https://example.com/canonical/",
          updatedAt: Date.now() + 6,
        }),
      );
    });
    expect(back).toBeDisabled();
    expect(
      within(toolbar).getByRole("button", { name: "刷新" }),
    ).toBeDisabled();
    expect(address).toBeDisabled();
    expect(
      within(toolbar).queryByRole("button", { name: "交互" }),
    ).not.toBeInTheDocument();
    expect(
      within(toolbar).queryByRole("button", { name: "关闭浏览器" }),
    ).not.toBeInTheDocument();

    act(() => {
      browserListener?.(
        createBrowserState(conversationId ?? "", {
          canGoBack: true,
          url: "https://example.com/canonical/",
          updatedAt: Date.now() + 7,
        }),
      );
    });
  });

  it("opens Supervisor as a first-class workspace", async () => {
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: "监督者" }));

    expect(
      await screen.findByRole("heading", { name: "监督者" }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '监督者' }).closest('.page-shell')).toHaveClass('page-shell--supervisor');
    expect(
      await screen.findByRole("tab", { name: "工作回顾" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "新回顾" }));
    expect(
      screen.getByRole("button", { name: "回顾" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("切换助手工作栏")).toBeInTheDocument();
  });

  it("does not reload artifacts on first or warm Supervisor entry", async () => {
    render(<App />);
    await waitFor(() => {
      expect(api.artifacts.list).toHaveBeenCalled();
      expect(api.heartbeats.history).toHaveBeenCalled();
    });
    const artifactReads = vi.mocked(api.artifacts.list).mock.calls.length;
    const historyReads = vi.mocked(api.heartbeats.history).mock.calls.length;
    fireEvent.click(await screen.findByRole("button", { name: "监督者" }));
    await screen.findByRole("heading", { name: "监督者" });
    await waitFor(() => expect(api.heartbeats.history).toHaveBeenCalledTimes(historyReads + 1));
    expect(api.artifacts.list).toHaveBeenCalledTimes(artifactReads);
    const navigation = within(screen.getByRole("navigation", { name: "主导航" }));
    fireEvent.click(navigation.getByRole("button", { name: "对话" }));
    fireEvent.click(navigation.getByRole("button", { name: "监督者" }));
    await waitFor(() => expect(api.heartbeats.history).toHaveBeenCalledTimes(historyReads + 2));
    expect(api.artifacts.list).toHaveBeenCalledTimes(artifactReads);
  });

  it("counts only pending supervisor suggestions in the navigation badge", async () => {
    vi.mocked(api.supervision.suggestions).mockResolvedValue([
      { id: "00000000-0000-4000-8000-000000000901", resultId: null, heartbeatRunId: null, scope: { kind: "global" },
        kind: "open_item", title: "待处理建议", detail: "继续处理此建议。", sourceIds: [], entityId: null,
        relationId: null, taskId: null, status: "pending", createdAt: "2026-08-04T01:00:00.000Z" },
    ]);
    try {
      render(<App />);
      expect(await screen.findByLabelText("1 条待处理建议")).toBeInTheDocument();
      expect(api.supervision.suggestions).toHaveBeenCalledWith({ status: "pending", limit: 100 });
    } finally {
      cleanup();
      vi.mocked(api.supervision.suggestions).mockResolvedValue([]);
    }
  });

  it("shows retryable page-local knowledge errors without an empty-state flash", async () => {
    vi.mocked(api.knowledge.getSnapshot).mockRejectedValueOnce(
      new Error("知识数据库暂时不可用"),
    );
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: "知识库" }));
    expect(await screen.findByText("知识库加载失败")).toBeInTheDocument();
    expect(screen.getAllByText("知识数据库暂时不可用")).toHaveLength(1);
    expect(screen.queryByText("建立第一个知识库")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByText("建立第一个知识库")).toBeInTheDocument();
  });

  it("retries the knowledge library whose selection failed", async () => {
    const firstLibraryId = "11111111-1111-4111-8111-111111111111";
    const secondLibraryId = "22222222-2222-4222-8222-222222222222";
    const libraries = [
      {
        id: firstLibraryId,
        name: "产品知识",
        description: "",
        storageMode: "managed" as const,
        graphEnabled: false,
        graphStrategy: "rules" as const,
        sourceCount: 0,
        documentCount: 0,
        indexedDocumentCount: 0,
      },
      {
        id: secondLibraryId,
        name: "工程知识",
        description: "",
        storageMode: "managed" as const,
        graphEnabled: false,
        graphStrategy: "rules" as const,
        sourceCount: 0,
        documentCount: 0,
        indexedDocumentCount: 0,
      },
    ];
    const snapshot = {
      libraries,
      sources: [],
      documents: [],
      graphNodes: [],
      graphRelations: [],
      evidence: [],
    };
    vi.mocked(api.knowledge.getSnapshot)
      .mockResolvedValueOnce({
        ...snapshot,
        selectedLibraryId: firstLibraryId,
      })
      .mockRejectedValueOnce(new Error("工程知识暂时不可用"))
      .mockResolvedValueOnce({
        ...snapshot,
        selectedLibraryId: secondLibraryId,
      });
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: "知识库" }));
    fireEvent.click(
      await screen.findByRole(
        "button",
        {
          name: /^工程知识/u,
        },
        { timeout: 5_000 },
      ),
    );
    expect(await screen.findByText("知识库刷新失败")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    await waitFor(() =>
      expect(api.knowledge.getSnapshot).toHaveBeenLastCalledWith(
        secondLibraryId,
      ),
    );
    expect(
      screen.getByRole("button", {
        name: /^工程知识/u,
      }),
    ).toHaveAttribute("aria-current", "page");
  });

  it("shows retryable page-local Supervisor errors without first-time guidance", async () => {
    vi.mocked(api.supervision.overview).mockImplementation(async (request) => {
      if (request?.target) return [];
      throw new Error("监督者数据库暂时不可用");
    });
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: "监督者" }));
    expect(await screen.findByText("监督者加载失败")).toBeInTheDocument();
    vi.mocked(api.supervision.overview).mockResolvedValue([]);
    const retry = await screen.findByRole("button", { name: "重试" });
    fireEvent.click(retry);
    await waitFor(() =>
      expect(screen.queryByText("监督者加载失败")).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: "新回顾" })).toBeInTheDocument();
  });

  it('routes Supervisor review feedback through dismissible application notifications across tabs', async () => {
    let reject!: (reason: Error) => void;
    vi.mocked(api.supervision.execution).mockResolvedValue({ active: false });
    vi.mocked(api.supervision.run).mockImplementation(() => new Promise((_, fail) => { reject = fail; }));
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: '监督者' }));
    fireEvent.click(await screen.findByRole('button', { name: '新回顾' }));
    fireEvent.click(await screen.findByRole('button', { name: '回顾' }));
    const started = await screen.findByText('回顾已开始，可到活动记录查看进度。');
    expect(started.closest('.app-notification')).toHaveAttribute('role', 'status');
    fireEvent.click(within(started.closest('.app-notification') as HTMLElement).getByRole('button', { name: '关闭通知' }));
    expect(screen.queryByText('回顾已开始，可到活动记录查看进度。')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '回顾' }));
    expect(await screen.findByText('已有回顾正在处理，请到活动记录查看进度。')).toBeVisible();
    expect(api.supervision.run).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('tab', { name: '故事线图谱' }));
    await act(async () => reject(new TypeError('terminated')));
    const failed = await screen.findByText('回顾未能完成。请到活动记录查看原因，并继续已保存的进度；也可重新发起回顾。');
    expect(failed.closest('.app-notification')).toHaveAttribute('role', 'alert');
    expect(document.querySelectorAll('.app-notification')).toHaveLength(1);
    expect(document.querySelector('.supervisor-workspace__run-status')).toBeNull();
    expect(document.querySelector('.supervisor-workspace__inline-error')).toBeNull();
    expect(screen.queryByText(/TypeError|terminated/)).not.toBeInTheDocument();
    fireEvent.click(within(failed.closest('.app-notification') as HTMLElement).getByRole('button', { name: '关闭通知' }));
    fireEvent.click(screen.getByRole('tab', { name: '工作回顾' }));
    expect(document.querySelector('.app-notification')).toBeNull();
  });

  it("graph navigation opens the pinned sidebar result and reenters the keepalive heartbeat route", async () => {
    const makeResult = (id: string) => ({ id, storyLineId: `story-${id}`, sourceId: null, summary: `${id} recap`, changeDigest: '', openItems: [], scope: { kind: 'global' as const }, createdAt: '2026-09-23T00:00:00Z', timeRange: { from: '2026-09-01T00:00:00Z', to: '2026-09-23T00:00:00Z' } });
    const a = makeResult('A');
    const b = makeResult('B');
    let matched = a;
    vi.mocked(api.supervision.overview).mockImplementation(async (request) => request?.target ? [matched] : [b, a]);
    vi.mocked(api.supervision.graph).mockImplementation(async (request) => ({ storyLine: null, events: [{ id: request!.resultId!, title: `${request!.resultId} event`, description: '', occurred_at: a.createdAt }], entities: [], relations: [], sources: [], eventEntities: [], eventSources: [] }));
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: '切换助手工作栏' }));
    fireEvent.click(await screen.findByRole('tab', { name: '任务中心' }));
    fireEvent.click(await screen.findByRole('button', { name: '固定监督目标' }));
    fireEvent.click(await screen.findByRole('button', { name: '在图谱中查看' }));
    expect(await screen.findByRole('tab', { name: '故事线图谱' })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(api.supervision.graph).toHaveBeenLastCalledWith({ resultId: 'A', storyLineId: 'story-A' }));
    expect(api.supervision.graph).toHaveBeenCalledTimes(1);
    const center = screen.getByRole('region', { name: '监督者' });
    fireEvent.click(screen.getByRole('tab', { name: '工作回顾' }));
    fireEvent.click(screen.getByRole('button', { name: '知识库' }));
    matched = b;
    fireEvent.click(screen.getByRole('button', { name: '刷新监督回顾' }));
    await screen.findByText('B recap');
    fireEvent.click(screen.getByRole('button', { name: '在图谱中查看' }));
    await waitFor(() => expect(api.supervision.graph).toHaveBeenLastCalledWith({ resultId: 'B', storyLineId: 'story-B' }));
    expect(screen.getByRole('region', { name: '监督者' })).toBe(center);
    expect(screen.getByRole('tab', { name: '故事线图谱' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: '取消固定监督目标' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: '工作回顾' }));
    fireEvent.click(screen.getByRole('button', { name: '在图谱中查看' }));
    await waitFor(() => expect(api.supervision.graph).toHaveBeenCalledTimes(3));
    expect(screen.getByRole('tab', { name: '故事线图谱' })).toHaveFocus();
  });

  it("keeps heartbeat plans independent of the active project", async () => {
    const secondProject = {
      ...project,
      id: "00000000-0000-4000-8000-000000000102",
      name: "第二项目",
      rootPath: "C:\\Second",
      executionSpace: {
        kind: "local" as const,
        rootPath: "C:\\Second",
      },
    };
    vi.mocked(api.projects.list).mockResolvedValueOnce([
      project,
      secondProject,
    ]);
    vi.mocked(api.heartbeats.list).mockResolvedValue([
      {
        id: "00000000-0000-4000-8000-000000000701",
        scope: { kind: "projects", projectIds: [projectId] },
        name: "旧项目心跳",
        timezone: "Asia/Shanghai",
        recurrence: { type: "daily", localTime: "09:00" },
        enabled: false,
        lookbackHours: 24,
        retentionDays: 30,
        nextRunAt: "2026-08-05T01:00:00.000Z",
        createdAt: "2026-08-01T00:00:00.000Z",
        updatedAt: "2026-08-01T00:00:00.000Z",
      },
    ]);
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: "监督者" }));
    fireEvent.click(await screen.findByRole("tab", { name: "智能心跳" }));
    expect(await screen.findAllByText("旧项目心跳")).not.toHaveLength(0);
    selectProjectOption(secondProject.name);
    fireEvent.click(screen.getByRole("button", { name: "监督者" }));

    expect(await screen.findAllByText("旧项目心跳")).not.toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: '编辑 旧项目心跳' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.closest('.app-shell')).toBeNull();
    expect(document.querySelector('.app-shell')).toHaveProperty('inert', true);
    fireEvent.change(within(dialog).getByLabelText('计划名称'), { target: { value: 'Updated paused plan' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '保存心跳计划' }));
    await waitFor(() => expect(api.heartbeats.update).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000701', expect.objectContaining({
      name: 'Updated paused plan', enabled: false, scope: { kind: 'projects', projectIds: [projectId] }
    })));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.querySelector('.app-shell')).toHaveProperty('inert', false);
  });

  it("automatically snapshots the conversation project on new activity", async () => {
    render(<App />);
    const projectLabel = await screen.findByLabelText("项目：默认项目");
    expect(projectLabel).toHaveClass("scope-badge");
    expect(projectLabel).toHaveTextContent(/^默认项目$/);
    expect(projectLabel.querySelector("svg")).toBeNull();

    fireEvent.change(screen.getByLabelText("向 GoodBuddy 提问"), {
      target: { value: "记录项目范围" },
    });
    fireEvent.click(screen.getByLabelText("发送"));
    await waitFor(() =>
      expect(
        savedActivity
          .find(
            (record) =>
              record.kind === "request" && record.title === "记录项目范围",
          )?.scope,
      ).toEqual({
        kind: "project",
        projectId,
        projectName: project.name,
      }),
    );
  });

  it("migrates legacy activity", async () => {
    localStorage.setItem(
      ACTIVITY_STORAGE_KEY,
      JSON.stringify([
        {
          id: "legacy-activity",
          conversationId: "legacy-conversation",
          requestId: "legacy-request",
          scope: { kind: "global" },
          kind: "tool",
          title: "旧版工具记录",
          detail: "x".repeat(4_000),
          status: "completed",
          createdAt: 1,
        },
      ]),
    );

    render(<App />);
    expect(await screen.findByLabelText("项目：默认项目")).toHaveClass("scope-badge");

    await waitFor(() => {
      expect(savedActivity).toEqual([
        expect.objectContaining({
          id: "legacy-activity",
          detail: "x".repeat(4_000),
        }),
      ]);
      expect(api.activityHistory.update).toHaveBeenCalledWith({
        changes: [],
        legacyHistoryMayBeIncomplete: true,
      });
      expect(localStorage.getItem(ACTIVITY_STORAGE_KEY)).toBeNull();
    });
    // The legacy migration no longer writes the whole list.
    expect(api.activityHistory.replace).not.toHaveBeenCalled();
  });

  it("keeps at most one page of activity after startup and trims when the page is left", async () => {
    savedActivity = Array.from({ length: 1_200 }, (_, index) => ({
      id: `stored-${index}`,
      conversationId: `stored-conversation-${index % 7}`,
      requestId: `stored-request-${index}`,
      scope: { kind: "global" as const },
      kind: index % 3 === 0 ? ("request" as const) : ("tool" as const),
      title: `存量记录 ${index}`,
      detail: "detail",
      status: index % 5 === 0 ? ("failed" as const) : ("completed" as const),
      createdAt: 1_200 - index,
    }));
    render(<App />);
    // Startup: Main reconciles, then one page of at most 200 records.
    await waitFor(() => expect(api.activityHistory.page).toHaveBeenCalledWith({ limit: 200 }));
    expect(api.activityHistory.get).not.toHaveBeenCalled();
    expect(api.activityHistory.reconcile).toHaveBeenCalledOnce();
    expect(vi.mocked(api.activityHistory.reconcile).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(api.activityHistory.page).mock.invocationCallOrder[0]!);
    expect(api.activityHistory.page).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "运行记录" }));
    // The page loads a full visible batch (500, as before paging) and counts the whole history.
    expect(await screen.findByRole("button", { name: "全部 1,200" })).toBeInTheDocument();
    expect(api.activityHistory.page).toHaveBeenLastCalledWith({ limit: 500 });
    const records = (): number =>
      [...document.querySelectorAll(".activity-group small")]
        .reduce((total, element) => total + Number(/\d[\d,]*/u.exec(element.textContent ?? "")![0]!.replace(",", "")), 0);
    await waitFor(() => expect(records()).toBe(500));
    expect(screen.getByRole("button", { name: "继续显示（剩余 700 条）" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "清空记录" }));
    expect(screen.getByText("永久清空 1,200 条活动记录？此操作不可撤销。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "确认清空 1,200 条活动记录" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "取消" }));

    fireEvent.click(screen.getByRole("button", { name: "继续显示（剩余 700 条）" }));
    await waitFor(() => expect(records()).toBe(1_000));
    await waitFor(() => expect(api.activityHistory.page).toHaveBeenLastCalledWith({ before: expect.any(Number), limit: 500 }));

    // Leaving the page keeps one visible batch; coming back shows the same first rows.
    fireEvent.click(screen.getByRole("button", { name: "对话" }));
    fireEvent.click(screen.getByRole("button", { name: "运行记录" }));
    expect(await screen.findByRole("button", { name: "全部 1,200" })).toBeInTheDocument();
    expect(records()).toBe(500);
    // Rendering and querying 1,000 real activity rows is slower on shared CI runners.
  }, 60_000);

  it("marks the current primary navigation page and hides decorative icons", async () => {
    render(<App />);

    const navigation = screen.getByRole("navigation", {
      name: "主导航",
    });
    const chat = within(navigation).getByRole("button", { name: "对话" });
    const knowledge = await within(navigation).findByRole("button", {
      name: "知识库",
    });

    expect(chat).toHaveAttribute("aria-current", "page");
    expect(knowledge).not.toHaveAttribute("aria-current");
    for (const button of within(navigation).getAllByRole("button")) {
      expect(button.querySelector("svg")).toHaveAttribute(
        "aria-hidden",
        "true",
      );
    }

    fireEvent.click(knowledge);
    expect(knowledge).toHaveAttribute("aria-current", "page");
    expect(chat).not.toHaveAttribute("aria-current");
  });

  it("collapses the primary sidebar into an inert narrow-window overlay", async () => {
    const originalWidth = window.innerWidth;
    const { container } = render(<App />);
    const sidebar = container.querySelector<HTMLElement>(".sidebar");
    const workspace = container.querySelector<HTMLElement>(".workspace");
    expect(sidebar).not.toBeNull();
    expect(workspace).not.toBeNull();
    if (!sidebar || !workspace) {
      return;
    }

    try {
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: 680,
      });
      window.dispatchEvent(new Event("resize"));

      await waitFor(() => expect(sidebar).toHaveClass("sidebar--closed"));
      expect(sidebar).toHaveAttribute("aria-hidden", "true");
      expect(sidebar).toHaveAttribute("inert");

      const toggle = screen.getByRole("button", { name: "切换侧栏" });
      fireEvent.click(toggle);
      expect(sidebar).not.toHaveClass("sidebar--closed");
      expect(sidebar).toHaveAttribute("aria-hidden", "false");
      expect(sidebar).toHaveAttribute("aria-modal", "true");
      expect(sidebar).not.toHaveAttribute("inert");
      expect(workspace).toHaveAttribute("aria-hidden", "true");
      expect(workspace).toHaveAttribute("inert");
      await waitFor(() =>
        expect(
          within(sidebar).getByRole("button", { name: "对话" }),
        ).toHaveFocus(),
      );

      fireEvent.click(within(sidebar).getByRole("button", { name: "知识库" }));
      await waitFor(() => expect(toggle).toHaveFocus());
      expect(sidebar).toHaveClass("sidebar--closed");
      expect(workspace).not.toHaveAttribute("aria-hidden");
      expect(workspace).not.toHaveAttribute("inert");
    } finally {
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: originalWidth,
      });
    }
  });

  it("resizes and remembers the docked primary sidebar width", () => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 1200,
    });
    const { container, unmount } = render(<App />);

    try {
      const sidebar = container.querySelector<HTMLElement>(".sidebar");
      const separator = screen.getByRole("separator", {
        name: "调整主侧栏宽度",
      });
      const setPointerCapture = vi.fn();
      const releasePointerCapture = vi.fn();
      Object.defineProperties(separator, {
        setPointerCapture: { value: setPointerCapture },
        hasPointerCapture: { value: () => true },
        releasePointerCapture: { value: releasePointerCapture },
      });

      expect(sidebar?.style.getPropertyValue("--primary-sidebar-width")).toBe(
        "278px",
      );
      expect(separator).toHaveAttribute("aria-valuemin", "220");
      expect(separator).toHaveAttribute("aria-valuemax", "420");

      fireEvent.pointerDown(separator, {
        button: 0,
        clientX: 320,
        pointerId: 17,
      });
      fireEvent.pointerMove(separator, {
        clientX: 400,
        pointerId: 17,
      });

      expect(setPointerCapture).toHaveBeenCalledWith(17);
      expect(sidebar).toHaveClass("sidebar--resizing");
      expect(sidebar?.style.getPropertyValue("--primary-sidebar-width")).toBe(
        "400px",
      );

      fireEvent.pointerUp(separator, { pointerId: 17 });
      expect(releasePointerCapture).toHaveBeenCalledWith(17);
      expect(sidebar).not.toHaveClass("sidebar--resizing");
      expect(localStorage.getItem("goodbuddy.primary-sidebar-width.v1")).toBe(
        "400",
      );

      fireEvent.keyDown(separator, { key: "Home" });
      expect(sidebar?.style.getPropertyValue("--primary-sidebar-width")).toBe(
        "220px",
      );

      fireEvent.keyDown(separator, { key: "ArrowRight" });
      expect(sidebar?.style.getPropertyValue("--primary-sidebar-width")).toBe(
        "236px",
      );

      fireEvent.keyDown(separator, { key: "End" });
      expect(sidebar?.style.getPropertyValue("--primary-sidebar-width")).toBe(
        "420px",
      );
      expect(separator).toHaveAttribute("aria-valuenow", "420");

      unmount();
      const persistedRender = render(<App />);
      expect(
        persistedRender.container
          .querySelector<HTMLElement>(".sidebar")
          ?.style.getPropertyValue("--primary-sidebar-width"),
      ).toBe("420px");
    } finally {
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: originalWidth,
      });
    }
  });

  it("docks the assistant workbar without obscuring a narrow workspace", async () => {
    const originalWidth = window.innerWidth;
    const { container } = render(<App />);

    try {
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: 680,
      });
      window.dispatchEvent(new Event("resize"));

      await waitFor(() =>
        expect(container.querySelector(".sidebar")).toHaveClass(
          "sidebar--closed",
        ),
      );
      fireEvent.click(screen.getByLabelText("切换助手工作栏"));

      const workbar = screen.getByRole("complementary", {
        name: "助手工作栏",
      });
      expect(workbar).toHaveClass("assistant-sidebar--open");
      expect(workbar.parentElement).toHaveClass("app-content");
      expect(
        workbar.parentElement?.querySelector("main.workspace"),
      ).toBeInTheDocument();
      expect(workbar).not.toHaveAttribute("aria-modal");
      expect(container.querySelector("main")).not.toHaveAttribute("inert");
      expect(
        container.querySelector(".assistant-sidebar-backdrop"),
      ).not.toBeInTheDocument();
    } finally {
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: originalWidth,
      });
    }
  });

  it("opens Magic Notes as a global first-class workspace", async () => {
    api.updates = {
      getSettings: vi.fn(async () => ({
        checkUpdatesOnStartup: false,
        desktopNotificationsEnabled: true,
        transparentFrostedEffectEnabled: false,
        chatMinimapEnabled: true,
        updateSource: "github" as const,
        modelDownloadSource: "modelscope" as const,
        localToolEnvironment: defaultLocalToolEnvironmentSettings,
       applicationNavigation: defaultTestApplicationNavigation, localInferenceEnabled: true, deviceSharingEnabled: false,
       heartbeatEnabled: true,
        conversationHtmlRenderingEnabled: true,
        remoteProjectsEnabled: false,
        magicNotesEnabled: true,
        magicNotesShowIncompleteTodoCount: true,
        magicNoteCommentMode: "immediate" as const,
        magicNoteCommentFormat: "combined" as const,
        magicNoteCanvasPageCount: 1,
      })),
      updateSettings: vi.fn(async () => ({
        checkUpdatesOnStartup: false,
        desktopNotificationsEnabled: true,
        transparentFrostedEffectEnabled: false,
        chatMinimapEnabled: true,
        updateSource: "github" as const,
        modelDownloadSource: "modelscope" as const,
        localToolEnvironment: defaultLocalToolEnvironmentSettings,
       applicationNavigation: defaultTestApplicationNavigation, localInferenceEnabled: true, deviceSharingEnabled: false,
       heartbeatEnabled: true,
        conversationHtmlRenderingEnabled: true,
        remoteProjectsEnabled: false,
        magicNotesEnabled: true,
        magicNotesShowIncompleteTodoCount: true,
        magicNoteCommentMode: "immediate" as const,
        magicNoteCommentFormat: "combined" as const,
        magicNoteCanvasPageCount: 1,
      })),
      check: vi.fn(),
      openReleasePage: vi.fn(async () => {}),
      onResult: vi.fn(() => () => {}),
      onSettingsChanged: vi.fn(() => () => {}),
    };
    try {
      render(<App />);
      await screen.findByLabelText("项目：默认项目");
      const magicNotesEntry = await screen.findByRole("button", {
        name: "魔法笔记",
      });

      fireEvent.click(magicNotesEntry);

      expect(
        await screen.findByRole(
          "heading",
          { name: "魔法笔记" },
          { timeout: 3000 },
        ),
      ).toBeInTheDocument();
      expect(screen.queryByLabelText("全局")).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "新建笔记" }),
      ).toBeInTheDocument();
      await waitFor(() => expect(api.magicNotes.list).toHaveBeenCalled());
      expect(screen.queryByLabelText("切换助手工作栏")).toBeInTheDocument();
    } finally {
      delete api.updates;
    }
  });

  it("shows and refreshes the incomplete Magic Notes todo count", async () => {
    vi.mocked(api.magicNotes.getTodoStatus).mockResolvedValueOnce({
      incompleteCount: 4,
    });
    api.updates = {
      getSettings: vi.fn(async () => ({
        checkUpdatesOnStartup: false,
        desktopNotificationsEnabled: true,
        transparentFrostedEffectEnabled: false,
        chatMinimapEnabled: true,
        updateSource: "github" as const,
        modelDownloadSource: "modelscope" as const,
        localToolEnvironment: defaultLocalToolEnvironmentSettings,
       applicationNavigation: defaultTestApplicationNavigation, localInferenceEnabled: true, deviceSharingEnabled: false,
       heartbeatEnabled: true,
        conversationHtmlRenderingEnabled: true,
        remoteProjectsEnabled: false,
        magicNotesEnabled: true,
        magicNotesShowIncompleteTodoCount: true,
        magicNoteCommentMode: "immediate" as const,
        magicNoteCommentFormat: "combined" as const,
        magicNoteCanvasPageCount: 1,
      })),
      updateSettings: vi.fn(),
      check: vi.fn(),
      openReleasePage: vi.fn(async () => {}),
      onResult: vi.fn(() => () => {}),
      onSettingsChanged: vi.fn(() => () => {}),
    };
    try {
      render(<App />);

      expect(await screen.findByLabelText("4 个未完成待办")).toHaveTextContent(
        "4",
      );

      vi.mocked(api.magicNotes.getTodoStatus).mockResolvedValueOnce({
        incompleteCount: 0,
      });
      await act(async () => {
        magicTodoStatusChangedListener?.();
      });
      await waitFor(() =>
        expect(
          screen.queryByLabelText("4 个未完成待办"),
        ).not.toBeInTheDocument(),
      );

      vi.mocked(api.magicNotes.getTodoStatus).mockResolvedValueOnce({
        incompleteCount: 125,
      });
      await act(async () => {
        magicTodoStatusChangedListener?.();
      });
      expect(
        await screen.findByLabelText("125 个未完成待办"),
      ).toHaveTextContent("99+");
    } finally {
      delete api.updates;
    }
  });

  it("hides the todo count when its Magic Notes setting is off", async () => {
    vi.mocked(api.magicNotes.getTodoStatus).mockResolvedValue({
      incompleteCount: 4,
    });
    api.updates = {
      getSettings: vi.fn(async () => ({
        checkUpdatesOnStartup: false,
        desktopNotificationsEnabled: true,
        transparentFrostedEffectEnabled: false,
        chatMinimapEnabled: true,
        updateSource: "github" as const,
        modelDownloadSource: "modelscope" as const,
        localToolEnvironment: defaultLocalToolEnvironmentSettings,
       applicationNavigation: defaultTestApplicationNavigation, localInferenceEnabled: true, deviceSharingEnabled: false,
       heartbeatEnabled: true,
        conversationHtmlRenderingEnabled: true,
        remoteProjectsEnabled: false,
        magicNotesEnabled: true,
        magicNotesShowIncompleteTodoCount: false,
        magicNoteCommentMode: "immediate" as const,
        magicNoteCommentFormat: "combined" as const,
        magicNoteCanvasPageCount: 1,
      })),
      updateSettings: vi.fn(),
      check: vi.fn(),
      openReleasePage: vi.fn(async () => {}),
      onResult: vi.fn(() => () => {}),
      onSettingsChanged: vi.fn(() => () => {}),
    };
    try {
      render(<App />);

      expect(
        await screen.findByRole("button", { name: "魔法笔记" }),
      ).toBeInTheDocument();
      expect(screen.queryByLabelText("4 个未完成待办")).not.toBeInTheDocument();
      expect(api.magicNotes.getTodoStatus).not.toHaveBeenCalled();
    } finally {
      delete api.updates;
    }
  });

  it("hides Magic Notes when the platform feature is disabled", async () => {
    api.updates = {
      getSettings: vi.fn(async () => ({
        checkUpdatesOnStartup: false,
        desktopNotificationsEnabled: true,
        transparentFrostedEffectEnabled: false,
        chatMinimapEnabled: true,
        updateSource: "github" as const,
        modelDownloadSource: "modelscope" as const,
        localToolEnvironment: defaultLocalToolEnvironmentSettings,
       applicationNavigation: defaultTestApplicationNavigation, localInferenceEnabled: true, deviceSharingEnabled: false,
       heartbeatEnabled: true,
        conversationHtmlRenderingEnabled: true,
        remoteProjectsEnabled: false,
        magicNotesEnabled: false,
        magicNotesShowIncompleteTodoCount: true,
        magicNoteCommentMode: "immediate" as const,
        magicNoteCommentFormat: "combined" as const,
        magicNoteCanvasPageCount: 1,
      })),
      updateSettings: vi.fn(async () => ({
        checkUpdatesOnStartup: false,
        desktopNotificationsEnabled: true,
        transparentFrostedEffectEnabled: false,
        chatMinimapEnabled: true,
        updateSource: "github" as const,
        modelDownloadSource: "modelscope" as const,
        localToolEnvironment: defaultLocalToolEnvironmentSettings,
       applicationNavigation: defaultTestApplicationNavigation, localInferenceEnabled: true, deviceSharingEnabled: false,
       heartbeatEnabled: true,
        conversationHtmlRenderingEnabled: true,
        remoteProjectsEnabled: false,
        magicNotesEnabled: false,
        magicNotesShowIncompleteTodoCount: true,
        magicNoteCommentMode: "immediate" as const,
        magicNoteCommentFormat: "combined" as const,
        magicNoteCanvasPageCount: 1,
      })),
      check: vi.fn(),
      openReleasePage: vi.fn(async () => {}),
      onResult: vi.fn(() => () => {}),
      onSettingsChanged: vi.fn(() => () => {}),
    };
    try {
      render(<App />);
      await waitFor(() =>
        expect(
          screen.queryByRole("button", { name: "魔法笔记" }),
        ).not.toBeInTheDocument(),
      );
    } finally {
      delete api.updates;
    }
  });

  it("hides Magic Notes by default without an explicit setting", () => {
    render(<App />);

    expect(
      screen.queryByRole("button", { name: "魔法笔记" }),
    ).not.toBeInTheDocument();
  });

  it("renders Agent HTML by default and applies the platform switch immediately", async () => {
    const conversationId = "00000000-0000-4000-8000-000000000471";
    vi.mocked(api.conversations.list).mockResolvedValueOnce([
      {
        id: conversationId,
        projectId,
        title: "HTML 预览会话",
        updatedAt: 1_775_000_000_000,
        messages: [
          {
            id: "00000000-0000-4000-8000-000000000472",
            role: "assistant",
            content: `\`\`\`html
<main><h1>Rendered dashboard</h1></main>
\`\`\``,
            createdAt: 1_775_000_000_000,
            state: "complete",
          },
        ],
      },
    ]);
    let applicationSettings: ApplicationSettings = {
      checkUpdatesOnStartup: false,
      desktopNotificationsEnabled: true,
      transparentFrostedEffectEnabled: false,
      chatMinimapEnabled: true,
      updateSource: "github",
      modelDownloadSource: "modelscope",
      localToolEnvironment: defaultLocalToolEnvironmentSettings,
       applicationNavigation: defaultTestApplicationNavigation, localInferenceEnabled: true, deviceSharingEnabled: false,
       heartbeatEnabled: true,
      conversationHtmlRenderingEnabled: true,
      remoteProjectsEnabled: false,
      magicNotesEnabled: false,
      magicNotesShowIncompleteTodoCount: true,
      magicNoteCommentMode: "immediate",
      magicNoteCommentFormat: "combined",
      magicNoteCanvasPageCount: 1,
    };
    const updateSettings = vi.fn<
      NonNullable<DesktopApi["updates"]>["updateSettings"]
    >(async (input) => {
      applicationSettings = { ...applicationSettings, ...input };
      return { ...applicationSettings };
    });
    api.updates = {
      getSettings: vi.fn(async () => ({ ...applicationSettings })),
      updateSettings,
      check: vi.fn(),
      openReleasePage: vi.fn(async () => {}),
      onResult: vi.fn(() => () => {}),
      onSettingsChanged: vi.fn(() => () => {}),
    };

    render(<App />);

    expect(
      await screen.findByTitle("Agent 回复 HTML 预览"),
    ).toHaveAttribute("sandbox", "allow-scripts allow-forms");

    fireEvent.click(await screen.findByRole("button", { name: /^设置$/u }));
    fireEvent.click(await screen.findByRole("tab", { name: "平台功能" }));
    const toggle = await screen.findByRole("switch", {
      name: "在会话中渲染 HTML",
    });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);

    await waitFor(() =>
      expect(updateSettings).toHaveBeenCalledWith({
        conversationHtmlRenderingEnabled: false,
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByTitle("Agent 回复 HTML 预览"),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByText(/Rendered dashboard/u)).toBeInTheDocument();
  });

  it("omits global notes settings while retaining application center settings without navigating the workspace", async () => {
    let applicationSettings: ApplicationSettings = {
      checkUpdatesOnStartup: false,
      desktopNotificationsEnabled: true,
      transparentFrostedEffectEnabled: false,
      chatMinimapEnabled: true,
      updateSource: "github",
      modelDownloadSource: "modelscope",
      localToolEnvironment: defaultLocalToolEnvironmentSettings,
       applicationNavigation: defaultTestApplicationNavigation, localInferenceEnabled: true, deviceSharingEnabled: false,
       heartbeatEnabled: true,
      conversationHtmlRenderingEnabled: true,
      remoteProjectsEnabled: false,
      magicNotesEnabled: false,
      magicNotesShowIncompleteTodoCount: true,
      magicNoteCommentMode: "immediate",
      magicNoteCommentFormat: "combined",
      magicNoteCanvasPageCount: 1,
    };
    api.updates = {
      getSettings: vi.fn(async () => ({ ...applicationSettings })),
      updateSettings: vi.fn(async (input) => {
        applicationSettings = {
          ...applicationSettings,
          ...input,
        };
        return { ...applicationSettings };
      }),
      check: vi.fn(),
      openReleasePage: vi.fn(async () => {}),
      onResult: vi.fn(() => () => {}),
      onSettingsChanged: vi.fn(() => () => {}),
    };
    try {
      const { container } = render(<App />);
      fireEvent.click(
        await screen.findByRole("button", {
          name: /^设置$/u,
        }),
      );
      await screen.findByRole("heading", { name: "设置中心" });
      fireEvent.click(screen.getByRole("tab", { name: "平台功能" }));
      await screen.findByLabelText("默认工作区目录");
      expect(screen.queryByRole("tab", { name: "魔法笔记" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "应用设置" })).not.toBeInTheDocument();
      expect(api.updates.updateSettings).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "关闭设置" }));
      fireEvent.click(screen.getByRole("button", { name: "商店" }));
      fireEvent.click(screen.getByRole("menuitem", { name: "管理应用与工具" }));
      fireEvent.click(screen.getByRole("button", { name: "魔法笔记 应用设置" }));
      const toggle = await screen.findByRole("switch", {
        name: "启用应用",
      });
      await waitFor(() => expect(toggle).toBeEnabled());

      fireEvent.click(toggle);
      await waitFor(() => expect(toggle).toBeChecked());
      expect(
        screen.getByRole("heading", { name: "魔法笔记" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "魔法笔记" }),
      ).toBeInTheDocument();
      expect(
        container.querySelector(".magic-notes-page"),
      ).not.toBeInTheDocument();

      fireEvent.click(toggle);
      await waitFor(() => expect(toggle).not.toBeChecked());
      expect(
        screen.getByRole("heading", { name: "魔法笔记" }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "魔法笔记" }),
      ).not.toBeInTheDocument();
    } finally {
      delete api.updates;
    }
  });

  it('keeps the fixed sidebar and launcher order and toggles pins from the cards', async () => {
    const updates = api.updates!
    await updates.updateSettings({ magicNotesEnabled: true, heartbeatEnabled: true })
    render(<App />)
    await screen.findByRole('button', { name: '魔法笔记' })
    const nav = () => within(screen.getByRole('navigation', { name: '主导航' })).getAllByRole('button').map(button => button.textContent)
    expect(nav()).toEqual(['对话', '魔法笔记', '知识库', '监督者', '主机管理', '运行记录'])
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '管理应用与工具' }))
    const dialog = screen.getByRole('dialog', { name: '商店' })
    expect(within(dialog).queryByRole('button', { name: /上移|下移/u })).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('switch', { name: '本机推理监控常驻左侧菜单' })).not.toBeInTheDocument()
    const pin = within(dialog).getByRole('switch', { name: '主机管理常驻左侧菜单' })
    await waitFor(() => expect(pin).toBeEnabled())
    expect(pin).toBeChecked()
    fireEvent.click(pin)
    await waitFor(() => {
      expect(pin).not.toBeChecked()
      expect(pin).toBeEnabled()
    })
    fireEvent.click(pin)
    await waitFor(() => expect(within(dialog).getByRole('switch', { name: '主机管理常驻左侧菜单' })).toBeChecked())
    fireEvent.click(within(dialog).getByRole('switch', { name: '知识库常驻左侧菜单' }))
    await waitFor(() => expect(within(dialog).getByRole('switch', { name: '知识库常驻左侧菜单' })).not.toBeChecked())
    fireEvent.click(screen.getByRole('button', { name: '关闭商店' }))
    expect(nav()).toEqual(['对话', '魔法笔记', '监督者', '主机管理', '运行记录'])
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    expect(screen.getAllByRole('menuitem').map(item => item.getAttribute('aria-label') ?? item.textContent))
      .toEqual(['魔法笔记', '知识库', '监督者', '主机管理', '本机推理监控', '管理应用与工具', '应用设置'])
  })

  it('opens every app setting from the gear beside Manage Apps, and Manage Apps still opens the cards', async () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: '应用设置' }))
    const tabs = await screen.findByRole('tablist', { name: '应用' })
    expect(within(tabs).getAllByRole('tab')[0]).toHaveAttribute('aria-selected', 'true')
    expect(within(tabs).getByRole('tab', { name: 'OpenCode' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '关闭商店' }))

    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: '管理应用与工具' }))
    expect(await screen.findByRole('tablist', { name: '商店分类' })).toBeInTheDocument()
    expect(screen.queryByRole('tablist', { name: '应用' })).not.toBeInTheDocument()
  })

  it('leaves device sharing on an external settings event and keeps it closed when re-enabled', async () => {
    const updates = api.updates!
    await updates.updateSettings({ deviceSharingEnabled: true })
    let changed!: Parameters<typeof updates.onSettingsChanged>[0]
    vi.mocked(updates.onSettingsChanged).mockImplementation(listener => { changed = listener; return vi.fn() })
    render(<App />)
    await screen.findByRole('button', { name: '监督者' })
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: '设备共享' }))
      // This scenario tests settings events, not lazy-module compilation time.
      // Await the real route import so Suspense and its initial reads settle.
      await import('./DeviceSharingPage')
    })
    await screen.findByRole('button', { name: '注册本机' })
    await act(async () => changed(await updates.updateSettings({ deviceSharingEnabled: false })))
    expect(screen.queryByRole('heading', { name: '设备共享' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '对话' })).toHaveAttribute('aria-current', 'page')
    await act(async () => changed(await updates.updateSettings({ deviceSharingEnabled: true })))
    expect(screen.queryByRole('heading', { name: '设备共享' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    expect(screen.getByRole('menuitem', { name: '设备共享' })).toBeInTheDocument()
  })

  it('enables device sharing from Application Center and leaves its page when disabled', async () => {
    render(<App />)
    await screen.findByRole('button', { name: '监督者' })
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    expect(screen.queryByRole('menuitem', { name: '设备共享' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: '管理应用与工具' }))
    const row = screen.getByText('设备共享', { exact: true }).closest('article')!
    expect(within(row).getByRole('button', { name: '打开设备共享' })).toBeDisabled()
    const enable = within(row).getByRole('switch', { name: '启用设备共享' })
    await waitFor(() => expect(enable).toBeEnabled())
    expect(enable).not.toBeChecked()
    fireEvent.click(enable)
    await waitFor(() => expect(enable).toBeChecked())
    expect(api.updates!.updateSettings).toHaveBeenCalledWith({ deviceSharingEnabled: true })
    fireEvent.click(screen.getByRole('button', { name: '关闭商店' }))
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '设备共享' }))
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '设备共享' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '注册本机' })).toBeEnabled()
    })
    expect(screen.queryByRole('dialog', { name: '商店' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '管理应用与工具' }))
    expect(screen.getByRole('tab', { name: '本地' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(screen.getByRole('button', { name: '设备共享 应用设置' }))
    const disable = screen.getByRole('switch', { name: '启用应用' })
    await waitFor(() => expect(disable).toBeEnabled())
    fireEvent.click(disable)
    await waitFor(() => expect(disable).not.toBeChecked())
    fireEvent.click(screen.getByRole('button', { name: '关闭商店' }))
    expect(screen.queryByRole('heading', { name: '设备共享' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '注册本机' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    expect(screen.queryByRole('menuitem', { name: '设备共享' })).not.toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    expect(await screen.findByRole('dialog', { name: '设置中心' })).toBeInTheDocument()
  })

  it('refreshes externally changed app settings before editing and filters sidebar pins in the fixed order', async () => {
    const updates = api.updates!
    const original = await updates.getSettings()
    render(<App />)
    await screen.findByRole('button', { name: '监督者' })
    const external = {
      ...original,
      applicationNavigation: {
        ...original.applicationNavigation,
        order: ['local-inference', 'heartbeat', 'magic-notes', 'knowledge'] as const,
        pinned: { ...original.applicationNavigation.pinned, 'local-inference': true, 'remote-hosts': true },
      },
    }
    vi.mocked(updates.getSettings).mockResolvedValue({ ...external, applicationNavigation: { ...external.applicationNavigation, order: [...external.applicationNavigation.order] } })
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '管理应用与工具' }))
    fireEvent.click(screen.getByRole('button', { name: '主机管理 应用设置' }))
    const pin = screen.getByRole('switch', { name: '常驻左侧菜单' })
    expect(pin).toBeDisabled()
    await waitFor(() => expect(pin).not.toBeDisabled())
    // The saved order is ignored: pinned apps follow applicationDisplayOrder.
    const nav = screen.getByRole('navigation', { name: '主导航' })
    expect(within(nav).getAllByRole('button').map(button => button.textContent)).toEqual([
      '对话', '知识库', '监督者', '主机管理', '运行记录',
    ])
    fireEvent.click(pin)
    await waitFor(() => expect(updates.updateSettings).toHaveBeenCalledWith({
      applicationNavigation: {
        order: ['local-inference', 'heartbeat', 'magic-notes', 'knowledge'],
        pinned: { ...original.applicationNavigation.pinned, 'local-inference': true, 'remote-hosts': false },
      },
    }))
  })

  it.each(['read', 'mutation'] as const)('keeps a settings event authoritative over a stale %s reply', async (operation) => {
    const updates = api.updates!
     await updates.updateSettings({ applicationNavigation: { ...defaultTestApplicationNavigation, pinned: { ...defaultTestApplicationNavigation.pinned, 'remote-hosts': true } } })
    const original = await updates.getSettings()
    let changed!: Parameters<typeof updates.onSettingsChanged>[0]
    vi.mocked(updates.onSettingsChanged).mockImplementation(listener => {
      changed = listener
      return vi.fn()
    })
    render(<App />)
    await screen.findByRole('button', { name: '监督者' })
    const reply = deferred<ApplicationSettings>()
    if (operation === 'read') vi.mocked(updates.getSettings).mockReturnValueOnce(reply.promise)
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '管理应用与工具' }))
    fireEvent.click(screen.getByRole('button', { name: '主机管理 应用设置' }))
    const pin = screen.getByRole('switch', { name: '常驻左侧菜单' })
    if (operation === 'mutation') {
      await waitFor(() => expect(pin).not.toBeDisabled())
      vi.mocked(updates.updateSettings).mockReturnValueOnce(reply.promise)
      fireEvent.click(pin)
    }
    const external: ApplicationSettings = {
      ...original,
      applicationNavigation: {
        order: ['local-inference', 'heartbeat', 'magic-notes', 'knowledge'],
        pinned: { ...original.applicationNavigation.pinned, 'remote-hosts': false },
      },
    }
    await act(async () => changed(external))
    expect(pin).not.toBeChecked()
    await act(async () => reply.resolve(original))
    await waitFor(() => expect(pin).not.toBeDisabled())
    expect(pin).not.toBeChecked()
    expect(within(screen.getByRole('navigation', { name: '主导航' })).queryByRole('button', { name: '主机管理' })).not.toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('button', { name: '监督者' })).toBeInTheDocument()
    fireEvent.click(pin)
    expect(updates.updateSettings).toHaveBeenLastCalledWith({
      applicationNavigation: { ...external.applicationNavigation, pinned: { ...external.applicationNavigation.pinned, 'remote-hosts': true } },
    })
  })

  it('captures all conversation history, freezes the source, and preserves the preview across hidden workbar and new conversations', async () => {
    await api.updates!.updateSettings({ magicNotesEnabled: true })
    const messages = Array.from({ length: 502 }, (_, index) => ({ id: crypto.randomUUID(), role: index % 2 ? 'assistant' as const : 'user' as const, content: `Capture history ${index}`, createdAt: 1_775_000_000_000 + index, state: 'complete' as const }))
    const conversation = { id: crypto.randomUUID(), projectId, title: 'Captured discussion'.repeat(10), updatedAt: 1_775_000_000_502, messages }
    vi.mocked(api.conversations.list).mockResolvedValueOnce([conversation])
    render(<App />)
    await screen.findByText('Capture history 501')
    expect(screen.queryByText('Capture history 0')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '会话操作' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: `更多会话操作 ${conversation.title}` }))
    const copy = screen.getByRole('menuitem', { name: '复制完整会话' })
    expect(copy.nextElementSibling).toHaveTextContent('保存完整会话到笔记')
    fireEvent.click(screen.getByRole('menuitem', { name: '保存完整会话到笔记' }))
    const preview = await screen.findByLabelText('待加入内容')
    expect(preview).toHaveValue(messages.map(message => `## ${message.role === 'user' ? '用户' : '助手'}\n\n${message.content}`).join('\n\n'))
    expect(screen.getAllByRole('tab', { name: '笔记' })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: '快速笔记' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '打开工作栏应用' }))
    fireEvent.click(screen.getByRole('button', { name: /^笔记搜索/ }))
    expect(screen.getAllByRole('tab', { name: '笔记' })).toHaveLength(1)
    fireEvent.change(preview, { target: { value: 'Frozen edited capture' } })
    fireEvent.click(screen.getByRole('button', { name: /收起工作栏|助手工作栏/ }))
    fireEvent.click(screen.getByRole('button', { name: '切换助手工作栏' }))
    expect(await screen.findByLabelText('待加入内容')).toHaveValue('Frozen edited capture')
    fireEvent.click(screen.getByRole('button', { name: /新建对话/ }))
    expect(await screen.findByLabelText('待加入内容')).toHaveValue('Frozen edited capture')
    fireEvent.click(screen.getByRole('button', { name: '新建笔记' }))
    expect(screen.getByLabelText('笔记标题')).toHaveValue(conversation.title)
    fireEvent.click(within(screen.getByRole('region', { name: '快速笔记' })).getByRole('button', { name: '加入笔记' }))
    await waitFor(() => expect(api.magicNotes.create).toHaveBeenCalledWith(expect.objectContaining({ source: expect.objectContaining({ kind: 'conversation', conversationId: conversation.id, messageIds: messages.map(message => message.id) }), content: { version: 1, ops: [{ insert: 'Frozen edited capture\n' }] } })))
  }, 15_000)

  it('captures a different sidebar conversation and restores focus to its action trigger on cancel', async () => {
    await api.updates!.updateSettings({ magicNotesEnabled: true })
    const conversations = ['Active discussion', 'Other discussion'].map((title, index) => ({
      id: crypto.randomUUID(), projectId, title, updatedAt: 20 - index,
      messages: [{ id: crypto.randomUUID(), role: 'assistant' as const, content: `${title} text`, createdAt: 1, state: 'complete' as const }],
    }))
    vi.mocked(api.conversations.list).mockResolvedValueOnce(conversations)
    render(<App />)
    await screen.findByText('Active discussion text')
    const trigger = screen.getByRole('button', { name: '更多会话操作 Other discussion' })
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: '保存完整会话到笔记' }))
    expect(await screen.findByLabelText('待加入内容')).toHaveValue('## 助手\n\nOther discussion text')
    expect(screen.getByText('Active discussion text')).toBeVisible()
    await act(async () => {
      fireEvent.keyDown(screen.getByLabelText('待加入内容'), { key: 'Escape' })
    })
    await waitFor(() => {
      expect(screen.queryByLabelText('待加入内容')).not.toBeInTheDocument()
      expect(trigger).toHaveFocus()
    })
  })

  it('adds an assistant reply to an explicitly selected note and opens the returned entry in the full workspace', async () => {
    await api.updates!.updateSettings({ magicNotesEnabled: true, magicNoteCommentMode: 'after-save-manual' })
    const message = { id: crypto.randomUUID(), role: 'assistant' as const, content: 'Reusable **answer**', createdAt: 1, state: 'complete' as const }
    const conversation = { id: crypto.randomUUID(), projectId, title: 'Source answer discussion', updatedAt: 2, messages: [message] }
    vi.mocked(api.conversations.list).mockResolvedValueOnce([conversation])
    const noteId = crypto.randomUUID()
    const oldEntry = { id: crypto.randomUUID(), noteId, content: { version: 1 as const, ops: [{ insert: 'Keep existing entry\n' }] }, plainText: 'Keep existing entry', comments: [], revision: 1, createdAt: '2026-09-26T00:00:00Z', updatedAt: '2026-09-26T00:00:00Z' }
    const note = { id: noteId, title: 'Collected answers', preview: oldEntry.plainText, entryCount: 1, pinned: false, tags: [], revision: 1, createdAt: oldEntry.createdAt, updatedAt: oldEntry.updatedAt, entries: [oldEntry] }
    const createdEntryId = crypto.randomUUID()
    const saved = { ...note, entryCount: 2, entries: [oldEntry, { ...oldEntry, id: createdEntryId, content: { version: 1 as const, ops: [{ insert: `${message.content}\n` }] }, plainText: message.content }], createdEntryId }
    vi.mocked(api.magicNotes.search).mockResolvedValue([note])
    vi.mocked(api.magicNotes.get).mockResolvedValue(note)
    vi.mocked(api.magicNotes.createEntry).mockImplementationOnce(async () => {
      vi.mocked(api.magicNotes.get).mockResolvedValue(saved)
      vi.mocked(api.magicNotes.list).mockResolvedValue({ notes: [saved], tags: [] })
      return saved
    })
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '加入笔记' }))
    const panel = within(await screen.findByRole('region', { name: '快速笔记' }))
    expect(panel.getByLabelText('待加入内容')).toHaveValue(message.content)
    expect(panel.getByRole('button', { name: '加入笔记' })).toBeDisabled()
    fireEvent.click(await panel.findByRole('button', { name: /Collected answers/ }))
    await act(async () => {
      fireEvent.click(panel.getByRole('button', { name: '加入笔记' }))
      await import('./MagicNoteContent')
    })
    await waitFor(() => expect(api.magicNotes.createEntry).toHaveBeenCalledWith({ noteId, content: { version: 1, ops: [{ insert: `${message.content}\n` }] }, source: expect.objectContaining({ kind: 'message', conversationId: conversation.id, messageIds: [message.id] }) }))
    expect(await panel.findByText('Keep existing entry')).toBeVisible()
    const added = await waitFor(() => {
      const element = document.getElementById(`compact-note-entry-${createdEntryId}`)
      expect(element).not.toBeNull()
      return element!
    })
    const originalScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView')
    const scrollIntoView = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView })
    const animationFrame = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(callback => {
      callback(0)
      return 0
    })
    try {
      fireEvent.click(within(added).getByRole('button', { name: '在完整工作区打开' }))
      await waitFor(() => {
        expect(document.getElementById(`magic-note-entry-${createdEntryId}`)).toBeVisible()
        expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center' })
      })
    } finally {
      animationFrame.mockRestore()
      if (originalScroll) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScroll)
      else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
    }
    expect(api.magicNotes.analyze).not.toHaveBeenCalled()
  })

  it('does not capture partial history when loading the full conversation fails', async () => {
    await api.updates!.updateSettings({ magicNotesEnabled: true })
    const id = crypto.randomUUID()
    vi.mocked(api.conversations.listSummaries).mockResolvedValue([
      { id: crypto.randomUUID(), projectId, title: 'Opened discussion', updatedAt: 2, messages: [{ id: crypto.randomUUID(), role: 'assistant', state: 'complete', content: 'Opened discussion text', createdAt: 1 }] },
      { id, projectId, title: 'Unavailable history', updatedAt: 1, messages: [], messageSummary: { count: 10, firstRole: 'user' } }
    ])
    vi.mocked(api.conversations.get).mockRejectedValue(new Error('History read failed'))
    render(<App />)
    await screen.findByText('Opened discussion text')
    fireEvent.click(screen.getByText('Unavailable history'))
    await screen.findByText('History read failed')
    fireEvent.click(screen.getByRole('button', { name: '更多会话操作 Unavailable history' }))
    expect(screen.getByRole('menuitem', { name: '保存完整会话到笔记' })).toBeEnabled()
    fireEvent.click(screen.getByRole('menuitem', { name: '保存完整会话到笔记' }))
    await waitFor(() => expect(api.conversations.get).toHaveBeenCalledTimes(2))
    expect(screen.queryByLabelText('待加入内容')).not.toBeInTheDocument()
    expect(api.magicNotes.create).not.toHaveBeenCalled()
    expect(api.magicNotes.createEntry).not.toHaveBeenCalled()
  })

  it('opens note sources in folded history and distinguishes a deleted message from a deleted conversation', async () => {
    await api.updates!.updateSettings({ magicNotesEnabled: true })
    const messages = Array.from({ length: 102 }, (_, index) => ({ id: crypto.randomUUID(), role: index % 2 ? 'assistant' as const : 'user' as const, content: `Source history ${index}`, createdAt: 1_775_000_000_000 + index, state: 'complete' as const }))
    const conversation = { id: crypto.randomUUID(), projectId, title: 'Source discussion', updatedAt: 1_775_000_000_502, messages }
    vi.mocked(api.conversations.list).mockResolvedValueOnce([conversation])
    const noteId = crypto.randomUUID()
    const note = { id: noteId, title: 'Source note', preview: '', entryCount: 1, pinned: false, tags: [], revision: 1, createdAt: '2026-09-26T00:00:00Z', updatedAt: '2026-09-26T00:00:00Z', entries: [{ id: crypto.randomUUID(), noteId, content: { version: 1 as const, ops: [{ insert: 'Saved text\n' }] }, plainText: 'Saved text', comments: [], revision: 1, createdAt: '2026-09-26T00:00:00Z', updatedAt: '2026-09-26T00:00:00Z', source: { kind: 'message' as const, conversationId: conversation.id, messageIds: [messages[1]!.id], capturedAt: '2026-09-26T00:00:00Z', conversationTitle: conversation.title } }] }
    vi.mocked(api.magicNotes.search).mockResolvedValue([note])
    vi.mocked(api.magicNotes.get).mockResolvedValue(note)
    render(<App />)
    await screen.findByText('Source history 101')
    expect(screen.queryByText('Source history 1')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '切换助手工作栏' }))
    fireEvent.click(screen.getByRole('button', { name: '打开工作栏应用' }))
    fireEvent.click(screen.getByRole('button', { name: /^笔记搜索/ }))
    const notesPanel = within(await screen.findByRole('region', { name: '快速笔记' }))
    fireEvent.click(await notesPanel.findByRole('button', { name: /Source note/ }))
    fireEvent.click(await notesPanel.findByRole('button', { name: '查看来源消息' }))
    await waitFor(() => {
      expect(screen.getByText('Source history 1')).toBeVisible()
      expect(document.activeElement).toHaveTextContent('Source history 1')
      expect(notesPanel.getByRole('button', { name: '查看来源消息' })).toBeEnabled()
    })
    vi.mocked(api.conversations.get).mockResolvedValue({ ...conversation, messages: [] })
    fireEvent.click(notesPanel.getByRole('button', { name: '查看来源消息' }))
    expect(await screen.findByText('原消息已不存在')).toBeVisible()
    await waitFor(() => expect(notesPanel.getByRole('button', { name: '返回原会话' })).toBeEnabled())
    vi.mocked(api.conversations.get).mockRejectedValue({ ok: false, code: 'conversation-not-found' })
    fireEvent.click(notesPanel.getByRole('button', { name: '返回原会话' }))
    await waitFor(() => {
      expect(notesPanel.getByRole('button', { name: '原会话已不存在' })).toBeDisabled()
      expect(notesPanel.getByText('Saved text')).toBeVisible()
    })
  }, 15_000)

  it('guards disabling Magic Notes with an unsaved quick draft before saving application settings', async () => {
    await api.updates!.updateSettings({ magicNotesEnabled: true })
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '切换助手工作栏' }))
    fireEvent.click(screen.getByRole('button', { name: '打开工作栏应用' }))
    fireEvent.click(screen.getByRole('button', { name: /^笔记搜索/ }))
    fireEvent.click(await screen.findByRole('button', { name: '新建笔记' }))
    fireEvent.change(screen.getByLabelText('笔记标题'), { target: { value: 'Unsaved quick note' } })
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '管理应用与工具' }))
    const center = await screen.findByRole('dialog', { name: '商店' })
    fireEvent.click(within(center).getByRole('button', { name: /魔法笔记.*设置|设置.*魔法笔记/ }))
    const enabled = await screen.findByRole('switch', { name: /启用/ })
    const calls = vi.mocked(api.updates!.updateSettings).mock.calls.length
    fireEvent.click(enabled)
    const guard = await screen.findByRole('dialog', { name: /放弃/ })
    expect(vi.mocked(api.updates!.updateSettings).mock.calls).toHaveLength(calls)
    fireEvent.click(within(guard).getByRole('button', { name: '继续编辑' }))
    expect(vi.mocked(api.updates!.updateSettings).mock.calls).toHaveLength(calls)
  })

  it('keeps Magic Notes free of a generic application settings shortcut', async () => {
    await api.updates!.updateSettings({ magicNotesEnabled: true })
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '魔法笔记' }))
    await waitFor(() => expect(document.querySelector('.magic-notes-page')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: '应用设置' })).not.toBeInTheDocument()
  })

  it.each(['sidebar', 'project', 'enter project', 'new conversation'] as const)('opens chat without discarding Magic Notes from %s', async (entry) => {
    await api.updates!.updateSettings({ magicNotesEnabled: true })
    const note = {
      id: '00000000-0000-4000-8000-000000000602', title: 'Focus note', preview: '',
      entryCount: 0, pinned: false, tags: [], revision: 1, createdAt: '2026-08-01T00:00:00.000Z',
      updatedAt: '2026-08-01T00:00:00.000Z', entries: [],
    }
    vi.mocked(api.magicNotes.list).mockResolvedValue({ notes: [note], tags: [] })
    vi.mocked(api.magicNotes.get).mockResolvedValue(note)
    const targetProject = { ...project, id: '00000000-0000-4000-8000-000000000607', name: 'Guarded workspace' }
    vi.mocked(api.projects.list).mockResolvedValueOnce([project, targetProject])
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '魔法笔记' }))
    fireEvent.click(await screen.findByRole('button', { name: /Focus note.*条记录/ }))
    const title = await screen.findByLabelText('笔记标题')
    fireEvent.change(title, { target: { value: 'Unsaved focus title' } })
    if (entry === 'sidebar') fireEvent.click(screen.getByRole('button', { name: /新建对话/ }))
    else {
      fireEvent.click(screen.getByRole('button', { name: '当前项目' }))
      const target = screen.getByRole('menuitemradio', { name: /Guarded workspace/ })
      if (entry === 'project') fireEvent.click(target)
      else {
        fireEvent.pointerOver(target, { pointerType: 'mouse' })
        fireEvent.click(screen.getByRole('button', { name: entry === 'enter project' ? '进入项目 Guarded workspace' : '新建会话' }))
      }
    }
    await waitFor(() => {
      const composer = screen.getByRole('textbox', { name: '向 GoodBuddy 提问' })
      expect(composer).toBeVisible()
      if (entry !== 'project' && entry !== 'enter project') expect(composer).toHaveFocus()
      expect(screen.getByRole('button', { name: '对话' })).toHaveAttribute('aria-current', 'page')
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      expect(title).not.toBeVisible()
      if (entry !== 'sidebar') expect(screen.getByRole('button', { name: '当前项目' })).toHaveTextContent(targetProject.name)
    })
    fireEvent.click(screen.getByRole('button', { name: '魔法笔记' }))
    expect(await screen.findByDisplayValue('Unsaved focus title')).toBeVisible()
  })

  it.each(['title', 'text'])('retains notes through real App navigation without confirmation (%s)', async (draft) => {
    await api.updates!.updateSettings({ magicNotesEnabled: true })
    const note = {
      id: '00000000-0000-4000-8000-000000000601', title: 'Navigation note', preview: '',
      entryCount: 0, pinned: false, tags: [], revision: 1, createdAt: '2026-08-01T00:00:00.000Z',
      updatedAt: '2026-08-01T00:00:00.000Z', entries: [],
    }
    vi.mocked(api.magicNotes.list).mockResolvedValue({ notes: [note], tags: [] })
    vi.mocked(api.magicNotes.get).mockResolvedValue(note)
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '魔法笔记' }))
    fireEvent.click(await screen.findByRole('button', { name: /Navigation note.*条记录/ }))
    const title = await screen.findByLabelText('笔记标题')
    if (draft === 'title') fireEvent.change(title, { target: { value: 'Unsaved navigation title' } })
    else {
      const { default: Quill } = await import('quill')
      await waitFor(() => expect(document.querySelector('.magic-note-composer .ql-container')).not.toBeNull())
      act(() => (Quill.find(document.querySelector('.magic-note-composer .ql-container')!) as InstanceType<typeof Quill>).setText('Unsaved body', 'user'))
    }
    for (const name of ['知识库', '监督者', '运行记录', '对话']) {
      fireEvent.click(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('button', { name }))
      await waitFor(() => expect(title).not.toBeVisible())
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      fireEvent.click(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('button', { name: '魔法笔记' }))
      await waitFor(() => expect(screen.getByLabelText('笔记标题')).toBeVisible())
      if (draft === 'title') expect(title).toHaveValue('Unsaved navigation title')
      else expect(document.querySelector('.magic-note-composer .ql-editor')).toHaveTextContent('Unsaved body')
    }
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    await screen.findByRole('button', { name: '关闭设置' })
    fireEvent.click(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('button', { name: '知识库' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '关闭设置' })).not.toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('button', { name: '魔法笔记' }))
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '知识库' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('知识工作区')).toBeVisible()
    for (const name of ['监督者', '运行记录', '对话', '魔法笔记']) {
      fireEvent.click(within(screen.getByRole('navigation', { name: '主导航' })).getByRole('button', { name }))
      await act(async () => {})
    }
    if (draft === 'title') expect(await screen.findByDisplayValue('Unsaved navigation title')).toBeVisible()
    else await waitFor(() => expect(document.querySelector('.magic-note-composer .ql-editor')).toHaveTextContent('Unsaved body'))
    expect(api.magicNotes.update).not.toHaveBeenCalled()
  }, 15_000)

  it('keeps Knowledge available and Supervisor disabled when application settings cannot be loaded', async () => {
    vi.mocked(api.updates!.getSettings).mockRejectedValue(new Error('unavailable'))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: '知识库' }))
    expect(await screen.findByLabelText('知识工作区')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '应用设置' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '监督者' })).not.toBeInTheDocument()
    expect(api.heartbeats.update).not.toHaveBeenCalled()
  })

  it.each(['menu', 'center'])('opens local inference from %s as a modal preserving the workspace', async (entry) => {
    render(<App />)
    await waitFor(() => expect(api.updates!.getSettings).toHaveBeenCalled())
    const nav = screen.getByRole('button', { name: '商店' })
    expect(within(screen.getByRole('navigation', { name: '主导航' })).getAllByRole('button').map(button => button.textContent)).toEqual(['对话', '知识库', '监督者', '主机管理', '运行记录'])
    fireEvent.click(screen.getByRole('button', { name: '知识库' }))
    const workspace = await screen.findByLabelText('知识工作区')
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    if (entry === 'menu') fireEvent.click(screen.getByRole('menuitem', { name: '本机推理监控' }))
    else {
      fireEvent.click(screen.getByRole('menuitem', { name: '管理应用与工具' }))
      const item = screen.getByRole('button', { name: '本机推理监控 应用设置' }).closest('article')!
      fireEvent.click(within(item).getByRole('button', { name: '打开本机推理监控' }))
    }
    const dialog = screen.getByRole('dialog', { name: '本机推理监控' })
    expect(workspace).toBeInTheDocument()
    expect(workspace.closest('.app-shell')).toHaveProperty('inert', true)
    expect(nav).not.toHaveAttribute('aria-current', 'page')
    expect(dialog.closest('main')).toBeNull()
    const close = within(dialog).getByRole('button', { name: '关闭本机推理监控' })
    expect(close).toHaveFocus()
    fireEvent.click(close)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByLabelText('知识工作区')).toBe(workspace)
    expect(workspace.closest('.app-shell')).toHaveProperty('inert', false)
    expect(nav).toHaveFocus()
  })

  it('never shows local inference in the left navigation, even with a saved pin', async () => {
    await api.updates!.updateSettings({ applicationNavigation: { ...defaultTestApplicationNavigation, pinned: { ...defaultTestApplicationNavigation.pinned, 'local-inference': true } } })
    render(<App />)
    await screen.findByRole('button', { name: '监督者' })
    expect(within(screen.getByRole('navigation', { name: '主导航' })).queryByRole('button', { name: '本机推理监控' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    expect(screen.getByRole('menuitem', { name: '本机推理监控' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: '管理应用与工具' }))
    fireEvent.click(screen.getByRole('button', { name: '本机推理监控 应用设置' }))
    await waitFor(() => expect(screen.getByRole('switch', { name: '启用应用' })).not.toBeDisabled())
    expect(screen.queryByRole('switch', { name: '常驻左侧菜单' })).not.toBeInTheDocument()
  })

  it('saves Supervisor timeouts and concurrency through application settings and restores them on reopen', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '监督者' }))
    fireEvent.click(await screen.findByRole('tab', { name: '设置' }))
    const organize = await screen.findByLabelText('监督者整理超时（秒）')
    await waitFor(() => expect(organize).toBeEnabled())
    expect(organize).toHaveValue(240)
    expect(screen.queryByLabelText('心跳报告超时（秒）')).not.toBeInTheDocument()
    fireEvent.change(organize, { target: { value: '30' } })
    expect(screen.getByLabelText('监督模型并发数')).toHaveValue(1)
    fireEvent.change(screen.getByLabelText('监督模型并发数'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: '保存模型设置' }))
    await waitFor(() => expect(api.updates!.updateSettings).toHaveBeenLastCalledWith({ supervisorOrganizeTimeoutSeconds: 30, supervisorModelConcurrency: 2 }))
    await waitFor(() => expect(screen.getByRole('button', { name: '保存模型设置' })).toBeDisabled())
    fireEvent.click(screen.getByRole('tab', { name: '工作回顾' }))
    fireEvent.click(screen.getByRole('tab', { name: '设置' }))
    expect(screen.getByLabelText('监督者整理超时（秒）')).toHaveValue(30)
    expect(screen.getByLabelText('监督模型并发数')).toHaveValue(2)
    fireEvent.click(screen.getByRole('tab', { name: '回顾整理' }))
    fireEvent.change(screen.getByLabelText(/每次读取来源条数/), { target: { value: '17' } })
    fireEvent.change(screen.getByLabelText(/每批消息数/), { target: { value: '30' } })
    fireEvent.click(screen.getByRole('button', { name: '保存回顾算法' }))
    await waitFor(() => expect(api.updates!.updateSettings).toHaveBeenLastCalledWith({
      supervisionReview: { pageSize: 17, batchCharacters: 8000, batchMessages: 30, executionSeconds: 300, responseKiB: 1024, crossProject: false, storyThreadEvents: 20, experienceMinEvents: 5, stalledDays: 14 }
    }))
    await waitFor(() => expect(screen.getByRole('button', { name: '保存回顾算法' })).toBeDisabled())
    fireEvent.click(screen.getByRole('tab', { name: '工作回顾' }))
    fireEvent.click(screen.getByRole('tab', { name: '设置' }))
    fireEvent.click(screen.getByRole('tab', { name: '回顾整理' }))
    expect(screen.getByLabelText(/每次读取来源条数/)).toHaveValue(17)
  })

  it('hides the Supervisor sidebar entry without deleting automatic wake-up plans', async () => {
    const plan = {
      id: 'supervisor-plan-1',
      scope: { kind: 'projects' as const, projectIds: [projectId] },
      name: '每日回顾',
      timezone: 'Asia/Shanghai',
      recurrence: { type: 'daily' as const, localTime: '09:00' },
      enabled: true,
      lookbackHours: 24,
      retentionDays: 30,
      nextRunAt: '2026-08-05T01:00:00.000Z',
      createdAt: '2026-08-01T00:00:00.000Z',
      updatedAt: '2026-08-01T00:00:00.000Z',
    }
    vi.mocked(api.heartbeats.list).mockResolvedValue([plan])
    render(<App />)

    expect(await screen.findByRole('button', { name: '监督者' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '管理应用与工具' }))
    fireEvent.click(screen.getByRole('button', { name: '监督者 应用设置' }))
    const enable = screen.getByRole('switch', { name: '启用应用' })
    await waitFor(() => expect(enable).toBeEnabled())
    expect(enable).toBeChecked()
    fireEvent.click(enable)

    await waitFor(() =>
      expect(api.updates!.updateSettings).toHaveBeenLastCalledWith({
        heartbeatEnabled: false,
      }),
    )
    fireEvent.click(screen.getByRole('button', { name: '关闭商店' }))
    expect(
      within(screen.getByRole('navigation', { name: '主导航' })).queryByRole(
        'button',
        { name: '监督者' },
      ),
    ).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    expect(screen.queryByRole('menuitem', { name: '监督者' })).not.toBeInTheDocument()
    expect(api.heartbeats.remove).not.toHaveBeenCalled()
    expect(await api.heartbeats.list()).toEqual([plan])
  })

  it('opens an unpinned app and recovers a disabled current page without remounting it', async () => {
     await api.updates!.updateSettings({ applicationNavigation: { ...defaultTestApplicationNavigation, pinned: { ...defaultTestApplicationNavigation.pinned, 'remote-hosts': true } } })
    let changed!: Parameters<NonNullable<typeof api.updates>['onSettingsChanged']>[0]
    vi.mocked(api.updates!.onSettingsChanged).mockImplementation(listener => {
      changed = listener
      return vi.fn()
    })
    render(<App />)
    const hostsNav = await screen.findByRole('button', { name: '主机管理' })
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '管理应用与工具' }))
    fireEvent.click(screen.getByRole('button', { name: '主机管理 应用设置' }))
    const pin = screen.getByRole('switch', { name: '常驻左侧菜单' })
    await waitFor(() => expect(pin).not.toBeDisabled())
    fireEvent.click(pin)
    await waitFor(() => expect(hostsNav).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: '关闭商店' }))
    const trigger = screen.getByRole('button', { name: '商店', expanded: false })
    expect(trigger).toHaveFocus()
    expect(within(screen.getByRole('button', { name: '设置' })).getByText('设置')).toBeVisible()
    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: '本机推理监控' }))
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    const workspace = await screen.findByRole('region', { name: '本机推理服务' })
    expect(within(screen.getByRole('navigation', { name: '主导航' })).queryByRole('button', { name: '本机推理监控' })).not.toBeInTheDocument()
    await act(async () => changed(await api.updates!.updateSettings({ localInferenceEnabled: false })))
    expect(screen.getByText('应用已关闭')).toBeInTheDocument()
    expect(workspace).toBeInTheDocument()
    expect(workspace.closest('.local-inference-workspace')).toHaveAttribute('hidden')
    expect(screen.queryByRole('button', { name: '应用设置' })).not.toBeInTheDocument()
    await act(async () => changed(await api.updates!.updateSettings({ localInferenceEnabled: true })))
    expect(screen.getByRole('region', { name: '本机推理服务' })).toBe(workspace)
    expect(workspace.closest('.local-inference-workspace')).not.toHaveAttribute('hidden')
    expect((await api.updates!.getSettings()).applicationNavigation.pinned['remote-hosts']).toBe(false)
    await act(async () => changed(await api.updates!.updateSettings({ localInferenceEnabled: false })))
    fireEvent.click(screen.getByRole('button', { name: '关闭本机推理监控' }))
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '管理应用与工具' }))
    fireEvent.click(screen.getByRole('button', { name: '本机推理监控 应用设置' }))
    await waitFor(() => expect(screen.getByRole('switch', { name: '启用应用' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('switch', { name: '启用应用' }))
    await waitFor(() => expect(screen.getByRole('switch', { name: '启用应用' })).toBeChecked())
    fireEvent.click(screen.getByRole('button', { name: '关闭商店' }))
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '本机推理监控' }))
    expect(await screen.findByRole('region', { name: '本机推理服务' })).toBeVisible()
  })

  it('keeps confirmed application preferences and locks edits until an unknown save is read back', async () => {
    render(<App />)
    await screen.findByRole('button', { name: '知识库' })
    fireEvent.click(screen.getByRole('button', { name: '商店' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '管理应用与工具' }))
    const updates = api.updates!
    fireEvent.click(screen.getByRole('button', { name: '主机管理 应用设置' }))
    await waitFor(() => expect(screen.getByRole('switch', { name: '常驻左侧菜单' })).not.toBeDisabled())
    vi.mocked(updates.updateSettings).mockRejectedValueOnce(new Error('response lost'))
    vi.mocked(updates.getSettings).mockRejectedValueOnce(new Error('read unavailable'))
    fireEvent.click(screen.getByRole('switch', { name: '常驻左侧菜单' }))
    await screen.findByText('无法确认保存结果，请重新读取后再修改。')
    const pin = screen.getByRole('switch', { name: '常驻左侧菜单' })
    expect(pin).toBeChecked()
    expect(pin).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '重新读取' }))
    await waitFor(() => expect(pin).not.toBeDisabled())
    expect(pin).toBeChecked()
    expect(updates.updateSettings).toHaveBeenCalledOnce()
  })

  it("gives the knowledge workspace the full content width", async () => {
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: "知识库" }));

    expect(await screen.findByLabelText("知识工作区")).toBeInTheDocument();
    expect(screen.queryByLabelText("切换助手工作栏")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^专家角色：/u }),
    ).not.toBeInTheDocument();
  });

  it("keeps Supervisor available when the runtime is not configured", async () => {
    vi.mocked(api.agent.getStatus).mockResolvedValue({
      id: "setup",
      label: "需要配置模型",
      available: false,
      supportsToolExecution: false,
      detail: "请配置模型",
    });
    render(<App />);

    expect(
      await screen.findByRole("heading", { name: "设置中心" }),
    ).toBeInTheDocument();
    await waitFor(() => expect(api.agent.getStatus).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole("button", { name: "监督者" }));

    expect(
      await screen.findByRole("heading", { name: "监督者" }),
    ).toBeInTheDocument();
    expect(api.agent.getStatus).toHaveBeenCalledOnce();
  });

  describe("persona replies", () => {
    const persona = { provider: "persona" as const, id: "persona-1", title: "法务助手", description: "合同审阅" };
    const question = "合同怎么改？";
    const storedPrompt = `@法务助手 ${question}\n\n${formatPersonaFooter({ id: persona.id, name: persona.title })}`;

    async function askPersona(text = ` ${question}`): Promise<HTMLElement> {
      await api.updates!.updateSettings({ deviceSharingEnabled: true });
      vi.mocked(api.sharing.getPersonas).mockResolvedValue({
        personas: [{ id: persona.id, revision: 1, ownerId: "o", origin: "device", execution: "server", name: persona.title,
          description: persona.description, modelId: "m", skillVersionIds: [], knowledgeBaseIds: [], sourceIds: [], status: "published", createdAt: "", updatedAt: "" }],
        canCreate: false, models: [], skills: [], knowledgeBases: [], sources: [], subjects: { members: [], groups: [] },
      });
      render(<App />);
      const input = await screen.findByRole("textbox", { name: "向 GoodBuddy 提问" });
      await waitFor(() => expect(screen.getByLabelText("发送")).toBeInTheDocument());
      fireEvent.change(input, { target: { value: "@法务", selectionStart: 3, selectionEnd: 3 } });
      await screen.findByRole("option", { name: /法务助手/u });
      await waitFor(() => expect(input).toHaveAttribute("aria-activedescendant"));
      fireEvent.keyDown(input, { key: "Enter" });
      // A picked reference turns the textarea into the inline chip editor.
      const editor = await screen.findByRole("group", { name: "数字分身: 法务助手" }).then(chip => chip.closest<HTMLElement>("[contenteditable=true]")!);
      editor.append(document.createTextNode(text));
      fireEvent.input(editor);
      await waitFor(() => expect(screen.getByLabelText("发送")).toBeEnabled());
      fireEvent.click(screen.getByLabelText("发送"));
      return editor;
    }

    it("answers through ShareServer instead of the Runtime and resumes the queue", async () => {
      vi.mocked(api.agent.runPersona).mockResolvedValue({ status: "completed", answer: {
        answer: "建议改为…", model: "qwen3", aiGenerated: true,
        sources: [{ id: "s1", name: "合同模板", versionId: "v1", filename: "模板.docx" }],
        skills: [], citations: [{ index: 2, knowledgeBaseId: "k1", knowledgeBase: "法规库", document: "民法典.pdf", snippet: "第五百六十三条" }],
        knowledge: [{ id: "k1", name: "法规库", status: "used" }, { id: "k2", name: "判例库", status: "failed", reason: "响应超时" }],
      } });
      await askPersona();
      expect(await screen.findByText("建议改为…")).toBeVisible();
      expect(api.conversationQueue.enqueueUser).toHaveBeenCalledWith(expect.objectContaining({ prompt: storedPrompt, attachments: [] }));
      const item = await vi.mocked(api.conversationQueue.enqueueUser).mock.results[0]!.value;
      expect(api.agent.runPersona).toHaveBeenCalledWith({
        requestId: expect.any(String), conversationId: item.conversationId, queueItemId: item.id, personaId: persona.id, message: question,
      });
      expect(api.agent.run).not.toHaveBeenCalled();
      expect(screen.getByText("AI 分身")).toBeVisible();
      expect(screen.getByText("由数字分身「法务助手」直接回答")).toBeVisible();
      expect(screen.getByText(/合同模板（模板\.docx）/u)).toHaveTextContent(/法规库（民法典\.pdf）.*知识库「判例库」检索失败：响应超时/u);
      await waitFor(() => expect(api.conversationQueue.ready).toHaveBeenCalledWith(item.conversationId));
      const saves = vi.mocked(api.conversations.saveLocal).mock;
      const firstSave = saves.calls.findIndex(([batch]) => batch.some(entry => entry.messages.some(message => message.content === storedPrompt)));
      expect(saves.invocationCallOrder[firstSave]!).toBeLessThan(vi.mocked(api.agent.runPersona).mock.invocationCallOrder[0]!);
      await waitFor(() => expect(saves.calls.flatMap(([batch]) => batch.flatMap(entry => entry.messages))).toContainEqual(
        expect.objectContaining({ content: "建议改为…", state: "complete", expert: { kind: "persona", id: persona.id, name: persona.title } }),
      ));
    });

    it("shows a failed persona reply and restores the persona reference for editing", async () => {
      vi.mocked(api.agent.runPersona).mockResolvedValue({ status: "failed", message: "Sharing HTTP 503: 分身模型不可用" });
      await askPersona();
      expect(await screen.findByRole("alert", { name: "Sharing HTTP 503: 分身模型不可用" })).toBeVisible();
      await waitFor(() => expect(api.conversationQueue.ready).toHaveBeenCalled());
      fireEvent.click(screen.getByRole("button", { name: "重新编辑" }));
      const editor = await screen.findByRole("textbox", { name: "向 GoodBuddy 提问" });
      await waitFor(() => expect(within(editor).getByRole("group", { name: "数字分身: 法务助手" })).toBeInTheDocument());
      expect(editor).toHaveTextContent(question);
      expect(api.agent.run).not.toHaveBeenCalled();
    });

    it("cancels a waiting persona reply with Stop", async () => {
      let finish!: (result: Awaited<ReturnType<DesktopApi["agent"]["runPersona"]>>) => void;
      vi.mocked(api.agent.runPersona).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
      vi.mocked(api.agent.cancel).mockImplementation(async () => finish({ status: "cancelled" }));
      await askPersona();
      expect(await screen.findByText("正在等待分身回答…")).toBeVisible();
      fireEvent.click(screen.getByLabelText("停止生成"));
      await waitFor(() => expect(api.agent.cancel).toHaveBeenCalledWith(vi.mocked(api.agent.runPersona).mock.calls[0]![0].requestId));
      expect(await screen.findByRole("status", { name: "任务已取消" })).toBeVisible();
      await waitFor(() => expect(api.conversationQueue.ready).toHaveBeenCalled());
    });

    it("keeps the draft when the persona question is empty", async () => {
      const input = await askPersona("");
      expect(await screen.findByText("请输入要问分身的问题")).toBeVisible();
      expect(api.conversationQueue.enqueueUser).not.toHaveBeenCalled();
      expect(within(input).getByRole("group", { name: "数字分身: 法务助手" })).toBeInTheDocument();
    });
  });
});
