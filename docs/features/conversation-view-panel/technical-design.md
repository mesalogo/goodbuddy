# 视图面板技术设计

## 设计原则

1. `ConversationHistorySlot` 是唯一会话展示入口。视图面板、普通会话区和独立窗口都传入同一组 pane props，不复制消息渲染、流式合并或 Composer 提交逻辑。
2. 会话数据继续来自 `conversation-store`，流式增量继续来自 `live-message-store`；面板只维护布局和展示绑定。
3. 发送、停止、队列、问题回答、重试和附件统一调用现有 `ComposerActions`/App 回调，不在面板中直接监听 agent IPC。
4. 布局模型保持纯数据、可序列化、与 React 解耦；拖拽只更新布局 store，消息更新不重建布局树。

## 分层

- **Renderer feature**：`ConversationViewPanel` 负责面板容器、格子绑定、未放入菜单和焦点。
- **Layout model**：纯 TypeScript 的 split tree、边界检查、分割/删除/归一化操作。
- **Session view**：复用 `ConversationHistorySlot`、`ChatHistoryPane`、`ChatTimeline` 和现有工作区 tab。
- **Composer**：`useConversationComposer` 生成 `Composer` 的全部 props，主窗口和每个独立窗口各调用一次，共用 App 建立的 `ConversationComposerHost`。附件（`useConversationAttachments`）和 Runtime 选择（`useConversationRuntime`）按会话工作；独立窗口的发送由 `conversation-window-send.ts` 进入 `conversationQueue`。
- **子窗口文档**：渲染到独立窗口的组件用 `window-document.ts` 取得所属窗口的文档和动画帧，不直接使用全局 `document`、`window` 或 `instanceof`。
- **面板输入框**：同一个 `Composer` 以 `compact` 渲染，覆盖在当前格上；其他格显示同样高度的预览。选项区是原生 `popover`，子菜单用 CSS 锚点定位到它。
- **独立窗口内的操作**：编辑消息、加入笔记、图片和引用都在本窗口的对话框中完成，复用 `message-edit-store`、`MagicNotesPanel`（由 `NoteCaptureDialog` 承载）和 `useConversationMediaDialogs`。编辑产生的分支用新窗口替换原窗口，沿用位置和大小；原窗口已关闭时不再开新窗口。
- **Persistence**：首期使用版本化 localStorage，写入防抖并进行 schema 校验；会话正文仍由 AssistantDatabase 管理。
- **Main window**：独立窗口使用受控 `window.open` 子窗口和 React portal，主进程只负责创建、关闭、导航限制和几何状态；不创建第二套会话调度器。窗口边界写入 `conversation-window-state.json`，恢复时按当前显示器 work area 校正。

## 性能

- 布局 store 与 conversation store 分离；单个会话 delta 只触发对应 `ConversationHistorySlot`。
- 面板不复制消息数组、不自行拼接 streaming 文本、不对 9 个会话做全量 App 级 selector。
- 空格和未放入列表只保存 ID 与派生状态，不保存消息快照。
- 流式增量立即写入 `live-message-store`，但每帧最多通知一次界面，多路同时输出时合并渲染；页面隐藏时没有动画帧，由 App 的 250ms 写回更新。
- 格子不能设 `container-type`：每格容器查询会让拖动分割线时每帧多做几轮样式和布局。窄格样式用 JS 写入的 `data-narrow`/`data-tight`；格内宽度用百分比，不能用 `cqw`，它会按整个面板计算。
- 需要时再对不可见格子采用 keep-alive/virtualization 策略，不能先牺牲完整会话能力。

## 真实 Electron 检查

先运行 `npm run build:bundle`，再运行 `npm run check:view-panel -- <模式>`。检查使用临时 profile 和本机假模型，会打开窗口并抢占焦点；有失败项时退出码不为零。截图和 `result.json` 写入 `temp/view-panel-check/<模式>/`。

| 模式 | 内容 |
| --- | --- |
| `layout`（默认） | 预设布局、分割线、焦点、主题和两种界面布局 |
| `composer` | 单行输入框、“+”菜单及子菜单、附件、`@` 菜单 |
| `workbar` | 格子中的工作区、浏览器和终端 |
| `window` | 独立窗口的输入、菜单、笔记、编辑、图片和恢复 |
| `stream` | 单路和九路输出时的帧率与输入延迟，只记录数据，不设阈值 |

可选环境变量见 `build/run-view-panel-check.cjs` 开头。

## 组件策略

当前不引入 `react-grid-layout`、`dnd-kit` 或第三方 docking 库。仓库已有主侧栏、助手工作栏和 Magic Notes 的 Pointer Capture、键盘、ARIA separator 和持久化实现；先抽取轻量内部 splitter primitive。只有需求增加标签拖拽、跨 pane docking 和浮动 pane 后再单独评估库。

## 实施顺序

1. 完成并测试纯布局模型与 splitter primitive。
2. 创建面板容器，先挂载已缓存会话，接通普通会话的同一组 props。
3. 接入面板入口、列表收起/恢复、关注状态和未放入规则。
4. 接入工作区平级 tab 和输入区紧凑布局。
5. 增加布局持久化、恢复校验和 Electron 回归测试。
6. 单独实现独立窗口 manager、窗口归属、跨窗口事件和几何持久化。
