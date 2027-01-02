# 语音网关部署

在一台 Linux GPU 主机上部署 MiniCPM-o 4.5 或 MiniCPM-o 5.5 语音服务，供 GoodBuddy 的实时对话和语音助手使用。
服务只负责听和说，4.5 使用旧版 WebSocket 网关，5.5 使用 `/v1/realtime` WebSocket 协议，
具体协议见[技术设计](./technical-design.md)。部署完成后，GoodBuddy 设置中的模型选择必须与服务实际模型一致。

网关没有身份验证，也不加密，只能部署在可信内网。部署前先看[安全限制](#8-安全限制)。

## 1. 哪些内容验证过

| 内容 | 依据 |
| --- | --- |
| 网关启动参数、音色规则、协议 | 网关源码 `scripts/minicpm-voice-gateway.py` |
| 显存、启动时间、首声延迟 | 在 DGX（GB10，ARM64，Ubuntu 24.04）上实测，见[进度](./progress.md) |
| 安装依赖、用 systemd 启动、朗读、识别和打断 | 2026-12-27 在 DGX 上按本文的版本和配置重新部署后实测 |
| 更新网关脚本 | 2026-12-28 在 DGX 上备份、替换并重启后实测；2027-01-01 的停顿参数版本已在同一主机重启并验证 |
| 下载权重 | ModelScope 命令只试过下载单个文件；Hugging Face 在 DGX 上连接超时，没有验证。实测部署使用的是已有权重的副本 |
| 主机重启后自动启动 | **尚未验证**，只确认服务已设为开机启动 |
| x86_64 主机 | **尚未验证** |

在其他环境部署后，请把实际结果补到[进度](./progress.md)。

## 2. 硬件和系统

- Linux，x86_64 或 ARM64，NVIDIA GPU。网关固定使用 CUDA，不能只用 CPU 运行。
- 显卡驱动 580 或更高版本，下面安装的 PyTorch 使用 CUDA 13.0。DGX 上为 580.126.09。
- 显存：实测启动后约 26.8 GB，6 个音色轮流朗读一轮后约 28.3 GB。24 GB 显卡放不下，建议至少
  留出 32 GB。
- 磁盘：权重约 20 GB，Python 依赖约 5 GB，安装时的下载缓存另计。
- 网络：GoodBuddy 所在电脑能直接访问网关端口。

## 3. 安装依赖

使用 Python 3.12 建立独立环境。Ubuntu 24.04 自带 Python 3.12，但需要安装 `python3.12-venv`：

```bash
sudo apt install python3.12-venv
sudo mkdir -p /opt/goodbuddy-voice
sudo chown "$USER" /opt/goodbuddy-voice
cd /opt/goodbuddy-voice
python3.12 -m venv venv
```

安装依赖，x86_64 和 ARM64 使用同一组版本：

```bash
venv/bin/python -I -m pip install --only-binary :all: \
  torch==2.11.0 torchaudio==2.11.0 transformers==4.51.0 accelerate==1.16.0 \
  numpy==2.5.5 scipy==1.18.1 librosa==1.0.1 soundfile==0.14.0 pillow==10.4.0 \
  onnxruntime==1.32.0 onnx==1.24.0 hyperpyyaml==1.2.3 einops==0.8.2 tqdm==4.70.2 \
  av==19.1.0 websockets==17.0.1
venv/bin/python -I -m pip install --no-deps minicpmo-utils==1.0.6
```

访问 PyPI 很慢，或提示 `No matching distribution found for torch` 时，在两条命令的 `install` 后都加上
国内镜像 `-i https://mirrors.aliyun.com/pypi/simple/`。DGX 上直连 PyPI 失败，用此镜像约 25 分钟装完。

- 模型官方要求 `transformers==4.51.0`，不要升级。官方在 Python 3.10 和 PyTorch 2.8 以内测试；
  这里的版本比官方范围新，但在 DGX 上实际运行正常。
- `minicpmo-utils` 自带 `s3tokenizer` 和 `stepaudio2`，不要另外安装同名包。
- `minicpmo-utils` 必须使用 `--no-deps`：它声明的旧版本会与上面的版本冲突，其中 `decord` 也没有
  ARM64 Linux 包。`decord` 和 `moviepy` 只用于处理视频，网关不会用到。

确认 PyTorch 能使用 GPU，应输出 `True` 和显卡名称：

```bash
venv/bin/python -I -c "import torch; print(torch.cuda.is_available(), torch.cuda.get_device_name())"
```

## 4. 下载模型

权重从 [Hugging Face](https://huggingface.co/openbmb/MiniCPM-o-4_5) 下载，许可证为 Apache-2.0：

```bash
venv/bin/hf download openbmb/MiniCPM-o-4_5 --local-dir model
```

不能访问 Hugging Face 时，改用 [ModelScope](https://modelscope.cn/models/OpenBMB/MiniCPM-o-4_5)
的同名仓库。下载工具装在单独的环境中，避免改动网关的依赖，下载后可以删除：

```bash
python3.12 -m venv modelscope-venv
modelscope-venv/bin/python -I -m pip install modelscope
modelscope-venv/bin/modelscope download --model OpenBMB/MiniCPM-o-4_5 --local_dir model
```

需要完整下载：`assets/token2wav` 是朗读用的模型，`assets/HT_ref_audio.wav` 是默认女声。启动网关
会执行权重目录中的 Python 代码，因此只使用上述官方仓库。

语音检测模型来自 [Silero VAD](https://github.com/snakers4/silero-vad)，约 2.3 MB：

```bash
curl -fL -o silero_vad.onnx \
  https://raw.githubusercontent.com/snakers4/silero-vad/v6.0/src/silero_vad/data/silero_vad.onnx
echo "597d30b3ec076608d059477bb14cfeffdf951bf5cae370d38f65d33bbfe82004  silero_vad.onnx" | sha256sum -c
```

第二条命令应输出 `silero_vad.onnx: OK`。DGX 上直接下载曾中途停住，遇到时可在其他电脑下载后复制过去。

网关只用 v6.0 的 `silero_vad.onnx` 测试过，不要换成其他版本或同目录的其他 ONNX 文件。

## 5. 准备音色（可选）

“默认女声”始终可用。要增加音色，在一个目录中放入 WAV 文件：

```text
/opt/goodbuddy-voice/voices/
  男声.wav
  客服.wav
```

- 每个文件是一段 5～15 秒的单人清晰人声，不要有背景音乐。
- 文件名去掉 `.wav` 就是 GoodBuddy 中显示的音色名。
- 采样率不限，多声道会混成单声道。
- 增删文件后要重启网关。
- 权重目录的 `assets/` 中有几段官方示例音，可以复制过来改名使用。DGX 上的 5 个附加音色就来自
  这里，例如“男声”是 `system_ref_audio_2.wav`。
- 参考音的使用授权由部署者负责。

## 6. 启动

把仓库中的 `scripts/minicpm-voice-gateway.py` 复制到 `/opt/goodbuddy-voice/`，然后启动：

```bash
cd /opt/goodbuddy-voice
venv/bin/python -I minicpm-voice-gateway.py \
  --model /opt/goodbuddy-voice/model \
  --vad /opt/goodbuddy-voice/silero_vad.onnx \
  --voices /opt/goodbuddy-voice/voices
```

| 参数 | 默认值 | 含义 |
| --- | --- | --- |
| `--model` | 必填 | 权重目录 |
| `--vad` | 必填 | `silero_vad.onnx` 的路径 |
| `--voices` | 无 | 音色目录，没有附加音色时省略 |
| `--site` | 无 | 额外的依赖目录，可重复。依赖都装在同一环境中时不需要 |
| `--host` | `0.0.0.0` | 监听地址 |
| `--port` | `8765` | 监听端口 |

保留 `-I`：它避免当前目录中的同名文件被当作依赖导入。

启动时会加载权重、准备全部音色，并各试跑一次朗读和转写，DGX 上 6 个音色约需 1 分半钟。看到下面
两行后才能连接，在此之前端口不会打开：

```text
model ready in …s
listening on ws://0.0.0.0:8765
```

### 开机自启

创建 `/etc/systemd/system/goodbuddy-voice.service`，把 `<用户>` 换成运行网关的普通用户：

```ini
[Unit]
Description=GoodBuddy voice gateway
After=network-online.target
Wants=network-online.target

[Service]
User=<用户>
WorkingDirectory=/opt/goodbuddy-voice
ExecStart=/opt/goodbuddy-voice/venv/bin/python -I /opt/goodbuddy-voice/minicpm-voice-gateway.py --model /opt/goodbuddy-voice/model --vad /opt/goodbuddy-voice/silero_vad.onnx --voices /opt/goodbuddy-voice/voices
Restart=on-failure
RestartSec=10

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now goodbuddy-voice
journalctl -u goodbuddy-voice -f
```

该用户需要有可写的主目录，`transformers` 会在其中缓存模型代码。模型线程出错时网关会主动退出，
由 systemd 重新启动。

### 更新网关

只需替换脚本，依赖、权重和音色不变。重启期间约 2 分钟不能使用语音，正在进行的会话会断开。先把新版
GoodBuddy 仓库中的 `scripts/minicpm-voice-gateway.py` 复制到主机的 `/tmp/`，然后备份、替换并重启：

```bash
cd /opt/goodbuddy-voice
cp -p minicpm-voice-gateway.py minicpm-voice-gateway.py.bak
cp /tmp/minicpm-voice-gateway.py minicpm-voice-gateway.py
sudo systemctl restart goodbuddy-voice
journalctl -u goodbuddy-voice -f
```

日志再次出现 `listening on` 后即可使用。需要回退时，把 `.bak` 文件复制回原名，再重启服务。

“边说边转写”需要包含 `transcribe-early` 的脚本，可用 `grep transcribe-early minicpm-voice-gateway.py`
确认。旧网关不报错，只是没有加速。该功能不需要新的启动参数，由 GoodBuddy 的设置控制，默认开启。

GoodBuddy 还会在每次连接后发送 `turn-end-silence`，设置“停顿多久算说完”。单位是毫秒，
允许范围为 200～5000，默认 1000（1 秒）：

```json
{"type":"turn-end-silence","ms":1000}
```

旧网关会忽略这条命令并继续使用原来的约 0.7 秒。更新后的网关会把参数限制在上述范围内，
不会因为客户端传入异常数值而失去轮次结束判断。

## 7. 连接 GoodBuddy

先在 GoodBuddy 所在的电脑上确认网络可达，应返回音色名称列表：

```bash
curl http://<主机>:8765/voices
```

Windows PowerShell 中使用 `curl.exe`。

然后打开“应用中心 → 语音助手 → 设置 → 模型设置”：

1. “模型”选择“MiniCPM-o 4.5”。
2. “语音服务地址”填写 `ws://<主机>:8765`，不需要 SSH 隧道。
3. 点击“测试连接”。“连接”“朗读”“识别”“打断”检查网关，“Agent”检查当前 Agent。
4. 选择音色并试听。

DGX 实测朗读首声约 1.1～2.1 秒；开启“边说边转写”时，从说完到收到文字约 1～3 秒，话越长越慢。
停顿设置只影响 VAD 何时结束用户轮次：调短会更快提交，调长能容忍更长的思考停顿。可用来
判断自己的部署是否明显偏慢。

### MiniCPM-o 5.5

5.5 使用独立的 `/v1/realtime` WebSocket 服务，不读取 4.5 网关的 `speak`、`ready` 和
二进制音频协议。GoodBuddy 选择 5.5 后，地址应填写完整的 Realtime 路径，例如：

```text
ws://<主机>:8066/v1/realtime
```

设置页的连接测试会创建临时会话，用静音 Unit 驱动一句试听，并检查返回的 PCM 是否非零。
它不注册工具。工具回传、插话和播放确认需要另外运行[验收脚本](./progress.md)。

5.5 外部 Agent 语音输入输出模式仍只配置一个 5.5 `/v1/realtime` 地址。GoodBuddy Agent
生成的外部回答必须注入同一 5.5 会话并由 5.5 朗读，不得在用户选择 5.5 后切换到 4.5
输出服务。只有在真实服务确认支持 transcription-only、外部回答注入和语音输出后，
GoodBuddy 才允许开始该模式。

DGX 使用仓库的 `scripts/minicpm-o-55-gateway.py`，参考 CPM-o Desktop 实现 Linux 桥接，
不需要 Desktop 管理器、Demo 或独立 Worker。`minicpm-o-55-gateway.service` 以 `user` 运行，
在 `/home/user/voice-eval/gateway` 下用 `/home/user/voice-eval/mini55/venv/bin/python`
启动同名脚本（Python 3.12、websockets 17）。上游固定为 `ws://127.0.0.1:19095/backend`。

- `MINICPM_GATEWAY_HOST=10.7.0.152`，同时监听回环地址；`MINICPM_GATEWAY_PORT` 默认 `8066`。
- `MINICPM_REFERENCE_AUDIO=/home/user/voice-eval/gateway/voices/男声.wav`。启动时扫描同目录的
  `*.wav`，客户端用不带扩展名的名称选择音色，留空使用默认值。
- 检查 `systemctl is-active minicpm-o-55-{gateway,realtime}`、`curl -fsS localhost:19095/health`
  和 `curl -fsS localhost:8066/v1/info`。当前上下文为 4096。网关拒绝带 Origin 的连接，
  不提供身份认证。引擎自身监听所有接口，需同时限制两个端口的访问范围。

当前 DGX 的 5.5 已由 `minicpm-o-55-realtime.service` 管理，使用 Q4_K_M 权重监听 `19095`，
并设置为开机自启和异常重启。旧的 `goodbuddy-voice.service`（4.5）已停止并禁用；该服务的
Python 环境仍有 `transformers` 与 `tokenizers` 版本冲突，未在本轮修复。

## 8. 安全限制

- 能访问端口的任何人都能使用网关。用防火墙只放行需要的网段，不要映射到公网。例如：

  ```bash
  sudo ufw allow from <内网网段> to any port 8765 proto tcp
  ```

- `ws://` 不加密，麦克风音频和朗读文本在网络上是明文。
- 网关自身不提供 `wss://`。GoodBuddy 接受 `wss://` 地址，但通过反向代理使用没有验证过。
- 网关不保存音频和文字，日志只记录启动信息和错误。

## 9. 常见问题

| 现象 | 处理 |
| --- | --- |
| “无法连接语音服务，请检查网关地址和网络” | 确认日志已出现 `listening on`，再用上面的 `curl` 检查地址和防火墙 |
| “语音服务正在被另一个会话使用” | 网关同一时间只服务一个会话。等另一个会话、试听或连接测试结束。多人同时使用需要各自运行网关 |
| “语音服务没有提供音色列表，请更新网关” | 网关脚本是旧版，按第 6 节更新 |
| “此地址运行的是 …，不是所选的 …” | 地址指向了其他模型的网关，检查地址和提供方 |
| 新放入的音色没有出现 | 确认扩展名是小写 `.wav`，重启网关后点击“重新读取” |
| 启动时报 CUDA 显存不足 | 用 `nvidia-smi` 查看占用，停止其他使用 GPU 的程序 |
| 会话中途断开 | 跨 VPN 时出现过，原因未确认。先检查网络，再查看网关日志是否重启过 |
