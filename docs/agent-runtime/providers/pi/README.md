# Pi Coding Agent Runtime

通用规范与接入契约见 [Agent Runtime](../../README.md)。本目录维护 Pi Coding Agent
（`@earendil-works/pi-coding-agent`）作为 GoodBuddy Runtime 的接入方案与验证证据。

2026-12-11 状态：**Pi 1.7.0 已作为应用市场的第一个 Runtime 接入产品**（本地项目）。
2026-12-12 起 **Pi 随安装包内置**。2026-12-30 起可从商店或离线包升级到更高版本，并可恢复内置版本；内置版本仍为
1.7.0，商店版本为 1.12.0，规则见[商店交付](../../design/runtime-store.md#pi-升级)。Continue 保持内置不变。

## 结论摘要

- 交付：Pi 按锁定的 npm tarball（版本 + sha512）在构建时打成 `resources/runtimes/pi/pi.tar.zst` 归档
  随主包发布，在商店点“安装”时离线解压到 `<userData>/runtimes/pi/versions/<version>/`；全新安装默认未安装，升级用户默认已安装，
  见[技术设计 §8](./technical-design.md#8-打包与安装)。
- 宿主：受控 UtilityProcess 加载 Pi 官方 bundle，由 GoodBuddy 提供模型、设置、会话、Skills 和
  官方 MCP，不读取用户自己的 `~/.pi` 配置。真实凭据只在 Main，经 `net.fetch` 转发。
- 已验证：生产安装路径 + 确定性 11 项、真实 `gpt-6-astra` / Responses 3 项（5 次请求），
  详见[验证进度](./progress.md)。
- Pi 默认没有结构化问答、Todo 和子代理工具；按用户确认的原则，不通过自建或示例扩展补齐。
  跨主回复后台任务、后台命令和远程执行不支持。“在终端中打开”自 2026-12-13 起支持（本地项目、独立会话）。

## 文档导航

| 文档 | 权威职责 |
| --- | --- |
| [产品需求](./prd.md) | 范围、FR 编号、能力声明、交付与 Continue 替换判定 |
| [技术设计](./technical-design.md) | 宿主进程、协议、模型桥、能力映射、打包和代码改动位置 |
| [验证进度](./progress.md) | 上游探针结果、请求统计、体积/启动数据和未验证范围 |

用户场景、状态设计和界面设计暂不单列：Pi 复用现有聊天界面，不生成没有原生数据来源的
顶部待办和子代理条目。OMP 对标只属于扩展可行性讨论，未改变这一接入范围。

## 术语

- **Pi**：earendil-works 发布的开源编码 Agent，MIT 许可，包含 SDK、CLI/TUI 和 RPC 模式。
- **官方 bundle**：包内 `dist/bundle/`，由上游脚本合并生成的 ESM 运行文件，本方案的唯一加载入口。
- **Pi 宿主**：GoodBuddy 启动的 Electron UtilityProcess，持有一个或多个 Pi `AgentSession`。
- **探针扩展**：历史测试通过 `extensionFactories` 注入的问答、Todo、子代理工具；不属于产品方案或 Pi 原生能力。
