export const settings = {
  conversationImages: {
    allow: '允许 AI 在会话中调用',
    description: '开启后，支持工具调用的聊天助手可使用此模型生成和编辑图片，编辑能力取决于图片协议。结果保存在发起请求的会话中。',
    callable: '可在会话中调用',
    defaultBadge: '默认生图模型',
    setDefault: '设为默认生图模型',
    unavailable: '默认生图模型不可用，请开启该模型或明确选择其他图片模型。'
  },
  modelDownloadSources: {
    modelscope: 'ModelScope',
    'hugging-face': 'Hugging Face'
  },
  center: {
    title: '设置中心',
    description: '管理模型、Runtime、平台能力、消息通道与本地数据。',
    close: '关闭设置',
    categoriesAriaLabel: '设置分类'
  },
  categoryGroups: {
    general: '常规',
    execution: '模型与执行',
    extensions: '功能与扩展',
    system: '系统'
  },
  categories: {
    appearance: {
      label: '外观',
      navigationDescription: '主题、语言与品牌',
      description: '主题、语言与品牌定制'
    },
    platformFeatures: {
      label: '平台功能',
      navigationDescription: '功能入口与工作区能力',
      description: '管理快捷键、会话与通知、数据安全、默认工作目录和远程项目'
    },
    model: {
      label: '模型连接',
      navigationDescription: 'LLM、向量、重排、语音与文档识别',
      description: '管理模型、文档识别服务与凭据'
    },
    contextControl: {
      label: '上下文控制',
      navigationDescription: '各 Runtime 共用的上下文压缩线',
      description:
        '管理各 Runtime 共用的压缩触发阈值，以及最近原文预算和摘要模型'
    },
    documentParsing: {
      label: '文档解析',
      navigationDescription: '附件与知识库工作流、限制和解析测试',
      description: '配置聊天附件和知识库的解析工作流、页数限制与超时'
    },
    toolEnvironment: {
      label: '工具执行环境',
      navigationDescription: 'Node.js、Python 与 pip',
      description:
        '决定本机 Runtime、工具命令和 stdio MCP 使用哪个 node、npm、python、pip；不影响终端和远程 Host'
    },
    sshHosts: {
      label: '主机与远程执行',
      navigationDescription: 'SSH 主机、身份验证与连接探测',
      description:
        '管理 SSH 主机、固定主机密钥并验证远端执行环境；本机配置的 Skills 和 MCP 不会应用于远程主机'
    },

    roles: {
      label: '角色与提示词',
      navigationDescription: '角色、说明与系统提示词',
      description: '角色、说明与系统提示词'
    },
    about: {
      label: '关于与更新',
      navigationDescription: '版本检查与下载页',
      description: '检查所选官方更新源，不自动下载安装'
    }
  },
  actions: {
    testing: '测试中…',
    saveAndTestModel: '保存并测试模型',
    saveAndTestRuntime: '保存并测试 {{runtime}}',
    saving: '保存中…',
    saveSettings: '保存设置',
    testingParsing: '正在解析…',
    select: '选择',
    selectFile: '选择文件',
    clear: '清除',
    openConfigFile: '打开配置文件',
    revealInFolder: '在文件夹中显示',
    openConfigDirectory: '打开 {{runtime}} 配置目录',
    detecting: '检测中…',
    redetectRuntime: '重新检测 {{runtime}}',
    addCustom: '添加自定义',
    deleteConnection: '删除连接',
    clearAfterSave: '保存后清除',
    clearCredential: '清除凭据',
    done: '完成',
    cancel: '取消',
    clearing: '正在清除…',
    clearLocalData: '清除本地数据'
  },
  unsaved: {
    close: '当前设置有未保存更改。请先保存，或确认放弃更改后再关闭设置中心。',
    navigation: '当前设置有未保存更改。请先保存，或确认放弃更改后再切换分类。',
    keepEditing: '继续编辑',
    discardAndClose: '放弃更改并关闭',
    discardAndNavigate: '放弃更改并切换'
  },
  errors: {
    invalidModelUrl: '模型连接“{{name}}”的模型接口 URL 无效，请填写完整的 HTTP 或 HTTPS 地址（最多 2048 个字符）。',
    readSettings: '读取设置失败',
    detectRuntimes: 'Runtime 自动检测失败',
    readEmbeddingStatus: '读取向量模型状态失败',
    requireModelConnection: '请至少配置一个模型连接',
    invalidModelRequestHeaders:
      '模型连接“{{name}}”的自定义请求头无效',
    invalidModelRequestBody:
      '模型连接“{{name}}”的自定义请求体无效',
    invalidModelTokenLimits:
      '模型连接“{{name}}”的上下文上限需为不小于 32000 的整数，最大输出需为正整数',
    refreshEmbeddingAfterSave: '设置已保存，但刷新向量模型状态失败',
    speechModelsUnavailable: '当前版本未提供语音模型服务',
    saveSettings: '保存设置失败',
    testModel: '模型连接测试失败',
    testRuntime: 'Runtime 连接测试失败',
    embeddingDiagnosticUnavailable: '向量诊断服务不可用',
    testEmbedding: '向量模型测试失败',
    manageEmbeddingModel: '向量模型操作失败',
    selectFile: '选择文件失败',
    openRuntimeConfig: '打开 Runtime 配置失败',
    selectWorkspace: '选择工作区目录失败',
    retainModelConnection: '请至少保留一个模型连接',
    clearLocalData: '本地数据清除失败',
    documentParsingUnavailable: '文档解析服务不可用',
    readDocumentParsing: '读取文档解析设置失败',
    saveDocumentParsing: '保存文档解析设置失败',
    testDocumentParsing: '测试文档解析失败',
    manageDocumentOcrModel: 'OCR 模型操作失败'
  },
  notifications: {
    settingsSaved: '设置已保存',
    connectionSucceeded: '连接成功：{{label}}',
    systemOneTestSucceeded: 'System One 决策模型连接测试成功：{{label}}',
    modelGenerationTestSucceeded: '真实生成测试通过：{{label}}',
    documentParsingSaved: '文档解析设置已保存',
    documentParsingTestSucceeded: '文档解析测试完成'
  },
  credentials: {
    none: '尚未配置',
    encrypted: '已由系统安全存储加密',
    environment: '由环境变量提供',
    unreadable: '已保存，但当前无法读取',
    configuredPlaceholder: '已配置，留空保持不变',
    enterApiKey: '输入 API Key',
    noAuthentication: '无需认证',
    noAuthenticationDescription: '无需认证，不会发送 API Key',
    savedForConnection:
      '当前无需认证；已保存的 API Key 仍保留在此连接中'
  },
  runtime: {
    defaultProvider: '默认 Runtime',
    configCard: {
      title: '{{runtime}} 自有配置',
      fileLabel: '配置文件',
      pathAriaLabel: '{{runtime}} 配置文件路径',
      pathPlaceholder: '选择可信的本地 {{runtime}} 配置文件',
      unsavedHint: '保存设置后可直接打开或定位该文件。'
    },
    detection: {
      ready: '已就绪',
      notReady: '尚未就绪 · {{detail}}',
      unavailable: '尚未就绪',
      detecting: '正在检测…',
      notDetected: '尚未检测',
      statusLabel: '状态：',
      pathLabel: '路径：',
      versionLabel: '版本：',
      detailLabel: '检测详情：',
      details: {
        bundled: '内置 {{runtime}}{{versionSuffix}} 已就绪',
        configured: '自定义 {{runtime}}{{versionSuffix}} 已就绪',
        automatic: '已自动检测到 {{runtime}}{{versionSuffix}}'
      }
    },
    workspace: {
      title: '默认工作区',
      description: '当前项目未设置根目录时，Agent 才使用此默认位置',
      directoryLabel: '默认工作区目录'
    },
    bundledDescription: 'GoodBuddy 内置 Runtime，默认跟随文本模型连接',
    runtimeLabel: 'Runtime：',
    modelConfigurationLabel: '模型配置：',
    bundledRuntime: 'GoodBuddy 内置 {{runtime}}',
    ownConfiguration: '使用 {{runtime}} 自有配置',
    followGoodBuddy: '跟随 GoodBuddy · {{name}}（{{model}}）',
    noCompatibleModel: '尚未配置兼容的文本模型',
    permissions:
      '可用工具由所选 Runtime 和设置决定，调用过程会记录到活动。',
    customization: {
      title: '能力与默认配置',
      description:
        '设置当前 Runtime 的默认项并查看自带能力；清单不包含 GoodBuddy 分配的 Skills 或临时 MCP。',
      refresh: '刷新能力清单',
      retry: '重试',
      loading: '正在读取能力清单…',
      unsaved:
        '有未保存的 Runtime 定制更改，点击页面右上角“保存设置”统一保存。',
      discard: '撤销定制更改',
      unsavedClose:
        '请先保存或撤销 Runtime 定制更改，再关闭设置中心。',
      enabled: '已启用',
      disabled: '已停用',
      errors: {
        load: '读取能力清单失败',
        save: '保存 Runtime 定制失败'
      },
      inventory: {
        tabsAriaLabel: '能力清单',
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
        empty: '未发现',
        emptyDescription: '当前 Runtime 未报告此类别中的可用能力。',
        unsupported: '当前 Runtime 不支持',
        toolsUnsupported: '当前 Runtime 不支持静态发现 Tools',
        toolKind: {
          read: '读取',
          write: '文件修改',
          shell: '命令执行',
          network: '网络访问',
          agent: 'Agent 编排',
          interaction: '用户交互',
          other: '其他'
        },
        toolSource: {
          runtime: 'Runtime 内置',
          plugin: 'Runtime 插件',
          mcp: 'MCP',
          skill: 'Skill',
          unknown: '来源未知'
        },
      },
      agentMode: {
        primary: '主 Agent',
        subagent: '子 Agent',
        all: '主 Agent / 子 Agent'
      },
      status: {
        connected: '已连接',
        disabled: '已停用',
        failed: '失败',
        'needs-auth': '需要认证',
        unsupported: '不支持',
        unknown: '未知',
        error: '错误',
        'not-loaded': '未加载'
      },
      commandSource: {
        command: 'Runtime Command',
        mcp: 'MCP Prompt',
        skill: 'Skill Command',
        runtime: 'Runtime'
      },
      context: {
        title: '上下文与压缩'
      },
      opencode: {
        defaultAgent: '默认 Agent',
        runtimeDefault: '由 OpenCode 选择',
        agentDescription:
          '只影响 GoodBuddy 管理的本机 OpenCode；聊天中仍可为当前对话单独选择。'
      },
      continue: {
        editorTitle: 'Continue 配置预设',
        editPreset: '编辑配置预设',
        noPresets: '尚无预设',
        addPreset: '添加预设',
        removePreset: '删除预设',
        defaultPreset: '默认配置预设',
        noDefaultPreset: '不应用 GoodBuddy 预设',
        newPreset: '新 Continue 预设',
        presetName: '预设名称',
        presetDescription: '预设说明',
        rules: 'Rules',
        addRule: '添加 Rule',
        newRule: '新 Rule',
        newRuleContent: '在此输入每次请求都应遵守的规则。',
        ruleName: 'Rule 名称',
        ruleContent: '{{name}} 内容',
        removeRule: '删除 Rule {{name}}',
        prompts: 'Prompt 模板',
        addPrompt: '添加 Prompt',
        newPrompt: '新 Prompt',
        newPromptContent: '在此输入可从聊天输入区调用的 Prompt。',
        promptName: 'Prompt 名称',
        promptDescription: '{{name}} 说明',
        promptDescriptionPlaceholder: '可选，说明此 Prompt 的用途',
        promptContent: '{{name}} 内容',
        removePrompt: '删除 Prompt {{name}}',
        mergedRules: '查看最终合并的 {{count}} 条 Rule',
        emptyPresetTitle: '还没有 Continue 预设',
        emptyPreset: '使用上方“添加预设”创建 Rules 与 Prompt 模板。'
      }
    },
    advanced: '高级设置',
    sourceLegend: '模型配置来源',
    followRecommended: '跟随全局默认模型',
    goodBuddyModelSource: '使用 GoodBuddy 模型连接',
    goodBuddyConnection: 'GoodBuddy 模型连接',
    pinConnectionDescription: '选择默认项会跟随全局默认模型；选择具体连接会固定使用该连接。',
    incompatibleSuffix: '（不兼容）',
    serverAddress: 'Server 地址',
    bundledProgramPlaceholder: '留空使用 GoodBuddy 内置程序',
    customBinaryWarning:
      '自定义 {{runtime}} 可执行文件将以当前用户权限运行，请仅选择可信文件。',
    opencode: {
      title: 'OpenCode Agent',
      recommendation:
        '推荐直接跟随 GoodBuddy 模型。只有需要复用 OpenCode 原生模型、插件或 MCP 配置时，才切换到 Runtime 自有配置。',
      advancedDescription:
        '普通使用无需修改。这里可以指定自有配置文件，或覆盖内置程序与服务。',
      followDescription:
        '自动生成安全的运行期配置，无需维护 Runtime 配置文件。',
      ownDescription: '适合需要原生模型、插件或 MCP 配置的专业用户。',
      configDescription:
        'GoodBuddy 不会打开或暴露自动生成的运行期配置；这里只管理你明确选择的本地文件。',
      externalServerWarning:
        '外部 OpenCode Server 的模型、插件与工具由服务端管理，本地配置文件不会传给该服务。按请求授权的本机知识库工具也不会注入外部服务。',
      serverAriaLabel: 'OpenCode Server 地址',
      serverPlaceholder: '留空使用内置本机服务',
      serverDescription:
        '留空时自动启动 GoodBuddy 内置的本机 OpenCode 服务，无需安装或填写地址。',
      binaryPath: 'OpenCode 可执行文件路径'
    },
    continue: {
      title: 'Continue CLI',
      recommendation:
        '推荐直接跟随 GoodBuddy 模型。只有需要复用 Continue 原生模型、规则或 MCP 配置时，才切换到 Runtime 自有配置。',
      advancedDescription:
        '普通使用无需修改。这里可以指定自有配置文件，或覆盖内置程序。',
      followDescription:
        '自动生成安全的临时运行期配置，任务结束后立即删除。',
      ownDescription: '适合需要原生模型、规则或 MCP 配置的专业用户。',
      configDescription:
        'GoodBuddy 不会打开或暴露含临时凭据的运行期配置；这里只管理你明确选择的本地文件。',
      binaryPath: 'Continue 可执行文件路径',
      missingConfigWarning:
        '未指定配置文件时 Continue 将保持不可用，不会匿名加载远程默认模型。'
    },
    model: {
      title: '直连模型',
      description: 'GoodBuddy 直接调用模型连接',
      runtime: 'GoodBuddy 直连',
      recommendation:
        '直连模型没有独立的 Runtime 程序。模型和凭据在“设置 → 模型连接”中管理，上下文压缩在“设置 → 上下文控制”中管理。'
    },
    pi: {
      title: 'Pi',
      description: '本机编码 Agent · 使用 GoodBuddy 模型连接',
      recommendation:
        'Pi 只使用 GoodBuddy 的模型连接，不读取你自己的 ~/.pi 配置。默认跟随推荐连接，需要时可以固定一个连接。',
      connectionDescription:
        '支持 OpenAI Chat Completions、OpenAI Responses 和 Anthropic Messages 连接。',
      terminalNote:
        '“在终端中打开”需要本地工具环境中的标准 Node.js 22.19 或更高版本，可在“设置 → 工具执行环境”中查看。',
      unsupportedNote:
        'Pi 不提供待办清单、子代理和结构化提问，也不支持远程 Host 上的项目。'
    },
    manageModelConnections: '管理模型连接',
    deepseekHarness: {
      selectorLabel: 'DeepSeek Harness（预览）',
      title: 'DeepSeek Harness',
      previewDescription: '开发者预览 · OpenAI / Anthropic 协议',
      description:
        '由 GoodBuddy 内部维护固定 Host 与控制协议，复用锁定的 Harness 底层库；可调用已启用工具及 DSH 插件能力，并保留取消和工作区边界。',
      platformSource: '管理员环境优先，回退 GoodBuddy 兼容连接',
      environmentSource:
        '此选项实际使用管理员预置：{{model}}。',
      platformFallback:
        '未配置完整的管理员预置；已保存配置中的实际回退：{{name}} · {{model}}。',
      platformNoFallback:
        '没有可用的管理员预置或兼容的 GoodBuddy 连接。',
      platformSourceUnavailable:
        '模型来源信息不可用，请重新加载设置。',
      platformDraftFallback:
        '草稿兼容候选（未保存）：{{name}} · {{model}}。保存后按管理员环境重新解析来源。',
      platformDraftNoFallback:
        '未保存草稿中没有兼容回退连接。',
      followDescription: '使用下方选择的 GoodBuddy 模型连接，不读取管理员预置。',
      ownDescription:
        '先使用部署环境中完整的模型地址、模型名称和 API Key；未完整预置时回退 GoodBuddy 默认兼容连接，再回退首个兼容连接。',
      connectionNote:
        '连接需使用 API Key，协议可以是 OpenAI Chat Completions、OpenAI Responses 或 Anthropic Messages；不加载 Harness 用户 profile 或配置文件。',
      advancedDescription:
        '该 Runtime 始终使用 GoodBuddy 内置并固定版本的 Host，不加载用户 profile 或自定义 Host；已启用的市场插件由 GoodBuddy 托管并随 Host 启动。',
      marketplace: {
        title: 'DSH 插件市场',
        previewDescription: '预览 · npm 公共仓库',
        switch: {
          aria: '启用 DSH 插件市场',
          enabled: '已开启',
          disabled: '已关闭'
        },
        disabledDescription:
          '插件市场默认关闭。开启后才会连接公共 npm 目录并显示管理界面；关闭市场不会停用或卸载已有插件。',
        permissionNotice:
          '第三方插件的安装脚本、初始化代码及工具均以当前用户权限运行。已启用插件会向 Runtime 提供工具。请仅安装可信包。',
        refresh: '刷新',
        refreshAria: '刷新 DSH 插件市场',
        searchLabel: '搜索插件',
        searchPlaceholder: '按名称、包名、描述或许可证筛选',
        retry: '重试',
        loading: '正在加载插件目录…',
        catalogUnavailable:
          '无法刷新 npm 插件目录：{{detail}}。已安装插件仍可管理。',
        results: '显示 {{shown}} / {{total}} 个插件',
        noResults: '没有匹配的插件。',
        empty: 'npm 公共仓库中暂未找到 DSH 插件。',
        refineSearch: '当前最多显示 {{count}} 个插件，请缩小搜索范围。',
        notInCatalog: '此已安装插件目前不在 npm 市场目录中。',
        installed: '已安装',
        enabled: '已启用',
        disabled: '已停用',
        enableAria: '启用 {{name}}',
        install: '安装并启用',
        update: '更新到 {{version}}',
        installing: '正在安装…',
        installConfirmationTitle: '安装 {{name}}',
        installConfirmation:
          'npm 会运行该包及其依赖声明的安装脚本。安装后，插件初始化代码会随 DeepSeek Harness 启动。',
        trustConfirmation:
          '我信任 {{package}}，并了解其代码将以当前用户权限运行。',
        confirmInstall: '确认安装',
        cancel: '取消',
        remove: '移除',
        removeAria: '移除 {{name}}',
        confirmRemove: '确认移除',
        removeMessage: '移除 {{name}} 及其由 GoodBuddy 托管的文件？',
        startupFailure:
          '插件上次启动失败，已自动停用。确认配置或版本后可重新启用。',
        configuration: {
          open: '配置',
          close: '收起配置',
          label: '{{name}} 配置 JSON',
          help: '保存一个 JSON 对象并重启当前 Runtime，使配置传给插件。',
          save: '保存配置',
          invalid: '配置必须是有效的 JSON 对象。'
        },
        errors: {
          unavailable: '当前版本未提供 DSH 插件市场服务',
          readFailed: '读取 DSH 插件市场失败',
          operationFailed: 'DSH 插件操作失败'
        },
        notifications: {
          marketplaceEnabled: '已开启 DSH 插件市场',
          marketplaceDisabled: '已关闭 DSH 插件市场',
          installed: '已安装并启用 {{name}}',
          updated: '已更新 {{name}}',
          enabled: '已启用 {{name}}',
          disabled: '已停用 {{name}}',
          configured: '已保存 {{name}} 的配置',
          removed: '已移除 {{name}}'
        }
      }
    }
  },
  documentParsing: {
    recognition: {
      source: 'OCR 来源',
      savedSource: '已保存来源：{{source}}',
      title: '文档识别',
      manage: '管理模型',
      current: '当前模型：{{name}} · 来源：{{source}}',
      local: '本地模型',
      remote: '远程服务'
    },
    loading: '正在加载…',
    status: {
      title: '运行状态',
      description: '显示当前设备实际可用的解析能力',
      available: '可用',
      unavailable: '不可用',
      verified: '已校验',
      native: '原生文档解析',
      nativeDetail: '文本、HTML、文本型 PDF 和新式 Office 文档',
      conversion: '旧版 Office 转换',
      conversionUnavailable: '尚未实现，DOC、XLS、PPT 暂不可用',
      localOcr: '本地 OCR',
      localOcrModel: '当前 OCR：{{name}}',
      ocrReady: '模型已安装并通过 SHA-256 校验，可离线使用',
      ocrUnavailable: '模型尚未安装或校验失败，请从当前模型下载源获取',
      partialNotice:
        '基础文档解析可用。旧版 Office 转换尚未实现；扫描 PDF 可按场景模式使用本地 OCR。'
    },
    workflows: {
      title: 'PDF 解析模式',
      description: '直接选择各场景处理 PDF 文本层与扫描页面的方式',
      chat: '聊天与成果文件',
      knowledge: '知识库导入',
      testChat: '测试聊天与成果模式',
      testKnowledge: '测试知识库模式',
      unsavedNotice: '当前有未保存修改；保存后可测试实际生效的模式。',
      chatOptions: {
        auto: '自动识别（推荐）',
        fastText: '仅使用文本层',
        highFidelity: '全页 OCR'
      },
      chatDescriptions: {
        auto:
          '聊天附件和成果 PDF 优先使用文本层，仅对无有效文本的页面使用 OCR。',
        fastText:
          '聊天附件和成果 PDF 仅使用文本层，不运行 OCR；扫描件可能无法读取。',
        highFidelity: '对 PDF 的每一页运行 OCR，速度较慢。'
      },
      knowledgeOptions: {
        completeIndex: '自动识别（推荐）',
        fastIndex: '仅使用文本层',
        highFidelity: '全页 OCR'
      },
      knowledgeDescriptions: {
        'complete-index':
          '优先使用 PDF 文本层，仅对无有效文本的页面使用 OCR。',
        'fast-index':
          '仅使用 PDF 文本层，不运行 OCR；扫描页面不会进入索引。',
        'high-fidelity':
          '对 PDF 的每一页运行 OCR 后再分块和建立索引，速度较慢。'
      }
    },
    ocr: {
      title: 'OCR 识别',
      description: '按需安装本地模型，在设备上识别扫描 PDF',
      modelSelector: '当前 OCR 模型',
      modelSelectorDescription: '选择已保存，聊天附件和知识库将使用此模型。',
      pendingSelection: '模型选择尚未生效，点击“保存设置”后切换。',
      installedOption: '已安装',
      downloadableOption: '可下载',
      sourceUnavailableOption: '当前来源不可下载',
      unavailableOption: '当前版本不可用',
      openModelsDirectory: '打开模型目录',
      storagePrefix: '模型按需安装到',
      storageSuffix: '。可导出 ZIP，并在内网设备直接导入。',
      downloadSource: '当前模型下载源：{{source}}',
      recommended: '推荐',
      quality: {
        label: '质量：{{value}}',
        values: {
          basic: '基础',
          balanced: '均衡',
          high: '高'
        }
      },
      speed: {
        label: '速度：{{value}}',
        values: {
          fast: '快',
          balanced: '均衡',
          slow: '慢'
        }
      },
      languages: {
        中文: '中文',
        英语: '英语',
        '50 种语言': '50 种语言'
      },
      catalog: {
        'pp-ocrv6-tiny': {
          displayName: 'PP-OCRv6 Tiny',
          description:
            'PaddleOCR 官方轻量中文 OCR 模型，适合扫描 PDF 和图片的本地 CPU 识别。'
        },
        'pp-ocrv6-small': {
          displayName: 'PP-OCRv6 Small',
          description:
            'PaddleOCR 官方 50 语言 OCR 模型，在识别质量、速度和本地资源占用之间取得平衡。'
        },
        'pp-ocrv6-medium': {
          displayName: 'PP-OCRv6 Medium',
          description:
            'PaddleOCR 官方 50 语言高质量 OCR 模型，识别较慢，并需要更多内存且具有更高延迟。'
        }
      },
      installed: '已安装并校验',
      download: '下载',
      downloadAndSelect: '下载并启用',
      importZip: '导入 ZIP',
      exportZip: '导出 ZIP',
      delete: '删除',
      confirmDelete: '确认删除',
      cancel: '取消',
      openRepository: '打开 {{source}}',
      openDownloadSourceSettings: '模型下载源',
      catalogUnavailable: '当前版本没有可用的 OCR 模型目录。',
      selectedModelUnavailable:
        '已保存的 OCR 模型在当前版本不可用，请从上方选择并安装其他模型。',
      installBeforeSelecting:
        '请先下载或导入该模型；安装完成后会自动设为当前模型。',
      sourceUnavailableDescription:
        '{{source}} 暂不提供此模型的完整已验证文件。你仍可从 ZIP 导入，或点击“模型下载源”更换来源。',
      privacyNotice:
        'OCR 只在需要时由上方场景模式启用，并始终在本机通过 ONNX Runtime WebAssembly 运行，不会上传文档。',
      operations: {
        preparing: '正在准备模型文件',
        downloading: '正在从 {{source}} 下载',
        importing: '正在导入模型 ZIP',
        installing: '正在校验并安装'
      },
      accessibility: {
        downloadModel: '下载 {{name}}',
        importModelZip: '从 ZIP 导入 {{name}}',
        exportModelZip: '将 {{name}} 导出为 ZIP',
        deleteModel: '删除 {{name}}',
        cancelOperation: '取消 {{name}} 操作',
        downloadProgress: '{{name}} 下载进度',
        openRepository: '打开 {{name}} 的 {{source}} 页面'
      },
      notifications: {
        installed: '{{name}} 已安装',
        installedAndSelected: '{{name}} 已安装并设为当前模型',
        importedZip: '{{name}} 已从 ZIP 导入',
        importedAndSelected: '{{name}} 已导入并设为当前模型',
        exportedZip: '{{name}} 已导出为 ZIP',
        removed: 'OCR 模型已删除'
      }
    },
    advanced: {
      title: '高级解析设置',
      maximumPages: '单文档最大 OCR 页数',
      timeout: '每页 OCR 时间预算（秒）',
      description:
        '页数限制只计算实际进入 OCR 的页面；单页超过时间预算时会终止本次解析。'
    },
    diagnostic: {
      title: '解析测试结果',
      file: '文件',
      format: '格式',
      method: '处理方式',
      pages: '页数',
      ocrPages: 'OCR 页数',
      characters: '提取字符',
      duration: '耗时',
      preview: '文本预览',
      warnings: '警告',
      methods: {
        native: '原生解析',
        ocr: '本地 OCR',
        mixed: '原生解析与 OCR'
      },
      close: '关闭结果'
    },
    result: {
      tabsLabel: '解析结果',
      loading: '正在读取解析结果',
      loadFailed: '解析结果读取失败',
      reload: '重新读取',
      completeness: {
        complete: '解析完成',
        partial: '部分解析',
        'images-only': '仅图片，无可发送正文'
      },
      openOriginal: '打开原文件',
      originalUnavailable: '原文件不可用',
      textTab: '正文',
      imagesTab: '图片（{{total}}）',
      detailsTab: '详情',
      imageCounts: '已保存 {{saved}} 张 · 未保存 {{missing}} 张',
      noImages: '此结果没有提取图片；原生解析器可能只提取文字。',
      slideImageTitle: '幻灯片 {{page}} · 图片 {{index}}',
      pageImageTitle: '页 {{page}} · 图片 {{index}}',
      imageOnPage: '第 {{page}} 页图片',
      imageNotSaved: '第 {{page}} 页图片未保存',
      viewInImagesTab: '第 {{page}} 页图片 · 在图片中查看',
      imageUnavailable: '图片资源不可用',
      loadingImage: '正在读取图片',
      imageLoadFailed: '图片读取失败',
      retryImage: '重试读取图片',
      originalLoadFailed: '原图读取失败',
      viewLargeImage: '查看大图：{{location}}',
      locateInText: '{{location}} · 查看正文位置',
      selectImage: '选择 {{file}} 第 {{page}} 页图片',
      inDraft: '已在此会话草稿',
      removeFromDraft: '从草稿移除',
      removeFailed: '移除失败',
      parsedAt: '解析时间',
      duration: '耗时',
      seconds: '{{value}} 秒',
      confidence: '置信度',
      notProvided: '未提供',
      confidenceItem: '{{locator}}: {{value}}',
      itemSeparator: '；',
      restructure: '跨页整理',
      restructureChanged: '返回变化；请核对来源映射警告',
      restructureUnchanged: '未观察到变化',
      restructureNotRequested: '未请求',
      savedSettingsNote: '以下为解析时保存的配置。省略的高级项使用服务默认，实际值未提供。',
      parseWarnings: '解析警告',
      addToDraft: '添加到会话草稿',
      selectConversation: '选择会话后添加',
      projectUnavailable: '项目不可用',
      noProject: '未绑定项目',
      selectionSummary: '待添加 {{pending}} 张 · 已在草稿 {{attached}} 张',
      imagesAdded: '图片已添加到会话草稿：{{title}}',
      addImagesFailed: '添加图片失败',
      adding: '正在添加',
      addSelected: '添加所选图片',
      conversationsLoadFailed: '会话读取失败',
      draftLoadFailed: '草稿读取失败',
      createConversationFailed: '创建会话失败',
      newTargetConversation: '新建目标会话',
      goToConversation: '前往会话'
    },
    preview: {
      trigger: '查看解析结果',
      triggerNamed: '查看解析结果：{{name}}',
      dialogLabel: '解析结果：{{name}}',
      close: '关闭解析预览'
    },
    attachmentStatus: {
      parsing: '正在解析',
      original: '仅提供原件',
      skipped: '已跳过解析，仅提供原件',
      failed: '解析失败，仅提供原件',
      interrupted: '解析已中断，仅提供原件',
      complete: '解析完成',
      partial: '部分解析，请查看警告',
      'images-only': '没有可提取的文字，仅提供原件',
      textMode: '仅发送提取文字，原图保留',
      imageMode: '图片输入',
      imageUnsupported: '仅提供原件 · 模型看不到图片',
      imageUnconfirmed: '图片输入待确认'
    },
    attachmentActions: {
      more: '更多附件操作',
      moreNamed: '更多附件操作：{{name}}',
      menuLabel: '附件操作：{{name}}',
      readingSource: '正在读取已保存的解析来源',
      sourceHttp: '解析来源：HTTP PaddleOCR-VL（远程服务）',
      sourceLocal: '解析来源：本地 OCR',
      sourceReadFailed: '来源读取失败；操作仍使用已保存的解析设置',
      openOriginal: '打开原文件：{{name}}',
      editInDocumentTab: '在文档页签中编辑',
      extractText: '提取图片文字：{{name}}',
      reparse: '使用当前设置重新解析：{{name}}',
      sendOriginal: '改为发送原图：{{name}}',
      copyAndExtract: '添加到当前草稿并提取文字：{{name}}',
      copyAndReparse: '添加到当前草稿重新解析：{{name}}',
      copiedToDraft: '已按当前设置解析并添加到目标会话草稿',
      openSettings: '前往文档解析设置',
      skipParsing: '跳过解析，仅提供原件',
      skipParsingNamed: '跳过解析：{{name}}',
      retryParsing: '重新解析',
      retryParsingNamed: '重新解析：{{name}}',
      processing: '正在处理附件',
      cancelParsing: '取消解析',
      actionFailed: '附件操作失败'
    },
    queuedAttachments: {
      dialogLabel: '入队时的附件',
      help: '这里显示入队时的内容。需要修改附件时，请先将整条输入恢复到草稿。',
      close: '关闭附件预览',
      loadFailed: '队列附件读取失败',
      loading: '正在读取附件',
      empty: '此输入没有附件。',
      viewImage: '查看图片 {{name}}'
    },
    test: {
      run: '测试解析',
      running: '正在测试解析',
      menuLabel: '选择测试场景',
      fileRunning: '正在解析测试文件',
      cancel: '取消解析'
    },
    httpStatus: {
      configured: '已配置',
      notConfigured: '未配置',
      detail: '远程 OCR；解析能力请使用真实文件测试，与本地模型安装状态无关。'
    },
    ocrErrors: {
      idleReleased: '本地 OCR 空闲资源已释放',
      parseFailed: '本地 OCR 解析失败',
      pageTimeout: '单页 OCR 解析超时',
      modelSwitched: '本地 OCR 模型已切换',
      serviceUnavailable: '文档解析服务不可用',
      loadTimeout: '本地 OCR 模型加载超时，请重试',
      workerError: '本地 OCR Worker 异常',
      modelMismatch: '本地 OCR 模型与请求不匹配',
      initFailed: '本地 OCR 初始化失败',
      loadBusy: 'OCR 正在处理任务，请等待完成后再加载',
      releaseBusy: 'OCR 仍有活动或排队任务，无法释放共享 Worker；请等待任务结束',
      released: '用户已释放 OCR 模型',
      cancelled: '本地 OCR 解析已取消',
      closed: '本地 OCR 服务已关闭'
    },
    ocrWarnings: {
      pageNoText: '第 {{pageNumber}} 页未识别到文字',
      imageNoText: '图片中未识别到文字'
    },
    httpOcr: {
      title: 'HTTP PaddleOCR-VL',
      help: '需要 OCR 的页面或图片将发送到此服务；快速文本模式不自动上传，主动提取图片文字仍使用此服务。',
      serviceUrl: '服务地址',
      authentication: '认证方式',
      authNone: '无需认证',
      authBearer: 'Bearer API Key',
      credentialSaved: '已保存凭据；留空保持原值',
      credentialMissing: '未配置凭据',
      clearOnSave: '保存时清除凭据',
      checkOk: '服务可连接，解析能力需用文件测试。检查时间：{{time}}',
      checkFailed: '连接检查失败',
      checking: '正在检查连接',
      check: '检查连接',
      advancedTitle: 'HTTP 高级设置',
      advancedNote: '高级能力取决于服务部署；接口声明不代表模型已安装或效果已经实测。',
      contentFilter: '内容过滤',
      restoreDefaults: '恢复默认',
      filterHelp: '直接选择需要保留的内容；修改后将使用自定义过滤设置。',
      keepLabel: '保留{{label}}',
      contentLabels: {
        header: '页眉文字', header_image: '页眉图片', footer: '页脚文字',
        footer_image: '页脚图片', number: '页码', footnote: '脚注', aside_text: '侧栏文字'
      },
      booleanOptions: {
        useDocOrientationClassify: '方向分类', useDocUnwarping: '页面去扭曲',
        useLayoutDetection: '版面检测', useChartRecognition: '图表识别',
        useSealRecognition: '印章识别', useOcrForImageBlock: '图片块文字识别',
        prettifyMarkdown: '美化 Markdown', showFormulaNumber: '显示公式编号',
        formatBlockContent: '格式化块内容', mergeLayoutBlocks: '合并版面块', layoutNms: '版面非极大值抑制'
      },
      optionDefault: '服务默认',
      optionOn: '开启',
      optionOff: '关闭',
      timeout: 'HTTP 请求超时（秒）',
      generationTitle: '版面与生成参数',
      generationNote: '留空使用服务默认；接口字段的实际边界与效果需用当前部署测试。',
      numericOptions: {
        layoutThreshold: '版面检测阈值', layoutUnclipRatio: '版面扩展比例',
        repetitionPenalty: '重复惩罚', temperature: '采样温度', topP: 'Top P',
        minPixels: '最小像素数', maxPixels: '最大像素数', maxNewTokens: '最大输出 Token'
      },
      textOptions: { promptLabel: '提示标签', layoutMergeBboxesMode: '边框合并模式' },
      layoutShape: '版面形状',
      restructureOptions: { mergeTables: '合并跨页表格', relevelTitles: '调整标题层级' },
      restructureNote: '跨页整理会增加请求；当前部署尚未验证合并效果。来源无法映射时报告未完成并保留逐页结果。'
    }
  },
  model: {
    typeAriaLabel: '模型类型',
    types: {
      llm: {
        label: 'LLM 模型',
        description: '配置对话、推理和图片生成使用的模型连接。'
      },
      embedding: {
        label: '向量模型',
        description: '配置知识库语义检索与 GraphRAG 使用的向量模型。'
      },
      rerank: {
        label: '重排模型',
        description: '配置知识检索候选结果的学习型相关性重排模型。'
      },
      speech: {
        label: '语音输入',
        description:
          '选择已安装模型后保存设置生效；模型可按需下载或通过 ZIP 离线迁移。'
      }
    },
    profile: {
      seededDefaultName: '默认模型',
      copy: '复制连接',
      copyAriaLabel: '复制模型连接 {{name}}',
      copySuffix: '（副本 {{index}}）',
      copyDescription: '复制当前配置和 API Key，保存后生效',
      credentialCopyPending: '保存时复制源连接的 API Key',
      advanced: '高级设置',
      generatedName: '模型连接 {{count}}',
      title: 'LLM 模型连接',
      description:
        '支持 OpenAI Responses、Anthropic Messages 和 OpenAI 兼容 Chat Completions；图片模型使用独立的 OpenAI Images Generations 接口类型。“保存并测试模型”会发送一次真实文本或图片生成请求，可能产生服务商用量费用。',
      listAriaLabel: '模型连接列表',
      listTitle: '连接列表',
      editAriaLabel: '编辑模型连接 {{name}}',
      defaultBadge: '默认',
      imageBadge: '图像',
      detail: '连接详情',
      defaultConnection: '默认连接',
      imageGeneration: '图像生成',
      deleteAriaLabel: '删除模型连接 {{name}}',
      name: '名称',
      endpoint: '模型接口 URL',
      model: '模型',
      protocol: '接口协议',
      protocolAriaLabel: '接口协议 {{name}}',
      openAiCompatibleProtocol: 'OpenAI 兼容 Chat Completions',
      imageProtocol: 'OpenAI Images Generations（图像生成）',
      systemOneProtocol: 'System One 决策模型',
      decisionModelBadge: '决策模型',
      roleSelectionBadge: '角色选择', roleSelectionBadgeTitle: '自动选择会话角色',
      useForRoleSelection: '用作角色选择模型', useForRoleSelectionHint: '启用角色路由后生效',
      authentication: '认证方式',
      authenticationAriaLabel: '认证方式 {{name}}',
      supportsImageInput: '支持图像输入',
      supportsImageInputDescription:
        '启用后，GoodBuddy 可将图片上下文发送给此模型连接。',
      contextWindow: '上下文上限（可选）',
      contextWindowDescription:
        '直接填写 token 数，例如 200000，最小为 32000。留空表示未知；此值仅用于 GoodBuddy 本地预算计算。',
      maximumOutput: 'Anthropic 最大输出',
      maximumOutputDescription:
        'Anthropic Messages 协议要求每次请求提供该值。直接填写 token 数，例如 32000，需为正整数；留空时使用 32000。它只限制单次模型响应，不限制工具调用轮次或累计用量。',
      reasoning: {
        label: '思考程度',
        description: '选择该模型连接的默认思考级别；选择“自动”时不添加思考参数。',
        unrecognized: '未识别模型，使用自动模式；可在高级请求体中自行配置。',
        runtimeHint: '此设置会用于直连模型和共享该连接的 Runtime。',
        level: { auto: '自动', none: '关闭', low: '低', medium: '中', high: '高', xhigh: '很高', max: '最高' }
      },
      imageQuality: '图片质量',
      imageQualityAriaLabel: '图片质量 {{name}}',
      quality: {
        auto: '自动',
        low: '低',
        medium: '中',
        high: '高'
      },
      imageQualityDescription: '仅用于 OpenAI 兼容图像生成请求。',
      requestHeaders: '自定义请求头',
      requestHeadersDescription:
        '填写 JSON 对象，值必须是字符串。直连、Continue、OpenCode 和 DeepSeek Harness 会在原生支持范围内使用；认证、协议和 Runtime 生成的请求头优先。',
      requestHeadersInvalid:
        '请输入有效的 JSON 对象；值必须是字符串，且不能包含认证或传输保留字段。',
      requestBody: '自定义请求体',
      requestBodyDescription:
        '填写 JSON 对象，与请求体做顶层浅合并。直连和 Continue 支持；受管远程 OpenCode 由模型网关支持。本地 OpenCode 与 DeepSeek Harness 不使用此项。模型、消息、工具和流式等 Runtime 字段优先。',
      requestBodyInvalid:
        '请输入有效的 JSON 对象；不能包含模型、消息、工具、流式或其他保留字段。',
      requestCustomizationWarning:
        '请勿在此处填写 API Key 或其他密钥。这些值作为普通连接设置保存；凭据请使用上方 API Key 字段。',
      compatibilitySummary:
        '直连模型：{{directCapability}} · Continue：{{continueCompatibility}} · OpenCode：{{openCodeCompatibility}} · DeepSeek Harness：{{deepseekHarnessCompatibility}}',
      textChat: '文本对话',
      compatible: '兼容',
      incompatible: '不兼容',
      incompatibleImageProtocol: '不兼容（不支持图像生成协议）',
      incompatibleHarnessProtocol:
        '不兼容（需 Chat Completions、API Key 和 HTTP/HTTPS 地址）',
      secureStorageWarning:
        '当前系统密钥服务不可用。为了避免明文落盘，请使用环境变量提供 API Key。'
    },
    test: {
      title: '模型连接测试',
      status: {
        running: '正在测试…',
        cancelling: '正在停止…',
        succeeded: '测试通过',
        failed: '测试失败',
        cancelled: '已停止'
      },
      request: '发送请求',
      prompt: '提示词',
      response: '收到响应',
      firstToken: '首个 token',
      kindText: '正文',
      kindReasoning: '思考',
      complete: '完成',
      total: '总耗时 {{duration}}',
      tokens: '输入 {{input}} / 输出 {{output}} tokens',
      reply: '回复',
      reasoning: '思考',
      reasoningCharacters: '{{count}} 个字符',
      failed: '失败',
      phase: {
        connect: '连接阶段',
        'first-token': '等待首个 token',
        stream: '接收输出'
      },
      waiting: {
        request: '准备请求…',
        response: '等待响应…',
        'first-token': '等待首个 token…',
        stream: '接收输出…'
      },
      copy: '复制日志',
      copied: '已复制到剪贴板',
      copyFailed: '复制失败，无法访问剪贴板',
      stop: '停止测试',
      stopping: '正在停止…',
      cancelled: '已停止',
      cancelledByUser: '测试已由用户停止，请求已中断',
      dismiss: '关闭'
    },
    embedding: {
      title: '向量模型连接',
      description: '管理内置本地推理和 OpenAI 兼容向量模型连接',
      enabled: '启用向量模型',
      addConnection: '添加向量模型连接',
      newConnectionName: '向量模型连接',
      connectionName: '连接名称',
      authentication: '认证方式',
      noAuthentication: '无需认证',
      endpoint: '向量接口 URL',
      endpointDescription: '填写完整的 OpenAI 兼容 Embeddings 端点。',
      modelName: '模型名称',
      builtinDataLocation:
        '本机知识分块 → GoodBuddy 本地推理进程 → 本地 SQLite',
      builtinUnavailable: '模型工件尚未完成发布校验，当前不可安装',
      optionalApiKey: 'API Key（可选）',
      optionalApiKeyPlaceholder: '本地无认证服务可留空',
      installed: '已安装并通过校验',
      notInstalled: '尚未安装',
      progress: '安装中… {{percent}}%',
      removeBuiltin: '移除本地模型 {{name}}',
      privacyDescription:
        '仅向所填接口发送已启用知识库的分块文本。API Key 由系统安全存储加密；向量服务失败时会明确标记未使用向量检索，并显示实际检索通道。'
    },
    rerank: {
      title: '重排模型连接',
      description: '使用 Cohere 兼容 Rerank 接口提升知识检索排序质量',
      enabled: '启用学习型重排',
      endpoint: '重排接口 URL',
      endpointDescription: '填写完整的 Cohere 兼容 Rerank 端点。',
      modelName: '模型名称',
      optionalApiKey: 'API Key（可选）',
      optionalApiKeyPlaceholder: '本地无认证服务可留空',
      privacyDescription:
        '仅向所填接口发送检索查询和候选知识片段。API Key 由系统安全存储加密；重排服务失败时保留原始检索排序。'
    }
  },
  contextControl: {
    enabled: '自动压缩较早的对话',
    enabledDescription:
      '默认开启。各 Runtime 共用同一压缩阈值：直连模型和 Continue 由 GoodBuddy 生成摘要，OpenCode、Pi 和 DeepSeek Harness 使用自带压缩。原始聊天记录不会被删除。',
    usageNotice: '生成摘要会产生额外的模型用量。',
    triggerTokens: '压缩触发阈值',
    triggerTokensDescription:
      '上下文达到约 {{tokens}} tokens 时开始压缩，输入框旁的圆环按此阈值显示占用比例。OpenCode 使用自有配置时除外：何时压缩由其自有配置决定，圆环不显示占用比例。',
    recentRawTokens: '最近原文预算',
    recentRawTokensDescription:
      '压缩后尽量保留最近 {{tokens}} tokens 的完整问答原文。用于直连模型、Continue 和 DeepSeek Harness（最多保留阈值的一半）；OpenCode 和 Pi 按自带规则保留。',
    summaryModel: '摘要模型',
    currentModel: '当前对话使用的模型（推荐）',
    summaryModelDescription:
      '仅用于直连模型和 Continue。图像生成连接不能用于摘要。指定连接不可用时，本次压缩会停止并保留原始输入。',
    compressedContext:
      '直连模型和 Continue 压缩后的上下文 = 较早对话的摘要（预留约 8K tokens，实际长度由摘要模型决定）+ 最近约 {{tokens}} tokens 的问答原文 + 当前问题（始终完整保留）。',
    modelLimits:
      '各模型连接的可选上下文上限在“模型连接”中配置。已填写时，使用该连接的 Runtime 会在模型上限前提前触发压缩。',
    manageModelLimits: '管理模型上下文上限',
    advanced: '高级设置',
    summaryPrompt: '摘要提示词',
    summaryPromptDescription:
      '提示词作为受信任的摘要指令发送；对话内容始终按不可信历史数据处理。',
    restoreDefaultPrompt: '恢复默认提示词'
  },
  localData: {
    title: '本地数据与隐私',
    description:
      '清除本机对话、活动记录和知识库索引。已保存的 Runtime 凭据和原目录文件不会被删除。'
  },
  roles: {
    smartRouting: {
      title: 'Subagent 智能路由',
      description: '按问题内容自动选择最匹配的专家角色',
      enabled: '启用 Subagent 智能路由',
      help:
        '默认关闭。未显式选择专家或团队时，自动选择 1 位专家；专家提示词作为角色提示词，由当前会话的 Runtime 直接执行。'
    }
  },
  appearance: {
    frostedGlass: {
      label: '透明磨砂特效',
      description: '应用于顶栏和展开的运行待办卡片，保存后立即生效。',
      retry: '重试'
    },
    chatMinimap: {
      label: '滚动条缩略图',
      description: '在消息区右侧用缩略图代替滚动条，悬停时展开，可点击或拖动定位。保存后立即生效。'
    },
    theme: {
      title: '界面主题',
      description: '选择后立即应用，并保存在此设备',
      ariaLabel: '界面主题',
      options: {
        system: {
          label: '跟随系统',
          description: '随操作系统自动切换'
        },
        light: {
          label: '亮色',
          description: '明亮、清晰的工作界面'
        },
        dark: {
          label: '暗色',
          description: '降低暗光环境下的亮度'
        }
      }
    },
    layout: {
      title: '界面布局',
      description: '选择后立即应用，并保存在此设备。切换不会影响会话、草稿和工作栏内容。',
      ariaLabel: '界面布局',
      options: {
        classic: {
          label: '经典布局',
          description: '应用入口与会话列表集中在左侧'
        },
        workbench: {
          label: '工作台布局',
          description: '独立应用导航，圆润分区的工作空间'
        }
      }
    },
    language: {
      title: '界面语言',
      description: '选择后立即应用，并保存在此设备',
      ariaLabel: '界面语言',
      options: {
        system: {
          label: '跟随系统',
          description: '中文系统使用简体中文，其他系统使用 English'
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
      title: '品牌定制',
      description: '定制左上角品牌名称、副标题与 Logo',
      previewLabel: '品牌效果预览',
      fields: {
        name: '品牌名称',
        subtitleZhCN: '中文副标题',
        subtitleEnUS: '英文副标题'
      },
      logo: {
        select: '选择 Logo',
        useDefault: '使用默认 Logo',
        help:
          '支持 PNG、JPEG 或 WebP，尺寸不超过 4096 × 4096，文件不能超过 512 KB'
      },
      actions: {
        restore: '恢复默认',
        save: '保存品牌设置'
      },
      errors: {
        unsupportedLogo: '请选择 PNG、JPEG 或 WebP 图片',
        logoTooLarge: 'Logo 文件不能超过 512 KB',
        invalidLogo: 'Logo 图片无效、格式不符或尺寸过大',
        readLogoFailed: '读取 Logo 失败，请重新选择',
        saveFailed: '保存品牌设置失败，请检查本地存储后重试'
      }
    }
  }
} as const
