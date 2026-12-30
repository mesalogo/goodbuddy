# Pi Runtime 验证进度

## 2026-12-30：从 ShareServer 商店升级到 1.12.0

规则见[商店交付](../../design/runtime-store.md#pi-升级)。Windows x64，内置 1.7.0，商店 1.12.0。

- **1.12.0 兼容性：** 上游探针 15/15，产品路径 18/18；真实模型 `gpt-6.3-astra` 4/4（5 次请求）。外部依赖与 1.7.0
  锁定的相同，不需要修改宿主。
- **端到端：** 独立数据目录的开发构建，连接局域网内的测试 ShareServer（匿名注册），模型为本地脚本。
  - 安装、更新到 1.12.0、下载中取消后从断点续传、恢复 1.7.0、再次更新均成功；完成后没有残留下载文件和旧版本目录。
  - 回答进行中恢复和更新各一次：回答都正常完成，下一条消息使用新版本，请求中包含此前的对话。
  - 回答进行中卸载被拒绝并说明原因；空闲时卸载成功，重新安装后原对话可以继续。
- **线上商店：** 1.12.0 已发布到局域网内的正式 ShareServer。全新数据目录只填写服务器地址、不注册设备，安装 1.12.0 并完成一次
  对话成功（脚本模型）。
- **修复：更换版本后对话无法继续。** 用过 Pi 的对话在更换版本后，下一条消息报“Runtime 配置已退役，请重新选择”。原因是
  关闭空闲宿主时把配置永久退役，而对话仍持有该配置。现在只关闭进程，配置保持有效。
- **修复：用过 Pi 后无法卸载。** 宿主为保留会话会一直运行，界面据此禁用卸载，并提示等对话结束。现在由主进程先关闭空闲宿主，
  只有回答进行中或终端打开时才拒绝。
- **未验证：** 打包后的应用、macOS 和 Linux、系统代理，以及真实模型下的界面升级流程。

## 2026-12-20：长会话回复被截到 128 tokens

- **现象**：会话“各种runtime集成”从 OpenCode 切到 Pi（`claude-opus-5-5`，Anthropic）后，
  历史重建进 Pi 约 15.3 万 tokens。之后每次模型调用的输出都停在 128 tokens：工具参数被截断
  （“response hit the output token limit”），“continue”“?”两轮直接空回复（`model_usage_calls` 中
  `output_tokens` 连续为 128）。
- **原因**：模型连接没有配置上下文窗口时，Pi 被告知固定的 128k 窗口。Pi 按
  `窗口 − 输入 − max(4096, 15% 输入)` 限制每次请求的 `max_tokens`，输入超过窗口后降到下限 128。
  当前所有模型连接都没有配置窗口，任何 Pi 会话超过约 10 万 tokens 都会出现。
- **修复**：未配置窗口时沿用 GoodBuddy 的规则，以压缩阈值（默认 200k）为上限，给 Pi 的窗口为
  `阈值 + 最大输出 + 12000`。Pi 恰在阈值处原生压缩，在此之前输出不再被截。已配置窗口的连接不变；
  压缩标记只在连接配置了窗口时上报窗口大小。
- **真实模型复测**（`claude-sonnet-5-5`，Anthropic，1 次调用）：约 54 万字符历史重建进新 Pi 会话
  （实际输入 185,440 tokens），请求 `max_tokens = 32000`，回复完整输出 1 到 150 与 `END-LONG`
  （307 tokens）。确定性端到端 17 项全部通过。
- **截断后仍显示“完成”（同日第二处修复）**：截断的回复会结束 Pi 的循环，但不会写进
  `session.messages`，Host 因此把它当作正常结束，空回复也显示“任务执行完成”。现在 Host 记录本次请求
  最后一个 `message_end` 的结束原因，遇到 `length` 时按失败结算，并提示“模型输出达到 max_tokens 上限，
  回复被截断”，已输出的部分保留，与直连模型一致。
  - 全库核对：截至此时 Pi 只运行过 4 个请求，全部在上述会话，所有空回复都来自这两个问题；
    其余 400 多条空助手消息来自其他 Runtime 的报错或取消。
  - 复测：确定性端到端新增“输出达到上限”场景，18 项全部通过；真实模型（`claude-sonnet-5-5`，
    最大输出设为 16，1 次调用）保留部分输出并报告截断。

## 2026-12-15：Runtime 设置移到应用中心，新增 Pi 设置

- **系统设置不再有 Agent Runtime 分类。** 默认 Runtime 和各 Runtime 的设置移到“管理应用 → Runtime”：
  页签顶部选择默认 Runtime（立即保存）；五个 Runtime 都有卡片和设置按钮，点开进入应用中心详情页，左侧
  “Runtime”分组列出全部 Runtime。输入框 Runtime 选择器底部改为“Runtime 设置…”，直接打开当前 Runtime 的页面。
  托盘“设置”默认打开“外观”。
- **Pi 设置页：** 显示安装状态与版本，可固定一个兼容的 GoodBuddy 连接（Chat Completions / Responses /
  Anthropic Messages，图像生成连接不可选），说明“在终端中打开”的 Node 要求和不支持的能力。
- **`piModelSource` 持久化：** 新增可选字段，旧版本读取时会丢弃（等同跟随默认），无需升级设置版本。
  只接受 `default` 或 `profile`；引用的连接被删除或改成不兼容协议时回到跟随默认。
- **保存不再互相覆盖：** 新 IPC `settings:agent-runtimes:update` 只写 Runtime 字段；系统设置的
  `settings:runtime:update` 中 Runtime 字段改为可选，省略时保留已存值，模型连接页不再发送。连接被删除或改协议时，
  Main 在保存时修复引用它的 Runtime 来源（此前在渲染进程中预先改写）。
- **发现并修复：** Pi 安装状态读取失败时，Runtime 页签原先一直显示“加载中”且没有进入设置的入口，并留下未处理的
  Promise 异常；现在显示错误并保留设置按钮。详情页列表底部的 Runtime 项选中时会滚动到可见位置。
- **测试：** 单元测试 543 个文件、6,413 项全部通过；集成测试 921 项通过，1 项失败（`build-release`，由工作区中
  他人未提交的 cua-driver 构建改动引起，与本次无关）。新增 `AgentRuntimeSettings.test.tsx`（8 项）和
  Runtime 设置存储测试（4 项）；原 SettingsPanel 中只针对 Runtime 页的 16 项测试随功能移出并由新测试覆盖。
  真实 Electron（生产 IPC）中打开 Runtime 页签、Pi 与 OpenCode 详情页，浅色/深色截图核对，无横向溢出。
- **未验证：** 打包后的应用中操作；真实模型下用新入口“保存并测试”。
- **补充（同日）：** 左下角“应用”菜单的“管理应用”右侧新增齿轮按钮，直接打开应用设置页（默认选中第一个应用，
  左侧含全部应用、连接器和 Runtime）；“管理应用”仍打开卡片列表。卡片列表弹窗由 1040px 收窄为 880px（两列卡片），
  设置详情页宽度不变。渲染进程测试 2,231 项通过；相关 Electron 测试 12 项通过，并在浅色、深色下截图核对菜单行与弹窗。
- **补充（同日）：** Runtime 页签中 OpenCode、Continue、DeepSeek Harness 卡片显示当前使用的版本与来源（内置 / 自定义
  程序 / 系统中已安装），读取不到时显示“尚未就绪”或“版本未知”；Pi 卡片原本已显示版本，直连模型不显示版本。
- **补充（同日）：** Runtime 页签分为“内置 / 已安装 / 可安装”三组。是否“已安装”按是否有已安装副本判断（随安装包或
  用户安装），首次安装过程中仍留在“可安装”，更新中留在“已安装”；空分组不显示；安装状态读取失败时归入“可选 Runtime
  （安装状态未知）”。渲染进程测试 2,257 项通过。

## 2026-12-14：Runtime 官方图标

- 底部 Runtime 按钮的单字母徽标与 ✨ 改为各 Runtime 的官方图标（OpenCode、Continue、DeepSeek Harness、
  Pi，路径数据随应用打包，不联网获取）；直连模型使用 GoodBuddy 的 G 标志，由应用图标裁出、去除底板，
  浅色/深色主题各一份（64px PNG，显示 16px）。直连模型的提示与无障碍名称现在也包含“直连模型”。
- 测试：图标组件、Composer、App 共 383 项通过（App 选择器断言更新为含“直连模型”的名称和 G 标志）；
  类型检查、lint 通过。以 16px 实际尺寸在浅色、深色背景下截图核对。未在打包后的应用中查看。

## 2026-12-13：在终端中打开

实现见[技术设计 8.2](./technical-design.md#82-在终端中打开2026-12-13)。Windows x64，标准 Node 22.22.0（本地工具环境）。

- **端到端测试**（`native-terminal-client-pi.e2e.test.ts`，需 `GOODBUDDY_NATIVE_NODE`，本地确定性模型）：
  通过。覆盖 print 模式下 PowerShell 写文件与 MCP 调用；请求经回环桥由 Main 补真实密钥，Pi 侧配置文件
  不含模型密钥或 MCP 令牌；只出现分配的 Skill，项目 `.agents` Skill 不可见；再在真实 PTY 中启动 TUI，
  显示模型名，输入问题后显示回复。
- **真实模型**（`gpt-6-astra` / Responses，`validate-pi-runtime.mjs --live`，阶段 `live-terminal`）：
  以与终端相同的启动参数运行 CLI，执行 Shell 工具并调用 MCP，回复 `PI-TERM-SHELL` 与 `MCP-ECHO:green`；
  3 次真实请求，均成功；用户设置文件未变。
- 相关单元/集成测试 21 项通过（1 项为需要单独环境变量的 DSH PTY 测试，跳过）；类型检查、lint 通过。
- 未验证：打包后的 GoodBuddy.exe 中通过界面点击启动；macOS/Linux；关闭终端页签后的桥与进程回收只由
  现有共享路径覆盖，未对 Pi 单独复测。

## 2026-12-12：能力默认分配与 Runtime 简写

- **已有用户的能力分配**：新安装默认已包含 Pi，但 Pi 出现前保存的 `capabilities.json` 不含 Pi。设置版本
  6 → 7 时一次性补齐：所有内置 MCP 加入 Pi（启用与否不变）；Skills 和自定义 MCP 仅在原本同时分配给
  OpenCode 和 Continue（即未收窄）时加入 Pi，只给部分 Runtime 的保持不变。只执行一次，之后手动取消 Pi
  会保留。旧版 GoodBuddy 读取 v7 会提示升级（新分配本身含 `pi`，旧版无论如何都无法解析）。
- **输入框 Runtime 简写**：底部按钮自 11-24 起只显示模型名。现在 Agent Runtime 在图标位置显示单字母
  O/C/D/P（OpenCode/Continue/DeepSeek Harness/Pi），直连模型保留 ✨；完整名称在提示与无障碍名称中。
- 测试：能力服务新增 v6 → v7 迁移测试（85 项通过）；App 选择器测试断言徽标与名称（381 项通过）；
  Electron 布局测试通过。

## 2026-12-12：随安装包内置

**范围**：产品实现，Windows x64；按用户决定（PRD D-1 更新）Pi 随安装包提供。

改动：`build/pi-resources.cjs`（构建时用生产安装代码准备锁定版本，加入 `beforePack`）；
`extraResources` → `resources/runtimes/pi/`；Pi 宿主 bootstrap 加入 `asarUnpack` 并经
`bundled-runtimes.ts` 的 `piHost` 解析；`RuntimeInstallManager` 新增 `bundledRuntimesPath`，清单项
新增 `source`、`bundledVersion`；应用中心显示“随 GoodBuddy 安装”，内置版本不显示安装/卸载，
移除手动安装时提示回退到内置；`build-release.cjs` 新增内置 Pi 校验；用户文档改为内置说明。

| 验证 | 结果 |
| --- | --- |
| `node build/pi-resources.cjs` | 首次 8.4 秒（npm 缓存 + 校验 + 安装），输出 17.13 MiB、892 个文件；源文件未变时 0.06 秒复用 |
| `electron-builder --win dir --x64`（完整 `beforePack`） | `resources/runtimes/pi/1.7.0/` 17.13 MiB、无 `ready.json`；`app.asar.unpacked/out/main/pi-host-bootstrap.js` 及其 chunk 存在；`build-release.cjs` 的 `verifyUnpackedOutput` 通过 |
| 打包产物中的宿主 + 内置 Pi（`GB_PI_HOST_PATH`/`GB_PI_BUNDLED_PATH`），全新用户目录、无安装、无网络 | 确定性模型通过；真实 `gpt-6-astra` 文本与运行中输出通过（3 次请求） |
| 开发目录的内置副本（`bundled-copy`） | 通过，`source: bundled` |
| 单元测试 | 安装管理新增 2 项（内置回退、用户安装优先、移除后回退、版本不符忽略）；应用中心新增内置状态 1 项；`bundled-runtimes`、`build-release`（`beforePack` 复用已准备的 Pi）更新 |
| `vitest --project unit --project integration` | 7329 通过、3 失败、95 跳过。失败的 `App.test.tsx`“adds a new external binding…”（找不到“新建知识库”按钮）和 `opencode-dynamic-tools-runtime.test.ts` 2 项，在 stash 全部改动后的 HEAD 上同样失败，与本次无关；当日早些时候全量运行时它们通过，疑与时间或网络有关，未处理 |

未验证：未运行打包后的 GoodBuddy.exe 界面本身（验证使用打包产物中的宿主与资源文件）；NSIS
安装包实际增量未构建测量，沿用 7z 估算约 3.5 MiB；macOS 签名对 `resources/runtimes/pi` 的影响未验证。

## 2026-12-12：原生事件补齐与会话一致性

**范围**：产品实现，Windows x64 本地项目，Pi 1.7.0。

改动：

- **推理**：核对 Pi 1.7.0 bundle 后不改请求侧。模型以 `reasoning: false` 注册时 Pi 不写推理参数，
  模型连接自定义 body 中的推理字段原样到达上游；推理输出解析不受该标志限制。GoodBuddy 没有统一
  推理档位控件，此前“用户选择的推理档位对 Pi 不生效”的判断不成立。
- **工具运行中输出**：映射 `tool_execution_update`，每个调用每 500 ms 至多一次，保留末尾 20 000 字符；
  完成时丢弃未发出的节流更新。
- **修复**：完成/失败事件此前不带 `input`，渲染层整体替换工具卡片后参数会消失；现在每个工具事件都带。
- **重试结束**：映射 `auto_retry_end`（成功、停止、最终失败）。
- **项目上下文文件**：确定加载（PRD D-2），与 OpenCode 一致。
- **会话一致性**：分支、编辑重发、重试、重命名、导出、删除均为平台功能，对 Pi 可用（分支与编辑
  生成新对话 ID）。同一对话切换 Runtime 再切回 Pi 时，原内存会话会缺少期间的轮次；现按
  `historyMessageIds` 检测并以完整历史重建。Main 未继续会话时先向宿主发送 `release`，修复
  “流未结算退出后宿主保留旧会话、历史再被重发一遍”的问题。取消后的下一轮带中断说明。

| 验证 | 结果 |
| --- | --- |
| `validate-pi-runtime.mjs --mirror`（确定性模型） | **16/16 通过**。新增：`reasoning-output`（`reasoning_content` → 推理事件）、`tool-running-output`（2.4 秒命令收到 5 次运行中输出，首条 `LINE-1`，运行中与完成事件均带参数）、`auto-retry-status`（503 后“第 1/2 次重试”“第 1 次重试成功”）、`same-history-continues-session`（历史未变时不重发，`COUNT=1`）、`turns-from-another-runtime-rebuild-session`（另一 Runtime 回答的轮次可见）；`cancel-command` 下一轮带中断说明、再下一轮不带 |
| `--mirror --live --max-calls=6`（`gpt-6-astra` / Responses） | **3/3 通过**，5 次真实模型请求，用户设置未变 |
| 涉及 Pi/市场的单元与集成测试（14 个文件） | 874 通过，7 跳过 |
| 类型检查、ESLint | 通过 |

未验证：真实模型下的推理输出显示（只有确定性夹具）；在真实界面中切换 Runtime 的完整链路。
OpenCode 与 DeepSeek Harness 的同类切换问题未修复，记录在能力矩阵。

### 真实模型复测（同日）

`validate-pi-runtime.mjs --live` 的真实阶段扩展为：文本、运行中输出（约 3 秒的命令）、MCP、推理、
切换 Runtime 后重建（检查实际发给模型的请求含另一 Runtime 的轮次）、取消后中断说明（检查实际
请求含说明）。新增 `GB_PI_PROFILE`（选模型连接）、`GB_PI_ONLY`（只跑部分阶段）、
`GB_PI_REQUEST_BODY`（仅本次运行的自定义请求体，不写设置）；失败时附上游最后一次响应的状态和开头。

| 协议 / 连接 | 结果 |
| --- | --- |
| Responses / `gpt-6-astra` | **6/6 通过**：运行中输出 5 次、MCP、切换后两个口令都答对、取消后下一轮请求含中断说明。不配推理参数时无推理输出（上游也没有） |
| Responses / `gpt-6-astra`，自定义 body `reasoning: {effort: low, summary: auto}` | 上游返回推理摘要，GoodBuddy 收到推理事件（`**Working toward 391**`）；带推理的工具多轮正常。**推理参数经自定义 body 生效、推理输出可显示，已用真实模型确认** |
| Chat Completions / `deepseek-flash` | 文本、运行中输出、MCP、切换重建、取消说明 **5/5 通过**；上游响应本身没有推理字段（该连接默认不思考），不是 Pi 丢弃 |
| Anthropic Messages / `claude-sonnet-5-5`，自定义 body `thinking` | 文本、运行中输出、MCP、切换重建、取消说明 **5/5 通过**（此前 Anthropic 只有单元测试）。请求确认带上 `thinking`（enabled 与 adaptive 各一次），但该网关响应中没有 thinking 块；`deepseek-v4.1-flash` 的 Anthropic 兼容网关同样不返回。Anthropic 推理显示仍未能用真实模型确认 |

不可用的连接（与 Pi 无关）：`qwen3.5-27b` 402 无可用套餐；`aisfk` 401 无效密钥；`cc2d-opus` 503 无可用账号；
`lumos7-claude-opus-5-5` 502 账号凭据失效；`fable5.1` 连接被关闭；`yj-qwen3.6` 局域网服务 TCP 可连但
HTTP 无响应（curl 直连也超时）。本节合计约 60 次真实请求尝试，其中约 20 次因上述连接问题失败。

## 2026-12-11：产品接入验收

**范围**：产品实现，Windows x64 本地项目。Pi 作为应用市场的第一个 Runtime 接入，Continue 不变。

实现：

- 安装层 `src/main/marketplace/`：`runtime-package-lock.ts` 锁定 5 个 npm tarball（版本 + sha512 +
  大小）；`RuntimeInstallManager` 用 Electron `net.fetch` 下载（npm 官方源或 npmmirror，跟随
  “更新来源”），校验完整性、解包到暂存目录、启动自检（加载 bundle 并注册模型，不调用模型）后
  原子发布；租约阻止卸载正在使用的版本；离线 `.gbruntime` 包为固定 tarball 的 zip。
- Electron `net.fetch` 不支持 `redirect: 'manual'`（报 `Redirect was cancelled`），市场下载改为
  跟随重定向后检查最终主机（npmmirror 会跳到 `cdn.npmmirror.com`）。
- 宿主 `src/main/pi-host-bootstrap.ts` + `agent/pi-runtime.ts`：每个模型连接一个 UtilityProcess，
  每个对话一个内存 `AgentSession`；会话释放或宿主重启后按 GoodBuddy 对话历史重建，不保存 Pi
  会话文件。模型经 `pi-model-forwarder.ts` 回环转发，宿主只持有随机回环凭据。
- MCP：GoodBuddy 网关端点按请求以 `direct` 暴露方式注册到 Pi 官方 MCP 扩展，令牌随请求撤销；
  不读取任何 `mcp.json`。
- 注册：provider `pi`（只用 GoodBuddy 连接，无自有配置、无远程），能力分配上限 4→5，新安装的
  Skills/内置 MCP 默认分配包含 Pi；既有用户的已保存分配不自动改写。
- UI：应用中心新增 “Runtime” 分类；Runtime 选择器在 Pi 未安装或需更新时标注状态，选择后运行
  会提示到应用中心安装。

| 验证 | 结果 |
| --- | --- |
| `node scripts/validate-pi-runtime.mjs --mirror`（真实 Electron、真实安装、确定性模型） | **11/11 通过**：npmmirror 安装约 7 秒、安装后 17.13 MiB；文本与用量、多轮、释放后按历史重建、PowerShell、Skill、自定义 MCP、上游 400 后继续、取消回收命令子进程且后续可继续、宿主运行时卸载被阻止、导出离线包后离线导入并运行 |
| 同上，默认 GitHub（npm 官方源） | 安装通过（本机网络约 230 秒）；当时历史重建一项为夹具问题，修正夹具后以 mirror 复跑通过 |
| `--mirror --live --max-calls=8`（`gpt-6-astra` / Responses） | **3/3 通过**：文本、PowerShell 工具、MCP 工具；**5 次真实模型请求** |
| 单元测试 | 安装管理（8）、转发器（2）、选择合同与 Main 选择、`createAgentRuntime`、应用中心 Runtime 分类 |

2026-12-12 以最终代码复验（重新 `electron-vite build` 后运行）：

| 验证 | 结果 |
| --- | --- |
| `npm run typecheck`、源码与脚本 ESLint | 通过 |
| `vitest --project unit --project integration` | **603 个文件、7328 项通过**，95 项跳过，0 失败 |
| `vitest --project electron` | 首轮 44 通过、1 失败：默认 Runtime 选择器布局断言仍按 4 个选项，Pi 加入后为 5 个（按设计未安装也列出）；更新断言后该文件 5/5 通过 |
| `validate-pi-runtime.mjs`（npm 官方源） | **11/11 通过**；安装 187 秒。`curl` 直测同一 tarball 约 58 KB/s，耗时来自本机到 npmjs 的网络，不是安装实现；导出离线包会重新下载，同样受此影响 |
| `validate-pi-runtime.mjs --mirror` | **11/11 通过**；安装 1.9 秒，导出后离线导入 2.2 秒 |
| `--mirror --live --max-calls=6`（`gpt-6-astra` / Responses） | **3/3 通过**：文本、PowerShell、MCP；**5 次真实模型请求**，用户设置未变 |

`cancel-command` 场景约 12 秒，是测试有意等待子进程原定的 9 秒写文件时点，用于确认取消后没有迟到写入，不是取消延迟。

未验证：Anthropic Messages 与 Chat Completions 的真实模型（只有确定性/单元测试）、macOS 和
Linux（Bash 工具与取消回收）、多个会话并发、代理环境下载、原生 UI 交互（select/confirm/input）
的真实触发。Pi 自身的自动压缩保持上游默认（按上下文窗口触发并映射为压缩标记），不提供手动压缩。

## 2026-12-02：Pi 1.7.0 原生范围复测

**范围**：上游探针，不是产品接入验收。只加载 Pi 自带工具和官方 MCP 扩展
（`createMcpExtension()`，需宿主显式装配），不注册探针的 Ask/Todo/Subagent 工具。
产品代码未修改。

| 项 | 值 |
| --- | --- |
| Pi | `@earendil-works/pi-coding-agent@1.7.0`（npm latest），官方 `dist/bundle`，已拆分为 chunks |
| 宿主 | 同 2026-11-16，Electron UtilityProcess，Windows x64 |
| 运行资源 | 精简候选 **17.13 MiB**（1.5.2 为 14.56 MiB）；1.6+ 的 bundle 将 `typebox`、`quickjs-wasi` 留作外部依赖，探针已一并复制 |
| 压缩后 | 7z LZMA（主包 NSIS 使用 `compression: maximum`）：Pi **3.49 MiB**，Continue 现有 4 个文件 **2.39 MiB**；gzip 分别为 4.79 / 3.77 MiB。为资源单独压缩的估算，不是整包构建结果 |
| 命令 | `node scripts/validate-pi.mjs --native`；`node scripts/validate-pi.mjs --native --live --max-calls=12` |

1.7.0 变化：上游移除了安装遥测与 `PI_TELEMETRY`；bundle 内含 `pi-ai 1.7.0`，与 DSH 当前
锁定的 `pi-ai 1.5.0` 不共享，体积不能按复用计算。

### 确定性模型（外部请求 0 次）

15 项通过，19 次本地模拟请求：宿主启动（约 0.2–0.24 秒，RSS 约 90 MiB）、流式文本、多轮、
PowerShell、文件读写、Skill、HTTP MCP、原生工具面、上游 HTTP 400 与恢复、在途命令取消、
取消后继续、**手动 compact 后仍能回忆早先信息**、宿主重启恢复。

原生工具面为 `read,powershell,edit,write,grep,find,ls`，加 MCP 工具；没有 Todo、子代理或提问工具。

compact 首次失败为 `Nothing to compact (session too small)`，原因是上游默认保留最近
20000 tokens；探针把 `keepRecentTokens` 调到 20 后通过。产品接入需按 D-3 定义压缩参数。

取消测试累计运行 13 次，出现 1 次失败，当时未保留错误文本。复核发现探针可能在 PID 文件
写完前读取到空值，已改为等待完整 PID；修改后又跑 3 次全部通过。该次失败不能确认是否为
Pi 问题，记为未解释的偶发失败。

### 真实模型（GoodBuddy 默认 `gpt-6-astra` / OpenAI Responses）

7 项全部通过，**9 次真实上游请求，均为 HTTP 200**：文本、PowerShell、Skill、MCP、
多轮回忆，以及原生提问行为。要求模型向用户提问时，Pi 用普通文本提出问题，
未产生结构化交互请求（0 次），与“无默认提问工具”的结论一致。

任务目录已删除，用户 GoodBuddy 设置文件未变化。

## 2026-11-21：接入范围修正

用户确认以 Pi 原生能力为边界，不为对齐其他 Runtime 补扩展。以下历史测试中的
`goodbuddy_ask_user`、`goodbuddy_todo_write`、`goodbuddy_subagent` 是探针自建工具，
其通过结果不代表 Pi 默认支持，也不纳入产品实现。脚本保留用于复现历史实验。
官方提供的相关扩展示例不默认加载；原生 UI 交互协议与模型提问工具分开声明。
OMP 对标仅评估公开扩展接口的可能性，未决定启用扩展或修改 Pi 核心。
本次只修正文档范围，未重新执行历史模型测试。

## 2026-11-16：SDK 宿主可行性验证

**范围**：上游探针，不是产品接入验收。没有修改产品代码，没有接入 Runtime 选择器。

| 项 | 值 |
| --- | --- |
| 平台 | Windows x64 |
| Pi | `@earendil-works/pi-coding-agent@1.5.2`（npm latest），官方 `dist/bundle` |
| 宿主 | Electron `44.5.1` UtilityProcess（内置 Node `24.21.0`） |
| 运行资源 | 精简候选 14.56 MiB（bundle、主题与导出资源、`jiti`、`photon-node`；无 sourcemap/类型） |
| 脚本 | [validate-pi.mjs](../../../../../scripts/validate-pi.mjs)、[main](../../../../../scripts/validate-pi-main.mjs)、[host](../../../../../scripts/validate-pi-host.mjs) |

宿主按[技术设计](./technical-design.md)的隔离方式运行：独立 `PI_CODING_AGENT_DIR`，
`PI_OFFLINE=1`、`PI_SKIP_VERSION_CHECK=1`、`PI_TELEMETRY=0`，内存设置，`noExtensions`，
Skills 只来自夹具目录。MCP 为本地 streamable HTTP 夹具服务器，带 Bearer 校验。
问答、Todo、子代理由探针中的 GoodBuddy 扩展工具实现。

### 确定性模型（本地 Chat Completions 夹具，外部请求 0 次）

```text
node scripts/validate-pi.mjs
```

16 项全部通过，25 次本地模拟请求。脚本自行安装 Pi 到任务目录，复制精简候选后运行。

| 场景 | 结果 |
| --- | --- |
| 宿主启动 | bundle 加载到会话就绪约 0.18–0.2 秒；就绪时 RSS 约 89–93 MiB |
| 流式文本、多轮 | 多个 `text_delta`；`agent_settled` 到达；第二轮正确回忆 |
| PowerShell | 工具执行并返回输出 |
| 文件读写 | `read` 读取夹具，`write` 写入，内容核验通过 |
| Skill | 系统提示包含技能位置，`read` 读取后得到独有标记 |
| MCP | `mcp__probe__echo` 调用成功，Bearer 校验无拒绝 |
| 问答 | 扩展 UI `select` 投递问题和选项；回答 `blue` 回到模型；跳过返回明确结果 |
| Todo | 一次 `goodbuddy_todo_write` 产生一次完整清单，状态顺序正确 |
| 子代理 | 子会话事件带父调用 ID 回传 4 条，父回复得到子结果 |
| 上游 HTTP 400 | `stopReason=error`，错误文本可读；下一轮恢复 |
| 在途命令取消 | `stopReason=aborted`，PowerShell 工具 `failed`；Node 后代进程已退出，10 秒后未写出延迟文件 |
| 取消后继续 | 同一会话正常回答 |
| 宿主重启恢复 | 新 UtilityProcess 用 `SessionManager.open()` 打开同一会话文件，历史可回忆 |

### 真实模型（GoodBuddy 默认 `gpt-6-astra` / OpenAI Responses）

```text
node scripts/validate-pi.mjs --live --max-calls=14
```

7 项全部通过，**13 次真实上游请求，均为 HTTP 200**。凭据在 Electron Main 内解密，经回环
转发器用 `net.fetch` 发送；宿主只拿到占位密钥。次数不代表计费次数。

| 场景 | 结果 |
| --- | --- |
| 文本 | 精确返回 `PI-LIVE-OK`，5 个文本增量 |
| PowerShell | 模型调用 `powershell` 并返回命令输出 |
| Skill | 模型读取技能文件并返回标记 |
| MCP | 模型调用 `mcp__probe__echo`，返回精确输出 |
| 问答 | 模型调用 `goodbuddy_ask_user`，收到 1 个问题，回答后返回 `COLOR=blue` |
| Todo + 子代理 | 先更新 Todo，再委派子代理，子事件 8 条，父回复返回子结果 |

每次运行后任务目录已删除，用户 GoodBuddy 设置文件未变化。

### 未验证范围

- 产品路径：选择器、设置迁移、能力分配、问答卡片、顶部待办、子代理展示均未实现。
- 模型协议：只测了 Chat Completions（夹具）与 Responses（真实）；Anthropic Messages 未测。
- MCP 通过 `pi.registerMcpServer()` 注册（设计采用，避免令牌落盘）未测；探针使用 `mcp.json`。
  经 `KnowledgeMcpGateway` 的内置业务 MCP 与 stdio MCP 代理未测。
- 模型通过 `modelRuntime.registerProvider()` 注册未测；探针使用 `models.json`。
- 复用 `ModelBridgeLoopbackProxy` 未测；探针使用独立转发器。
- Linux/macOS 的 Bash 工具与取消后代回收未测。
- 多会话并发共享宿主、手动压缩、推理档位、图片输入、子代理取消与子代理问答未测。
- 严格断网审计未做；`PI_OFFLINE` 的效果只按上游文档声明，没有抓包确认。
- 同条件安装包体积、安装后占用与空闲内存对比未做；14.56 MiB 为资源文件合计。
