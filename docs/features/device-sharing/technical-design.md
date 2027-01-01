# 客户端数字分身接入

执行用户确认的[PS-1 至 PS-6](../../../../goodbuddy-shareserver/docs/features/share-server/persona-sharing-design.md)。遵循[性能原则](../../architecture/performance-principles.md)：按页签加载、不增加启动工作、服务器为已发布配置唯一持久化 owner。

`src/shared/sharing-personas.ts` 定义 Zod 输入及响应、显式 IPC 方法；Main 的 `DeviceSharingService` 复用现有服务器连接和设备凭据，调用 `/api/v1/device-sharing/personas`。来源与 owner 不允许通过配置输入指定，凭据不进入 Renderer。

`DeviceSharingPage` 新增同级页签，复用 PageTabs。`SharingPersonas` 负责局部草稿和表单；`sharing-personas-store` 持有目录、加载及问答状态，通过 `useSyncExternalStore` 订阅，使用刷新代次和请求 ID 排除迟到响应。切换服务器重建视图，卸载取消问答。取消经显式 IPC 到 Main 的 AbortController，再传入真实 fetch。IPC 清理时终止仍在途的分身请求。

不引入第二份本地发布数据库或后台轮询；成功保存后重新读取服务器实际版本。失败保留草稿，版本冲突要求刷新后重新编辑。暂停与撤回使用服务端 revision。文本回答显示完整内容及来源版本标识；当前不是长期会话，也不调用本地 Runtime 或远程 Agent。

新界面复用 `.field`、共享按钮、PageShell 和通知机制；阻断加载与问答错误保留在上下文，保存成功通过应用通知显示。表单显示服务器地址、来源与服务器托管语义。可选知识只能选服务端已授权资料，匿名设备不展示成员知识。

真实联调复用 `tests/device-sharing.electron.test.ts`，设置 `GOODBUDDY_SHARING_SERVER_ROOT`、`GOODBUDDY_SHARING_TEST_HOST` 和 `GOODBUDDY_SHARING_MODEL_ENV` 后，经真实 UI、Preload、Main、HTTP 和模型提供商验证发布／问答／撤回。隔离目录在 `temp/device-sharing/`，测试 finally 清理。

多 Skill 与外部知识库遵循 [PS-12 至 PS-18](../../../../goodbuddy-shareserver/docs/features/share-server/persona-sharing-design.md#2026-12-24-补充多-skill-与外部知识库)：草稿含 `skillVersionIds`（按选择顺序，先选优先）和 `knowledgeBaseIds`，只能选服务器目录返回的项；本地外部知识库配置与凭据不上传。回答显示本次加载的 Skill、引用片段和检索失败的知识库；`@` 回复把知识库文档和失败原因并入来源列表。输入 Schema 保持 strict，服务器响应忽略未知字段。需要同期版本的 ShareServer。

# 对话中 @ 数字分身（客户端）

实现 [FR-M8](./prd.md#fr-m8-在对话中--数字分身) 与[对话 @ 分身规则](./logic-design.md#fr-m8-对话--分身规则)。

- **候选**：`persona-reference-store.ts` 由 Composer 创建，首个订阅者（菜单打开）触发 `sharing.getPersonas()`，
  以加载代次丢弃迟到响应；`ExternalReferenceMenu` 通过 `useSyncExternalStore` 读取并本地筛选。App 仅在
  `isApplicationEnabled(settings, 'device-sharing')` 时把 `persona` 放入引用来源。
- **消息格式**（`external-references.ts`）：用户消息内容为 `正文\n\n由数字分身直接回答（用户用 @ 选择；不经过 Runtime）：\n1. 分身「名称」 personaId: ID`。
  `personaPrompt` 生成并校验，`personaMessage` 只解析完全一致的页脚，`referencedMessagePresentation` 返回正文与
  `persona`，`personaRetryDraft` 还原含引用块的草稿。回复消息的 `expert` 为 `{ kind: 'persona', id, name }`
  （`conversationMessageExpertSchema`，按原样保存在消息元数据中，无迁移）。
- **派发**：`App.submit` 照常调用 `conversationQueue.enqueueUser`；收到派发且内容带分身页脚时调用
  `persona-reply.ts` 的 `dispatchPersonaReply`，不调用 `agent.run`。它先 `saveLocal` 提问和等待中的回复，再调用
  `agent.runPersona`，最后更新回复、调用 `releaseConversationQueueAfterRun`。
- **IPC**：`agent:run-persona`，输入 `agentPersonaRequestSchema` `{ requestId, conversationId, queueItemId, personaId, message ≤ 8000 }`，
  返回 `completed { answer }`、`failed { message }` 或 `cancelled`。Main 按 `agentRun` 的规则核对队列预留，
  `leaseActiveRequest` 登记活动请求后完成队列项，再以该请求的 `AbortSignal` 调用
  `DeviceSharingService.chatPersona(input, signal)`。`agent:cancel` 中止同一控制器；`DeviceSharingService` 的 125 秒超时保持不变。
  `registerIpcHandlers` 通过最后一个参数 `getDeviceSharingService` 取得服务。
- **验证**：`persona-reference.test.ts`、`ExternalReferences.test.tsx`、`ChatTimeline.test.tsx`、`App.test.tsx`（persona replies）、
  `ipc.test.ts`（persona replies）、`assistant-contracts.test.ts`、`assistant-database.test.ts`、`runtime-history.test.ts`；
  真实 App E2E `tests/persona-mention.electron.test.ts` 默认用测试内 ShareServer 桩（含停止），设置
  `GOODBUDDY_SHARING_SERVER_ROOT`、`GOODBUDDY_SHARING_TEST_HOST`、`GOODBUDDY_SHARING_MODEL_ENV` 时改用隔离的真实 ShareServer 与真实模型。

# 模型配置下发（客户端）

实现 [FR-M7](./prd.md#fr-m7-模型配置自动下发) 与[下发规则](./logic-design.md#fr-m7-模型配置下发规则)。
服务端接口为 `/api/v1/device-sharing/` 下的 `heartbeat`、`model-configs`（含 `revision`、
`gatewayKeyActive`）、`gateway-key`、`receipts`；心跳响应可含 `checkIntervalSeconds`。全部由设备发起，服务器不回连设备。Zod 响应定义在 `src/shared/device-sharing-contracts.ts`。

- **Owner**：`DeviceSharingService`（Main）负责定时器、单次运行、HTTP 和回执；`RuntimeSettingsStore.applyManagedModelProfiles`
  在设置队列内一次写入全部新增、更新、删除及引用修复，返回逐项错误。设备网关密钥只作为受管连接的
  加密 `apiKey` 保存，不写入共享设置文件、日志或 Renderer。
- **持久化**：`device-sharing-settings.json` 仍为 `version: 1`，新增可选
  `modelDistribution: { serverUrl, appliedRevision?, modelProfileIds }`；旧文件照常读取。最近一次运行
  结果只保存在内存，重启后首次检查在修订未变时读取一次 `model-configs` 重建显示，不再申请密钥。
- **生命周期**：`src/main/index.ts` 创建服务后调用 `startDistributionSync()`（立即检查，每次检查结束后按服务器
  `checkIntervalSeconds` 设置下一次 `unref` 定时器，默认 60 秒）；IPC `sharing:distribution-check` 调用
  `checkDistributionNow()`，与定时检查共用单次运行，心跳失败时拒绝并带原因；退出清理阶段调用 `stopDistributionSync()`，清除定时器、中止在途请求并等待运行结束。
  受管连接有变化时回调执行 `reconfigureRuntimes()` 并修复会话 Runtime 选择，与保存模型设置一致；
  回调失败记入状态，不回滚已保存的连接。
- **IPC**：`sharing:distribution-status` 返回当前地址的最近结果或 `null`；Main 通过
  `sharing:distribution-changed` 推送变化。Renderer 的 `sharing-distribution-store` 订阅推送并读取
  初始值，推送优先于较早的读取。旧的手动 `model-configs`／`model-import` IPC 已删除。
- **验证**：`device-sharing-service.test.ts` 用本地 HTTP 假服务覆盖应用算法；
  `runtime-settings-store.test.ts` 覆盖受管连接写入与删除；`DeviceSharingPage.test.tsx` 覆盖只读状态。
  真实链路复用 `tests/device-sharing.electron.test.ts`，需要已实现上述接口的 ShareServer。

# 受控远程任务（客户端）

实现 [FR-M9](./prd.md#fr-m9-shareserver-受控远程任务) 与[任务规则](./logic-design.md#fr-m9-受控远程任务规则)。ShareServer 管理员任务复用模型配置心跳，不增加 GoodBuddy 的入站监听或独立任务数据库。协议响应定义在
`src/shared/device-sharing-contracts.ts`：心跳的可选 `tasks` 最多 100 项，设备执行后向
`/api/v1/device-sharing/task-receipts` 提交 `{ results: [{ taskId, status, result? }] }`。

- `DeviceSharingService` 用 `X-GoodBuddy-Remote-Tasks` 声明支持的操作，商店服务就绪后再加入三项安装操作。`checkDistribution()` 在普通配置同步前执行任务，按 JSON 的 UTF-8 字节数拆分回执，每次不超过 256 KiB，单项摘要最多 4000 字符。
- `refresh-model-config` 获取并应用 `model-configs`，复用 `applyDistribution` 的 Key、设置写入和配置回执流程。
- `device-diagnostics` 返回版本、平台、最近一次模型配置状态与检查时间。`inventory()` 补充导入的 Skill、MCP 连接和 Runtime 的标识、版本、来源及状态等摘要；不发送地址、路径、命令、参数或凭据。截断时包含 `truncated: true`。
- `createRemoteStoreTasks` 仅按 `appId` 从当前设备共享服务器的认证目录选取对应分类，复用本机商店安装路径。`install-skill` 校验包大小和 SHA-512 后调用 `CapabilityService.installStoreSkill`；`install-mcp` 保存商店 HTTP 代理连接，连接时再提供设备凭据。两者实际改变能力时重新配置本地 Runtime。
- `update-runtime` 复用 `RuntimeStoreService` 与 `RuntimeInstallManager`，仅处理本机商店支持的 Pi。下载前按应用与制品 ID 复查目录，沿用商店下载校验及取消逻辑。不改变远程 Host 上 gbagent 的 Runtime 路径。
- 请求和结果使用既有设备凭据、超时和 AbortSignal。停止同步会中止进行中的下载。
- 服务端已领取任务不会因为下一次心跳重复下发；客户端无法提交回执时不自动重放，服务端保留运行中状态。

客户端验证见[实施记录](./progress.md)。

# 知识库分享（客户端）

实现 [FR-M3/FR-M4](./prd.md#当前首期设备注册与知识库分享) 与[知识库分享规则](./logic-design.md#知识库分享规则)。服务端接口为
`/api/v1/device-sharing/` 下的 `GET knowledge`、`PUT knowledge`（multipart）和 `DELETE knowledge/:id`，复用设备凭据请求头。

- **Owner**：`DeviceSharingService`（Main）。`src/main/index.ts` 把已创建的 `KnowledgeService` 作为第 6 个构造参数注入；
  只使用 `getDocumentSource` 以及 `database.listKnowledgeBases`、`listDocumentsForSnapshot`、`externalStore.listBindings`。
  不新增本地持久化。
- **IPC / Preload**（`window.goodbuddy.sharing`）：`listLocalKnowledge(knowledgeBaseId?)`（`sharing:local-knowledge`）、
  `listSharedKnowledge()`（`sharing:knowledge-list`）、`shareKnowledgeDocuments({ knowledgeBaseId, documentIds })`
  （`sharing:knowledge-share`，返回逐项 `{ documentId, ok, changed?, error? }`）、`unshareKnowledge(id)`（`sharing:knowledge-unshare`）。
  输入由 `src/shared/device-sharing-contracts.ts` 的 Zod 定义校验；Renderer 只传 ID，拿不到文件路径。
- **错误**：`request()` 抛出带 `status`、`code` 的 `SharingHttpError`。`getCatalog()` 把 `401 DEVICE_CREDENTIAL_INVALID`
  映射为未注册。
- **Renderer**：`SharingKnowledge` 按页签挂载（服务器切换时以 key 重建），打开时读取本地知识库和已分享列表。
- **验证**：`device-sharing-service.test.ts` 用本地 HTTP 假服务覆盖 multipart 字段、跳过 URL／超大／缺失文件、校验和比较和 403；
  `device-sharing-ipc.test.ts` 覆盖输入校验；`DeviceSharingPage.test.tsx` 覆盖页签门槛、逐项失败、更新与取消分享。
