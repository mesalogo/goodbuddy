# 数据安全技术设计

导出数据由 Renderer 通过现有项目、会话、应用设置和快捷键 API 读取，组装为可序列化 DTO，再通过窄 Preload API 交给 Main。Main 只负责系统文件对话框、异步文件读写和 ZIP 封装，不打开业务 SQLite，也不接收任意 SQL。

## 文件格式

`.gbbdata` 是 ZIP 文件，包含：

- `manifest.json`：`format = goodbuddy-data-export`、`version = 1`、导出时间、版本、范围和 `containsCredentials = false`。
- `data.json`：根据用户选择包含 `projects`、`conversations`、`platformSettings`。

导入先校验 manifest 和文件大小，再把内容交给 Renderer 预览。导入期间项目创建和会话保存复用现有生产 API；会话按最多 100 条一批保存，避免单次 IPC 承载无限批量。

平台设置不导出运行时返回的 warnings；快捷键通过现有快捷键服务更新。凭据没有导出或导入通道。
