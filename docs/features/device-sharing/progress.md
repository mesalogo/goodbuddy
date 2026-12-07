# 设备共享实施记录

## 2026-12-07：删除元数据发布目录，新增知识库分享

- 删除发布／撤销元数据目录（契约、IPC `sharing:publish`／`sharing:revoke`、页面表单与列表、文案、测试），不保留兼容读取。
  “已注册”改为直接由 `registrationStatus === 'approved'` 推导；`status` 返回 `401 DEVICE_CREDENTIAL_INVALID` 时显示未注册。
- 新增“知识库”页签：成员账号注册的设备可选择本地知识库中由文件导入的文档上传到 ShareServer，查看已分享版本，
  本地校验和变化时更新，确认后取消分享。实现见[技术设计](./technical-design.md#知识库分享客户端)。
- 验证：类型检查、ESLint 通过；设备共享 Main/IPC/页面测试和 `App.test.tsx` 通过。unit+integration 全量中其余失败为 root
  启动真实 Electron 未加 `--no-sandbox` 及高负载超时，与本次无关（单独重跑通过或在改动前同样失败）。
- 未完成：服务端接口由 ShareServer 并行实现，尚未与真实 ShareServer 联调；`tests/device-sharing.electron.test.ts`
  仍只覆盖注册、下发和分身，未加入知识库分享步骤，也未在本次运行。

## 2026-12-02：数字分身 Skill、本地知识上传与发布预览

- 分身表单增加说明型 Skill（服务端获准版本，仅工作说明、不授予工具）和“知识资料”区：可选服务器资料，也可通过系统对话框
  添加本地文件（TXT、MD、CSV、JSON、LOG、PDF、DOCX、XLSX、PPTX，单个 ≤10 MiB，合计最多 8 份）。每个本地文件和自己的
  服务器资料可选“仅用于分身回答”（默认）或“允许下载”。
- 保存改为两步：“检查并保存”显示将保存到服务器的全部内容（角色规则全文并注明管理员可查看、模型、Skill、资料及使用方式、
  待上传文件、授权对象、状态），“确认并保存”后才上传。Main 只按对话框返回的一次性 token 读取文件并以 multipart
  上传到 `personas/knowledge`；渲染进程拿不到路径。上传成功立即并入配置，保存失败重试不会重复上传。
- 回答显示本次加载的 Skill，仅回答权限的来源标注“仅用于回答”。服务端契约见
  ShareServer `persona-sharing-design.md` 2026-12-02 补充。
- 验证：类型检查、Lint 通过；相关单元测试通过（新增：本地文件上传仅一次、超大文件拒绝、自有资料才有使用方式、预览内容；
  IPC 只接受对话框 token；Main multipart 上传和本地 10 MiB 拦截）。unit+integration 全量 7128 项通过，5 项失败均为 root
  启动真实 Electron 未加 `--no-sandbox`，与本次无关。
- `GOODBUDDY_SHARING_SERVER_ROOT=../goodbuddy-shareserver GOODBUDDY_SHARING_TEST_HOST=192.168.0.23 GOODBUDDY_SHARING_MODEL_ENV=<private-env> xvfb-run -a npx vitest run tests/device-sharing.electron.test.ts`
  连续 3 次通过，`SHARING_PERSONAS_OK` 覆盖：选择本地文件（测试中替换系统对话框）→ 预览且未提前上传 → 上传 → 发布 → DeepSeek
  按上传文件内容回答 → 重建服务读取 `sourceAccess`。首次运行在既有账号注册步骤失败一次（等待条件读取尚未出现的通知），未修改该步骤。

## 2026-12-01：服务器下发的模型配置、心跳与回执

- 注册后每分钟心跳一次。只有 ShareServer 上管理员发布的 revision 变化时，才拉取 `model-configs`；网关类配置使用服务器为本设备签发的专用 Key，自定义类配置保留用户自己的 Key。
- 配置以托管模型配置写入（Key 不进入 `models.json`），撤回的条目会被删除，然后逐项回执。部分失败时不记录已应用 revision，下次启动重试，避免每分钟轮换设备 Key。
- 设备共享页显示下发状态和逐项结果，托管配置只读；旧的手动导入入口已移除（`getModelConfigs`/`importModelConfig` 改为 `getDistributionStatus`/`onDistributionChanged`）。
- 相关 5 个单元测试文件 487 项通过（App 中一项项目活动用例在高负载下偶发超时，负载下降后连续 5 次通过，与本次无关）。类型检查与变更文件 ESLint 通过。
- 修正 `tests/support/device-sharing-main.ts` 中数字分身阶段的中文标签：测试界面为 en-US，原标签无法匹配，带 `GOODBUDDY_SHARING_MODEL_ENV` 时该阶段在本次改动前就已失败。
- `GOODBUDDY_SHARING_SERVER_ROOT=../goodbuddy-shareserver GOODBUDDY_SHARING_TEST_HOST=192.168.0.23 GOODBUDDY_SHARING_MODEL_ENV=<private-env> xvfb-run -a npx vitest run --project electron tests/device-sharing.electron.test.ts` 通过，输出 `SHARING_MODEL_DISTRIBUTION_OK`、`SHARING_ACCOUNT_REGISTRATION_OK`、`SHARING_PERSONAS_OK`、`SHARING_ELECTRON_OK`；真实文本模型请求 3 次（下发后的网关和自定义配置各 1 次，分身问答 1 次）。
- 补充网络方向：服务器通常无法连接设备，全部交互由 GB 发起。心跳间隔改由服务器 `checkIntervalSeconds` 决定（15 秒至 1 小时，旧服务端默认 60 秒）；新增“立即检查”（`sharing:distribution-check`），失败时提示无法连接服务器。端到端测试改为通过真实界面的“立即检查”触发首次下发。
- 未打包，未提交。

## 2026-11-11：服务器托管的双来源数字分身

- PS-1/PS-4：设备共享新增数字分身页签、配置发布与编辑、可选站点知识、成员／组授权、暂停、撤回、问答和取消。来源为 GB，执行位置为服务器。
- PS-2/PS-3/PS-5：经 ShareServer 实际协议读取归属与版本，服务器阻止跨设备编辑、管理员改写 GB 配置以及撤回后调用。
- 相关 5 个测试文件 19 项测试通过；新增 store 测试覆盖取消后迟到回答与旧刷新不覆盖新目录。变更文件 ESLint 通过。
- `GOODBUDDY_SHARING_SERVER_ROOT=../goodbuddy-shareserver GOODBUDDY_SHARING_TEST_HOST=192.168.0.23 GOODBUDDY_SHARING_MODEL_ENV=<private-env> xvfb-run -a npx vitest run tests/device-sharing.electron.test.ts` 通过。实际 GB 页面 → Preload → Main → LAN ShareServer 完成配置发布、真实回答、重建客户端服务对象读取归属、撤回并拒绝调用；浅深主题 480px 无整页溢出。
- 本次联调真实文本模型请求共 3 次：既有模型导入流程 2 次、新分身问答 1 次。隔离实例与用户数据目录已由测试清理。测试使用 root 环境启动参数，未改变产品 sandbox/contextIsolation 配置。
- 全量类型检查仍有既有依赖问题：缺失 `playwright`、`@deepseek-ai/dsh-tool-executor-native`、`material-icon-theme`，以及 DeepSeek 工具结果类型差异；不能宣称 GB 全量验收通过。此次未打包或发布桌面安装包；无本地／远端 Runtime 执行变更，不涉及 Agent 部署路径。
