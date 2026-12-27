# 语音网关部署

在一台 Linux GPU 主机上部署 MiniCPM-o 4.5 语音网关，供 GoodBuddy 的实时对话和语音助手使用。
网关只负责听和说，协议见[技术设计](./technical-design.md)。

网关没有身份验证，也不加密，只能部署在可信内网。部署前先看[安全限制](#8-安全限制)。

## 1. 哪些内容验证过

| 内容 | 依据 |
| --- | --- |
| 网关启动参数、音色规则、协议 | 网关源码 `scripts/minicpm-voice-gateway.py` |
| 显存、首声延迟 | 在 DGX（GB10，ARM64）上实测，见[进度](./progress.md) |
| 依赖版本 | 以模型官方说明为准，并确认 Python 3.10 在 x86_64 和 ARM64 上都能解析出一组预编译包 |
| 从零按本文安装并启动 | **尚未验证**。现有 DGX 环境的实际版本也没有与本文核对 |

首次按本文部署后，请把实际结果补到[进度](./progress.md)。

## 2. 硬件和系统

- Linux，x86_64 或 ARM64，NVIDIA GPU 和可用的驱动。网关固定使用 CUDA，不能只用 CPU 运行。
- 显存：实测启动后约 26.8 GB，6 个音色轮流朗读一轮后约 28.3 GB。24 GB 显卡放不下，建议至少
  留出 32 GB。
- 磁盘：权重约 20 GB，另需给 Python 依赖留出空间。
- 网络：GoodBuddy 所在电脑能直接访问网关端口。

## 3. 安装依赖

模型官方在 Python 3.10 上测试，并要求 `transformers==4.51.0`，其他版本可能不兼容。系统自带的
Python 往往更新，因此用 [uv](https://docs.astral.sh/uv/) 建立独立环境：

```bash
sudo mkdir -p /opt/goodbuddy-voice
sudo chown "$USER" /opt/goodbuddy-voice
cd /opt/goodbuddy-voice
uv venv --python 3.10 venv
```

安装 PyTorch。x86_64：

```bash
uv pip install --python venv/bin/python torch==2.8.0 torchaudio==2.8.0
```

ARM64 改用 PyTorch 的 CUDA 源，并安装系统的 libsndfile，因为 `soundfile` 0.12.1 没有自带该库的
ARM64 包：

```bash
sudo apt install libsndfile1
uv pip install --python venv/bin/python torch==2.8.0 torchaudio==2.8.0 \
  --index-url https://download.pytorch.org/whl/cu129
```

然后安装其余依赖，两种架构相同：

```bash
uv pip install --python venv/bin/python \
  transformers==4.51.0 accelerate 'numpy>=1.24.0' pillow==10.4.0 librosa==0.9.0 \
  'onnxruntime>=1.18.0,<=1.21.0' onnx hyperpyyaml 'tqdm>=4.66.0' einops==0.8.1 \
  'scipy>=1.10.0' soundfile==0.12.1 av 'websockets>=14' 'setuptools<81'
uv pip install --python venv/bin/python --no-deps minicpmo-utils==1.0.6
```

- `minicpmo-utils` 自带 `s3tokenizer` 和 `stepaudio2`，不要另外安装同名包。
- 使用 `--no-deps` 是因为它依赖的 `decord` 没有 ARM64 Linux 包。`decord` 和 `moviepy` 只用于处理
  视频，网关不会用到；需要的依赖已在上一条命令中列出。
- `librosa` 0.9.0 需要 `pkg_resources`，新版 `setuptools` 已将其移除，因此限制版本。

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
的同名仓库：

```bash
uvx modelscope download --model OpenBMB/MiniCPM-o-4_5 --local_dir model
```

需要完整下载：`assets/token2wav` 是朗读用的模型，`assets/HT_ref_audio.wav` 是默认女声。启动网关
会执行权重目录中的 Python 代码，因此只使用上述官方仓库。

语音检测模型来自 [Silero VAD](https://github.com/snakers4/silero-vad)，约 2.2 MB：

```bash
curl -fL -o silero_vad.onnx \
  https://raw.githubusercontent.com/snakers4/silero-vad/v6.3/src/silero_vad/data/silero_vad.onnx
```

使用 `silero_vad.onnx`，不要换成同目录的其他 ONNX 文件，网关没有用它们测试过。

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

启动时会加载权重、准备全部音色，并各试跑一次朗读和转写。看到下面两行后才能连接，在此之前端口不会打开：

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

更新网关时，用新版 GoodBuddy 仓库中的脚本覆盖旧文件，再执行
`sudo systemctl restart goodbuddy-voice`。

## 7. 连接 GoodBuddy

先在 GoodBuddy 所在的电脑上确认网络可达，应返回音色名称列表：

```bash
curl http://<主机>:8765/voices
```

Windows PowerShell 中使用 `curl.exe`。

然后打开“应用中心 → 语音助手 → 设置 → 模型设置”：

1. “提供方”选择“MiniCPM-o 4.5（自部署）”。
2. “语音服务地址”填写 `ws://<主机>:8765`，不需要 SSH 隧道。
3. 点击“测试连接”。“连接”“朗读”“识别”“打断”检查网关，“Agent”检查当前 Agent。
4. 选择音色并试听。

DGX 实测首声约 1.1～2.1 秒，可用来判断自己的部署是否明显偏慢。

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
| 启动时报 `No module named 'pkg_resources'` | `setuptools` 版本过新，重新安装 `'setuptools<81'` |
| 启动时提示找不到 sndfile 库 | ARM64 上安装系统包 `libsndfile1` |
| 启动时报 CUDA 显存不足 | 用 `nvidia-smi` 查看占用，停止其他使用 GPU 的程序 |
| 会话中途断开 | 跨 VPN 时出现过，原因未确认。先检查网络，再查看网关日志是否重启过 |
