export const workspace = {
  workspaceMenu: {
    enter: '进入项目', enterNamed: '进入项目 {{name}}',
    archived: '已归档', back: '返回', restore: '恢复', restoreNamed: '恢复项目 {{name}}', restoring: '恢复中…',
    restored: '{{name}} 已恢复到原项目分类。', restoreFailed: '恢复项目失败。',
    loadingArchives: '正在加载已归档项目…', loadArchivesFailed: '加载已归档项目失败。',
    retryArchives: '重新加载已归档项目', noArchives: '暂无已归档项目。归档后可在此恢复。',
    title: '项目与活动', close: '关闭项目与活动', search: '搜索项目',
    allProjects: '全部项目', allCategories: '全部', local: '本地', remote: '远程', channels: '消息通道', categories: '项目类型',
    showAllProjects: '全部项目', showAllProjectsHint: '在侧边栏按项目列出所有会话',
    filter: '筛选会话状态', conversations: '会话', newConversation: '新建会话',
    newIn: '在 {{name}} 中新建会话', noProjects: '没有匹配的项目，请尝试其他关键词。',
    noConversations: '当前范围内没有符合筛选条件的会话。',
    filters: { all: '全部', attention: '待处理', running: '运行中', completed: '已完成' },
    groups: { attention: '待处理', running: '运行中', recent: '最近会话', completed: '已完成' }
  },
  projectTree: {
    label: '全部项目的会话',
    projects: '项目',
    channels: '消息通道',
    empty: '暂无会话',
    showMore: '显示更多（{{count}}）',
    showAll: '显示全部（{{count}}）',
    showLess: '收起',
    conversationCount: '{{count}} 个会话',
    host: 'SSH 主机 {{host}}：{{state}}'
  },
  projectActivity: {
    title: '全项目活动',
    idle: '暂无活动',
    empty: '暂无会话活动。',
    back: '返回项目列表',
    close: '关闭全项目活动',
    unassigned: '未归属项目',
    attentionCount: '{{count}} 个待处理',
    runningCount: '{{count}} 个运行中',
    completedCount: '{{count}} 个已完成',
    groups: { attention: '待处理', running: '运行中' },
    status: {
      running: '运行中',
      completed: '已完成',
      approval: '等待审批',
      question: '等待你的回答',
      attention: '待处理'
    }
  },
  management: {
    importFiles: '导入文件', importing: '正在导入…', importTarget: '目标目录：{{path}}', imported: '已导入 {{count}} 个文件到 {{path}}。', created: '创建时间',
    gitWorkspace: 'Git 工作区', more: '{{name}} 的更多操作', browse: '浏览此目录', parent: '返回父目录',
    createFile: '新建文件', createDirectory: '新建目录', rename: '重命名', move: '移动', delete: '删除', properties: '属性',
    defaultOpen: '使用系统应用打开', name: '名称', nameOnly: '名称不能包含路径分隔符', destination: '目标目录',
    chooseDirectory: '选择目录', moveHelp: '请选择当前工作区内的目录，移动后保留文件或目录原名。',
    destinationOutside: '请选择当前工作区 {{root}} 内的目录，暂不支持移动到此工作区之外。',
    destinationUnavailable: '项目目录不可用，请重新打开工作区后重试。',
    path: '路径', type: '类型', size: '大小', modified: '修改时间', cancel: '取消', deleteWarning: '将永久删除该对象及目录内全部内容，无法撤销。',
    branch: '分支', searchBranch: '搜索本地或远程分支 / 新分支名称', createBranch: '创建并切换分支', fetch: 'Fetch', local: '本地', remote: '远程',
    history: '提交历史', resizeHistory: '调整提交历史高度', noCommits: '当前分支没有提交', loadMore: '加载更多提交', backHistory: '返回提交历史', backCommit: '返回提交文件',
    changedView: '更改显示方式', list: '列表', tree: '目录树'
  },
  builtInDefaultProject: {
    name: '默认项目',
    description: 'GoodBuddy 默认工作区'
  },
  projectSwitcher: {
    selector: {
      ariaLabel: '当前项目',
      userProjects: '本地项目',
      remoteProjects: '远程项目',
      channelProjects: '远程通道',
      empty: '未选择项目',
      localDetail: '本地目录 · {{path}}',
      remotePath: '{{path}}',
      remoteHostGroup: 'SSH 主机：{{host}}',
      unavailableHost: '主机不可用',
      connectionStates: {
        disconnected: '未连接',
        connecting: '连接中',
        ready: '就绪',
        error: '异常'
      },
      remoteDetail: '{{channel}} · 远程通道 · {{path}}',
      remoteChannel: '远程通道',
      create: '新建项目',
      settings: '项目设置',
      settingsNamed: '管理项目 {{name}}'
    },
    recovery: {
      stages: {
        network: '正在恢复网络连接…',
        agent: '正在恢复远端 Agent…',
        runtime: '正在恢复远端 Runtime…',
        cursor: '正在恢复对话，已同步到事件 {{current}}',
        completed: '恢复完成'
      },
      failed: '恢复失败：{{message}}',
      retry: '重试恢复',
      retryNamed: '重试恢复项目 {{name}}'
    },
    dialog: {
      createTitle: '新建项目',
      settingsTitle: '项目设置',
      closeCreate: '关闭新建项目',
      closeSettings: '关闭项目设置',
      fields: {
        name: '名称',
        description: '说明',
        rootPath: '根目录',
        executionSpace: '执行空间',
        defaultRuntime: '新对话默认 Runtime'
      },
      runtimeOptions: {
        direct: '直连模型'
      },
      defaultRuntimeHelp:
        '仅应用于此项目中新建的对话，不会更改已有对话。',
      channelManaged: '通道项目名称由 GoodBuddy 管理。',
      selectRoot: '选择项目根目录',
      rootRequired: '根目录为必填项，请选择目录后创建项目。',
      danger: {
        title: '危险操作',
        description:
          '删除项目会永久移除 GoodBuddy 中的项目、对话、任务、计划、自动监督、记忆和成果，但不会删除磁盘上的项目目录或文件。',
        delete: '删除项目',
        confirmation: '输入“{{projectName}}”确认删除',
        cancel: '取消删除',
        deleting: '删除中',
        permanentlyDelete: '永久删除项目',
        keepOne: '至少需要保留一个可用项目。'
      },
      archive: '归档项目',
      archiving: '归档中',
      cancel: '取消',
      create: '创建',
      creating: '创建中',
      save: '保存项目',
      saving: '保存中'
    },
    errors: {
      save: '保存项目失败',
      create: '创建项目失败',
      selectRoot: '选择项目根目录失败',
      archive: '归档项目失败',
      delete: '删除项目失败'
    },
    remote: {
      executionSpaces: {
        local: '本机',
        ssh: '托管 SSH'
      },
      executionSpaceFixed:
        '已有项目不能在本机与托管 SSH 之间直接切换。',
      fields: {
        host: 'SSH 主机',
        root: '远端工作目录'
      },
      loadingHosts: '正在读取已保存主机…',
      noHosts: '没有已保存的 SSH 主机',
      hostHelp: '主机凭据在“应用 > 主机管理”中统一管理，不会复制到项目中。',
      readiness: {
        loading: '正在读取主机验证记录…',
        ready:
          '此主机已验证。保存项目时才会连接并检查 Agent、工作区和 Runtime。',
        unready:
          '此主机尚未完成 Host Key 和连接验证。请先前往“应用 > 主机管理”完成验证。',
        error:
          '无法读取此主机的本地验证记录。请前往“应用 > 主机管理”检查配置。',
        saveBlocked:
          '所选主机尚未完成验证。请先在“应用 > 主机管理”验证连接。',
        options: {
          loading: '读取中',
          ready: '已验证',
          unready: '需要验证',
          error: '记录不可用'
        }
      },
      rootHelp: '请输入或选择以 / 开头的规范绝对路径。',
      directoryPicker: {
        browse: '浏览远端工作目录',
        title: '选择远端工作目录',
        close: '关闭远端目录选择器',
        currentPath: '当前目录',
        parent: '返回上级目录',
        refresh: '刷新当前目录',
        directory: '打开目录 {{name}}',
        loading: '正在读取远端目录…',
        empty: '当前目录中没有子目录。',
        loadError: '读取远端目录失败：{{message}}',
        unknownError: '请检查 SSH 主机连接后重试。',
        cancel: '取消',
        select: '选择此目录'
      },
      runtimeHelp:
        '托管 SSH 项目可使用直连模型或已安装的 OpenCode、Continue Runtime。直连模型的文件和命令工具在远端执行。保存时会检查主机、远端 Agent、工作区和所选 Runtime。',
      actions: {
        save: '保存远程项目',
        saving: '正在保存远程项目…'
      },
      progress: {
        progressLabel: '远程项目保存进度',
        stepsLabel: '远程项目保存阶段'
      },
      phaseStatus: '当前阶段：{{phase}}',
      phases: {
        host: 'SSH 主机',
        agent: '远端 Agent',
        workspace: '远端工作区',
        runtime: '远端 Runtime',
        saving: '项目设置'
      },
      validation: {
        host: '请选择一个已保存的 SSH 主机。',
        root: '远端工作目录必须是以 / 开头的绝对路径。'
      },
      errors: {
        hostsUnavailable: 'SSH 主机服务不可用。',
        loadHosts: '读取 SSH 主机失败。',
        save: '保存远程项目失败。'
      }
    }
  },
  sidebar: {
    ariaLabel: '助手工作栏',
    resizeAriaLabel: '调整助手工作栏宽度',
    resizeValue: '{{width}} 像素',
    categoriesAriaLabel: '工作栏分类',
    tabs: {
      notes: { label: '笔记', description: '搜索笔记、采集会话和快速追加文字。' },
      tasks: {
        label: '任务中心',
        description: '查看任务状态并管理自动化'
      },
      workspace: {
        label: '工作区',
        description: '浏览项目文件、Git 变更与文件内容'
      },
      browser: {
        label: '浏览器',
        description: '查看 Agent 操作网页时的实时画面'
      },
      results: {
        label: '成果',
        description: '查看生成或手动导入的独立成果'
      },
      wecom: {
        label: '企业微信',
        description: '搜索企业微信文档并用于当前对话'
      },
      feishu: {
        label: '飞书',
        description: '浏览飞书知识库和云空间并用于当前对话'
      },
      terminal: {
        label: '终端',
        description: '打开当前项目的用户终端'
      }
    },
    workbar: {
      ariaLabel: '工作栏应用',
      tablist: '已打开的工作栏应用',
      add: '打开工作栏应用',
      scrollLeft: '向左滚动标签栏',
      scrollRight: '向右滚动标签栏',
      close: '关闭{{title}}',
      catalogTitle: '新建工作栏应用',
      catalogDescription: '选择要在工作栏中打开的应用。',
      cancel: '取消',
      targetError: '无法确定当前项目的终端目标，请重试。',
      catalog: '工作栏应用目录',
      platformUnavailable: '应用已关闭或尚未就绪，可以关闭这个标签，或到应用设置中处理。',
      platformResolve: '打开应用设置',
      platformOff: '应用未连接或已关闭',
      existing: '已打开，选择后切换到现有实例',
      multiple: '可打开多个实例',
      single: '单实例应用',
      resolve: '前往处理',
      emptyTitle: '还没有打开的工作栏应用',
      emptyDescription: '打开应用后，可以在这里快速切换和处理内容。',
      open: '打开应用'
    },
    terminal: {
      loading: '正在加载终端…',
      retry: '重试',
      ariaLabel: '用户终端：{{title}}',
      location: {
        local: '本机',
        target: '目标'
      },
      states: {
        starting: '正在连接',
        running: '已连接',
        exited: 'Shell 已退出',
        interrupted: '连接已中断',
        closing: '正在关闭',
        failed: '连接失败',
        creating: '正在创建'
      },
      toolbar: {
        ariaLabel: '终端操作',
        search: '搜索终端',
        copy: '复制选中内容',
        paste: '粘贴',
        selectAll: '全选',
        selectAllAriaLabel: '全选终端内容',
        clear: '清屏',
        rename: '重命名终端'
      },
      reopen: {
        interrupted: '重新连接并新建 Shell',
        default: '重新打开'
      },
      search: {
        label: '搜索终端内容',
        next: '查找下一个'
      },
      rename: {
        label: '终端名称',
        save: '保存名称',
        cancel: '取消'
      },
      status: {
        emulatorAriaLabel: '终端输入与输出',
        ariaLabel: '终端状态',
        readingDirectory: '正在读取目录',
        readingShell: '正在读取 Shell',
        exitCode: '（退出码 {{code}}）'
      },
      errors: {
        ack: '无法确认终端输出，请重试。',
        write: '无法向终端写入输入。',
        snapshot: '无法读取终端会话，请重新打开。',
        create: '无法创建终端，请重试。',
        resize: '无法同步终端窗口尺寸。',
        copy: '无法复制终端选区。',
        paste: '无法粘贴到终端。',
        closePrevious: '无法关闭原终端，请重试。'
      },
      closeDialog: {
        ariaLabel: '关闭终端',
        title: '关闭终端？',
        description: '关闭此 Tab 将结束 Shell 及其子进程。',
        cancel: '取消',
        closing: '正在关闭…',
        confirm: '关闭终端',
        error: '无法关闭终端，请重试。'
      }
    },
    tasks: {
      approvalsTitle: '等待审批',
      noApprovals: '当前没有等待审批的操作。',
      taskIndexTitle: '项目任务',
      runningCount: '{{count}} 运行中',
      stats: {
        label: '当前会话统计',
        currentConversation: '当前会话',
        noConversation: '尚未选择会话',
        replyDuration: 'Agent 累计回复时长',
        messages: '消息数',
        unavailable: '暂无统计',
        incomplete: '部分回复缺少计时记录，时长仅包含已知记录。',
        partial: '部分记录',
        timeHelp: '时间说明',
        timeDescription: '累计每次 Agent 回复处于运行状态的时间，不包含暂停、等待审批或回复之间的空闲时间。旧历史和中断区间不重建；远程请求只统计桌面观察到的运行时间。',
        taskDuration: '任务累计用时'
      },
      empty: '明确创建的任务会显示在这里。',
      noFilterResults: '当前筛选条件下没有任务。',
      loadOlder: '加载更早的任务',
      loadingOlder: '正在加载更早的任务…',
      conversationUnavailable: '关联会话不可用',
      projectScope: '项目：{{project}}',
      unboundProject: '未绑定项目',
      startedAt: '{{time}} 开始',
      nextRunAt: '下次运行：{{time}}',
      notStarted: '尚未运行',
      scope: {
        ariaLabel: '任务范围',
        currentProject: '当前项目',
        allProjects: '所有项目',
        noCurrentProject: '没有活动项目。请先打开一个项目以查看和创建任务。'
      },
      filters: {
        all: '全部',
        summary: '筛选：{{filter}} · {{count}} 项',
        clear: '清除筛选',
        ariaLabel: '筛选任务',
        active: '进行中',
        paused: '暂停',
        finished: '已结束'
      },
      schedule: {
        recurrence: {
          once: '仅一次',
          daily: '每天',
          weekly: '每周'
        },
        runNow: '立即运行',
        delete: '删除计划',
        cancelDelete: '取消删除计划',
        confirmDelete: '确认删除“{{title}}”的计划',
        confirmDeleteAction: '停止后续运行',
        deleteMessage: '这会停止后续自动运行，但保留任务、会话和既有结果。'
      }
    },
    workspace: {
      copyPath: '复制相对路径',
      openFile: '使用系统应用打开',
      refreshing: '正在刷新…',
      preview: '预览',
      source: '源码',
      copyError: '复制路径失败。',
      back: '返回工作区',
      title: '工作区',
      projectTitle: '项目工作区',
      fileSize: '{{formattedSize}} 字节',
      fileFallback: '项目工作区文件',
      reading: '正在读取文件…',
      partialPreview: '已加载 {{loaded}} / {{total}} 字节',
      loadMore: '继续加载',
      loadingMore: '正在加载…',
      refreshAriaLabel: '刷新工作区文件',
      refresh: '刷新',
      gitUnavailable: 'Git 状态不可用：{{error}}',
      fullDiff: '查看完整 Git diff',
      truncatedDiff: '\n\n[输出超过安全限制，已截断]'
    },
    results: {
      title: '成果',
      sectionTitle: '生成与导入成果',
      loadingImage: '正在加载图片…',
      retryImage: '重试加载图片',
      import: '导入文件',
      importProjectHelp: '将本地文件加入当前项目成果，不导入知识库。',
      importGlobalHelp: '将本地文件加入全局成果，不导入知识库。',
      importTooltip: '支持 PDF、图片、文本、JSON 和本地 HTML 文件；PDF 显示提取的文字。',
      empty: '生成的文件、图片、报告和手动导入内容会显示在这里。'
    },
    browser: {
      title: '实时浏览器',
      unbound: '未绑定会话',
      interact: '交互',
      interacting: '交互中',
      close: '关闭浏览器',
      viewport: '浏览器页面',
      empty:
        '输入地址并前往可打开页面；Agent 打开网页后，同一会话的实时画面也会显示在这里。',
      toolbar: {
        ariaLabel: '浏览器工具栏',
        back: '返回',
        refresh: '刷新',
        stopLoading: '停止加载',
        address: '浏览器地址',
        addressPlaceholder: '输入网址',
        go: '前往',
        fullscreen: '全屏显示浏览器',
        exitFullscreen: '退出浏览器全屏'
      },
      statuses: {
        creating: '正在启动浏览器…',
        loading: '正在加载页面…',
        acting: 'Agent 正在操作页面…',
        interactive: '用户正在辅助操作页面…',
        ready: '浏览器已就绪',
        failed: '浏览器操作失败',
        stopped: '浏览器已停止'
      }
    },
    errors: {
      workspacePreview: '工作区文件预览失败',
      runSchedule: '运行定时任务失败',
      deleteSchedule: '删除定时任务失败',
      updateSchedule: '更新定时任务失败',
      refreshWorkspace: '刷新工作区文件失败',
      importResult: '导入成果失败',
      loadResult: '加载成果失败',
      navigateBrowser: '打开网页失败',
      backBrowser: '返回上一页失败',
      reloadBrowser: '刷新网页失败',
      stopLoadingBrowser: '停止加载失败',
      closeBrowser: '关闭此浏览器 Tab 失败',
      browserControlUnavailable: '浏览器 Tab 控制不可用',
      interactBrowser: '打开浏览器交互窗口失败',
      stopBrowser: '关闭浏览器失败'
    }
  },
  task: {
    status: {
      queued: '空闲',
      idle: '空闲',
      running: '运行中',
      waiting_approval: '等待审批',
      paused: '已暂停',
      completed: '已完成',
      failed: '失败',
      cancelled: '已取消',
      interrupted: '已中断'
    },
    fields: {
      schedule: '计划',
      nextRun: '下次运行',
      outcome: '最近结果'
    },
    schedule: {
      none: '无计划'
    },
    actions: {
      pause: '暂停',
      resume: '恢复'
    },
    notAvailable: '不可用',
    completedAt: '{{time}} 完成',
    noOutcome: '尚无运行结果'
  },
  taskStrip: {
    ariaLabel: '当前会话的任务',
    title: '会话任务',
    count: '{{count}} 个',
    create: '新建任务',
    taskList: '任务列表'
  },
  files: {
    view: '工作区视图',
    filesView: '文件',
    changesView: '未提交更改（{{count}}）',
    backToChanges: '返回未提交更改',
    viewCurrentFile: '查看当前文件',
    noChanges: '没有未提交的更改。修改项目文件后，可在这里查看差异。',
    notRepository: '当前目录不是 Git 仓库。仍可在文件视图中浏览项目文件。',
    staged: '已暂存更改',
    unstaged: '工作树更改',
    noDiff: '没有文本差异（文件可能为空，或仅状态发生变化）。',
    diffTruncated: '差异内容已截断。',
    retry: '重试',
    statuses: {
      added: '新增',
      deleted: '删除',
      renamed: '重命名',
      modified: '修改'
    },
    errors: {
      read: '工作区文件读取失败',
      openFolder: '打开文件夹失败',
      openFile: '打开文件失败'
    },
    openFolderAriaLabel: '在系统资源管理器中打开文件夹 {{name}}',
    openFolder: '打开文件夹',
    openFileAriaLabel: '使用系统应用打开文件 {{name}}',
    openFile: '打开文件',
    reading: '正在读取…',
    directoryTruncated: '目录项目超过 500 项，仅显示前 500 项。',
    selectProject: '选择项目后可浏览项目工作区。',
    changedTitle: '未提交更改',
    loadMoreChanges: '加载更多变更（剩余 {{count}} 个）',
    currentWorkspace: '当前工作区',
    readingWorkspace: '正在读取工作区…',
    rootTruncated: '根目录项目超过 500 项，仅显示前 500 项。',
    empty: '工作区为空。'
  },
  office: {
    panelLabel: '在线文档', loading: '正在加载文档面板…', editOnline: '在线编辑（ShareServer）', editInDocumentTab: '在文档页签中编辑',
    opening: '正在打开文档', openingNamed: '正在打开 {{name}}',
    emptyHint: '选择 Office 文件，使用已配置的 ShareServer 编辑。',
    shortcutHint: 'Ctrl/Cmd+S 保存回文件，Ctrl/Cmd+Shift+S 另存为。旧格式转换和附件首次保存将选择新文件。',
    pick: '选择 Office 文件并编辑', retryOpen: '重试打开',
    closeTitle: '关闭文档', saveFailedTitle: '保存到源文件失败',
    saveAndClose: '保存到源文件并关闭', retrySave: '重试保存', saveAsAndClose: '另存为并关闭', saveAs: '另存为',
    discardAndClose: '不写回源文件并关闭', continueEditing: '继续编辑',
    updateRequired: '请更新 GoodBuddy 后重试', switchedTab: '已切换到此文件的现有编辑页签。',
    saving: '正在等待服务器保存并写入文件…', saved: '版本 {{revision}} 已保存到文件', saveAsCancelled: '已取消另存为',
    sent: '已发送到当前对话。回复完成后获取修改结果；应用前会核对原选区。',
    reviewReply: '请检查修改结果，再应用到原选区。',
    stillWaiting: '原会话仍在等待或生成回复，可在对话中查看进度或取消。',
    applied: '已替换原选区，可撤销；按 Ctrl/Cmd+S 保存回文件。',
    serverRequired: '请先在“设备共享”中保存具备 Office 能力的 ShareServer 地址。',
    updateRequiredForSharing: '请更新 GoodBuddy 后配置 ShareServer 连接'
  },
  question: {
    task: '任务：{{title}}',
    pendingCount: '还有 {{count}} 个待答问题，请依次回答。',
    locate: '前往问答表单',
    title: 'OpenCode 需要补充信息',
    otherAnswer: '其他回答',
    answerPlaceholder: '输入你的回答',
    skip: '跳过',
    submitting: '提交中…',
    submit: '提交回答',
    error: '回答提交失败，请重试',
    confirmYes: '是',
    confirmNo: '否'
  },
  primitives: {
    scope: {
      global: '全局',
      project: '项目：{{projectName}}',
      unavailable: '范围不可用'
    },
    destructive: {
      defaultMessage: '确认{{triggerLabel}}操作。',
      cancel: '取消'
    }
  }
} as const
