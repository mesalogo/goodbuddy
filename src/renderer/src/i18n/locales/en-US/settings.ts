import type { TranslationShape } from '../../resource-types'
import type { settings as chineseSettings } from '../zh-CN/settings'

export const settings = {
  conversationImages: {
    allow: 'Allow AI to invoke in conversations',
    description: 'When enabled, assistants with tool calling can use this model to generate and edit images. Editing support depends on the image protocol. Results are saved in the originating conversation.',
    callable: 'Conversation enabled',
    defaultBadge: 'Default image model',
    setDefault: 'Set as default image model',
    unavailable: 'The default image model is unavailable. Enable it or explicitly choose another image model.'
  },
  modelDownloadSources: {
    modelscope: 'ModelScope',
    'hugging-face': 'Hugging Face'
  },
  center: {
    title: 'Settings',
    description:
      'Manage models, Runtimes, platform capabilities, message channels, and local data.',
    close: 'Close settings',
    categoriesAriaLabel: 'Settings categories'
  },
  categoryGroups: {
    general: 'General',
    execution: 'Models and execution',
    extensions: 'Features and extensions',
    system: 'System'
  },
  categories: {
    appearance: {
      label: 'Appearance',
      navigationDescription: 'Theme, language, and branding',
      description: 'Theme, language, and brand customization'
    },
    platformFeatures: {
      label: 'Platform features',
      navigationDescription: 'Workspace features and navigation',
      description: 'Manage shortcuts, conversations, notifications, data security, the default workspace, and remote projects'
    },
    model: {
      label: 'Model connections',
      navigationDescription:
        'LLMs, embeddings, reranking, speech, and document recognition',
      description: 'Manage models, document recognition services, and credentials'
    },
    contextControl: {
      label: 'Context control',
      navigationDescription:
        'One context compaction line shared across Runtimes',
      description:
        'Manage the compaction threshold shared across Runtimes, plus the recent raw context budget and summary model'
    },
    documentParsing: {
      label: 'Document parsing',
      navigationDescription: 'Attachment and knowledge workflows, limits, and parsing tests',
      description:
        'Configure parsing workflows, page limits, and timeouts for chat attachments and knowledge imports'
    },
    toolEnvironment: {
      label: 'Tool execution environment',
      navigationDescription: 'Node.js, Python, and pip',
      description:
        'Chooses which node, npm, python, and pip local Runtimes, tool commands, and stdio MCP servers use. Terminals and remote Hosts are unaffected.'
    },
    sshHosts: {
      label: 'Hosts and remote execution',
      navigationDescription:
        'SSH hosts, identity verification, and connection probes',
      description:
        'Manage SSH hosts, pin host keys, and verify remote execution environments. Locally configured Skills and MCP servers do not apply to remote hosts.'
    },

    roles: {
      label: 'Roles and prompts',
      navigationDescription: 'Roles, descriptions, and system prompts',
      description: 'Roles, descriptions, and system prompts'
    },
    about: {
      label: 'About and updates',
      navigationDescription: 'Version checks and downloads',
      description:
        'Checks the selected official update source and never installs automatically'
    }
  },
  actions: {
    testing: 'Testing…',
    saveAndTestModel: 'Save and test model',
    saveAndTestRuntime: 'Save and test {{runtime}}',
    saving: 'Saving…',
    saveSettings: 'Save settings',
    testingParsing: 'Parsing…',
    select: 'Select',
    selectFile: 'Select file',
    clear: 'Clear',
    openConfigFile: 'Open config file',
    revealInFolder: 'Show in folder',
    openConfigDirectory: 'Open {{runtime}} config folder',
    detecting: 'Detecting…',
    redetectRuntime: 'Detect {{runtime}} again',
    addCustom: 'Add custom connection',
    deleteConnection: 'Delete connection',
    clearAfterSave: 'Clear after saving',
    clearCredential: 'Clear credential',
    done: 'Done',
    cancel: 'Cancel',
    clearing: 'Clearing…',
    clearLocalData: 'Clear local data'
  },
  unsaved: {
    close:
      'These settings have unsaved changes. Save them first, or confirm that you want to discard them before closing Settings.',
    navigation:
      'These settings have unsaved changes. Save them first, or confirm that you want to discard them before changing categories.',
    keepEditing: 'Keep editing',
    discardAndClose: 'Discard changes and close',
    discardAndNavigate: 'Discard changes and continue'
  },
  errors: {
    invalidModelUrl: 'Model connection “{{name}}” has an invalid endpoint URL. Enter a complete HTTP or HTTPS URL (up to 2048 characters).',
    readSettings: 'Could not load settings',
    detectRuntimes: 'Could not detect Agent Runtimes',
    readEmbeddingStatus: 'Could not load embedding model status',
    requireModelConnection: 'Configure at least one model connection',
    invalidModelRequestHeaders:
      'Custom request headers are invalid for “{{name}}”',
    invalidModelRequestBody:
      'The custom request body is invalid for “{{name}}”',
    invalidModelTokenLimits:
      'For “{{name}}”, the context window must be a whole number of at least 32000 and the maximum output a positive whole number',
    refreshEmbeddingAfterSave:
      'Settings were saved, but the vector model status could not be refreshed',
    speechModelsUnavailable:
      'Speech model services are not available in this version',
    saveSettings: 'Could not save settings',
    testModel: 'Model connection test failed',
    testRuntime: 'Runtime connection test failed',
    embeddingDiagnosticUnavailable:
      'Vector diagnostics are unavailable',
    testEmbedding: 'Vector model test failed',
    manageEmbeddingModel: 'Embedding model operation failed',
    selectFile: 'Could not select the file',
    openRuntimeConfig: 'Could not open the Runtime configuration',
    selectWorkspace: 'Could not select the workspace folder',
    retainModelConnection: 'Keep at least one model connection',
    clearLocalData: 'Could not clear local data',
    documentParsingUnavailable: 'Document parsing is unavailable',
    readDocumentParsing: 'Could not load document parsing settings',
    saveDocumentParsing: 'Could not save document parsing settings',
    testDocumentParsing: 'Document parsing test failed',
    manageDocumentOcrModel: 'OCR model operation failed'
  },
  notifications: {
    settingsSaved: 'Settings saved',
    connectionSucceeded: 'Connected: {{label}}',
    systemOneTestSucceeded: 'System One decision model connection test succeeded: {{label}}',
    modelGenerationTestSucceeded:
      'Real generation test passed: {{label}}',
    documentParsingSaved: 'Document parsing settings saved',
    documentParsingTestSucceeded: 'Document parsing test completed'
  },
  credentials: {
    none: 'Not configured',
    encrypted: 'Encrypted in secure system storage',
    environment: 'Provided by an environment variable',
    unreadable: 'Saved, but currently unreadable',
    configuredPlaceholder: 'Configured; leave blank to keep it',
    enterApiKey: 'Enter API Key',
    noAuthentication: 'No authentication',
    noAuthenticationDescription:
      'No authentication is required; no API Key will be sent',
    savedForConnection:
      'Authentication is currently disabled; the saved API Key remains stored with this connection'
  },
  runtime: {
    defaultProvider: 'Default Runtime',
    configCard: {
      title: '{{runtime}} configuration',
      fileLabel: 'Configuration file',
      pathAriaLabel: '{{runtime}} configuration file path',
      pathPlaceholder: 'Select a trusted local {{runtime}} configuration file',
      unsavedHint:
        'Save settings to open this file or reveal it in its folder.'
    },
    detection: {
      ready: 'Ready',
      notReady: 'Not ready · {{detail}}',
      unavailable: 'Not ready',
      detecting: 'Detecting…',
      notDetected: 'Not detected',
      statusLabel: 'Status:',
      pathLabel: 'Path:',
      versionLabel: 'Version:',
      detailLabel: 'Detection details:',
      details: {
        bundled: 'Bundled {{runtime}}{{versionSuffix}} is ready',
        configured: 'Custom {{runtime}}{{versionSuffix}} is ready',
        automatic:
          'Automatically detected {{runtime}}{{versionSuffix}}'
      }
    },
    workspace: {
      title: 'Default workspace',
      description:
        'Agents use this location only when the current project has no root folder',
      directoryLabel: 'Default workspace folder'
    },
    bundledDescription:
      'Bundled GoodBuddy Runtime that follows the text model connection by default',
    runtimeLabel: 'Runtime:',
    modelConfigurationLabel: 'Model configuration:',
    bundledRuntime: 'GoodBuddy bundled {{runtime}}',
    ownConfiguration: 'Use the {{runtime}} configuration',
    followGoodBuddy: 'Follow GoodBuddy · {{name}} ({{model}})',
    noCompatibleModel: 'No compatible text model is configured',
    permissions:
      'Available tools depend on the selected Runtime and settings. Tool calls are recorded in Activity.',
    customization: {
      title: 'Capabilities and defaults',
      description:
        'Configure this Runtime’s defaults and inspect its built-in capabilities. The inventory excludes Skills assigned by GoodBuddy and temporary MCP servers.',
      refresh: 'Refresh capability inventory',
      retry: 'Retry',
      loading: 'Loading capability inventory…',
      unsaved:
        'There are unsaved Runtime customization changes. Use “Save settings” at the top right to save everything together.',
      discard: 'Discard customization changes',
      unsavedClose:
        'Save or discard the Runtime customization changes before closing Settings.',
      enabled: 'Enabled',
      disabled: 'Disabled',
      errors: {
        load: 'Could not load capability inventory',
        save: 'Could not save Runtime customization'
      },
      inventory: {
        tabsAriaLabel: 'Capability inventory',
        agents: 'Agents',
        tools: 'Tools',
        skills: 'Skills',
        mcp: 'MCP',
        commands: 'Commands',
        rules: 'Rules',
        prompts: 'Prompts',
        resources: 'Resources',
        lsp: 'LSP',
        formatters: 'Formatters',
        empty: 'None detected',
        emptyDescription:
          'The current Runtime did not report any capabilities in this category.',
        unsupported: 'Not supported by this Runtime',
        toolsUnsupported:
          'This Runtime does not support static discovery of Tools',
        toolKind: {
          read: 'Read',
          write: 'File modification',
          shell: 'Command execution',
          network: 'Network access',
          agent: 'Agent orchestration',
          interaction: 'User interaction',
          other: 'Other'
        },
        toolSource: {
          runtime: 'Runtime built-in',
          plugin: 'Runtime plugin',
          mcp: 'MCP',
          skill: 'Skill',
          unknown: 'Unknown source'
        },
      },
      agentMode: {
        primary: 'Primary Agent',
        subagent: 'Subagent',
        all: 'Primary / subagent'
      },
      status: {
        connected: 'Connected',
        disabled: 'Disabled',
        failed: 'Failed',
        'needs-auth': 'Authentication required',
        unsupported: 'Unsupported',
        unknown: 'Unknown',
        error: 'Error',
        'not-loaded': 'Not loaded'
      },
      commandSource: {
        command: 'Runtime command',
        mcp: 'MCP prompt',
        skill: 'Skill command',
        runtime: 'Runtime'
      },
      context: {
        title: 'Context and compaction'
      },
      opencode: {
        defaultAgent: 'Default Agent',
        runtimeDefault: 'Let OpenCode choose',
        agentDescription:
          'Applies only to GoodBuddy-managed local OpenCode. A conversation can still select a different Agent.'
      },
      continue: {
        editorTitle: 'Continue configuration presets',
        editPreset: 'Edit configuration preset',
        noPresets: 'No presets',
        addPreset: 'Add preset',
        removePreset: 'Delete preset',
        defaultPreset: 'Default configuration preset',
        noDefaultPreset: 'Do not apply a GoodBuddy preset',
        newPreset: 'New Continue preset',
        presetName: 'Preset name',
        presetDescription: 'Preset description',
        rules: 'Rules',
        addRule: 'Add Rule',
        newRule: 'New Rule',
        newRuleContent:
          'Enter a rule that should apply to every request.',
        ruleName: 'Rule name',
        ruleContent: '{{name}} content',
        removeRule: 'Delete Rule {{name}}',
        prompts: 'Prompt templates',
        addPrompt: 'Add Prompt',
        newPrompt: 'New Prompt',
        newPromptContent:
          'Enter a Prompt that can be used from the chat composer.',
        promptName: 'Prompt name',
        promptDescription: '{{name}} description',
        promptDescriptionPlaceholder:
          'Optional description of when to use this Prompt',
        promptContent: '{{name}} content',
        removePrompt: 'Delete Prompt {{name}}',
        mergedRules: 'View {{count}} merged Rules',
        emptyPresetTitle: 'No Continue presets yet',
        emptyPreset:
          'Use “Add preset” above to create Rules and Prompt templates.'
      }
    },
    advanced: 'Advanced settings',
    sourceLegend: 'Model configuration source',
    followRecommended: 'Follow the global default model',
    goodBuddyModelSource: 'Use a GoodBuddy model connection',
    goodBuddyConnection: 'GoodBuddy model connection',
    pinConnectionDescription:
      'You can pin this Runtime to another GoodBuddy text model connection.',
    incompatibleSuffix: ' (incompatible)',
    serverAddress: 'Server address',
    bundledProgramPlaceholder: 'Leave blank to use the bundled GoodBuddy program',
    customBinaryWarning:
      'A custom {{runtime}} executable runs with your user permissions. Select only a trusted file.',
    opencode: {
      title: 'OpenCode Agent',
      recommendation:
        'Following the GoodBuddy model is recommended. Use OpenCode configuration only when you need its native models, plugins, or MCP configuration.',
      advancedDescription:
        'Most users do not need to change these options. Use them to set a Runtime-owned configuration file or override the bundled program and service.',
      followDescription:
        'Generates a secure runtime configuration automatically, with no Runtime configuration file to maintain.',
      ownDescription:
        'For advanced users who need native models, plugins, or MCP configuration.',
      configDescription:
        'GoodBuddy does not open or expose generated runtime configuration. This section manages only the local file you explicitly select.',
      externalServerWarning:
        'Models, plugins, and tools for an external OpenCode Server are managed by that server. Local configuration files and request-authorized local knowledge base tools are not sent to it.',
      serverAriaLabel: 'OpenCode Server address',
      serverPlaceholder: 'Leave blank to use the bundled local service',
      serverDescription:
        'When blank, GoodBuddy starts its bundled local OpenCode service. No installation or address is required.',
      binaryPath: 'OpenCode executable path'
    },
    continue: {
      title: 'Continue CLI',
      recommendation:
        'Following the GoodBuddy model is recommended. Use Continue configuration only when you need its native models, rules, or MCP configuration.',
      advancedDescription:
        'Most users do not need to change these options. Use them to set a Runtime-owned configuration file or override the bundled program.',
      followDescription:
        'Generates a secure temporary runtime configuration and deletes it when the task ends.',
      ownDescription:
        'For advanced users who need native models, rules, or MCP configuration.',
      configDescription:
        'GoodBuddy does not open or expose runtime configuration containing temporary credentials. This section manages only the local file you explicitly select.',
      binaryPath: 'Continue executable path',
      missingConfigWarning:
        'Continue remains unavailable without a configuration file and will not load a remote default model anonymously.'
    },
    model: {
      title: 'Direct model',
      description: 'GoodBuddy calls the model connection directly',
      runtime: 'GoodBuddy direct',
      recommendation:
        'The direct model has no separate Runtime program. Manage models and credentials in Settings → Model connections, and context compression in Settings → Context control.'
    },
    pi: {
      title: 'Pi',
      description: 'Local coding agent · uses GoodBuddy model connections',
      recommendation:
        'Pi only uses GoodBuddy model connections and does not read your own ~/.pi configuration. It follows the recommended connection unless you pin one.',
      connectionDescription:
        'Supports OpenAI Chat Completions, OpenAI Responses, and Anthropic Messages connections.',
      terminalNote:
        '“Open in terminal” needs a standard Node.js 22.19 or newer from the local tool environment; check it in Settings → Tool environment.',
      unsupportedNote:
        'Pi has no todo list, subagents, or structured questions, and does not run projects on remote Hosts.'
    },
    manageModelConnections: 'Manage model connections',
    deepseekHarness: {
      selectorLabel: 'DeepSeek Harness (Preview)',
      title: 'DeepSeek Harness',
      previewDescription: 'Developer preview · OpenAI / Anthropic protocols',
      description:
        'GoodBuddy maintains the fixed Host and control protocol internally and uses pinned Harness libraries underneath. The Runtime can use enabled tools and DSH plugin capabilities. Cancellation and workspace boundaries remain in place.',
      platformSource: 'Administrator environment, then GoodBuddy fallback',
      environmentSource:
        'This option resolves to the administrator preset: {{model}}.',
      platformFallback:
        'No complete administrator preset; actual fallback in saved settings: {{name}} · {{model}}.',
      platformNoFallback:
        'No available administrator preset or compatible GoodBuddy connection.',
      platformSourceUnavailable:
        'Model source information is unavailable. Reload settings.',
      platformDraftFallback:
        'Draft compatible candidate (not saved): {{name}} · {{model}}. Saving resolves the source again against the administrator environment.',
      platformDraftNoFallback:
        'The unsaved draft has no compatible fallback connection.',
      followDescription:
        'Uses the GoodBuddy model connection selected below and ignores the administrator preset.',
      ownDescription:
        'Uses the deployment’s complete model URL, model name, and API key first; without a complete preset it falls back to the compatible GoodBuddy default, then the first compatible connection.',
      connectionNote:
        'Connections must use API-key authentication over OpenAI Chat Completions, OpenAI Responses, or Anthropic Messages. Harness user profiles and configuration files are not loaded.',
      advancedDescription:
        'This Runtime always uses GoodBuddy’s bundled, version-pinned Host and does not load user profiles or custom Hosts. GoodBuddy manages enabled marketplace plugins and loads them with the Host.',
      marketplace: {
        title: 'DSH plugin marketplace',
        previewDescription: 'Preview · public npm registry',
        switch: {
          aria: 'Enable the DSH plugin marketplace',
          enabled: 'On',
          disabled: 'Off'
        },
        disabledDescription:
          'The plugin marketplace is off by default. Turn it on to connect to the public npm catalog and show its management interface. Turning off the marketplace does not disable or uninstall existing plugins.',
        permissionNotice:
          'Third-party install scripts, initialization code, and tools run with your user permissions. Enabled plugins provide their tools to the Runtime. Install only packages you trust.',
        refresh: 'Refresh',
        refreshAria: 'Refresh the DSH plugin marketplace',
        searchLabel: 'Search plugins',
        searchPlaceholder:
          'Filter by name, package, description, or license',
        retry: 'Try again',
        loading: 'Loading the plugin catalog…',
        catalogUnavailable:
          'Could not refresh the npm plugin catalog: {{detail}}. Installed plugins remain manageable.',
        results: 'Showing {{shown}} of {{total}} plugins',
        noResults: 'No plugins match your search.',
        empty: 'No DSH plugins were found in the public npm registry.',
        refineSearch:
          'Only the first {{count}} plugins are shown. Refine your search to see others.',
        notInCatalog:
          'This installed plugin is not currently in the npm marketplace catalog.',
        installed: 'Installed',
        enabled: 'Enabled',
        disabled: 'Disabled',
        enableAria: 'Enable {{name}}',
        install: 'Install and enable',
        update: 'Update to {{version}}',
        installing: 'Installing…',
        installConfirmationTitle: 'Install {{name}}',
        installConfirmation:
          'npm runs install scripts declared by this package and its dependencies. After installation, plugin initialization code runs when DeepSeek Harness starts.',
        trustConfirmation:
          'I trust {{package}} and understand that its code runs with my user permissions.',
        confirmInstall: 'Confirm install',
        cancel: 'Cancel',
        remove: 'Remove',
        removeAria: 'Remove {{name}}',
        confirmRemove: 'Confirm removal',
        removeMessage:
          'Remove {{name}} and its GoodBuddy-managed files?',
        startupFailure:
          'The plugin failed on its last startup and was disabled automatically. Check its configuration or version before enabling it again.',
        configuration: {
          open: 'Configure',
          close: 'Close configuration',
          label: '{{name}} configuration JSON',
          help: 'Save a JSON object and restart the current Runtime to pass it to the plugin.',
          save: 'Save configuration',
          invalid: 'Configuration must be a valid JSON object.'
        },
        errors: {
          unavailable:
            'The DSH plugin marketplace is unavailable in this version',
          readFailed: 'Could not load the DSH plugin marketplace',
          operationFailed: 'The DSH plugin operation failed'
        },
        notifications: {
          marketplaceEnabled: 'Enabled the DSH plugin marketplace',
          marketplaceDisabled: 'Disabled the DSH plugin marketplace',
          installed: 'Installed and enabled {{name}}',
          updated: 'Updated {{name}}',
          enabled: 'Enabled {{name}}',
          disabled: 'Disabled {{name}}',
          configured: 'Saved the configuration for {{name}}',
          removed: 'Removed {{name}}'
        }
      }
    }
  },
  documentParsing: {
    recognition: {
      source: 'OCR source',
      savedSource: 'Saved source: {{source}}',
      title: 'Document recognition',
      manage: 'Manage models',
      current: 'Current model: {{name}} · Source: {{source}}',
      local: 'Local model',
      remote: 'Remote service'
    },
    loading: 'Loading…',
    status: {
      title: 'Runtime status',
      description: 'Capabilities currently available on this device',
      available: 'Available',
      unavailable: 'Unavailable',
      verified: 'Verified',
      native: 'Native document parsing',
      nativeDetail:
        'Text, HTML, text PDFs, and modern Office documents',
      conversion: 'Legacy Office conversion',
      conversionUnavailable:
        'Not implemented yet; DOC, XLS, and PPT are currently unavailable',
      localOcr: 'Local OCR',
      localOcrModel: 'Current OCR: {{name}}',
      ocrReady:
        'The model is installed, SHA-256 verified, and available offline',
      ocrUnavailable:
        'The model is not installed or failed verification. Get it from the current model download source.',
      partialNotice:
        'Basic document parsing is available. Legacy Office conversion is not implemented yet; scenario modes can use local OCR for scanned PDFs.'
    },
    workflows: {
      title: 'PDF parsing modes',
      description:
        'Choose how each scenario handles PDF text layers and scanned pages',
      chat: 'Chat and artifact files',
      knowledge: 'Knowledge imports',
      testChat: 'Test chat and artifact mode',
      testKnowledge: 'Test knowledge mode',
      unsavedNotice:
        'There are unsaved changes. Save them before testing the active mode.',
      chatOptions: {
        auto: 'Automatic recognition (recommended)',
        fastText: 'Text layer only',
        highFidelity: 'OCR every page'
      },
      chatDescriptions: {
        auto:
          'Chat attachments and artifact PDFs prefer the text layer and use OCR only on pages without useful text.',
        fastText:
          'Chat attachments and artifact PDFs use only the text layer. Scanned documents may be unreadable.',
        highFidelity:
          'Run OCR on every PDF page. This is slower.'
      },
      knowledgeOptions: {
        completeIndex: 'Automatic recognition (recommended)',
        fastIndex: 'Text layer only',
        highFidelity: 'OCR every page'
      },
      knowledgeDescriptions: {
        'complete-index':
          'Prefer the PDF text layer and use OCR only on pages without useful text.',
        'fast-index':
          'Use only the PDF text layer. Scanned pages are not indexed.',
        'high-fidelity':
          'Run OCR on every PDF page before chunking and indexing. This is slower.'
      }
    },
    ocr: {
      title: 'OCR recognition',
      description:
        'Install a local model on demand to recognize scanned PDFs on this device',
      modelSelector: 'Current OCR model',
      modelSelectorDescription:
        'This saved model is used for chat attachments and knowledge imports.',
      pendingSelection:
        'This model selection is not active yet. Save settings to switch.',
      installedOption: 'Installed',
      downloadableOption: 'Available to download',
      sourceUnavailableOption: 'Unavailable from current source',
      unavailableOption: 'Unavailable in this version',
      openModelsDirectory: 'Open model folder',
      storagePrefix: 'Models are installed on demand in',
      storageSuffix:
        ' and can be exported as ZIP archives for offline devices.',
      downloadSource: 'Current model download source: {{source}}',
      recommended: 'Recommended',
      quality: {
        label: 'Quality: {{value}}',
        values: {
          basic: 'Basic',
          balanced: 'Balanced',
          high: 'High'
        }
      },
      speed: {
        label: 'Speed: {{value}}',
        values: {
          fast: 'Fast',
          balanced: 'Balanced',
          slow: 'Slow'
        }
      },
      languages: {
        中文: 'Chinese',
        英语: 'English',
        '50 种语言': '50 languages'
      },
      catalog: {
        'pp-ocrv6-tiny': {
          displayName: 'PP-OCRv6 Tiny',
          description:
            'The official lightweight PaddleOCR Chinese model for local CPU recognition of scanned PDFs and images.'
        },
        'pp-ocrv6-small': {
          displayName: 'PP-OCRv6 Small',
          description:
            'The official PaddleOCR 50-language model balancing recognition quality, speed, and local resource use.'
        },
        'pp-ocrv6-medium': {
          displayName: 'PP-OCRv6 Medium',
          description:
            'The official high-quality PaddleOCR 50-language model with slower recognition, higher memory use, and greater latency.'
        }
      },
      installed: 'Installed and verified',
      download: 'Download',
      downloadAndSelect: 'Download and enable',
      importZip: 'Import ZIP',
      exportZip: 'Export ZIP',
      delete: 'Delete',
      confirmDelete: 'Confirm delete',
      cancel: 'Cancel',
      openRepository: 'Open {{source}}',
      openDownloadSourceSettings: 'Model download source',
      catalogUnavailable:
        'No OCR model catalog is available in this version.',
      selectedModelUnavailable:
        'The saved OCR model is unavailable in this version. Select and install another model above.',
      installBeforeSelecting:
        'Download or import this model first. It will become the current model after installation.',
      sourceUnavailableDescription:
        '{{source}} does not currently provide the complete verified files for this model. You can still import a ZIP archive or click Model download source to change sources.',
      privacyNotice:
        'OCR is enabled only when required by the scenario modes above. It always runs locally through ONNX Runtime WebAssembly and never uploads documents.',
      operations: {
        preparing: 'Preparing model files',
        downloading: 'Downloading from {{source}}',
        importing: 'Importing model ZIP',
        installing: 'Verifying and installing'
      },
      accessibility: {
        downloadModel: 'Download {{name}}',
        importModelZip: 'Import {{name}} from a ZIP archive',
        exportModelZip: 'Export {{name}} as a ZIP archive',
        deleteModel: 'Delete {{name}}',
        cancelOperation: 'Cancel {{name}} operation',
        downloadProgress: '{{name}} download progress',
        openRepository: 'Open the {{source}} page for {{name}}'
      },
      notifications: {
        installed: '{{name}} installed',
        installedAndSelected:
          '{{name}} installed and selected as the current model',
        importedZip: '{{name}} imported from ZIP',
        importedAndSelected:
          '{{name}} imported and selected as the current model',
        exportedZip: '{{name}} exported as ZIP',
        removed: 'OCR model deleted'
      }
    },
    advanced: {
      title: 'Advanced parsing settings',
      maximumPages: 'Maximum OCR pages per document',
      timeout: 'OCR time budget per page (seconds)',
      description:
        'The page limit counts only pages actually sent to OCR. Parsing stops if one page exceeds its time budget.'
    },
    diagnostic: {
      title: 'Parsing test result',
      file: 'File',
      format: 'Format',
      method: 'Method',
      pages: 'Pages',
      ocrPages: 'OCR pages',
      characters: 'Extracted characters',
      duration: 'Duration',
      preview: 'Text preview',
      warnings: 'Warnings',
      methods: {
        native: 'Native parsing',
        ocr: 'Local OCR',
        mixed: 'Native parsing and OCR'
      },
      close: 'Close result'
    },
    result: {
      tabsLabel: 'Parse result',
      loading: 'Loading parse result',
      loadFailed: 'Failed to load the parse result',
      reload: 'Reload',
      completeness: {
        complete: 'Parsed',
        partial: 'Partially parsed',
        'images-only': 'Images only, no text to send'
      },
      openOriginal: 'Open original file',
      originalUnavailable: 'Original file unavailable',
      textTab: 'Text',
      imagesTab: 'Images ({{total}})',
      detailsTab: 'Details',
      imageCounts: '{{saved}} saved · {{missing}} not saved',
      noImages:
        'No images were extracted from this result. The native parser may extract text only.',
      slideImageTitle: 'Slide {{page}} · Image {{index}}',
      pageImageTitle: 'Page {{page}} · Image {{index}}',
      imageOnPage: 'Image on page {{page}}',
      imageNotSaved: 'Image on page {{page}} was not saved',
      viewInImagesTab: 'Image on page {{page}} · View in images',
      imageUnavailable: 'Image asset unavailable',
      loadingImage: 'Loading image',
      imageLoadFailed: 'Failed to load the image',
      retryImage: 'Retry loading the image',
      originalLoadFailed: 'Failed to load the original image',
      viewLargeImage: 'View full-size image: {{location}}',
      locateInText: '{{location}} · View in text',
      selectImage: 'Select image on page {{page}} of {{file}}',
      inDraft: 'Already in this conversation draft',
      removeFromDraft: 'Remove from draft',
      removeFailed: 'Failed to remove',
      parsedAt: 'Parsed at',
      duration: 'Duration',
      seconds: '{{value}} s',
      confidence: 'Confidence',
      notProvided: 'Not provided',
      confidenceItem: '{{locator}}: {{value}}',
      itemSeparator: '; ',
      restructure: 'Cross-page restructuring',
      restructureChanged: 'Changes returned. Check the source mapping warnings.',
      restructureUnchanged: 'No changes observed',
      restructureNotRequested: 'Not requested',
      savedSettingsNote:
        'The configuration saved at parse time is shown below. Omitted advanced options use the service defaults, and their actual values were not provided.',
      parseWarnings: 'Parse warnings',
      addToDraft: 'Add to conversation draft',
      selectConversation: 'Select a conversation to add',
      projectUnavailable: 'Project unavailable',
      noProject: 'No project',
      selectionSummary: '{{pending}} to add · {{attached}} already in draft',
      imagesAdded: 'Images added to the conversation draft: {{title}}',
      addImagesFailed: 'Failed to add images',
      adding: 'Adding',
      addSelected: 'Add selected images',
      conversationsLoadFailed: 'Failed to load conversations',
      draftLoadFailed: 'Failed to load the draft',
      createConversationFailed: 'Failed to create the conversation',
      newTargetConversation: 'New target conversation',
      goToConversation: 'Go to conversation'
    },
    preview: {
      trigger: 'View parse result',
      triggerNamed: 'View parse result: {{name}}',
      dialogLabel: 'Parse result: {{name}}',
      close: 'Close parse preview'
    },
    attachmentStatus: {
      parsing: 'Parsing',
      original: 'Original file only',
      skipped: 'Parsing skipped. Original file only.',
      failed: 'Parsing failed. Original file only.',
      interrupted: 'Parsing interrupted. Original file only.',
      complete: 'Parsed',
      partial: 'Partially parsed. Check the warnings.',
      'images-only': 'No text to extract. Original file only.',
      textMode: 'Sends extracted text only. The original image is kept.',
      imageMode: 'Image input',
      imageUnsupported: 'Original only · Model can’t see it',
      imageUnconfirmed: 'Image input unconfirmed'
    },
    attachmentActions: {
      more: 'More attachment actions',
      moreNamed: 'More attachment actions: {{name}}',
      menuLabel: 'Attachment actions: {{name}}',
      readingSource: 'Reading the saved parsing source',
      sourceHttp: 'Parsing source: HTTP PaddleOCR-VL (remote service)',
      sourceLocal: 'Parsing source: Local OCR',
      sourceReadFailed:
        'Failed to read the source. Actions still use the saved parsing settings.',
      openOriginal: 'Open original file: {{name}}',
      editInDocumentTab: 'Edit in document tab',
      extractText: 'Extract image text: {{name}}',
      reparse: 'Reparse with current settings: {{name}}',
      sendOriginal: 'Send the original image instead: {{name}}',
      copyAndExtract: 'Add to current draft and extract text: {{name}}',
      copyAndReparse: 'Add to current draft and reparse: {{name}}',
      copiedToDraft:
        'Parsed with current settings and added to the target conversation draft',
      openSettings: 'Open document parsing settings',
      skipParsing: 'Skip parsing and send the original only',
      skipParsingNamed: 'Skip parsing: {{name}}',
      retryParsing: 'Parse again',
      retryParsingNamed: 'Parse again: {{name}}',
      processing: 'Processing attachment',
      cancelParsing: 'Cancel parsing',
      actionFailed: 'Attachment action failed'
    },
    queuedAttachments: {
      dialogLabel: 'Attachments at enqueue time',
      help:
        'This shows the content at enqueue time. To change the attachments, restore the whole input to the draft first.',
      close: 'Close attachment preview',
      loadFailed: 'Failed to load queued attachments',
      loading: 'Loading attachments',
      empty: 'This input has no attachments.',
      viewImage: 'View image {{name}}'
    },
    test: {
      run: 'Test parsing',
      running: 'Testing parsing',
      menuLabel: 'Choose a test scenario',
      fileRunning: 'Parsing the test file',
      cancel: 'Cancel parsing'
    },
    httpStatus: {
      configured: 'Configured',
      notConfigured: 'Not configured',
      detail:
        'Remote OCR. Test parsing with a real file. This is independent of local model installation.'
    },
    ocrErrors: {
      idleReleased: 'Idle local OCR resources were released',
      parseFailed: 'Local OCR parsing failed',
      pageTimeout: 'Local OCR timed out on a page',
      modelSwitched: 'The local OCR model was switched',
      serviceUnavailable: 'Document parsing service unavailable',
      loadTimeout: 'Timed out loading the local OCR model. Try again.',
      workerError: 'Local OCR worker error',
      modelMismatch: 'The local OCR model does not match the request',
      initFailed: 'Local OCR initialization failed',
      loadBusy: 'OCR is still processing a task. Wait for it to finish before loading.',
      releaseBusy:
        'OCR still has active or queued tasks, so the shared worker cannot be released. Wait for the tasks to finish.',
      released: 'The OCR model was released by the user',
      cancelled: 'Local OCR parsing was cancelled',
      closed: 'The local OCR service was closed'
    },
    ocrWarnings: {
      pageNoText: 'No text detected on page {{pageNumber}}',
      imageNoText: 'No text detected in the image'
    },
    httpOcr: {
      title: 'HTTP PaddleOCR-VL',
      help:
        'Pages or images that need OCR are sent to this service. Fast text mode does not upload automatically. Explicit image text extraction still uses this service.',
      serviceUrl: 'Service URL',
      authentication: 'Authentication',
      authNone: 'None',
      authBearer: 'Bearer API Key',
      credentialSaved: 'Credential saved. Leave blank to keep it.',
      credentialMissing: 'No credential configured',
      clearOnSave: 'Clear credential on save',
      checkOk:
        'The service is reachable. Test parsing with a real file. Checked at: {{time}}',
      checkFailed: 'Connection check failed',
      checking: 'Checking connection',
      check: 'Check connection',
      advancedTitle: 'HTTP advanced settings',
      advancedNote:
        'Advanced capabilities depend on the service deployment. A declared API field does not mean the model is installed or the result has been verified.',
      contentFilter: 'Content filter',
      restoreDefaults: 'Restore defaults',
      filterHelp:
        'Choose the content to keep directly. Editing switches to custom filtering.',
      keepLabel: 'Keep {{label}}',
      contentLabels: {
        header: 'Header text', header_image: 'Header image', footer: 'Footer text',
        footer_image: 'Footer image', number: 'Page number', footnote: 'Footnote', aside_text: 'Aside text'
      },
      booleanOptions: {
        useDocOrientationClassify: 'Orientation classification', useDocUnwarping: 'Page dewarping',
        useLayoutDetection: 'Layout detection', useChartRecognition: 'Chart recognition',
        useSealRecognition: 'Seal recognition', useOcrForImageBlock: 'OCR for image blocks',
        prettifyMarkdown: 'Prettify Markdown', showFormulaNumber: 'Show formula numbers',
        formatBlockContent: 'Format block content', mergeLayoutBlocks: 'Merge layout blocks', layoutNms: 'Layout non-maximum suppression'
      },
      optionDefault: 'Service default',
      optionOn: 'On',
      optionOff: 'Off',
      timeout: 'HTTP request timeout (s)',
      generationTitle: 'Layout and generation parameters',
      generationNote:
        'Leave blank to use the service default. The actual bounds and effects of API fields must be tested against your deployment.',
      numericOptions: {
        layoutThreshold: 'Layout detection threshold', layoutUnclipRatio: 'Layout unclip ratio',
        repetitionPenalty: 'Repetition penalty', temperature: 'Sampling temperature', topP: 'Top P',
        minPixels: 'Minimum pixels', maxPixels: 'Maximum pixels', maxNewTokens: 'Maximum output tokens'
      },
      textOptions: { promptLabel: 'Prompt label', layoutMergeBboxesMode: 'Bounding box merge mode' },
      layoutShape: 'Layout shape',
      restructureOptions: { mergeTables: 'Merge cross-page tables', relevelTitles: 'Adjust heading levels' },
      restructureNote:
        'Cross-page restructuring adds requests. Merge results are not verified on the current deployment yet. When a source cannot be mapped, it reports the page as unfinished and keeps per-page results.'
    }
  },
  model: {
    typeAriaLabel: 'Model type',
    types: {
      llm: {
        label: 'LLM model',
        description:
          'Configure model connections for conversation, reasoning, and image generation.'
      },
      embedding: {
        label: 'Embedding model',
        description:
          'Configure the embedding model used for knowledge base semantic retrieval and GraphRAG.'
      },
      rerank: {
        label: 'Rerank model',
        description:
          'Configure learned relevance reranking for knowledge retrieval candidates.'
      },
      speech: {
        label: 'Voice input',
        description:
          'Select an installed model and save Settings to apply it; models can be downloaded or moved offline with ZIP archives.'
      }
    },
    profile: {
      seededDefaultName: 'Default model',
      copy: 'Copy connection',
      copyAriaLabel: 'Copy model connection {{name}}',
      copySuffix: ' (copy {{index}})',
      copyDescription: 'Copy the current configuration and API key; changes take effect when saved',
      credentialCopyPending: 'The source API key will be copied on save',
      advanced: 'Advanced settings',
      generatedName: 'Model connection {{count}}',
      title: 'LLM model connections',
      description:
        'Supports OpenAI Responses, Anthropic Messages, and OpenAI-compatible Chat Completions. Image models use the separate OpenAI Images Generations protocol. “Save and test model” sends a real text or image generation request and may incur provider usage charges.',
      listAriaLabel: 'Model connection list',
      listTitle: 'Connections',
      editAriaLabel: 'Edit model connection {{name}}',
      defaultBadge: 'Default',
      imageBadge: 'Image',
      detail: 'Connection details',
      defaultConnection: 'Default connection',
      imageGeneration: 'Image generation',
      deleteAriaLabel: 'Delete model connection {{name}}',
      name: 'Name',
      endpoint: 'Model API URL',
      model: 'Model',
      protocol: 'API protocol',
      protocolAriaLabel: 'API protocol for {{name}}',
      openAiCompatibleProtocol: 'OpenAI-compatible Chat Completions',
      imageProtocol: 'OpenAI Images Generations (image generation)',
      systemOneProtocol: 'System One decision model',
      decisionModelBadge: 'Decision model',
      roleSelectionBadge: 'Role selection', roleSelectionBadgeTitle: 'Selects the conversation role automatically',
      useForRoleSelection: 'Use for role selection', useForRoleSelectionHint: 'Takes effect after role routing is enabled',
      authentication: 'Authentication',
      authenticationAriaLabel: 'Authentication for {{name}}',
      supportsImageInput: 'Supports image input',
      supportsImageInputDescription:
        'When enabled, GoodBuddy can send image context to this model connection.',
      contextWindow: 'Context window (optional)',
      contextWindowDescription:
        'Enter the token count directly, for example 200000, of at least 32000. Leave blank when unknown. This value is used only for GoodBuddy local budget calculations.',
      maximumOutput: 'Anthropic maximum output',
      maximumOutputDescription:
        'The Anthropic Messages protocol requires this value on every request. Enter the token count directly, for example 32000, as a positive whole number; leave blank to use 32000. It limits only one model response, not tool rounds or cumulative usage.',
      reasoning: {
        label: 'Thinking level',
        description: 'Choose the default thinking level for this model connection. “Auto” does not add a thinking parameter.',
        unrecognized: 'Model not recognized; using automatic mode. You can configure it in the advanced request body.',
        runtimeHint: 'This setting applies to direct model calls and Runtimes sharing this connection.',
        level: { auto: 'auto', none: 'off', low: 'low', medium: 'medium', high: 'high', xhigh: 'very high', max: 'maximum' }
      },
      imageQuality: 'Image quality',
      imageQualityAriaLabel: 'Image quality for {{name}}',
      quality: {
        auto: 'Auto',
        low: 'Low',
        medium: 'Medium',
        high: 'High'
      },
      imageQualityDescription:
        'Used only for OpenAI-compatible image generation requests.',
      requestHeaders: 'Custom request headers',
      requestHeadersDescription:
        'Enter a JSON object whose values are strings. Direct requests, Continue, OpenCode, and DeepSeek Harness use these headers where natively supported. Authentication, protocol, and Runtime headers take precedence.',
      requestHeadersInvalid:
        'Enter a valid JSON object with string values and no reserved authentication or transport headers.',
      requestBody: 'Custom request body',
      requestBodyDescription:
        'Enter a JSON object for a top-level shallow merge. Direct requests and Continue support it, and the model gateway supports managed remote OpenCode. Local OpenCode and DeepSeek Harness ignore it. Runtime model, message, tool, and streaming fields take precedence.',
      requestBodyInvalid:
        'Enter a valid JSON object without reserved model, message, tool, streaming, or transport fields.',
      requestCustomizationWarning:
        'Do not enter API keys or other secrets here. These values are saved as ordinary connection settings; use the API Key field above for credentials.',
      compatibilitySummary:
        'Direct model: {{directCapability}} · Continue: {{continueCompatibility}} · OpenCode: {{openCodeCompatibility}} · DeepSeek Harness: {{deepseekHarnessCompatibility}}',
      textChat: 'Text chat',
      compatible: 'Compatible',
      incompatible: 'Incompatible',
      incompatibleImageProtocol:
        'Incompatible (image generation protocol is unsupported)',
      incompatibleHarnessProtocol:
        'Incompatible (requires Chat Completions, an API key, and an HTTP/HTTPS endpoint)',
      secureStorageWarning:
        'Secure system key storage is unavailable. Use an environment variable to avoid storing an API Key in plaintext.'
    },
    test: {
      title: 'Model connection test',
      status: {
        running: 'Testing…',
        cancelling: 'Stopping…',
        succeeded: 'Test passed',
        failed: 'Test failed',
        cancelled: 'Stopped'
      },
      request: 'Request',
      prompt: 'Prompt',
      response: 'Response',
      firstToken: 'First token',
      kindText: 'text',
      kindReasoning: 'reasoning',
      complete: 'Complete',
      total: 'total {{duration}}',
      tokens: 'in {{input}} / out {{output}} tokens',
      reply: 'Reply',
      reasoning: 'Reasoning',
      reasoningCharacters: '{{count}} characters',
      failed: 'Failed',
      phase: {
        connect: 'connecting',
        'first-token': 'waiting for first token',
        stream: 'receiving output'
      },
      waiting: {
        request: 'Preparing request…',
        response: 'Waiting for response…',
        'first-token': 'Waiting for first token…',
        stream: 'Receiving output…'
      },
      copy: 'Copy log',
      copied: 'Copied to the clipboard',
      copyFailed: 'Copy failed: the clipboard is unavailable',
      stop: 'Stop test',
      stopping: 'Stopping…',
      cancelled: 'Stopped',
      cancelledByUser: 'Stopped by the user; the request was aborted',
      dismiss: 'Close'
    },
    embedding: {
      title: 'Embedding model connection',
      description:
        'Manage built-in local inference and OpenAI-compatible embedding connections',
      enabled: 'Enable embedding model',
      addConnection: 'Add embedding connection',
      newConnectionName: 'Embedding connection',
      connectionName: 'Connection name',
      authentication: 'Authentication',
      noAuthentication: 'No authentication',
      endpoint: 'Embedding API URL',
      endpointDescription:
        'Enter the complete OpenAI-compatible Embeddings endpoint.',
      modelName: 'Model name',
      builtinDataLocation:
        'Local knowledge chunks → GoodBuddy local inference process → local SQLite',
      builtinUnavailable:
        'Model artifacts have not completed release validation and cannot be installed yet',
      optionalApiKey: 'API Key (optional)',
      optionalApiKeyPlaceholder:
        'Leave blank for a local service without authentication',
      installed: 'Installed and verified',
      notInstalled: 'Not installed',
      progress: 'Installing… {{percent}}%',
      removeBuiltin: 'Remove local model {{name}}',
      privacyDescription:
        'Only chunks from enabled knowledge bases are sent to this endpoint. The API Key is encrypted in secure system storage. If the embedding service fails, retrieval falls back to FTS5 and the evidence graph.'
    },
    rerank: {
      title: 'Rerank model connection',
      description:
        'Uses a Cohere-compatible Rerank API to improve knowledge retrieval ordering',
      enabled: 'Enable learned reranking',
      endpoint: 'Rerank API URL',
      endpointDescription:
        'Enter the complete Cohere-compatible Rerank endpoint.',
      modelName: 'Model name',
      optionalApiKey: 'API Key (optional)',
      optionalApiKeyPlaceholder:
        'Leave blank for a local service without authentication',
      privacyDescription:
        'Only retrieval queries and candidate knowledge chunks are sent to this endpoint. The API Key is encrypted in secure system storage. If reranking fails, the original retrieval order is preserved.'
    }
  },
  contextControl: {
    enabled: 'Automatically compress earlier conversation',
    enabledDescription:
      'On by default. Runtimes share one compaction threshold: GoodBuddy summarizes direct model and Continue conversations, and OpenCode, Pi and DeepSeek Harness run their own compaction. The original chat history is not deleted.',
    usageNotice: 'Generating a summary uses additional model tokens.',
    triggerTokens: 'Compression threshold',
    triggerTokensDescription:
      'Compaction starts at approximately {{tokens}} tokens, and the ring next to the composer shows usage against this threshold. The exception is OpenCode on its own configuration: that configuration decides when to compact, and the ring shows no percentage.',
    recentRawTokens: 'Recent raw context budget',
    recentRawTokensDescription:
      'After compression, preserve complete recent turns within approximately {{tokens}} tokens. Applies to direct models, Continue, and DeepSeek Harness (at most half the threshold); OpenCode and Pi follow their own rules.',
    summaryModel: 'Summary model',
    currentModel: 'Model used by the current conversation (recommended)',
    summaryModelDescription:
      'Applies to direct models and Continue. Image generation connections cannot summarize. If a selected connection is unavailable, compression stops and keeps the original input.',
    compressedContext:
      'Context after compression for direct models and Continue = a summary of the earlier conversation (about 8K tokens reserved; the summary model decides the actual length) + about {{tokens}} tokens of recent turns kept as is + the current request (always preserved in full).',
    modelLimits:
      'Optional context windows are configured per model connection under Model connections. When set, Runtimes using that connection compact before reaching the model limit.',
    manageModelLimits: 'Manage model context windows',
    advanced: 'Advanced settings',
    summaryPrompt: 'Summary prompt',
    summaryPromptDescription:
      'This prompt is sent as a trusted summary instruction. Conversation content is always treated as untrusted historical data.',
    restoreDefaultPrompt: 'Restore default prompt'
  },
  localData: {
    title: 'Local data and privacy',
    description:
      'Clear local conversations, activity records, and knowledge base indexes. Saved Runtime credentials and source files are not deleted.'
  },
  roles: {
    smartRouting: {
      title: 'Smart Subagent routing',
      description:
        'Automatically choose the expert role that best matches the question',
      enabled: 'Enable Smart Subagent routing',
      help:
        'Off by default. When no expert or team is explicitly selected, GoodBuddy chooses one expert. Its prompt is applied as a role prompt on the conversation\'s current Runtime.'
    }
  },
  appearance: {
    frostedGlass: {
      label: 'Frosted glass effect',
      description: 'Applies to the top bar and expanded runtime checklist. Takes effect as soon as it is saved.',
      retry: 'Retry'
    },
    chatMinimap: {
      label: 'Scrollbar minimap',
      description: 'Replaces the message scrollbar with an overview of the conversation that expands on hover; click or drag to jump. Takes effect as soon as it is saved.'
    },
    theme: {
      title: 'Interface theme',
      description: 'Applies immediately and is saved on this device',
      ariaLabel: 'Interface theme',
      options: {
        system: {
          label: 'Use system theme',
          description: 'Switch automatically with your operating system'
        },
        light: {
          label: 'Light',
          description: 'A bright, clear workspace'
        },
        dark: {
          label: 'Dark',
          description: 'Reduce brightness in low-light environments'
        }
      }
    },
    layout: {
      title: 'Interface layout',
      description: 'Applies immediately and is saved on this device. Switching keeps conversations, drafts and workbar content.',
      ariaLabel: 'Interface layout',
      options: {
        classic: {
          label: 'Classic',
          description: 'App entries and conversations share the left sidebar'
        },
        workbench: {
          label: 'Workbench',
          description: 'A separate app rail and rounded workspace panels'
        }
      }
    },
    language: {
      title: 'Interface language',
      description: 'Applies immediately and is saved on this device',
      ariaLabel: 'Interface language',
      options: {
        system: {
          label: 'Use system language',
          description:
            'Use Simplified Chinese on Chinese systems and English elsewhere'
        },
        chinese: {
          label: '简体中文',
          description: '使用简体中文界面'
        },
        english: {
          label: 'English',
          description: 'Use the English interface'
        }
      }
    },
    branding: {
      title: 'Brand customization',
      description:
        'Customize the brand name, subtitle, and logo in the top-left corner',
      previewLabel: 'Brand preview',
      fields: {
        name: 'Brand name',
        subtitleZhCN: 'Chinese subtitle',
        subtitleEnUS: 'English subtitle'
      },
      logo: {
        select: 'Choose logo',
        useDefault: 'Use default logo',
        help:
          'Supports PNG, JPEG, or WebP up to 4096 × 4096 and 512 KB'
      },
      actions: {
        restore: 'Restore defaults',
        save: 'Save branding'
      },
      errors: {
        unsupportedLogo: 'Choose a PNG, JPEG, or WebP image',
        logoTooLarge: 'The logo file cannot exceed 512 KB',
        invalidLogo:
          'The logo is invalid, has the wrong format, or is too large',
        readLogoFailed: 'The logo could not be read. Choose it again.',
        saveFailed:
          'Branding could not be saved. Check local storage and try again.'
      }
    }
  }
} satisfies TranslationShape<typeof chineseSettings>
