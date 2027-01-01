# 工具执行环境技术设计

## 文档信息

| 项目 | 内容 |
| --- | --- |
| 状态 | 已实施，跨平台验收中 |
| 版本 | 0.3 |
| 日期 | 2026-09-03 |
| 关联 PRD | [工具执行环境 PRD](./prd.md) |
| 功能逻辑 | [工具执行环境功能逻辑设计](./logic-design.md) |
| 相关架构 | [DeepSeek Harness Runtime 设计](../../agent-runtime/providers/deepseek-harness/technical-design.md)、[SSH 远程主机与 GoodBuddy Agent 实现说明](../remote-host/technical-design.md) |

## 1. 当前基线

GoodBuddy 已具备：

- Electron 内置 Node Runtime。
- 安装包中的锁定 npm CLI。
- DSH 插件安装器使用的 `process.execPath + ELECTRON_RUN_AS_NODE=1` shim。
- OpenCode、Continue、DeepSeek Harness 的独立本机进程环境入口。
- SKILL 按 Runtime 目标分配和暂存。
- Main 和 Runtime 的 stdio MCP 启动链路。
- Runtime 可执行文件探测、版本读取和自定义路径模式。
- 下载、摘要校验、进度、取消和暂存清理模式。

## 2. 设置契约

```ts
type LocalToolEnvironmentSelection =
  | { source: 'auto' }
  | { source: 'managed' }
  | { source: 'custom'; executablePath: string }

type LocalToolEnvironmentSettings = {
  node: LocalToolEnvironmentSelection
  python: LocalToolEnvironmentSelection
  artifactDownloadSource: 'native' | 'oss'
  environmentVariables?: string
  environmentBlacklist?: string
}
```

两个文本字段只通过工具环境 IPC 读写。ApplicationSettingsStore 在同一次原子写入中用系统安全存储
加密自定义变量原文、保存黑名单；普通应用设置和配置工具不返回这两个字段。
不持久化候选列表、版本、展开后的 PATH、shim 路径、诊断结果或可重新读取的托管
包元数据。

### 2.1 兼容迁移

- 全新用户默认 `auto`。
- 旧设置没有该字段时，Main 按升级前 PATH 分别解析有效 Node 和 Python 3。
- 有效候选写成 `custom + 规范化绝对路径`。
- 没有有效候选时写成 `managed`。
- 新增的 `artifactDownloadSource` 默认迁移为 `native`。
- 迁移只执行一次，后续 PATH 变化不改变选择。

## 3. Main 服务

新增一个 `LocalToolEnvironmentService`，负责：

- 设置读取和保存。
- Node/Python 候选探测。
- 自定义解释器诊断。
- 当前工具组合解析。
- 受管工具 bin 创建。
- 托管 Python 安装、更新、删除。
- 有界状态和进度发布。
- 应用退出时取消安装并清理本次暂存。

不为每项职责增加持久 Manager、注册表或恢复状态机。失败安装删除暂存，下次重新执行。

## 4. 解析结果

```ts
type ResolvedLocalToolEnvironment = {
  binDirectory: string
  node?: {
    executablePath: string
    npmCliPath?: string
    npxCliPath?: string
  }
  python?: {
    executablePath: string
  }
}
```

工具 bin：

| 平台 | 命令 |
| --- | --- |
| Windows | `node.cmd`、`npm.cmd`、`npx.cmd`、`python.cmd`、`python3.cmd`、`pip.cmd` |
| macOS/Linux | `node`、`npm`、`npx`、`python`、`python3`、`pip` |

shim 使用绝对路径。`pip` 固定调用 `<python> -m pip`，避免解释器错配。

## 5. Node.js 托管环境

托管 Node shim：

```text
ELECTRON_RUN_AS_NODE=1 <process.execPath> <arguments...>
```

约束：

- 复用 DSH 已有的平台转义实现。
- `ELECTRON_RUN_AS_NODE` 不写入 Main 全局环境。
- npm/npx 使用安装包中同一锁定 npm 发行版的 CLI。
- npm 子进程范围设置 `npm_execpath` 和 `npm_node_execpath`。
- 自定义 Node 只使用与其配套且验证成功的 npm/npx，不混入 GoodBuddy npm。
- 普通 JavaScript 和 Node 内置模块属于支持路径。
- 普通 Node 原生扩展可能受 Electron ABI 影响，不承诺兼容。

## 6. Python 托管环境

### 6.1 包

- 使用包含 pip、venv、SSL 和标准库的固定 CPython 独立发行包。
- 每个平台/架构锁定一个版本。
- Windows x64 原生工件来自官方 `python` NuGet 包，Windows ARM64 来自官方
  `pythonarm64` NuGet 包。
- macOS/Linux 原生工件来自 Astral `python-build-standalone`。
- 目录包含版本、平台、架构、字节数、SHA-256、原生 Target 和 OSS Target。
- OSS 对象直接复制原生工件字节，不重新压缩或转换。
- 安装包不无条件携带完整 Python。
- 归档条目唯一性按目标文件系统判断：Linux TAR 区分大小写，Windows 与 macOS 拒绝
  大小写冲突，所有目标都拒绝完全相同的重复路径。

具体发行包和版本必须在实现前完成六平台工件、维护状态和 pip/venv 可用性核验。

目录示例：

```ts
type ManagedToolArtifact = {
  id: string
  version: string
  platform: NodeJS.Platform
  architecture: string
  size: number
  sha256: string
  downloads: {
    native: {
      url: string
      redirectHosts: string[]
    }
    oss: {
      url: string
    }
  }
}
```

URL 只存在于 Main/构建目录，不进入 Renderer。两个 Target 共用顶层 `size` 和 `sha256`，
从 schema 上禁止声明不同字节。

### 6.2 安装

```text
读取固定目录
→ 下载到 GoodBuddy-owned 暂存
→ 校验大小和 SHA-256
→ 解压到新版本目录
→ 运行完整环境诊断
→ 发布为当前托管 Python
→ 删除暂存
```

失败保留已验证旧安装。删除只作用于 GoodBuddy-owned Python 目录。

### 6.3 包依赖

首期提供解释器和 pip，不自动扫描或安装任意 `requirements.txt`。第三方包由 SKILL/MCP
安装流程或用户明确命令准备。出现可复现的包冲突后，再评估能力级虚拟环境。

## 7. 自定义环境探测

### 7.1 Node

候选来源：

- GoodBuddy 启动时继承的合并 PATH，其中包含操作系统提供的用户 PATH 和系统 PATH。
- 当前 `VIRTUAL_ENV`、`CONDA_PREFIX`、`NVM_HOME`/`NVM_BIN` 和 `VOLTA_HOME`。
- Windows 用户目录和 ProgramData 下的 Conda/Miniconda/Anaconda base 与 `envs`，
  LocalAppData Python，以及 Program Files/系统盘常见 Node/Python 目录。
- macOS/Linux 的 `/usr/local/bin`、`/usr/bin`、Homebrew、本地用户 bin、Python
  Framework、Conda、pyenv 和 nvm 常见目录。
- `CONDA_ENVS_PATH` 中的有界环境目录。
- 已保存路径。

目录枚举有总量和单目录上限，不递归扫描整块磁盘。每个候选使用分离参数启动检查，确认
普通文件、成功退出、可解析版本和架构，并按真实路径去重。

### 7.2 Python

- Windows 探测 `python.exe`。
- macOS/Linux 优先 `python3`，其次为明确的 Python 3 `python`。
- Conda/venv 候选使用各环境自己的解释器，不依赖环境激活脚本。
- 拒绝未安装的 Windows Store App Execution Alias。
- 诊断 Python 3、版本、架构和解释器绝对路径。

单候选和总探测具有超时、输出上限、取消和进程树清理。

## 8. 完整诊断

### 8.1 Node

- `node --version`
- 加载标准库
- 启动最小子进程
- `npm --version`
- `npx --version`
- npm/npx 实际 Node 来源一致

### 8.2 Python

- Python 3、版本和架构
- 标准库导入
- SSL/证书模块
- `python -m pip --version`
- 在临时目录创建最小 venv

诊断不联网，使用 GoodBuddy-owned 临时目录并清理。

## 9. 环境注入

按[FR-13 / US-C5](./logic-design.md#10-runtime-与-mcp)合成用户环境，保留工具链原有的前置和回退目录，
再把随包 `rg` 的目录放到 PATH 首位。LocalToolEnvironmentService 发布不可变快照，
有效环境变化时更新复用键中的版本号。使用这份环境的本机进程包括：

- OpenCode Server。
- Continue Utility Process。
- DeepSeek Harness Utility Process。
- Pi Host、直连模型命令及原生客户端。
- Main 启动的 stdio MCP。
- Runtime 启动的 stdio MCP。

不注入 Main 全局环境、Renderer、普通终端、SSH 请求、Agent 或远程 Runtime。

设置变化后，有活动请求的 Runtime 保持启动时快照；空闲 Runtime 在下次使用前使用既有
重建入口。已运行 MCP 在正常关闭、重连或显式测试后使用新环境，不增加热切换协议。

## 10. SKILL 与 MCP

SKILL 稳定调用命令名，不接收真实安装路径。

- `resources/skills` 顶层只保留五个带 `SKILL.md` 的独立包：
  `deai-writing`、`longdoc-docx`、`product-evidence`、`product-marketing`、
  `product-presentation`。
- 九种纯 Markdown 产品营销配方位于 `product-marketing/workflows/<route-id>/`，
  使用 `WORKFLOW.md` 与同目录 `templates/`，不参与顶层 Skill 发现。
- `CapabilityService` 仅在状态中没有该 ID 时应用默认值。三个产品营销 Skill 默认
  `enabled: false`；两个通用文档工具和导入 Skill 维持默认启用。显式保存状态不迁移、
  不覆盖。
- 默认停用的 Skill 不进入 Runtime 指令和原生 Skill 包列表；用户启用后沿用现有四个
  Runtime 分配。

stdio MCP：

- 裸 `node`、`npm`、`npx`、`python`、`python3`、`pip` 使用工具 bin。
- `env node`/`env python3` 脚本通过 PATH 使用同一来源。
- 绝对 command 保持原样。
- HTTP/SSE 不受影响。
- 工具环境不自动安装 MCP 第三方依赖。

## 11. Renderer 状态与 IPC

### 11.1 设置分类与能力入口

2026-11-13 起：

- `settingsCategoryList` 中的 `tool-environment` 分类渲染 `ToolEnvironmentSettingsSection`，
  只承载工具下载源、Node.js、Python 和诊断。原 `capabilities` 分类及
  `CapabilitiesAndToolsSettingsSection` 已删除。
- `SkillsSettingsSection` 和 `McpSettingsSection` 由 `ApplicationCenter` 的 `skills`、`mcp`
  Tab 懒加载渲染，继续拥有各自业务状态；MCP 原有内层 `PageTabs` 保持独立。接口与挂载
  规则见[应用中心技术设计](../application-tool-navigation/technical-design.md)。
- Tab 选中值只存在于当前 Renderer 会话，不写入 Shared 设置。
- 页签直接包装层使用 `flex: 0 0 auto`，并由 CSS 回归测试保证在滚动设置布局中不可收缩。

`McpSettingsSection` 的添加与编辑共用 body Portal，遮罩使用 `--z-dialog`。
打开前记录并聚焦触发按钮，再由 `activateModalFocus` 隔离父设置、聚焦名称并在关闭时
恢复原隔离状态与焦点；键盘事件在子层停止传播。遮罩的 `mousedown` 关闭分支阻止默认
焦点转移，避免恢复到触发按钮后又失焦。原生浏览器继续复用
`browser-viewport-occlusion.ts`，无需 MCP 专用隐藏条件。
真实 App 回归位于 `tests/overlay-layering.electron.test.ts`，使用生产 preload、IPC、
配置存储及 `BrowserService`，验证添加、持久化、编辑、父层隔离与原生浏览器恢复。

### 11.2 工具环境状态与 IPC

Renderer 接收：

- 当前选择。
- 当前实际来源、版本、路径。
- 有界候选列表。
- 托管安装状态、版本、占用空间。
- 工具诊断分项结果。
- 安装进度和脱敏错误。
- 受管工具工件下载源选择，以及活动任务实际冻结的来源。

Renderer 只能通过工具环境设置提交经共享 schema 校验的变量与规则文本。下载 URL、摘要、安装目录、shim 内容和命令参数仍由 Main 管理。
所有 IPC 输入使用共享 Zod schema，Main 重新验证路径和解释器。

## 12. 受管工具工件下载

- 设置值为 `native | oss`，默认 `native`。
- 下载操作开始时读取并冻结设置。
- 解析目录中对应 Target；缺失即返回“当前下载源不可用”。
- 原生 Target 按每个上游声明严格 Host/重定向 allowlist。
- OSS Target 只允许 GoodBuddy 固定 OSS Host 和不可变对象前缀。
- 两种来源共用大小和 SHA-256 校验、暂存、取消、发布和清理逻辑。
- 失败不重试另一来源。
- 构建/发布流程先下载原生工件、校验，再把原字节同步到 OSS，并复核公开对象。
- 该设置不传给 pip/npm，不改写其 registry；也不参与模型、应用更新和 Agent 目录选择。

## 13. 权限与远程边界

- 统一执行规则不因工具环境变化而改变。
- 不新增解释器批准流程。
- 不上传 shim、Python、pip 包或自定义路径。
- 不修改 Host PATH。
- 不把本机 SKILL 或 stdio MCP 传给远程 ACP Session。
- 远程 Agent 固定 Node 继续只服务 Agent、模型桥和签名 Runtime。

## 14. 实施顺序

### 阶段 1：契约、迁移、探测和 UI

- Shared schema、设置迁移、IPC。
- 用“能力与工具”分类合并现有 Skills/MCP 入口，增加三个外层水平 Tab（后续已拆分，见 11.1）。
- 增加“工具执行环境”面板及原生/OSS 下载源设置。
- Node/Python 候选探测和完整诊断。
- 设置卡片和状态。

### 阶段 2：托管 Node 与执行链路

- 提取 DSH shim。
- 增加 node/npm/npx。
- 注入本机 Runtime 和 stdio MCP。

### 阶段 3：托管 Python

- 锁定六平台工件。
- 下载、校验、安装、更新、取消、删除。
- 增加 python/python3/pip。

### 阶段 4：真实端到端验收

- Node SKILL 与 MCP。
- Python SKILL 与 MCP。
- 自定义解释器。
- 无模式工具执行、内部无工具调用、重建、取消和退出。
- 六平台打包。

这些阶段是开发顺序，不是可长期发布的残缺功能。合并能力前完成普通用户和专业用户的完整
生产路径。

## 15. 验证

单元测试覆盖设置迁移、探测、版本解析、shim 转义、PATH 顺序、失效路径、下载摘要和暂存
清理，以及原生/OSS 选择冻结、Target 缺失、禁止回退和目标文件系统的归档大小写语义。

Renderer 测试覆盖统一一级分类、三个外层 Tab、默认 Skills、Skills/MCP 定向入口、会话内
状态保留、MCP 内外层 tablist 隔离、键盘切换和窄屏单行滚动。

集成测试覆盖安装包 Electron Node、npm/npx、托管 Python、三个本机 Runtime 和两类 stdio
MCP 的实际进程路径。

项目验证：

```text
npm test
npm run typecheck
npm run lint
npm run build
```

生产资源通过六平台原生 CI 打包验证。若后续改动触及 Agent、远程协议或远程 Runtime，
再按远程架构文档执行共享 Linux x64 Host 验证。
