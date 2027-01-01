# 设备共享与数字分身

GB 设备共享接入独立 ShareServer：注册本机，并以成员账号把本地知识库文档分享为该成员的共享文件。数字分身支持由 GB 发布配置、服务器托管执行，GB 离线后仍可使用。与管理员在 ShareServer 创建的分身共用目录和授权；模型路由是独立功能。

GoodBuddy 在设备心跳中领取[受控远程任务](./prd.md#fr-m9-shareserver-受控远程任务)，支持刷新配置、收集诊断和安装已发布的商店应用。管理端入口见 [ShareServer 远程执行](../../../../goodbuddy-shareserver/docs/features/share-server/remote-execution.md)。

- [数字分身设计与契约](../../../../goodbuddy-shareserver/docs/features/share-server/persona-sharing-design.md)：两种来源、状态、权限、UI 与服务端协议的唯一权威定义。
- [客户端实现](./technical-design.md)：Main/Preload/Renderer 接入和生命周期，含模型配置下发与受控远程任务协议。
- [PRD](./prd.md)、[功能逻辑](./logic-design.md)、[UI 设计](./ui-design.md)：首期设备注册、知识库分享与 FR-M7 模型配置自动下发的需求、规则和界面。
- [实施记录](./progress.md)：验证事实与限制。

来源设备指发布配置的设备，不表示在该设备上执行。发布不会自动上传项目、记忆、文件或凭据。
