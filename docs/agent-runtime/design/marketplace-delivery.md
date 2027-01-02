# Runtime 应用市场交付方向

> 2026-12-29：Codex、Claude Code 和 OMP 通过 ShareServer 商店在线下载，不做签名，见
> [Runtime 商店交付](./runtime-store.md)。该决定取代本文中的签名目录方案，以及 Claude Code “不托管下载”
> 的评估。Pi 和 DeepSeek Harness 仍按下文“归档 Runtime”随安装包提供；Pi 另可从商店或离线包升级到
> 更高版本（2026-12-30 已实现），不再受下文“导入包须与自带版本一致”的限制。Skill 和 MCP 也可从商店安装。“应用中心”已改名为“商店”，现行界面以该文
> 第 3 节为准。

## 决策与范围

2026-10-25，用户确定将 OpenCode v2 和 Factory Droid 纳入未来应用市场的交付范围。
用户可以在市场中按需下载，也可以手动导入本地运行资源。GoodBuddy 主安装包不默认携带
这两个 Runtime 的完整运行资源，避免未使用它们的用户承担下载与磁盘开销。

OpenCode v2、Factory Droid、Codex、Claude Code 和 OMP 的后续市场范围仍按本文件的规划部分维护；已经交付的商店、Pi 升级、Skill 和 MCP 安装以[Runtime 商店交付](./runtime-store.md)为当前事实来源。

本文中的“规划”仅指尚未实现或尚未纳入当前产品的范围。统一执行与能力验收仍以
[Agent Runtime 接入规范](../README.md)为准；已实现的安装、升级和商店行为不应再按本文件早期评估段落理解。

## 用户流程

- 在线使用：打开应用市场，选择 Runtime 和目标执行 Host，查看适配版本、平台、下载量与
  安装占用，执行下载和安装；安装成功且兼容检查通过后，可在现有 Runtime 选择器中使用。
- 手动导入：在同一市场入口选择本地运行资源，检查平台、架构、版本及所需文件后完成安装。
  内网离线导入须包含运行所需依赖，启动聊天时不再临时从 npm 下载。
- 已有安装：保留检测或指定已有可执行文件的方式，由同一安装管理入口展示可用状态，
  不要求用户重复下载。用户自行安装的原文件不由 GoodBuddy 删除。

应用市场负责获取和管理运行资源；模型选择、全局 Skills/MCP 启停与 Runtime 分配仍在现有
设置中完成。下载成功只表示资源已取得，必须通过启动检查和产品路径验收才能声明可用。

## 资源与生命周期

安装按实际执行 Host 管理；远程使用时资源应位于对应 Host，桌面无需再装一份执行二进制。
同一 Host 的多个项目共享安装，会话的配置、历史和任务归属保持独立。

主包保留必要的接入和管理代码。SDK、插件及其他依赖是否随可选资源交付，按各 Runtime 的
最终宿主方案和构建测量确定；不承诺主包零增量，也不预先固定 SDK 必须捆绑主包。
OpenCode v2 的进程内 SDK 仍需遵循既有 Main 调度与受控执行进程边界。

市场使用经过适配验证的精确版本组合，并沿用已有下载源和资源管理机制。更新不替换正在
使用的文件，旧进程释放后再清理闲置版本。卸载运行资源保留用户聊天历史，不删除用户提供
的原文件；运行中的会话和后台任务须先完成或显式停止。

市场下载与手动导入共用兼容检查及启动验证。包格式、SDK 装载方式、目录布局和完整市场
UI 留待实现设计确定，本次不新增通用插件框架或独立更新协议。

## OpenCode v2 调研基线

2026-10-25 核对官方 npm、GitHub 标签和文档：

| 项目 | 当前仓库 | v2 候选 |
| --- | --- | --- |
| CLI | `opencode-ai@1.19.3` | `@opencode/cli@2.1.4` |
| SDK | `@opencode-ai/sdk@1.19.3` | `@opencode/sdk@2.1.4` |
| Plugin | `@opencode-ai/plugin@1.19.3` | `@opencode/plugin@2.1.4` |

旧包 `opencode-ai` 的 latest 为 `1.19.4`，新包使用独立发布线。现有代码中的
`@opencode-ai/sdk/v2` 是旧包的客户端入口，不代表已接入 OpenCode 2。
新版 SDK 文档描述进程内宿主、异步事件流和持久数据库配置；默认内存数据库需要在接入时
改为明确的持久化方案。上述是上游文档证据，尚未完成 GoodBuddy 实机兼容验证。

来源：[v2 安装文档](https://opencode.ai/v2/docs/)、
[v2.1.4 源码](https://github.com/anomalyco/opencode/tree/v2.1.4)、
[SDK 说明](https://github.com/anomalyco/opencode/blob/v2.1.4/packages/sdk/README.md)。

2026-12-03 用户确定：**Continue 保持内置不变，Pi 作为应用市场的第一个 Runtime**。
实施方案见下文“首个市场 Runtime：Pi”。

## 首个市场 Runtime：Pi

**2026-12-12 改为随安装包内置**（用户决定，取代 12-03 的“不随主包、按需下载”）。理由：Pi 安装后
只有 17.13 MiB，安装包只增加约 3.5 MiB（7z 估算），内置后开箱即用，离线和内网也不需要先下载。

**2026-12-13 改为归档交付**（用户决定）：Pi 与 DS Web 采用同一套归档 Runtime 机制，安装包不再写入
Pi 的 892 个散文件。

- 构建：`build/pi-resources.cjs` 在 electron-builder `beforePack` 中运行，用现有 `downloadPackage`
  （npm 缓存 + sha512 校验）取 `runtime-package-lock.ts` 中锁定的 tarball，裁剪后由
  `build/runtime-archive-pack.cjs` 打成 `.runtime-resources/marketplace/pi/pi.tar.zst` 和
  `runtime-archive.json`。锁文件与这两个脚本不变时复用（`ready.json` 记录源文件哈希，不进安装包）。
  `extraResources` 复制到 `resources/runtimes/pi/`。
- Pi 宿主 bootstrap 加入 `asarUnpack`，打包后从 `app.asar.unpacked` 启动，与 DSH 宿主一致。
- 运行：安装或首次使用时解压到 `userData/runtimes/pi/versions/<version>`，之后复用；归档 sha512 变化时
  重新解压。`userData/runtimes/pi/agent` 等 Pi 状态在版本目录之外，卸载时保留。
- 安装状态和商店操作见下文“归档 Runtime”，Pi 与 DeepSeek Harness 相同。
- `build-release.cjs` 校验产物中有 Pi 归档清单，且归档大小与清单一致；便携版同样检查这两个文件。

以下为 12-11 的市场按需安装实现与原方案，保留作历史参考。

## 归档 Runtime：Pi 与 DS Web（DSH）

DS Web 依赖 773 个 npm 包、嵌套版本和目标平台原生模块，无法像 Pi 那样按锁定 tarball 安装，
因此在构建机准备好后随安装包附带一个 `resources/runtimes/dsh/dsh.tar.zst` 和
`runtime-archive.json` 清单（打包与解压细节见
[原生客户端设计](./native-client.md)）。Pi 使用相同格式（`resources/runtimes/pi/pi.tar.zst`）。
两者在商店中各有一张卡片，界面见[商店页](./runtime-store.md#3-商店页)：

- 安装状态：由 `userData/runtimes/<id>/uninstalled` 标记决定。没有标记且 GoodBuddy 自带归档即为
  “已安装”（`source: bundled`），首次使用时才解压。**升级用户**（已有 `assistant.sqlite`）默认已安装，
  无需操作；**全新安装**启动时为两个 Runtime 写入标记，默认未安装。
- 安装：解压自带归档并删除标记，完全离线；卸载：先关闭空闲进程，有回答进行中或终端打开时阻止；删除版本目录并写入标记，
  Pi 状态、DS Web 历史和设置保留。卸载状态跨重启保留。
- 未安装的 Runtime 不出现在默认 Runtime 选择和对话、项目 Runtime 选择器中；已保存为该 Runtime 的
  项目、会话或全局默认在解析时回退（原因 `uninstalled`），并提示到商店安装。Main 和 Renderer
  使用同一个 `runtime-selection-contracts.ts` 解析。
- 安装来源记为 `bundled`、`store` 或 `offline`。未自带归档时（如裁剪过的安装包）可离线导入，Pi 还可从商店安装。
  “卸载”先弹出确认对话框，默认聚焦“取消”，Escape 只关闭确认框。
- 导出：把自带的清单和归档打成不压缩的 tar，扩展名仍为 `.gbruntime`。
- 导入：只接受顶层的 `runtime-archive.json` 和 `*.tar.zst`，按清单校验后安装；DeepSeek Harness
  导入包的版本和 sha512 必须与自带归档一致，没有在线下载；Pi 可导入更高版本，见[Pi 升级](./runtime-store.md#pi-升级)。

**2026-12-11 已实现（M1–M3），2026-12-13 已由上文归档交付取代**。当时的实现：没有签名目录和
`.gbruntime` 资源包发布流程；GoodBuddy 主包锁定上游 npm tarball 的版本与 sha512，直接从 npm 官方源
或 npmmirror 下载，离线包是这些 tarball 的 zip。在线下载、zip 离线包和安装自检均已移除。下文保留为原方案。

### 为什么从 Pi 开始

| 条件 | Pi 1.7.0 | 对比 Droid／OpenCode v2 |
| --- | --- | --- |
| 资源形态 | 纯 JS bundle＋WASM，单一跨平台包 | 按平台的原生二进制 |
| 下载量 | 约 3.5 MiB（7z），安装后 17.13 MiB | Droid 约 283 MiB |
| 许可 | 全部 MIT／Apache-2.0，可由 GoodBuddy 镜像分发 | Droid 需核实分发条件 |
| 宿主 | 复用 Electron UtilityProcess，无需另带 Node | 需管理外部可执行文件 |
| 已有证据 | SDK 宿主探针确定性 15 项、真实模型 7 项通过 | Droid 协议测试通过，未产品接入 |

依赖许可：`pi-coding-agent`、`jiti`、`typebox`、`quickjs-wasi` 为 MIT，`photon-node` 为
Apache-2.0。包内含 `photon_rs_bg.wasm`、`quickjs.wasm`，以及 `quickjs-wasi` 下若干 `.so`
文件；实现前须确认这些 `.so` 是 WASM 模块而非原生库（macOS 主进程以
`allowLoadingUnsignedLibraries:false` 启动 UtilityProcess，原生库会被拒绝）。

Pi 以最小代价验证完整的“市场 → 下载 → 校验 → 安装 → 选择 → 运行 → 更新 → 卸载”链路，
格式从一开始保留按平台目标的字段，之后 Droid、OpenCode v2 复用同一套安装层。

### 可复用的现有机制（2026-12-03 源码核对）

仓库没有通用下载器，但远程 Agent 包管理已有几乎完整的安装流水线：

| 现有机制 | 位置 | 复用方式 |
| --- | --- | --- |
| 签名目录、镜像／GitHub 双下载源 | `src/main/remote-agent/agent-package-manager.ts`（目录加载、Ed25519 验签、`updateSource`） | 抽出通用部分，新增 `runtime` 目录类型；沿用 `resources/agent-release-keys.json` 与吊销列表 |
| 下载、限长、sha256、`.partial` | 同上 `#downloadArchive`；`model-download-transport.ts` 的 HTTPS 与重定向白名单 | 直接复用 |
| 暂存 → 原子发布 → 回滚 → 清理旧版本 → 租约 | `#installArchive`、`#publishInstalled`、`#removeOtherVersions`、lease 计数、启动时清理中断产物 | 泛化后复用 |
| 离线导入／导出 | 同上 import/export | 复用，供内网部署 |
| 进度与状态 UI | `AgentPackageInventoryPanel.tsx`、`agent-package-contracts.ts`（`not-downloaded/verified/invalid`、`updateAvailable`、四阶段进度） | 作为市场条目的模板 |
| 安装状态持久化 | `runtime-extension-store.ts`（`store.json`＋变更日志） | 参照其崩溃安全写法 |
| UtilityProcess 宿主 | `deepseek-harness-utility-launcher.ts`、`forkDeepSeekHarness`（`index.ts`） | 已接受任意绝对入口路径，下载目录可直接使用 |
| 可用性展示 | `runtime-discovery.ts` `detectRuntimeBinary`、`getStatus()` → 设置页 | 新增“未安装”状态与安装入口 |

需要新做的部分：

- 现有下载器都用 `globalThis.fetch`，不走系统代理。市场下载改用 Electron `net.fetch`，
  否则企业代理环境下无法安装；这一项同时修正现有缺口，需单独回归 Agent 包下载。
- 没有断点续传。Pi 只有几 MiB，首版不做；Droid 等大包上市场前补齐。
- 应用中心当前只有内置应用开关，没有安装、版本概念，需要新增 Runtime 分类。
- 设计里的 `stale-runtime-cache-cleanup.ts` 当前未在生产中调用，市场版本清理不依赖它。

### 资源包与目录

- 构建：新增 `build/marketplace-runtime-package.cjs`，从 npm 下载固定版本并按
  `package-lock` 校验 sha512，裁剪为探针验证过的文件集合，生成 `manifest.json`
  （逐文件 sha256、包 ID、版本、适配的宿主协议版本、平台 `universal`），用发布私钥签名，
  打包为 `.gbruntime` 压缩档。发布到 OSS 镜像与 GitHub Release，与 Agent 包同一流程。
- 目录：签名的 `runtime-catalog.json` 列出每个 Runtime 的已验证版本、下载地址、大小、
  sha256、最低 GoodBuddy 版本与宿主协议版本。目录只列 GoodBuddy 已测过的精确组合，
  不跟随 npm latest。
- 本地布局：`<userData>/runtimes/<id>/<version>/`（只读资源）；Pi 的 `agent/`、`sessions/`
  放在 `<userData>/runtimes/pi/` 下、版本目录之外（与 Pi 技术设计一致），卸载资源时保留。
  便携版 userData 位于 exe 旁，路径随之移动。
- 适配代码在主包：Pi 的 UtilityProcess 宿主、协议和 `PiRuntime` 随 GoodBuddy 构建；市场
  只下发 Pi 本身。宿主协议版本不匹配时，条目显示“需要更新 GoodBuddy”或“需要更新 Runtime”。

### 用户流程

1. 应用中心新增“Runtime”分类，Pi 卡片显示版本、下载量、安装占用、能力声明（无 Todo、
   子代理、结构化问答）和仅限本地执行。
2. 安装：下载 → 验签与逐文件校验 → 原子发布 → 启动自检（加载 bundle、创建内存会话、
   列出工具，不调用模型）。自检通过才标为“已安装”。
3. 离线导入：选择 `.gbruntime` 文件，走同一套验签和自检。未签名文件拒绝。
4. 选择：Runtime 选择器始终列出 Pi；未安装时显示“未安装”，点选后引导到市场，不报错也
   不回退。已保存为 Pi 的项目、会话、定时任务在卸载后保留选择，执行前提示安装。
5. 更新：目录出现新验证版本时提示，用户确认后下载新版本；运行中的会话继续使用旧版本
   （租约），全部释放后清理旧目录。不自动更新。
6. 卸载：有运行中的 Pi 请求时阻止；删除版本目录，保留会话文件和聊天历史。

### 产品接入改动

在 [Pi 技术设计](../providers/pi/technical-design.md#9-注册改动清单) 的注册清单之外，增加：

| 范围 | 改动 |
| --- | --- |
| 合同 | `src/shared/marketplace-runtime-contracts.ts`：目录、清单、安装状态（`not-installed/downloading/verifying/installed/update-available/incompatible/broken`）、进度 |
| Main | `src/main/marketplace/runtime-install-manager.ts`：由 Agent 包管理抽出的通用下载、验签、发布、租约、导入；`net.fetch` 下载 |
| 解析 | `bundled-runtimes.ts` 增加“已安装 Runtime 注册表”查询，Pi 只从注册表取入口 |
| IPC／preload | `marketplace-runtime:{catalog,install,import,uninstall,progress}` |
| Renderer | `ApplicationCenter.tsx` 新增 Runtime 分类；选择器“未安装”状态与入口 |
| 发布 | 构建、签名、上传 `.gbruntime` 与目录；Agent 包流程复用同一私钥 |

### 分阶段交付

| 阶段 | 内容 | 验收 |
| --- | --- | --- |
| M1 安装层 | 通用安装管理、目录与签名、`net.fetch` 下载、离线导入、Pi 资源包构建 | 下载、断网导入、损坏包、签名错误、中断恢复、更新与卸载的单元与集成测试 |
| M2 Pi Runtime | provider 注册、能力分配上限改为 5、UtilityProcess 宿主、事件映射、模型桥、Skills、MCP 经网关 | 确定性模型集成测试；三种模型协议；取消回收进程树；重启恢复 |
| M3 市场 UI | 应用中心 Runtime 分类、进度、选择器未安装状态 | 真实 UI 从安装到对话、卸载后选择保留 |
| M4 验收 | Windows/macOS/Linux 本地路径、代理环境下载、主包增量与安装占用测量 | 结果写入 Pi 验证进度与能力矩阵 |

### 待定

- MCP 暴露方式：GoodBuddy 网关工具按 `direct` 注册（与探针一致）还是采用 Pi 默认的
  codemode。建议 `direct`，与其他 Runtime 的工具可见性一致。
- 压缩参数：Pi 默认保留最近 20000 tokens，需与 GoodBuddy 压缩策略对齐（Pi PRD D-3）。
- 首版目录是否只放 Pi；Droid 需先确认分发授权，OpenCode v2 需先完成兼容验证。

## Continue、Codex、Claude Code 与内置 Pi 评估（2026-12-02，已被 12-03 决定取代）

保留作为历史评估。2026-12-03 用户确定 Continue 不替换、Pi 进入市场，本节“内置位切换”
相关要求暂不执行；Codex、Claude Code 的市场评估仍可作为后续参考。

2026-12-02 用户提出：Continue、Codex、Claude Code 作为市场 Runtime 由用户自行接入；
内置 Runtime 中以 Pi 替换 Continue。以下为评估，尚未确认或实现。说明：当前全局默认
Runtime 是 OpenCode（`defaultRuntimeSettings.provider`），本方案改变的是“随主包内置的
Runtime 组合”，不改变默认选择。

| Runtime | 版本／许可（npm，2026-12-02） | 市场交付评估 |
| --- | --- | --- |
| Continue | `@continuedev/cli@1.5.47`；当前随包 12.70 MiB | 适配层绑定精确版本并补丁打包代码，可原样作为市场包。已有本地与远程 Host 路径，迁出成本最高 |
| Codex | `@openai/codex@0.173.0`，Apache-2.0 | 许可允许再分发；按平台的原生二进制适合市场下载。宿主协议、模型连接方式及子代理、问答、后台能力本轮未验证 |
| Claude Code | `@anthropic-ai/claude-agent-sdk@0.3.334`，许可见其 README（非开源许可） | 市场只做“识别已有安装／用户导入”，未获授权前不托管下载。只用 API Key 或企业网关，不提供 claude.ai 登录。2026-10 真实模型测试阻塞在网络连接，协议需 Anthropic Messages |
| Pi（内置） | `@earendil-works/pi-coding-agent@1.7.0`，MIT | 见 [Pi 验证进度](../providers/pi/progress.md)；原生工具面与取消、恢复、compact 已在探针中通过 |

替换后用户可见的能力变化：GoodBuddy 当前为 Continue 适配了结构化问答和 Checklist 顶部
清单，Pi 原生没有这两项，按既定原则不补扩展。需要这两项的用户继续使用 OpenCode，或从
市场安装 Continue。

内置位切换前必须处理：

1. 已存的 `provider: 'continue'` 选择（全局、项目、会话、定时任务、队列）在未安装时显示
   “需从市场安装”，不静默改写为 Pi。
2. Agent 包合同（`agent-package-contracts.ts`）、远程托管 Runtime 枚举与
   `remote-runtime-lock.json`、Continue presets、内置 MCP 的 Runtime 分配都包含 `continue`，
   需要支持“已声明但未安装”的状态。
3. 远程 Host 目前通过控制面安装 Continue；Pi 首版只支持本地，切换后远程用户需改用
   OpenCode 或市场 Continue。
4. 统一以同条件构建测量主包增量；Pi 1.7.0 资源比 Continue 多约 4.4 MiB（未压缩）。

Droid 沿用[现有设计和验证记录](../providers/factory-droid/README.md)，已测组合为
Droid `0.245.1` 与 SDK `0.10.0`。市场分发前核实官方资源来源及分发条件。

## 后续验收

实现时验证市场下载、离线导入、已有安装识别、启动、更新和卸载的完整流程，同时覆盖
声明支持的平台和远程 Host。分别测量主包增量、可选下载量、安装占用、启动耗时及内存。
安装层通过后，按统一规范验证聊天、模型、Skills/MCP、问答、Todo、子代理、后台进程、
原生客户端和恢复；Droid 既有协议测试不替代产品端到端验收。
