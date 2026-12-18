# 主机管理实施进度

本文只记录主机管理与云环境管理（[PRD](./prd.md) FR-RH-1 至 FR-RH-6）的已验证实现事实。现有 SSH、Agent 和 Runtime 的历史验证见[技术设计](./technical-design.md)和[执行清单验证记录](../../agent-runtime/validation/remote-checklist.md)。

## 2026-10-13 一期：主机管理迁入应用中心

提交：`05838d2c feat(hosts): move host management into the Hosts application`。

### 已完成

| 范围 | 对应需求 | 实现事实 |
| --- | --- | --- |
| 应用入口 | FR-RH-1 | 应用中心、应用菜单和常驻侧栏新增“主机管理”，打开独立工作页面；应用标识 `remote-hosts`，默认排在末尾、不常驻 |
| 远程能力开关 | FR-RH-1、FR-RH-6 | 开关移到“主机管理 > 应用设置”，沿用 `remoteProjectsEnabled`，Main 校验不变；远程能力关闭时页面仍可打开并就地启用 |
| Agent 离线包 | FR-RH-1 | 从“平台功能 > 远程项目”迁到主机管理的“Agent 离线包”页签；远程能力关闭时仍可管理 |
| 设置中心 | FR-RH-1 | 删除“主机与远程执行”分类和“平台功能 > 远程项目”页签，无重复入口 |
| 主机列表 | FR-RH-2（部分） | 名称或地址搜索；多台主机默认收起为一行，显示验证、执行环境和关联项目徽标；编辑、删除在卡片头部；版本信息改为表格 |
| 配置迁移 | FR-RH-6 | 已保存的导航顺序和常驻偏好保留，新应用追加到末尾；远程能力开关值、主机、凭据、Host Key 和项目引用不变 |
| 应用设置 | — | 各应用设置中的开关统一靠右对齐，包括带说明图标的开关 |

### 验证

- `npm run typecheck` 通过；改动文件的 `eslint` 无问题。
- 下列测试 9 个文件、265 项全部通过：`SshHostsSettingsSection`、`RemoteHostsPage`、`AgentPackageInventoryPanel`、`ApplicationCenter`、`ApplicationMenu`、`SettingsPanel`、`settings-categories`、`application-settings-store`、`goodbuddy-config-contracts`。
- 存储测试覆盖：已发布的五应用完整顺序在远程能力开启和关闭两种情况下升级，新应用追加到末尾且常驻为否，重新读取后不变。
- `App.test.tsx` 350 项中有 8 项失败，均为流式消息与持久化终态收敛用例。在改动前的提交 `b22be514` 上单独运行这 8 项同样失败，与本次改动无关。

### 未验证与剩余工作

- 尚未在真实运行的应用中检查主机列表、离线包页签和应用设置开关对齐，也未覆盖深色主题和窄窗口；以上界面行为目前只有组件测试。
- 尚未连接真实主机执行添加、验证、安装和创建远程项目的完整流程。
- 未实现：列表与详情两栏、来源与连接状态筛选、关联项目页签（FR-RH-2 其余部分），云环境管理和平台适配器（FR-RH-3 至 FR-RH-5）。

## 2026-12-17 工具运行位置标注

### 已完成

- 共享定义 `src/shared/tool-location.ts`：运行位置分为本机（`local`）、可远程（`anywhere`）、跟随项目（`project`）。内置 MCP 与直连模型工具组在共享定义中声明位置；自定义 MCP 由 `customMcpServerLocation` 判定（stdio 为本机，HTTP/SSE 为可远程，回环地址为本机）。
- MCP 设置四个分类和连接器卡片在名称旁显示位置标签，分类标题旁提供说明；样式与文案见 [UI 设计规范](../../../UI-DESIGN.md)。
- 当前分类：电脑操作、内置浏览器、Obsidian 为本机；知识库、笔记、Story Graph、GoodBuddy 配置、生图、联网搜索为可远程；工作区文件、开发工具为跟随项目。

### 验证

- `tool-location.test.ts` 覆盖全部内置项的位置与自定义 MCP 判定；`McpSettingsSection.test.tsx` 覆盖四个分类的标签与说明内容。
- 用临时预览页（真实样式、模拟数据）在 Edge 无头模式截图核对：中文浅色四个分类、自定义 MCP 说明浮层、英文深色、连接器卡片均显示正常。尚未在完整 Electron 应用中查看。

### 剩余工作（标签只表达工具性质，下发行为尚未按位置收敛）

代码核查结果（2026-12-17，只读）：

- ~~远程项目中的直连模型仍会获得本机工具~~（已于同日修复，见下节）：电脑操作、内置浏览器、Obsidian、自定义 stdio MCP 都在桌面启动。`getResolvedMcpServers` 与 `getEnabledBuiltinMcpServerIds`（`src/main/capabilities/capability-service.ts`）不感知执行空间。
- ~~远程项目中直连模型的 `save_image` 写入桌面~~（已于同日修复，见下文）：工具说明承诺写入远程主机；远程 OpenCode/Continue 已正确写入远程主机。
- 远程 OpenCode/Continue 只获得生图工具：`ManagedRemoteAcpRuntime.supportsScopedDataTools = false` 使 `grantScopedDataCapability`（`src/main/ipc.ts`）不授予任何内置数据工具，Story Graph 的远程转发因此也无法生效；创建远程 Runtime 时不传自定义 MCP。**2026-12-17 决定暂不处理**：知识库、笔记、Story Graph、企业微信、飞书、GoodBuddy 配置和自定义 MCP 目前只在本地项目及远程项目的直连模型中提供。
- 远程主机上的电脑操作不在范围内。

## 2026-12-17 远程项目不再提供本机工具

### 已完成

- `CapabilityService.getResolvedMcpServers` 与 `getEnabledBuiltinMcpServerIds` 接受 `{ remoteProject }`：远程项目排除位置为本机的内置 MCP（电脑操作、内置浏览器、Obsidian）与自定义 MCP（stdio、回环地址的 HTTP/SSE）。
- 直连模型 Runtime 创建（`src/main/index.ts`）按执行空间传入；SSH 项目因此不再启动本机 stdio MCP 和电脑操作，也不再挂载内置浏览器。
- 对话请求与任务执行的请求级授权（`src/main/ipc.ts`）按项目执行空间传入，SSH 项目不再授予 Obsidian 与内置浏览器。
- “本机”标签说明补充“远程项目中不提供”。

### 验证

- `capability-service.test.ts`：自定义 stdio、HTTP、回环 SSE 在远程项目中只保留 HTTP；内置项在远程项目中只去掉 Obsidian、内置浏览器和电脑操作；电脑操作不进入远程项目。
- `ipc.test.ts`：本地请求以 `remoteProject: false`、SSH 项目的直连模型请求以 `remoteProject: true` 查询内置 MCP。
- 未在真实 SSH 主机上运行。

## 2026-12-17 远程项目中直连模型的 save_image 写入远程工作区

### 已完成

- 远程项目中，直连模型的 `save_image` 改由 `RemoteModelTools.saveImage` 处理：Desktop 读出图片字节，经已有的工作区管理动作（创建目录、创建文件、分块导入、删除、移动）写入远程项目。远程 Agent 已具备这些动作，无需更新 Agent 包或协议。
- 写入范围限定为远程项目根目录内的绝对路径；工具说明会附上项目根目录。缺失的上级目录自动创建。字节先写入同目录的暂存文件，完整上传后再移到目标位置；`overwrite=false` 时已有文件保留。
- 远程 OpenCode/Continue 仍可写入远程主机任意绝对路径（由远程 Agent 自身写入），两条路径的写入范围因此不同。

### 验证

- `remote-workspace-access.test.ts` 用 Agent 实际执行的 `manageWorkspace` 对临时目录验证：创建多级目录、已存在时拒绝、覆盖写入、上级不是目录时失败，且不残留暂存文件。
- `remote-model-tools.test.ts` 覆盖路径限定、格式校验与返回的远程路径；`model-tool-provider.test.ts` 覆盖远程项目中 `save_image` 的说明、改道与无字节读取能力时不提供该工具。
- 未在真实 SSH 主机上运行。
