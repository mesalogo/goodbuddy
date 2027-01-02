# 页签与分段控件：选择和验证

按切换后改变的内容选控件。视觉和交互细节见 [UI 设计系统第 6 节](../../UI-DESIGN.md#61-pagetabs)。

| 用户切换什么 | 组件 | 示例 |
| --- | --- | --- |
| 同级内容面板 | 横线式 `PageTabs` | 文件 / Git 工作区、文档结果正文 / 图片 / 详情 |
| 当前区域的筛选、模式或互斥选项 | 药丸式 `SegmentedControl` | 项目类型、Git 变更列表 / 树、预览 / 源码 |
| 已打开的实例 | `WorkbarShell` | 可关闭的浏览器、终端和应用实例 |

“文件”和“Git 工作区”各有工具栏和内容区，因此是两个页签。进入 Git 工作区后，“列表”和“树”展示的是同一批变更，只切换显示方式。窄栏空间不足时让控件内部横向滚动，不能因此改变语义。

## 同级面板

```tsx
<PageTabs ariaLabel="工作区视图" idPrefix={prefix} tabs={tabs} value={view} onChange={selectView} />
<section role="tabpanel" id={`${prefix}-panel-${view}`} aria-labelledby={`${prefix}-tab-${view}`}>
  {content}
</section>
```

`prefix` 在页面内唯一。当前 `tab` 通过 `aria-controls` 指向面板，只有它进入 Tab 顺序。方向键和 Home / End 切换时，如离开保护暂缓切页，`selectView` 返回 `false`，焦点留在原页签。

以下区域均使用横线式导航：

- 应用中心及其内层分类、活动记录、监督者及其设置和故事线图谱、设备共享、远程主机。
- 模型类型、消息通道、Runtime 能力、MCP、平台功能、工具环境和语音助手设置。
- 知识库、图谱及其详情侧栏、外部知识库详情、文档解析结果、文件与 Git 工作区。

设置中心和应用详情的纵向分组导航保留 `aria-orientation="vertical"`。`ConversationViewTabs` 保留会话视图专用交互。

## 局部切换

```tsx
<SegmentedControl ariaLabel="变更显示方式" value={mode} onChange={setMode}
  options={[{ value: 'list', label: '列表' }, { value: 'tree', label: '树' }]} />
```

用具名 `group` 限定按钮范围，例如在“项目类型”组内查找“全部”，避免误选会话状态筛选。用 `aria-pressed` 表示生效值。选中项不可用时，Tab 进入首个可用项，但不自动更改筛选条件。

## 回归检查

- 验证页签与面板双向关联、未保存草稿保护、文件滚动位置，以及从归档返回后项目筛选的焦点。
- 在经典和工作台布局检查横线、浅深主题、中文缩放和窄栏溢出。分段背景应与按钮对齐，开启减少动态效果时即时切换。
- 相关用例：`WorkspacePrimitives.test.tsx`、`WorkspaceMenu.test.tsx`、`WorkspaceFilesPanel.test.tsx`，以及 `tests/` 下的 `shared-controls`、`workspace-files-layout`、`overlay-layering` 和 `supervisor-layout` Electron 测试。
