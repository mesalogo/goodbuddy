# 数据安全

数据安全设置负责 GoodBuddy 本地数据的选择性导出、导入，以及现有本地数据清除入口。

## 文档

- [`prd.md`](./prd.md)：当前交付范围和用户可见行为。
- [`technical-design.md`](./technical-design.md)：导出包格式、IPC 边界和导入规则。
- [`progress.md`](./progress.md)：已验证的实现与测试证据。

## 术语

- **平台数据**：项目、会话和消息。
- **平台设置**：应用选项和快捷键，不包含凭据。
- **GoodBuddy 数据包**：扩展名为 `.gbbdata` 的 ZIP 文件，包含 `manifest.json` 和 `data.json`。
