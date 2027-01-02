# 全双工实时语音 Agent 技术设计

本文说明[产品需求](./prd.md)和[逻辑设计](./logic-design.md)的实现。测量结果和日期见
[进度](./progress.md)。

## 1. 架构

```text
Renderer                      Main                               GPU 主机（内网）
麦克风/画面 → AudioWorklet ─→ VoiceAgentSession ─→ VoiceAgentProvider
扬声器 ← AudioDecoder ←────── │                                  MiniCPM-o 4.5 / 5.5
控制条 ←──────事件─────────── │                                  ↓
                              └────→ Agent Runtime / Tool Broker / 持久化
```

| 部分 | 职责 |
| --- | --- |
| Renderer | 采集、解码、播放、立即静音、显示状态 |
| Main | 会话、模式、轮次、已听位置、Provider、Agent 和工具桥 |
| 4.5 网关 | VAD、转写、朗读；不生成回答，不接触工具 |
| 5.5 Realtime | 独立 Agent 模式下生成文本、语音和工具请求；工具仍由 Main 执行 |

外部 Agent 语音输入输出模式选择“语音听说 + Agent 思考”的原因：

- 回答和工具只有 Agent Runtime 一个来源，不需要协调两个模型的说法。
- 4.5 自身的说完判断不可靠，句中停顿测试中会抢答，因此由 VAD 判断轮次。
- 4.5 约占 24 GB 显存，转写和朗读共用一份权重。

代价是听、想、说先后进行，首声延迟高于端到端语音模型。独立 Agent 模式不复用这条
回答链路；5.5 全双工输入输出模式只有在服务端确认 transcription-only 和外部文本朗读接口
后才能启用，详见[Agent 归属设计](./modes.md)。

## 2. 代码位置

| 文件 | 内容 |
| --- | --- |
| `src/shared/realtime-voice-contracts.ts` | 设置、事件、Schema 和音频常量 |
| `src/main/voice/realtime-voice-service.ts` | 会话所有权、语音指令、Runtime 固定、已听历史 |
| `src/main/voice/voice-session.ts` | 轮次、插话、朗读排队、播放时钟 |
| `src/main/voice/speakable-text.ts` | 流式 Markdown 分句 |
| `src/main/voice/voice-gateway-client.ts` | WebSocket 客户端，读取音色列表 |
| `src/main/voice/voice-gateway-test.ts` | 设置页的真实连接测试和音色试听 |
| `src/main/voice/minicpm-realtime-client.ts` | MiniCPM-o 5.5 Realtime 会话客户端 |
| `src/main/voice/realtime-voice-settings-store.ts` | 设置文件 |
| `src/main/voice/realtime-voice-ipc.ts` | IPC、窗口与电源事件 |
| `src/renderer/src/voice-session-store.ts` | 模块级会话状态，切换页面不中断 |
| `src/renderer/src/voice-audio.ts` | 采集和播放 |
| `src/renderer/src/VoiceServiceSection.tsx` | 提供方、语音服务地址、连接测试和音色 |
| `src/renderer/src/VoiceAssistantSettings.tsx` | 朗读、插话和边说边转写开关，以及语音助手的其他设置 |
| `scripts/minicpm-voice-gateway.py` | 网关 |

语音助手在此基础上增加的部分见[语音助手](./voice-assistant.md)的技术方案。

## 2.1 MiniCPM-o Agent 归属

详细规则见[Agent 归属设计](./modes.md)。实现上，两条链路必须使用不同的会话对象，不能把
5.5 Realtime 伪装成 4.5 的 `VoiceGateway`：

```text
独立 Agent 模式
Renderer → RealtimeAgentSession → MiniCPM-o 5.5 /v1/realtime
                                      ↓ tool_call
                                GoodBuddy Tool Broker
                                      ↓ tool_result
                                MiniCPM-o 5.5

外部 Agent 语音输入输出模式（能力待服务端验证）
Renderer → VoiceInputSession → MiniCPM-o 5.5 Realtime → transcript
                                      ↓
                                GoodBuddy Agent Runtime
                                      ↓ text
                            经过明确的外部文本朗读接口 → 5.5
```

独立 Agent 模式使用完整 Unit。输入 Provider 需要在本地 VAD 的轮次边界处合并音频，不能
把现有每 40 ms 的音频块直接作为 5.5 Unit 发送。视觉输入仅在用户开启后采集，并按采样
策略附加到 Unit。

外部 Agent 语音输入输出模式要求 5.5 会话支持两件事：把用户输入转成转写并交给 GoodBuddy，
以及接收 GoodBuddy 生成的外部文本并朗读。输入适配器还要关闭 5.5 的自动任务规划和工具
请求。如果服务端不支持这组控制，适配器不能靠丢弃输出事件来伪造该模式；此时该组合应
标记为不可用，也不能引入 4.5 作为隐藏的输出服务。

5.5 的工具事件在 Main 中聚合：

```text
response.tool_call.begin / delta / done
              ↓
校验工具、参数、项目、知识范围和权限
              ↓
执行 GoodBuddy Tool Runtime
              ↓
input.tool_result
```

Main 只执行已收到 `begin` 且 `done.call` 通过校验的工具请求，不执行增量里的代码。
同一会话按 `tool_call_id` 去重。Renderer 按 `sessionId` 排除旧会话事件。

### 5.5 原生回答保存

`turn_eos` 和 `response.unit.committed` 都可能早于末包 PCM。客户端按 `unit_index` 等待
末包；下一个语音槽开始时，若上一轮最后的文字仍没有对应音频，则放弃保存该轮。空末槽
允许前一槽的音频结束回答。已经结束的 Unit 不再接受迟到的文字或音频。

`VoiceAgentSession` 根据 `utteranceId` 把播放确认归还给对应回答。各轮按生成顺序提交，
每轮只发一次 `native-answer-complete`。关闭朗读时无需等音频。Renderer 通过
`appendAssistantReply` 载入原对话详情，把完整回答交给已有的增量保存队列写入 SQLite。

## 3. 接入 Agent

语音轮次使用现有的对话消息队列，不新增执行路径：

1. 转写文字作为用户消息入队，`queueItemId` 关联语音轮次。
2. `ipc.ts` 分发该项时，附加语音指令、固定 Runtime 选择并替换已听历史。
3. 运行接手队列项后，`claimRun` 返回事件回调；文本增量进入分句器。
4. 分发失败时移除队列项，避免之后补发过时的话。

语音指令说明：输入是可能有误的转写，回答会被朗读，应先说结论，通常一到三句即止，代码
放在代码块中。关闭朗读时只保留“输入是转写”的说明。

用户插话后，发给 Agent 的本轮消息前附加一段说明，写明大约听到的位置；第一句还没读完时，
说明最多听到第一句的一部分。对话中显示和保存的文字不变。直连模型还会收到截短后的历史。OpenCode 等沿用原生会话的 Runtime 仍保留完整回答，
只能依靠这段说明；它放在消息旁而不是系统指令中，因为实测模型会忽略后者。

已听部分保存在内存（助手消息 id → 文本），对该对话之后的请求生效，包括打字消息；不写入
数据库。数据库和界面保留回答已生成的文字。

队列路径不携带对话的专家选择和工作目录，因此语音轮次使用普通 Agent。

## 4. 朗读与已听位置

- 中文 `。！？；` 和换行断句；ASCII `.!?` 后有空白且前面不是数字时断句；超过 100 字符
  在逗号、冒号或空格处切开。
- 短句合并到约 60 字再朗读，首句不等待。最多两个 utterance 同时生成或排队，使后一段在
  前一段播放时生成。
- Main 按发出的 Opus 包数（每包 20 ms）推算播放进度，不增加播放位置 IPC。已生成完的
  utterance 用其实际语速换算字数，其余使用最近一次测得的语速，初值 0.005 字符/ms。
- utterance 内保留各句边界，停止朗读时读完的句子计入已听，其余放回待读。
- Renderer 播完一个 utterance 后上报，以该上报为准。

## 5. 音频

| 方向 | 格式 | 说明 |
| --- | --- | --- |
| 上行 | 16 kHz 单声道 PCM16 | 每 40 ms 一块；静音时继续发送静音帧，使当前轮次能正常结束 |
| 下行 | 24 kHz 单声道 Opus | 32 kbps，20 ms 一帧 |

下行必须压缩。跨 VPN 链路上，384 kbps 的裸 PCM 会引起重传和秒级停顿，同一连接上的
麦克风音频也被拖慢，插话最长约 7 秒才生效。按时间匀速发送没有改善，降低码率后恢复正常。
Chromium 自带 Opus 解码（WebCodecs `AudioDecoder`），不增加依赖。

播放使用 48 kHz `AudioContext`，按整数采样帧连续排期，避免接缝。首段音频延迟 300 ms 起播
（`realtimeVoiceStartDelayMs`），吸收网络抖动；Main 的播放时钟使用同一常量。停止时重置
解码器，在途输出一并丢弃。

麦克风请求开启回声消除、降噪和自动增益。

## 6. 网关协议

WebSocket，同一时间只接受一个客户端，后来者收到 `error` 后断开。

上行：

- 二进制：PCM16 音频。
- `{"type":"speak","id":1,"text":"…","voice":"…"}`：朗读；`voice` 省略或为空时使用默认音色，
  未知音色返回 `error`。`"format":"pcm"` 时返回 24 kHz PCM16，供连接测试和试听使用。
- `{"type":"cancel"}`：取消全部正在进行和排队的朗读。
- `{"type":"transcribe-early"}`：本次连接边说边转写，连接后发送一次。旧网关忽略它，仍在说完后整段转写。
- `{"type":"turn-end-silence","ms":1000}`：本次连接的轮次结束静音时长，范围 200～5000 ms。
  旧网关忽略它并使用约 0.7 秒；新网关在服务端再次限制范围。

下行：

| 消息 | 含义 |
| --- | --- |
| `ready{model,inputRate,outputRate,voices}` | 可以开始；`voices` 的第一个是默认音色 |
| `speech-start{turn}`、`speech-end{turn}` | 用户开始、结束说话 |
| `transcript{turn,text,audioMs,computeMs}` | 转写结果，没有可识别内容时为空 |
| `speak-done{id,cancelled}` | 朗读生成结束 |
| `error{message,turn?,id?}` | 失败；带 `turn` 或 `id` 时不再发送对应的结果 |
| 二进制 | 小端 u32 `id`，后接若干“小端 u16 长度 + Opus 包” |

同一端口的 HTTP `GET <地址>/voices` 返回音色名称的 JSON 数组，顺序与 `ready` 相同。它不占用
会话，因此有会话时也能打开设置页。没有此接口的旧网关会提示更新。

网关不自行停止朗读，由客户端收到 `speech-start` 后发送 `cancel`。取消后可能还有带旧 `id`
的音频到达，客户端丢弃。

语音检测使用 Silero ONNX，每帧 32 ms：最近 10 帧中 7 帧达到 0.5 视为开始，连续 22 帧低于
0.35（约 0.7 秒）视为结束，并保留开始前 16 帧。超过 28 秒的语音在最安静处切段转写。
静音和噪声会让模型编造句子，因此只转写检测到的语音。

边说边转写时，连续 7 帧低于 0.35（约 0.2 秒）就切出一段并立即转写，说完的判断不变。每句话说完都有
停顿，所以没有句中停顿的短句也能提前开始。说完后各段文字合并为一条 `transcript`，客户端不会收到中间
结果：

- 上一段不足 2 秒时，与当前段合并重新转写，避免片段太短而认错。
- 上次停顿后只有不到 3 帧人声时视为噪声，不成段。
- 提前转写失败的段在说完后重试，仍失败才报错。
- 两段相接处都是 ASCII 字符时加空格。

模型操作在一个工作线程上执行，转写优先于排队的朗读。工作线程崩溃时进程退出，避免留下
能连接但不响应的服务。每个任务后释放 PyTorch 缓存的空闲显存，否则不同音色和句长会使
占用持续上升。

### MiniCPM-o 5.5 Realtime 协议

5.5 使用独立的 `/v1/realtime` WebSocket 协议，不能复用本节的 4.5 `speak`、二进制
PCM 流和 `transcribe-early` 命令。当前已核对的事件为：

| 方向 | 事件 | 用途 |
| --- | --- | --- |
| 下行 | `session.queue_done` | 排队结束，可以发送 `session.init` |
| 上行 | `session.init` | 创建 Realtime 会话，内容放在 `payload` 中 |
| 上行 | `input.append` | 提交一个完整 Unit，包含音频和可选视觉帧 |
| 上行 | `input.tool_result` | 回传 Main 执行后的工具结果 |
| 上行 | `session.close` | 结束会话 |
| 下行 | `session.created` | 会话已创建 |
| 下行 | `response.output.*` | 文本输出 |
| 下行 | `response.spoken.*` | 语音输出 |
| 下行 | `response.think.*` | 思考状态或增量 |
| 下行 | `response.tool_call.*` | 工具请求的开始、增量和完成 |
| 下行 | `response.unit.*` | Unit 生命周期 |
| 下行 | `session.closed` | 会话已关闭 |

5.5 独立 Agent 模式使用这些事件的完整链路。外部 Agent 语音输入输出模式只接收转写相关
结果，并且要求服务端关闭自动生成；不能在客户端收到回答后简单丢弃来代替输入模式。

### 部署

安装、启动参数、音色目录和安全限制见[语音网关部署](./deployment.md)。

模型自带的“默认女声”始终排在音色列表第一。所有音色在启动时准备好，因此逐句切换没有额外
延迟，但增删音色后需要重启网关。

## 7. IPC 与设置

- `start`、`stop`、`interrupt`、`test`、音色列表、试听和设置读写使用 `invoke`，校验发送者和
  Schema。
- 音频和播放完成上报使用单向 `send`，只接受主窗口，并按 `sessionId` 过滤。
- `sessionId` 由 Renderer 生成，连接完成前也能取消。
- 设置保存在 `userData/realtime-voice-settings.json`，缺少的字段取默认值。没有提供方的旧文件把
  地址和音色放在顶层，读取时归入 `minicpm-o-4.5`，下次保存时写成新格式。更新只提交改动的字段，
  在存储队列内合并，避免各控件互相覆盖。

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `provider` | `minicpm-o-4.5` | 所选语音模型/provider |
| `providers['minicpm-o-5.5'].useNativeAgent` | `true` | 是否由 5.5 原生 Agent 负责回答和工具规划 |
| `providers['minicpm-o-4.5'].gatewayUrl` | 空 | 限 `ws`/`wss`，不得包含账号密码或片段 |
| `providers['minicpm-o-4.5'].voice` | 空 | 音色名称，空表示网关的默认音色 |
| `providers['minicpm-o-5.5'].realtimeUrl` | 空 | `/v1/realtime` WebSocket 地址，限 `ws`/`wss`，不得包含账号密码或片段 |
| `providers['minicpm-o-5.5'].voice` | 空 | 5.5 Realtime 会话使用的音色/参考音配置 |
| `providers['minicpm-o-5.5'].duplexInputOutputVerified` | `false` | 5.5 外部 Agent + 语音输入输出闭环真实验证通过后才允许该模式 |
| `speakReplies` | `true` | 朗读回答 |
| `bargeIn` | `true` | 朗读时可以插话；关闭时 Main 在 `speaking` 阶段向网关发送静音 |
| `earlyTranscription` | `true` | 边说边转写；开启时 Main 在会话开始时发送 `transcribe-early` |
| `turnEndSilenceMs` | `1000` | 用户停顿达到该时长后结束话轮，范围 200～5000 ms |

新增提供方时，在 `realtimeVoiceProviders` 和 `providers` 中加入它自己的字段，并实现它的协议适配、地址校验和连接测试；
不为尚未接入的提供方预留接口。

试听和连接测试与会话一样独占网关连接，三者不能同时进行。

窗口隐藏、锁屏、睡眠、页面重新加载和渲染进程崩溃都会从 Main 结束会话，不依赖 Renderer
配合。从托盘恢复窗口时 Chromium 不一定触发 `focus`，因此 Renderer 还根据页面重新可见和
用户操作判断用户已回来，再显示结束原因。

连接超时 10 秒。上行积压超过 480,000 字节（约 15 秒音频）视为断开：丢包链路上实测有停顿
约 7 秒后自行恢复的情况，而网关 20 秒收不到 pong 就会断开。不自动重连：断线时用户正在说的话
已经丢失，重连会掩盖这一点。

网关确认上一个连接关闭之前会拒绝新连接，因此客户端等旧连接关闭后再连接，最多等 2 秒。

## 8. 连接测试

测试流程由模型和模式共同决定，不能用 4.5 的测试结果代替 5.5。

### 4.5 全双工输入输出

1. 连接并等待 `ready`，核对模型和协议。
2. 用所选音色朗读固定文本，记录首声时间。
3. 把朗读结果送回网关转写，核对识别。
4. 再次朗读并中途取消，确认停止。
5. 测试当前 Agent Runtime。

### 5.5 独立 Agent

1. Main 用 `map.realtime` 子协议连接 `/v1/realtime`，收到 `session.queue_done` 后发送
   `session.init`（`fc_duplex: true`、`input_mode: audio`），等待 `session.created`。
2. 25 帧 40 ms 单声道 PCM16 合成一秒，转为 16 kHz Float32LE，经 Base64 放入
   `input.append.input.audio_base64`。静音期间继续发送，下一 Unit 才能处理工具结果。
3. `response.spoken.delta.steps` 只取文本。缺少转写时以空提示开始本地轮次。`turn_eos`
   或 `listen` 结束回答，迟到的 24 kHz Float32LE 音频仍须逐包等待播放器确认。
4. 设置页只测试连接和试听。集成测试另验独立助手的 MCP：按 ID 匹配 begin/done，校验
   `done.call` 的工具名和参数，忽略增量代码。5 秒内相同请求复用结果，每个 ID 单独回传
   `input.tool_result` 的字符串 `content`。10 秒内第 7 个有效请求触发断开，防止连续调用失控。

### 5.5 全双工输入输出

1. 连接 5.5 输入地址，验证服务端不会自动生成任务回答或工具请求，但可以响应外部文本朗读。
2. 发送一段音频，核对只返回一次最终转写。
3. 把转写交给测试 Agent，再把 Agent 文本注入同一个 5.5 会话并验证朗读。
4. 测试插话、取消和输入、输出闭环失败时的错误归属。

前四项首个失败即停，单项超时 30 秒。5.5 全双工输入输出未通过第 1 项时，设置页不允许
选择该组合。

## 9. 验证

自动测试覆盖分句、轮次合并、插话、已听位置、提问、Runtime 固定、设置及各选项的效果、
IPC 接线，以及 Renderer 的设置页、播放和会话状态。模型效果、延迟和真实音频链路以真实网关和真实 Agent 的端到端
运行为准，不用模拟网关代替。
