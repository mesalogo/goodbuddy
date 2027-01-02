export const settingsSections = {
  modelDownloadSources: {
    modelscope: 'ModelScope',
    'hugging-face': 'Hugging Face'
  },
  sshHosts: {
    loading: '正在读取 SSH 主机…',
    loadFailedTitle: 'SSH 主机加载失败',
    listLabel: 'SSH 主机列表',
    list: {
      expandNamed: '展开 {{name}} 的详情',
      collapseNamed: '收起 {{name}} 的详情',
      validated: '已验证',
      environmentUpdating: '安装中',
      environment: {
        current: '环境就绪',
        'update-available': '环境待更新',
        'not-installed': '环境未安装',
        unknown: '环境未检查'
      },
      projects: '{{count}} 个项目'
    },
    search: {
      label: '搜索主机',
      placeholder: '搜索名称或地址',
      noResults: '没有匹配的主机',
      clear: '清除搜索'
    },
    securityNotice:
      '添加或编辑主机时，GoodBuddy 会先检查 Host Key，再发送认证凭据并执行有界系统探测。只有全部成功后才会保存主机和加密密码。',
    secureStorageUnavailable:
      '系统安全存储当前不可用，不能新增或替换 SSH 密码。系统 SSH Agent 认证仍可使用。',
    empty: {
      title: '尚未配置 SSH 主机',
      description:
        '通过引导流程核对主机身份、验证认证并探测远端系统。取消或验证失败不会保留新主机。'
    },
    fields: {
      name: '主机名称',
      hostname: '主机地址',
      port: '端口',
      username: '用户名',
      authentication: '认证方式',
      passwordAction: '密码处理',
      password: 'SSH 密码'
    },
    authentication: {
      password: '密码',
      'system-agent': '系统 SSH Agent'
    },
    passwordActions: {
      keep: '保留已保存密码',
      replace: '输入新密码'
    },
    passwordNotice: '密码用于 SSH 认证，验证成功后加密保存到系统安全存储。',
    passwordHelp:
      '由 Main 进程处理密码，不会写入命令行、日志或普通设置文件。',
    credentialSources: {
      none: '尚未配置',
      encrypted: '已由系统安全存储加密',
      'system-agent': '使用系统 SSH Agent',
      unreadable: '已保存，但当前无法读取'
    },
    status: {
      credential: '认证凭据',
      validation: '验证状态',
      validated: '已验证并保存',
      needsValidation: '需要重新验证'
    },
    hostKey: {
      title: 'SSH 主机密钥',
      verified: '已固定',
      unverified: '尚未验证',
      firstUse: '这是首次看到该主机密钥。',
      matches: '本次看到的主机密钥与已固定密钥一致。',
      changed: '主机密钥已变化，可能是服务器重装，也可能是中间人攻击。',
      previousFingerprint: '此前固定的指纹',
      observedFingerprint: '本次看到的指纹',
      verifyOutOfBand:
        '请通过管理员或其他可信渠道核对 SHA-256 指纹。不要仅因为地址看起来正确就接受。',
      confirmedOutOfBand: '我已通过可信渠道核对并确认本次指纹'
    },
    testResult:
      '已连接 · {{platform}}/{{architecture}} · {{latency}} 毫秒',
    environment: {
      title: '远程运行环境',
      description:
        '更新 Host 可能替换 Agent 和 Runtime，并中断正在进行的远程工作；Host 配置和项目文件会保留。',
      loading: '正在读取 Agent 和 Runtime 版本…',
      notChecked:
        '尚未检查版本。本页面不会自动连接主机；点击“刷新版本”可检查版本。',
      methodLabel: '安装方式',
      methodSelectorNamed: '{{name}} 的远程环境安装方式',
      actions: {
        install: '安装远程环境',
        installNamed: '为 {{name}} 安装远程环境',
        update: '更新远程环境',
        updateNamed: '为 {{name}} 更新远程环境',
        reinstall: '重新安装',
        reinstallNamed: '为 {{name}} 重新安装远程环境'
      },
      cancelUpdate: '取消更新',
      cancelUpdateNamed: '取消 {{name}} 的远程运行环境更新',
      cancelling: '正在取消…',
      refresh: '刷新版本',
      refreshNamed: '刷新 {{name}} 的远程运行环境版本',
      progress: {
        preparing: '正在准备安装…',
        probing: '正在检查远程主机环境…',
        downloading: '正在传输运行环境包…',
        verifying: '正在校验运行环境包…',
        applying: '正在应用远程运行环境…',
        'installing-agent': '正在安装 GoodBuddy Agent…',
        'installing-runtime': '正在安装 Runtime…',
        'checking-health': '正在检查远程运行环境…',
        finalizing: '正在完成远程运行环境更新…',
        complete: '远程运行环境安装完成',
        cancelling: '正在取消远程运行环境更新…'
      },
      methods: {
        auto: '自动',
        'remote-download': 'Host 下载',
        'goodbuddy-transfer': 'GoodBuddy 传输'
      },
      sources: {
        github: 'GitHub',
        mirror: '镜像节点'
      },
      remoteDownloadUnavailable: {
        'package-unavailable':
          '当前下载源没有适用于此主机的安装包。仍可通过 GoodBuddy 安装。',
        'missing-tools':
          '远程主机缺少直接下载或解包所需的系统工具。仍可通过 GoodBuddy 安装。',
        'home-unwritable':
          '远程主机的用户目录不可写，无法直接下载安装。请修复权限后刷新，或通过 GoodBuddy 安装。',
        'insufficient-disk-space':
          '远程主机没有足够的可用空间下载安装包。请释放空间后刷新，或通过 GoodBuddy 安装。',
        'source-unreachable':
          '远程主机无法连接所选下载源（{{source}}）。请检查网络后刷新，或通过 GoodBuddy 安装。',
        'probe-failed':
          '无法完成远程主机直连能力检查。可直接重试由远程主机安装、刷新检查，或通过 GoodBuddy 重新安装。'
      },
      remoteDownloadPackageSize: '安装包大小：{{size}}',
      errors: {
        updateFailed: '更新远程运行环境失败，请重试',
        cancelled: '远程运行环境更新已取消，可重试',
        cancelFailed: '取消远程运行环境更新失败',
        reinstallFailedSummary:
          '本次重新安装未完成；正在重新检查当前版本。'
      },
      component: '组件',
      status: '状态',
      installed: 'Host 已安装',
      expected: 'GoodBuddy 所需',
      notInstalled: '尚未安装',
      versionDetail: 'Linux · {{architecture}}',
      states: {
        current: '版本匹配',
        'update-available': '待更新',
        'not-installed': '未安装'
      }
    },
    wizard: {
      eyebrow: 'SSH 主机验证',
      createTitle: '添加并验证 SSH 主机',
      editTitle: '编辑并重新验证 SSH 主机',
      description:
        '依次确认连接信息、主机身份和认证。此流程只执行固定系统探针，不会安装远程 Agent。',
      progress: '第 {{current}} / {{total}} 步',
      stepsLabel: 'SSH 主机验证步骤',
      steps: {
        details: '连接信息',
        hostKey: '主机身份',
        authentication: '认证探测',
        success: '完成'
      },
      details: {
        title: '填写连接信息',
        description:
          '下一步只建立认证前 SSH 握手并读取 Host Key，不会发送密码或使用 SSH Agent 签名。',
        passwordUnavailable:
          '系统安全存储不可用，因此当前只能选择系统 SSH Agent。'
      },
      authentication: {
        title: '验证认证和远端系统',
        description:
          'GoodBuddy 将只信任刚刚核对的 Host Key，并运行固定、有超时和输出上限的系统探针。',
        agentHelp:
          '将使用当前系统 SSH Agent。GoodBuddy 不启用 Agent Forwarding，也不会把 Agent 转发到远端。',
        testingTitle: '正在认证并探测远端系统…',
        testingDescription:
          '主机尚未保存。认证失败后可修改凭据并重试。'
      },
      success: {
        title: '主机已验证并保存',
        description:
          '“{{name}}”的 Host Key、认证凭据和连接信息已原子保存。',
        system: '远端系统',
        latency: '连接耗时',
        shell: 'Shell',
        home: 'Home 目录'
      }
    },
    removeMessage:
      '删除“{{name}}”会清除本机保存的连接信息和加密凭据。关联项目只删除本地记录，不会连接主机，也不会删除远端目录或内容。',
    removeProjectsHeading: '同时删除以下关联项目记录：',
    actions: {
      add: '添加主机',
      retry: '重试',
      edit: '编辑',
      validate: '验证并保存',
      editNamed: '编辑 {{name}}',
      validateNamed: '验证 {{name}}',
      inspecting: '正在检查…',
      remove: '删除',
      removeNamed: '删除 {{name}}',
      confirmRemove: '确认删除',
      cancel: '取消',
      closeDialog: '关闭 SSH 主机验证',
      inspectAndContinue: '检查 Host Key',
      back: '上一步',
      continueToAuthentication: '确认身份并继续',
      trustChangedAndContinue: '确认替换并继续',
      validateAndSave: '验证并保存',
      validating: '正在验证…',
      done: '完成'
    },
    validation: {
      nameRequired: '请输入主机名称',
      hostnameRequired: '请输入主机地址',
      portInvalid: '端口必须是 1 到 65535 之间的整数',
      usernameRequired: '请输入用户名',
      confirmFingerprint: '请先通过可信渠道核对并确认 Host Key 指纹',
      passwordRequired: '请输入 SSH 密码',
      passwordStorageRequired:
        '系统安全存储不可用，无法为此配置保存 SSH 密码；请选择系统 SSH Agent'
    },
    errors: {
      unavailable: '当前版本未提供 SSH 主机设置服务',
      readFailed: '读取 SSH 主机失败',
      inspectFailed: '检查 SSH 主机密钥失败',
      validationFailed: 'SSH 认证或远端系统探测失败',
      removeFailed: '删除 SSH 主机失败',
      environmentUnavailable: '远程运行环境版本服务不可用',
      environmentReadFailed: '读取远程运行环境版本失败'
    },
    notifications: {
      removed: 'SSH 主机“{{name}}”已删除',
      environmentUpdated: 'SSH 主机“{{name}}”的远程运行环境已更新'
    }
  },
  speech: {
    realtime: {
      tabs: { label: '语音助手设置', general: '通用设置', model: '模型设置', mcp: 'MCP' },
      start: '启动',
      startDescription: '从窗口右上角、托盘菜单或快捷键开始',
      enable: '启用语音助手',
      enableHelp: '启用并填写语音服务地址后，右上角图标、托盘菜单项和快捷键才会出现或生效。关闭不影响对话中的实时语音。',
      addressMissing: '还没有填写语音服务地址，语音助手暂时不会出现。',
      openModel: '前往模型设置',
      mcp: {
        ownTools: 'GoodBuddy 控制',
        ownToolsDescription: '用来指挥其他对话和切换页面。语音助手始终可用；其他对话能否使用，在商店的 MCP 页设置',
        tools: {
          goodbuddy_app_conversation_search: { name: '查找对话', description: '按关键词或状态查找，不给关键词时列出最近的对话' },
          goodbuddy_app_conversation_read: { name: '读取对话', description: '读取一个对话最近的消息和当前状态' },
          goodbuddy_app_conversation_create: { name: '新建对话', description: '在指定项目中新建对话，可以同时交代任务' },
          goodbuddy_app_conversation_send: { name: '发送消息', description: '把任务交给另一个对话，对方正忙时排队等待' },
          goodbuddy_app_conversation_stop: { name: '停止任务', description: '停止一个对话正在进行的回答，已排队的消息保留' },
          goodbuddy_app_open: { name: '打开对话或页面', description: '在窗口中切换到指定的对话或页面' }
        },
        title: '{{agent}} 可用的 MCP',
        titleUnknown: '助手可用的 MCP',
        description: '与使用同一 Agent 的其他对话共用，不含 Agent 自带的工具。知识库需要在助手对话中选择后才能使用',
        manage: '管理',
        empty: '没有分配给此 Agent 的 MCP',
        readFailed: '读取 MCP 列表失败'
      },
      title: '语音模型',
      description: '语音助手和对话中的实时语音共用此模型。',
      provider: '模型',
      nativeAgent: '使用模型原生 Agent',
      nativeAgentHelp: 'MiniCPM-o 5.5 目前仅支持原生 Agent。语音助手可查找和读取对话，查询结果会发送到语音服务。',
      externalAgentHelp: '暂不支持外部 Agent。请开启原生 Agent 后再使用。',
      thinking: '思考与工具',
      thinkingDescription: '理解问题、回答和使用工具由 Agent 完成，与上面的语音模型分开选择',
      gatewayUrl: '语音服务地址',
      gatewayUrlHelp: '麦克风音频会发送到此地址。修改后自动保存。',
      invalidUrl: '请填写以 ws:// 或 wss:// 开头的地址，且不含账号密码',
      readFailed: '读取语音助手设置失败',
      agentReadFailed: '读取助手使用的 Agent 失败',
      saveFailed: '保存语音助手设置失败',
      options: '听和说',
      optionsDescription: '用于语音助手和实时对话。修改后自动保存，下次开始时生效',
      speakReplies: '朗读回答',
      speakRepliesHelp: '关闭后仍可用语音提问，回答只以文字显示。',
      voice: '音色',
      voiceHelp: '音色由语音服务提供。',
      voiceNeedsAddress: '填写语音服务地址后可选择音色。',
      defaultVoice: '默认音色',
      missingVoice: '{{name}}（语音服务上没有）',
      voicesFailed: '读取音色列表失败',
      voicesLoading: '正在读取音色…',
      voicesEmpty: '语音服务暂未提供音色',
      invalidRealtimeUrl: 'MiniCPM-o 5.5 的服务地址应以 /v1/realtime 结尾。',
      reloadVoices: '重新读取',
      preview: '试听',
      previewLoading: '正在合成…',
      previewStop: '停止',
      previewFailed: '试听失败',
      bargeIn: '朗读时可以插话',
      bargeInHelp: '关闭后，朗读期间不听麦克风，用“打断”按钮停止。外放时如果回答被自己的声音打断，可以关闭。',
      earlyTranscription: '边说边转写',
      earlyTranscriptionHelp: '说话停顿时先转写前面的内容，说完后更快得到回答。语音服务版本较旧时不起作用。如果识别结果常在停顿处出错，可以关闭。',
      turnEndSilence: '停顿多久算说完（秒）',
      turnEndSilenceHelp: '停顿超过这个时间，刚才说的话就会发给助手。说话时常停下来想，可以调长；想更快得到回答，可以调短。范围 0.2～5 秒，默认 1 秒。语音服务版本较旧时固定为 0.7 秒。',
      turnEndSilenceInvalid: '请输入 0.2～5 之间的秒数。',
      assistantModel: '助手使用的 Agent',
      assistantModelHelp: '助手读取其他对话时，内容会发送给这里所选的模型。分派到其他对话的任务使用那个对话的设置。在助手对话中另选的模型优先。',
      test: '测试连接',
      testing: '正在测试…',
      testFailed: '测试失败',
      passed: '通过',
      failed: '未通过',
      steps: { connect: '连接', speak: '朗读', transcribe: '识别', interrupt: '打断', runtime: 'Agent' }
    },
    remote: {
      invalid: '请检查语音识别设置',
      provider: '识别方式', local: '本地模型', service: '远程服务（OpenAI 兼容）',
      baseUrl: 'API 基础地址', model: '模型名称', language: '识别语言', autoLanguage: '留空自动识别，例如 zh、en',
      keyConfigured: '已保存，留空保留原密钥', keyOptional: '可选 API Key', clearKey: '保存时清除密钥', undoClear: '撤销清除密钥',
      storageUnavailable: '系统加密存储不可用，无法保存 API Key。',
      stream: '流式返回识别结果', streamHelp: '默认关闭。开启后，录音结束并上传后逐步显示文字；不支持边说边识别。音频将发送到所配置的服务。',
      save: '保存识别设置', saved: '语音识别设置已保存', test: '保存并录音测试', stopRecording: '结束录音并识别', recognizing: '正在识别…', cancel: '取消识别',
      preview: '正在识别，完成后填入文本', noSpeech: '未识别到文字'
    },
    title: '语音模型',
    description: '应用不内置模型权重，按需下载或通过 ZIP 离线迁移',
    openModelsDirectory: '打开模型目录',
    modelSelector: '当前语音模型',
    modelSelectorDescription:
      '选择已安装模型后，点击“保存设置”切换语音识别模型。',
    modelSelectorDownloadDescription:
      '当前模型尚未安装，可先下载或从 ZIP 导入。',
    pendingSelection: '模型选择尚未生效，点击“保存设置”后切换。',
    catalogUnavailable: '当前没有可用的语音模型目录。',
    loading: '正在读取语音模型…',
    errors: {
      serviceUnavailable: '当前版本未提供语音模型服务',
      readFailed: '读取语音模型失败',
      operationFailed: '语音模型操作失败'
    },
    quality: {
      basic: '基础质量',
      balanced: '均衡质量',
      high: '高质量'
    },
    speed: {
      fast: '快速',
      balanced: '均衡速度',
      slow: '较慢'
    },
    family: {
      sensevoice: 'SenseVoice',
      paraformer: 'Paraformer',
      whisper: 'Whisper'
    },
    operations: {
      installing: '正在校验并安装',
      preparingImport: '正在准备导入',
      preparingDownloadFrom: '正在准备从 {{source}} 下载',
      importing: '正在导入',
      downloadingFrom: '正在从 {{source}} 下载',
      processingFile: '正在处理 {{file}}'
    },
    status: {
      inUse: '正在使用',
      pendingSave: '待保存',
      installed: '已安装',
      manualImport: '手动导入',
      availableToDownload: '可下载',
      sourceUnavailable: '当前来源不可下载',
      unknownSize: '大小未知'
    },
    tags: {
      recommended: '推荐'
    },
    actions: {
      cancel: '取消',
      delete: '删除',
      confirmDelete: '确认删除',
      download: '下载',
      openDownloadSourceSettings: '模型下载源',
      importZip: '导入 ZIP',
      exportZip: '导出 ZIP'
    },
    accessibility: {
      cancelOperation: '取消 {{name}} 操作',
      deleteModel: '删除 {{name}}',
      downloadModel: '下载 {{name}}',
      importModelZip: '从 ZIP 导入 {{name}}',
      exportModelZip: '将 {{name}} 导出为 ZIP',
      downloadProgress: '{{name}}下载进度',
      openRepository: '打开 {{name}} 的 {{source}} 模型仓库'
    },
    notifications: {
      installed: '{{name}} 已安装',
      importedZip: '{{name}} 已从 ZIP 导入',
      exportedZip: '{{name}} 已导出为 ZIP',
      removed: '语音模型已删除'
    },
    sourceUnavailableDescription:
      '{{source}} 暂不提供此模型的完整已验证文件。你仍可从 ZIP 导入，或点击“模型下载源”更换来源。',
    languages: {
      中文: '中文',
      粤语: '粤语',
      英语: '英语',
      日语: '日语',
      韩语: '韩语',
      多语言: '多语言'
    },
    catalog: {
      'sensevoice-small-int8': {
        displayName: 'SenseVoiceSmall INT8',
        description:
          '快速中文语音识别，兼顾粤语、英语、日语和韩语，适合本地 CPU 使用。'
      },
      'whisper-tiny-multilingual': {
        displayName: 'Whisper Tiny（多语言）',
        description:
          'OpenAI Whisper Tiny 多语言备选，体积较小，支持中文及多种语言。'
      },
      'paraformer-bilingual-zh-en-int8': {
        displayName: 'Paraformer 中英双语 INT8',
        description:
          '面向普通话与英语的快速离线识别，适合以中文为主并夹杂英文的本地听写。'
      },
      'paraformer-trilingual-zh-yue-en-int8': {
        displayName: 'Paraformer 中粤英三语 INT8',
        description:
          '支持普通话、粤语和英语的离线识别，适合多语混合及粤语输入。'
      },
      'whisper-small-multilingual-int8': {
        displayName: 'Whisper Small（多语言）INT8',
        description:
          '多语言均衡模型，识别质量明显高于 Tiny，适合常规多语言听写。'
      },
      'whisper-medium-multilingual-int8': {
        displayName: 'Whisper Medium（多语言）INT8',
        description:
          '高质量多语言模型，适合更重视准确率且能够接受较慢 CPU 推理的场景。'
      }
    }
  },
  embedding: {
    label: '向量模型',
    title: '向量模型连接',
    description:
      '选择并配置用于向量检索的内置本地模型或 OpenAI 兼容服务。',
    enabled: '启用向量检索',
    currentConnection: '当前连接',
    connections: {
      heading: '连接列表',
      listLabel: '向量模型连接列表',
      empty: '尚无可用的向量模型连接。',
      types: {
        builtin: 'GoodBuddy 内置连接',
        'openai-compatible': 'OpenAI 兼容连接'
      },
      current: '当前使用',
      model: '模型：{{model}}',
      endpoint: '服务地址：{{endpoint}}',
      credentialConfigured: '已配置凭据',
      credentialMissing: '未配置凭据',
      status: '状态：{{status}}',
      modelLabel: '模型',
      statusLabel: '状态'
    },
    actions: {
      addCustom: '添加自定义',
      test: '测试',
      delete: '删除',
      download: '下载',
      cancel: '取消',
      importZip: '导入 ZIP',
      openDownloadSourceSettings: '模型下载源',
      remove: '移除模型',
      clearCredential: '清除凭据',
      clearAfterSave: '保存后清除凭据'
    },
    accessibility: {
      select: '编辑向量模型连接 {{name}}',
      test: '测试向量模型连接 {{name}}',
      delete: '删除向量模型连接 {{name}}',
      download: '下载 {{name}}',
      cancel: '取消下载 {{name}}',
      import: '从 ZIP 导入 {{name}}',
      remove: '移除本地模型 {{name}}',
      downloadProgress: '{{name}}下载进度',
      importProgress: '{{name}}导入进度'
    },
    tags: {
      recommended: '推荐'
    },
    metadata: {
      dimensions: '{{count}} 维',
      contextTokens: '{{count}} Token 上下文'
    },
    status: {
      installed: '已安装',
      availableToDownload: '可下载',
      sourceUnavailable: '当前来源不可下载',
      unknownSize: '大小未知'
    },
    operations: {
      installing: '正在安装',
      preparingImport: '正在准备导入',
      preparingDownloadFrom: '正在准备从 {{source}} 下载',
      importing: '正在导入',
      downloadingFrom: '正在从 {{source}} 下载',
      processingFile: '正在处理 {{file}}'
    },
    notifications: {
      installed: '{{name}} 已安装',
      importedZip: '{{name}} 已从 ZIP 导入',
      removed: '{{name}} 已移除'
    },
    sourceUnavailableDescription:
      '当前下载源 {{source}} 不提供此模型的完整已验证文件；可切换下载源或从 ZIP 导入。',
    fields: {
      name: '名称',
      endpoint: '向量接口 URL',
      model: '模型名称',
      authentication: '认证方式',
      noAuthentication: '无需认证',
      apiKey: 'API Key（可选）',
      apiKeyPlaceholder: '本地无认证服务可留空',
      configuredPlaceholder: '已配置；输入新值可替换'
    },
    endpointDestination: {
      local: '知识分块和查询将发送到此设备上的 {{host}}。',
      network:
        '建立索引时会向 {{host}} 发送知识分块，检索时会发送查询。'
    },
    model: {
      heading: '当前向量模型',
      configured: '已配置模型',
      provider: '服务提供方：{{provider}}',
      credentialConfigured: '已配置凭据',
      credentialMissing: '未配置凭据',
      endpoint: '服务地址：'
    },
    diagnostic: {
      success: '测试成功',
      failed: '测试失败',
      result: '服务返回 {{dimensions}} 维向量，耗时 {{latency}} 毫秒。',
      checkedAt: '测试时间：{{date}}',
      remedy: '处理建议：{{remedy}}',
      testing: '正在测试…',
      test: '测试向量模型',
      notice: '测试会向当前服务发送一次实际请求，不会更改知识索引。'
    }
  },
  roles: {
    title: '角色与提示词',
    description: '管理聊天角色及其受信任系统提示词',
    newRole: '新建角色',
    notice:
      '单个角色可使用指定模型；综合模式和专家团队始终继承默认模型。',
    listLabel: '角色列表',
    listTitle: '角色列表',
    editRole: '编辑角色 {{name}}',
    noDescription: '暂无说明',
    details: '角色详情',
    fields: {
      name: '角色名称',
      description: '角色说明',
      systemPrompt: '系统提示词',
      systemPromptHelp:
        '作为受信任指令发送给文本模型，请勿写入 API Key 或私人数据。已输入 {{count}} / 20,000 字符。',
      modelConnection: '模型连接',
      modelConnectionAria: '角色模型连接',
      inheritDefault: '继承默认模型',
      inheritDefaultNamed: '继承默认模型（{{name}}）',
      unavailableConnection: '原模型连接已失效',
      modelHelp: '继承默认模型会随默认连接变化；指定连接仅用于单个角色。',
      modelFallbackNamed:
        '指定的模型连接已失效，运行时将回退到默认模型“{{name}}”。请选择可用连接或继承默认模型。',
      modelFallback:
        '指定的模型连接已失效，运行时将回退到当前默认模型。请选择可用连接或继承默认模型。',
      routingKeywords: '路由关键词',
      routingSeparator: '、',
      routingPlaceholder: '例如：代码审查、TypeScript、性能分析',
      routingHelp:
        '使用逗号或换行分隔，保存时会去重并规范化。每个 2 至 48 个字符。'
    },
    validation: {
      invalidKeyword: '关键词“{{keyword}}”需为 2 至 48 个字符。'
    },
    errors: {
      readFailed: '读取角色失败',
      saveFailed: '保存角色失败',
      deleteFailed: '删除角色失败'
    },
    delete: {
      confirmAria: '确认删除角色 {{name}}',
      label: '删除角色',
      triggerAria: '删除角色 {{name}}',
      message: '删除后，该角色将从聊天选择和专家团队中移除。'
    },
    actions: {
      cancel: '取消',
      saving: '保存中…',
      save: '保存角色',
      create: '创建角色'
    },
    empty: '还没有角色。新建角色后，可以为它配置系统提示词。'
  },
  platformFeatures: {
    loading: '正在读取平台功能设置…',
    errors: {
      serviceUnavailable: '当前版本未提供应用设置服务',
      readFailed: '读取平台功能设置失败',
      saveDesktopNotificationsFailed: '保存桌面通知设置失败，请重试',
      saveConversationHtmlRenderingFailed:
        '保存会话 HTML 渲染设置失败，请重试',
      saveRemoteProjectsFailed: '保存远程项目设置失败，请重试',
      saveMagicNotesFailed: '保存魔法笔记设置失败，请重试',
      saveIncompleteTodoCountFailed:
        '保存未完成待办数量设置失败，请重试',
      saveCommentModeFailed: '保存 AI 评论方式失败，请重试',
      saveCommentFormatFailed: '保存 AI 评论形式失败，请重试',
      saveModelDownloadSourceFailed: '保存模型下载源失败，请重试'
    },
    label: '平台功能选项',
    tabs: {
      ariaLabel: '平台功能设置',
      general: '通用设置',
      shortcuts: '快捷键',
      dataSecurity: '数据安全'
    },
    dataSecurity: {
      transferTitle: '数据导入与导出',
      transferDescription: '选择要迁移的数据和平台配置。导出文件不包含 API Key、密码或其他凭据。导入默认以新增方式合并，不覆盖现有内容。',
      sections: { projects: '项目', conversations: '会话与消息', platformSettings: '平台设置与快捷键' },
      credentialNotice: '模型连接、SSH 主机和其他敏感凭据不会导出。导入平台设置只恢复非敏感的应用选项。',
      import: '导入数据',
      export: '导出数据',
      importing: '正在导入…',
      exporting: '正在导出…',
      previewTitle: '确认导入',
      previewSummary: '文件包含 {{projects}} 个项目和 {{conversations}} 个会话。导入后会创建副本，不会覆盖当前数据。',
      confirmImport: '确认导入',
      notifications: { exported: '数据已导出', imported: '已导入 {{projects}} 个项目和 {{conversations}} 个会话' },
      errors: { exportFailed: '数据导出失败', importFailed: '数据导入失败' }
    },
    groups: {
      conversation: '会话与通知',
      workspace: '工作目录'
    },
    desktopNotifications: {
      enabled: '桌面通知',
      description:
        '后台工作需要关注时显示系统通知。关闭后不影响应用内通知。'
    },
    conversationHtml: {
      title: '会话 HTML 渲染',
      description:
        '将 Agent 回复中的完整 HTML 或 HTML 代码块直接显示为网页预览，支持脚本交互、外部资源加载和网络请求。',
      enabled: '在会话中渲染 HTML'
    },
    remoteProjects: {
      title: '远程项目',
      description: '启用 SSH Host 管理和由 GoodBuddy 托管的远程项目。',
      enabled: '启用远程项目',
      agentInventory: {
        title: 'GoodBuddy Agent 包',
        description:
          'Agent 包独立发布，包含 Agent、固定 Node 和桌面版本适配的远端 OpenCode、Continue Runtime。打开此页只读取小型签名目录并显示可用更新，不会自动下载 Agent 包；在线操作使用“关于与更新”中选择的更新源。',
        loading: '正在校验本地 Agent 包并检查在线版本…',
        refresh: '刷新包清单',
        import: '导入离线包',
        export: '导出离线包',
        download: '下载',
        update: '检查并更新',
        updateTo: '更新到 {{version}}',
        downloadVersion: '下载 {{version}}',
        listLabel: '本地 Agent 包清单',
        summary: '当前 {{available}} / {{total}} 个平台与架构目标可用。',
        states: {
          verified: '已下载并验证',
          'not-downloaded': '未下载',
          invalid: '校验失败',
          updateAvailable: '有更新',
          upToDate: '已是最新'
        },
        fields: {
          agentVersion: '本地 Agent',
          latestVersion: '在线最新版本',
          architecture: '架构',
          runtimeVersion: '远端 OpenCode',
          protocol: 'Agent 协议'
        },
        catalog: {
          available:
            '在线版本已通过签名目录检查；只有点击下载或更新后才会传输 Agent 包。',
          unavailable:
            '未能检查在线 Agent 版本：{{error}}。本地已验证包和离线导入仍可使用，可刷新重试。'
        },
        progress: {
          catalog: '正在读取签名发布目录…',
          downloading: '正在下载 Agent 包…',
          verifying: '正在校验签名和完整性…',
          installing: '正在写入本地缓存…'
        },
        notifications: {
          downloaded: '{{platform}} {{architecture}} Agent 包已更新',
          imported: 'Agent 离线包已导入并验证',
          exported: '{{platform}} {{architecture}} Agent 包已导出'
        },
        errors: {
          unavailable: '当前版本未提供 Agent 包管理服务',
          readFailed: '读取 Agent 包清单失败，请重试',
          downloadFailed: 'Agent 包下载或校验失败',
          importFailed: 'Agent 离线包导入或校验失败',
          exportFailed: 'Agent 离线包导出失败'
        }
      }
    },
    shortcut: {
      title: '全局快捷唤起',
      description: '在其他应用前台时，也可以显示或隐藏 GoodBuddy。',
      enabled: '启用全局快捷键',
      accelerator: '快捷键',
      recorderHelp:
        '点击后按键会实时显示。全局快捷键需要修饰键加一个普通键（如 Ctrl+Alt+K）；仅 Ctrl+Alt 不能保存。按 Esc 退出录制，完成后点击“保存快捷键”。',
      recording: '请按下组合键…',
      reset: '恢复默认',
      save: '保存快捷键',
      saving: '保存中…',
      saved: '全局快捷键已更新',
      loading: '正在读取快捷键状态…',
      status: {
        registered: '已注册：{{shortcut}}',
        disabled: '全局快捷键已停用。',
        conflict: '当前快捷键被其他应用占用，请录制其他组合键后保存。',
        failed: '系统未能注册当前快捷键，请录制其他组合键或检查系统快捷键设置。'
      },
      errors: {
        serviceUnavailable: '当前版本未提供快捷键设置服务',
        readFailed: '读取快捷键设置失败，请重试',
        invalidAccelerator: '快捷键无效，请按下包含修饰键的组合键后重试',
        conflict: '该快捷键已被其他应用占用，请录制其他组合键后重试',
        inAppConflict: '该快捷键已用作应用内快捷键，请录制其他组合键，或先修改应用内快捷键',
        registrationFailed: '系统未能注册该快捷键，请更换组合键或检查系统快捷键设置',
        saveFailed: '快捷键未能保存，原有可用快捷键已保留，请重试'
      }
    },
    voiceAssistantShortcut: {
      help: '在其他应用前台时也可以使用。点击后按下包含修饰键的组合键，录制后立即保存。按 Esc 退出录制。',
      toggle: '开始或结束的快捷键',
      unset: '未设置，点击录制',
      clear: '清除',
      conflict: '该快捷键已被全局快捷唤起或其他应用占用，请录制其他组合键'
    },
    inAppShortcuts: {
      title: '应用内快捷键',
      actions: {
        newConversation: '新建对话',
        searchConversations: '搜索对话',
        toggleSidebar: '显示或隐藏侧栏',
        toggleConversationViewPanel: '显示或隐藏视图面板',
        openSettings: '打开设置'
      },
      recorderHelp:
        '点击快捷键后按下新的组合键。应用内快捷键必须包含 Ctrl（macOS 为 Command 或 Control），且不能占用复制、粘贴、剪切、全选、撤销、重做。按 Esc 退出录制，完成后点击“保存应用内快捷键”。',
      note: '在 GoodBuddy 窗口内生效，光标在输入框中时也可使用；输入法组字时不会触发。工作台布局下，搜索对话和切换侧栏仅在对话页可用。',
      reset: '全部恢复默认',
      save: '保存应用内快捷键',
      saved: '应用内快捷键已更新',
      unavailable: '快捷键设置服务不可用，当前使用默认的应用内快捷键。',
      errors: {
        modifierRequired: '“{{action}}”需要包含 Ctrl 或 Command，避免与输入冲突',
        reserved: '“{{action}}”占用了文本编辑快捷键（复制、粘贴、剪切、全选、撤销、重做），请换一个组合键',
        duplicate: '“{{action}}”与其他应用内快捷键重复，请换一个组合键',
        globalConflict: '“{{action}}”与全局快捷唤起或语音助手快捷键相同，请换一个组合键',
        saveFailed: '应用内快捷键未能保存，原有设置已保留，请重试'
      }
    },
    modelDownloadSource: {
      title: '模型下载源',
      current: '当前来源：{{source}}',
      readFailed: '读取模型下载源失败，请重试',
      retry: '重试',
      close: '关闭模型下载源',
      confirm: '确认',
      description:
        '选择 GoodBuddy 托管本地模型后续下载使用的平台。已安装模型、ZIP 导入、Ollama 模型和应用更新不受影响。',
      options: {
        modelscope: '默认，适合优先访问 ModelScope 的网络环境。',
        'hugging-face': '适合可以稳定访问 Hugging Face 的网络环境。'
      },
      notification: '模型下载源已切换为 {{source}}。'
    },
    magicNotes: {
      title: '魔法笔记',
      description: '记录笔记与待办，使用 AI 分析内容；相关配置统一在应用设置中管理。',
      showEntry: '显示魔法笔记入口',
      showIncompleteTodoCount: '显示未完成待办数量',
      showIncompleteTodoCountHelp:
        '开启后，左侧魔法笔记入口显示未完成待办数量；超过 99 项显示 99+。',
      commentMode: 'AI 评论方式',
      commentModeAria: '魔法笔记 AI 评论方式',
      modes: {
        immediate: '即时',
        afterSaveAuto: '保存后自动',
        afterSaveManual: '保存后手动'
      },
      commentModeHelp:
        '即时模式会在按回车并停止输入 5 秒后评论未保存草稿；自动模式在保存后评论；手动模式仅在点击 AI 分析后评论。',
      commentFormat: 'AI 评论形式',
      canvasPageCount: '发送画布页数',
      canvasPageCountHelp: '每次 AI 分析按当前画布页面顺序发送前 N 页，默认 1 页，可选 1～8 页；不足 N 页时发送全部页。这是单个画布的页数，不是笔记记录数量。文字和图片使用相同范围，不支持图像的模型也只接收这些页的文字。适用于记录、草稿和待办来源画布，不影响保存或导出全部画布。',
      commentFormatAria: '魔法笔记 AI 评论形式',
      formats: {
        combined: '长评 + 要点',
        narrative: '长评',
        structured: '要点'
      },
      commentFormatHelp:
        '默认同时生成流式长评和结构化要点；也可以只保留其中一种。'
    }
  },
  skills: {
    title: 'Skills',
    description: '支持全部 Runtime',
    runtimeLabels: {
      model: '模型',
      opencode: 'OpenCode',
      continue: 'Continue',
      'deepseek-harness': 'DeepSeek Harness',
      pi: 'Pi'
    },
    errors: {
      readFailed: '读取 Skills 失败',
      operationFailed: 'Skill 操作失败'
    },
    actions: {
      importDirectory: '导入 Skill 目录',
      importZip: '导入 Skill ZIP',
      delete: '删除'
    },
    listLabel: 'Skills 列表',
    notice:
      '新安装或导入的 Skill 默认启用，并分配给全部 Runtime。启用的 Skill 会占用对话上下文，用不到的可以停用。',
    loading: '正在读取 Skills…',
    versionMissing: '未标注版本',
    enableAria: '启用 {{name}}',
    enabled: '已启用',
    disabled: '已停用',
    assignedTo: '分配给',
    deleteAria: '删除 {{name}}'
  },
  toolEnvironment: {
    tabs: { label: '工具执行环境', tools: '工具链', variables: '环境变量' },
    env: {
      variables: '自定义环境变量',
      variablesHint: '每行一个 KEY=VALUE，用 ${变量名} 引用已有值。以 # 开头的行是注释。',
      blacklist: '环境变量黑名单',
      blacklistHint: '只过滤从系统继承的变量。每行一个变量名，支持 * 通配符和 # 注释。自定义值优先，内部保留变量除外。',
      scope: '保存后对新启动的本机运行时和工具生效。',
      reset: '恢复默认', save: '保存', saved: '已保存环境变量设置',
      invalid: '第 {{line}} 行格式有误，请按字段说明填写。',
      reserved: '第 {{line}} 行是内部保留变量，不能自定义。'
    },
    loading: '正在读取工具执行环境…',
    runtimeSourceLegend: '{{runtime}} 来源',
    sources: {
      auto: '自动',
      managed: 'GoodBuddy 内置',
      custom: '指定路径'
    },
    effective: {
      system: '正在使用系统 {{runtime}} {{version}}',
      managed: '正在使用 GoodBuddy 内置 {{runtime}} {{version}}',
      custom: '正在使用指定的 {{runtime}} {{version}}'
    },
    brokenSystem:
      '系统 PATH 中的 {{runtime}} 无法运行。自动模式会直接使用它，请修复它，或改选“GoodBuddy 内置”。',
    missing: {
      node: {
        auto: '未找到可用的 Node.js',
        managed: 'GoodBuddy 内置 Node.js 无法运行',
        custom: '指定的 Node.js 不存在或无法运行'
      },
      python: {
        auto: '未找到 Python：系统 PATH 中没有，内置 Python 也未安装',
        managed: 'GoodBuddy 内置 Python 尚未安装',
        custom: '指定的 Python 不存在或无法运行'
      }
    },
    runtimes: {
      node: {
        title: 'Node.js',
        description: '用于需要 Node.js、npm 或 npx 的本机工具。',
        sources: {
          auto: '优先使用系统 PATH 中的 Node.js；没有时使用内置版本。',
          managed: '始终使用 GoodBuddy 随应用提供的 Node.js，无需安装。',
          custom: '始终使用你选择的可执行文件，失效时不回退。'
        }
      },
      python: {
        title: 'Python',
        description: '用于需要 Python 或 pip 的本机工具。',
        sources: {
          auto: '优先使用系统 PATH 中的 Python；没有时使用已安装的内置 Python。',
          managed: '始终使用 GoodBuddy 内置 Python，需要先安装。',
          custom: '始终使用你选择的可执行文件，失效时不回退。'
        }
      }
    },
    downloadSource: {
      title: '工具下载源',
      description:
        '只控制 GoodBuddy 内置 Python 的下载，不影响模型、应用更新、终端或远程 Host。',
      legend: '选择工具制品下载源',
      noFallback:
        'GoodBuddy 只访问所选来源；失败时不会自动回退到另一个来源。',
      options: {
        native: {
          label: '原生地址',
          description: '使用 GoodBuddy 默认工具制品来源。'
        },
        oss: {
          label: 'OSS 镜像',
          description: '使用面向内网或镜像网络的 OSS 工具制品来源。'
        }
      }
    },
    selectedPath: '当前自定义路径',
    candidateList: '{{runtime}} 可执行文件候选',
    chooseCustomPrompt:
      '请选择一个已验证的 {{runtime}} 候选，或选择其他可执行文件。完成验证前不会更改当前执行环境。',
    noCandidates:
      '未发现有效候选。可扫描用户/系统 PATH、Conda、虚拟环境和常见安装位置，或选择其他可执行文件。',
    available: '可用',
    unavailable: '不可用',
    notDiagnosed: '正在检测…',
    python: {
      installed: '内置 Python {{version}} 已安装',
      notInstalled: '内置 Python {{version}} 未安装',
      progressLabel: 'Python 安装进度',
      progressSource: '下载源：{{source}}',
      removeConfirmation:
        '移除后，内置 Python 将不再可用；自动模式会改用系统 PATH 中的 Python（如果有）。',
      phases: {
        downloading: '正在下载',
        extracting: '正在解压',
        validating: '正在验证',
        publishing: '正在安装'
      }
    },
    actions: {
      retry: '重试',
      diagnosing: '检测中…',
      diagnoseAll: '重新检测',
      refreshCandidates: '扫描候选',
      chooseFile: '选择可执行文件',
      installPython: '安装内置 Python',
      cancel: '取消',
      removePython: '移除内置 Python',
      confirmRemovePython: '确认移除'
    },
    errors: {
      unavailable: '当前版本未提供工具执行环境服务',
      readFailed: '读取工具执行环境失败',
      saveFailed: '保存工具执行环境设置失败；已恢复此前确认的设置',
      refreshFailed: '刷新可执行文件候选失败',
      selectFailed: '选择 {{runtime}} 可执行文件失败',
      diagnoseAllFailed: '检测工具执行环境失败',
      installPythonFailed: '安装内置 Python 失败',
      cancelPythonFailed: '取消 Python 操作失败',
      removePythonFailed: '移除内置 Python 失败'
    },
    notifications: {
      runtimeChanged: '{{runtime}} 来源已更新',
      downloadSourceChanged: '工具下载源已更新',
      pythonInstalled: '内置 Python 已安装',
      pythonRemoved: '内置 Python 已移除'
    }
  },
  feedback: {
    entry: {
      title: '帮助改进 GoodBuddy',
      description:
        '报告问题、提出建议或反馈使用体验，我们会在独立反馈系统中处理。',
      action: '提交反馈'
    },
    dialog: {
      title: '提交反馈',
      description:
        '告诉我们遇到的问题或希望改进的地方。提交失败时，当前内容会保留以便重试。'
    },
    categories: {
      bug: '问题',
      feature: '功能建议',
      experience: '使用体验',
      other: '其他'
    },
    fields: {
      category: '反馈类型',
      title: '标题',
      titlePlaceholder: '简要概括问题或建议',
      description: '详细描述',
      descriptionPlaceholder:
        '请描述发生了什么、你期望的结果，以及必要的复现步骤。',
      contactEmail: '联系邮箱（可选）',
      emailPlaceholder: 'user@example.com',
      emailHelp: '仅在需要进一步了解情况时用于联系你。',
      characterCount: '已输入 {{count}} / {{maximum}} 个字符'
    },
    diagnostics: {
      label: '附加最近桌面诊断记录',
      description:
        '默认关闭。选中后附加最近桌面诊断的时间、组件、阶段、错误码、错误类型和固定短消息，以及工具连接失败的类别、耗时、HTTP 状态、尝试次数、工具类型和匿名关联标识；不包含对话、Prompt、凭据、文件内容、路径、Provider 原始响应或远端 Agent 日志。'
    },
    screenshot: {
      title: '截图（可选）',
      help: '选择或粘贴一张 PNG、JPEG 或 WebP 图片，最大 5 MB。',
      fileInput: '选择反馈截图',
      previewAlt: '待发送反馈截图预览',
      privacy:
        '截图可能包含画面中可见的个人信息，请在发送前检查。',
      unsupported: '仅支持 PNG、JPEG 或 WebP 图片。',
      tooLarge: '截图必须小于或等于 5 MB。',
      invalid: '无法读取该截图，或图片尺寸超出限制。'
    },
    environment: {
      title: '将发送的应用信息',
      version: 'GoodBuddy 版本',
      system: '操作系统',
      locale: '界面语言',
      platforms: {
        windows: 'Windows',
        macos: 'macOS',
        linux: 'Linux',
        unknown: '未知系统'
      }
    },
    privacy:
      '将发送反馈类型、标题、描述、可选邮箱、GoodBuddy 版本、操作系统、架构、界面语言，以及你主动添加的截图。默认不会上传桌面诊断；只有勾选后才会把有界诊断摘要追加到描述。不会发送对话、Prompt、凭据、文件内容、路径、Provider 原始响应或远端 Agent 日志。',
    validation: {
      titleRequired: '请输入反馈标题。',
      descriptionMinimum: '详细描述至少需要 10 个字符。',
      descriptionMaximum:
        '详细描述不能超过 {{maximum}} 个字符；草稿已保留，请缩短后重试。',
      descriptionMaximumWithDiagnostics:
        '附加桌面诊断时，详细描述不能超过 {{maximum}} 个字符；草稿已保留，请缩短后重试。',
      emailInvalid: '请输入有效的联系邮箱，或将其留空。'
    },
    actions: {
      close: '关闭反馈对话框',
      cancel: '取消',
      submit: '提交反馈',
      submitting: '正在提交…',
      retry: '重试提交',
      addScreenshot: '添加截图',
      processingScreenshot: '正在读取截图…',
      replaceScreenshot: '替换截图',
      removeScreenshot: '移除截图',
      copyReference: '复制反馈编号',
      copied: '已复制',
      copyFailed: '复制失败，请手动复制',
      done: '完成'
    },
    success: {
      title: '反馈已提交',
      description:
        '感谢你的反馈。请保存下面的编号，以便后续沟通。'
    },
    errors: {
      title: '未能提交反馈',
      'invalid-submission':
        '提交内容不符合反馈服务要求，请检查字段和截图后重试。',
      'incompatible-client':
        '当前 GoodBuddy 版本与反馈服务配置不匹配，请更新应用后重试。',
      unavailable: '反馈服务暂时不可用，请稍后重试。',
      busy: '已有一条反馈正在提交，请等待完成后再试。',
      'screenshot-too-large':
        '截图或请求内容过大，请移除截图或更换较小图片后重试。',
      'rate-limited': '提交过于频繁，请稍后再试。',
      'service-error': '反馈服务暂时异常，请稍后重试。',
      network: '无法连接反馈服务，请检查网络后重试。',
      timeout: '连接反馈服务超时，请检查网络后重试。',
      'invalid-response':
        '反馈服务返回了无效结果，请稍后重试。',
      'diagnostics-unavailable':
        '无法读取所选的桌面诊断记录，本次没有发送反馈。草稿和选择已保留，请重试或取消附加诊断后提交。'
    }
  },
  updates: {
    label: '更新设置',
    errors: {
      serviceUnavailable: '当前版本未提供版本检查服务',
      readSettingsFailed: '读取应用设置失败',
      saveSettingsFailed: '保存更新设置失败',
      saveSourceFailed: '保存检查更新源失败',
      checkFailed: '版本检查失败',
      openReleasePageFailed: '打开下载页失败',
      network: '{{fallback}}：请检查系统状态后重试',
      sourceNetwork:
        '{{fallback}}：无法连接更新源“{{source}}”，请检查网络或代理后重试'
    },
    loadingAppInfo: '正在读取应用信息…',
    source: {
      label: '检查更新源',
      description: '用于检查版本、下载更新和打开下载页。正在下载的文件继续使用开始时选择的来源。',
      options: {
        github: 'GitHub（默认）',
        mirror: '镜像节点'
      },
      names: {
        github: 'GitHub',
        mirror: '镜像节点'
      }
    },
    checkOnStartup: '启动时检查新版本',
    download: {
      start: '下载更新', retry: '重试下载', cancel: '取消下载', cancelling: '正在取消…',
      open: '打开安装包', reveal: '显示更新文件',
      restart: '重启并更新', restarting: '正在准备重启…',
      clearCache: '清理更新缓存', clearingCache: '正在清理…', cacheCleared: '可清理的更新缓存已清理',
      handedOff: '更新文件已打开。本次运行期间将保留这些文件；请完成安装并重新打开 GoodBuddy 后再清理或下载。',
      restartHelp: '将先保存会话并退出，再安装新版本并重新启动。如有未保存的编辑或正在执行的任务，会提示你先处理。',
      format: '安装包格式', chooseFormat: '请选择当前使用的安装格式',
      progress: '更新下载进度', verifying: '正在校验更新文件…',
      source: '本次下载来源：{{source}}',
      installHelp: '更新包已通过校验。打开后请按安装程序提示完成更新；此操作不会自动保存或重启 GoodBuddy。',
      revealHelp: '更新文件已通过校验。请先保存工作并退出 GoodBuddy，再手动替换程序；便携版请保留 data 目录及个人文件。'
    },
    actions: {
      checking: '正在检查…',
      checkNow: '立即检查更新',
      openDownloadPage: '打开下载页'
    },
    result: {
      available: '发现新版本 {{version}}',
      current: '当前已是最新版本',
      managed: {
        store: '此版本通过 Microsoft Store 更新，请在商店的“下载”或“库”中检查更新。',
        msi: '此版本通过 MSI 安装，请由管理员使用新版 MSI 安装包升级。'
      },
      target: '当前 {{version}} · {{platform}}/{{arch}}',
      safety:
        '下载前请在发布页核对文件名和 SHA-256。GoodBuddy 不会自动下载或执行安装包。'
    }
  }
} as const
