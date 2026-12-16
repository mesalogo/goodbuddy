# Cua Driver 集成调研

调研日期：2026-12-14。本文记录调研结论和选型依据。外部事实来自上游文档与源码阅读；同日已在 Windows x64 上对 0.73.7 做 spike，实测结果见 [功能进度](./progress.md)，并已回填第 9 节。其余标注“待验证”的条目仍需实测。

实施状态（2026-12-15）：已按第 6 节方案 B 实现内置“电脑操作” MCP，实际做法与验证见 [功能进度](./progress.md) 中“内置‘电脑操作’ MCP”一节。与本文最初设想的差异：

- 工具不做裁剪，只由策略拒绝 `install_extension` 与上游已弃用的工具，模型可用 59 个；直连模型的工具数上限相应提高到 128。
- 图片不缩放转码，改为放开上限（单张 5MB、单次 20MB）。
- 逐次审批与审计未实现：能力默认关闭，设置页明示风险。
- 工具重名不是问题：自定义 MCP 工具在直连与网关路径都带服务器哈希前缀，不会与内置浏览器的 `browser_*` 冲突。

## 1. 结论

- 目标是“本机桌面 computer-use 能力与 Cua 对标”时，**Cua Driver 足够**。Cua 仓库中与本机电脑控制直接相关的只有 Cua Driver；Spaces、Lume、cua-spacesd、Cua Bench 属于其他产品形态。
- Cua Driver 不覆盖两件事，需要 GoodBuddy 自己承担：
  1. 人工审批与审计。Cua 没有确认弹窗，也没有动作审计日志。
  2. 隔离执行环境（VM/容器）。这是 Cua SDK（`cua sb`）的能力，与 Driver 可分离，列为后续独立评估项。
- 集成形态建议为 **内置 MCP 条目**：随包分发锁定版本的签名二进制，主进程按开关合成 stdio MCP 服务器，复用现有 MCP 链路。纯“用户手动添加自定义 MCP”的零代码方式可用于评估，不适合作为产品功能（原因见第 5 节）。
- 本机现有的桌面控制 broker 与 Linux 桌面预览代码没有可用驱动。接入 Cua Driver 后，Linux 预览的原生适配工作不再需要单独推进；broker 中的审批、审计设计可复用到 MCP 工具调用审批。

## 2. GoodBuddy 现状（调研时）

本表记录 2026-12-14 调研时的状态。桌面控制 broker、Linux 桌面预览和受管外部 MCP 启动描述符已于 2026-12-15 删除，见[功能进度](./progress.md)。

| 模块 | 位置 | 状态 |
| --- | --- | --- |
| 内置浏览器 MCP | `src/main/browser/*`、`src/shared/builtin-mcp-servers.ts:97-113` | 已上线；控制应用自带 Chromium，每会话独立分区 |
| 桌面控制 broker | `src/main/computer-control/*` | 仅骨架；唯一驱动 `UnavailableComputerControlDriver`（`driver.ts:61`），生产代码无调用方 |
| Linux 桌面预览 | `src/main/linux-desktop/*` | 仅逻辑与接口，无 D-Bus/PipeWire/XTest 实现，禁用 |
| 受管外部 MCP 启动 | `src/main/capabilities/curated-mcp-launch.ts` | 仅测试调用；所有权与 `0o022` 权限校验实际只适用 POSIX |
| 自定义 MCP | `src/shared/capability-contracts.ts:258-311`、`src/main/capabilities/mcp-client-transport.ts` | 可用；stdio 无 `env`、`cwd` 字段 |
| MCP 工具审批 | 各运行时 `requiresToolApproval = false`（如 `model-runtime.ts:1697`） | 无人工审批，无风险分级 |
| MCP 图片上限 | `model-tool-provider.ts:61`、`knowledge-mcp-gateway.ts:109` | 解码图片与整体结果各 256 KB |
| MCP 进程恢复 | `model-tool-provider.ts:1096-1105` | 无崩溃重启，运行时重建后恢复 |

## 3. Cua 仓库组成与取舍

| 组件 | 许可 | 用途 | 取舍 |
| --- | --- | --- | --- |
| Cua Driver（`libs/cua-driver`） | MIT（含第三方组件，见第 6 节） | 本机桌面与浏览器自动化，MCP/CLI/SDK | **采用** |
| cua-perception 扩展 | AGPL-3.0-only（OmniParser）+ Apache-2.0（PP-OCR） | 截图视觉区域解析，上游已冻结 | 不分发，策略禁止 agent 安装 |
| Cua SDK / CLI（`cua sb`） | MIT | Docker/QEMU/Hyper-V/Lume 沙箱 | 后续独立评估 |
| Lume | MIT | Apple Silicon 上的 macOS/Linux VM | 不采用（平台过窄） |
| Cua Spaces、cua-spacesd、Keyvault | FSL-1.1-MIT | 多人共享桌面产品 | 不采用（竞争使用限制，形态不符） |
| Cua Driver Bench | FSL-1.1-MIT | 评测 | 不采用 |
| cua-agent、cua-computer、cuabot 等 | — | 已废弃；cuabot 上游明确有安全问题 | 不采用 |

## 4. Cua Driver 能力

### 4.1 平台

| 平台 | 底层 API | 上游状态 |
| --- | --- | --- |
| Windows 10/11（x64、arm64） | Win32、UI Automation、MSAA、PostMessage、SendInput | 支持；覆盖 Win32、Electron、Tauri、WPF、WinUI 3、WebView2。无法操作更高完整性级别窗口（`background_uipi_blocked`） |
| macOS 14+ | AppKit、Accessibility、Quartz、ScreenCaptureKit | 支持；需辅助功能与屏幕录制授权 |
| Linux X11 | EWMH、XTest、AT-SPI | 有工具包限制 |
| Linux Wayland | AT-SPI + 合成器专用接口 + portal | 按合成器分级；Sway 支持、GNOME 有限、KDE 实验 |

### 4.2 MCP 工具（Windows 实测 63 个，Linux 约 66 个）

下表来自上游生成的文档。Windows 0.73.7 实测为 63 个，不含 `history_*` 与 macOS 专有的 `agent_display`。

| 类别 | 工具 |
| --- | --- |
| 应用与窗口 | `list_apps`、`list_windows`、`launch_app`、`kill_app`、`bring_to_front`、`set_window_frame`、`invoke_menu`、`debug_window_info`（Windows） |
| 观察 | `get_window_state`（无障碍树 + 截图，支持增量 `since`）、`verify_state`、`get_desktop_state`、`get_screen_size`、`get_cursor_position`、`zoom` |
| 输入 | `click`、`double_click`、`right_click`、`drag`、`scroll`、`move_cursor`、`type_text`、`press_key`、`hotkey`、`set_value`、`clipboard_read`、`clipboard_write` |
| 批处理 | `run_steps`（≤64 步）、`run_script`（QuickJS 沙箱，默认开启） |
| 浏览器（CDP） | `get_browser_state`、`browser_prepare`、`browser_navigate`、`browser_click`、`browser_type`、`browser_select`、`browser_pointer`、`browser_dialog`、`browser_set_input_files`、`browser_download` 等 |
| 会话 | `start_session`、`get_session`、`list_sessions`、`end_session` |
| 光标与录制 | `set_agent_cursor_*`、`start_recording`、`stop_recording` |
| 配置与维护 | `get_config`、`set_config`、`check_permissions`、`health_report`、`check_for_update`、`install_extension` |
| 已废弃 | `get_accessibility_tree`、`replay_trajectory`、`install_ffmpeg`、`history_*` |

关键机制：

- 元素寻址：`get_window_state` 返回 `snapshot_id`，元素用 `element_token`（如 `s0000002a:N`）。再次读取同一窗口会使旧快照失效，旧 token 返回 `stale_element_token`。未知参数一律拒绝。
- 像素动作要求同一会话内先截过该窗口；`capture_id` 一次性、60 秒过期；`ui_tree_revision` 可防止窗口变化后误操作。
- 默认后台投递，不抢焦点；无法后台时返回 `background_unavailable`，不静默切到前台。
- 动作结果包含 `verified`、`effect`（`confirmed`、`unverifiable`、`suspected_noop`、`partial`、`refused`）。
- 截图默认 PNG，`get_window_state` 长边默认 1568 px；`get_desktop_state` 在 Windows 上默认物理分辨率。可用 `max_image_dimension` 限制。`--text-only` 去除所有图片。

### 4.3 进程模型

- Windows、Linux：`cua-driver mcp` 进程自身持有运行时，stdin 关闭即退出，不需要守护进程、服务或提权。必须运行在交互式用户会话。
- macOS：默认代理到 `CuaDriver.app` 守护进程；嵌入式应用应使用 `EmbeddedCuaDriverHost`，从宿主主进程启动私有守护进程，使系统授权归属宿主应用。
- 默认不监听网络端口。可选 HTTP 端点仅在设置端口与 token 环境变量时开启。
- 默认外连：PostHog EU 遥测、GitHub 更新检查。可分别用 `CUA_DRIVER_RS_TELEMETRY_ENABLED=false`（或 `DO_NOT_TRACK=1`）和 `CUA_DRIVER_RS_UPDATE_CHECK=false` 关闭。不会静默自更新。

### 4.4 权限模型

- 模式：`standard`（默认，无提示）、`bounded`（只允许能力清单内的工具与资源）、`unrestricted`（需显式危险开关）。
- 策略层：管理员策略（`CUA_DRIVER_MANAGED_POLICY_FILE`）与用户策略（`CUA_DRIVER_POLICY_FILE`，YAML 或 Rego）只能收窄。
- 能力清单 v3 可限定工具、应用可执行路径、文件读写目录、剪贴板、桌面截图、浏览器配置文件与来源。
- 宿主可通过 SDK 的 `DriverAuthorizationHost` 决定剩余边界（如附着已登录浏览器配置），通过 `DriverActivityObserver` 获得不含内容的事件。
- **没有任何确认弹窗，没有动作审计日志。**

## 5. 集成方案对比

| 方案 | 做法 | 优点 | 问题 |
| --- | --- | --- | --- |
| A. 用户自加 MCP | 设置中添加 stdio 服务器 `cua-driver mcp` | 零代码，今天可用于评估 | 无审批与审计；截图超 256 KB；无法注入环境变量（遥测、策略）；需用户自装，官方安装脚本会弹 UAC、注册最高权限计划任务并修改 Claude Code/Codex/Cursor 的 MCP 配置 |
| B. 内置 MCP 条目（推荐） | 随包分发二进制；开关开启时主进程合成 `ResolvedMcpServer` 追加到 `mcpServers` | 复用现有传输、网关、动态工具、超时；五种运行时都可用；可控制启动环境与策略 | 需补审批、图片上限、打包与 macOS 授权 |
| C. 实现 broker 驱动 | 用 Cua Driver 实现 `ComputerControlDriver` | 复用租约、审批、审计 | 现有接口只有 4 种语义动作，无坐标、截图、快捷键，与 Cua 能力差距大；对标需重写接口，工作量最大 |

## 6. 推荐方案（B）要点

| 序号 | 内容 | 涉及位置 |
| --- | --- | --- |
| 1 | 打包：参照 WeCom，用 lock 文件记录各 `${platform}-${arch}` 的 URL、字节数、SHA-256；输出到 `runtimes/cua-driver`，附 `LICENSE` 与上游 `THIRD_PARTY_NOTICES.md`；`build-release.cjs` 校验 | `build/wecom-resources.cjs`、`build/runtime-hooks.cjs`、`package.json` extraResources |
| 2 | 内置开关：新增内置 ID 或独立布尔设置；开启时合成固定 UUID 的 stdio 服务器 | `capability-contracts.ts:39-46`（snapshot `.max(6)`）、`capability-service.ts`、`src/main/index.ts:1247`、`native-client-coordinator.ts:103` |
| 3 | 启动环境：关闭遥测与更新检查；注入策略文件，默认禁止 `install_extension`，`kill_app`、`run_script` 默认关闭可配置；进程 cwd 固定 | `mcp-client-transport.ts`（需支持合成服务器的 env/cwd） |
| 4 | 图片：Windows 只返回 PNG，实测复杂窗口约 1 MB、全屏约 1.8 MB。需提高 MCP 图片上限，或在代理层缩放并转 JPEG/WebP | `model-tool-provider.ts:61`、`knowledge-mcp-gateway.ts:109` |
| 5 | 审批与审计：按工具名分级。观察类放行；输入与提交类（点击、输入、快捷键、剪贴板写、浏览器写操作、启动应用）需确认；危险类默认禁止。复用 `computer-control/approval.ts` 与 `computer_control_actions` 审计表的设计，文本只记长度与哈希 | 运行时审批链路、`ModelToolProvider.getApproval`（`:1390-1410` 已有未接线实现） |
| 6 | macOS：主进程使用 `EmbeddedCuaDriverHost`；二进制放 ASAR 外，先用 Developer ID + hardened runtime 签名再整体公证；Info.plist 补辅助功能与屏幕录制用途说明；授权变化后重启驱动 | `build/sign-macos.cjs`、`package.json` mac `extendInfo` |
| 7 | 工具命名冲突：Cua 的 `browser_*` 与内置浏览器同名，合成服务器时需前缀或默认屏蔽其浏览器工具 | `mcp-tool-utils.ts` |
| 8 | UI 与 i18n：内置卡片、权限诊断（`health_report`、`check_permissions`）；中英文 key 必须一致 | `McpSettingsSection.tsx`、`i18n/locales/*/integrations.ts` |
| 9 | 版本守护：CI 对锁定版本的 `list-tools` 输出做快照比对 | 新增测试 |
| 10 | 工具集裁剪：63 个工具定义约 212 KB，按场景只暴露所需工具（如默认隐藏光标主题、录制、配置、更新、扩展类工具） | 合成服务器的工具过滤 |

## 7. 许可证

| 内容 | 许可 | 处理 |
| --- | --- | --- |
| cua-driver 主体 | MIT | 随包附 LICENSE |
| 静态链接的 `uniffi*`、`option-ext` | MPL-2.0 | 在 notices 中说明源码获取位置（crates.io 与对应 tag） |
| Inter 字体 | OFL-1.1 | 附许可文本 |
| Hyprland 协议文件 | BSD-3 | 附许可文本 |
| KDE keystate 协议绑定（仅 Linux） | LGPL-2.1-or-later | 附许可文本；发布前请法务确认 |
| QuickJS-ng、rquickjs、libffi | MIT | 随上游 notices |
| cua-perception | AGPL-3.0-only | 在源码中加声明**不足以**满足义务。不随包分发，不代用户下载；策略禁止 `install_extension` |
| Spaces 相关、Driver Bench | FSL-1.1-MIT | 不引入 |
| Cua 名称与 Logo | 商标 | UI 中提及需先阅读上游 `legal/TRADEMARKS.md`（待验证） |

完整传递依赖 SBOM 未核实，打包前以发布包内 `THIRD_PARTY_NOTICES.md` 为准。

## 8. 风险

- 上游迭代快：5 个月发布 44 个版本，仍为 0.x，近期有多次破坏性变更（元素只接受 `element_token`、拒绝未知参数、移除若干 flag）。需锁定版本，预计每月升级。
- Windows 完整性级别：安装脚本注释称中等完整性下 UWP 应用无障碍树会被截断，`WINDOWS.md` 称标准用户令牌可用，两者矛盾（待验证）。我们不打算提权运行。
- 无人值守的真实桌面操作风险高于应用内浏览器；审批未完成前不应默认开启。
- 发布包体积：Windows 约 33 MB、Linux 约 31 MB、macOS 通用二进制约 45 MB（压缩包大小），会增加安装包体积。
- 文档部分过时：`WINDOWS.md` 的安装路径与“未签名”描述已过时，以发布资产为准。

## 9. 待验证

2026-12-14 Windows spike 已回答以下问题，证据见 [功能进度](./progress.md) 中“Cua Driver Windows spike”一节：

| 问题 | 结论 |
| --- | --- |
| 0.73.7 实际工具清单 | Windows 63 个（含 4 个已废弃），无 `history_*`、`agent_display` |
| VC++ 运行库 | 字符串扫描未见 CRT DLL 引用，推断不依赖 |
| 中等完整性下 UWP | 计算器树完整（42 个元素），点击与读数正常；安装脚本注释所述截断未复现 |
| 截图大小 | Windows 只返回 PNG；复杂窗口与全屏远超 256 KB，必须改上限或在代理层转码缩放 |
| MCP prompts | 不支持（`prompts/list` 返回 -32601） |
| 遥测关闭 | 三个环境变量生效，不写入 `~/.cua-driver` |

新增发现：

- 工具定义合计约 212 KB，每次请求都会占用模型上下文，内置时需按场景裁剪工具集。
- Electron 窗口首次读取可能因 1 s 树遍历预算返回 0 个元素，需重试或调大 `timeout_ms`。

仍待验证：

- macOS `CuaDriver.app` 是否公证；嵌入后由我们签名公证的可行性。
- `@trycua/cua-driver` SDK 在 Electron 44 主进程中的加载情况（macOS 嵌入需要）。
- Linux X11 与 Wayland 实机表现。
- 在 GoodBuddy 应用内经设置界面添加后的端到端表现（各运行时、超限报错文案）。
- 后台投递对 Chromium/Electron 页面内容、快捷键组合的实际限制。

## 10. Spike 计划（Windows，约半天）

1. 从 GitHub Release `cua-driver-rs-v0.73.7` 下载 Windows x64 zip，校验 `SHA256SUMS` 与 Authenticode 签名，解压到独立临时目录。不运行官方安装脚本。
2. 设置 `DO_NOT_TRACK=1`、`CUA_DRIVER_RS_UPDATE_CHECK=false`，运行 `cua-driver list-tools`、`cua-driver doctor`，保存输出。
3. 在 GoodBuddy 中作为自定义 stdio MCP 添加，分别在直连模型与 OpenCode 运行时下测试：记事本输入、计算器求值、资源管理器操作、一个 Electron 应用。
4. 记录：截图字节数、单次调用延迟、UWP 树完整性、工具名冲突、失败返回形态。
5. 结果写入 [功能进度](./progress.md)，并据此决定是否进入第 6 节实施。

## 11. 来源

- 仓库：<https://github.com/trycua/cua>（`libs/cua-driver/README.md`、`libs/cua-driver/docs/mcp-protocol-and-skills.md`、`rust/Skills/cua-driver/EMBEDDING.md`、`rust/Skills/cua-driver/WINDOWS.md`、`rust/THIRD_PARTY_NOTICES.md`、`legal/LICENSING.md`、`libs/cua-driver/docs/perception-third-party-notices.md`）
- 文档索引：<https://cua.ai/docs/llms.txt>
- 平台支持：<https://cua.ai/docs/cua-driver/concepts/platform-support>
- 工作原理：<https://cua.ai/docs/cua-driver/concepts/how-cua-driver-works.md>
- MCP 工具参考：<https://cua.ai/docs/cua-driver/reference/mcp-tools.md>
- 权限：<https://cua.ai/docs/cua-driver/guides/permissions.md>
- 运维（自启动、遥测）：<https://cua.ai/docs/cua-driver/guides/operate.md>
- 浏览器：<https://cua.ai/docs/cua-driver/guides/browsers.md>
- SDK 嵌入：<https://cua.ai/docs/cua-driver/guides/use-the-sdk.md>
- 发布：<https://github.com/trycua/cua/releases>（`cua-driver-rs-v0.73.7`，2026-12-08）
