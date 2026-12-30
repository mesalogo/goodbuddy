export const integrations = {
  conversationImages: {
    title: '图片生成与编辑',
    managed: '内置 · 自动管理',
    description: '由图片模型的「允许 AI 在会话中调用」设置自动管理。',
    runtimeScope: '分配包含 GoodBuddy Agent 远程路径上的适用 Runtime。生成需要支持工具调用的聊天模型；勾选不代表 Runtime 已就绪。',
    openSettings: '前往图片模型设置',
    tools: {
      generate_image: '使用已允许会话调用的图片模型生成新图片，或基于会话中的图片进行编辑，结果保存在当前会话。',
      save_image: '将当前会话中已生成或已上传的图片保存为 PNG、JPEG 或 WebP 文件；远程项目中文件写入远程主机。'
    }
  },
  dingtalkRegistration: {
    help: '使用钉钉手机端扫码创建机器人，自动保存应用凭据并启用消息通道；也可以在下方手动填写。',
    start: '扫码创建钉钉机器人',
    preparing: '正在连接…',
    qrAlt: '钉钉机器人授权二维码',
    instructions: '用钉钉扫一扫，在手机上确认创建或配置机器人。',
    open: '在浏览器中打开授权页面',
    completed: '应用凭据已保存，消息通道已启用。扫码接口未提供本人发送者 ID；请私聊机器人，按回复中的 staffId 在“消息”页添加允许的发送者。连接状态可在本页查看。'
  },
  channels: {
    tabs: {
      weixin: '微信 ClawBot',
      wecom: '企业微信',
      dingtalk: '钉钉',
      telegram: 'Telegram',
      feishu: '飞书'
    },
    status: {
      disabled: '未启用',
      stopped: '已停止',
      starting: '正在连接',
      running: '已连接',
      error: '连接失败'
    },
    sections: {
      ariaLabel: '{{channel}} 设置分类',
      connection: '连接',
      messages: '消息',
      tools: '工具',
      messagesHelp: '谁能发消息、群聊是否响应。',
      saveHelp: '“连接”和“消息”两页的修改一起保存。工具开关即时生效。'
    },
    project: {
      sectionAriaLabel: '{{name}} 通道项目设置',
      cardTitle: '项目设置',
      cardDescription: '与左上角当前通道项目的设置保持同步。',
      descriptionLabel: '项目说明',
      descriptionAriaLabel: '{{name}} 项目说明',
      rootLabel: '默认工作目录',
      rootAriaLabel: '{{name}} 默认工作目录',
      selectRootAriaLabel: '选择 {{name}} 默认工作目录',
      select: '选择',
      rootHelp: '此消息通道项目使用的工作目录。',
      backendLabel: '消息处理后端',
      backendAriaLabel: '{{name}} 消息处理后端',
      directModels: '直连模型',
      unavailableProfile: '{{name}} · {{modelName}}（不可用）',
      missingProfile: '原直连模型已不存在',
      noTextModels: '暂无可用文本模型',
      deepseekHarnessOption:
        'DeepSeek Harness（预览）',
      missingSelection: '所选直连模型已不存在，请重新选择。',
      imageOnlySelection:
        '所选连接仅支持图片生成，请选择文本模型或 Agent Runtime。',
      missingCredential:
        '所选直连模型尚未配置密钥，请先到模型连接中完成配置。',
      directDescription:
        '直接使用 {{name}}（{{modelName}}）处理消息。',
      automaticDescription: '跟随全局 Runtime 默认设置',
      defaultDirect: '直连 · 跟随全局默认模型',
      fixedRuntimeDescription: '通过 {{runtime}} 运行，固定使用 {{name}}。',
      runtimeDescription:
        '通过 {{runtime}} Agent Runtime 运行，并跟随“Agent Runtime”设置中的全局 {{runtime}} 配置。',
      riskSuffix: '请只连接可信账号，并将工作目录限制在必要范围。'
    },
    credential: {
      identifiers: {
        wecom: '机器人 ID',
        dingtalk: 'Client ID',
        feishu: 'App ID'
      },
      secrets: {
        wecom: 'Secret',
        dingtalk: 'Client Secret',
        telegram: 'Bot Token',
        feishu: 'App Secret'
      },
      environmentSource: '由环境变量提供',
      secretSaved: 'Secret 已加密保存',
      secretMissing: 'Secret 尚未配置',
      secretUnreadable: 'Secret 已保存，但当前无法读取',
      readOnly:
        '当前通道由环境变量管理。请在启动环境中修改配置后重启应用。',
      enable: '启用{{channel}}通道',
      fieldAriaLabel: '{{channel}}{{field}}',
      keepSecret: '留空以保留现有 Secret',
      enterSecret: '请输入 Secret',
      clearSecret: '保存时清除现有 Secret',
      allowedSenders: '允许的发送者 ID',
      allowedSendersAriaLabel: '{{channel}}允许的发送者 ID',
      allowedSendersPlaceholder: '每行一个 ID',
      allowedSendersHelp:
        '只有白名单内的发送者可以向 GoodBuddy 发消息；留空时不会处理任何发送者。',
      allowedSendersHelpWecom:
        '填写机器人收到的成员 userid，通常是 wo 开头的一串字符，不是姓名、手机号，也不一定是管理后台里的“账号”。扫码连接时会自动填入扫码人本人；其他人启用并保存后私聊机器人发一句话，机器人会回复他的 userid，这里也会出现“添加”按钮。',
      allowedSendersHelpDingtalk:
        '填写成员的钉钉 staffId（管理后台通讯录里的员工 UserID）。不知道时，启用并保存后私聊机器人发一句话，机器人会回复你的 ID，这里也会出现“添加”按钮。',
      allowedSendersHelpFeishu:
        '填写用户的 open_id（ou_ 开头）。不知道时，启用并保存后私聊机器人发一句话，机器人会回复你的 open_id，这里也会出现“添加”按钮。',
      rejectedSender: '刚收到不在白名单中的私聊，发送者 ID：{{id}}',
      addRejectedSender: '添加到白名单',
      groupMessages: '允许群聊中被提及时响应',
      testing: '正在测试…',
      testConnection: '测试{{channel}}连接',
      disconnect: '断开并删除本机凭据',
      disconnectHelp: '关闭应用并删除本机保存的凭据和允许的发送者，之后可以连接另一个账号。通道项目和历史会话保留。',
      disconnectHelpWecom: '关闭应用并删除本机保存的机器人凭据、允许的发送者和企业微信工具的授权，之后可以连接另一个机器人。通道项目和历史会话保留，企业微信中的机器人不会被删除。',
      disconnectConfirm: '断开{{channel}}并删除本机凭据？之后需要重新扫码或填写凭据才能使用。',
      disconnected: '已断开{{channel}}，本机凭据已删除'
    },
    panelCreate: { confirm: '新建', cancel: '取消' },
    platformTags: {
      connect: '连接',
      account: '账号：{{account}}',
      messagesSelf: '消息 · 仅本人',
      noSenders: '消息 · 未设置发送者',
      senders: '消息 · {{count}} 个发送者',
      groups: '群聊 @ 响应',
      tools: '工具 · {{count}} 类',
      toolsUnauthorized: '工具未授权',
      messagesOnly: '只有消息',
      opensPanel: '在右侧工作区打开',
      opensProject: '打开进入通道项目',
      offHelp: '应用已关闭，请在应用设置中启用',
      oneAccount: '每个平台连接一个账号。要更换账号，先在应用设置的“连接”页断开。'
    },
    feishu: {
      domain: '版本',
      domains: { feishu: '飞书（feishu.cn）', lark: 'Lark 国际版（larksuite.com）' },
      setup: '在飞书开放平台创建企业自建应用，开启“机器人”能力，订阅“接收消息 im.message.receive_v1”事件并选择“使用长连接接收事件”，开通发消息权限后发布版本。允许的发送者填写用户的 open_id（ou_ 开头）。',
      createApp: '扫码创建飞书应用',
      creating: '正在创建…',
      qrInstructions: '请用飞书手机端扫描二维码并确认创建应用。创建完成后 App ID 和 App Secret 会自动填入，扫码人会加入允许的发送者。',
      qrExpires: '二维码将在 {{time}} 过期',
      cancel: '取消',
      created: '已创建飞书应用',
      createdEnabled: '已创建飞书应用并启用消息通道，扫码人已加入允许的发送者',
      createFailed: '扫码创建应用失败：{{message}}，请改为手动填写'
    },
    wecom: {
      setup: '用企业微信扫码创建 API 模式智能机器人，机器人 ID 和 Secret 会自动填入，扫码人加入允许的发送者，企业微信工具也同时授权。也可以填写企业微信“工作台 › 智能机器人”中已有机器人的 ID 和 Secret。',
      scanSaved: '已扫码创建企业微信机器人，已同时填入消息通道',
      toolsSignInFailed: '消息通道已保存，但企业微信工具没能用这个机器人授权：{{message}}'
    },
    telegram: {
      unconfigured: '未配置',
      botFather: '打开官方 BotFather',
      setup: '向 BotFather 发送 /newbot，将获得的 Token 填入下方。发送者 ID 可先留空，启用并保存通道，等待连接成功。然后打开与你的 Bot 的私聊，发送 /start 和 /whoami 获取自己的数字用户 ID，填回下方并再次保存。仅测试连接不会开始接收消息。',
      access: '仅支持普通私聊文字。白名单内的用户可以使用此项目的工作目录、Runtime 和已启用工具发起操作。',
      connectionHelp: '连接与离线消息说明',
      network: 'GoodBuddy 需要保持运行。Telegram 使用操作系统代理设置；如有需要，请配置系统代理后测试连接。浏览器能够访问不代表通道可用。同一 Bot 仅供一个 GoodBuddy 实例使用，已有 webhook 需在原接入处解除。',
      offline: '重新启用后可能处理 Telegram 保留的离线消息，包括工具请求；平台最多保留 24 小时。应用异常退出后不会自动续跑中断任务，请先核对桌面任务记录和实际结果，再决定是否重发。',
      noUsers: '尚未授权用户，可先留空保存并启用。连接后可发送 /start 和 /whoami 获取配置帮助；填入自己的 ID 并再次保存后，才能发送 AI 请求。',
      sendersHelp: '首次配置可留空。先启用并保存通道，再私聊你的 Bot 发送 /whoami 获取自己的数字用户 ID，填入后再次保存。每行一个或用逗号分隔；不要填写 @用户名或 Bot ID。',
      invalidSenders: '请填写正整数用户 ID，每个不超过 256 位，不要填写 @用户名。',
      keepToken: '留空以保留已保存的 Token',
      enterToken: '请输入 BotFather 提供的 Token',
      clearToken: '保存时清除 Token（停止连接，保留历史）',
      bot: 'Bot：',
      verified: 'Telegram 凭据验证成功；测试不会启用消息接收。'
    },
    qr: {
      title: '绑定微信 ClawBot',
      instructions:
        '请在微信中依次打开“设置 → 插件 → ClawBot → 开始扫一扫”，扫描下方二维码。二维码不会发送到第三方页面。',
      close: '关闭微信绑定',
      imageAlt: '微信 ClawBot 绑定二维码',
      generating: '正在生成二维码…',
      scanned: '已扫码，正在确认…',
      verificationRequired: '需要输入微信验证码',
      waiting: '等待扫码',
      remaining: '二维码剩余 {{seconds}} 秒',
      verificationCode: '验证码',
      submitVerification: '提交验证码',
      expired: '二维码已过期',
      failed: '绑定失败',
      retryFallback: '请重新生成二维码后再试。',
      regenerate: '重新生成二维码'
    },
    weixin: {
      accountFallback: '微信账号',
      bindingSaved: '{{account}} · 凭据已加密保存',
      unbound: '尚未绑定个人微信',
      messagesHelp: '只处理已绑定的本人微信发来的消息。',
      enable: '启用微信 ClawBot 通道',
      rebind: '重新绑定',
      bind: '扫码绑定',
      disconnect: '断开本机绑定',
      disconnectHelp:
        '断开会删除本机保存的绑定，不保证解除微信服务端授权。',
      behaviorHelp:
        '处理已绑定账号发给 ClawBot 的私聊文字、图片和文件，不响应群聊；单条消息最多 4 个附件、合计 12MB。'
    },
    sectionAriaLabel: '消息通道配置',
    unavailableService: '当前版本未提供消息通道设置服务',
    loadError: '读取消息通道设置失败',
    projectsLoadingError: '通道项目尚未加载',
    rootRequired: '{{channel}} 必须设置默认工作目录',
    saved: '消息通道设置已保存并应用',
    saveError: '保存消息通道设置失败',
    selectRootError: '选择工作目录失败',
    startBindingError: '启动微信绑定失败',
    verifyBindingError: '提交微信验证码失败',
    disconnected: '已删除本机保存的微信绑定',
    disconnectError: '断开微信绑定失败',
    connectionSuccess: '{{channel}}连接成功',
    testError: '通道连接测试失败',
    loading: '正在读取消息通道设置…',
    saving: '保存中…',
    save: '保存通道设置'
  },
  feishu: {
    title: '飞书工具',
    description: '以飞书应用身份读写文档、知识库、云空间和多维表格，与 OpenClaw 飞书插件的工具一致。',
    unavailable: '当前版本未提供飞书工具服务',
    loadError: '读取飞书工具状态失败',
    actionError: '飞书工具设置保存失败',
    loading: '正在读取飞书工具状态…',
    ready: '凭据已配置',
    notConfigured: '未配置凭据',
    needsCredentials: '先在上方填写或扫码创建 App ID 和 App Secret 并保存。',
    appOff: '应用已关闭（“连接”页的启用开关），对话中不提供飞书工具。',
    requiresDoc: '依赖“文档”类别，开启“文档”后可用',
    categoriesTitle: '工具类别',
    identityHelp: '工具以飞书应用身份运行，只能访问共享给该应用的知识空间、文件夹和文档。知识空间成员里搜不到应用：先把本应用的机器人拉进一个飞书群，再把这个群添加为知识空间成员；单个文档可在右上角“… › 更多 › 添加文档应用”中添加。写入立即生效，GoodBuddy 无法撤销。',
    allowInMessageSessions: '允许消息会话使用飞书工具',
    allowInMessageSessionsHelp: '默认关闭。开启后，通过消息通道发来的请求也能读写该应用可访问的飞书内容。',
    categories: {
      doc: { label: '文档', description: '读取、创建、写入和追加飞书文档' },
      wiki: { label: '知识库', description: '浏览知识空间，创建、移动和重命名节点' },
      drive: { label: '云空间', description: '列出、移动、删除文件，读写评论' },
      bitable: { label: '多维表格', description: '读写数据表和记录' },
      perm: { label: '权限管理', description: '添加或移除文件协作者（敏感，默认关闭）' },
      scopes: { label: '应用权限自检', description: '列出应用已开通和待开通的接口权限' }
    },
    panel: {
      title: '飞书',
      identity: '以飞书应用身份访问',
      identityApp: '以应用 {{appId}} 的身份访问',
      root: '全部空间',
      drive: '应用云空间',
      location: '当前位置',
      space: '选择空间',
      search: '搜索飞书文档',
      searchPlaceholder: '按标题搜索，回车确认',
      noMatch: '没有找到标题匹配的文档',
      typeFilter: '按类型筛选',
      filters: { all: '全部', doc: '文档', wiki: '知识库', bitable: '多维表格', file: '文件' },
      count: '{{count}} 项',
      updated: '更新于 {{time}}',
      create: '新建文档',
      createPage: '在当前知识空间新建页面',
      createOff: '需要开启“文档”类别（知识空间里需要“知识库”）',
      createPrompt: '新文档标题',
      createDefault: '未命名文档',
      created: '已新建「{{name}}」',
      upload: '上传文件到当前文件夹',
      uploadOff: '需要开启“云空间”类别，并在云空间文件夹中上传',
      uploaded: '已上传「{{name}}」',
      back: '返回上一级',
      empty: '这里没有内容',
      open: '打开原文',
      use: '用于当前对话',
      useText: '请参考飞书文档「{{name}}」（{{url}}）',
      notReady: '飞书工具尚未配置或已关闭。',
      openSettings: '打开应用设置',
      kinds: { space: '知识空间', node: '知识库页面', folder: '文件夹', file: '文件' }
    }
  },
  wecom: {
    title: '企业微信工具',
    description: '以授权人本人身份读写企业微信文档、表格、微盘、日程、会议和待办，由官方 wecom-cli 提供。',
    unavailable: '当前版本未提供企业微信工具服务',
    loadError: '读取企业微信工具状态失败',
    actionError: '企业微信操作失败',
    loading: '正在读取企业微信工具状态…',
    authorized: '已授权',
    unauthorized: '未授权',
    unsupportedPlatform: '当前安装包没有内置企业微信 CLI（不支持此操作系统或处理器架构）。',
    connectHelp: '用企业微信扫码创建个人智能机器人后，GoodBuddy 即可以你本人的身份访问你有权限的文档和数据，同一个机器人也会自动填入消息通道。凭据由 GoodBuddy 加密保存。',
    adminHelp: '扫码没有反应或提示无权限时，请联系企业管理员开放“智能机器人”创建权限，或改为填写已有机器人的 Bot ID 和 Secret。',
    scan: '扫码创建企业微信机器人',
    connectFirst: '先在“连接”页扫码创建机器人，或填写机器人 ID 和 Secret 并保存。工具和消息通道使用同一个机器人。',
    connectFromChannel: '“连接”页已保存机器人，但工具还没授权（例如在旧版本中保存）。点击下方按钮用这个机器人授权。',
    preparing: '正在准备…',
    useChannelBot: '使用消息通道的机器人',
    manual: '填写 Bot ID 和 Secret',
    botId: 'Bot ID',
    secret: 'Secret',
    verify: '验证并保存',
    qrAlt: '企业微信授权二维码',
    qrInstructions: '请用企业微信扫描二维码，并在手机上确认创建机器人。完成后工具和消息通道使用同一个机器人。',
    scanChannelSaved: '已授权工具，并把这个机器人填入了消息通道：通道已启用，扫码人是唯一允许的发送者。',
    scanChannelSavedNoSender: '已授权工具，并把这个机器人填入了消息通道。没有读到扫码人的 userid。请用企业微信私聊这个机器人发一句话，机器人会回复你的 userid，“消息”页也会出现“添加到白名单”按钮，添加并保存后即可使用。',
    scanChannelFailed: '已授权工具，但没能填入消息通道：{{message}}',
    scanToolsOnly: '已授权工具。',
    qrExpires: '二维码将在 {{time}} 过期',
    qrOpenWeb: '扫不出来？在浏览器中打开二维码',
    cancelQr: '取消扫码',
    authorizedAs: '已授权，机器人 {{botId}}。工具以扫码授权人本人的身份运行。',
    authorizedHelp: '已授权。工具以授权人本人的身份运行。',
    appOff: '应用已关闭（“连接”页的启用开关），对话中不提供企业微信工具。',
    categoriesTitle: '工具类别',
    categoriesHelp: 'GoodBuddy 只执行已开启类别的命令。写入会立即生效，无法由 GoodBuddy 撤销，可在企业微信的版本历史中恢复。',
    allowInMessageSessions: '允许消息会话使用企业微信工具',
    allowInMessageSessionsHelp: '默认关闭。开启后，通过消息通道发来的请求也能以你的身份操作企业微信数据，请只在白名单仅包含你本人时开启。',
    disconnect: '断开并删除本机凭据',
    disconnectHelp: '只删除 GoodBuddy 专用目录中的凭据，不影响你自己安装的 wecom-cli，也不会删除企业微信中的机器人。',
    categories: {
      doc: { label: '文档', description: '新建、导入、读取、追加或覆盖在线文档' },
      'doc-manage': { label: '文档管理', description: '搜索文档，重命名，管理成员权限和加入规则' },
      sheet: { label: '在线表格', description: '新建、导入、读写表格，追加行，管理子表' },
      smartsheet: { label: '智能表格', description: '子表、字段、记录、视图和图表' },
      smartpage: { label: '智能文档', description: '新建、读取和编辑智能文档' },
      pptx: { label: '在线 PPT', description: '生成和编辑在线幻灯片，需要本机工具环境中的 Python' },
      disk: { label: '微盘', description: '搜索、上传、下载和管理微盘文件' },
      media: { label: '媒体文件', description: '上传和下载媒体文件' },
      calendar: { label: '日程', description: '日程增删改查、闲忙和会议室' },
      meeting: { label: '会议', description: '预约、取消、查询会议和读取纪要' },
      todo: { label: '待办', description: '创建、查询、更新和完成待办' },
      contact: { label: '通讯录', description: '按姓名搜索成员' },
      email: { label: '邮件', description: '搜索、读取、发送、回复和转发邮件' },
      message: { label: '消息', description: '以机器人身份向最近会话主动发消息' }
    },
    panel: {
      title: '企业微信',
      identity: '以授权人本人身份访问',
      identityBot: '以授权人本人身份访问 · 机器人 {{botId}}',
      space: '选择列表',
      views: { recent: '最近浏览', created: '我创建的', disk: '微盘' },
      typeFilter: '按类型筛选',
      filters: { all: '全部', doc: '文档', sheet: '表格', disk: '微盘' },
      count: '{{count}} 项',
      results: '企业微信文档',
      updated: '更新于 {{time}}',
      emptyView: '这里还没有文档',
      keywordRequired: '企业微信当前要求提供关键词。请输入关键词，搜索近 30 天内最近浏览或自己创建的文档。',
      create: '新建在线文档',
      createOff: '需要开启“在线文档”类别',
      createPrompt: '新文档标题',
      createDefault: '未命名文档',
      created: '已新建「{{name}}」',
      upload: '上传文件到微盘',
      uploadOff: '需要开启“微盘”类别',
      uploaded: '已上传「{{name}}」',
      search: '搜索企业微信文档',
      searchPlaceholder: '输入关键词后回车',
      searching: '正在搜索…',
      empty: '没有找到匹配的文档',
      initial: '搜索你有权限访问的企业微信文档。',
      open: '打开原文',
      use: '用于当前对话',
      useText: '请参考企业微信文档「{{name}}」（{{url}}）',
      notReady: '企业微信工具尚未授权或已关闭。',
      openSettings: '打开应用设置',
      types: { doc: '文档', sheet: '表格', smartsheet: '智能表格', smartpage: '智能文档', file: '文件', folder: '文件夹', space: '空间', word: '文档', ppt: '演示', other: '其他' }
    }
  },
  mcp: {
    servers: {
      'story-graph': {
        name: '故事图谱',
        description: '监督者启用时，读取已保存的工作决策、演变过程与来源依据。'
      },
      obsidian: {
        name: 'Obsidian',
        description: '读取、搜索和管理本机 Obsidian 仓库中的笔记、目录、标签与附件。'
      },
      'knowledge-base': {
        name: '知识库',
        description: '列出并搜索当前对话明确选择的知识库，返回可核验的来源与证据引用。'
      },
      'magic-notes': {
        name: '笔记',
        description: '读取全局魔法笔记，创建、修改或删除笔记与记录。'
      },
      'goodbuddy-config': {
        name: 'GoodBuddy 配置',
        description: '发现常见配置示例，读取脱敏配置，并通过计划和原生确认管理应用偏好、Skills 与 MCP。'
      },
      'goodbuddy-app': {
        name: 'GoodBuddy 控制',
        description: '查找和读取其他对话，新建对话、发送消息、停止任务，以及在窗口中打开对话或页面。'
      },
      'builtin-browser': {
        name: '内置浏览器',
        description: '允许已分配的 Runtime 使用 GoodBuddy 临时隔离浏览器，不会控制客户端已安装的浏览器；关闭此能力不影响你在浏览器工作栏中手动操作。'
      },
      'computer-use': {
        name: '电脑操作',
        description: '通过内置的 Cua Driver 查看并操作本机真实桌面：读取应用界面与截图，点击、输入、快捷键、窗口与菜单操作，以及浏览器自动化和操作录制。默认后台执行，不抢占你的鼠标与焦点。'
      }
    },
    obsidian: {
      access: '读取与写入',
      scope: 'Obsidian 仓库范围',
      all: '所有已注册的本机仓库',
      folder: '指定文件夹',
      path: 'Obsidian 仓库文件夹',
      scopeHelp: '所有仓库从本机 Obsidian 注册信息中发现；指定文件夹则仅使用该仓库。有多个仓库时，工具调用必须明确指定仓库 ID。',
      savedScope: '已保存范围：{{path}}',
      select: '选择仓库文件夹',
      test: '测试 Obsidian 连接',
      testing: '正在测试 Obsidian 连接…',
      folderRequired: '请选择或填写仓库文件夹。',
      result: '发现 {{vaults}} 个仓库 · {{tools}} 个可用工具',
      empty: '未找到本机仓库。请在 Obsidian 中打开仓库，或选择其文件夹。'
    },
    title: 'MCP',
    description: '查看内置工具、内置 MCP，并管理外部 MCP Server',
    runtimeLabels: {
      model: '模型',
      opencode: 'OpenCode',
      continue: 'Continue',
      'deepseek-harness': 'DeepSeek Harness',
      pi: 'Pi'
    },
    diagnosticStatuses: {
      available: '可用',
      degraded: '部分可用',
      unavailable: '不可用',
      disabled: '未启用'
    },
    errors: {
      load: '读取 MCP 设置失败',
      operation: '能力设置操作失败',
      unsupportedDiagnostics: '当前版本不支持电脑控制能力诊断',
      diagnostics: '能力诊断失败',
      test: 'MCP 连接测试失败',
      unsupportedBuiltinBrowser: '当前版本不支持内置浏览器'
    },
    addServer: '添加 Server',
    sectionAriaLabel: 'MCP 配置',
    tabs: {
      ariaLabel: 'MCP 设置分类',
      builtin: '内置 MCP',
      modelTools: '直连模型',
      computer: '电脑控制',
      custom: '自定义 MCP'
    },
    customNotice:
      '启用并分配后，该服务提供的工具可供对应 Runtime 使用。自定义 MCP 可分配给直连模型、GoodBuddy 管理的 OpenCode、Continue Agent 或 DeepSeek Harness，新建时默认分配给直连模型。Server 及其工具具有当前用户权限，请仅添加可信服务；服务地址、命令和凭据由 GoodBuddy 主进程保管，远程访问令牌由系统安全存储加密。需要操作本机桌面时，请使用“电脑控制”中的内置电脑操作。',
    computer: {
      title: '电脑控制能力',
      diagnosing: '诊断中…',
      diagnose: '运行诊断',
      result: '诊断结果：{{status}}',
      remedy: ' 处理建议：{{remedy}}'
    },
    profiles: {
      count: '{{count}} 个'
    },
    location: {
      helpLabel: '运行位置说明',
      intro: '名称旁的标签表示工具在哪台机器上运行。',
      local: {
        label: '本机',
        description: '在这台电脑上运行，使用本机的应用、浏览器、桌面或文件。远程项目中不提供，避免远程会话操作这台电脑。'
      },
      anywhere: {
        label: '可远程',
        description: '在 GoodBuddy 桌面端运行，只访问 GoodBuddy 数据或云端服务，与项目在哪台主机无关。'
      },
      project: {
        label: '跟随项目',
        description: '在项目所在的主机上运行；远程项目中即远程主机。'
      },
      customRule: '自定义 MCP 按连接方式判定：stdio 视为本机；HTTP/SSE 视为可远程，地址指向 localhost 或 127.0.0.1 时视为本机。'
    },
    builtin: {
      title: 'GoodBuddy 内置 MCP',
      enabled: '已启用',
      disabled: '已停用',
      enableAriaLabel: '启用 {{name}} 内置 MCP',
      assignedTo: '分配给',
      runtimeUnsupported: '当前 Runtime 不支持请求级内置 MCP',
      runtimeAssignmentUnsupportedAriaLabel:
        '{{name}} 无法分配给 {{runtime}}，当前 Runtime 不支持内置 MCP',
      unsupportedSuffix: '（暂不支持）',
      serverSummaryMixed: '读写',
      serverSummaryReadOnly: '只读',
      serverSummaryDisabled: '未启用 · 需要开启魔法笔记',
      featureDisabled:
        '魔法笔记功能已关闭，此内置能力当前不会向任何 Runtime 提供工具。',
      collapseServer: '收起服务器 {{name}}',
      expandServer: '展开服务器 {{name}}',
      toolCount: '{{count}} 个工具',
      toolsAriaLabel: '{{name}} 工具',
      tools: '工具',
      write: '写入',
      readOnly: '只读'
    },
    modelTools: {
      title: '直连模型内置工具',
      groupCount: '{{count}} 组',
      collapseGroup: '收起工具组 {{name}}',
      expandGroup: '展开工具组 {{name}}',
      summary: 'GoodBuddy 直连模型内置能力'
    },
    appControl: {
      note: '此开关和分配只影响普通对话；语音助手始终可以使用这组工具。定时任务、消息通道、专家团队，以及由其他对话分派的任务不提供。',
      risk: '开启后，已分配的 Runtime 可以读取其他项目的对话，并以你的名义在其中发送消息，使用那个对话的模型和工具，调用前不会逐次询问。'
    },
    computerUse: {
      unavailable: '此安装包未包含 Cua Driver，或当前平台不受支持',
      risk: '开启后，已分配的 Runtime 可以直接查看和操作这台电脑上的应用、窗口与剪贴板，调用前不会逐次询问。仅在信任当前模型与任务时开启。macOS 需要在系统设置中为 GoodBuddy 授予辅助功能和屏幕录制权限。',
      browserNote: '普通对话的网页查询与操作请使用内置浏览器。电脑操作中的浏览器工具会控制这台电脑上的 Chrome、Edge，适合需要本机应用或真实浏览器的任务。两者可以同时开启；语音助手启用电脑操作后会优先使用本机浏览器，无需关闭内置浏览器。'
    },
    browser: {
      title: '内置浏览器',
      subtitle: 'GoodBuddy 内置能力 · 隔离浏览器',
      description:
        '在 GoodBuddy 内置的临时隔离浏览器中打开并操作网页，不会控制客户端已安装的 Chrome、Edge 或其他浏览器。',
      control:
        '此开关只控制 Agent：关闭时不向任何 Runtime 提供浏览器工具，但不影响你在浏览器工作栏中手动操作；开启后，已分配的 Runtime 可直接使用。',
      enableAriaLabel: '启用 GoodBuddy 内置浏览器',
      enabled: '已启用',
      disabled: '已停用',
      unsupported: '当前设备不支持内置浏览器',
      diagnoseAriaLabel: '诊断内置浏览器',
      toolsAriaLabel: 'GoodBuddy 内置浏览器工具'
    },
    webSearch: {
      title: '联网搜索',
      subtitle: '直连模型工具 · Exa MCP',
      description:
        '提供 web_search 和 web_fetch，只允许搜索及读取公开网页。',
      privacy:
        '查询词和公开网页地址会发送给第三方 Exa 服务，不会发送模型 API Key、本地文件或知识库内容。',
      enableAriaLabel: '启用直连模型联网搜索',
      enabled: '已启用',
      disabled: '已停用',
      test: '测试真实搜索',
      testing: '正在搜索…',
      unsupported: '当前版本不支持联网搜索设置',
      testFailed: '联网搜索测试失败',
      resultAriaLabel: '联网搜索测试结果',
      result: '真实搜索成功 · {{duration}} 毫秒',
      toolsAriaLabel: '直连模型联网搜索工具'
    },
    editor: {
      editTitle: '编辑 MCP Server',
      addTitle: '添加 MCP Server',
      closeAriaLabel: '关闭 MCP 编辑器',
      storeNotice: '从 ShareServer 商店安装，地址和访问凭据由设备共享管理。',
      name: '名称',
      description: '说明',
      transport: '传输方式',
      stdio: 'stdio（本地进程）',
      sse: 'SSE（兼容旧服务）',
      command: '可执行命令或绝对路径',
      commandAriaLabel: 'MCP 可执行命令',
      commandPlaceholder: '例如 npx 或 C:\\Tools\\server.exe',
      args: '参数（每行一个）',
      argsAriaLabel: 'MCP 命令参数',
      savedTokenPlaceholder: '留空保持已保存令牌',
      optional: '可选',
      clearToken: '保存时清除已保存的 Bearer Token',
      enable: '启用此 MCP Server',
      allowDynamicTools: '允许动态更新工具列表',
      allowDynamicToolsDescription:
        '仅在可信 Server 声明支持时生效。工具列表变化后会重新验证并在下一轮模型请求中使用，新工具仍需经过现有审批。',
      assignTo: '分配给',
      cancel: '取消',
      saving: '保存中…',
      save: '保存 MCP Server'
    },
    custom: {
      title: '自定义 MCP Servers（高级）',
      count: '{{count}} 个',
      empty: '尚未配置 MCP Server',
      collapseServer: '收起服务器 {{name}}',
      expandServer: '展开服务器 {{name}}',
      enabled: '已启用',
      disabled: '已停用',
      encryptedToken: ' · 已加密令牌',
      dynamicToolsEnabled: ' · 允许动态工具',
      dynamicToolsSupported: '服务端支持动态更新工具列表',
      dynamicToolsUnsupported: '服务端未声明支持动态更新工具列表',
      toolsUndetected: '工具未检测',
      contentCounts:
        '{{tools}} 个工具 · {{prompts}} 个 Prompt · {{resources}} 个 Resource',
      testAriaLabel: '测试 {{name}}',
      test: '测试',
      editAriaLabel: '编辑 {{name}}',
      edit: '编辑',
      deleteAriaLabel: '删除 {{name}}',
      delete: '删除',
      assigned: '已分配：',
      assignmentSeparator: '、',
      none: '无',
      noTools: '服务器未公开可用工具。',
      prompts: 'MCP Prompts',
      promptCount: '{{count}} 个 Prompt',
      promptsAriaLabel: '{{name}} Prompts',
      promptArguments: '参数：{{names}}（* 必填）',
      noPrompts: '服务器未公开 Prompt。',
      resources: 'MCP Resources',
      resourceCount: '{{count}} 个 Resource',
      resourcesAriaLabel: '{{name}} Resources',
      noResources: '服务器未公开 Resource。',
      notSupported: '服务端未声明支持',
      testHelp:
        '点击“测试”连接服务器并读取其 Tools、Prompts 与 Resources 元数据。'
    }
  }
} as const
