# 语音模块总览（ASR / TTS / 打断）

本目录是语音线的文档与调音记录；**可运行代码已按领域归并到仓库对应模块目录**，不再使用个人姓名顶层目录。

```text
voice/                   语音服务端模块（Python 包）
  asr/                   流式识别（FunASR paraformer-zh-streaming）
  tts.py                 流式合成（CosyVoice，含语调与 speech_rate）
  lab.py                 实验室 IndexTTS-2.5 客户端
  live_server.py         联调台：麦克风 → 识别 → 回复 → 合成 → 播放 → 打断
  README.md              接口、参数、实测与未验证项
web/audio/               浏览器采集与播放（startCapture / createPlayer）
tools/asr/feed_wav.py    把 wav 当麦克风喂进去，逐行打印该发的帧
tools/voice/             实验室 TTS 服务端、云端渲染、试听页导出、首包探针
tests/voice/             语音单元测试
assets/voice/final/      小卡 / 小红 / 小优 三种音色各 13 句成品 + manifest
docs/voice/              本目录：调参记录、音源与录制说明、中期报告
requirements-asr.txt     识别环境锁定
```

## 怎么跑

```bash
# 只验证模块（不需要模型和网络）
python -m pytest tests/voice -q

# 真识别联调台（FunASR 本地，不联网）
.venv-asr/bin/python -m voice.live_server
# 浏览器打开 http://127.0.0.1:8420/tools/voice/live.html

# 云端合成（需要控制台导出的 CSV，运行期读取，不落盘）
.venv-asr/bin/python -m voice.live_server --creds ~/Desktop/xxx-apiKey-xxx.csv
```

## 对外入口

| 入口 | 签名 | 使用方 |
| --- | --- | --- |
| `voice.asr.open_stream` | `(session_id, on_transcript, *, on_speech, on_error)` → `feed/close` | `app/` |
| `voice.tts.synthesize` | `(text, voice_style, cancelled, *, voice, speech_rate)` → `Iterator[(pcm, sr)]` | `app/media.py` |
| `web/audio` `startCapture` | `({onAudio, onInterrupt, getActiveTurn})` → `stopCapture()` | 页面 |
| `web/audio` `createPlayer` | `({onPlayback, onLevel})` → `queueAudio/stopTurn/dispose` | 页面 |

语音在系统里是配角：视觉出弱线索，语音给内容、`speech_features` 佐证，以及摄像头不可用时的兜底（见 [`voice/README.md`](../../voice/README.md) 的「视觉为主，语音佐证」与 [`docs/architecture.md`](../architecture.md)）。

## 还没做完

- 云端 TTS 首包 P95 与 `speech_rate` 真变速未测（等凭据）；
- 双向语音验收：普通接话 20 次、有效打断 20 次尚无数据；
- 8 种语调还差 130 条未渲染（`voice-tuning.md` 有依据）；
- `docs/model-lock.md` 未补。

## 新增音色（后续男声等）

1. 实验室服务端 `tools/voice/lab_tts_server.py` 的 `VOICES` 增加新音色的 `id / name / ref`；参考音放在实验室 `refs/refix/`（不提交 wav 到仓库），按需设置 `backend`（base/lora）与固定 `duration_factor`。训练/合并的新模型权重也留在实验室，不入库。
2. 客户端 `voice/lab.py` 的 `VOICES` 增加同一个 `id -> 中文名`；如需额外的客户端时长系数，再加入 `VOICE_DURATION_SCALE`。
3. 若云端回退也要提供该音色，在 `voice/tts.py` 的 `VOICES` 与 `~/.cache/voice-cloud/voices.json` 中登记对应复刻音色。
4. 页面音色下拉由 `/api/session/bootstrap` 返回的 `voices` 动态生成，无需在前端硬编码；重启服务并在 `/health` 确认新音色出现后，用户即可在选择音色。
