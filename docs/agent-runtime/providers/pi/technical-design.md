# Pi Runtime 技术设计

实现 [PRD](./prd.md) 的 FR-1 至 FR-12。通用要求以[接入规范](../../README.md)为准；源码位置
基于 2026-11-16 的 `main`。

## 1. 总体结构

```text
Renderer ──IPC──▶ Main
                   ├─ PiRuntime (AgentRuntime)          src/main/agent/pi-runtime.ts
                   ├─ PiHostLauncher                    src/main/agent/pi-host-launcher.ts
                   ├─ ModelBridgeLoopbackProxy (复用)   真实凭据只在 Main
                   └─ KnowledgeMcpGateway (复用)        内置业务 MCP / 自定义 MCP 授权
                          │ utilityProcess.fork + MessagePort
                          ▼
                  Pi 宿主 (UtilityProcess)              src/main/pi-host-bootstrap.ts
                   ├─ Pi 官方 bundle (dist/bundle/index.js, 动态 import)
                   ├─ ModelRuntime: 仅 goodbuddy provider → 回环模型桥
                   ├─ AgentSession × N（按 GoodBuddy 会话）
                   └─ 官方 MCP 注册与原生交互适配（不补问答 / Todo / 子代理工具）
```

选择 SDK 而非 `pi --mode rpc`：SDK 允许宿主替换设置、资源加载、会话存储和工具集合，且
扩展 UI（select/confirm/input）可以直接映射到问答卡片。宿主仍在独立 UtilityProcess 中运行，
保持与 DSH 相同的崩溃隔离和进程树回收边界。

## 2. 宿主进程与协议

- 启动方式沿用 DSH：`utilityProcess.fork(bootstrap, [], { cwd, env, serviceName, stdio:['ignore','ignore','pipe'] })`
  （参考 `src/main/index.ts:476-491`），退出时按已知 PID 回收进程树。
- 进程复用：按 `pi:<modelProfileId>` 通过 `localRuntimeRegistry` 共享一个宿主，宿主内按
  GoodBuddy 会话持有独立 `AgentSession`。工作区随会话传入，Pi 的 `cwd`、工具路径和会话分组
  都按会话设置。资源归属规则沿用[进程复用](../../design/process-reuse.md)。
- 协议：版本化消息，zod 校验，经 UtilityProcess `postMessage` 传输。不使用 ACP，因为 Pi 本身
  不是 ACP Agent，增加一层转换没有收益。

| 方向 | 消息 | 说明 |
| --- | --- | --- |
| Main→宿主 | `start{protocol, version, bundlePath, agentDir, modelBridge, env}` | 握手；宿主返回 `ready{piVersion, ms}` 或 `fatal{code}` |
| Main→宿主 | `session/open{conversationId, workspace, sessionFile?, skills, mcp, instructions, tools, model, thinking}` | 新建或恢复会话，返回 `sessionId`、`sessionFile` |
| Main→宿主 | `session/prompt{requestId, text, files?}` | 一次前台请求 |
| Main→宿主 | `session/abort{requestId}` | 调用 `session.abort()`，等待 idle 后回 `aborted` |
| Main→宿主 | `release{sessionKey}` | 释放会话并 `dispose()`。实现中的消息为 `start`/`prompt`/`abort`/`answer`/`release`/`shutdown`；设计中的 `session/compact`（手动压缩）未实现 |
| Main→宿主 | `question/answer{questionId, value \| skipped}` | 迟到答案按 questionId 丢弃 |
| 宿主→Main | `event{requestId, parentCallId?, …}` | 见第 4 节 |
| 宿主→Main | `question{requestId, questionId, parentCallId?, title, options, kind}` | 映射 `LiveAgentQuestion` |
| 宿主→Main | `prompt/settled{requestId, stopReason, error?}` | 以 `agent_settled` 为准，不以 `agent_end` 结束请求 |

## 3. 隔离与配置

宿主环境与 Pi 设置全部由 GoodBuddy 生成，不读取用户 `~/.pi`：

| 项 | 设置 |
| --- | --- |
| 配置目录 | `PI_CODING_AGENT_DIR=<userData>/runtimes/pi/agent`，`HOME`/`USERPROFILE` 不改 |
| 网络 | `PI_OFFLINE=1`、`PI_SKIP_VERSION_CHECK=1`、`PI_TELEMETRY=0`；禁用模型目录刷新与版本检查 |
| 设置 | `SettingsManager.inMemory({ defaultTools, compaction, retry })`，不写盘 |
| 资源 | `DefaultResourceLoader`：`noExtensions`（不加载发现到的扩展）、`noPromptTemplates`、`noThemes`；`noContextFiles: false`（PRD D-2：加载项目 `AGENTS.md`/`CLAUDE.md`，与 OpenCode 一致；全局上下文目录是隔离的 `agentDir`，不读 `~/.pi`） |
| Skills | `additionalSkillPaths` = 分配给 `pi` 的 `RuntimeSkillPackage.directory`；`skillsOverride` 只保留这些路径，排除项目 `.pi/skills` 与用户目录 |
| 工具 | Windows `read, powershell, edit, write, grep, find, ls`；其他平台以 `bash` 替代 `powershell` |
| 会话存储 | `SessionManager.create(workspace, <userData>/runtimes/pi/sessions)`；GoodBuddy 会话保存 `sessionFile`，恢复时 `SessionManager.open()` |

项目 `.pi/` 下的设置和扩展不加载，因此不涉及 Pi 的 project trust 提示。安全边界仍是统一执行
规则：Pi 工具不逐次审批（`requiresToolApproval = false`），与 DSH 一致。

## 4. 模型与凭据

- 复用 `ModelBridgeLoopbackProxy`（`src/main/agent/native-terminal-client.ts:152-186` 已用于原生终端），
  宿主只拿到回环地址和 `MODEL_BRIDGE_SDK_AUTH_SENTINEL` 占位密钥。转发走 Electron `net.fetch`，
  因而继承系统代理与已有的自定义 header/body 处理。
- Pi 模型注册：写入 `agentDir/models.json` 中唯一的 `goodbuddy` provider，或在宿主内调用
  `modelRuntime.registerProvider('goodbuddy', …)` 避免落盘（实现时优先后者，需补测）。

| GoodBuddy 协议 | Pi `api` |
| --- | --- |
| `openai-chat-completions` | `openai-completions` |
| `openai-responses` | `openai-responses` |
| `anthropic-messages` | `anthropic-messages` |

- 推理（2026-12-12 确认）：GoodBuddy 没有统一推理档位控件（见能力矩阵），推理由模型连接的自定义
  请求体配置。宿主注册模型时 `reasoning: false`、`thinkingLevel: 'off'`，Pi 因此不写任何推理参数，
  自定义请求体中的推理字段原样到达上游（转发器合并时 Pi 字段优先，Pi 不写就不会覆盖）；这与直连
  模型一致，也避免对不支持推理的模型发送 `reasoning_effort` 等字段。Pi 解析推理输出不受该标志限制：
  Chat Completions 的 `reasoning_content`/`reasoning`、Responses 的推理摘要和 Anthropic thinking
  都转为 `thinking_delta`。以后增加统一推理档位时，再改为按选择合同映射 `thinkingLevel`。
- 用量来自 assistant `message_end.message.usage`，按请求归属发出 `RuntimeModelUsageEvent`
  （`runtime: 'pi'`）。

## 5. 事件映射

| Pi 事件 | GoodBuddy `AgentEvent` |
| --- | --- |
| `message_update` / `text_delta` | `text` |
| `message_update` / `thinking_delta` | `reasoning` |
| `tool_execution_start` | `tool{state:'running', callId, name, input}` |
| `tool_execution_update` | `tool{state:'running', input, output}`：Pi 每 100 ms 发送一次输出快照，宿主按调用节流为每 500 ms 至多一次，保留输出末尾 20 000 字符 |
| `tool_execution_end` | `tool{state: isError ? 'failed' : 'completed', input, output}`；丢弃尚未发出的节流更新 |
| `message_end`（assistant） | 用量；`stopReason=error` 记录错误文本 |
| `compaction_start/end` | `context-compression` |
| `auto_retry_start/end` | `status`：“正在进行第 n/m 次重试”，结束时“重试成功”“已停止重试”或“重试 n 次后仍然失败” |
| `agent_settled` | 结束请求：`stop`→`done`，`aborted`→`error{cancelled}`，`error`→`error{failed}` |

渲染层用同一 `callId` 的新事件整体替换工具卡片，所以每个工具事件都带上 `input`，避免完成后
参数从卡片上消失。

工具输出预览沿用现有截断规则；Pi 对超长 MCP 文本已有中间截断并保存临时文件，全文读取能力
首版不声明。

## 6. 能力映射

### 6.1 Skills 与 MCP

- Skills：Pi 的 `SKILL.md` frontmatter 与 GoodBuddy 技能包格式兼容，验证中模型可在系统提示
  中看到技能位置并读取。Skill 预算与命名约束沿用 `capability-service` 的现有检查。
- 自定义 MCP 与内置业务 MCP：在 GoodBuddy 扩展中调用 `pi.registerMcpServer(name, { url, headers, exposure })`，
  不把 Bearer token 写入 `mcp.json`。连接目标是 `KnowledgeMcpGateway` 的回环端点，令牌由
  `grantCustomMcp` / `grantScopedDataCapability` 按请求签发并在结束时撤销（参考 Continue：
  `continue-runtime.ts:451-489`）。`supportsScopedDataTools = true`。
- 暴露方式：分配的服务器使用 `direct`，避免依赖 codemode/tool_search；工具名为
  `mcp__<server>__<tool>`。全局禁用后，下一次 `session/open` 或请求前同步注册列表。
- stdio 自定义 MCP 也由同一网关代理，宿主不直接启动 MCP 子进程，保持 MCP 进程归属在 Main。

### 6.2 问答

仅适配原生流程实际发出的 `select/confirm/input` 交互，不新增 `goodbuddy_ask_user` 工具。
UI 协议存在不等于模型拥有结构化提问能力；普通文字提问继续使用聊天消息。

跳过返回明确的工具结果文本；取消请求时 abort signal 结束等待并发出 `question-resolved`；
迟到答案按 `questionId` 丢弃。

### 6.3 Todo

Pi 默认无 Todo 工具，不注册 `goodbuddy_todo_write`，不增加 checklist source。
官方 Todo 示例和历史探针均不作为产品能力来源。

### 6.4 子代理

Pi 默认无子代理工具，不注册 `goodbuddy_subagent`，不加载官方 subagent 示例。
历史探针的子会话实验只证明 SDK 可扩展，不构成当前接入要求。

## 7. 取消与资源回收

- `session.abort()` 中止模型流和正在运行的工具。Windows PowerShell 工具的命令后代在取消后
  被回收，已在验证中确认（第 3 节测试 `cancel-command`）；Linux Bash 路径需补测。
- 请求取消后会话可继续（已验证）。`session/release` 调用 `dispose()`；宿主空闲且无会话时按
  注册表规则退出。应用退出时 Main 回收宿主进程树。
- 宿主崩溃：进行中的请求以 `failed` 结束，下一次请求重新拉起宿主并按 `sessionFile` 恢复。

## 8. 打包与安装

2026-12-30 起，Pi 可从商店或离线包升级到高于内置的版本，规则与发布步骤见
[商店交付](../../design/runtime-store.md#pi-升级)。更换版本时，`LocalRuntimeRegistry.closeMatching('pi:')` 关闭空闲
宿主，进行中的回答完成后再关闭；对话配置保持有效，下一次请求启动新宿主并按聊天历史重建会话。

2026-12-13 改为归档交付：`build/pi-resources.cjs` 把锁定版本裁剪后打成
`.runtime-resources/marketplace/pi/{pi.tar.zst, runtime-archive.json}`，`extraResources` 复制为
`resources/runtimes/pi/`；`RuntimeInstallManager` 在安装或首次使用时解压到 userData，没有在线下载、zip 离线包
和安装自检。安装状态、卸载和导入导出见
[市场交付文档](../../design/marketplace-delivery.md#归档-runtimepi-与-ds-webdsh)。

2026-12-12 改为随安装包内置（PRD D-1）：构建时由 `build/pi-resources.cjs` 用生产安装代码把锁定版本
装到 `.runtime-resources/marketplace/pi/<version>/`，`extraResources` 复制为 `resources/runtimes/pi/`；
`out/main/pi-host-bootstrap.js` 加入 `asarUnpack`，`bundled-runtimes.ts` 的 `piHost` 在打包后指向
`app.asar.unpacked`。`RuntimeInstallManager({ bundledRuntimesPath })` 优先使用用户安装的锁定版本，
否则使用内置版本；内置版本跳过安装自检，由打包后的启动验证覆盖。细节见
[市场交付文档](../../design/marketplace-delivery.md#首个市场-runtimepi)。下文为 12-11 的按需安装实现。

2026-12-11 实现（PRD D-1：应用市场）：

- 主包只带 `out/main/pi-host-bootstrap.js`（electron-vite 稳定文件名，不依赖 zod）和 Main 侧适配。
- Pi 本身由 `src/main/marketplace/runtime-package-lock.ts` 锁定：`pi-coding-agent`（只保留
  `package.json`、`LICENSE`、`dist/bundle`、`dist/core/export-html`、`dist/modes/interactive`）、
  `jiti`、`photon-node`、`typebox`、`quickjs-wasi`，去掉 sourcemap 与类型声明，安装后 17.13 MiB。
  `quickjs-wasi` 的 `.so` 已确认是 WASM（`\0asm`），macOS UtilityProcess 不受原生库限制影响。
- 安装目录 `<userData>/runtimes/pi/versions/<version>/`，`current.json` 指向当前版本；
  `agent/` 在版本目录之外，卸载时保留。升级 Pi 只需更新锁文件并重跑
  `scripts/validate-pi-runtime.mjs`。
- 不使用签名目录：完整性来自随主包发布的锁定 sha512，下载源只是传输通道，因此无需新增
  发布私钥流程或在线目录。

实现与原设计的差异：会话为内存 `SessionManager`，按 GoodBuddy 对话历史重建，不保存 Pi 会话
文件；MCP 按请求在宿主内 `registerMcpServer`，令牌不落盘；模型用 `registerProvider` 注册，
不写 `models.json`；`trustedInstructions` 随提示发送（`consumesTrustedInstructions = false`），
不进入 Pi 的系统提示。

### 8.1 会话与 GoodBuddy 历史的一致性（2026-12-12）

会话分支、编辑重发、重新生成、重命名、导出和删除都是 GoodBuddy 平台功能，不调用 Runtime：
分支和编辑重发生成新的对话 ID，Pi 对新 ID 没有会话，首轮带完整历史；重试只追加新一轮；
删除对话会调用 `releaseConversation`。标题取首条消息前 24 字，不调用模型。

唯一会让内存会话过期的情况是同一对话中切换 Runtime：Pi 实例按模型连接复用，有会话时不会
空闲关闭，切回 Pi 时原会话缺少期间由其他 Runtime 回答的轮次。`PiRuntime` 因此记录每个会话
见过的 GoodBuddy 消息 ID（历史 ID 加上一轮的 `currentUserMessageId`/`currentAssistantMessageId`）：

- 请求的 `historyMessageIds` 只含已见 ID，且包含上次发送的全部历史 ID：继续原会话，不重发历史。
- 否则先向宿主发送 `release`（与随后的 `prompt` 同一端口、按序处理），再以完整历史新建会话。
- 请求没有消息 ID（例如内部调用）时保持原会话。
- Main 未继续会话时总是先发 `release`，覆盖“流未结算即退出、Main 已丢记录但宿主仍有会话”的情况，
  避免历史被重发一遍。

取消的一轮保留在 Pi 会话中；下一轮在提示前加与 OpenCode 相同的中断说明，只加一次。

OpenCode 和 DeepSeek Harness 同样按对话 ID 保留会话、只在新建会话时带历史，切换 Runtime 后
存在同类问题，尚未修复（见能力矩阵）。

以下为 2026-11-16 的原随包方案，保留作历史参考：

- 运行资源：`@earendil-works/pi-coding-agent/dist/bundle`、`dist/core/export-html`、
  `dist/modes/interactive`（主题与资源）、`package.json`，外加 `jiti`、`@silvia-odwyer/photon-node`。
  去除 sourcemap 与类型声明后 14.56 MiB。
- 这些文件以原样放入 `app.asar.unpacked`（bundle 内有 Worker 与动态 import，不能从 asar 读取，
  也不交给 electron-vite 重新打包）。由 `build/runtime-hooks.cjs` 的准备步骤复制，
  `build/verify-desktop-runtimes.cjs` 校验文件存在与版本。
- 宿主 bootstrap 由 electron-vite 构建为稳定文件名（同 DSH，`electron.vite.config.ts:62-74`）。
- **PRD D-1 已选择应用市场（2026-12-03）**：上述随包方式不再采用。同一组文件作为
  `.gbruntime` 资源包，安装到 `<userData>/runtimes/pi/<version>/`，宿主 bootstrap 与适配代码
  仍随主包构建；入口路径由已安装 Runtime 注册表提供。见
  [首个市场 Runtime：Pi](../../design/marketplace-delivery.md#首个市场-runtimepi)。
- 与 DSH 的 `pi-ai`：官方 bundle 内已包含 Pi 自身依赖，不与 DSH 共享，体积数据已按此计算。

### 8.2 在终端中打开（2026-12-13）

- 入口：`NativeTerminalClient`（`src/main/agent/native-terminal-client.ts`）的 `pi` 分支，经
  `NativeClientCoordinator` 只接受本地执行空间；渲染端对 Pi 显示“在终端中打开”。
- 启动：通过安装管理器取得 Pi 租约（用户安装优先，否则随包副本），运行同目录下的
  `dist/bundle/cli.js`。Pi 的 TUI 在 Electron 的 Node 下不可靠，与 Continue 一样要求本地工具环境的
  标准 Node，并检查版本 ≥ 22.19。租约在子进程确认退出后才释放，避免运行中的版本被卸载或清理。
- 模型：沿用 OpenCode/Continue 终端的 `ModelBridgeLoopbackProxy` 与 `AgentModelGateway`。CLI
  不能像聊天宿主那样由代码传入设置，因此在临时目录写 `models.json`：`baseUrl` 指向带路由令牌的回环
  地址（Anthropic 为 origin，OpenAI 类为 `/v1`），`apiKey` 为桥接占位值，真实密钥只在 Main。
- 隔离：临时 `PI_CODING_AGENT_DIR` 写入 `models.json`、`mcp.json`、`settings.json`；参数
  `--offline --no-extensions -e builtin:mcp --no-skills --skill <分配的 Skills> --no-prompt-templates
  --no-themes --no-approve --thinking off`。不读取 `~/.pi`、`~/.agents` 与项目 `.pi`，项目
  `AGENTS.md` 仍加载（与聊天宿主一致）。原生工具集与聊天共用 `PI_NATIVE_TOOLS`。
- MCP：网关令牌不写文件，`mcp.json` 中以 `${GOODBUDDY_PI_MCP_<i>_<j>}` 引用，值放进子进程环境；
  `exposure: 'direct'`、`autoEnableCodemode: false`，与聊天路径一致。
- 会话：原生会话保存在 `<rootDirectory>/pi/<uuid>/sessions`，独立于 GoodBuddy 聊天历史，不接续当前聊天。

## 9. 注册改动清单

| 范围 | 位置 |
| --- | --- |
| Provider 与选择 | `src/shared/runtime-selection-contracts.ts`（providers、schema、`allowedRuntimeProviders`、兼容判断、`configuredGlobalModel`）；`src/main/agent/runtime-selection.ts` |
| 设置 | `src/shared/contracts.ts`（`runtimeProviderSchema`、`piModelSource`、状态/检测类型）；`src/main/runtime-settings-store.ts` 新版本与迁移 |
| 能力分配 | `src/shared/capability-contracts.ts`（`runtimeTargetSchema`，`capabilityAssignmentsSchema.max(4)` 调整为 5）；`src/shared/builtin-mcp-servers.ts`；`src/main/capabilities/capability-service.ts` |
| 工厂与上下文 | `src/main/agent/create-runtime.ts`；`src/main/index.ts`（启动器、能力上下文）；`src/main/ipc.ts`（`isAgentRuntime`、用量/图像判断） |
| 资源 | `src/main/agent/bundled-runtimes.ts`、`runtime-discovery.ts`、`package.json` build 配置 |
| Renderer | `SettingsPanel.tsx`、`McpSettingsSection.tsx`、`SkillsSettingsSection.tsx`、`ProjectRuntimeSelector.tsx`、`RuntimeModelPicker.tsx`、`ActivityPanel.tsx` 用量标签、`App.tsx` 原生入口（首版隐藏） |
| i18n | `app.ts`、`integrations.ts`、`settingsSections.ts`、`settings.ts`、`activity.ts`（中英文） |
| 远程 | 不改：`remote-runtime-launch-contracts.ts` 等保持 opencode/continue |

## 10. 实施顺序与验收

1. 资源准备与宿主：bootstrap、协议、启动器、打包与 `verify-desktop-runtimes`；单元测试参照
   `deepseek-harness-utility-launcher.test.ts`。
2. 注册与设置：provider、迁移、能力分配上限、Renderer 选择器与 i18n；更新
   `ProjectRuntimeSelector.test.tsx` 等断言 provider 列表的测试。
3. `PiRuntime`：会话、事件、取消、恢复、用量；集成测试使用确定性模型（参照
   [validate-pi](../../../../../scripts/validate-pi-main.mjs) 的脚本模型）。
4. 能力：Skills、官方 MCP 经网关、原生 UI 交互；不补 Todo、子代理或模型提问工具。
5. 产品验收：真实 UI 提交、三种模型协议、全局能力变更同步、取消/重启、Linux 本地路径，
   以及同条件安装包体积与内存对比；结果写入[验证进度](./progress.md)和能力矩阵。
