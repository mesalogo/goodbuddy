# 客户端数字分身接入

执行用户确认的[PS-1 至 PS-6](../../../../goodbuddy-shareserver/docs/features/share-server/persona-sharing-design.md)。遵循[性能原则](../../architecture/performance-principles.md)：按页签加载、不增加启动工作、服务器为已发布配置唯一持久化 owner。

`src/shared/sharing-personas.ts` 定义 Zod 输入及响应、显式 IPC 方法；Main 的 `DeviceSharingService` 复用现有服务器连接和设备凭据，调用 `/api/v1/device-sharing/personas`。来源与 owner 不允许通过配置输入指定，凭据不进入 Renderer。

`DeviceSharingPage` 新增同级页签，复用 PageTabs。`SharingPersonas` 负责局部草稿和表单；`sharing-personas-store` 持有目录、加载及问答状态，通过 `useSyncExternalStore` 订阅，使用刷新代次和请求 ID 排除迟到响应。切换服务器重建视图，卸载取消问答。取消经显式 IPC 到 Main 的 AbortController，再传入真实 fetch。IPC 清理时终止仍在途的分身请求。

不引入第二份本地发布数据库或后台轮询；成功保存后重新读取服务器实际版本。失败保留草稿，版本冲突要求刷新后重新编辑。暂停与撤回使用服务端 revision。文本回答显示完整内容及来源版本标识；当前不是长期会话，也不调用本地 Runtime 或远程 Agent。

新界面复用 `.field`、共享按钮、PageShell 和通知机制；阻断加载与问答错误保留在上下文，保存成功通过应用通知显示。表单显示服务器地址、来源与服务器托管语义。可选知识只能选服务端已授权资料，匿名设备不展示成员知识。

真实联调复用 `tests/device-sharing.electron.test.ts`，设置 `GOODBUDDY_SHARING_SERVER_ROOT`、`GOODBUDDY_SHARING_TEST_HOST` 和 `GOODBUDDY_SHARING_MODEL_ENV` 后，经真实 UI、Preload、Main、HTTP 和模型提供商验证发布／问答／撤回。隔离目录在 `temp/device-sharing/`，测试 finally 清理。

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
