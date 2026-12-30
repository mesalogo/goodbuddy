# 模型思考级别配置 PRD

## 文档信息

| 项目 | 内容 |
| --- | --- |
| 状态 | 规则已按官方文档核对，待确认后实施 |
| 版本 | 0.3 |
| 日期 | 2026-12-29 |
| 适用产品 | GoodBuddy 桌面端 |
| 关联领域 | 模型连接、直连模型 Agent、Continue、远程 Agent |

0.3 的主要变化：规则表改为“匹配条件 + 可用选项”，参数写法只由协议决定；界面直接显示
模型支持的级别，取消“快速、平衡、深入、极致”换算；增加参数被拒绝时的重试和手动检测。

## 1. 背景

用户目前只能在模型连接的自定义请求体中填写思考参数，需要自己查服务商文档。产品没有
思考级别字段，也不提示参数在哪些协议和 Runtime 中生效。

模型返回的 `reasoning` 或 `thinking` 内容已经可以解析和展示。它是返回结果，不能反推
请求使用的思考级别。

思考配置适用于 Anthropic Messages、OpenAI Responses 和 OpenAI Chat Completions
三种文本协议，不适用于 OpenAI Images Generations。

## 2. 用户问题

- 无法在 GoodBuddy 中判断模型支持哪些思考级别。
- 同一含义在不同协议中使用不同字段。
- “上下文上限”和“Anthropic 最大输出”容易被误解为思考强度。
- 部分服务对不认识的参数返回 HTTP 200 并忽略，用户看不出设置没有生效。

## 3. 产品目标

1. 在模型连接中提供一个“思考程度”控件，只列出当前模型可用的选项。
2. 用一张简短的规则表覆盖常用模型，认不出的模型不发送思考字段。
3. 参数被拒绝时请求仍能完成，并告知用户。
4. 现有模型连接升级后请求内容不变。

## 4. 非目标

- 不自动探测模型能力，不根据用户输入判断任务难度。
- 不提供思考 Token 预算控件。需要预算时使用高级 JSON。
- 不把不同服务商的同名级别视为等价。
- 不管理 OpenCode、Pi 和 DeepSeek Harness 自己的思考配置。
- 首版不做会话级切换，不在聊天输入框旁增加思考按钮。

## 5. 产品方案

### 5.1 思考参数规则

#### 5.1.1 参数写法

参数写法只由模型连接的协议决定：

| 协议 | 选择级别 | 选择“关闭” |
| --- | --- | --- |
| OpenAI Responses | `reasoning.effort: <级别>` | `reasoning.effort: "none"` |
| OpenAI Chat Completions | `reasoning_effort: <级别>` | `reasoning_effort: "none"` |
| Anthropic Messages | `thinking.type: "adaptive"` 和 `output_config.effort: <级别>` | `thinking.type: "disabled"`，不发送 effort |

选择“自动”时不发送任何思考字段。

各服务商另有 `thinking.type`、`enable_thinking`、`think` 等开关。首版覆盖的模型都能用
上表的写法关闭思考，因此不使用这些字段：

- DeepSeek：`reasoning_effort: "none"` 已实测可关闭思考，见 9.2。
- vLLM：收到 `none` 时向聊天模板注入 `enable_thinking=false`，收到 `low`、`medium` 或
  `high` 时注入 `enable_thinking=true`。
- Ollama：`none` 请求关闭思考，已用 Qwen3.8 实测，见 9.3；只有开关的模型把其他级别当作
  开启。

Claude Opus 4.6 至 4.8 和 Sonnet 4.6 默认不思考，只发送 effort 不会开启思考，所以选择
级别时同时发送 `adaptive`。对默认思考的 Claude 5 系列，这与省略 `thinking` 等效。

#### 5.1.2 界面选项

| 界面选项 | 发送值 |
| --- | --- |
| 自动 | 不发送 |
| 关闭 | 见 5.1.1 |
| 开启 | `high`，仅用于只有开关的模型 |
| 低 / 中 / 高 / 很高 / 最高 | `low` / `medium` / `high` / `xhigh` / `max` |

#### 5.1.3 匹配方法

- 模型名转为小写，把 `.` 视为 `-`，然后做包含匹配。代理改名后的 `sub-gpt-5.6-sol`
  仍能命中 `gpt-5.6`。
- 协议也必须符合。规则从上到下匹配，第一条命中的生效。
- 没有命中时，控件只显示“自动”，并提示可以使用高级 JSON。

#### 5.1.4 首版规则表

| 序号 | 模型名包含 | 协议 | 可用选项（“自动”始终可用） |
| --- | --- | --- | --- |
| 1 | `gpt-5.6` | Responses、Chat Completions | 关闭、低、中、高、很高、最高 |
| 2 | `gpt-5.5`、`gpt-5.4`，不含 `-pro` | Responses、Chat Completions | 关闭、低、中、高、很高 |
| 3 | `gpt-6-sol`、`gpt-6-luna` | Responses | 关闭、低、中、高、很高、最高 |
| 4 | `gpt-6-astra`、`gpt-6.1-sol`、`gpt-6.3-astra` | Responses | 低、中、高、很高、最高 |
| 5 | `claude-opus-5-5`、`claude-opus-5-6`、`claude-sonnet-5-5`、`claude-sonnet-5-6`、`claude-fable-5`、`claude-mythos-5` | Messages | 低、中、高、很高、最高 |
| 6 | `claude-opus-5`、`claude-sonnet-5`、`claude-haiku-5-5`、`claude-opus-4-8`、`claude-opus-4-7` | Messages | 关闭、低、中、高、很高、最高 |
| 7 | `claude-opus-4-6`、`claude-sonnet-4-6` | Messages | 关闭、低、中、高、最高 |
| 8 | `deepseek-flash`、`deepseek-v4-flash`、`deepseek-v4-pro`，服务地址不属于 `aliyuncs.com` | Chat Completions | 关闭、低、高、最高 |
| 9 | `qwen3`，不含 `thinking`、`instruct`、`coder`，服务地址不属于 `aliyuncs.com` | Chat Completions | 关闭、开启 |
| 10 | `qwen4-35b`，服务地址不属于 `aliyuncs.com` | Chat Completions | 关闭、低、高、很高 |

说明：

- 规则 3、4 只用于 Responses。OpenAI 文档说明 GPT-6 Astra 和 GPT-6.1 Sol 在 Chat
  Completions 中不支持函数调用，GPT-6 Sol 和 Luna 只在 `none` 时支持；GoodBuddy 的
  Agent 请求需要工具。GPT-6.3 Astra 的 Chat Completions 还可能拒绝 `max`。
- `gpt-6.2-astra` 和 `gpt-6.2-sol` 的模型页只说明拒绝 `none`，没有列出完整级别，
  暂不收录。
- Claude Opus 4.5 和 Haiku 4.5 不接受 `adaptive`，需要 Token 预算，暂不收录。
- 规则 9 面向 vLLM 和 Ollama 上的 Qwen3。旧版本服务可能忽略 `reasoning_effort`，
  用户可以通过手动检测确认。
- `deepseek-v4-flash` 是 DeepSeek 官方仍接受的旧名称，请求由 `deepseek-flash` 处理。
- 规则 10 依据 vLLM 的 Qwen4-35B-A3B 部署说明。该模型的聊天模板用 `off` 表示关闭，
  vLLM 接口要求传 `none`。
- 百炼上的同名模型取值不同，所以规则 8 至 10 排除百炼地址。

#### 5.1.5 后续候选

以下服务已查过文档，首版不收录：

| 服务 | 已确认的行为 | 接入前要处理的问题 |
| --- | --- | --- |
| 百炼 `qwen4-max`、`qwen3.8-*`、`qwen3.6-flash` | `reasoning_effort` 可用，`none` 关闭思考 | 高档位会合并，例如 `high`、`xhigh`、`max` 同为一档 |
| 百炼其他 Qwen 模型 | 使用 `enable_thinking` | 需要新增一种写法 |
| 百炼上的 DeepSeek、GLM、Kimi | 级别多为 `low`、`high`、`max` 的子集 | 未说明是否接受 `none` |
| 智谱 GLM-5.2 及以上 | 支持 `reasoning_effort`；5.3 和 5.4 不能关闭思考 | 5.2 以前的型号只有 `thinking.type` |
| Gemini 兼容接口 | 支持 `reasoning_effort`；仅 2.5 系列可用 `none` 关闭 | 各型号对 `minimal` 和 `xhigh` 的支持不同 |

豆包、Grok 和 OpenRouter 尚未核对。

### 5.2 用户界面

“思考程度”位于模型连接详情的最大输出设置之后、高级 JSON 之前：

```text
思考程度   [自动 v]            [检测是否生效]
           自动 / 关闭 / 低 / 中 / 高 / 很高 / 最高
说明       自动：使用模型默认设置
生效范围   直连模型、Continue、远程 Agent
```

- 下拉框只列出规则表给出的选项。
- 新连接和旧连接默认为“自动”。
- 修改模型名、协议或地址后，原选项不再可用时恢复为“自动”并提示。
- 高级 JSON 已包含 `reasoning`、`reasoning_effort`、`thinking`、`output_config`、
  `enable_thinking`、`think` 或 `chat_template_kwargs` 时，控件停用并显示“由高级 JSON
  指定”，GoodBuddy 不再添加思考字段。

### 5.3 请求行为

- 优先级：高级 JSON，其次是“思考程度”控件。两者都没有时不发送思考字段。
- 直连模型请求返回 400，且错误信息明确提到本次发送的思考字段时，去掉思考字段重试
  一次。重试成功后提示“当前模型不接受该思考设置，已按默认设置完成”，同一次运行的
  后续请求不再发送该字段。
- 其他错误沿用现有重试规则。
- Continue 自己发送模型请求，不做上述重试，直接显示服务商错误。
- 取消、超时和工具轮次沿用现有行为。

### 5.4 手动检测

“检测是否生效”使用当前选项发送一次简短的真实请求。以下任意一项视为有思考证据：返回
非空思考内容、返回思考块，或 usage 中的思考 Token 大于 0。Claude 新型号默认返回空的
思考文本，因此需要同时检查思考块和 usage。

| 当前选项 | 检测结果 | 显示 |
| --- | --- | --- |
| 任意 | 400，且错误指向思考字段 | 被拒绝 |
| 关闭 | 有思考证据 | 未生效 |
| 关闭 | 没有思考证据，另发一次不带思考字段的请求后有思考证据 | 有效 |
| 关闭 | 两次请求都没有思考证据 | 无法判断 |
| 开启或某个级别 | 有思考证据 | 思考已开启 |
| 开启或某个级别 | 没有思考证据 | 无法判断 |

检测会产生少量费用，仅在用户点击时执行。结果只用于提示，不修改规则表或用户选择。
检测不比较相邻级别，因为单次请求的思考 Token 波动较大，见 9.2。

## 6. 功能需求

### FR-1 模型能力识别

系统按 5.1.3 和 5.1.4 识别模型。没有命中规则的模型只显示“自动”。

### FR-2 OpenAI 兼容协议

Responses 使用 `reasoning.effort`，Chat Completions 使用 `reasoning_effort`，同一请求
不同时发送两者。

### FR-3 Anthropic 协议

选择级别时发送 `thinking.type: "adaptive"` 和 `output_config.effort`；选择“关闭”时只发送
`thinking.type: "disabled"`。Token 预算仅通过高级 JSON 配置。

### FR-4 Runtime 范围

直连模型、Continue 和远程 Agent 使用同一套规则。界面不得把 OpenCode、Pi 和 DeepSeek
Harness 显示为已生效。

### FR-5 配置校验

保存时校验所选选项在当前规则中可用。高级 JSON 继续使用现有校验。

### FR-6 请求可观测性

请求失败时，活动记录显示协议、模型、思考设置来源和错误类别，不包含 API Key、
Authorization 头和用户消息。

### FR-7 默认行为

旧配置和选择“自动”的连接不发送思考字段，请求内容与升级前一致。

### FR-8 连接测试

“保存并测试模型”使用当前思考设置，并沿用 5.3 的 400 处理。测试成功只表示连接可用，
不显示为思考设置已生效。

### FR-9 参数被拒绝时的处理

直连模型按 5.3 去掉思考字段重试一次并提示用户。

### FR-10 与高级 JSON 的关系

高级 JSON 包含思考字段时，“思考程度”控件停用，请求以高级 JSON 为准。

### FR-11 规则表

规则只包含匹配条件和可用选项。新增规则前必须核对官方文档，并在第 11 节附上链接。

### FR-12 配置存储

模型连接只保存用户选择的选项，不保存展开后的请求字段。规则更新后按新规则生成请求。

### FR-13 手动检测

系统提供 5.4 定义的手动检测，并区分“接口接受”和“确认生效”。

## 7. 验收标准

- [ ] 三种文本协议按 5.1.1 发送对应字段。
- [ ] 旧连接和选择“自动”的连接请求体不变。
- [ ] 图像生成连接不显示思考程度。
- [ ] 每条规则只显示表中列出的选项，`sub-gpt-5.6-sol` 命中规则 1。
- [ ] `claude-opus-5-6` 命中规则 5，不显示“关闭”；`claude-opus-5` 命中规则 6。
- [ ] 百炼地址上的 `deepseek-v4-pro`、Qwen3 和 Qwen4 模型只显示“自动”。
- [ ] `Qwen4-35B-A3B` 命中规则 10，`Qwen3.6-35B-A3B-NVFP4` 命中规则 9。
- [ ] 高级 JSON 包含思考字段时控件停用，请求不重复添加字段。
- [ ] 400 明确指向思考字段时重试一次并提示；其他 400 不触发该重试。
- [ ] 手动检测覆盖 5.4 的六种结果。
- [ ] 直连模型、Continue 和远程 Agent 对同一连接生成相同的思考字段。
- [ ] 日志和检测结果不包含凭据和用户消息。
- [ ] 取消、超时、重试、工具调用和上下文压缩的现有测试通过。

## 8. 当前代码依据

- 模型连接字段及协议定义：[src/shared/contracts.ts](../../../src/shared/contracts.ts)
- 自定义请求体校验和合并：[src/shared/model-request-customization.ts](../../../src/shared/model-request-customization.ts)。
  合并时 Runtime 字段会覆盖同名的自定义字段，因此必须先检查高级 JSON 再添加思考字段。
- 直连模型请求构造：[src/main/agent/model-runtime.ts](../../../src/main/agent/model-runtime.ts)。
  Chat Completions 响应解析已兼容 `reasoning_content`、`reasoning` 和 `thinking`，可以读取
  vLLM 改名后的字段。
- Continue 模型配置：[src/main/agent/continue-host-adapter.ts](../../../src/main/agent/continue-host-adapter.ts)
- 模型设置界面：[src/renderer/src/SettingsPanel.tsx](../../../src/renderer/src/SettingsPanel.tsx)

## 9. 环境模型实测

测试读取仓库中的本地环境文件，直接请求模型端点，没有经过桌面 UI 和 GoodBuddy Runtime。
本节不记录 API Key 和完整请求。测试环境设置了 `NODE_TLS_REJECT_UNAUTHORIZED=0`，生产验证
不得依赖该设置。

### 9.1 2026-10-17：字段接受情况

| 协议 | 模型 | 请求字段 | 结果 |
| --- | --- | --- | --- |
| OpenAI Responses | `sub-gpt-5.6-sol` | `reasoning.effort`：`low`、`high` | 均为 HTTP 200，`reasoning_tokens` 为 0 |
| Chat Completions | `deepseek-flash` | `reasoning_effort`：`low`、`high` | 均为 HTTP 200，未返回思考 Token 明细 |
| Anthropic Messages | `claude-sonnet-5` | 预算 1,024；`adaptive` 加 effort `high` | 均为 HTTP 200，`thinking_tokens` 为 0 |

### 9.2 2026-12-29：DeepSeek 级别

`deepseek-flash`，同一道计数题，每个级别请求一次：

| `reasoning_effort` | HTTP | 思考 Token | 思考内容字符数 |
| --- | --- | --- | --- |
| `none` | 200 | 0 | 0 |
| `low` | 200 | 129 | 386 |
| `high` | 200 | 87 | 251 |
| `max` | 200 | 93 | 252 |

另一次补测中，`deepseek-flash` 默认会思考，`thinking.type: "disabled"` 可以关闭；错误写法
`enable_thinking: false` 返回 HTTP 200，但模型仍然思考。

旧名称 `deepseek-v4-flash` 使用 9.3 的算术题测试，响应中的模型名为 `deepseek-flash`。不发送、
`low` 和 `high` 的思考 Token 分别为 25、23 和 23，`none` 为 0。

### 9.3 2026-12-29：Ollama 上的 Qwen3.8

Ollama 0.40.13，模型 `orcarouter/Qwen3.8-27B-Uncensored:latest`，使用 `/v1/chat/completions`，
同一道算术题。`/api/show` 返回 `thinking.values` 为 `[false, true]`，默认值为 `true`，即该模型
只有开关。

| `reasoning_effort` | HTTP | 思考内容字符数 | 输出 Token |
| --- | --- | --- | --- |
| 不发送 | 200 | 122 | 44 |
| `none` | 200 | 0 | 2 |
| `low` | 首次 500，重试 200 | 125 | 47 |
| `high` | 200 | 124 | 45 |

首次 `low` 的错误为模型运行时 `unexpected EOF`，没有指向思考字段，重试后成功。

### 9.4 结论

- DeepSeek 的“关闭”已确认生效。`low`、`high` 和 `max` 均被接受并开启思考，单次测试没有
  显示出级别差异。
- OpenAI 和 Claude 的测试端点接受了字段，尚未确认生效。后续补测时 OpenAI 代理返回 502，
  Claude 代理没有返回思考内容。
- Ollama 上 Qwen3.8 的“关闭”已确认生效，`low` 和 `high` 都开启思考，符合规则 9。
- vLLM 尚未实测，规则依据官方文档。
- HTTP 200 不能作为思考设置生效的依据。

## 10. 实现顺序

1. 在 `src/shared` 实现规则表和字段生成函数，并在模型连接中保存所选选项。
2. 接入直连模型、Continue 和远程 Agent。
3. 实现 400 重试和手动检测。
4. 增加设置界面。
5. 使用真实端点验证 OpenAI、Claude、DeepSeek，以及 vLLM 或 Ollama 上的 Qwen3。

## 11. 外部依据

核对日期为 2026-12-29。

- [OpenAI Reasoning models](https://developers.openai.com/api/docs/guides/reasoning)：级别、
  GPT-6 系列对 `none` 和函数调用的限制。各型号级别见
  [模型页](https://developers.openai.com/api/docs/models)。
- [Claude Effort](https://platform.claude.com/docs/en/build-with-claude/effort)：各型号的 effort
  级别和默认值。
- [Claude Thinking configuration](https://platform.claude.com/docs/en/build-with-claude/thinking/reference/configuration)：
  各型号对 `adaptive` 和 `disabled` 的支持，以及思考文本的默认返回方式。
- [DeepSeek Thinking Mode](https://api-docs.deepseek.com/guides/thinking_mode)：级别和兼容值映射。
  该页的 Chat Completions 部分未列出 `none`，“关闭”依据 9.2 的实测。
- [vLLM Reasoning Outputs](https://docs.vllm.ai/en/stable/features/reasoning_outputs/)：
  `enable_thinking` 自动注入和响应字段改名。
- [vLLM Qwen4-35B-A3B 部署说明](https://recipes.vllm.ai/Qwen/Qwen4-35B-A3B)：
  `reasoning_effort` 的可用级别和关闭方式。
- [DeepSeek Models & Pricing](https://api-docs.deepseek.com/quick_start/pricing)：
  `deepseek-v4-flash` 旧名称的处理方式。
- [Ollama OpenAI compatibility](https://docs.ollama.com/api/openai-compatibility)：
  `reasoning_effort` 的映射方式。
- [百炼 Chat Completions](https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-chat-completions)：
  `reasoning_effort` 和 `enable_thinking` 的适用型号。
- [Gemini OpenAI compatibility](https://ai.google.dev/gemini-api/docs/openai)：
  `reasoning_effort` 的映射和关闭限制。
