import type { TranslationShape } from '../../resource-types'
import type { integrations as chineseIntegrations } from '../zh-CN/integrations'

export const integrations = {
  conversationImages: {
    title: 'Image generation and editing',
    managed: 'Builtin · Automatically managed',
    description: 'Automatically managed by the image models’ “Allow AI to invoke in conversations” setting.',
    runtimeScope: 'Assignments include applicable remote Runtimes through GoodBuddy Agent. Generation requires a chat model with tool calling; assignments do not indicate runtime readiness.',
    openSettings: 'Go to image model settings',
    tools: {
      generate_image: 'Generate a new image with an image model allowed in conversations, or edit images from this conversation. Results are saved in the conversation.',
      save_image: 'Save a generated or uploaded image from this conversation to a PNG, JPEG or WebP file. In remote projects the file is written on the remote host.'
    }
  },
  dingtalkRegistration: {
    help: 'Scan with DingTalk to create a bot, save its credentials and enable the message channel automatically, or enter credentials below.',
    start: 'Create DingTalk bot with QR code',
    preparing: 'Connecting…',
    qrAlt: 'DingTalk bot authorization QR code',
    instructions: 'Scan with DingTalk and confirm creating or configuring the bot on your phone.',
    open: 'Open authorization page in browser',
    completed: 'Credentials saved and message channel enabled. Registration did not provide your sender ID. Message the bot privately, then add the staffId from its reply on the Messages tab. Check the connection status on this page.'
  },
  channels: {
    tabs: {
      weixin: 'WeChat ClawBot',
      wecom: 'WeCom',
      dingtalk: 'DingTalk',
      telegram: 'Telegram',
      feishu: 'Feishu'
    },
    status: {
      disabled: 'Not enabled',
      stopped: 'Stopped',
      starting: 'Connecting',
      running: 'Connected',
      error: 'Connection failed'
    },
    sections: {
      ariaLabel: '{{channel}} settings sections',
      connection: 'Connection',
      messages: 'Messages',
      tools: 'Tools',
      messagesHelp: 'Who can send messages and whether group chats get replies.',
      saveHelp: 'Changes on the Connection and Messages tabs are saved together. Tool switches apply immediately.'
    },
    project: {
      sectionAriaLabel: '{{name}} channel project settings',
      cardTitle: 'Project settings',
      cardDescription:
        'Stays synchronized with the selected channel project in the top-left project switcher.',
      descriptionLabel: 'Project description',
      descriptionAriaLabel: '{{name}} project description',
      rootLabel: 'Default working directory',
      rootAriaLabel: '{{name}} default working directory',
      selectRootAriaLabel:
        'Choose the default working directory for {{name}}',
      select: 'Choose',
      rootHelp:
        'The working directory for this channel project.',
      backendLabel: 'Message processing backend',
      backendAriaLabel: '{{name}} message processing backend',
      directModels: 'Direct models',
      unavailableProfile: '{{name}} · {{modelName}} (unavailable)',
      missingProfile: 'The previous direct model no longer exists',
      noTextModels: 'No text models are available',
      deepseekHarnessOption:
        'DeepSeek Harness (Preview)',
      missingSelection:
        'The selected direct model no longer exists. Choose another model.',
      imageOnlySelection:
        'The selected connection supports image generation only. Choose a text model or Agent Runtime.',
      missingCredential:
        'The selected direct model has no credential. Configure it under Model connections first.',
      directDescription:
        'Process messages directly with {{name}} ({{modelName}}).',
      defaultDirect: 'Direct · Follow the global default model',
      fixedRuntimeDescription: 'Run through {{runtime}} with the fixed model {{name}}.',
      automaticDescription:
        'Follow the global default Runtime setting.',
      runtimeDescription:
        'Run through the {{runtime}} Agent Runtime using the global {{runtime}} configuration under Agent Runtime settings.',
      riskSuffix:
        'Connect only trusted accounts and limit the working directory to the required scope.'
    },
    credential: {
      identifiers: {
        wecom: 'Bot ID',
        dingtalk: 'Client ID',
        feishu: 'App ID'
      },
      secrets: {
        wecom: 'Secret',
        dingtalk: 'Client Secret',
        telegram: 'Bot Token',
        feishu: 'App Secret'
      },
      environmentSource: 'Provided by environment variables',
      secretSaved: 'Secret saved with encryption',
      secretMissing: 'Secret not configured',
      secretUnreadable: 'Secret saved, but currently unreadable',
      readOnly:
        'This channel is managed by environment variables. Change the launch environment and restart the app.',
      enable: 'Enable the {{channel}} channel',
      fieldAriaLabel: '{{channel}} {{field}}',
      keepSecret: 'Leave blank to keep the existing Secret',
      enterSecret: 'Enter a Secret',
      clearSecret: 'Clear the existing Secret when saving',
      allowedSenders: 'Allowed sender IDs',
      allowedSendersAriaLabel: '{{channel}} allowed sender IDs',
      allowedSendersPlaceholder: 'One ID per line',
      allowedSendersHelp:
        'Only allowlisted senders can message GoodBuddy. No messages are processed when this list is empty.',
      allowedSendersHelpWecom:
        'Enter the userid the bot receives for the member, usually a string starting with "wo". It is not a name or phone number, and may differ from the "Account" field in the admin console. Scanning to connect fills in your own ID; anyone else can enable and save, then send the bot a private message: it replies with their userid and an Add button appears here.',
      allowedSendersHelpDingtalk:
        'Enter the member\'s DingTalk staffId (the employee UserID in the admin contacts). If unsure, enable and save, then send the bot a private message: it replies with your ID and an Add button appears here.',
      allowedSendersHelpFeishu:
        'Enter the user\'s open_id (starts with ou_). If unsure, enable and save, then send the bot a private message: it replies with your open_id and an Add button appears here.',
      rejectedSender: 'A private message just arrived from a sender not on the list. Sender ID: {{id}}',
      addRejectedSender: 'Add to allowed senders',
      groupMessages: 'Respond when mentioned in group chats',
      testing: 'Testing…',
      testConnection: 'Test {{channel}} connection',
      disconnect: 'Disconnect and delete local credentials',
      disconnectHelp: 'Turns the application off and deletes the saved credentials and allowed senders, so another account can be connected. The channel project and past conversations are kept.',
      disconnectHelpWecom: 'Turns the application off and deletes the saved bot credentials, allowed senders and the WeCom tool sign-in, so another bot can be connected. The channel project and past conversations are kept; the bot in WeCom is not deleted.',
      disconnectConfirm: 'Disconnect {{channel}} and delete the local credentials? You will need to scan or enter credentials again to use it.',
      disconnected: '{{channel}} disconnected and local credentials deleted'
    },
    panelCreate: { confirm: 'Create', cancel: 'Cancel' },
    platformTags: {
      connect: 'Connect',
      account: 'Account: {{account}}',
      messagesSelf: 'Messages · only me',
      noSenders: 'Messages · no senders yet',
      senders: 'Messages · {{count}} senders',
      groups: 'Replies when @mentioned in groups',
      tools: 'Tools · {{count}} categories',
      toolsUnauthorized: 'Tools not authorized',
      messagesOnly: 'Messages only',
      opensPanel: 'Opens in the right workspace',
      opensProject: 'Opens its channel project',
      offHelp: 'The application is off; enable it in its settings',
      oneAccount: 'Each platform connects one account. To switch accounts, disconnect on the Connection tab of its settings first.'
    },
    feishu: {
      domain: 'Edition',
      domains: { feishu: 'Feishu (feishu.cn)', lark: 'Lark (larksuite.com)' },
      setup: 'Create a custom app on the Feishu open platform, enable the Bot capability, subscribe to the im.message.receive_v1 event using the long connection, grant message sending permissions, and publish a version. Enter user open_ids (starting with ou_) as allowed senders.',
      createApp: 'Create a Feishu app by scanning',
      creating: 'Creating…',
      qrInstructions: 'Scan the QR code with the Feishu mobile app and confirm creating the app. The App ID and App Secret are filled in automatically and the person who scanned is added as an allowed sender.',
      qrExpires: 'The QR code expires at {{time}}',
      cancel: 'Cancel',
      created: 'Feishu app created.',
      createdEnabled: 'Feishu app created and the message channel enabled. The person who scanned was added as an allowed sender.',
      createFailed: 'Creating the app by scanning failed: {{message}}. Enter the credentials manually instead.'
    },
    wecom: {
      setup: 'Scan with WeCom to create an API-mode smart bot. The bot ID and Secret are filled in, the person who scanned becomes the allowed sender, and the WeCom tools are authorized at the same time. You can also enter the ID and Secret of an existing bot from Workbench › Smart Bots.',
      scanSaved: 'WeCom bot created by scanning and filled into the message channel.',
      toolsSignInFailed: 'The message channel was saved, but the WeCom tools could not be authorized with this bot: {{message}}'
    },
    telegram: {
      unconfigured: 'Not configured',
      botFather: 'Open official BotFather',
      setup: 'Send /newbot to BotFather and enter the Token here. Leave sender IDs blank for now, enable and save the channel, and wait for it to connect. Then open a private chat with your Bot and send /start and /whoami to get your numeric user ID. Enter that ID below and save again. Testing the connection alone does not start receiving messages.',
      access: 'Private text messages only. Allowed users can request operations using this project\'s working directory, Runtime and enabled tools.',
      connectionHelp: 'Connection and offline messages',
      network: 'GoodBuddy must stay running. Telegram follows the operating system proxy settings; configure your system proxy if needed, then test this connection. Browser access alone does not verify the channel. Use this Bot with only one GoodBuddy instance and remove any existing webhook at its source.',
      offline: 'Re-enabling may process pending messages retained by Telegram for up to 24 hours, including tool requests. Interrupted tasks do not automatically resume after a crash. Check desktop task records and actual results before resending.',
      noUsers: 'No users authorized. You can leave this blank, enable and save the channel. Once connected, /start and /whoami provide setup help. Add your ID and save again before sending AI requests.',
      sendersHelp: 'Leave blank during initial setup. Enable and save the channel, then send /whoami in a private chat with your Bot to get your numeric user ID. Enter it here and save again. Use one ID per line or separate them with commas; do not enter @usernames or the Bot ID.',
      invalidSenders: 'Enter positive numeric user IDs (at most 256 digits each), not @usernames.',
      keepToken: 'Leave blank to keep the saved Token',
      enterToken: 'Enter the BotFather Token',
      clearToken: 'Clear the saved Token on save (stops the connection; keeps history)',
      bot: 'Bot:',
      verified: 'Telegram credentials verified. Testing does not enable message receiving.'
    },
    qr: {
      title: 'Connect WeChat ClawBot',
      instructions:
        'In WeChat, open Settings → ClawBot → Start scanning, then scan the QR code below. The QR code is never sent to a third-party page.',
      close: 'Close WeChat connection',
      imageAlt: 'WeChat ClawBot connection QR code',
      generating: 'Generating QR code…',
      scanned: 'Scanned. Confirming…',
      verificationRequired: 'Enter the WeChat verification code',
      waiting: 'Waiting to scan',
      remaining: 'QR code expires in {{seconds}} seconds',
      verificationCode: 'Verification code',
      submitVerification: 'Submit verification code',
      expired: 'QR code expired',
      failed: 'Connection failed',
      retryFallback: 'Generate a new QR code and try again.',
      regenerate: 'Generate a new QR code'
    },
    weixin: {
      accountFallback: 'WeChat account',
      bindingSaved: '{{account}} · Credentials saved with encryption',
      unbound: 'No personal WeChat account connected',
      messagesHelp: 'Only messages from the connected personal WeChat account are processed.',
      enable: 'Enable the WeChat ClawBot channel',
      rebind: 'Reconnect',
      bind: 'Connect with QR code',
      disconnect: 'Remove local connection',
      disconnectHelp:
        'Removing the connection deletes locally saved credentials but may not revoke authorization on WeChat.',
      behaviorHelp:
        'Processes private text, image, and file messages sent to ClawBot by the connected account. Group chats are ignored. Each message supports up to 4 attachments and 12 MB total.'
    },
    sectionAriaLabel: 'Message channel configuration',
    unavailableService:
      'Message channel settings are unavailable in this version',
    loadError: 'Failed to load message channel settings',
    projectsLoadingError: 'Channel projects have not loaded',
    rootRequired:
      '{{channel}} requires a default working directory',
    saved: 'Message channel settings saved and applied',
    saveError: 'Failed to save message channel settings',
    selectRootError: 'Failed to choose a working directory',
    startBindingError: 'Failed to start the WeChat connection',
    verifyBindingError: 'Failed to submit the WeChat verification code',
    disconnected: 'Removed the locally saved WeChat connection',
    disconnectError: 'Failed to remove the WeChat connection',
    connectionSuccess: '{{channel}} connected successfully',
    testError: 'Channel connection test failed',
    loading: 'Loading message channel settings…',
    saving: 'Saving…',
    save: 'Save channel settings'
  },
  feishu: {
    title: 'Feishu tools',
    description: 'Read and write docs, wikis, drive, and Bitable as the Feishu app, matching the OpenClaw Feishu plugin tools.',
    unavailable: 'This version does not provide the Feishu tool service',
    loadError: 'Failed to load the Feishu tool status',
    actionError: 'Failed to save Feishu tool settings',
    loading: 'Loading Feishu tool status…',
    ready: 'Credentials configured',
    notConfigured: 'No credentials',
    needsCredentials: 'Enter or create the App ID and App Secret above, then save.',
    appOff: 'The application is off (the switch on the Connection tab), so Feishu tools are not offered in conversations.',
    requiresDoc: 'Requires the Docs category; turn on Docs to use it',
    categoriesTitle: 'Tool categories',
    identityHelp: 'Tools run as the Feishu app and only see knowledge spaces, folders, and documents shared with it. Wiki member search does not list apps: add the bot of this app to a Feishu group, then add that group as a wiki space member. For a single document, use "… › More › Add document app" in its top-right corner. Writes take effect immediately and cannot be undone by GoodBuddy.',
    allowInMessageSessions: 'Allow message sessions to use Feishu tools',
    allowInMessageSessionsHelp: 'Off by default. When on, requests arriving through message channels can also read and write the Feishu content the app can access.',
    categories: {
      doc: { label: 'Docs', description: 'Read, create, write, and append Feishu documents' },
      wiki: { label: 'Wiki', description: 'Browse knowledge spaces; create, move, and rename nodes' },
      drive: { label: 'Drive', description: 'List, move, and delete files; read and add comments' },
      bitable: { label: 'Bitable', description: 'Read and write tables and records' },
      perm: { label: 'Permissions', description: 'Add or remove file collaborators (sensitive, off by default)' },
      scopes: { label: 'App scope check', description: 'List granted and pending API permissions of the app' }
    },
    panel: {
      title: 'Feishu',
      identity: 'Accessed as the Feishu app',
      identityApp: 'Accessed as app {{appId}}',
      root: 'All spaces',
      drive: 'App drive',
      location: 'Current location',
      space: 'Choose a space',
      search: 'Search Feishu documents',
      searchPlaceholder: 'Search titles, press Enter',
      noMatch: 'No documents with a matching title',
      typeFilter: 'Filter by type',
      filters: { all: 'All', doc: 'Docs', wiki: 'Wiki', bitable: 'Base', file: 'Files' },
      count: '{{count}} items',
      updated: 'Updated {{time}}',
      create: 'New document',
      createPage: 'New page in this knowledge space',
      createOff: 'Requires the Docs category (Wiki inside knowledge spaces)',
      createPrompt: 'Title of the new document',
      createDefault: 'Untitled document',
      created: 'Created “{{name}}”',
      upload: 'Upload a file to this folder',
      uploadOff: 'Requires the Drive category, inside a drive folder',
      uploaded: 'Uploaded “{{name}}”',
      back: 'Back',
      empty: 'Nothing here',
      open: 'Open original',
      use: 'Use in conversation',
      useText: 'Please refer to the Feishu document “{{name}}” ({{url}})',
      notReady: 'Feishu tools are not configured or are turned off.',
      openSettings: 'Open application settings',
      kinds: { space: 'Knowledge space', node: 'Wiki page', folder: 'Folder', file: 'File' }
    }
  },
  wecom: {
    title: 'WeCom tools',
    description: 'Read and write WeCom documents, sheets, drive, calendar, meetings, and to-dos as the authorizing person, powered by the official wecom-cli.',
    unavailable: 'This version does not provide the WeCom tool service',
    loadError: 'Failed to load the WeCom tool status',
    actionError: 'WeCom operation failed',
    loading: 'Loading WeCom tool status…',
    authorized: 'Authorized',
    unauthorized: 'Not authorized',
    unsupportedPlatform: 'This installation does not include the WeCom CLI (unsupported operating system or processor architecture).',
    connectHelp: 'Scan with WeCom to create a personal smart bot. GoodBuddy can then access the documents and data you can access, as you, and the same bot is filled into the message channel. GoodBuddy stores the credentials encrypted.',
    adminHelp: 'If scanning does nothing or reports missing permission, ask your administrator to allow creating smart bots, or enter the Bot ID and Secret of an existing bot.',
    scan: 'Create a WeCom bot by scanning',
    connectFirst: 'Scan to create a bot on the Connection tab, or enter a bot ID and Secret there and save. The tools and the message channel use the same bot.',
    connectFromChannel: 'A bot is saved on the Connection tab but the tools are not authorized yet (for example, saved by an earlier version). Authorize with this bot below.',
    preparing: 'Preparing…',
    useChannelBot: 'Use the message channel bot',
    manual: 'Enter Bot ID and Secret',
    botId: 'Bot ID',
    secret: 'Secret',
    verify: 'Verify and save',
    qrAlt: 'WeCom authorization QR code',
    qrInstructions: 'Scan the QR code with WeCom and confirm creating the bot on your phone. The tools and the message channel then use the same bot.',
    scanChannelSaved: 'Tools authorized and this bot filled into the message channel. The channel is enabled and the person who scanned is the only allowed sender.',
    scanChannelSavedNoSender: 'Tools authorized and this bot filled into the message channel. The scanner\'s userid could not be read. Send this bot a private message in WeCom: it replies with your userid, and an Add button appears on the Messages tab. Add it and save.',
    scanChannelFailed: 'Tools authorized, but the message channel could not be filled in: {{message}}',
    scanToolsOnly: 'Tools authorized.',
    qrExpires: 'The QR code expires at {{time}}',
    qrOpenWeb: 'Cannot scan? Open the QR code in a browser',
    cancelQr: 'Cancel scanning',
    authorizedAs: 'Authorized with bot {{botId}}. Tools run as the person who scanned.',
    authorizedHelp: 'Authorized. Tools run as the authorizing person.',
    appOff: 'The application is off (the switch on the Connection tab), so WeCom tools are not offered in conversations.',
    categoriesTitle: 'Tool categories',
    categoriesHelp: 'GoodBuddy only runs commands in enabled categories. Writes take effect immediately and cannot be undone by GoodBuddy; use WeCom version history to restore.',
    allowInMessageSessions: 'Allow message sessions to use WeCom tools',
    allowInMessageSessionsHelp: 'Off by default. When on, requests arriving through message channels can also act on WeCom data as you. Enable only when the allowlist contains just you.',
    disconnect: 'Disconnect and delete local credentials',
    disconnectHelp: 'Deletes only the credentials in the dedicated GoodBuddy folder. Your own wecom-cli installation and the bot in WeCom are not affected.',
    categories: {
      doc: { label: 'Documents', description: 'Create, import, read, append to, or overwrite online documents' },
      'doc-manage': { label: 'Document management', description: 'Search, rename, and manage members and join rules' },
      sheet: { label: 'Sheets', description: 'Create, import, read, and write sheets; append rows; manage subsheets' },
      smartsheet: { label: 'Smart sheets', description: 'Subsheets, fields, records, views, and charts' },
      smartpage: { label: 'Smart pages', description: 'Create, read, and edit smart pages' },
      pptx: { label: 'Online slides', description: 'Create and edit online slides; needs Python from the local tool environment' },
      disk: { label: 'Drive', description: 'Search, upload, download, and manage drive files' },
      media: { label: 'Media files', description: 'Upload and download media files' },
      calendar: { label: 'Calendar', description: 'Manage events, free/busy, and meeting rooms' },
      meeting: { label: 'Meetings', description: 'Book, cancel, and query meetings; read minutes' },
      todo: { label: 'To-dos', description: 'Create, query, update, and complete to-dos' },
      contact: { label: 'Contacts', description: 'Search members by name' },
      email: { label: 'Mail', description: 'Search, read, send, reply to, and forward mail' },
      message: { label: 'Messages', description: 'Send messages to recent chats as the bot' }
    },
    panel: {
      title: 'WeCom',
      identity: 'Accessed as the authorizing person',
      identityBot: 'Accessed as the authorizing person · bot {{botId}}',
      space: 'Choose a list',
      views: { recent: 'Recently viewed', created: 'Created by me', disk: 'Drive' },
      typeFilter: 'Filter by type',
      filters: { all: 'All', doc: 'Docs', sheet: 'Sheets', disk: 'Drive' },
      count: '{{count}} items',
      results: 'WeCom documents',
      updated: 'Updated {{time}}',
      emptyView: 'No documents here yet',
      keywordRequired: 'WeCom currently requires keywords. Enter a keyword to search documents opened or created by you in the last 30 days.',
      create: 'New online document',
      createOff: 'Requires the Online documents category',
      createPrompt: 'Title of the new document',
      createDefault: 'Untitled document',
      created: 'Created “{{name}}”',
      upload: 'Upload a file to the drive',
      uploadOff: 'Requires the Drive category',
      uploaded: 'Uploaded “{{name}}”',
      search: 'Search WeCom documents',
      searchPlaceholder: 'Type keywords and press Enter',
      searching: 'Searching…',
      empty: 'No matching documents',
      initial: 'Search the WeCom documents you can access.',
      open: 'Open original',
      use: 'Use in conversation',
      useText: 'Please refer to the WeCom document “{{name}}” ({{url}})',
      notReady: 'WeCom tools are not authorized or are turned off.',
      openSettings: 'Open application settings',
      types: { doc: 'Document', sheet: 'Sheet', smartsheet: 'Smart sheet', smartpage: 'Smart page', file: 'File', folder: 'Folder', space: 'Space', word: 'Document', ppt: 'Slides', other: 'Other' }
    }
  },
  mcp: {
    servers: {
      'story-graph': {
        name: 'Story Graph',
        description: 'Read stored work decisions, their evolution and source evidence while Supervisor is enabled.'
      },
      obsidian: {
        name: 'Obsidian',
        description: 'Read, search, and manage notes, folders, tags, and attachments in local Obsidian vaults.'
      },
      'knowledge-base': {
        name: 'Knowledge base',
        description: 'List and search the knowledge bases selected for the current conversation, with verifiable sources and citations.'
      },
      'magic-notes': {
        name: 'Notes',
        description: 'Read global Magic Notes, and create, edit or delete notes and entries.'
      },
      'goodbuddy-config': {
        name: 'GoodBuddy settings',
        description: 'Find common configuration examples, read redacted settings, and manage preferences, Skills and MCP through a plan and a native confirmation.'
      },
      'goodbuddy-app': {
        name: 'GoodBuddy control',
        description: 'Find and read other conversations, create them, send messages, stop tasks, and open conversations or pages in the window.'
      },
      'builtin-browser': {
        name: 'Built-in browser',
        description: 'Lets assigned runtimes use GoodBuddy’s temporary isolated browser. It does not control browsers installed on this computer, and turning it off does not affect manual use in the browser workbar.'
      },
      'computer-use': {
        name: 'Computer Use',
        description: 'View and operate the real desktop of this computer through the bundled Cua Driver: read app interfaces and screenshots, click, type, use shortcuts, windows and menus, automate browsers and record actions. It runs in the background by default, without taking over your mouse or focus.'
      }
    },
    obsidian: {
      access: 'Read and write',
      scope: 'Obsidian vault scope',
      all: 'All registered local vaults',
      folder: 'Specified folder',
      path: 'Obsidian vault folder',
      scopeHelp: 'All vaults uses the local Obsidian registry. A specified folder selects one vault. When multiple vaults are available, tools require an explicit vault ID.',
      savedScope: 'Saved scope: {{path}}',
      select: 'Choose vault folder',
      test: 'Test Obsidian connection',
      testing: 'Testing Obsidian connection…',
      folderRequired: 'Choose or enter a vault folder.',
      result: '{{vaults}} vaults discovered · {{tools}} tools available',
      empty: 'No local vaults found. Open a vault in Obsidian or choose its folder.'
    },
    title: 'MCP',
    description:
      'View built-in tools and MCP servers, and manage external MCP servers',
    runtimeLabels: {
      model: 'Model',
      opencode: 'OpenCode',
      continue: 'Continue',
      'deepseek-harness': 'DeepSeek Harness',
      pi: 'Pi'
    },
    diagnosticStatuses: {
      available: 'Available',
      degraded: 'Partially available',
      unavailable: 'Unavailable',
      disabled: 'Not enabled'
    },
    errors: {
      load: 'Failed to load MCP settings',
      operation: 'Capability settings operation failed',
      unsupportedDiagnostics:
        'Computer control diagnostics are unavailable in this version',
      diagnostics: 'Capability diagnostics failed',
      test: 'MCP connection test failed',
      unsupportedBuiltinBrowser:
        'The built-in browser is unavailable in this version'
    },
    addServer: 'Add server',
    sectionAriaLabel: 'MCP configuration',
    tabs: {
      ariaLabel: 'MCP settings categories',
      builtin: 'Built-in MCP',
      modelTools: 'Direct model',
      computer: 'Computer control',
      custom: 'Custom MCP'
    },
    customNotice:
      'Once enabled and assigned, this server’s tools are available to the selected Runtime. Custom MCP can be assigned to direct models, GoodBuddy-managed OpenCode, Continue Agent, or DeepSeek Harness. New servers target direct models by default. Servers and their tools run with the current user’s permissions, so add only trusted services. GoodBuddy keeps server addresses, commands, and credentials in the main process and encrypts remote access tokens in secure system storage. To operate this computer’s desktop, use the built-in Computer Use under Computer control.',
    computer: {
      title: 'Computer control capabilities',
      diagnosing: 'Diagnosing…',
      diagnose: 'Run diagnostics',
      result: 'Diagnostic result: {{status}}',
      remedy: ' Suggested action: {{remedy}}'
    },
    profiles: {
      count: '{{count}}'
    },
    location: {
      helpLabel: 'About run locations',
      intro: 'The label next to each name shows which machine the tool runs on.',
      local: {
        label: 'This computer',
        description: 'Runs on this computer and uses its apps, browser, desktop or files. Not provided in remote projects, so a remote conversation cannot operate this computer.'
      },
      anywhere: {
        label: 'Remote-ready',
        description: 'Runs in GoodBuddy Desktop and only touches GoodBuddy data or cloud services, whichever host holds the project.'
      },
      project: {
        label: 'Project host',
        description: 'Runs on the host that holds the project; for a remote project, that is the remote host.'
      },
      customRule: 'Custom MCP is classified by transport: stdio counts as this computer; HTTP/SSE counts as remote-ready unless its address points to localhost or 127.0.0.1.'
    },
    builtin: {
      title: 'Built-in GoodBuddy MCP',
      enabled: 'Enabled',
      disabled: 'Disabled',
      enableAriaLabel: 'Enable the built-in {{name}} MCP',
      assignedTo: 'Assign to',
      runtimeUnsupported:
        'This runtime does not currently support request-scoped built-in MCP',
      runtimeAssignmentUnsupportedAriaLabel:
        '{{name}} cannot be assigned to {{runtime}} because this runtime does not support built-in MCP',
      unsupportedSuffix: ' (not supported yet)',
      serverSummaryMixed: 'Read and write',
      serverSummaryReadOnly: 'Read-only',
      serverSummaryDisabled: 'Disabled · Enable Magic Notes first',
      featureDisabled:
        'Magic Notes is disabled, so this built-in capability does not provide tools to any runtime.',
      collapseServer: 'Collapse server {{name}}',
      expandServer: 'Expand server {{name}}',
      toolCount: '{{count}} tools',
      toolsAriaLabel: '{{name}} tools',
      tools: 'Tools',
      write: 'Write',
      readOnly: 'Read-only'
    },
    modelTools: {
      title: 'Built-in direct-model tools',
      groupCount: '{{count}} groups',
      collapseGroup: 'Collapse tool group {{name}}',
      expandGroup: 'Expand tool group {{name}}',
      summary: 'Built-in GoodBuddy capability for direct models'
    },
    appControl: {
      note: 'This switch and the assignments only affect ordinary conversations; the voice assistant always has these tools. Scheduled tasks, message channels, expert teams and work handed out by another conversation do not get them.',
      risk: 'When enabled, assigned Runtimes can read conversations of other projects and send messages there as you, using the model and tools of that conversation, without asking before each call.'
    },
    computerUse: {
      unavailable: 'This installation does not include Cua Driver, or this platform is not supported',
      risk: 'When enabled, assigned Runtimes can view and operate apps, windows and the clipboard on this computer without asking before each call. Enable it only when you trust the current model and task. On macOS, grant GoodBuddy Accessibility and Screen Recording in System Settings.',
      browserNote: 'For ordinary conversations, use the built-in browser for web lookups and tasks. The browser tools in Computer Use control Chrome or Edge on this computer and suit tasks that need local apps or a real browser. Both can be on at once; the Voice Assistant prefers the local browser when Computer Use is enabled, so you do not need to disable the built-in browser.'
    },
    browser: {
      title: 'Built-in browser',
      subtitle: 'Built-in GoodBuddy capability · Isolated browser',
      description:
        'Opens and operates webpages in GoodBuddy’s temporary isolated browser. It does not control Chrome, Edge, or another browser installed on the client computer.',
      control:
        'This switch controls Agent access only. When off, browser tools are unavailable to every runtime, but you can still operate the browser manually from the workbar. When on, assigned runtimes can use them directly.',
      enableAriaLabel: 'Enable the built-in GoodBuddy browser',
      enabled: 'Enabled',
      disabled: 'Disabled',
      unsupported: 'The built-in browser is unsupported on this device',
      diagnoseAriaLabel: 'Diagnose the built-in browser',
      toolsAriaLabel: 'Built-in GoodBuddy browser tools'
    },
    webSearch: {
      title: 'Web search',
      subtitle: 'Direct-model tool · Exa MCP',
      description:
        'Provides web_search and web_fetch for public web search and reading only.',
      privacy:
        'Queries and public webpage addresses are sent to the third-party Exa service. Model API keys, local files, and knowledge content are not sent.',
      enableAriaLabel: 'Enable direct-model web search',
      enabled: 'Enabled',
      disabled: 'Disabled',
      test: 'Run real search test',
      testing: 'Searching…',
      unsupported: 'Web search settings are unavailable in this version',
      testFailed: 'Web search test failed',
      resultAriaLabel: 'Web search test result',
      result: 'Real search succeeded · {{duration}} ms',
      toolsAriaLabel: 'Direct-model web search tools'
    },
    editor: {
      editTitle: 'Edit MCP server',
      addTitle: 'Add MCP server',
      closeAriaLabel: 'Close MCP editor',
      storeNotice: 'Installed from the ShareServer store. Device Sharing manages its address and sign-in.',
      name: 'Name',
      description: 'Description',
      transport: 'Transport',
      stdio: 'stdio (local process)',
      sse: 'SSE (legacy compatibility)',
      command: 'Executable command or absolute path',
      commandAriaLabel: 'MCP executable command',
      commandPlaceholder: 'For example: npx or C:\\Tools\\server.exe',
      args: 'Arguments (one per line)',
      argsAriaLabel: 'MCP command arguments',
      savedTokenPlaceholder: 'Leave blank to keep the saved token',
      optional: 'Optional',
      clearToken: 'Clear the saved Bearer Token when saving',
      enable: 'Enable this MCP server',
      allowDynamicTools: 'Allow dynamic tool-list updates',
      allowDynamicToolsDescription:
        'Applies only when a trusted server advertises support. Updated tools are revalidated and used in the next model round, and existing approval controls still apply.',
      assignTo: 'Assign to',
      cancel: 'Cancel',
      saving: 'Saving…',
      save: 'Save MCP server'
    },
    custom: {
      title: 'Custom MCP servers (advanced)',
      count: '{{count}}',
      empty: 'No MCP servers configured',
      collapseServer: 'Collapse server {{name}}',
      expandServer: 'Expand server {{name}}',
      enabled: 'Enabled',
      disabled: 'Disabled',
      encryptedToken: ' · Encrypted token',
      dynamicToolsEnabled: ' · Dynamic tools allowed',
      dynamicToolsSupported: 'Server supports dynamic tool-list updates',
      dynamicToolsUnsupported:
        'Server does not advertise dynamic tool-list updates',
      toolsUndetected: 'Tools not checked',
      contentCounts:
        '{{tools}} tools · {{prompts}} Prompts · {{resources}} Resources',
      testAriaLabel: 'Test {{name}}',
      test: 'Test',
      editAriaLabel: 'Edit {{name}}',
      edit: 'Edit',
      deleteAriaLabel: 'Delete {{name}}',
      delete: 'Delete',
      assigned: 'Assigned:',
      assignmentSeparator: ', ',
      none: 'None',
      noTools: 'The server exposes no available tools.',
      prompts: 'MCP Prompts',
      promptCount: '{{count}} Prompts',
      promptsAriaLabel: '{{name}} Prompts',
      promptArguments: 'Arguments: {{names}} (* required)',
      noPrompts: 'The server exposes no Prompts.',
      resources: 'MCP Resources',
      resourceCount: '{{count}} Resources',
      resourcesAriaLabel: '{{name}} Resources',
      noResources: 'The server exposes no Resources.',
      notSupported: 'Not advertised by the server',
      testHelp:
        'Select Test to load the server Tools, Prompts, and Resources metadata.'
    }
  }
} satisfies TranslationShape<typeof chineseIntegrations>
