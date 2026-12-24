# 全双工实时语音 Agent 逻辑设计

本文件定义 [产品需求](./prd.md) 和 [用户故事](./user-stories.md) 的行为规则。技术实现
见[技术设计](./technical-design.md)。

## 1. 不变量

1. 一个 VoiceSession 只绑定一个 VoiceEngineProfile、一个 VoiceRuntimeLease 和一个
   Conversation。
2. 活动会话不读取可变的全局设置来更换引擎、Runtime、权限、地域或数据去向。
3. 每个助手响应拥有单调递增的 `generationId`；旧 generation 不能写入当前播放队列。
4. 用户语音、助手音频和控制事件都带有会话归属；跨会话事件直接拒绝。
5. 工具执行只有 Main 可以发起，且必须通过当前 Lease 的权限和资源范围。
6. 已播放边界是语音上下文的提交边界。生成但未播放的文本不进入下一轮模型上下文。
7. 取消优先于重连、重试和新一轮生成。

## 2. 三个正交状态

```text
Lifecycle: idle → preparing → active ↔ reconnecting → ended
                              └──────────────→ failed
Input:     muted ↔ listening ↔ speech
Output:    idle → generating → playing → interrupting → idle
```

另有两个不关闭会话的阻塞原因：`awaiting-approval` 和 `tool-running`。用户可以在这些状态
中停止会话，也可以在允许的范围内提供新的文本；语音内容不能直接完成确认。

## 3. 关键状态转移

| 触发 | Main 动作 | Renderer 动作 | 结果 |
| --- | --- | --- | --- |
| 开始会话 | 解析 Profile、创建 Lease、建立 Provider 和 Runtime | 申请权限、建立采集与播放 | `preparing → active` |
| 用户开始说话 | 记录输入 speech，必要时取消输出 | 立即淡出播放，递增 generation | `output → interrupting` |
| 用户轮次确认 | 提交 transcript 给 Runtime | 显示 committed 文本 | 开始新 response |
| 工具请求 | 校验并执行，或进入 approval | 显示工具状态/确认控件 | response 暂停或继续 |
| Provider 暂时断开 | 只重连相同快照 | 显示重连，停止上传 | `active ↔ reconnecting` |
| 重连耗尽 | 保存状态并停止资源 | 显示失败与两个明确操作 | `failed` |
| 用户结束 | 取消所有活动、关闭端口和设备 | 停止采集与播放 | `ended` |

## 4. Barge-in 规则

有效抢话须同时满足本地 VAD 的持续时间、能量和回声相关性条件。Provider 的
`speech_started` 事件可以辅助轮次判断，但不能替代 Renderer 的即时静音。

处理顺序固定为：

1. Renderer 停止当前音频播放，清空未播放队列并记录播放采样位置。
2. Renderer 递增 `generationId`，后续旧帧即使迟到也丢弃。
3. Main 取消当前 Agent/TTS/Provider 响应。
4. Main 只把已经播放的助手文本保留在下一轮上下文中。
5. 当前用户输入继续采集，新的提交产生新的 VoiceTurn。

点击“打断”与语音抢话使用同一条路径。点击“结束语音会话”则取消整个会话，不创建新轮次。

## 5. 文本提交规则

用户文本分为 `delta`、`committed`；助手文本分为 `generated`、`queued`、`played`。
用户 delta 只显示在界面，轮次确认后才提交给 Runtime。助手只在播放时钟确认后进入语音
上下文；代码、表格、URL、引用和工具 JSON 可作为 `visual-only` 内容在完整显示后进入上下文。

## 6. 工具决策表

| 条件 | 行为 |
| --- | --- |
| 工具不存在 | 拒绝，记录脱敏错误，继续当前会话的错误处理 |
| Schema 不匹配 | 拒绝，不自动修正参数 |
| 当前 Runtime 未分配工具 | 拒绝，不改用另一 Runtime |
| 资源范围不符 | 拒绝，说明范围不可用 |
| 需要用户确认 | 暂停当前回答，显示确认控件 |
| 用户点击确认 | 执行工具并回传结构化结果 |
| 用户点击取消 | 回传取消结果，允许 Runtime 继续说明 |
| 用户在工具运行时抢话 | 取消可取消的工具和回答；不可取消的工具按现有任务规则结算 |

## 7. 失败优先级

取消 > 用户结束 > 权限拒绝/设备丢失 > Runtime 失败 > Provider 失败 > 重连。任何失败处理
都不能通过创建另一个 Provider 或 Runtime 来“恢复成功”。

## 8. 逻辑完整性与待确认项

已覆盖首次配置、正常轮次、抢话、工具、确认、连接失败、权限拒绝、设置变化和关闭窗口。
实现前仍需根据 Agent Runtime 现有接口确认两项技术映射：工具不可取消时的任务结算方式，
以及 Runtime 是否已有可复用的播放边界字段。两项不改变本文件的用户可见规则。
