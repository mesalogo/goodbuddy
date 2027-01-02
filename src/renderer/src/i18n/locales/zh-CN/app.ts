export const app = {
  messageEdit: {
    copy: '复制消息',
    title: '编辑消息', action: '编辑', content: '消息内容', cancel: '取消', submit: '保存并重新回复', submitting: '正在提交…',
    hint: '将从此处创建新分支并重新回复，原对话会保留。已执行的文件和外部操作不会撤销。',
    addAttachment: '添加附件', adding: '正在添加附件…', removeAttachment: '移除附件 {{name}}',
    branchSaved: '新分支已保存。可在这里重试发送，取消后修改内容会保留为新分支的草稿。',
    openSource: '返回原会话：{{title}}', sourceMissing: '原会话已不可用：{{title}}',
  },
  sharing: {
    authentication: { title: '注册认证方式', anonymous: '匿名设备', account: '用户名和密码', username: '成员用户名', password: '成员密码', anonymousHelp: '不使用成员账号，按网关允许的方式登记设备；是否需要审批由网关决定。', accountHelp: '使用本站成员账号验证并绑定设备，不是管理员登录。密码仅用于本次注册，提交后清空且不保存；后续连接使用设备凭据。', linked: '设备已关联成员：{{name}}（{{username}}）' },
    models: { title: '服务器下发的模型配置', help: '本机定期连接服务器检查管理员发布的配置并自动应用，服务器不会主动连接本机。网关配置自动使用本设备的访问密钥。', checkNow: '立即检查', checking: '正在检查…', checkFailed: '无法连接服务器：{{message}}', waitingTitle: '尚未同步', waiting: '设备获批后会自动检查管理员下发的模型配置。', emptyTitle: '暂无下发的模型配置', empty: '管理员尚未向本设备或所属用户组下发稳定版模型配置。', lastSync: '上次检查：{{time}}', syncFailed: '同步失败，将在下次检查时重试：{{message}}', loadFailed: '无法读取同步状态：{{message}}', gateway: '网关', custom: '自定义', applied: '已应用', failed: '应用失败', customKey: '自定义配置不包含密钥，请在模型设置中为对应连接填写自己的 API Key。' },
    title: '设备共享', boundary: '连接 ShareServer。注册按服务器策略自动接纳或等待管理员审批，后续请求使用设备凭据。注册记录不代表设备在线；此页不提供远程执行。',
    registrationStatus: {
      unregistered: '尚未注册，请点击注册设备。', approved: '设备已接纳。',
      pending: '等待 ShareServer 管理员批准。批准后点击刷新即可连接。',
      rejected: '设备注册申请已被拒绝，请联系 ShareServer 管理员。',
      disabled: '设备已被管理员停用，请联系 ShareServer 管理员。'
    },
    refresh: '刷新列表', working: '正在处理…', loadFailed: '列表读取失败，已有列表可能过期。请检查服务地址并刷新。',
    thisDevice: '本机', deviceId: '设备 ID', serverUrl: '服务地址', deviceName: '设备名称', save: '保存设置', saved: '共享设置已保存',
    register: '注册本机', saveFirst: '请先保存设置，再注册。',
    tabsLabel: '设备共享内容', tabs: { mine: '我的设备', shared: '共享给我的', knowledge: '知识库', personas: '数字分身' }, requireRegistration: '请先保存服务器地址并完成设备注册。', sharedDevices: '共享设备', noSharedDevices: '暂无共享设备', sharedDevicesHelp: '其他设备注册后会显示在这里。',
    devices: '已注册设备', noDevices: '暂无注册设备', registerFirst: '注册本机后即可使用知识库分享和数字分身。', updatedAt: '更新时间',
    knowledge: {
      title: '分享知识库文档', help: '把本地知识库中的文件上传到 ShareServer，作为你的共享文件。重新分享会生成新版本，内容未变时不增加版本。单个文件最大 10 MiB。',
      accountRequired: '需要使用成员账号注册本设备才能分享知识库。',
      library: '本地知识库', documents: '可分享的文档', noDocuments: '此知识库没有可分享的本地文件。', noLibraries: '暂无本地知识库', noLibrariesHelp: '先在知识库中导入文件。',
      shareSelected: '分享所选', sharedNotice: '已分享 {{count}} 个文档', updatedNotice: '已更新分享', failed: '分享失败：{{message}}',
      sharedVersion: '已分享 v{{version}}', tooLarge: '超过 10 MiB',
      shared: '已分享', noShared: '暂未分享文档。', update: '更新', unshare: '取消分享', confirmUnshare: '确认取消分享', cancel: '保留',
      unshareHelp: '服务器上的文件将移入回收站，本地文档不受影响。', unsharedNotice: '已取消分享', retry: '重试',
      status: { changed: '本地已修改', missing: '本地文档已删除' }
    },
    personas: {
      title: '数字分身', help: '配置发布到 {{serverUrl}}，由服务器托管执行。发布后 GB 离线仍可使用；本地项目、记忆、文件与密钥不会自动上传。',
      create: '创建共享分身', edit: '编辑共享分身', refresh: '刷新分身', loading: '正在读取分身…', search: '搜索分身',
      empty: '暂无可访问的分身。可发布自己的配置，或由管理员授予成员使用权。',
      status: { draft: '草稿', published: '已发布', paused: '已暂停', revoked: '已撤回' },
      originDevice: 'GB 客户端共享 · {{device}}', originAdmin: '管理员创建', serverHosted: '服务器托管',
      chat: '与分身对话', configure: '配置与授权', pause: '暂停分身', pausedNotice: '分身已暂停',
      withdraw: '撤回共享', withdrawHelp: '撤回后其他成员不能继续调用；之后可由本设备编辑并重新发布。', confirmWithdraw: '确认撤回分身', cancelWithdraw: '取消撤回', withdrawnNotice: '分身已撤回',
      savedNotice: '分身配置已保存到服务器', save: '保存分身配置', cancelEdit: '取消编辑',
      fields: { name: '分身名称', description: '分身说明', instructions: '角色与回答规则', model: '服务器执行模型', modelPlaceholder: '请选择模型', sources: '可选站点知识', members: '允许使用的成员', groups: '允许使用的用户组', status: '发布状态' },
      sourcesHelp: '可不选择知识。可选服务器上已有的资料，或添加本地文件；最多 8 份，送入模型的文字合计不超过 60,000 字。支持 TXT、MD、CSV、JSON、LOG、PDF、DOCX、XLSX、PPTX，单个文件最大 10 MiB。只上传你在这里添加的文件。',
      knowledge: '知识资料', skill: '说明型 Skill', noSkill: '不加载 Skill', skillHelp: '最多 {{count}} 个，合计 32,000 字符；内容冲突时先选的优先。只提供工作说明，不授予工具权限。', tooManySkills: '最多选择 {{count}} 个 Skill。',
      knowledgeBases: '外部知识库', knowledgeBasesHelp: '每次提问时检索；使用者会在回答中看到检索到的片段。', tooManyBases: '最多选择 {{count}} 个外部知识库。', unavailable: '不可用（{{id}}）',
      baseFailed: '知识库「{{name}}」检索失败：{{reason}}', baseEmpty: '知识库「{{name}}」没有相关结果', baseTruncated: '知识库「{{name}}」只检索了问题的前 250 字', citation: '[S{{index}}] {{base}} · {{document}}',
      addLocal: '添加本地文件', removeLocal: '移除', localSize: '{{size}} KB · 发布时上传', tooManySources: '最多选择 8 份知识资料。', fileTooLarge: '{{name}} 超过 10 MiB，未添加。',
      accessLabel: '分身使用者对「{{name}}」', access: { own: '需自有资料权限', answer: '仅用于分身回答', download: '允许下载' },
      accessHelp: '“仅用于分身回答”：使用者通过分身得到回答，但不能查看或下载原文。只能为你自己的资料设置；授权对象变化时服务器自动同步。',
      review: '检查并保存', preview: {
        title: '确认要保存到服务器的内容', server: '将保存到 {{serverUrl}}，由服务器运行分身。',
        instructions: '角色与回答规则（全文保存在服务器；服务器管理员可查看，分身使用者看不到）', model: '执行模型', skill: 'Skill', sources: '已选服务器资料', uploads: '将上传的本地文件', none: '无',
        audience: '可使用的成员和用户组', noAudience: '暂未授权任何成员或用户组', status: '发布状态',
        privacy: '除上面列出的文件外，不会上传本地文件、记忆、对话记录或密钥。',
        confirm: '确认并保存', back: '返回修改', uploading: '正在上传 {{name}}…'
      },
      loadedSkill: '本次加载 Skill：{{name}} · {{version}}', answerOnly: '仅用于回答',
      chatLabel: '分身对话', chatTitle: '{{name}} · AI 对话', chatHelp: '当前为独立文本问答；问题和回答只保留在当前页面。',
      question: '向分身提问', send: '发送问题', cancelAnswer: '取消回答', answerTitle: 'AI 回答 · {{model}}',
      source: '[S{{index}}] {{name}} · {{filename}} · 版本 {{version}}'
    }
  },
  runtimeChecklist: {
    title: '执行清单', count: '已完成 {{completed}}/{{total}}',
    finished: '请求已完成', failed: '请求失败',
    status: { pending: '待处理', in_progress: '进行中', completed: '已完成', cancelled: '已取消' },
    priority: { low: '低优先级', medium: '中优先级', high: '高优先级' }
  },
  applications: {
    menuLabel: '商店',
    alwaysShown: '始终显示', optional: '可选',
    manage: '管理应用与工具',
    title: '商店', description: '安装和管理应用、连接器、Skills、MCP 与 Runtime。',
    import: '导入', importSkillZip: '导入 Skill ZIP', importSkillDirectory: '导入 Skill 文件夹', importRuntime: '导入 {{name}} 离线包', addMcp: '添加 MCP 服务',
    areas: { ariaLabel: '商店视图', store: '商店', installed: '本地', updates: '{{count}} 个更新' },
    sources: { builtin: '内置', shareServer: 'ShareServer', custom: '自行添加' },
    tabs: { ariaLabel: '商店分类', builtin: '内置应用', connectors: '连接器', skills: 'Skills', mcp: 'MCP', runtimes: 'Runtime' },
    tabDescriptions: {
      skills: '导入、启用 Skills，并把它们分配给各个 Runtime。',
      mcp: '管理内置 MCP、直连模型工具、自定义 MCP Server 和电脑控制能力。',
      runtimes: '选择默认 Runtime，设置每个 Runtime 使用的模型和程序。未安装的 Runtime 在“商店”中安装。',
    },
    store: {
      disabled: '连接 ShareServer 后，可在这里安装它提供的内容和更新。',
      enable: '设置设备共享',
      connect: '连接 ShareServer',
      loading: '正在读取 ShareServer 商店…',
      connected: {
        device: '已连接 {{serverUrl}}',
        anonymous: '已连接 {{serverUrl}}，仅显示公开内容；用成员账号注册此设备后可查看组织内的内容',
        public: '已连接 {{serverUrl}}，仅显示公开内容；注册设备后可查看分配给你的内容'
      },
      failed: '无法读取 ShareServer 商店：{{detail}}',
      unreachable: '无法连接，请检查地址和网络',
      openSharing: '检查连接',
      refresh: '刷新',
      search: '搜索商店', noResults: '未找到相关内容',
      skills: {
        installed: '{{name}} {{version}} 已安装并启用',
        updated: '{{name}} 已更新到 {{version}}',
        failed: '{{name}} 安装失败：{{detail}}',
        requires: '需要：{{items}}',
        conflict: {
          builtin: 'GoodBuddy 已内置同名 Skill“{{name}}”，不能安装此版本。',
          imported: '已有自行添加的同名 Skill“{{name}}”，删除后才能安装此版本。'
        }
      },
      mcp: {
        tools: '{{count}} 个工具',
        register: '在“设备共享”中注册此设备后，才能安装和使用 MCP。',
        installed: '{{name}} 已安装并启用',
        failed: '{{name}} 安装失败：{{detail}}'
      }
    },
    runtimes: {
      default: '默认',
      defaultDescription: '新对话和未单独设置的项目使用此 Runtime。',
      defaultSaved: '默认 Runtime 已改为 {{name}}',
      detecting: '正在检测版本…',
      notReady: '尚未就绪',
      versionUnknown: '版本未知',
      programs: {
        configured: '自定义程序',
        automatic: '系统中已安装'
      },
      descriptions: {
        model: 'GoodBuddy 直接调用模型连接，使用平台内置工具。',
        opencode: '随 GoodBuddy 内置的 OpenCode，支持子代理、问答和待办清单。',
        continue: '随 GoodBuddy 内置的 Continue CLI。',
        pi: '轻量的编码 Agent，在本机运行，使用 GoodBuddy 的模型连接。'
      }
    },
    marketplaceRuntimes: {
      pi: {
        description: '轻量的编码 Agent，在本机运行，使用 GoodBuddy 的模型连接、Skills 和 MCP。不提供待办清单、子代理和结构化提问。'
      },
      dsh: {
        description: '开发者预览，可使用 OpenAI Chat Completions、OpenAI Responses 或 Anthropic Messages 连接；对话中可用浏览器打开 DS Web 网页客户端。'
      },
      version: '版本 {{version}}',
      versionFromStore: '版本 {{version}}，来自 ShareServer',
      versionFromOffline: '版本 {{version}}，来自离线包',
      localOnly: '仅本地项目',
      bundledVersion: '内置版本 {{version}}',
      restore: '恢复内置版本 {{version}}',
      damaged: '已安装的 {{damaged}} 文件已损坏，当前使用内置版本 {{version}}。',
      requiresAppUpdate: '版本 {{version}} 需要 GoodBuddy {{minAppVersion}} 或更高版本',
      unsupportedPlatform: '版本 {{version}} 不支持本机',
      actions: {
        install: '安装',
        reinstall: '重新安装',
        update: '更新到 {{version}}',
        import: '导入离线包',
        blocked: '安装'
      },
      more: '更多',
      moreNamed: '{{name}} 更多操作',
      cancelNamed: '取消下载 {{name}}',
      states: {
        'not-installed': '未安装',
        installing: '安装中',
        installed: '已安装',
        broken: '安装已损坏'
      },
      progress: {
        downloading: '正在下载',
        verifying: '正在校验',
        installing: '正在解压'
      },
      uninstall: '卸载',
      confirmUninstallTitle: '卸载 {{name}}？',
      confirmUninstall: '对话历史会保留。卸载后 {{name}} 不再出现在 Runtime 选择中，可随时在商店重新安装。',
      confirm: '确认卸载',
      cancel: '取消',
      importPackage: '导入离线包',
      exportPackage: '导出离线包',
      errorPrefix: '上次操作失败：',
      inventoryUnavailable: '无法读取安装状态，暂时不能安装或导入。',
      notifications: {
        installed: '{{name}} 已安装',
        installedVersion: '{{name}} {{version}} 已安装',
        uninstalled: '{{name}} 已卸载',
        restored: '{{name}} 已恢复为内置版本',
        exported: '离线安装包已导出',
        failed: '{{name}} 操作失败：{{detail}}'
      }
    },
    searchConnectors: '搜索连接器', localConnectorGroup: '本机应用',
    localInference: '本机推理监控', settings: '应用设置', settingsShort: '设置', enable: '启用应用', pin: '常驻左侧菜单',
    enableShort: '启用', pinShort: '常驻菜单',
    enableNamed: '启用{{name}}', pinNamed: '{{name}}常驻左侧菜单', openNamed: '打开{{name}}',
    pinHelp: '常驻只控制左侧捷径。',
    disableHelp: '关闭应用保留数据和常驻偏好，不停止已有请求或后台服务。',
    deviceSharingHelp: '默认关闭。启用后可打开页面，向配置的 ShareServer 注册设备并分享知识库文档。关闭只隐藏入口并退出页面，不删除已分享的文件，也不停止已有请求。',
    disabledPage: '应用已关闭', disabledPageDescription: '在商店重新开启后，这里会恢复原来的内容。', close: '关闭商店', retry: '重新读取', back: '返回商店',
    search: '搜索内置应用', noResults: '未找到相关应用', clear: '清除搜索',
    enabled: '已启用', disabled: '已关闭', open: '打开', moveUp: '上移 {{name}}', moveDown: '下移 {{name}}',
    orderUpdated: '应用顺序已更新', loadFailed: '无法读取应用设置', saveFailed: '应用设置保存失败',
    confirmFailed: '无法确认保存结果，请重新读取后再修改。',
    remoteHosts: '主机管理', voiceAssistant: '语音助手',
    platform: '平台应用', platformGroup: '平台应用', builtinGroup: '内置应用', workGroup: '工作区应用',
    settingsTitle: '应用设置', settingsTabs: '应用',
    openChannelHelp: '进入该平台的通道项目，查看收到的会话。',
    remoteHostsEnable: '启用远程能力',
    remoteHostsHelp: '远程能力默认关闭。启用后可以添加 SSH 主机、安装执行环境并创建远程项目。关闭后远程项目从项目列表中隐藏，也不能再在远端执行；主机、凭据、远程项目和 Agent 离线包都会保留。Agent 离线包在关闭时仍可管理。',
    descriptions: {
      'device-sharing': '测试功能，默认关闭。注册设备，分享本地知识库文档。',
      'remote-hosts': '接入 SSH 主机，安装远端执行环境，管理 Agent 离线包。',
      'magic-notes': '记录笔记、整理待办并获取 AI 评论。', knowledge: '管理知识来源，为会话检索资料。',
      heartbeat: '回顾工作演变、查看故事线图谱，并配置智能心跳。', 'local-inference': '查看本机推理任务与执行服务。',
      'voice-assistant': '用说话操作 GoodBuddy、其他对话和电脑。需要填写语音服务地址。',
      weixin: '通过个人微信 ClawBot 收发消息，交给通道项目处理。',
      wecom: '通过企业微信智能机器人收发消息，交给通道项目处理。',
      dingtalk: '通过钉钉应用机器人收发消息，交给通道项目处理。',
      telegram: '通过 Telegram Bot 收发私聊消息，交给通道项目处理。',
      feishu: '通过飞书应用机器人收发消息，并在对话中读写飞书文档、知识库、云空间和多维表格。',
      obsidian: '读取、搜索和管理本机 Obsidian 仓库中的笔记。'
    }
  },
  localInference: {
    title: '本机推理监控', close: '关闭本机推理监控', help: '每 5 秒刷新 · CPU 100% = 一个逻辑核心',
    openSettings: '模型与连接设置', refresh: '刷新状态',
    stale: '状态刷新失败；以下为上次成功读取的状态，操作已禁用。', loadFailed: '无法读取本机推理状态。', retry: '重试',
    loading: '正在读取服务状态…', dismissError: '关闭提示',
    servicesLabel: '本机推理服务', noServices: '暂无本机推理服务', documentParsingSettings: '文档解析设置',
    states: {
      idle: '未加载 / 按需运行', running: '运行中', starting: '启动中', stopping: '停止中', stopped: '已停止',
      error: '异常', unavailable: '不可用', unknown: '未知', cancelling: '等待取消确认',
      completed: '已完成', cancelled: '已取消', failed: '失败'
    },
    onDemandUnknown: '按需运行（状态未知）',
    actions: { start: '启动服务', stop: '停止服务', restart: '重启服务', load: '加载模型', release: '释放模型' },
    confirmTitle: '{{action}}：{{service}}',
    confirmDescription: '此操作影响整个执行服务。被中断的任务不会在服务重新启动后自动重放。',
    noActiveTasks: '当前没有已登记的活动任务。执行前将再次核对。',
    keepRunning: '保留运行状态', working: '操作中…', confirm: '确认{{action}}',
    apiUnavailable: '本机推理管理接口不可用，请重启应用后重试',
    processResources: '服务进程 PID {{pid}} · CPU {{cpu}} · 工作集 {{memory}}',
    cpuMemory: 'CPU / 内存：{{value}}', unavailableValue: '暂不可用'
  },
  remoteHosts: {
    title: '主机管理',
    description: '接入 SSH 主机，安装远端执行环境，管理 Agent 离线包。本机配置的 Skills 和 MCP 不会应用到远程主机。',
    tabsLabel: '主机管理',
    tabs: { hosts: '主机', packages: 'Agent 离线包' },
    disabled: {
      title: '远程能力未启用',
      description: '启用后可以添加 SSH 主机、安装执行环境并创建远程项目。Agent 离线包在未启用时也可以提前下载或导入。',
      enable: '启用远程能力'
    }
  },
  notifications: {
    success: '成功',
    error: '错误',
    info: '提示',
    close: '关闭通知',
    viewport: '应用通知'
  },
  releaseNotes: {
    eyebrow: '版本更新',
    title: 'GoodBuddy {{version}} 更新内容',
    description: '查看本次版本的主要更新与使用提示。',
    highlights: '本次亮点',
    features: '功能更新',
    fixes: '问题修复',
    notices: '使用前请留意',
    close: '关闭版本更新说明',
    start: '开始使用',
    closing: '正在关闭…',
    acknowledgeFailed: '无法保存已读状态，请重试。'
  },
  window: {
    minimizeAria: '最小化窗口',
    minimize: '最小化',
    maximizeAria: '最大化窗口',
    maximize: '最大化',
    restoreAria: '还原窗口',
    restore: '还原',
    closeAria: '关闭窗口',
    close: '关闭',
    errors: {
      readState: '窗口状态读取失败',
      minimize: '窗口最小化失败',
      resize: '窗口大小切换失败',
      close: '窗口关闭失败'
    }
  },
  navigation: {
    settings: '设置',
    settingsWithShortcut: '设置（{{shortcut}}）',
    label: '主导航',
    chat: '对话',
    viewPanel: '视图面板',
    viewPanelWithShortcut: '视图面板（{{shortcut}}）',
    viewPanelAlerts: '{{count}} 个会话等待处理或失败',
    magicNotes: '魔法笔记',
    knowledge: '知识库',
    heartbeat: '监督者',
    activity: '运行记录',
    incompleteTodos: '{{count}} 个未完成待办',
    pendingSuggestions: '{{count}} 条待处理建议'
  },
  conversationViewPanel: {
    addConversation: '添加会话',
    chooseConversation: '选择会话',
    noAvailableConversation: '没有可添加的会话',
    cancel: '取消',
    addToPanel: '添加到视图面板',
    openInWindow: '在独立窗口中打开',
    showWindow: '显示窗口',
    returnToPanel: '放回视图面板',
    returnToMain: '收回到主窗口',
    windowFailed: '无法打开独立窗口',
    minimize: '移出面板（任务继续运行）',
    close: '关闭视图面板',
    layout: '布局',
    preset: '{{rows}} 行 {{columns}} 列',
    panelObstacle: {
      width: '窗口宽度不够',
      height: '窗口高度不够'
    },
    cellObstacle: {
      width: '这一格宽度不够',
      height: '这一格高度不够'
    },
    unplaced: '未放入',
    unplacedEmpty: '没有未放入的会话',
    status: {
      attention: '等待你处理',
      running: '运行中',
      queued: '排队中',
      failed: '失败，尚未查看',
      completed: '已完成，尚未查看'
    },
    search: '搜索会话',
    projectFilter: '按项目筛选',
    allProjects: '全部项目',
    alreadyPlaced: '已在面板中',
    moreMatches: '还有 {{count}} 个会话，请输入关键词缩小范围',
    resizeWidth: '调整宽度',
    resizeHeight: '调整高度',
    resizeHint: '拖动调整，双击均分',
    maximize: '放大',
    restore: '还原',
    more: '更多操作',
    split: {
      horizontal: '左右分割',
      vertical: '上下分割'
    },
    removeCell: '关闭这一格',
    inputPlaceholder: '输入消息',
    emptyCell: '空格子',
    full: '面板已满',
    fullHint: '“{{title}}”放在哪里？',
    replace: '替换当前格',
    detached: '已在独立窗口中打开',
    tabs: '会话和工作区',
    conversationTab: '会话',
    workspaceTab: '工作区',
    showHere: '点击在此显示',
    thinkingMeta: '思考：{{level}}',
    runtimeMeta: '思考：{{level}} · 上下文：{{tokens}}{{compression}}',
    compressed: '已压缩',
    unknown: '未知',
    thinkingLevel: { auto: '自动', none: '关闭', low: '低', medium: '中', high: '高', xhigh: '很高', max: '最高' }
  },
  route: {
    loading: '正在加载页面…',
    loadFailed: '页面组件加载失败，请重新加载应用',
    reload: '重新加载'
  },
  sidebar: {
    label: '主侧栏',
    newConversation: '新建对话',
    searchLabel: '搜索对话',
    searchWithShortcut: '搜索对话（{{shortcut}}）',
    closeSearch: '关闭并清除搜索',
    searchPlaceholder: '搜索标题或消息',
    recent: '最近会话',
    localWorkspace: '本地工作区',
    loading: '加载中',
    close: '关闭侧栏',
    toggle: '切换侧栏',
    toggleWithShortcut: '切换侧栏（{{shortcut}}）',
    resizeAriaLabel: '调整主侧栏宽度',
    resizeValue: '主侧栏 {{width}} 像素'
  },
  topbar: {
    toggleAssistantSidebar: '切换助手工作栏',
    switchLight: '切换浅色主题',
    switchDark: '切换深色主题'
  },
  conversation: {
    historyLoading: '正在加载对话记录…',
    historyLoadFailed: '对话记录加载失败',
    historyRetry: '重新加载',
    defaultTitle: '新对话',
    remoteTitle: '远程会话',
    greeting:
      '你好，我是 GoodBuddy。可以直接提问或交给我任务。可用工具由所选 Runtime 和设置决定。',
    interrupted: '上次运行意外中断，可以重新发送问题',
    active: '会话正在活动',
    unread: '未读',
    unreadRemote: '未读远程消息',
    noRemote: '尚无远程会话',
    empty: '还没有最近会话',
    emptyDescription: '新建对话后，会话会显示在这里。',
    noMatches: '没有匹配的对话',
    noMatchesDescription: '请修改搜索关键词，或清除搜索后查看全部会话。',
    clearSearch: '清除搜索',
    loadFailed: '最近会话加载失败',
    retryLoad: '重新读取会话',
    renameAria: '重命名会话 {{title}}',
    saveName: '保存会话名称',
    cancelRename: '取消重命名',
    exportFallbackName: 'GoodBuddy 对话',
    branch: {
      badge: '分支会话，来源：{{title}}',
      suffix: '分支',
      creating: '正在创建分支',
      anotherCreating: '另一条分支正在创建，请稍候',
      storageUnavailable: '会话存储尚未就绪，请稍候',
      unavailable: '会话运行或待发送内容处理完后才能创建分支'
    },
    actions: {
      more: '更多会话操作 {{title}}',
      region: '{{title}} 的会话操作',
      branch: '在新会话中继续',
      rename: '重命名会话',
      pin: '置顶会话',
      unpin: '取消置顶',
      pinned: '已置顶',
      copy: '复制完整会话',
      export: '导出 Markdown'
    },
    tasks: {
      toggle: '展开或折叠“{{title}}”中的 {{count}} 个任务',
      list: '“{{title}}”中的任务',
      viewAll: '查看全部 {{count}} 个任务'
    },
    delete: {
      cancelAria: '取消删除对话 {{title}}',
      confirmAria: '确认永久删除对话 {{title}}',
      confirm: '永久删除对话',
      message:
        '将永久删除此会话的全部内容；如果此会话有正在运行的任务，也会同时停止。此操作不可恢复。',
      triggerAria: '删除对话 {{title}}',
      trigger: '删除对话'
    }
  },
  customTask: {
    duration: '最长运行时间（分钟）',
    durationHelp: '每次执行单独计时，填 0 表示不限时。',
    durationError: '请输入 0 到 9999 之间的整数。',
    eyebrow: '定制任务',
    title: '新建定制任务',
    description: '立即或按计划向会话发送任务内容，回复保留在关联会话中。',
    nameHelp: '可选，留空时从任务内容生成名称。',
    timing: { now: '立即执行', scheduled: '定时执行' },
    close: '关闭新建定制任务',
    fields: {
      name: '任务名称',
      instructions: '任务内容',
      timing: '执行时间',
      destination: '关联会话',
      recurrence: '运行频率',
      time: '首次运行'
    },
    destination: {
      current: '当前会话',
      new: '新建会话',
      currentHelp: '发送时使用所选会话的历史、Runtime 和已启用能力。',
      newHelp: '创建独立的普通会话，使用项目默认设置，以任务名称作为标题。',
      currentUnavailable: '当前会话不能关联此任务，请选择本项目其他会话或新建会话。'
    },
    recurrence: {
      once: '单次',
      daily: '每日',
      weekly: '每周'
    },
    scope: {
      conversationSettings: '发送时使用目标会话的 Runtime 和已启用工具，可在会话中调整。',
      title: '执行范围',
      project: '项目',
      runtime: 'Runtime',
      workspace: '工作目录',
      tools: '工具与审批',
      noWorkspace: '未设置工作目录'
    },
    errors: {
      title: '请输入任务名称。',
      instructions: '请输入任务内容。',
      destination: '请选择可用的关联会话。',
      time: '请选择有效的首次运行时间。',
      futureTime: '首次运行时间必须晚于当前时间。',
      create: '创建任务失败，请重试。',
      projectUnavailable: '请先选择一个可用的普通项目。'
    },
    cancel: '取消',
    create: '创建任务',
    creating: '创建中…'
  },
  runtime: {
    unavailable: 'Runtime 不可用',
    detecting: '正在检测运行时',
    imageGeneration: '生图',
    directModel: '直连模型',
    automatic: '自动',
    automaticSelection: '自动选择',
    modelUnavailable: '模型配置不可用',
    selectModel: '请在设置中重新选择模型',
    ownConfiguration: '自身配置',
    useOwnConfiguration: '使用 {{runtime}} 自身配置',
    switched: '当前对话已切换到 {{label}}',
    selectionUnavailable: '{{label}} 当前不可用：{{detail}}',
    loadingRetry: 'Agent Runtime 正在加载，请稍后重试',
    updatingRetry: 'Agent Runtime 状态正在更新，请稍后重试',
    notSelected: '当前对话尚未选择 Runtime',
    connecting: '正在连接 Agent Runtime',
    pickerTitle: 'Runtime 和模型：{{label}}',
    switching: '切换中…',
    picker: 'Runtime 和模型',
    directModels: '直连模型',
    defaultDirect: '直连 · 跟随全局默认模型',
    deepseekHarnessGroup:
      'DeepSeek Harness（开发者预览）',
    manage: '管理 Runtime 和模型连接',
    errors: {
      readStatus: 'Agent Runtime 状态读取失败',
      readSettings: 'Runtime 设置读取失败',
      switch: 'Runtime 切换失败'
    },
    state: {
      ready: '就绪',
      connecting: '连接中',
      unavailable: '不可用'
    }
  },
  runtimeSelection: {
    providers: {
      model: '直连模型',
      opencode: 'OpenCode',
      continue: 'Continue',
      'deepseek-harness': 'DeepSeek Harness',
      pi: 'Pi'
    },
    providerLabel: '执行方式',
    followRuntimeDefault: '跟随 {{runtime}} 默认（{{value}}）',
    effectiveModelSource: '模型来自{{model}}设置',
    modelLabel: '模型',
    runtimeConfig: '使用 {{runtime}} 自有配置',
    runtimeConfigShort: 'OpenCode 自有配置',
    runtimeConfigShortCompact: '自有配置',
    followGlobal: '跟随全局（{{value}}）',
    followProject: '跟随项目（{{value}}）',
    defaultModel: '默认（{{value}}）',
    noModel: '无可用模型',
    sources: {
      global: '全局',
      project: '项目',
      conversation: '本会话'
    },
    effective: '实际生效：{{provider}} · {{model}}',
    effectiveSources: '执行方式来自{{provider}}设置 · 模型来自{{model}}设置',
    ignored: {
      missing: '所选模型连接已删除，已回退到 {{fallback}}',
      incompatible: '所选模型与当前执行方式不兼容，已回退到 {{fallback}}',
      unavailable: '所选模型缺少 API Key，已回退到 {{fallback}}',
      provider: '远程项目支持直连模型、OpenCode 和 Continue，已回退到 {{fallback}}',
      uninstalled: '所选 Runtime 未安装，已回退到 {{fallback}}；可在商店中重新安装'
    },
    followGlobalAction: '改为跟随默认模型',
    missingProfile: '已删除的模型',
    unavailableSuffix: '（缺少 API Key）',
    conversationOnly: '仅对本会话生效',
    resetToProject: '恢复为项目默认',
    manage: 'Runtime 设置…',
    menuLabel: '执行方式和模型',
    providerListLabel: '执行方式',
    modelListLabel: '模型',
    conversationOverride: '本会话单独选择'
  },
  chat: {
    heading: '对话内容',
    user: '用户',
    taskResult: '任务结果：{{title}}',
    welcome: {
      title: '今天想一起完成什么？'
    },
    quickActions: {
      summarize: {
        title: '总结一段内容',
        description: '提炼重点并输出行动项',
        prompt: '请帮我总结下面的内容，并列出重点和行动项：\n'
      },
      analyzeError: {
        title: '分析错误信息',
        description: '定位原因并给出排查步骤',
        prompt: '请分析下面的错误信息，给出可能原因和排查步骤：\n'
      },
      write: {
        title: '起草邮件或周报',
        description: '根据输入信息整理邮件、周报或方案',
        prompt: '请根据下面的信息起草邮件、周报或方案；保留事实和必要细节：\n'
      }
    },
    remote: {
      title: '远程通道会话',
      openSettings: '打开设置',
      emptyDescription:
        '请先连接{{project}}，远程用户发送第一条消息后，会话会自动出现在这里。',
      continueInClient:
        '请在 {{client}} 客户端继续发送消息。本窗口用于查看历史、任务与执行结果。',
      waiting: '远程用户发送消息后，会话会自动出现在这里。'
    },
    workingDirectories: '本条消息使用的工作目录',
    attachments: {
      label: '附件',
      region: '消息附件',
      exportHeading: '附件：',
      exportItem: '- {{name}}（{{size}}）',
      openOriginal: '打开原文件：{{name}}'
    },
    exportSpeaker: '{{speaker}}：\n{{content}}',
    images: {
      operation: '图片生成',
      edit: '继续修改',
      cancel: '取消生成',
      regenerate: '重新生成',
      regenerateNotice: '将发起新的模型请求。',
      reselectModel: '重新选择模型',
      reselectSources: '重新选择素材',
      recoveryNotice: '重新生成仍使用原模型与素材。更换模型后，请在输入区明确指定模型并重新发送；更换素材可上传附件，或在历史图片上点击“继续修改”。',
      recoveryPrompt: '使用图片模型“{{model}}”：{{prompt}}',
      noToolsNotice: '当前聊天模型无法自动调用图片工具，可使用已有直连图片工作流。',
      directWorkflowNotice: '在 Runtime 选择器中选择图片模型后发送请求；尚未配置时，请前往模型设置添加图片连接。',
      openModelSettings: '前往图片模型设置',
      cancelNotice: '已停止等待。提供商可能继续生成并计费，晚到的结果会保存在这里。',
      cancellingNotice: '已请求取消。提供商可能继续生成并计费。',
      cancelTooLateNotice: '取消未生效，已生成并保存图片。',
      unconfirmedNotice: '暂时无法确认结果，请在重新发起请求前核对。',
      details: '请求详情',
      sources: '{{count}} 张来源图片',
      states: { running: '正在生成图片', saving: '正在保存图片', completed: '图片已保存', cancelling: '正在取消生成', stopped: '已停止等待', failed: '图片生成失败', unconfirmed: '结果未确认' },
      contextNotice: {
        'reference-unavailable': '部分历史图片无法读取，本次仅使用可用的图片与文字上下文。',
        'editing-unavailable': '上游不支持图片编辑，本次按文字要求生成，未使用参考图片。'
      },
      view: '查看',
      download: '下载',
      viewNamed: '查看图片 {{title}}',
      downloadNamed: '下载图片 {{title}}',
      downloadImage: '下载图片',
      closeViewer: '关闭图片查看器',
      fallbackTitle: 'GoodBuddy 图片'
    },
    reasoning: {
      streaming: '正在推理',
      complete: '推理过程'
    },
    contextCompression: {
      compressing: '正在压缩较早对话…',
      completed:
        '已压缩较早对话 · ≈{{before}} → ≈{{after}}',
      completedBeforeOnly: '已压缩较早对话 · ≈{{before}} → 下次调用后更新',
      completedWithSummary: '已压缩较早对话 · ≈{{before}} → 摘要 ≈{{summary}}',
      completedWithoutTokens: '已压缩较早对话',
      failed: '较早对话压缩失败',
      agentCompressing: '正在整理 Agent 执行上下文…',
      agentCompleted:
        'Agent 执行期间已压缩上下文 {{count}} 次 · ≈{{before}} → ≈{{after}}',
      agentCompletedWithoutTokens: 'Agent 执行期间已压缩上下文 {{count}} 次',
      agentFailed: 'Agent 执行上下文压缩失败',
      nativeSuffix: '（{{runtime}} 自带压缩）'
    },
    sources: '来源：{{sources}}',
    persona: { caption: 'AI 分身', userChip: '由数字分身「{{name}}」直接回答', waiting: '正在等待分身回答…' },
    citations: {
      view: '查看 {{count}} 条证据引用',
      retrieval: '检索：',
      fullText: '全文',
      cjk: '中文词组',
      vector: '向量',
      graph: '图谱',
      viewContext: '查看上下文',
      openSource: '打开来源',
      openFailed: '无法打开引用来源',
      contextTitle: '引用上下文',
      contextDescription: '查看本次命中的分块及其相邻内容。',
      contextLoading: '正在读取引用上下文…',
      contextUnavailable: '引用上下文不可用',
      contextTruncated: '上下文超过安全展示上限，已截断。',
      closeContext: '关闭引用上下文',
      matchedChunk: '命中分块',
      surroundingContext: '完整上下文',
      score: '相关度 {{score}}'
    },
    knowledgeRetrieval: {
      searching: '正在检索已启用的知识库',
      states: {
        searching: '正在检索知识库',
        succeeded: '知识检索完成',
        zero: '未找到相关知识',
        degraded: '知识检索已降级',
        failed: '知识检索失败',
        cancelled: '知识检索已取消'
      },
      summary:
        '已检索 {{libraries}} 个知识库，获得 {{results}} 条结果，用时 {{duration}} 毫秒',
      channels: '使用通道：{{channels}}',
      channelNames: {
        fts: '全文',
        cjk: '中文词组',
        vector: '向量',
        graph: '图谱'
      }
    },
    retry: '重新编辑',
    copyMessage: '复制此回复',
    loadEarlierMessages: '加载更早的消息（还剩 {{count}} 条）',
    scrollToBottom: '到底部',
    minimap: '对话缩略图',
    status: {
      preparingRequest: '正在准备请求',
      uploadingAttachments: '正在上传附件到远程主机',
      waitingForProgress: '等待后续进展',
      waitingForAnswer: '等待你的回答',
      waitingForApproval: '等待你的确认',
      pendingTool: '工具待执行：{{name}}',
      runningTool: '工具执行中：{{name}}',
      waitingForSubagent: '等待子任务完成',
      responseTruncated: '回答过长，已在本地截断显示',
      displayCaptureTruncated:
        '活动记录过多，后续详情未在本地保留；Runtime 任务仍继续执行',
      savingImage: '图片已生成，正在保存结果',
      taskCompleted: '任务执行完成',
      taskFailed: '任务执行失败',
      taskCancelled: '任务已取消',
      runtimeCompleted: 'Agent Runtime 已完成响应',
      activityIncomplete: '父请求已结束，但该活动未报告完成状态',
      answerSubmitted: '回答已提交，OpenCode 正在继续执行',
      questionSkipped: '已跳过问题'
    },
    platformTools: {
      providers: { feishu: '飞书', wecom: '企业微信' },
      objects: {
        doc: '文档', wiki: '知识库', drive: '云空间', bitable: '多维表格', perm: '权限', sheet: '表格', smartsheet: '智能表格',
        smartpage: '智能文档', slide: '在线 PPT', disk: '微盘', media: '媒体文件', calendar: '日程', meeting: '会议', todo: '待办',
        contact: '通讯录', mail: '邮件', message: '消息', chat: '群聊', file: '文件', other: '数据'
      },
      read: '已读取{{platform}}{{object}}',
      wrote: '已写入{{platform}}{{object}} · {{action}}',
      count: '{{count}} 项',
      open: '打开原文',
      undo: {
        feishu: '写入已生效，GoodBuddy 无法撤销；可在飞书文档的历史版本中恢复。',
        wecom: '写入已生效，GoodBuddy 无法撤销；可在企业微信文档的历史版本中恢复。'
      }
    },
    tools: {
      region: '工具执行，共 {{count}} 项',
      title: '工具执行',
      count: '{{count}} 项',
      input: '调用参数',
      output: '执行结果',
      error: '错误详情',
      noDetails: '暂时没有可显示的执行详情。',
      waitingStart: '等待执行，尚无结果。',
      waitingOutput: '执行中，尚无结果。',
      emptyOutput: '执行完成，无返回内容。',
      copyAction: '复制',
      fullOutput: '读取完整输出 {{index}}',
      nextOutputPage: '下一页',
      copyOutputPage: '复制本页',
      loadingOutput: '正在读取输出…',
      readOutputFailed: '无法读取已保存的输出，请重试。',
      copy: '复制{{label}}',
      copied: '已复制工具详情',
      states: {
        pending: '等待中',
        running: '进行中',
        completed: '已完成',
        failed: '失败',
        recoverable: '可重试',
        cancelled: '已取消',
        interrupted: '已中断'
      }
    },
    subagents: {
      region: '子代理状态',
      badge: '子代理',
      directModelLabel: '编程 Subagent',
      directModel: '直连模型',
      smart: 'GoodBuddy 智能路由',
      manual: 'GoodBuddy 指定专家',
      native: 'OpenCode 原生',
      fallbackTask: '{{name}} 子专家任务',
      task: '任务',
      output: '子代理输出',
      progress: '执行过程',
      finalOutput: '最终结果',
      error: '执行说明',
      noOutput: '子代理暂时没有可显示的输出。',
      incomplete: '父请求已结束，但子 Agent 未报告完成状态。',
      states: {
        queued: '等待中',
        running: '进行中',
        completed: '已完成',
        failed: '失败',
        cancelled: '已取消'
      }
    },
    questionReview: {
      title: '问题与回答',
      answerLabel: '你的回答：',
      skipped: '已跳过'
    },
    approval: {
      waiting: '等待审批：{{tool}}'
    }
  },
  composer: {
    references: {
      messageSummary: '引用文档（{{count}}）',
      providers: { local: '本地知识库', feishu: '飞书', wecom: '企业微信', persona: '数字分身' },
      listLabel: '可引用的文档',
      personaLoading: '正在读取分身…',
      personaEmpty: '没有匹配的已发布分身',
      localScopeOff: '请先在当前对话中启用本地知识库。',
      status: { queued: '待解析', parsing: '解析中', indexing: '索引中', ready: '已就绪', failed: '解析失败' },
      typeToSearch: '输入文档标题搜索，选择后作为引用发送',
      searching: '搜索“{{query}}”',
      loading: '正在搜索…',
      empty: '没有找到匹配的文档',
      emptyFeishu: '没有找到匹配的文档。只能搜到共享给飞书应用的知识空间和文件夹中的文档。',
      resolve: '前往处理',
      remove: '移除引用 {{name}}',
      duplicate: '该文档已引用，重复的文档不会再次添加',
      feishuCategoriesOff: '已关闭“文档”“知识库”和“云空间”类别',
      wecomCategoryOff: '已关闭“文档管理”类别，无法搜索文档',
      defaultPrompt: '请阅读以下文档。'
    },
    persona: { mixed: '分身消息不能同时引用文档或附件', empty: '请输入要问分身的问题', tooLong: '分身问题最多 8000 字' },
    menuSelection: '{{label}}：{{selection}}',
    inputLabel: '向 GoodBuddy 提问',
    imagePlaceholder: '描述你想生成的图片…',
    keyboardHint:
      'Enter 发送 · Shift+Enter 换行 · {{pasteShortcut}} 粘贴',
    newConversationHint: '{{shortcut}} 新建对话',
    addContent: '添加内容',
    more: '添加内容和选项',
    addAttachment: '添加附件',
    addFile: '添加文件', addDirectory: '添加工作目录', removeDirectory: '移除工作目录 {{path}}', directoryUnavailable: '无法浏览远程目录',
    attachmentProgress: {
      selecting: '正在添加附件…',
      reading: '正在读取 {{name}}',
      saving: '正在保存 {{name}}',
      waiting: '选择文件后将自动保存',
      fileCount: '第 {{current}} / {{total}} 个文件',
      progressLabel: '附件添加进度',
      waitBeforeSending: '附件仍在处理，请等待完成或跳过解析后再发送',
      cancelImport: '取消文件导入',
      importBusy: '另一个会话正在添加文件，完成后再试'
    },
    removeAttachment: '移除 {{name}}',
    settings: '对话设置',
    storyGraph: { label: '使用故事图谱' },
    contextSources: '故事图谱与知识库',
    options: '选项',
    expertLabel: '专家角色',
    reasoning: {
      label: '思考程度',
      shortLabel: '思考',
      autoDescription: '跟随模型连接默认值',
      levelDescription: '本次会话使用“{{level}}”'
    },
    runtimeControls: {
      groupLabel: '{{runtime}} 专属功能',
      agentLabel: 'OpenCode Runtime Agent',
      presetLabel: 'Continue 配置预设',
      actionLabel: 'Runtime 快捷操作',
      configuredAgent: '默认 · {{name}}',
      runtimeDefaultAgent: 'OpenCode 默认 Agent',
      runtimeDefaultAgentDescription: '使用设置中保存的默认 Runtime Agent',
      agentDescription: 'OpenCode 原生 Runtime Agent',
      noPreset: '使用设置默认预设',
      noPresetDescription: '按 Runtime 设置应用默认 Continue 预设',
      presetDescription:
        '{{rules}} 条启用 Rule · {{prompts}} 个 Prompt',
      noAction: 'Runtime 快捷操作',
      noActionDescription: '直接发送输入内容',
      commandDescription: '执行 OpenCode Command',
      promptDescription: '填入 Prompt 后可继续编辑'
    },
    stop: '停止生成',
    send: '发送',
    sendTitle: '发送消息',
    queueMessage: '加入待发送队列',
    queueMessageTitle: '当前回复结束后按顺序发送',
    queue: {
      ariaLabel: '对话待发送队列',
      viewAttachments: '查看附件', viewAttachmentsNamed: '查看入队附件：{{label}}',
      restoreToDraft: '恢复到草稿', restoreToDraftNamed: '恢复到草稿：{{label}}',
      scheduledTask: '定时任务',
      message: '消息',
      interrupt: '立即中断并插入',
      runNow: '立即运行',
      interruptAria: '中断当前回复并优先执行“{{title}}”',
      runNowAria: '立即运行“{{title}}”',
      remove: '删除',
      removeAria: '从待发送队列删除“{{title}}”',
      actionFailed: '待发送队列操作失败'
    },
    shortcut: '{{shortcut}} 快捷唤起',
    context: {
      confirmedTokenCount: '当前上下文 {{used}}',
      tokenCount: '当前上下文 ≈{{used}}',
      confirmedWindowUsage:
        '当前上下文 {{used}} / {{total}} · {{percentage}}%',
      windowUsage:
        '当前上下文 ≈{{used}} / {{total}} · {{percentage}}%',
      confirmedThresholdUsage:
        '当前上下文 {{used}} · 压缩线 {{total}}',
      thresholdUsage:
        '当前上下文 ≈{{used}} · 压缩线 {{total}}',
      conversationTokenCount: '当前上下文 ≈{{used}}',
      conversationWindowUsage:
        '当前上下文 ≈{{used}} / {{total}} · {{percentage}}%',
      conversationThresholdUsage:
        '当前上下文 ≈{{used}} · 压缩线 {{total}}',
      progressLabel: '当前上下文使用量',
      compressionTrigger: '自动压缩线：≈{{tokens}}',
      compact: '压缩上下文',
      compacting: '正在压缩…',
      nothingToCompact: '当前没有可压缩的较早对话历史',
      compactFailed: '上下文压缩失败'
    },
    nativeClient: {
      terminal: '在终端中打开', browser: '打开DSH Web', opening: '正在打开…', stopping: '正在停止…',
      stop: '停止DSH服务', confirmStop: '确认', cancel: '取消',
      description: '独立会话；关闭网页后服务仍运行，可在此停止，退出 GoodBuddy 时停止。',
      stopWarning: '停止后此服务的网页会断开，进行中的请求将中断。',
      stopped: '原生客户端服务已停止', failed: '无法打开原生客户端'
    },
    experts: {
      general: '通用助手',
      expertAuto: '{{name}} · 自动 · {{model}}',
      autoWithModel: '自动 · {{model}}',
      keywordRouting: '关键词',
      selecting: '正在选择角色… · {{model}}',
      generalKeywordMissed: '通用助手 · 自动 · 关键词未匹配',
      generalUncertain: '通用助手 · 自动选择未采用（置信度不足） · {{model}}',
      generalSelectionFailed: '通用助手 · 自动选择失败 · {{model}}',
      generalDescription: '默认单助手',
      team: '专家团队（并行）',
      teamDescription: '多个专家并行协作',
      customDescription: '自定义专家角色'
    },
    voice: {
      stopRecording: '停止录音',
      cancel: '取消语音识别',
      serviceUnavailable: '语音识别服务不可用',
      alreadyRunning: '已有语音识别正在运行，请稍后重试',
      input: '语音输入',
      stopAndRecognize: '停止录音并开始识别',
      description: '语音转文字，转写后可编辑再发送',
      unsupported: '当前系统不支持内置语音识别，可继续使用键盘输入',
      downloadingPack: '正在下载中文离线语音包，完成后将自动开始听写',
      transcribed: '语音已转为文字，可编辑后发送',
      localListening: '正在使用本地语音识别听写',
      systemListening: '正在使用系统语音服务听写',
      startFailed: '无法启动语音识别，请检查系统语音设置',
      microphoneUnavailable:
        '当前系统无法访问麦克风，请检查系统录音设备和权限',
      recording: '正在录音，再次点击语音按钮即可结束并识别',
      localRecognizing: '正在识别语音',
      noSpeech: '没有识别到语音，请靠近麦克风后重试',
      cancelled: '语音识别已取消',
      localFailed: '语音识别失败',
      permissionDenied:
        '麦克风权限被拒绝，请在系统隐私设置中允许 GoodBuddy 使用麦克风',
      recordingStartFailed: '无法开始录音',
      preparing: '录音完成，正在准备本地识别',
      serviceNotLoaded:
        '本地语音识别服务未加载，请重启 GoodBuddy 后重试',
      availabilityTimeout: '检查中文离线语音包超时，请确认网络后重试',
      downloadTimeout: '中文离线语音包下载超时，请检查网络后重试',
      packDownloading: '中文离线语音包正在下载，请稍后重试',
      recordingCancelled: '语音录音已取消',
      noRecording: '没有录到声音，请检查麦克风后重试',
      errors: {
        aborted: '语音识别已取消',
        audioCapture: '未检测到可用麦克风，请检查设备连接和系统输入设置',
        languageNotSupported: '当前系统没有可用的中文语音识别包',
        network: 'Electron 在线语音服务不可用，请安装中文离线语音包后重试',
        noSpeech: '没有检测到语音，请靠近麦克风后重试',
        permission:
          '麦克风权限被拒绝，请在系统隐私设置中允许 GoodBuddy 使用麦克风',
        phrasesNotSupported: '当前语音识别服务不支持短语增强',
        badGrammar: '当前语音识别服务无法处理语法配置',
        generic: '语音识别失败，请检查麦克风和系统语音设置'
      }
    },
    knowledge: {
      select: '选择知识库，本次已启用 {{count}} 个',
      title: '选择本次对话检索的知识库',
      scope: '本次对话检索范围',
      documents: '{{count}} 个文档',
      modeLabel: '知识检索方式',
      auto: '模型决定',
      always: '每次先检索',
      autoDescription: '由模型判断当前问题是否需要查询知识库。',
      alwaysDescription: '在模型回答前，由 GoodBuddy 先查询一次已启用知识库。'
    },
    hints: {
      configureRuntime: '请先配置可用的模型或 Agent Runtime。',
      imageGeneration:
        '图像生成模型：输入画面描述后，生成结果会直接显示并保存到成果。',
    },
    errors: {
      pasteImageType: '仅支持粘贴 JPEG、PNG 或 WebP 图片',
      pasteFilePath: '无法读取此剪贴板文件，请保存到本地后通过附件按钮添加',
      pasteImageSize: '粘贴图片不能超过 512MB',
      addContext: '添加上下文失败'
    }
  },
  voiceSession: {
    reply: '语音回答',
    lookup: { searching: '正在查找对话…', reading: '正在读取对话…', completed: '已查询对话', failed: '查询对话失败，请重试。' },
    name: {
      assistant: '语音助手',
      conversation: '实时对话'
    },
    start: '开始实时对话',
    startDescription: '实时对话：直接说话，由当前 Agent 回答',
    startAssistant: '开始语音助手：用说话操作 GoodBuddy 和其他对话',
    available: '语音助手已可用，点击窗口右上角的耳机图标开始',
    addressNeeded: '语音助手已启用。在它的应用设置中填写语音服务地址后，窗口右上角才会出现图标',
    endAssistant: '{{state}} 点击结束语音助手',
    running: '{{name}}进行中',
    conversationRunning: '实时对话进行中，请先结束再开始语音助手',
    startFailed: '无法开始{{name}}',
    saveFailed: '无法打开原对话，语音回答未保存',
    openConversation: '返回对话',
    openAssistant: '打开助手对话',
    openTarget: '打开“{{title}}”',
    pageUnavailable: '此页面未启用，请先在商店或设置中启用',
    action: {
      sent: '已发给“{{title}}”',
      queued: '已在“{{title}}”中排队',
      created: '已新建“{{title}}”',
      stopped: '已停止“{{title}}”'
    },
    mute: '静音',
    unmute: '取消静音',
    interrupt: '打断',
    end: '结束',
    phase: {
      connecting: '正在连接…',
      listening: '请说话',
      muted: '麦克风已静音',
      hearing: '正在听…',
      transcribing: '正在识别…',
      thinking: '正在思考…',
      speaking: '正在回答',
      'waiting-answer': '等待你在屏幕上选择'
    },
    notice: {
      'answer-on-screen': 'Agent 的提问需要在对话中点选或填写',
      'nothing-to-speak': '回答没有适合朗读的内容，请在对话中查看'
    },
    ended: {
      hidden: '窗口已隐藏，{{name}}已结束',
      locked: '屏幕已锁定，{{name}}已结束',
      suspended: '电脑进入睡眠，{{name}}已结束',
      failed: '{{name}}意外中断',
      microphone: '麦克风已断开，{{name}}已结束'
    }
  },
  notices: {
    brandingSaved: '品牌设置已保存',
    updateAvailable: '发现 GoodBuddy {{version}}，可在“关于与更新”中查看',
    startupUpdateCheckFailed:
      '启动更新检查失败（{{source}}）：{{error}}',
    updateCheckFailed: '版本检查失败',
    updateCheckNetwork: '无法连接更新源，请检查网络或代理后重试',
    updateSources: {
      github: 'GitHub',
      mirror: '镜像节点'
    },
    channelConversationAutomatic:
      '通道项目的会话由客户端收到新消息后自动创建',
    deleteConversationCancelFailed:
      '停止会话中的运行任务失败，尚未删除对话',
    deleteConversationPersistenceFailed:
      '删除本地会话失败，已保留当前对话',
    deletedConversationBrowserCloseFailed: '关闭已删除对话的浏览器失败',
    conversationCopied: '对话已复制到剪贴板',
    messageCopied: '回复已复制到剪贴板',
    clipboardUnavailable: '无法访问剪贴板，请检查系统权限',
    conversationExported: '对话已导出',
    conversationBranched: '已创建并打开分支会话',
    conversationBranchFailed: '创建分支会话失败，请重试',
    imageUnavailable: '图片内容不可用',
    imageDownloadStarted: '图片下载已开始',
    remoteConversationReadOnly: '远程通道会话只能从对应消息应用继续发起',
    sendFailed: '发送失败',
    stopFailed: '停止生成失败，请重试',
    projectNotLoaded: '当前项目尚未加载。',
    browserControlUnavailable: '内置浏览器组件尚未加载，请重启 GoodBuddy',
    browserStopFailed: '停止浏览器失败，请重试',
    scheduleStarted: '定时任务已加入待执行队列',
    conversationQueueReadFailed: '待发送队列读取失败',
    conversationQueueReleaseFailed:
      '消息执行失败，且无法恢复到待发送队列',
    conversationQueueResumeFailed:
      '无法继续执行当前对话的待发送队列',
    conversationPersistenceFailed: '会话持久化失败，请检查本地存储',
    conversationPinFailed: '无法更新会话置顶状态，请重试',
    activityHistoryPersistenceFailed: '运行记录保存失败，请检查本地存储',
    activityHistoryReadFailed: '运行记录读取失败',
    remoteConversationRefreshFailed: '远程通道会话刷新失败',
    projectReadFailed: '项目读取失败',
    expertsReadFailed: '专家角色读取失败',
    appInfoReadFailed: '应用信息读取失败',
    workspaceChangesReadFailed: '工作区文件更改读取失败',
    tokenUsageReadFailed: 'Token 用量读取失败',
    resultsRefreshFailed: '成果列表刷新失败',
    generatedImageReadFailed: '生成图片读取失败',
    remoteMessage: '{{channel}} 收到新消息',
    memoryReadFailed: '长期记忆读取失败',
    schedulesReadFailed: '定时任务读取失败',
    taskHistoryReadFailed: '历史任务读取失败',
    attachmentDraftReadFailed: '附件草稿读取失败',
    attachmentDraftSaveFailed: '附件草稿保存失败',
    attachmentTargetNotEditable: '附件目标会话不可编辑',
    noLocalProject: '没有可用的本地项目',
    projectCannotCreateConversation: '当前项目不能创建会话，请先选择普通项目',
    resultHistoryReadFailed: '历史成果读取失败',
    knowledgeReadFailed: '本地知识库读取失败',
    selectProject: '请先选择项目',
     heartbeatReadFailed: '监督者读取失败',
     heartbeatRefreshFailed: '监督者刷新失败',
     heartbeatTaskPrompt: '请根据以下监督反馈制定可执行方案：',
    heartbeatTaskAdded: '已将“{{title}}”带入对话，请确认后发送',
    userStartedTask: '用户发起对话任务',
    conversationDeleted: '对应对话已被删除',
    localDataCleared:
      '本地对话、任务、记忆、自动监督、自动化和知识库索引已清除',
    selectKnowledgeBase: '请先选择知识库',
    knowledgeGraphRebuilt: '知识图谱已重新抽取',
    knowledgeSettingsUpdated: '知识库设置已更新',
    knowledgeRebuildCompleted: '已重建 {{count}} 个文档',
    knowledgeRebuildPartial:
      '知识库重建未全部完成：成功 {{rebuilt}} 个，失败 {{failed}} 个',
    knowledgeRebuildNotRunning: '当前没有可取消的知识库重建任务',
    knowledgeTaskNotRunning: '该任务已结束或当前无法取消',
    evidenceExcerpt: '{{source}}：{{excerpt}}'
  },
  markdown: {
    scrollableTable: '表格，可横向滚动',
    mermaidDiagram: 'Mermaid 图表，可横向滚动',
    mermaidLoading: '正在绘制 Mermaid 图表…',
    mermaidError: '无法绘制 Mermaid 图表，已保留原始图表代码。',
    mermaidActions: 'Mermaid 图表操作',
    mermaidViewSource: '查看源码',
    mermaidHideSource: '隐藏源码',
    mermaidOpenViewer: '打开大图',
    mermaidViewerTitle: 'Mermaid 大图',
    mermaidViewerHint: '使用滚轮或按钮缩放，拖动画布浏览。',
    mermaidViewerCanvas: '可缩放、可拖动的 Mermaid 图表',
    mermaidZoomOut: '缩小图表',
    mermaidZoomIn: '放大图表',
    mermaidResetZoom: '重置缩放',
    mermaidZoomLevel: '当前缩放比例',
    mermaidCloseViewer: '关闭 Mermaid 大图',
    mermaidExportPng: '导出 PNG',
    mermaidExporting: '正在导出 PNG…',
    mermaidExportError: '导出失败，请点击“导出 PNG”重试。',
    htmlPreview: 'HTML 预览',
    htmlPreviewNotice: '支持脚本交互与网络访问',
    htmlPreviewFrame: 'Agent 回复 HTML 预览',
    htmlActions: 'HTML 预览操作',
    htmlViewSource: '查看源码',
    htmlHideSource: '隐藏源码',
    htmlOpenViewer: '全屏预览',
    htmlViewerTitle: 'HTML 全屏预览',
    htmlViewerFrame: 'Agent 回复 HTML 全屏预览',
    htmlCloseViewer: '关闭全屏预览'
  }
} as const
