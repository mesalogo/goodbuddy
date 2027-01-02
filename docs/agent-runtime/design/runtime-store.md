# Runtime 商店交付

本文定义 GoodBuddy 端的商店页、下载安装、Pi 升级以及后续 Runtime 制品的适配范围。

2026-12-30 状态：商店页、下载安装、打包工具、Pi 升级（阶段 1、2）、Skill 和 MCP 安装已实现，在 Windows x64
开发构建上跑通，见 [Pi 验证进度](../providers/pi/progress.md)和下文“Skill 安装”“MCP 安装”。阶段 3 已接入三协议协商，三种新 Runtime（阶段 4 至 6）未开始。

制品模型、上传下载接口和协议下发以 ShareServer 的
[Runtime 商店](../../../../goodbuddy-shareserver/docs/features/share-server/runtime-store.md)为准；发布、更新和撤回按
[商店发布与维护](../../../../goodbuddy-shareserver/docs/features/share-server/store-operations.md)操作；接入验收仍按
[Agent Runtime 接入规范](../README.md)。

## 1. 目标与决定

用户加入 ShareServer 后，从左下角“商店”看到可用的 Runtime，点击安装后即可在 Runtime 选择器中使用。

- Runtime 本体由商店下发，适配代码随 GoodBuddy 发布。GoodBuddy 不认识的 Runtime 只展示，不能安装。
- 不做签名，只用 sha512 校验（用户决定）。
- 安装包由 ShareServer 提供，或存放在自己的 OSS，仅限局域网使用（用户决定）。
- 只接 Runtime 的原生能力，不补子代理、Todo 或问答扩展。
- 首期只支持本地执行，不支持远程 Host。
- Pi 仍随安装包提供，也可从商店升级到更高版本，无需等待 GoodBuddy 发版（2026-12-29 用户决定）。
- DeepSeek Harness 仍只随安装包提供，交付方式不变。

## 2. 安装包

沿用 `.gbruntime`：未压缩的 tar，依次包含 `runtime-archive.json` 和 `<id>.tar.zst`。清单增加可选字段，
旧版 GoodBuddy 会忽略：

| 字段 | 说明 |
| --- | --- |
| `platform`、`arch` | `win32`、`darwin`、`linux` 或 `all`；`x64`、`arm64` 或 `all`。上传到商店时必填 |
| `minAppVersion` | 需要的最低 GoodBuddy 版本 |
| `executables` | 解压后需要设为可执行的相对路径 |

需要 `executables`，是因为在 Windows 上打包时文件没有可执行位，解压到 macOS 或 Linux 后二进制无法启动。
解压完成后按列表设置 `0755`，路径必须位于安装目录内。

打包命令为 `node build/store-runtime-package.cjs pi [--out <目录>]`，默认输出到 `.runtime-resources/store/`：

- 按 `src/main/marketplace/store-runtime-lock.ts` 锁定的版本和 sha512 获取上游文件，生成 `.gbruntime` 及描述文件
  `.gbruntime.json`。随包自带的版本另由 `runtime-package-lock.ts` 锁定，两者互不影响。
- Pi 为跨平台包，平台和架构填 `all`。
- 待完成：`packRuntimeArchive` 目前只打包 `node_modules`，接入新 Runtime 前需改为可指定根条目。

Linux 包默认面向 glibc；Codex 官方 Linux 版本为 musl 静态构建，可直接使用。

## 3. 商店页

左下角入口和弹窗标题为“商店”／“Store”（原“应用中心”）。弹窗分两区：

- **本地**（默认）：按“内置应用、连接器、Skills、MCP、Runtime”分页签，负责启用、设置、更新和卸载，页签旁显示可更新数量。
- **商店**：按 Runtime、Skills、MCP 切换分类，默认显示 Runtime，包括随 GoodBuddy 自带的 Pi、DeepSeek Harness 和 ShareServer 提供的 Runtime。Runtime 按
  `runtimeId`、Skill 按 Skill ID、MCP 按地址合并，每个能力一张卡片。有 Skill 或 MCP 时显示对应页签和跨分类搜索框。搜索时显示各分类的匹配数；当前分类无匹配时，自动显示首个有结果的分类。

“本地 / 商店”页签后依次为“导入”和“设置”。还没填写 ShareServer 地址时，商店只有随包内容和连接入口，不报错；从指定应用、连接器或 Runtime 设置进入时直接打开对应页面。还不能安装的
应用和插件不显示。已注册设备读取设备目录，未注册或凭据无效时读取公开目录；连接失败时保留本地 Runtime 并显示原因。

| 状态 | 条件 | 主按钮 |
| --- | --- | --- |
| 未安装 | 有适合本机的制品，或 GoodBuddy 自带 | 安装，使用可用的最高版本 |
| 正在安装 | 下载、校验或解压中 | 显示进度；下载时可取消 |
| 可更新 | 商店版本高于已安装版本 | 更新到 x.y.z |
| 已安装 | 没有更高版本 | 设置 |
| 不可安装 | 需要更新 GoodBuddy，或没有本机平台的制品，且没有自带版本 | 不可点，写明原因 |
| 没有安装包 | 商店和 GoodBuddy 都没有 | 导入离线包 |

“更多”菜单包含恢复内置版本、导入和导出离线包、卸载。同一版本有多个制品时优先匹配本机平台和架构，其次为 `all`。更新由用户
触发，不自动进行。可更新的排在前面；安装或更新后卡片不移位，刷新或重新打开时再排序。

来源标签：随安装包提供的标“内置”，从 ShareServer 安装的标“ShareServer”，用户导入或添加的标“自行添加”。Pi 从商店更新后
仍标“内置”，版本行写明“版本 1.12.0，来自 ShareServer · 内置版本 1.7.0”。来源随安装记录保存（`store` 或
`offline`），没有记录的旧安装按离线包处理。

### Pi 升级

| 情况 | 使用的版本 |
| --- | --- |
| 商店或离线包安装的版本高于自带版本 | 已安装的版本 |
| 版本相同，或自带版本更高（如升级 GoodBuddy 后） | 自带版本 |
| 用户选择“恢复内置版本” | 自带版本，删除已升级的版本 |

- 不提供低于自带版本的安装。商店版本与自带版本相同时，不显示更新。
- 已升级的 Pi 文件损坏时回退到自带版本，并在卡片上提示。
- 更换版本时，空闲的 Pi 进程立即关闭；正在进行的回答用旧版本完成。同一对话的下一条消息使用新版本，并按聊天历史
  重建上下文。
- 空闲时可以卸载，不需要先关闭对话。有回答正在进行，或 Pi 终端仍打开时，拒绝卸载并说明原因。
- Pi 的会话和配置在版本目录之外，升级和恢复时保留。

发布新版 Pi 时，先更新 `store-runtime-lock.ts`，运行 `scripts/validate-pi.mjs` 和 `scripts/validate-pi-runtime.mjs`，
再打包上传。只有需要修改 `pi-host-bootstrap.ts` 等适配代码时，才需要先发布 GoodBuddy，并在包中设置
`minAppVersion`。

### Skill 安装

- 显示本机平台可用的 Skill，同一 Skill ID 取最高版本。接口和可见范围见 ShareServer 文档的
  [Skill 安装](../../../../goodbuddy-shareserver/docs/features/share-server/runtime-store.md#skill-安装)。
- 安装时重新读取目录，下载 zip 并校验 sha512，再替换 Skill 目录；失败时保留原版本。
- 新安装的 Skill 默认启用并分配给全部 Runtime，更新时保留原来的开关和分配。进行中的回答不受更新影响。
- 已有内置或自行添加的同 ID Skill 时不能安装，卡片写明原因，主按钮为“设置”。
- 已安装列表使用商店名称，与 SKILL.md 中的名称不同时同时显示后者。来源、版本和名称记录在 Skill 目录的
  `.goodbuddy-store.json` 中，导入 Skill 时忽略该文件。
- 用匿名方式注册的设备只看到公开内容，并提示用成员账号注册。
- 依赖只在卡片上显示“需要：…”，不自动安装。
- 启用的 Skill 占用对话上下文。直连模型和 Continue 注入正文，合计超过 262144 字符时跳过放不下的 Skill，只在提示词中告知模型；
  Pi 和 OpenCode 先只带摘要。安装 18 个 Skill 后，实测请求（含工具）约为 18 万至 19 万字符和 7 万字符。

2026-12-30 在 Windows x64 开发构建上用脚本模型验证：安装 18 个真实 Skill，直连模型、Pi、OpenCode 和 Continue 均收到；更新、撤回、
同名冲突、删除、断网和 720px 窄宽通过。DeepSeek Harness 对话、macOS、Linux 和打包后的应用未测。

### MCP 安装

- 只显示当前设备可用的 MCP。接口和权限见 ShareServer 文档的
  [MCP 安装](../../../../goodbuddy-shareserver/docs/features/share-server/runtime-store.md#mcp-安装)。
- 未注册的设备能看到公开的 MCP，但须先在“设备共享”中注册才能安装，匿名注册也可以。
- 安装时重新读取目录，把 ShareServer 地址保存为一个 HTTP MCP，默认启用并分配给全部 Runtime。地址相同即视为已安装。
- 设备凭据在每次请求时读取，不写入 MCP 配置，也不跟随重定向。只发送给当前连接的 ShareServer；更换服务器后，原来安装的 MCP
  报错并提示切换回去或重新安装。
- 编辑时只能修改名称、说明、启用和分配。没有版本更新，商店改名后保留已安装的名称。
- 关闭设备共享不停用已安装的 MCP。某个 MCP 不可用时不影响对话。

2026-12-30 在 Windows x64 开发构建上验证：测试 ShareServer 中，直连模型、Pi、OpenCode 和 Continue 均调用了需要授权的 MCP，撤回、
改授权和更换服务器时提示正确；线上 ShareServer 的 9 个 MCP 全部安装并测试通过，直连模型和 Pi 各调用一次成功。未测范围与 Skill 相同。

## 4. 下载与安装

1. 从目录取得 `url`、`size` 和 `sha512`；相对地址按已保存的 ShareServer 地址解析。
2. 在 worker 中下载到 `userData/runtimes/.downloads/<artifactId>.partial`。已有部分文件时用 `Range` 和
   `If-Range` 续传，服务器返回 200 时从头下载。
3. 使用无数据超时，不限制总时长；大小超出目录值立即停止。
4. 校验整个文件的 sha512。不一致时删除文件并报错。
5. 走现有离线包安装流程：校验内层归档、解压到暂存目录、检查入口、原子替换、失败回滚。
6. 成功后删除下载文件。取消或断网时保留部分文件，下次继续；启动时清理超过 7 天的文件。

设备凭据只发送给 ShareServer 的设备接口，不发送给外部下载地址。对 ShareServer 的请求沿用
`redirect: 'error'`；外部地址允许重定向，由 sha512 保证内容。

### 安装状态调整

接入新 Runtime 时，`marketplaceRuntimeIds` 增加 `codex`、`claude-code`、`omp`，并区分是否随包提供：

- 当前用 `uninstalled` 标记判断未安装。升级用户没有新 Runtime 的标记，会被误判为可选。非随包 Runtime
  改为以 `current.json` 是否存在为准。
- `uninstalledRuntimeIds()` 是同步读取，启动检查完成前也要把非随包 Runtime 视为未安装。
- `archiveRuntimeEntries` 改为按平台取入口，Windows 使用 `.exe`。
- 每个适配声明支持的最低 Runtime 版本，低于该版本的制品不提供安装。

## 5. 模型连接

| Runtime | 可用协议 | 说明 |
| --- | --- | --- |
| Codex | `openai-responses` | `wire_api` 只支持 `responses` |
| Claude Code | `anthropic-messages` | 其他协议经网关转换时，thinking 等内容块可能报 `UNSUPPORTED_CONTENT` |
| OMP | `openai-chat-completions` | 其余协议接入时验证 |

- `heartbeat`、`model-configs` 和 `gateway-key` 请求通过 `X-GoodBuddy-Model-Protocols` 声明 Chat Completions、Responses 和 Anthropic Messages。兼容规则见 ShareServer 文档第 5 节。
- `isProfileCompatibleWithProvider` 对未列出的 provider 默认返回兼容，需为三者按上表显式增加规则，使
  选择器只列出可用模型。没有可用模型时，提示所需协议。
- GoodBuddy 的 Anthropic 连接地址可带或不带 `/v1`，而 Claude Code 会自行追加 `/v1/messages`，转发时需
  避免重复。
- 三者与 Pi 相同，只使用 GoodBuddy 的模型连接，不读取用户自己的 CLI 配置或登录状态。

## 6. Runtime 适配

共同要求：

- 固定上游版本；真实密钥留在 Main，经本地回环地址转发，参考 `pi-model-forwarder.ts`。
- 每个 Runtime 使用独立的配置目录，位于 `userData/runtimes/<id>/` 下、版本目录之外，卸载时保留。
- 子进程环境变量按白名单构造。GoodBuddy 负责取消和回收整个进程树。

| 项目 | Codex | OMP | Claude Code |
| --- | --- | --- | --- |
| 上游 | `@openai/codex` 0.179.0 | `@oh-my-pi/pi-coding-agent` 19.8.x | `@anthropic-ai/claude-agent-sdk` 0.3.353 |
| 许可 | Apache-2.0 | MIT | 商业许可 |
| 启动 | `codex app-server`，stdio JSONL | 官方预编译 `omp --mode rpc-ui --no-ui`，JSONL | UtilityProcess 加载包内 SDK，由 SDK 启动内置 `claude` |
| 隔离 | `CODEX_HOME` | 独立配置目录 | `CLAUDE_CONFIG_DIR` 与 `settingSources` |
| Todo | `turn/plan/updated` | `todo` 结构化事件 | 原生 Todo 工具 |
| 子代理 | 原生，默认开启 | `task` 结构化事件 | 原生 |
| 问答 | `tool/requestUserInput`，需 `experimentalApi` | `ask` | 原生问答工具 |

接入时需要处理：

- **OMP**：`ask` 以 `extension_ui_request`、`method: "form"` 下发 HTML 表单。只解析字段并转换为 GoodBuddy
  问答，不渲染 HTML，返回前校验答案。RPC 模式退出时不清理后台进程，由 GoodBuddy 回收。
- **Claude Code**：SDK 的 `env` 会整体替换环境变量，需包含系统必需项。经网关使用时可能需要
  `CLAUDE_CODE_ENABLE_TODO_TOOLS=1`。Windows 上分别验证有无 Git Bash 的情况。SDK 随商店包提供，不进入
  GoodBuddy 主安装包。
- **Codex**：在隔离的 `CODEX_HOME` 中写入指向本地转发地址的 provider 配置。

注册范围：`agentRuntimeProviders`、选择结构与解析、Runtime 工厂、`builtin-mcp-servers.ts` 和
`capability-service.ts` 中的分配、品牌图标及中英文文案。各 Runtime 开始接入时，在 `providers/<id>/` 建立
文档，记录事件映射和验证结果。

## 7. 实施顺序

| 阶段 | 内容 | 完成条件 |
| --- | --- | --- |
| 1（已实现） | ShareServer 制品上传、目录和下载 | 通过服务端文档第 8 节第 1 至 4 项 |
| 2（已实现） | GoodBuddy 商店页、下载安装和打包工具，以 Pi 升级跑通全流程 | 自带 Pi 的 GoodBuddy 从商店升级到更高版本并完成对话，可恢复内置版本 |
| 3 | 模型协议下发 | 新旧版本组合均可用 |
| 4 | Codex | 通过接入规范验收 |
| 5 | OMP | 同上 |
| 6 | Claude Code | 同上 |

阶段 4 至 6 相互独立。如果用户主要使用 Chat Completions 模型，OMP 应先于 Codex，且不依赖阶段 3。

## 8. 验收

- 安装：三种新 Runtime 对全新安装和升级用户均默认未安装；安装、更新、卸载、重启后状态正确；回答进行中不能卸载，空闲时可以。
- Pi：从商店升级后重启仍使用新版本；恢复内置版本；GoodBuddy 升级后自带版本更高时改用自带版本；升级失败时
  原版本仍可用；会话历史保留。
- 下载：ShareServer 地址和外部地址各一次；断网续传、取消、校验失败、磁盘不足时有明确提示，原版本仍可用。
- 权限：未注册、匿名注册和账号注册的设备看到的条目与 ShareServer 设置一致。
- 平台：Windows x64、macOS arm64、Linux x64 安装后可启动；在 Windows 上打包的 macOS 和 Linux 包有可执行
  权限。
- 对话：每种 Runtime 用真实模型验证多轮、工具、取消、Todo、子代理和问答，限制请求次数；结束后没有残留
  进程。结果写入 Runtime 文档和[能力矩阵](../capability-matrix.md)。
