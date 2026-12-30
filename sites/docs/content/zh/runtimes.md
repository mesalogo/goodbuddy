# 选择 Runtime

Runtime 决定请求由哪条执行路径处理。它与模型连接不同：连接回答“调用哪个模型服务”，Runtime 回答“由谁组织请求、工具和执行空间”。每次请求都会保留可查看的状态、工具活动、取消或失败结果。

## 可选择的 Runtime

| Runtime | 适合场景 | 模型配置 |
| --- | --- | --- |
| 直连模型 | 普通问答、知识检索、图片生成和 GoodBuddy 内置能力 | GoodBuddy 模型连接 |
| OpenCode | 编程 Agent、文件和命令工具、Skills | GoodBuddy 连接或 OpenCode 自有配置 |
| Continue | 使用 Rules、Prompt 预设和编程工作 | GoodBuddy 连接或 Continue 自有配置 |
| DeepSeek Harness | 固定 Host 和兼容插件能力 | GoodBuddy 中使用 API Key 的 OpenAI Chat Completions、OpenAI Responses 或 Anthropic Messages 连接 |
| Pi | 轻量编码 Agent：文件、命令、Skills 和 MCP | GoodBuddy 连接（Chat Completions、Responses 或 Anthropic Messages） |
| Factory Droid（规划中） | 原生会话、后台任务、本地或内网模型、Airgap 编程工作 | 计划将 GoodBuddy 模型配置映射为 Droid BYOK custom model |

先用直连模型完成普通问答或知识检索；需要持续操作项目文件、命令和 Skills 时选择 OpenCode 或 Continue；需要其固定 Host 能力时再选择 DeepSeek Harness。Factory Droid 目前处于设计与验证阶段，计划通过原生 SDK 和本地 daemon 接入 BYOK、问答和会话后台任务；已验证 Todo、Skills/MCP 和后台子代理控制，产品 UI、后台 Shell 独立停止及完整组合仍待接入验证。不同 Runtime 的工具、问答和原生客户端能力可能不同，选择器会显示当前可用项。详见 [Factory Droid Airgap Runtime 设计](https://github.com/mesalogo/goodbuddy/blob/main/docs/agent-runtime/providers/factory-droid/README.md)。

## Runtime 设置

Runtime 的设置都在“商店 → 已安装 → Runtime”页签中，不在系统设置里：

- 页签顶部选择**默认 Runtime**，新对话和未单独设置的项目使用它，选择后立即保存。
- Runtime 分三组列出：**内置**（直连模型、OpenCode、Continue、DeepSeek Harness）、**已安装**（本机已有的可选 Runtime，例如随 GoodBuddy 安装的 Pi）、**可安装**（尚未安装、可下载或导入的 Runtime）。没有内容的分组不显示。
- OpenCode、Continue、DeepSeek Harness 和 Pi 的卡片显示当前使用的版本和来源（随 GoodBuddy 安装、自定义程序或系统中已安装）；直连模型没有独立程序，不显示版本。
- 每个 Runtime 卡片右下角的设置按钮打开它的详情页。OpenCode、Continue 可以选择跟随 GoodBuddy 模型连接或使用自有配置、指定可执行文件；DeepSeek Harness 选择兼容连接；Pi 可以固定一个 GoodBuddy 连接，默认跟随推荐连接；直连模型页只做说明并提供“管理模型连接”的入口。
- 详情页的“保存设置”只保存当前 Runtime 的选项，不会改动模型连接或其他 Runtime。“保存并测试”会先保存，再用当前设置做一次连接测试。
- 输入框 Runtime 选择器底部的“Runtime 设置…”会直接打开当前 Runtime 的详情页。
- 左下角“商店”菜单中，“管理应用与工具”右侧的齿轮按钮直接打开设置页，左侧列出全部应用、连接器和 Runtime。

模型连接、API Key、上下文压缩仍在“设置 → 模型连接”和“设置 → 上下文控制”中管理。删除或改动模型连接后，原来使用它的 Runtime 会自动改回跟随推荐连接或自有配置。

## 从商店安装 Skill

连接 ShareServer 后，左下角“商店”会列出管理员发布的 Skill，点击“安装”即可使用。用匿名方式注册的设备只能看到公开的 Skill，用成员账号注册后还能看到组织内的 Skill。

新安装的 Skill 默认启用，并分配给全部 Runtime。在“商店 → 已安装 → Skills”中可以停用、调整分配、更新或删除。启用的 Skill 会占用对话上下文，用不到的建议停用。如果已有同名的内置或自行添加的 Skill，则不能安装；自行添加的可以先删除再安装。

## 从商店安装 MCP

“商店”也会列出你有权使用的 MCP。先在“设备共享”中注册当前设备，再点击“安装”，不需要填写地址或密钥。新安装的 MCP 默认启用，并分配给全部 Runtime，可在“商店 → 已安装 → MCP”中测试、停用、调整分配或删除。

调用经过 ShareServer。管理员停用 MCP 或收回权限后，它会立即不可用，其他对话功能不受影响。

## Pi 的安装与管理

Pi 随 GoodBuddy 安装包提供，不需要联网下载（占用约 17 MB）。首次安装 GoodBuddy 后，在左下角“商店”中找到 Pi 并点击“安装”，即可在 Runtime 选择器中使用；从旧版本升级的用户无需操作。

连接 ShareServer 后，如果管理员发布了更高版本的 Pi，卡片会显示“更新到”按钮。下载可以取消，下次从断点继续。进行中的回答用原版本完成，下一条消息使用新版本。没有连接 ShareServer 时，可以从卡片的“更多”菜单导入离线包。

“更多”菜单还可以恢复内置版本、导出内置版本的离线包或卸载 Pi。回答进行中或 Pi 终端打开时不能卸载。更新、恢复和卸载都不影响对话历史。

Pi 只在本机项目中运行，使用当前选择的 GoodBuddy 模型连接，模型密钥保留在 GoodBuddy 主进程中。Pi 可以使用分配给它的 Skills、内置 MCP 和自定义 MCP，但没有待办清单、子代理和结构化提问，需要这些能力时请选择 OpenCode 或 Continue。“在终端中打开”会在工作栏新终端页签中启动 Pi 自带的终端界面，使用当前项目目录、模型和分配给 Pi 的 Skills 与 MCP；这是一个独立会话，不接续当前聊天，需要本地工具环境中的 Node 22.19 或更高版本。

## 选择范围和能力

项目设置必须选择具体 Runtime。会话默认跟随项目，也可以在输入框的两栏选择器中为本会话单独选择。模型栏会显示“默认”、具体连接和 Runtime 自有配置，并标明来源。切换 Runtime 后，原来不属于该 Runtime 的模型选择不会被强行沿用。

请求使用当前 Runtime、已启用 Capability、知识库范围、执行空间和当前账号权限。GoodBuddy 不提供 Ask / Execute 模式，也没有一个额外的通用工具审批开关；不支持的能力会明确报告，不会用隐藏模式代替。

## 本地、远程和记录

本地 Runtime 在本机项目执行。远程项目目前使用 SSH Host 上的 GoodBuddy Agent 和受管 Runtime，远程执行的文件、终端和进程使用 SSH 登录账号权限。远程 Agent 不随桌面安装包提供，需要先按[远程项目](./remote.html)准备。

查看请求消息的活动或助手工作栏，可以看到 Runtime、模型连接、工具状态、取消、错误和已保存结果。关闭面板不会自动取消后台请求；停止请求只影响所属请求。请求失败或取消时，已经保存的正文和工具记录会保留。
