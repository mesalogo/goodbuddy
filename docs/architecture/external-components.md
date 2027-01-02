# 外部大型组件升级清单

本文维护 GoodBuddy 直接依赖、随包分发或承担核心运行路径的外部大型组件。它不是完整的 npm 传递依赖清单；普通传递依赖仍以 `package-lock.json` 为准。

升级前先读取本表对应的 Provider/功能设计和验证记录。只更新版本号、锁文件或下载地址，不视为完成升级；必须重新验证受影响的产品路径、平台制品、许可证和打包结果。

**维护规则**

- **当前版本**填写 GoodBuddy 当前锁定或声明的版本，不填写上游最新版本。
- **锁定位置**必须指向实际控制版本、完整性校验或构建来源的文件。
- **仓库链接**指向上游源码仓库；发布页、协议文档和包地址写在组件专属文档中。
- 发现新版本时，先在“升级候选”中记录版本和是否为 prerelease，再经过兼容性、平台和产品验收后更新“当前版本”。
- Runtime、Cua、原生模块和协议 SDK 的升级必须保留版本、平台、模型/协议路径、真实请求次数、测试结果和清理结果。

## 直接维护的核心组件

| 名称 | 作用 | 当前版本 | 锁定位置 | 仓库链接 | 升级候选/备注 |
| --- | --- | --- | --- | --- | --- |
| Electron | 桌面壳层、Main/Renderer、UtilityProcess | `45.8.3` | `package.json` / `package-lock.json` | [electron/electron](https://github.com/electron/electron) | 涉及窗口、IPC、Node ABI、打包和三平台回归 |
| Electron Builder | 桌面安装包和平台制品 | `26.18.0` | `package.json` / `package-lock.json` | [electron-userland/electron-builder](https://github.com/electron-userland/electron-builder) | 升级需验证 NSIS、MSI/MSIX、DMG、AppImage、资源签名 |
| OpenCode | OpenCode Agent Runtime | `1.19.6` | `package.json` / `.runtime-resources` | [anomalyco/opencode](https://github.com/anomalyco/opencode) | 本地、远程 ACP、MCP、子任务和原生客户端分别复验 |
| Continue CLI | Continue Agent Runtime Host | `1.5.47` | `package.json` / `package-lock.json` | [continuedev/continue](https://github.com/continuedev/continue) | Host bundle、配置合并、工具轮次和取消回收需复验 |
| DeepSeek Harness | DeepSeek Harness Runtime 及工具链 | `0.4.0-rc.2`；Cordis `4.3.0` | `package.json` / `package-lock.json` | [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness) | Developer Preview；按 DSH Provider 技术设计的六平台门禁升级 |
| Pi Coding Agent | Pi Runtime SDK/Bundle | `1.7.0` | `src/main/marketplace/runtime-package-lock.ts` | [earendil-works/pi-coding-agent](https://github.com/earendil-works/pi-coding-agent) | 重新运行 Pi 安装、模型协议、工具、取消和历史重建验证 |
| Cua Driver | 本机桌面、窗口、UI Automation、输入和截图 | `0.92.1`（prerelease） | `resources/cua-driver-artifacts.lock.json` | [trycua/cua](https://github.com/trycua/cua) | 已更新六平台制品和 SHA-256；当前仅完成 Windows x64 资源解包、版本和专项测试，其他平台及真实 E2E 待验证 |
| Agent Client Protocol SDK | ACP 类型、客户端和协议适配 | `0.25.1` | `package.json` / `package-lock.json` | [agentclientprotocol/agent-client-protocol](https://github.com/agentclientprotocol/agent-client-protocol) | `2.16.1` 已移除 `AgentSideConnection` 和 `ClientSideConnection`，升级时需同时适配桌面端、Harness 和远程 Agent 并验证握手、工具与取消 |
| Model Context Protocol SDK | MCP Client/Transport/协议调用 | `1.32.3` | `package.json` / `package-lock.json` | [modelcontextprotocol/typescript-sdk](https://github.com/modelcontextprotocol/typescript-sdk) | 当前已是项目直接依赖的目标版本；仍需覆盖内置、自定义、HTTP/SSE、stdio 和图片结果边界 |
| Model SDK（Pi AI 间接依赖） | OpenAI、Anthropic、Google 模型请求 | OpenAI `7.59.0`；Anthropic `0.129.0`；Google `3.6.1` | `node_modules/@earendil-works/pi-ai/package.json` / `package-lock.json` | [pi-ai](https://github.com/badlogic/pi-mono) | 上游最新版本不能单独替换：Pi AI 以精确版本管理它们；需先升级 Pi AI 或验证 npm override，避免只提升根项目孤立副本 |
| Playwright | 受管浏览器和 Electron 页面自动化 | `1.66.1` | `package.json` / `package-lock.json` | [microsoft/playwright](https://github.com/microsoft/playwright) | 浏览器版本、CDP、上传/下载、对话框和后台输入需复验 |
| node-pty | 终端 PTY 和命令交互 | `1.1.0` | `package.json` / `package-lock.json` | [microsoft/node-pty](https://github.com/microsoft/node-pty) | 涉及 Electron 原生 ABI、Windows ConPTY 和 Linux/macOS PTY |
| Koffi | Main 进程原生 API FFI | `3.6.0` | `package.json` / `package-lock.json` | [koffi-dev/koffi](https://github.com/Koromix/koffi) | 需验证三平台原生调用、预构建模块和 Electron ABI |

## 相关组件的权威文档

- Runtime 总接入规范：[`docs/agent-runtime/README.md`](../agent-runtime/README.md)
- Runtime 能力矩阵：[`docs/agent-runtime/capability-matrix.md`](../agent-runtime/capability-matrix.md)
- Pi 版本和验证：[`docs/agent-runtime/providers/pi/progress.md`](../agent-runtime/providers/pi/progress.md)
- DeepSeek Harness 版本和验证：[`docs/agent-runtime/providers/deepseek-harness/technical-design.md`](../agent-runtime/providers/deepseek-harness/technical-design.md)
- Cua Driver 选型和验证：[`docs/features/computer-control/cua-driver-research.md`](../features/computer-control/cua-driver-research.md)、[`docs/features/computer-control/progress.md`](../features/computer-control/progress.md)
- 远程 Runtime 锁定：[`remote-runtime-lock.json`](../../remote-runtime-lock.json)

## 升级记录模板

每次候选升级至少记录：

```text
组件：
当前版本：
目标版本：
版本类型：stable / prerelease
上游仓库与 release：
变更摘要：
受影响的 GoodBuddy 路径：
锁文件、制品和完整性校验：
运行的测试与真实请求次数：
平台范围：
未验证范围：
结论：保留 / 升级 / 回退
```
