# 直连模型 Agent 能力

通用规范与接入契约见 [Agent Runtime](../../README.md)。本目录维护直连模型的接入设计与验证证据。

本目录是 GoodBuddy“直连模型 Agent 能力”的唯一文档入口。本功能为直连文本模型补齐
高效工作区搜索、分页读取、补丁编辑、跨平台进程执行和编程 Subagent，使其能够完成
“搜索、读取、修改、运行、验证”的开发闭环，同时避免向已经拥有原生 Shell 或 Agent
能力的 Runtime 重复注入工具。

## 文档导航

| 文档 | 权威职责 |
| --- | --- |
| [PRD](./prd.md) | 用户问题、产品范围、功能需求、非目标和产品验收 |
| [User Stories](./user-stories.md) | 本机开发、失败恢复、委派和 Runtime 边界场景 |
| [功能逻辑](./logic-design.md) | 能力矩阵、不变量、状态转换、继承规则和失败结果 |
| [UI 设计](./ui-design.md) | 设置能力目录、聊天活动、Subagent 状态和无障碍行为 |
| [技术设计](./technical-design.md) | Main 服务、工具契约、平台适配、Subagent、生命周期和测试 |
| [功能进度](./progress.md) | 当前实现事实、待实施阶段、阻塞项和验证证据 |

## 术语

| 术语 | 定义 |
| --- | --- |
| 直连模型 | Runtime provider 为 `model`、由 GoodBuddy 直接调用模型协议的文本模型 |
| 进程执行 | GoodBuddy 在当前执行空间启动一个前台 Shell 命令并返回有界结果 |
| 工作区搜索 | 通过安装包内置 ripgrep 搜索内容或列出文件，接受原生参数并返回原生输出及退出码 |
| 工作区补丁 | 通过 `*** Begin Patch` 格式新增、修改或删除工作区文本文件 |
| 输出续读 | 通过 `output_read` 分页读取当前会话保留的搜索、进程或 Subagent 输出 |
| 平台 Shell | Windows 上的 PowerShell，macOS/Linux 上的 Bash 或 POSIX Sh |
| 编程 Subagent | 由直连模型临时委派、使用直连模型 Runtime 执行一个有界子任务的执行者 |
| 父请求 | 发起进程调用或 Subagent 委派的当前直连模型请求 |
| 子任务 | 父请求内部的一项委派工作，对应 Job/Subjob 语义，不是新的顶层 Task |

Task、Job、Subjob、Run 和 Subagent 的对象关系以
[Task 与 Job 统一领域模型](../../../features/task-and-job/task-and-job-model.md) 为准。本功能不重新定义
这些对象。

## 功能边界

- `workspace_rg`、`workspace_read_text`、`workspace_apply_patch`、`process_execute`、
  `subagent_delegate` 和 `output_read` 是 GoodBuddy 直连模型内置工具，不是外部 MCP。
- 直连文本模型的普通问答、工具轮次和上下文摘要会在尚无可见输出时，对可确认请求尚未发出的
  网络错误最多自动重试 3 次；请求超时不重试。
- OpenCode、Continue 和 DeepSeek Harness 继续使用各自原生执行与委派能力。
- 正常请求可使用已注册的搜索、读取、补丁与进程工具；Subagent 继承父请求能力范围。
- 搜索、进程和 Subagent 的长输出返回预览与续读位置，完整内容保留到所属会话或 Runtime 释放。
  可续读当前会话已取得的输出，详见 [输出契约](./technical-design.md#43-输出边界)。
- 使用当前执行空间账号权限，不增加第二套工具审批或权限档位。
- 支持本机 Windows、macOS 和 Linux，以及提供 `workspace/model-tools` 能力的 SSH Agent。
  远端直连的模型循环仍在桌面，文件和命令在 Host 执行，不回退到桌面工作区。
  当前 Linux x64 验证及待覆盖平台见[进度](./progress.md#2026-10-25-远端直连模型)。

## 相关功能

- [模型连接请求定制](../../../features/model-connections/README.md)：定义连接级 Header/Body、合并优先级和 Runtime 支持矩阵。
- [本机工具环境](../../../features/local-tool-environment/README.md)：为新进程提供 Node、Python 和 PATH。
- [助手工作栏与执行空间](../../../features/assistant-workbar/prd.md)：定义本机/SSH 执行位置和活动归属。
- [远程主机与远程执行](../../../features/remote-host/README.md)：定义当前托管 SSH Runtime 边界。
- [DeepSeek Harness Runtime](../deepseek-harness/README.md)：已经拥有平台 Shell 的独立 Runtime。
