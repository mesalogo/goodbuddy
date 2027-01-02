# GoodBuddy 电脑控制开发进度

2026-10-27 的浏览器替换实现和验收记录见[受管浏览器实施记录](./managed-browser-progress.md)。下方早期缺陷记录保留当时的实现背景。

## 文档信息

| 项目 | 内容 |
| --- | --- |
| 文档类型 | 实施进度 |
| 状态 | 持续更新 |
| 版本 | 0.4 |
| 日期 | 2026-09-03 |
| 适用能力 | 内置浏览器与客户端电脑控制 |

## 范围

本阶段不包含 LoongArch 和厂商互认证。目标平台仍为 Windows、macOS、
Linux x64 和 Linux arm64。

## 已完成

### Runtime 与浏览器

- 已实现宿主进程拥有的隔离浏览器服务。
- 当前源码使用 Playwright 1.64.1 操作应用自带 Chromium 的原生 WebContentsView，右侧界面、显示和直接交互沿用原实现，不要求额外安装浏览器。
- 原有七个入口之外，新增 `browser_action` 和 `browser_tabs`，支持键盘、拖拽、勾选、上传下载、弹框和标签管理。
- 浏览器工具作为 GoodBuddy 内置能力，可分别分配给直连模型、GoodBuddy 管理的
  OpenCode 和 Continue；按启用状态及 Runtime 分配提供，无产品工作模式或逐工具审批。
- 支持当前设备可连接的 HTTP、HTTPS、公网、内网、本机和元数据地址，
  导航和网络处理继续使用原有 URL 校验与隔离会话机制。
- 支持直接中文输入、网页文件选择和下载保存；无控制模式切换，保留会话取消、空闲回收和应用退出清理。
- 直连模型工具循环不设置工具次数或模型轮次配额；取消、请求超时、工具结果大小和
  累计输出边界继续防止失控执行。

### MCP

- MCP 图片结果已支持 PNG、JPEG 和 WebP 的严格 Base64、文件签名和大小
  校验。
- 已支持 Anthropic Messages、OpenAI Responses 和兼容 Chat Completions
  的多模态工具结果。
- 已支持 MCP 进度续期、硬超时、Tasks、取消和关闭。
- 自定义 stdio MCP 继承过滤掉凭据变量后的用户环境，包括桌面会话变量。

### 已移除的早期桌面控制实现（2026-12-15）

内置“电脑操作”（Cua Driver，见下文）上线后，以下从未在生产路径启用的代码已删除：

- 桌面控制 broker（`src/main/computer-control/`）及其动作契约（`src/shared/computer-control-contracts.ts`）：动作契约、风险分类、窗口租约、审批与审计核心，没有任何生产调用方和可用驱动。审计写入与查询方法已从 `AssistantDatabase` 与存储契约中删除；`computer_control_actions` 表由历史迁移 v6 创建，始终为空，保留以免改动历史迁移。
- Linux 桌面技术预览（`src/main/linux-desktop/`）：AT-SPI、Portal、坐标映射与输入路由核心，没有原生适配器，从未可启用。
- 受管外部 MCP 启动描述符（`src/main/capabilities/curated-mcp-launch.ts`）：只有测试调用；Cua Driver 改用托管 stdio 服务器的环境叠加实现。
- 能力目录中的“Linux 桌面控制”与对应设置。能力设置文件升级到版本 8：去掉该项状态并保存电脑操作；读取版本 1–7 时自动迁移。版本号提升使旧版应用遇到新文件时报错而不是当作损坏文件重置。
- 设置页“电脑控制”标签改为显示内置“电脑操作”卡片。
- 已无调用方的电脑能力开关 IPC（`setComputerCapabilityEnabled` / `capabilitiesToggleComputer`）及其入参契约；内置浏览器与电脑操作统一走 `setBuiltinMcpServerEnabled`。

逐次审批与操作审计未保留；如需为电脑操作补充，应重新设计。

### 设置与安全边界

- 能力存储曾迁移到版本 6（当前为版本 8，见上文）。版本 2 至 5 中原有的浏览器启停状态会迁移到
  `builtin-browser`，已有启用状态不丢失；默认分配给直连模型、GoodBuddy 管理的
  OpenCode 和 Continue。
- 内置浏览器位于“内置 MCP”，与知识库、笔记和 GoodBuddy 配置一样提供独立启停、
  Runtime 分配和工具清单；DeepSeek Harness 持续显示为不支持。
- 浏览器开关只控制 Agent 工具访问。关闭后，任何 Runtime 都不会获得浏览器工具，
  但用户仍可在浏览器工作栏中手动前往、返回、刷新、停止加载、交互和关闭浏览器。
  开启后，已分配 Runtime 可直接使用，不逐次询问。
- 尚未实际参与浏览器执行的命名配置已从界面隐藏；底层旧数据和兼容接口继续
  保留，不删除用户已有记录。
- “电脑控制”标签显示内置电脑操作卡片。能力启用、配置变更和本地
  数据清除仍会替换或清理相关 Runtime 和会话。

## 本轮已修复缺陷

### P0：隔离浏览器创建失败，已修复

便携版中的两次失败都发生在浏览器导航工具进入运行状态约 15 秒后。
隔离 Electron 探针已定位到：

1. 过滤代理启动成功。
2. 隔离 Session 创建成功。
3. 隐藏 BrowserWindow 创建成功。
4. `webContents.debugger.attach('1.3')` 成功。
5. 第一个 `Page.enable` CDP 命令一直不返回，最终触发 15 秒会话创建超时。

现在会先加载并等待 `about:blank` 初始文档，再附加并启用 CDP 域，同时保留
超时后的迟到资源清理。真实 Electron 探针已确认 `Page.enable`、访问
`https://example.com/` 和有界 JPEG 画面捕获均成功。

### P0：右侧没有浏览器实时画面，已修复

右侧继续使用 Electron 原生 `WebContentsView`。自动化升级只替换操作驱动；画面传输实验已经撤回，网页不经过 JPEG 或 Canvas 转发。普通交互由 Chromium 处理，截图只用于显式模型工具。
页面显示、标签页归属、失败重试和显式截图的当前规则统一见
[浏览器多实例技术设计](../assistant-workbar/browser-tabs-technical-design.md)；
该路径的最新验证证据见[工作栏进度](../assistant-workbar/progress.md)。

### 已实现：浏览器工具栏

浏览器 Tab 顶部已增加“返回、刷新/停止加载、地址输入、前往、交互、关闭浏览器”工具栏。
它继续操作 Agent 在当前 Conversation 中使用的同一浏览器会话；用户导航会有意改变 Agent
下一步看到的页面。前往、返回和刷新通过 `BrowserService` 与 Agent 浏览器操作串行执行，
不会创建第二套 Renderer 导航路径。

工具栏状态以浏览器提交后的权威 URL、是否加载中、能否返回和会话活动状态为准；地址输入
在用户编辑期间保留本地草稿，不被状态刷新覆盖；提交未带 HTTP(S) 协议的裸域名时会自动添加
`http://`。创建中、Agent 操作中和完整交互窗口期间禁用其余工具栏控件，但活动导航仍可用
“停止加载”中断。停止加载只取消页面加载，不关闭浏览器，也不释放 Runtime 上下文；原“停止
浏览器”会话生命周期操作已统一标为“关闭浏览器”，并在视觉和文案上与停止加载清楚区分。

活动 Conversation 尚无浏览器会话时，可直接从地址栏输入 URL 并“前往”，通过浏览器组件
可用性检查和同一 URL 策略创建会话。该手动路径不读取 Agent 浏览器开关。实现复用现有每
Conversation 串行队列和有界状态，不引入恢复、版本化或第二套会话框架。

### P0：百度输入时元素引用失效，已修复

截图中的“浏览器元素引用已失效，请重新获取快照”来自过宽的导航监听：广告或
其他子框架开始导航、重定向时，也会清空主文档刚生成的元素引用。驱动现在只在
主框架导航和重定向时清空引用，子框架活动不再中断主页面输入和点击。

如果主页面确实已经变化，过期引用会作为“可重试”工具结果返回给直连模型，并
明确要求重新调用 `browser_snapshot`；模型可以用新引用继续操作，不再让整次
任务直接失败。页面原始可访问性树不再按字节大小拒绝；无论页面多大，驱动都会
读取页面并自动截取单次返回给模型的快照，同时用 `truncated` 明确标记，不再
显示“浏览器可访问性树超过安全限制”。

真实 Electron 探针已完成“打开百度、获取快照、输入阿里云、点击百度一下、
读取结果页”，结果页标题为“阿里云_百度搜索”，返回约 330 个节点并正确标记
为已截断。

海关总署网站使用会变化的 CDN 地址和 JavaScript 挑战。过滤代理现在会在经过
策略验证的地址间有界回退，并等待真正的主框架提交，不再把旧 `about:blank`
误报为成功；托管浏览器同时使用标准 Chromium User-Agent。真实 Electron
探针已确认 `http://www.customs.gov.cn/` 返回“中华人民共和国海关总署”标题、
约 310 个快照节点，以及约 161KB 的工具截图和右侧实时 JPEG 画面。

### P0：截图与用户附件展示，已改善

浏览器、全屏和单窗口画面统一压缩为约 220KB 的 JPEG，再送入模型或实时预览。
用户发送的文档和图片会在知识检索及 Runtime 调用前立即显示在对应用户消息中，
并随会话持久化。单窗口截图不再使用横向原生按钮，改为应用内纵向窗口列表，
避免选择器被多个长应用名称横向撑宽。

### P1：工具错误信息过度包装，已改善

浏览器会话创建错误现在包含“启动代理、创建隔离会话、配置网络代理、创建窗口、
加载初始页面、初始化浏览器协议”等有界阶段信息；实时页签也显示当前操作阶段
和截断后的错误原因。

浏览器底层错误目前被包装为“工具『浏览器导航』执行失败”，数据库和界面无法
区分代理、分区、窗口、CDP 初始化、DNS 或页面导航失败。需要增加有界、脱敏的
阶段错误码，并保留用户可执行的修复建议。

### P1：命名浏览器配置尚未用于执行，界面已隐藏

命名浏览器配置当前只保存未来托管隔离所需的元数据，实际执行仍使用每个会话
随机创建的临时分区，不复用登录状态。为避免用户误以为该配置已经生效，设置
界面暂不显示创建、选择、重命名或删除入口；底层数据与兼容接口继续保留。

### Cua Driver Windows spike（2026-12-14，未集成）

选型背景与方案见 [Cua Driver 集成调研](./cua-driver-research.md)。本节只记录对上游二进制的实测，GoodBuddy 源码未改动，应用内尚无该能力。

环境：Windows 11（10.0.26300）x64，3120×2080 @2x，普通用户、中等完整性级别。客户端为仓库内 `@modelcontextprotocol/sdk` 1.30.0 的 `StdioClientTransport`，与 GoodBuddy 自定义 stdio MCP 使用同一传输实现；未通过 GoodBuddy 设置界面添加。

制品：

- `cua-driver-rs-0.73.7-windows-x86_64.zip`，33,205,887 字节，SHA-256 `d8a984cfad3207abab60fdf80e14b9aeefb81f7676d6f71941611efa264abf7c`，与发布页 `SHA256SUMS`、`checksums.txt` 一致。
- 包内文件：`cua-driver.exe`（33,989,968 字节）、`cua-driver-uia.exe`、`cua-cursor-theme.exe`、`cua_driver_sdk.dll`、`cua_driver_node_runtime.node`、`cua_driver_abi.h`、`LICENSE`、`THIRD_PARTY_NOTICES.md`。
- 所有 exe、dll、node 文件的 Authenticode 状态均为 Valid，签名者为 `CN="Cua AI, Inc."`。
- `cua-driver.exe` 中未发现 `vcruntime*.dll`、`msvcp*.dll` 或 `api-ms-win-crt-*` 引用（按字符串扫描，未用 dumpbin 确认），推断不依赖 VC++ 运行库。

结果：

| 项目 | 结果 |
| --- | --- |
| `doctor --json` | `ok: true`；交互式会话、UI Automation、窗口枚举均通过 |
| `check_permissions` | 未提权，Medium 完整性；UIA 与 PostMessage 可用 |
| MCP 握手 | 连接 47 ms，`tools/list` 86 ms；提供 tools、resources（8 个 skill 文档）与 skills 扩展；`prompts/list` 返回 -32601 |
| 工具数 | 63 个（含 4 个已废弃）；34 个带 `outputSchema`；全部带 `readOnlyHint`/`destructiveHint` 注解 |
| 工具定义体积 | 紧凑 JSON 合计约 212 KB，最大为 `get_window_state` 15.5 KB |
| 记事本（打包版） | `launch_app` 后台启动 1.7 s；30 个元素、完整树；`type_text` 经 UIA ValuePattern 写入含中文文本，`effect: confirmed`，回读一致 |
| 计算器（UWP） | 中等完整性下 42 个元素、完整树；`run_steps` 4 步点击“六、乘以、七、等于”1.9 s，结果读取为“显示为 42” |
| GoodBuddy 窗口（Electron） | 首次读取 0 个元素（树遍历默认 1 s 预算）；随后 119 个元素，`truncated: true` |
| 截图格式与大小 | Windows 仅 PNG。记事本 69,673 B、计算器 76,645 B；GoodBuddy 窗口默认 1,053,437 B，`max_image_dimension: 1024` 仍为 606,773 B；全屏默认 1,813,357 B，1280 px 为 871,028 B |
| 代理光标 | 全屏截图报告 `win32_display_affinity_exclude_from_capture`，已排除 |
| 遥测与更新检查 | 设置 `DO_NOT_TRACK=1`、`CUA_DRIVER_RS_TELEMETRY_ENABLED=false`、`CUA_DRIVER_RS_UPDATE_CHECK=false` 时不创建 `~/.cua-driver`，轮询期间未见 TCP 连接。不设置时 stderr 提示默认发送遥测，并写入 `.telemetry_id`、`.installation_recorded` 与 `version_check.json`（含从 GitHub 获取的最新版本） |

对 GoodBuddy 的影响（按代码推断，未在应用内实测）：

- 直连模型路径把 `structuredContent` 与 `content` 一起计入 256 KB 上限，超限时整次调用报错（`src/main/agent/model-tool-provider.ts:622-627`）；网关路径同为 256 KB（`src/main/agent/knowledge-mcp-gateway.ts:354-358`）。简单窗口可通过，复杂窗口和全屏截图会失败。
- 用户自加 stdio MCP 无法设置环境变量，默认会发送遥测。
- 每次请求携带约 212 KB 工具定义，需按场景裁剪工具集。

清理：测试启动的记事本、计算器进程已结束；测试生成的 `~/.cua-driver` 已删除；含用户桌面内容的截图已删除。spike 临时目录已于 2026-12-15 删除。

### 内置“电脑操作” MCP（2026-12-15）

方案与取舍见 [Cua Driver 集成调研](./cua-driver-research.md)。

已实现：

- 打包：`resources/cua-driver-artifacts.lock.json` 锁定 Cua Driver 0.73.7 六个目标（Windows、macOS、Linux 的 x64 与 arm64）的下载地址、字节数和 SHA-256。`build/cua-driver-resources.cjs` 在 `beforePack` 中下载并校验，只取压缩包顶层的 `cua-driver(.exe)`、`LICENSE`、`THIRD_PARTY_NOTICES.md`，并写入 GoodBuddy 策略 `goodbuddy-policy.rego`。macOS 上游只提供双架构通用二进制，构建脚本按目标架构切出对应的 Mach-O 片段（等同 `lipo -thin`，任何构建主机都可执行）：arm64 为 24.6 MB、x64 为 27.6 MB，原通用二进制为 52.2 MB。产物进入 `resources/runtimes/cua-driver`，许可证另复制为 `licenses/cua-driver-MIT.txt` 与 `licenses/cua-driver-THIRD_PARTY_NOTICES.md`；`build-release.cjs` 校验这些文件。开发环境运行 `node build/cua-driver-resources.cjs` 准备本机产物。
- 内置 MCP `computer-use`（电脑操作）：默认关闭；未找到驱动时不能开启，设置页显示原因。可分配给直连模型、OpenCode、Continue 和 Pi，DeepSeek Harness 不支持。开启后 `CapabilityService.getResolvedMcpServers` 合成一个 stdio 服务器，复用现有自定义 MCP 的直连与网关两条路径。
- 启动方式：`cua-driver mcp --direct`，每个连接独占驱动进程，不使用后台守护进程；关闭遥测与更新检查；清除用户环境中可能放宽权限的 `CUA_DRIVER_*` 变量；通过 `CUA_DRIVER_POLICY_FILE` 拒绝 `install_extension`（AGPL 扩展须由用户自行安装）和三个上游已弃用的工具。模型可用 59 个工具。
- 与内置浏览器并存：两者可同时开启，工具名因服务器前缀不会冲突。电脑操作的 12 个浏览器类工具（`browser_*`、`get_browser_state`、`page`）在发给模型的描述前附加说明，提示普通网页任务优先使用内置浏览器；设置卡片同步说明分工。内置浏览器仍默认开启，电脑操作仍默认关闭。
- MCP 结果上限：文本仍为 256KB；图片按 base64 单张 5MB、单次合计 20MB（直连与网关一致）；stdio 单条消息上限相应提高到 21MB。
- 直连模型已取消单次请求的工具数量和工具定义总大小上限，实际请求由模型服务商处理。

验证：

- `npx vitest run --project unit`：删除旧实现后 536 个文件、6333 项通过，52 项跳过（真实驱动用例默认跳过）。
- `npx vitest run --project integration`：63 个文件、928 项通过，46 项跳过。
- `npx vitest run --project integration`：除随后修复的 `tests/build-release.test.ts` 一项外全部通过；修复后该文件与新增 `tests/cua-driver-resources.test.ts` 均通过。
- `npm run typecheck`、`npm run lint`：通过。
- `GOODBUDDY_RUN_CUA_DRIVER_E2E=1 npx vitest run src/main/computer-use/cua-driver.e2e.test.ts`（Windows 11 x64，真实驱动）：直连模型路径列出 59 个工具、取得超过 256KB 的全屏 PNG，并完成记事本启动、输入中文回读确认、清空、结束进程；Agent Runtime 网关路径列出 59 个工具并转发超过 256KB 的全屏截图。运行后无 `~/.cua-driver` 目录、无残留记事本进程。
- 构建脚本已在本机实际下载并解出 Windows x64、Linux x64、macOS（universal）三种压缩包，校验通过。

未验证：

- 未在真实 GoodBuddy 窗口内通过设置页开启并由模型完成任务；未生成安装包。
- macOS：嵌入后的签名、公证，以及辅助功能、屏幕录制授权是否归属 GoodBuddy。
- Linux X11 与 Wayland、Windows arm64 实机。
- OpenCode、Continue、Pi 对 MCP 图片结果的实际呈现。

### Cua Driver 0.92.1 升级记录（2027-01-02）

已将内置 Cua Driver 从 `0.73.7` 更新到上游 `0.92.1` prerelease。该版本的发布变更为非 breaking 修复：转义无障碍输出中的应用控制文本，以及修复 macOS 页面输入误入地址栏的问题。六个平台锁定文件已改用新发布归档，并重新写入字节数和 SHA-256；Windows x64 归档实际解包成功，`cua-driver.exe --version` 返回 `0.92.1`。

当前验证：`tests/cua-driver-resources.test.ts` 与 `src/main/computer-use/cua-driver.test.ts` 共 12 项通过。尚未完成 macOS、Linux、Windows arm64 的真实驱动验证、内置 MCP E2E、工具清单快照复核和打包验收，因此该 prerelease 不能视为全平台发布验收完成。



1. 在便携版真实模型流程中继续验证 OpenCode、Continue 的导航、返回、取消和右侧画面刷新。
2. 再设计命名隔离 Profile 的持久登录态、引用和清理策略。
3. 在真实 GoodBuddy 窗口与 macOS、Linux、Windows arm64 实机上验证内置电脑操作，并据实测决定是否需要逐次审批。

## 最近验证

- `npm test`：3496 项通过，53 项跳过。
- `npm run typecheck`：通过。
- `npm run lint`：通过。
- `npm run build`：通过。
- `GOODBUDDY_RUN_RUNTIME_E2E=1 ... -t "calls the assigned built-in browser
  through bundled OpenCode"`：通过，真实模型上报 2 次模型调用，OpenCode 经请求级
  GoodBuddy MCP 调用 `browser_navigate` 并保留正确 Conversation 归属。
- `GOODBUDDY_RUN_RUNTIME_E2E=1 ... -t "calls the assigned built-in browser
  through bundled Continue"`：通过，Continue 经同一路径调用 `browser_navigate` 并
  返回预期结果；当前 Continue Host 为该完整工具轮次上报 1 条聚合模型用量事件。
- 聚焦的能力迁移、网关、IPC、设置界面测试共 234 项通过。其中覆盖 Agent 浏览器
  开关关闭时用户手动浏览器操作仍可用。

以上自动化结果覆盖协议、安全边界和模拟驱动，不替代真实 Electron
BrowserWindow/WebContentsView、目标网站和目标 Linux 桌面环境的集成验证。
本轮曾尝试用隔离用户目录启动第二个 Electron 实例，但当前已运行的正式 GoodBuddy
单实例锁阻止了该实例继续运行；未关闭或附着用户正在使用的正式实例。
