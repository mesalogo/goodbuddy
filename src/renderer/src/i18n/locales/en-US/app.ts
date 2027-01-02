import type { TranslationShape } from '../../resource-types'
import type { app as chineseApp } from '../zh-CN/app'

export const app = {
  messageEdit: {
    copy: 'Copy message',
    title: 'Edit message', action: 'Edit', content: 'Message', cancel: 'Cancel', submit: 'Save and regenerate', submitting: 'Submitting…',
    hint: 'Create a new branch from here and generate a new reply. The original conversation is preserved. File changes and external actions already performed will not be undone.',
    addAttachment: 'Add attachment', adding: 'Adding attachments…', removeAttachment: 'Remove attachment {{name}}',
    branchSaved: 'The new branch is saved. Retry sending here, or cancel to keep the edited content as its draft.',
    openSource: 'Return to original conversation: {{title}}', sourceMissing: 'Original conversation unavailable: {{title}}',
  },
  sharing: {
    authentication: { title: 'Registration authentication', anonymous: 'Anonymous device', account: 'Username and password', username: 'Member username', password: 'Member password', anonymousHelp: 'Register without a member account, subject to gateway policy. Administrator approval may still be required.', accountHelp: 'Validate a site member account and bind this device; this is not administrator login. The password is used for this registration only, cleared on submission and never saved. Later connections use device credentials.', linked: 'Device linked to member: {{name}} ({{username}})' },
    models: { title: 'Distributed model configurations', help: 'This device periodically connects to the server, checks for configurations published by an administrator and applies them automatically; the server never connects to this device. Gateway configurations use this device\'s access key automatically.', checkNow: 'Check now', checking: 'Checking…', checkFailed: 'Could not reach the server: {{message}}', waitingTitle: 'Not synced yet', waiting: 'After approval, this device checks for distributed model configurations automatically.', emptyTitle: 'No distributed model configurations', empty: 'No stable model configurations are distributed to this device or its user groups.', lastSync: 'Last checked: {{time}}', syncFailed: 'Sync failed and will retry at the next check: {{message}}', loadFailed: 'Could not read the sync status: {{message}}', gateway: 'Gateway', custom: 'Custom', applied: 'Applied', failed: 'Failed', customKey: 'Custom configurations do not include a key. Enter your own API key for those connections in model settings.' },
    title: 'Device Sharing', boundary: 'Connect to ShareServer. Server policy accepts devices automatically or requires administrator approval; subsequent requests use device credentials. Registration does not indicate online status. Remote execution is not provided here.',
    registrationStatus: {
      unregistered: 'Not registered. Register this device to connect.', approved: 'Device accepted.',
      pending: 'Waiting for ShareServer administrator approval. Refresh after approval to connect.',
      rejected: 'Device registration was rejected. Contact the ShareServer administrator.',
      disabled: 'This device was disabled. Contact the ShareServer administrator.'
    },
    refresh: 'Refresh lists', working: 'Working…', loadFailed: 'Could not load the lists. Previous results may be stale. Check the service URL and refresh.',
    thisDevice: 'This device', deviceId: 'Device ID', serverUrl: 'Service URL', deviceName: 'Device name', save: 'Save settings', saved: 'Sharing settings saved',
    register: 'Register this device', saveFirst: 'Save settings before registering.',
    tabsLabel: 'Device sharing content', tabs: { mine: 'My device', shared: 'Shared with me', knowledge: 'Knowledge', personas: 'Digital personas' }, requireRegistration: 'Save the server address and register this device first.', sharedDevices: 'Shared devices', noSharedDevices: 'No shared devices', sharedDevicesHelp: 'Devices registered by others will appear here.',
    devices: 'Registered devices', noDevices: 'No registered devices', registerFirst: 'Register this device to share knowledge and use digital personas.', updatedAt: 'Updated at',
    knowledge: {
      title: 'Share knowledge documents', help: 'Upload files from a local knowledge base to ShareServer as your shared files. Sharing again adds a version; unchanged content adds none. Maximum 10 MiB per file.',
      accountRequired: 'Register this device with a member account to share knowledge.',
      library: 'Local knowledge base', documents: 'Shareable documents', noDocuments: 'This knowledge base has no shareable local files.', noLibraries: 'No local knowledge bases', noLibrariesHelp: 'Import files in Knowledge first.',
      shareSelected: 'Share selected', sharedNotice: 'Shared {{count}} document(s)', updatedNotice: 'Shared document updated', failed: 'Sharing failed: {{message}}',
      sharedVersion: 'Shared v{{version}}', tooLarge: 'Over 10 MiB',
      shared: 'Shared', noShared: 'No shared documents yet.', update: 'Update', unshare: 'Stop sharing', confirmUnshare: 'Confirm stop sharing', cancel: 'Keep',
      unshareHelp: 'The server file moves to the trash. The local document is not affected.', unsharedNotice: 'Sharing stopped', retry: 'Retry',
      status: { changed: 'Changed locally', missing: 'Deleted locally' }
    },
    personas: {
      title: 'Digital personas', help: 'Configurations are published to {{serverUrl}} and run on the server. Once published, they stay available while GB is offline. Local projects, memories, files and keys are never uploaded automatically.',
      create: 'Create shared persona', edit: 'Edit shared persona', refresh: 'Refresh personas', loading: 'Loading personas…', search: 'Search personas',
      empty: 'No personas available. Publish your own configuration, or ask an administrator to grant member access.',
      status: { draft: 'Draft', published: 'Published', paused: 'Paused', revoked: 'Withdrawn' },
      originDevice: 'Shared from GB client · {{device}}', originAdmin: 'Created by administrator', serverHosted: 'Hosted on server',
      chat: 'Chat with persona', configure: 'Configure and grant access', pause: 'Pause persona', pausedNotice: 'Persona paused',
      withdraw: 'Withdraw sharing', withdrawHelp: 'Other members can no longer use it after withdrawal. You can edit and republish it from this device later.', confirmWithdraw: 'Confirm withdrawal', cancelWithdraw: 'Keep sharing', withdrawnNotice: 'Persona withdrawn',
      savedNotice: 'Persona configuration saved to the server', save: 'Save persona configuration', cancelEdit: 'Cancel editing',
      fields: { name: 'Persona name', description: 'Persona description', instructions: 'Role and answering rules', model: 'Server model', modelPlaceholder: 'Select a model', sources: 'Site knowledge (optional)', members: 'Allowed members', groups: 'Allowed user groups', status: 'Publishing status' },
      sourcesHelp: 'Knowledge is optional. Choose materials already on the server or add local files: up to 8, with at most 60,000 extracted characters in total. Supports TXT, MD, CSV, JSON, LOG, PDF, DOCX, XLSX and PPTX, up to 10 MiB each. Only files you add here are uploaded.',
      knowledge: 'Knowledge', skill: 'Instruction skills', noSkill: 'No skill', skillHelp: 'Up to {{count}}, 32,000 characters in total; earlier selections win conflicts. Only instructions are provided; no tool access is granted.', tooManySkills: 'Select at most {{count}} skills.',
      knowledgeBases: 'External knowledge bases', knowledgeBasesHelp: 'Searched for every question; users see the retrieved excerpts with answers.', tooManyBases: 'Select at most {{count}} external knowledge bases.', unavailable: 'Unavailable ({{id}})',
      baseFailed: 'Knowledge base "{{name}}" failed: {{reason}}', baseEmpty: 'No matches in knowledge base "{{name}}"', baseTruncated: 'Knowledge base "{{name}}" searched only the first 250 characters', citation: '[S{{index}}] {{base}} · {{document}}',
      addLocal: 'Add local files', removeLocal: 'Remove', localSize: '{{size}} KB · uploaded on save', tooManySources: 'Select at most 8 knowledge sources.', fileTooLarge: '{{name}} exceeds 10 MiB and was not added.',
      accessLabel: 'Persona users on "{{name}}"', access: { own: 'Own source access required', answer: 'Persona answers only', download: 'Allow download' },
      accessHelp: '"Persona answers only": users get answers through the persona but cannot view or download the original. Only for your own materials; the server keeps it in line with the persona audience.',
      review: 'Review and save', preview: {
        title: 'Confirm what is saved to the server', server: 'Saved to {{serverUrl}}; the server runs the persona.',
        instructions: 'Role and answering rules (stored in full on the server; server administrators can view them, persona users cannot)', model: 'Model', skill: 'Skill', sources: 'Selected server materials', uploads: 'Local files to upload', none: 'None',
        audience: 'Members and groups who can use it', noAudience: 'No members or groups yet', status: 'Publishing status',
        privacy: 'Apart from the files listed above, no local files, memories, conversations or keys are uploaded.',
        confirm: 'Confirm and save', back: 'Back to editing', uploading: 'Uploading {{name}}…'
      },
      loadedSkill: 'Skill loaded: {{name}} · {{version}}', answerOnly: 'answers only',
      chatLabel: 'Persona chat', chatTitle: '{{name}} · AI chat', chatHelp: 'Single-turn text Q&A. Questions and answers stay on this page only.',
      question: 'Ask the persona', send: 'Send question', cancelAnswer: 'Stop answer', answerTitle: 'AI answer · {{model}}',
      source: '[S{{index}}] {{name}} · {{filename}} · version {{version}}'
    }
  },
  runtimeChecklist: {
    title: 'Execution checklist', count: '{{completed}}/{{total}} completed',
    finished: 'Request completed', failed: 'Request failed',
    status: { pending: 'Pending', in_progress: 'In progress', completed: 'Completed', cancelled: 'Cancelled' },
    priority: { low: 'Low priority', medium: 'Medium priority', high: 'High priority' }
  },
  applications: {
    menuLabel: 'Store',
    alwaysShown: 'Always shown', optional: 'Optional',
    manage: 'Manage Apps & Tools',
    title: 'Store', description: 'Install and manage apps, connectors, Skills, MCP, and Runtimes.',
    import: 'Import', importSkillZip: 'Import Skill ZIP', importSkillDirectory: 'Import Skill folder', importRuntime: 'Import {{name}} offline package', addMcp: 'Add MCP server',
    areas: { ariaLabel: 'Store views', store: 'Store', installed: 'Local', updates: 'updates available: {{count}}' },
    sources: { builtin: 'Built-in', shareServer: 'ShareServer', custom: 'Added by you' },
    tabs: { ariaLabel: 'Store categories', builtin: 'Built-in apps', connectors: 'Connectors', skills: 'Skills', mcp: 'MCP', runtimes: 'Runtimes' },
    tabDescriptions: {
      skills: 'Import and enable Skills, and assign them to each Runtime.',
      mcp: 'Manage built-in MCP, direct-model tools, custom MCP servers, and computer control.',
      runtimes: 'Choose the default Runtime and set the model and program each Runtime uses. Install other Runtimes in the Store view.',
    },
    store: {
      disabled: 'Connect to a ShareServer to install its items and updates here.',
      enable: 'Set up device sharing',
      connect: 'Connect to ShareServer',
      loading: 'Reading the ShareServer store…',
      connected: {
        device: 'Connected to {{serverUrl}}',
        anonymous: 'Connected to {{serverUrl}}, public items only. Register this device with a member account to see items for your organization',
        public: 'Connected to {{serverUrl}}, public items only. Register this device to see items assigned to you'
      },
      failed: 'Could not read the ShareServer store: {{detail}}',
      unreachable: 'no connection. Check the address and network',
      openSharing: 'Check connection',
      refresh: 'Refresh',
      search: 'Search the Store', noResults: 'No matching items',
      skills: {
        installed: '{{name}} {{version}} installed and enabled',
        updated: '{{name}} updated to {{version}}',
        failed: 'Could not install {{name}}: {{detail}}',
        requires: 'Needs: {{items}}',
        conflict: {
          builtin: 'GoodBuddy already includes a Skill with the same ID, “{{name}}”, so this version cannot be installed.',
          imported: 'You already added a Skill with the same ID, “{{name}}”. Delete it to install this version.'
        }
      },
      mcp: {
        tools: 'Tools: {{count}}',
        register: 'Register this device in Device Sharing to install and use MCP servers.',
        installed: '{{name}} installed and enabled',
        failed: 'Could not install {{name}}: {{detail}}'
      }
    },
    runtimes: {
      default: 'Default',
      defaultDescription: 'New conversations and projects without their own setting use this Runtime.',
      defaultSaved: 'Default Runtime changed to {{name}}',
      detecting: 'Checking version…',
      notReady: 'Not ready',
      versionUnknown: 'Version unknown',
      programs: {
        configured: 'Custom program',
        automatic: 'Installed on this computer'
      },
      descriptions: {
        model: 'GoodBuddy calls the model connection directly and uses the built-in tools.',
        opencode: 'OpenCode, included with GoodBuddy, with subagents, questions, and a todo list.',
        continue: 'Continue CLI, included with GoodBuddy.',
        pi: 'A lightweight coding agent that runs on this computer with GoodBuddy model connections.'
      }
    },
    marketplaceRuntimes: {
      pi: {
        description: 'A lightweight coding agent that runs on this computer with GoodBuddy model connections, Skills, and MCP. It has no todo list, subagents, or structured questions.'
      },
      dsh: {
        description: 'Developer preview that uses OpenAI Chat Completions, OpenAI Responses, or Anthropic Messages connections. Conversations can open the DS Web client in the browser.'
      },
      version: 'Version {{version}}',
      versionFromStore: 'Version {{version}}, from ShareServer',
      versionFromOffline: 'Version {{version}}, from an offline package',
      localOnly: 'Local projects only',
      bundledVersion: 'Built-in version {{version}}',
      restore: 'Restore built-in version {{version}}',
      damaged: 'The installed files of {{damaged}} are damaged. Using the built-in version {{version}}.',
      requiresAppUpdate: 'Version {{version}} needs GoodBuddy {{minAppVersion}} or later',
      unsupportedPlatform: 'Version {{version}} does not support this computer',
      actions: {
        install: 'Install',
        reinstall: 'Reinstall',
        update: 'Update to {{version}}',
        import: 'Import offline package',
        blocked: 'Install'
      },
      more: 'More',
      moreNamed: 'More actions for {{name}}',
      cancelNamed: 'Cancel the {{name}} download',
      states: {
        'not-installed': 'Not installed',
        installing: 'Installing',
        installed: 'Installed',
        broken: 'Installation damaged'
      },
      progress: {
        downloading: 'Downloading',
        verifying: 'Verifying',
        installing: 'Extracting'
      },
      uninstall: 'Uninstall',
      confirmUninstallTitle: 'Uninstall {{name}}?',
      confirmUninstall: 'Conversation history is kept. {{name}} no longer appears in Runtime choices until you install it again in the Store.',
      confirm: 'Uninstall',
      cancel: 'Cancel',
      importPackage: 'Import offline package',
      exportPackage: 'Export offline package',
      errorPrefix: 'Last operation failed: ',
      inventoryUnavailable: 'The installation status could not be read, so install and import are unavailable.',
      notifications: {
        installed: '{{name}} installed',
        installedVersion: '{{name}} {{version}} installed',
        uninstalled: '{{name}} uninstalled',
        restored: '{{name}} restored to the built-in version',
        exported: 'Offline package exported',
        failed: '{{name}} operation failed: {{detail}}'
      }
    },
    searchConnectors: 'Search connectors', localConnectorGroup: 'Local apps',
    localInference: 'Local Inference Monitor', settings: 'Application settings', settingsShort: 'Settings', enable: 'Enable application', pin: 'Pin to sidebar',
    enableShort: 'On', pinShort: 'In menu',
    enableNamed: 'Enable {{name}}', pinNamed: 'Show {{name}} in the sidebar', openNamed: 'Open {{name}}',
    pinHelp: 'Pinning only controls the sidebar shortcut.',
    disableHelp: 'Disabling preserves data and pins without stopping existing requests or background services.',
    deviceSharingHelp: 'Off by default. Enable to open the page, register this device with the configured ShareServer and share knowledge documents. Disabling hides the entry and leaves the page without deleting shared files or stopping existing requests.',
    disabledPage: 'Application is disabled', disabledPageDescription: 'Turn it on again in the Store to restore this page.', close: 'Close Store', retry: 'Reload settings', back: 'Back to Store',
    search: 'Search built-in applications', noResults: 'No matching applications', clear: 'Clear search',
    enabled: 'Enabled', disabled: 'Disabled', open: 'Open', moveUp: 'Move {{name}} up', moveDown: 'Move {{name}} down',
    orderUpdated: 'Application order updated', loadFailed: 'Could not load application settings', saveFailed: 'Could not save application settings',
    confirmFailed: 'Could not confirm the save result. Reload settings before editing again.',
    remoteHosts: 'Hosts', voiceAssistant: 'Voice assistant',
    platform: 'Platform app', platformGroup: 'Platform apps', builtinGroup: 'Built-in apps', workGroup: 'Workspace apps',
    settingsTitle: 'Application settings', settingsTabs: 'Applications',
    openChannelHelp: "Open this platform's channel project to view received conversations.",
    remoteHostsEnable: 'Enable remote capability',
    remoteHostsHelp: 'Remote capability is off by default. Enable it to add SSH hosts, install execution environments, and create remote projects. Turning it off hides remote projects and stops remote execution; hosts, credentials, remote projects, and Agent packages are kept. Agent packages remain manageable while it is off.',
    descriptions: {
      'device-sharing': 'Test feature, off by default. Register devices and share local knowledge documents.',
      'remote-hosts': 'Connect SSH hosts, install remote execution environments, and manage Agent packages.',
      'magic-notes': 'Write notes, organize to-dos, and receive AI comments.', knowledge: 'Manage knowledge sources and retrieve reference material for conversations.',
      heartbeat: 'Review work evolution, explore the story graph, and configure Smart heartbeat.', 'local-inference': 'Inspect local inference tasks and execution services.',
      'voice-assistant': 'Control GoodBuddy, other conversations and the computer by speaking. Needs a voice service address.',
      weixin: 'Send and receive messages through personal WeChat ClawBot, handled by its channel project.',
      wecom: 'Send and receive messages through a WeCom smart bot, handled by its channel project.',
      dingtalk: 'Send and receive messages through a DingTalk app bot, handled by its channel project.',
      telegram: 'Send and receive private messages through a Telegram bot, handled by its channel project.',
      feishu: 'Send and receive messages through a Feishu app bot, and read and write Feishu docs, wikis, drive, and Bitable in conversations.',
      obsidian: 'Read, search, and manage notes in local Obsidian vaults.'
    }
  },
  localInference: {
    title: 'Local Inference Monitor', close: 'Close the Local Inference Monitor',
    help: 'Refreshes every 5 s · CPU 100% = one logical core',
    openSettings: 'Model and connection settings', refresh: 'Refresh status',
    stale: 'Failed to refresh the status. The last successful snapshot is shown and actions are disabled.',
    loadFailed: 'Failed to read the local inference status.', retry: 'Retry',
    loading: 'Reading service status…', dismissError: 'Dismiss',
    servicesLabel: 'Local inference services', noServices: 'No local inference services',
    documentParsingSettings: 'Document parsing settings',
    states: {
      idle: 'Not loaded / on demand', running: 'Running', starting: 'Starting', stopping: 'Stopping', stopped: 'Stopped',
      error: 'Error', unavailable: 'Unavailable', unknown: 'Unknown', cancelling: 'Waiting for cancellation',
      completed: 'Completed', cancelled: 'Cancelled', failed: 'Failed'
    },
    onDemandUnknown: 'On demand (status unknown)',
    actions: { start: 'Start service', stop: 'Stop service', restart: 'Restart service', load: 'Load model', release: 'Release model' },
    confirmTitle: '{{action}}: {{service}}',
    confirmDescription: 'This action affects the whole execution service. Interrupted tasks are not replayed after the service restarts.',
    noActiveTasks: 'No active tasks are registered. They are checked again before execution.',
    keepRunning: 'Keep running', working: 'Working…', confirm: 'Confirm {{action}}',
    apiUnavailable: 'The local inference management API is unavailable. Restart the app and try again.',
    processResources: 'Service process PID {{pid}} · CPU {{cpu}} · Working set {{memory}}',
    cpuMemory: 'CPU / memory: {{value}}', unavailableValue: 'Unavailable'
  },
  remoteHosts: {
    title: 'Hosts',
    description: 'Connect SSH hosts, install remote execution environments, and manage Agent packages. Local Skills and MCP servers are not applied to remote hosts.',
    tabsLabel: 'Hosts',
    tabs: { hosts: 'Hosts', packages: 'Agent packages' },
    disabled: {
      title: 'Remote capability is off',
      description: 'Enable it to add SSH hosts, install execution environments, and create remote projects. Agent packages can be downloaded or imported ahead of time while it is off.',
      enable: 'Enable remote capability'
    }
  },
  notifications: {
    success: 'Success',
    error: 'Error',
    info: 'Notice',
    close: 'Close notification',
    viewport: 'App notifications'
  },
  releaseNotes: {
    eyebrow: 'VERSION UPDATE',
    title: "What's New in GoodBuddy {{version}}",
    description: 'Review the key changes and usage notes in this release.',
    highlights: 'Highlights',
    features: 'Features',
    fixes: 'Bug Fixes',
    notices: 'Before You Start',
    close: 'Close release notes',
    start: 'Get Started',
    closing: 'Closing…',
    acknowledgeFailed: 'Could not save the read state. Please try again.'
  },
  window: {
    minimizeAria: 'Minimize window',
    minimize: 'Minimize',
    maximizeAria: 'Maximize window',
    maximize: 'Maximize',
    restoreAria: 'Restore window',
    restore: 'Restore',
    closeAria: 'Close window',
    close: 'Close',
    errors: {
      readState: 'Failed to read the window state',
      minimize: 'Failed to minimize the window',
      resize: 'Failed to change the window size',
      close: 'Failed to close the window'
    }
  },
  navigation: {
    settings: 'Settings',
    settingsWithShortcut: 'Settings ({{shortcut}})',
    label: 'Main navigation',
    chat: 'Chat',
    viewPanel: 'View panel',
    viewPanelWithShortcut: 'View panel ({{shortcut}})',
    viewPanelAlerts: 'Waiting or failed conversations: {{count}}',
    magicNotes: 'Magic Notes',
    knowledge: 'Knowledge',
    heartbeat: 'Supervisor',
    activity: 'Run history',
    incompleteTodos: '{{count}} incomplete to-dos',
    pendingSuggestions: '{{count}} pending suggestions'
  },
  conversationViewPanel: {
    addConversation: 'Add conversation',
    chooseConversation: 'Choose conversation',
    noAvailableConversation: 'No conversation is available',
    cancel: 'Cancel',
    addToPanel: 'Add to view panel',
    openInWindow: 'Open in separate window',
    showWindow: 'Show window',
    returnToPanel: 'Return to view panel',
    returnToMain: 'Return to main window',
    windowFailed: 'The separate window could not be opened',
    minimize: 'Remove from panel (the task keeps running)',
    close: 'Close view panel',
    layout: 'Layout',
    preset: '{{rows}} by {{columns}}',
    panelObstacle: {
      width: 'The window is not wide enough',
      height: 'The window is not tall enough'
    },
    cellObstacle: {
      width: 'This cell is not wide enough',
      height: 'This cell is not tall enough'
    },
    unplaced: 'Not placed',
    unplacedEmpty: 'Nothing is waiting to be placed',
    status: {
      attention: 'Waiting for you',
      running: 'Running',
      queued: 'Queued',
      failed: 'Failed, not viewed yet',
      completed: 'Completed, not viewed yet'
    },
    search: 'Search conversations',
    projectFilter: 'Filter by project',
    allProjects: 'All projects',
    alreadyPlaced: 'In the panel',
    moreMatches: '{{count}} more; type to narrow the list',
    resizeWidth: 'Resize width',
    resizeHeight: 'Resize height',
    resizeHint: 'Drag to resize, double-click to even out',
    maximize: 'Maximize',
    restore: 'Restore',
    more: 'More actions',
    split: {
      horizontal: 'Split left and right',
      vertical: 'Split top and bottom'
    },
    removeCell: 'Close this cell',
    inputPlaceholder: 'Type a message',
    emptyCell: 'Empty cell',
    full: 'The panel is full',
    fullHint: 'Where should “{{title}}” go?',
    replace: 'Replace this cell',
    detached: 'Opened in a separate window',
    tabs: 'Conversation and workspace',
    conversationTab: 'Conversation',
    workspaceTab: 'Workspace',
    showHere: 'Click to show it here',
    thinkingMeta: 'Thinking: {{level}}',
    runtimeMeta: 'Thinking: {{level}} · Context: {{tokens}}{{compression}}',
    compressed: 'compacted',
    unknown: 'unknown',
    thinkingLevel: { auto: 'auto', none: 'off', low: 'low', medium: 'medium', high: 'high', xhigh: 'very high', max: 'maximum' }
  },
  route: {
    loading: 'Loading page…',
    loadFailed: 'The page component failed to load. Reload the app.',
    reload: 'Reload'
  },
  sidebar: {
    label: 'Main sidebar',
    newConversation: 'New conversation',
    searchLabel: 'Search conversations',
    searchWithShortcut: 'Search conversations ({{shortcut}})',
    closeSearch: 'Close and clear search',
    searchPlaceholder: 'Search titles or messages',
    recent: 'Recent conversations',
    localWorkspace: 'Local workspace',
    loading: 'Loading',
    close: 'Close sidebar',
    toggle: 'Toggle sidebar',
    toggleWithShortcut: 'Toggle sidebar ({{shortcut}})',
    resizeAriaLabel: 'Resize main sidebar',
    resizeValue: 'Main sidebar, {{width}} pixels'
  },
  topbar: {
    toggleAssistantSidebar: 'Toggle assistant workspace',
    switchLight: 'Switch to light theme',
    switchDark: 'Switch to dark theme'
  },
  conversation: {
    historyLoading: 'Loading conversation history…',
    historyLoadFailed: 'Failed to load conversation history',
    historyRetry: 'Reload history',
    defaultTitle: 'New conversation',
    remoteTitle: 'Remote conversation',
    greeting:
      'Hi, I’m GoodBuddy. Ask a question or give me a task. Available tools depend on the selected Runtime and settings.',
    interrupted: 'The previous run stopped unexpectedly. You can resend your question.',
    active: 'Conversation is active',
    unread: 'Unread',
    unreadRemote: 'Unread remote message',
    noRemote: 'No remote conversations yet',
    empty: 'No recent conversations yet',
    emptyDescription:
      'Start a conversation and it will appear here.',
    noMatches: 'No matching conversations',
    noMatchesDescription:
      'Change your search terms or clear the search to view all conversations.',
    clearSearch: 'Clear search',
    loadFailed: 'Could not load recent conversations',
    retryLoad: 'Reload conversations',
    renameAria: 'Rename conversation {{title}}',
    saveName: 'Save conversation name',
    cancelRename: 'Cancel rename',
    exportFallbackName: 'GoodBuddy conversation',
    branch: {
      badge: 'Branched conversation, source: {{title}}',
      suffix: 'Branch',
      creating: 'Creating branch',
      anotherCreating: 'Another branch is being created. Please wait.',
      storageUnavailable:
        'Conversation storage is not ready yet. Please wait.',
      unavailable:
        'Finish the active run or pending items before creating a branch'
    },
    actions: {
      more: 'More conversation actions for {{title}}',
      region: 'Conversation actions for {{title}}',
      branch: 'Continue in a new conversation',
      rename: 'Rename conversation',
      pin: 'Pin conversation',
      unpin: 'Unpin conversation',
      pinned: 'Pinned',
      copy: 'Copy full conversation',
      export: 'Export Markdown'
    },
    tasks: {
      toggle: 'Expand or collapse {{count}} tasks in “{{title}}”',
      list: 'Tasks in “{{title}}”',
      viewAll: 'View all {{count}} tasks'
    },
    delete: {
      cancelAria: 'Cancel deleting conversation {{title}}',
      confirmAria: 'Confirm permanently deleting conversation {{title}}',
      confirm: 'Permanently delete conversation',
      message:
        'This permanently deletes all content in the conversation. Any running task in it will also stop. This action cannot be undone.',
      triggerAria: 'Delete conversation {{title}}',
      trigger: 'Delete conversation'
    }
  },
  customTask: {
    duration: 'Maximum run time (minutes)',
    durationHelp: 'Applies to each run. Enter 0 for no limit.',
    durationError: 'Enter a whole number from 0 to 9999.',
    eyebrow: 'CUSTOM TASK',
    title: 'New custom task',
    description:
      'Send task content to a conversation now or on schedule. Replies stay in the linked conversation.',
    nameHelp: 'Optional. Leave blank to generate a name from the task content.',
    timing: { now: 'Run immediately', scheduled: 'Schedule' },
    close: 'Close new custom task',
    fields: {
      name: 'Task name',
      instructions: 'Task content',
      timing: 'Execution time',
      destination: 'Conversation',
      recurrence: 'Frequency',
      time: 'First run'
    },
    destination: {
      current: 'Current conversation',
      new: 'New conversation',
      currentHelp:
        'Use the selected conversation\'s history, Runtime, and enabled capabilities when the message is sent.',
      newHelp:
        'Create an independent ordinary conversation with project defaults and the task name as its title.',
      currentUnavailable:
        'The current conversation cannot host this task. Choose another conversation in this project or a new conversation.'
    },
    recurrence: {
      once: 'Once',
      daily: 'Daily',
      weekly: 'Weekly'
    },
    scope: {
      conversationSettings: 'Use the target conversation\'s Runtime and enabled tools at send time. Adjust them in the conversation.',
      title: 'Execution scope',
      project: 'Project',
      runtime: 'Runtime',
      workspace: 'Workspace',
      tools: 'Tools and approval',
      noWorkspace: 'No workspace configured'
    },
    errors: {
      title: 'Enter a task name.',
      instructions: 'Enter task content.',
      destination: 'Choose an available conversation.',
      time: 'Choose a valid first run time.',
      futureTime: 'The first run must be in the future.',
      create: 'Could not create the task. Try again.',
      projectUnavailable: 'Select an available regular project first.'
    },
    cancel: 'Cancel',
    create: 'Create task',
    creating: 'Creating…'
  },
  runtime: {
    unavailable: 'Runtime unavailable',
    detecting: 'Detecting runtime',
    imageGeneration: 'Image',
    directModel: 'Direct model',
    automatic: 'Automatic',
    automaticSelection: 'Automatic selection',
    modelUnavailable: 'Model configuration unavailable',
    selectModel: 'Select the model again in Settings',
    ownConfiguration: 'Own configuration',
    useOwnConfiguration: 'Use {{runtime}}’s own configuration',
    switched: 'This conversation now uses {{label}}',
    selectionUnavailable: '{{label}} is unavailable: {{detail}}',
    loadingRetry: 'Agent Runtime is loading. Try again shortly.',
    updatingRetry: 'Agent Runtime status is updating. Try again shortly.',
    notSelected: 'No Runtime is selected for this conversation',
    connecting: 'Connecting to Agent Runtime',
    pickerTitle: 'Runtime and model: {{label}}',
    switching: 'Switching…',
    picker: 'Runtime and model',
    directModels: 'Direct models',
    defaultDirect: 'Direct · Follow the global default model',
    deepseekHarnessGroup:
      'DeepSeek Harness (Developer preview)',
    manage: 'Manage Runtime and model connections',
    errors: {
      readStatus: 'Failed to read Agent Runtime status',
      readSettings: 'Failed to read Runtime settings',
      switch: 'Failed to switch Runtime'
    },
    state: {
      ready: 'Ready',
      connecting: 'Connecting',
      unavailable: 'Unavailable'
    }
  },
  runtimeSelection: {
    providers: {
      model: 'Direct model',
      opencode: 'OpenCode',
      continue: 'Continue',
      'deepseek-harness': 'DeepSeek Harness',
      pi: 'Pi'
    },
    providerLabel: 'Execution mode',
    followRuntimeDefault: 'Follow {{runtime}} default ({{value}})',
    effectiveModelSource: 'Model from {{model}} settings',
    modelLabel: 'Model',
    runtimeConfig: 'Use {{runtime}}’s own configuration',
    runtimeConfigShort: 'OpenCode own configuration',
    runtimeConfigShortCompact: 'Own config',
    followGlobal: 'Follow global ({{value}})',
    followProject: 'Follow project ({{value}})',
    defaultModel: 'Default ({{value}})',
    noModel: 'No model available',
    sources: {
      global: 'Global',
      project: 'Project',
      conversation: 'This conversation'
    },
    effective: 'In effect: {{provider}} · {{model}}',
    effectiveSources: 'Execution mode from {{provider}} settings · model from {{model}} settings',
    ignored: {
      missing: 'The selected model connection was deleted. Using {{fallback}} instead.',
      incompatible: 'The selected model does not work with this execution mode. Using {{fallback}} instead.',
      unavailable: 'The selected model has no API key. Using {{fallback}} instead.',
      provider: 'Remote projects support direct models, OpenCode and Continue. Using {{fallback}} instead.',
      uninstalled: 'The selected Runtime is not installed. Using {{fallback}} instead; install it again in the Store.'
    },
    followGlobalAction: 'Use the default model',
    missingProfile: 'Deleted model',
    unavailableSuffix: ' (no API key)',
    conversationOnly: 'Applies to this conversation only',
    resetToProject: 'Reset to project default',
    manage: 'Runtime settings…',
    menuLabel: 'Execution mode and model',
    providerListLabel: 'Execution mode',
    modelListLabel: 'Model',
    conversationOverride: 'Chosen for this conversation'
  },
  chat: {
    heading: 'Conversation',
    user: 'You',
    taskResult: 'Task result: {{title}}',
    welcome: {
      title: 'What would you like to accomplish today?'
    },
    quickActions: {
      summarize: {
        title: 'Summarize content',
        description: 'Extract key points and action items',
        prompt: 'Summarize the following content with key points and action items:\n'
      },
      analyzeError: {
        title: 'Analyze an error',
        description: 'Identify causes and troubleshooting steps',
        prompt: 'Analyze this error and suggest likely causes and troubleshooting steps:\n'
      },
      write: {
        title: 'Draft an email or update',
        description: 'Use the notes below for an email, update, or proposal',
        prompt:
          'Draft an email, update, or proposal from the following notes. Preserve the facts and relevant details:\n'
      }
    },
    remote: {
      title: 'Remote channel conversation',
      openSettings: 'Open Settings',
      emptyDescription:
        'Connect {{project}} first. The conversation will appear here after a remote user sends the first message.',
      continueInClient:
        'Continue messaging in the {{client}} client. Use this window to view history, tasks, and results.',
      waiting:
        'The conversation will appear here after a remote user sends a message.'
    },
    workingDirectories: 'Working directories for this message',
    attachments: {
      label: 'Attachments',
      region: 'Message attachments',
      exportHeading: 'Attachments:',
      exportItem: '- {{name}} ({{size}})',
      openOriginal: 'Open original file: {{name}}'
    },
    exportSpeaker: '{{speaker}}:\n{{content}}',
    images: {
      operation: 'Image generation',
      edit: 'Continue editing',
      cancel: 'Cancel generation',
      regenerate: 'Generate again',
      regenerateNotice: 'Starts a new model request.',
      reselectModel: 'Choose another model',
      reselectSources: 'Choose source images',
      recoveryNotice: 'Generate again keeps the original model and sources. To change the model, name it explicitly in a new composer request. To change sources, upload attachments or choose Continue editing on a previous image.',
      recoveryPrompt: 'Use image model "{{model}}": {{prompt}}',
      noToolsNotice: 'This chat model cannot call image tools automatically. You can use the existing direct image workflow.',
      directWorkflowNotice: 'Choose an image model in the Runtime selector and send your request. If none is configured, add an image connection in model settings.',
      openModelSettings: 'Open image model settings',
      cancelNotice: 'Waiting was stopped. The provider may still generate and charge for the image; a late result will be saved here.',
      cancellingNotice: 'Cancellation was requested. The provider may still generate and charge for the image.',
      cancelTooLateNotice: 'Cancellation did not take effect. The generated image has been saved.',
      unconfirmedNotice: 'The result could not be confirmed. Check before starting another request.',
      details: 'Request details',
      sources: '{{count}} source images',
      states: { running: 'Generating image', saving: 'Saving image', completed: 'Image saved', cancelling: 'Cancelling generation', stopped: 'Stopped waiting', failed: 'Image generation failed', unconfirmed: 'Result unconfirmed' },
      contextNotice: {
        'reference-unavailable': 'Some previous images could not be loaded. Only available images and text context were used.',
        'editing-unavailable': 'The provider does not support image editing. This image was generated from text without the reference images.'
      },
      view: 'View',
      download: 'Download',
      viewNamed: 'View image {{title}}',
      downloadNamed: 'Download image {{title}}',
      downloadImage: 'Download image',
      closeViewer: 'Close image viewer',
      fallbackTitle: 'GoodBuddy image'
    },
    reasoning: {
      streaming: 'Reasoning',
      complete: 'Reasoning process'
    },
    contextCompression: {
      compressing: 'Compressing earlier conversation…',
      completed:
        'Earlier conversation compressed · ≈{{before}} → ≈{{after}}',
      completedBeforeOnly:
        'Earlier conversation compressed · ≈{{before}} → updated after the next call',
      completedWithSummary:
        'Earlier conversation compressed · ≈{{before}} → summary ≈{{summary}}',
      completedWithoutTokens: 'Earlier conversation compressed',
      failed: 'Earlier conversation compression failed',
      agentCompressing: 'Compacting Agent execution context…',
      agentCompleted:
        'Agent context compacted {{count}} time(s) · ≈{{before}} → ≈{{after}}',
      agentCompletedWithoutTokens: 'Agent context compacted {{count}} time(s)',
      agentFailed: 'Agent execution context compression failed',
      nativeSuffix: ' ({{runtime}} built-in compaction)'
    },
    sources: 'Sources: {{sources}}',
    persona: { caption: 'AI persona', userChip: 'Answered directly by persona "{{name}}"', waiting: 'Waiting for the persona to answer…' },
    citations: {
      view: 'View {{count}} evidence references',
      retrieval: 'Retrieved by: ',
      fullText: 'Full text',
      cjk: 'CJK terms',
      vector: 'Vector',
      graph: 'Graph',
      viewContext: 'View context',
      openSource: 'Open source',
      openFailed: 'Could not open the citation source',
      contextTitle: 'Citation context',
      contextDescription:
        'Review the matched chunk and its surrounding content.',
      contextLoading: 'Loading citation context…',
      contextUnavailable: 'Citation context is unavailable',
      contextTruncated:
        'Context exceeded the safe display limit and was truncated.',
      closeContext: 'Close citation context',
      matchedChunk: 'Matched chunk',
      surroundingContext: 'Full context',
      score: 'Relevance {{score}}'
    },
    knowledgeRetrieval: {
      searching: 'Searching the enabled knowledge bases',
      states: {
        searching: 'Searching knowledge bases',
        succeeded: 'Knowledge retrieval completed',
        zero: 'No relevant knowledge found',
        degraded: 'Knowledge retrieval was degraded',
        failed: 'Knowledge retrieval failed',
        cancelled: 'Knowledge retrieval was cancelled'
      },
      summary:
        'Searched {{libraries}} libraries, found {{results}} results in {{duration}} ms',
      channels: 'Channels used: {{channels}}',
      channelNames: {
        fts: 'Full text',
        cjk: 'CJK terms',
        vector: 'Vector',
        graph: 'Graph'
      }
    },
    retry: 'Edit again',
    copyMessage: 'Copy this response',
    loadEarlierMessages: 'Load earlier messages ({{count}} remaining)',
    scrollToBottom: 'Scroll to bottom',
    minimap: 'Conversation minimap',
    status: {
      preparingRequest: 'Preparing request',
      uploadingAttachments: 'Uploading attachments to the remote host',
      waitingForProgress: 'Waiting for further progress',
      waitingForAnswer: 'Waiting for your answer',
      waitingForApproval: 'Waiting for your confirmation',
      pendingTool: 'Tool pending: {{name}}',
      runningTool: 'Tool running: {{name}}',
      waitingForSubagent: 'Waiting for subtasks to finish',
      responseTruncated: 'The response was too long and was truncated locally',
      displayCaptureTruncated:
        'Later activity details were not retained locally; the Runtime task continued',
      savingImage: 'Image generated; saving the result',
      taskCompleted: 'Task completed',
      taskFailed: 'Task failed',
      taskCancelled: 'Task cancelled',
      runtimeCompleted: 'Agent Runtime completed its response',
      activityIncomplete:
        'The parent request ended before this activity reported completion',
      answerSubmitted: 'Answer submitted; OpenCode is continuing',
      questionSkipped: 'Question skipped'
    },
    platformTools: {
      providers: { feishu: 'Feishu', wecom: 'WeCom' },
      objects: {
        doc: ' document', wiki: ' knowledge base', drive: ' drive', bitable: ' base', perm: ' permissions', sheet: ' sheet', smartsheet: ' smart sheet',
        smartpage: ' smart page', slide: ' slides', disk: ' drive', media: ' media', calendar: ' calendar', meeting: ' meeting', todo: ' to-do',
        contact: ' contacts', mail: ' mail', message: ' message', chat: ' group chat', file: ' file', other: ' data'
      },
      read: 'Read {{platform}}{{object}}',
      wrote: 'Wrote {{platform}}{{object}} · {{action}}',
      count: '{{count}} items',
      open: 'Open original',
      undo: {
        feishu: 'The change is live and GoodBuddy cannot undo it; restore from the document history in Feishu.',
        wecom: 'The change is live and GoodBuddy cannot undo it; restore from the document history in WeCom.'
      }
    },
    tools: {
      region: 'Tool execution, {{count}} items',
      title: 'Tool execution',
      count: '{{count}} items',
      input: 'Call arguments',
      output: 'Result',
      error: 'Error details',
      noDetails: 'No execution details are available yet.',
      waitingStart: 'Waiting to start; no result yet.',
      waitingOutput: 'Running; no result yet.',
      emptyOutput: 'Completed with no returned content.',
      copyAction: 'Copy',
      fullOutput: 'Read full output {{index}}',
      nextOutputPage: 'Next page',
      copyOutputPage: 'Copy page',
      loadingOutput: 'Loading output...',
      readOutputFailed: 'Could not read saved output. Try again.',
      copy: 'Copy {{label}}',
      copied: 'Tool details copied',
      states: {
        pending: 'Pending',
        running: 'Running',
        completed: 'Completed',
        failed: 'Failed',
        recoverable: 'Retry available',
        cancelled: 'Cancelled',
        interrupted: 'Interrupted'
      }
    },
    subagents: {
      region: 'Subagent status',
      badge: 'Subagent',
      directModelLabel: 'Programming Subagent',
      directModel: 'Direct model',
      smart: 'GoodBuddy smart routing',
      manual: 'GoodBuddy selected expert',
      native: 'Native OpenCode',
      fallbackTask: '{{name}} subagent task',
      task: 'Task',
      output: 'Subagent output',
      progress: 'Execution progress',
      finalOutput: 'Final result',
      error: 'Execution details',
      noOutput: 'This subagent has no output to display yet.',
      incomplete:
        'The parent request ended before the subagent reported completion.',
      states: {
        queued: 'Queued',
        running: 'Running',
        completed: 'Completed',
        failed: 'Failed',
        cancelled: 'Cancelled'
      }
    },
    questionReview: {
      title: 'Questions and answers',
      answerLabel: 'Your answer:',
      skipped: 'Skipped'
    },
    approval: {
      waiting: 'Awaiting approval: {{tool}}'
    }
  },
  composer: {
    references: {
      messageSummary: 'Referenced documents ({{count}})',
      providers: { local: 'Local knowledge', feishu: 'Feishu', wecom: 'WeCom', persona: 'Personas' },
      listLabel: 'Documents to reference',
      personaLoading: 'Loading personas…',
      personaEmpty: 'No matching published persona',
      localScopeOff: 'Enable a local knowledge library for this conversation first.',
      status: { queued: 'Pending', parsing: 'Parsing', indexing: 'Indexing', ready: 'Ready', failed: 'Parsing failed' },
      typeToSearch: 'Type a document title to search. Picked documents are sent as references.',
      searching: 'Searching "{{query}}"',
      loading: 'Searching…',
      empty: 'No matching documents',
      emptyFeishu: 'No matching documents. Only documents in wiki spaces and folders shared with the Feishu app can be found.',
      resolve: 'Go resolve',
      remove: 'Remove reference {{name}}',
      duplicate: 'This document is already referenced; the same document is added only once',
      feishuCategoriesOff: 'The Docs, Wiki and Drive categories are turned off',
      wecomCategoryOff: 'The Document management category is turned off, so documents cannot be searched',
      defaultPrompt: 'Please read the following documents.'
    },
    persona: { mixed: 'A persona message cannot also reference documents or attachments', empty: 'Enter a question for the persona', tooLong: 'A persona question can be at most 8,000 characters' },
    menuSelection: '{{label}}: {{selection}}',
    inputLabel: 'Message GoodBuddy',
    imagePlaceholder: 'Describe the image you want to generate…',
    keyboardHint:
      'Enter to send · Shift+Enter for a new line · {{pasteShortcut}} to paste',
    newConversationHint: '{{shortcut}} for a new conversation',
    addContent: 'Add content',
    more: 'Add content and options',
    addAttachment: 'Add attachment',
    addFile: 'Add files', addDirectory: 'Add working directory', removeDirectory: 'Remove working directory {{path}}', directoryUnavailable: 'Remote directory browser unavailable',
    attachmentProgress: {
      selecting: 'Adding attachments…',
      reading: 'Reading {{name}}',
      saving: 'Saving {{name}}',
      waiting: 'Files are saved after selection',
      fileCount: 'File {{current}} of {{total}}',
      progressLabel: 'Attachment import progress',
      waitBeforeSending:
        'Attachments are still being processed. Wait for them to finish or skip parsing before sending.',
      cancelImport: 'Cancel file import',
      importBusy: 'Another conversation is adding files. Try again when it finishes.'
    },
    removeAttachment: 'Remove {{name}}',
    settings: 'Conversation settings',
    storyGraph: { label: 'Use story graph' },
    contextSources: 'Story graph and knowledge',
    options: 'Options',
    expertLabel: 'Expert role',
    reasoning: {
      label: 'Thinking level',
      shortLabel: 'Think',
      autoDescription: 'Follow the model connection default',
      levelDescription: 'Use “{{level}}” for this conversation'
    },
    runtimeControls: {
      groupLabel: '{{runtime}} controls',
      agentLabel: 'OpenCode Runtime Agent',
      presetLabel: 'Continue configuration preset',
      actionLabel: 'Runtime shortcut',
      configuredAgent: 'Default · {{name}}',
      runtimeDefaultAgent: 'OpenCode default Agent',
      runtimeDefaultAgentDescription:
        'Use the default Runtime Agent saved in settings',
      agentDescription: 'Native OpenCode Runtime Agent',
      noPreset: 'Use the settings default',
      noPresetDescription:
        'Apply the default Continue preset from Runtime settings',
      presetDescription:
        '{{rules}} enabled Rules · {{prompts}} Prompts',
      noAction: 'Runtime shortcuts',
      noActionDescription: 'Send the composer input directly',
      commandDescription: 'Run an OpenCode Command',
      promptDescription: 'Insert a Prompt and keep editing'
    },
    stop: 'Stop generating',
    send: 'Send',
    sendTitle: 'Send message',
    queueMessage: 'Queue message',
    queueMessageTitle: 'Send after the current response finishes',
    queue: {
      ariaLabel: 'Conversation send queue',
      viewAttachments: 'View attachments', viewAttachmentsNamed: 'View queued attachments: {{label}}',
      restoreToDraft: 'Restore to draft', restoreToDraftNamed: 'Restore to draft: {{label}}',
      scheduledTask: 'Scheduled task',
      message: 'Message',
      interrupt: 'Interrupt and run',
      runNow: 'Run now',
      interruptAria:
        'Interrupt the current response and run “{{title}}” next',
      runNowAria: 'Run “{{title}}” now',
      remove: 'Remove',
      removeAria: 'Remove “{{title}}” from the send queue',
      actionFailed: 'Failed to update the send queue'
    },
    shortcut: '{{shortcut}} for quick access',
    context: {
      confirmedTokenCount: 'Current context {{used}}',
      tokenCount: 'Current context ≈{{used}}',
      confirmedWindowUsage:
        'Current context {{used}} / {{total}} · {{percentage}}%',
      windowUsage:
        'Current context ≈{{used}} / {{total}} · {{percentage}}%',
      confirmedThresholdUsage:
        'Current context {{used}} · Compression at {{total}}',
      thresholdUsage:
        'Current context ≈{{used}} · Compression at {{total}}',
      conversationTokenCount:
        'Current context ≈{{used}}',
      conversationWindowUsage:
        'Current context ≈{{used}} / {{total}} · {{percentage}}%',
      conversationThresholdUsage:
        'Current context ≈{{used}} · Compression at {{total}}',
      progressLabel: 'Current context usage',
      compressionTrigger: 'Automatic compression at ≈{{tokens}}',
      compact: 'Compact context',
      compacting: 'Compacting…',
      nothingToCompact: 'There is no earlier conversation history to compact',
      compactFailed: 'Context compaction failed'
    },
    nativeClient: {
      terminal: 'Open in terminal', browser: 'Open DSH Web', opening: 'Opening...', stopping: 'Stopping...',
      stop: 'Stop DSH service', confirmStop: 'Confirm', cancel: 'Cancel',
      description: 'Independent session. Closing the page keeps the service running; stop it here or quit GoodBuddy.',
      stopWarning: 'Stopping disconnects this service and interrupts its requests.',
      stopped: 'Native client service stopped', failed: 'Could not open the native client'
    },
    experts: {
      general: 'General assistant',
      expertAuto: '{{name}} · Auto · {{model}}',
      autoWithModel: 'Auto · {{model}}',
      keywordRouting: 'Keyword',
      selecting: 'Selecting a role… · {{model}}',
      generalKeywordMissed: 'General assistant · Auto · No keyword match',
      generalUncertain: 'General assistant · Auto selection not used (low confidence) · {{model}}',
      generalSelectionFailed: 'General assistant · Auto selection failed · {{model}}',
      generalDescription: 'Default single assistant',
      team: 'Expert team (parallel)',
      teamDescription: 'Multiple experts collaborate in parallel',
      customDescription: 'Custom expert role'
    },
    voice: {
      stopRecording: 'Stop recording',
      cancel: 'Cancel speech recognition',
      serviceUnavailable: 'Speech recognition service unavailable',
      alreadyRunning: 'Another speech recognition is running. Try again shortly.',
      input: 'Voice input',
      stopAndRecognize: 'Stop recording and recognize speech',
      description: 'Convert speech to editable text before sending',
      unsupported:
        'Built-in speech recognition is unavailable. You can keep typing.',
      downloadingPack:
        'Downloading the offline speech pack. Dictation will start automatically.',
      transcribed: 'Speech converted to text. Edit it before sending.',
      localListening: 'Listening with local speech recognition',
      systemListening: 'Listening with the system speech service',
      startFailed: 'Could not start speech recognition. Check system speech settings.',
      microphoneUnavailable:
        'The microphone is unavailable. Check your recording device and permissions.',
      recording: 'Recording. Click the voice button again to recognize speech.',
      localRecognizing: 'Transcribing speech',
      noSpeech: 'No speech detected. Move closer to the microphone and try again.',
      cancelled: 'Speech recognition cancelled',
      localFailed: 'Speech recognition failed',
      permissionDenied:
        'Microphone access was denied. Allow GoodBuddy in system privacy settings.',
      recordingStartFailed: 'Could not start recording',
      preparing: 'Recording complete; preparing local recognition',
      serviceNotLoaded:
        'Local speech recognition did not load. Restart GoodBuddy and try again.',
      availabilityTimeout:
        'Checking the offline speech pack timed out. Check your connection and try again.',
      downloadTimeout:
        'Downloading the offline speech pack timed out. Check your connection and try again.',
      packDownloading:
        'The offline speech pack is still downloading. Try again shortly.',
      recordingCancelled: 'Voice recording cancelled',
      noRecording: 'No audio was recorded. Check your microphone and try again.',
      errors: {
        aborted: 'Speech recognition cancelled',
        audioCapture:
          'No microphone is available. Check your device and system input settings.',
        languageNotSupported:
          'The required offline speech pack is not available on this system.',
        network:
          'Electron online speech recognition is unavailable. Install the offline speech pack and try again.',
        noSpeech:
          'No speech was detected. Move closer to the microphone and try again.',
        permission:
          'Microphone access was denied. Allow GoodBuddy in system privacy settings.',
        phrasesNotSupported:
          'This speech recognition service does not support phrase enhancement.',
        badGrammar:
          'This speech recognition service cannot process the grammar configuration.',
        generic:
          'Speech recognition failed. Check your microphone and system speech settings.'
      }
    },
    knowledge: {
      select: 'Select knowledge bases, {{count}} enabled',
      title: 'Select knowledge bases for this conversation',
      scope: 'Retrieval scope for this conversation',
      documents: '{{count}} documents',
      modeLabel: 'Knowledge retrieval mode',
      auto: 'Model decides',
      always: 'Always retrieve first',
      autoDescription:
        'Let the model decide whether the current question needs knowledge.',
      alwaysDescription:
        'GoodBuddy searches the enabled knowledge bases before the model answers.'
    },
    hints: {
      configureRuntime: 'Configure an available model or Agent Runtime first.',
      imageGeneration:
        'Image model: describe a scene to generate an image that will appear here and be saved to Results.',
    },
    errors: {
      pasteImageType: 'Only JPEG, PNG, or WebP images can be pasted',
      pasteFilePath: 'Cannot read this clipboard file. Save it locally, then use Add attachment.',
      pasteImageSize: 'Pasted images cannot exceed 512 MB',
      addContext: 'Failed to add context'
    }
  },
  voiceSession: {
    reply: 'Voice reply',
    lookup: { searching: 'Searching conversations…', reading: 'Reading conversation…', completed: 'Conversation lookup complete', failed: 'Could not retrieve conversations. Try again.' },
    name: {
      assistant: 'Voice assistant',
      conversation: 'Voice conversation'
    },
    start: 'Start voice conversation',
    startDescription: 'Voice conversation: speak and the current Agent answers',
    startAssistant: 'Start the voice assistant: control GoodBuddy and other conversations by speaking',
    available: 'The voice assistant is ready. Click the headset icon at the top right of the window to start.',
    addressNeeded: 'The voice assistant is on. Its icon appears at the top right of the window once you enter a voice service address in its application settings.',
    endAssistant: '{{state}} Click to end the voice assistant.',
    running: '{{name}} in progress',
    conversationRunning: 'A voice conversation is in progress. End it before starting the voice assistant.',
    startFailed: '{{name}} could not start',
    saveFailed: 'Could not open the original conversation. The voice reply was not saved.',
    openConversation: 'Back to conversation',
    openAssistant: 'Open assistant conversation',
    openTarget: 'Open “{{title}}”',
    pageUnavailable: 'This page is not enabled. Enable it in the Store or in settings first.',
    action: {
      sent: 'Sent to “{{title}}”',
      queued: 'Queued in “{{title}}”',
      created: 'Created “{{title}}”',
      stopped: 'Stopped “{{title}}”'
    },
    mute: 'Mute',
    unmute: 'Unmute',
    interrupt: 'Interrupt',
    end: 'End',
    phase: {
      connecting: 'Connecting…',
      listening: 'Go ahead, speak',
      muted: 'Microphone muted',
      hearing: 'Listening…',
      transcribing: 'Transcribing…',
      thinking: 'Thinking…',
      speaking: 'Answering',
      'waiting-answer': 'Waiting for your answer on screen'
    },
    notice: {
      'answer-on-screen': 'Answer the Agent’s question in the conversation',
      'nothing-to-speak': 'Nothing in this answer can be read aloud. See the conversation.'
    },
    ended: {
      hidden: '{{name}} ended because the window was hidden',
      locked: '{{name}} ended because the screen was locked',
      suspended: '{{name}} ended because the computer went to sleep',
      failed: '{{name}} was interrupted',
      microphone: '{{name}} ended because the microphone was disconnected'
    }
  },
  notices: {
    brandingSaved: 'Branding saved',
    updateAvailable:
      'GoodBuddy {{version}} is available. View it in About & Updates.',
    startupUpdateCheckFailed:
      'Startup update check failed ({{source}}): {{error}}',
    updateCheckFailed: 'Version check failed',
    updateCheckNetwork:
      'Could not connect to the update source. Check your network or proxy and try again.',
    updateSources: {
      github: 'GitHub',
      mirror: 'Mirror node'
    },
    channelConversationAutomatic:
      'Channel conversations are created automatically when the client receives a new message',
    deleteConversationCancelFailed:
      'Could not stop the running task, so the conversation was not deleted',
    deleteConversationPersistenceFailed:
      'Could not delete the local conversation, so it was kept',
    deletedConversationBrowserCloseFailed:
      'Failed to close the browser for the deleted conversation',
    conversationCopied: 'Conversation copied to the clipboard',
    messageCopied: 'Response copied to the clipboard',
    clipboardUnavailable:
      'Cannot access the clipboard. Check your system permissions.',
    conversationExported: 'Conversation exported',
    conversationBranched: 'Branch created and opened',
    conversationBranchFailed:
      'Failed to create a conversation branch. Try again.',
    imageUnavailable: 'Image content is unavailable',
    imageDownloadStarted: 'Image download started',
    remoteConversationReadOnly:
      'Continue a remote conversation from its messaging app',
    sendFailed: 'Failed to send',
    stopFailed: 'Failed to stop generating. Try again.',
    projectNotLoaded: 'The current project has not loaded yet.',
    browserControlUnavailable:
      'The built-in browser has not loaded. Restart GoodBuddy.',
    browserStopFailed: 'Failed to stop the browser. Try again.',
    scheduleStarted: 'Scheduled task queued',
    conversationQueueReadFailed: 'Failed to read the send queue',
    conversationQueueReleaseFailed:
      'The message failed and could not be restored to the send queue',
    conversationQueueResumeFailed:
      'Failed to resume this conversation’s send queue',
    conversationPersistenceFailed:
      'Failed to save conversations. Check local storage.',
    conversationPinFailed: 'Could not update the conversation pin. Please try again.',
    activityHistoryPersistenceFailed:
      'Failed to save run history. Check local storage.',
    activityHistoryReadFailed: 'Failed to read run history',
    remoteConversationRefreshFailed:
      'Failed to refresh remote channel conversations',
    projectReadFailed: 'Failed to read projects',
    expertsReadFailed: 'Failed to read expert roles',
    appInfoReadFailed: 'Failed to read app information',
    workspaceChangesReadFailed: 'Failed to read workspace changes',
    tokenUsageReadFailed: 'Failed to read token usage',
    resultsRefreshFailed: 'Failed to refresh results',
    generatedImageReadFailed: 'Failed to read the generated image',
    remoteMessage: 'New message from {{channel}}',
    memoryReadFailed: 'Failed to read long-term memory',
    schedulesReadFailed: 'Failed to read scheduled tasks',
    taskHistoryReadFailed: 'Failed to read task history',
    attachmentDraftReadFailed: 'Failed to load the attachment draft',
    attachmentDraftSaveFailed: 'Failed to save the attachment draft',
    attachmentTargetNotEditable: 'The target conversation for attachments cannot be edited',
    noLocalProject: 'No local project available',
    projectCannotCreateConversation: 'This project cannot create conversations. Select a regular project first.',
    resultHistoryReadFailed: 'Failed to read result history',
    knowledgeReadFailed: 'Failed to read the local knowledge base',
    selectProject: 'Select a project first',
     heartbeatReadFailed: 'Failed to read Supervisor',
     heartbeatRefreshFailed: 'Failed to refresh Supervisor',
    heartbeatTaskPrompt:
       'Create an actionable plan from this Supervisor suggestion:',
    heartbeatTaskAdded:
      'Added “{{title}}” to the conversation. Review it before sending.',
    userStartedTask: 'User started a conversation task',
    conversationDeleted: 'The related conversation has been deleted',
    localDataCleared:
      'Local conversations, tasks, memory, automatic supervision data, automations, and knowledge indexes were cleared',
    selectKnowledgeBase: 'Select a knowledge base first',
    knowledgeGraphRebuilt: 'Knowledge graph extracted again',
    knowledgeSettingsUpdated: 'Knowledge base settings updated',
    knowledgeRebuildCompleted: 'Rebuilt {{count}} documents',
    knowledgeRebuildPartial:
      'Library rebuild was incomplete: {{rebuilt}} succeeded, {{failed}} failed',
    knowledgeRebuildNotRunning:
      'There is no active library rebuild to cancel',
    knowledgeTaskNotRunning:
      'This task has finished or cannot currently be cancelled',
    evidenceExcerpt: '{{source}}: {{excerpt}}'
  },
  markdown: {
    scrollableTable: 'Table, horizontally scrollable',
    mermaidDiagram: 'Mermaid diagram, horizontally scrollable',
    mermaidLoading: 'Rendering Mermaid diagram…',
    mermaidError:
      'The Mermaid diagram could not be rendered. Its source is shown below.',
    mermaidActions: 'Mermaid diagram actions',
    mermaidViewSource: 'View source',
    mermaidHideSource: 'Hide source',
    mermaidOpenViewer: 'Open large diagram',
    mermaidViewerTitle: 'Large Mermaid diagram',
    mermaidViewerHint:
      'Use the mouse wheel or buttons to zoom, and drag the canvas to pan.',
    mermaidViewerCanvas: 'Zoomable, pannable Mermaid diagram',
    mermaidZoomOut: 'Zoom out diagram',
    mermaidZoomIn: 'Zoom in diagram',
    mermaidResetZoom: 'Reset zoom',
    mermaidZoomLevel: 'Current zoom level',
    mermaidCloseViewer: 'Close large Mermaid diagram',
    mermaidExportPng: 'Export PNG',
    mermaidExporting: 'Exporting PNG…',
    mermaidExportError: 'Export failed. Click Export PNG to retry.',
    htmlPreview: 'HTML preview',
    htmlPreviewNotice:
      'Scripts and network access enabled',
    htmlPreviewFrame: 'HTML preview from the Agent reply',
    htmlActions: 'HTML preview actions',
    htmlViewSource: 'View source',
    htmlHideSource: 'Hide source',
    htmlOpenViewer: 'Full-screen preview',
    htmlViewerTitle: 'Full-screen HTML preview',
    htmlViewerFrame:
      'Full-screen HTML preview from the Agent reply',
    htmlCloseViewer: 'Close full-screen preview'
  }
} satisfies TranslationShape<typeof chineseApp>
