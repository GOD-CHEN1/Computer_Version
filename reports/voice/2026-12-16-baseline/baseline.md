# 语音升级基线（2026-12-16）

- 分支：`feat/voice-supervision-20261216`
- 起点：`cbd716ac5924cb268ff9965523248318dfe4888e`（2026-12-15 的 `origin/main`）
- 范围：四个离线回归、Windows 单测、实验室单请求 G0 探针
- 状态：源码修复已提交并开 PR #46 送审（最新 head 以 PR 为准）；2026-12-17 完成第二轮复核修复，复验见 `revalidation-2026-12-17.md`；实验室 8440 队列补丁已于 2026-12-16T12:24:32Z 部署并复测；真机、双卡、T1 与盲听仍未做

四个离线回归使用合成事件、假时钟或假播放器，只能证明逻辑修复，不是实时性能或设备基准。

配套清单：`manifest.json`（冻结用例与版本）、`failures.md`（失败片段与处置）、`decision.md`（逐项判定）、
`sources.md`（来源与证据等级）、`rollback.md`（回退命令）、`latency.csv`（574 行数据、106 个试次，含 G0 与补丁后冒烟）。
`trace.jsonl`、`metrics.json`、`evidence.json`、`effective/`、`listening.csv` 属 T1/T2，本轮未运行，不预造。
早期三份探针 JSON（`cancel-repeat.json`、`queue-selftest-before.json`、`queue-selftest.json`）的 stdout
原为 cp936，已无损转换为 UTF-8；内容与轮次未变，转换后哈希以 `repro-before.json` 为准。

## 01 原故障（在纯净 `cbd716a` 上复现）

纯净树用 `git archive cbd716a | tar -x -C .audit-tmp/repro-cbd716a` 取得；所有命令都按指南要求加
`--expect=broken`，退出码 0 表示“确实复现了旧故障”。原始 JSON 在 `before/`，汇总在 `repro-before.json`。

| 回归 | 复现结果 | 直接原因 |
|---|---|---|
| `check-turn.py` | `transcript_then_segment` + 继续说话：1700 ms 与 4000 ms 各提交一轮；不继续时 1700 ms 就提交，没等到 hold | `app/transport.py` 的 final 分支用 `(legacy_asr or not saw_segment)` 推断旧适配器；真实适配器先发 final 再发 segment，final 到达时 `saw_segment` 仍为假，于是提前提交 |
| `check-late.py` | 首句延迟 4000 ms：3000 ms 报第一句 `TTS_UNAVAILABLE`，4200 ms 仍把第二句音频发给前端 | `deliver_audio()` 超时只把队首句子移出等待队列，没有停止整轮语音，后续句子被单独播放 |
| `check-style.py` | `unexpected_happy = [E01,E02,E03,E04]`；E07 正例正常 | `line_emotion()` / `_request()` 只做子串匹配，不区分否定与引号；“不开心”“并不好玩”“他说‘哈哈’”都触发了 happy 或笑声参考音 |
| `replay-gap.mjs` | `viewTurn=B`、字幕退回“第一句。”、`playback=null`；打断后 `stopped=[]`、`cancelTurns=[]` | 句间 `view.playback` 短暂为 null，`replay.mjs` 的保护条件只检查 `view.playback`，另一条 `listening` 把界面切走 |
| `pytest wanghao/tests/voice` | 旧记录 49 passed / 1 failed / 1 skipped；失败项 `test_model_label_hides_absolute_path` | Windows 的 `Path` 不把 POSIX 绝对路径视为绝对路径 |

`check-style.py` 用例的否定/引用覆盖：E01“你不开心吗？”、E02“这件事并不好玩。”、
E03“他说‘哈哈’，我听着却有点难受。”、E04“我没说‘我很开心’。”、E09“我记得你不喜欢我笑着说这件事。”。
E07“真棒！这一步是你自己做到了。”是必须保留的正例。

## 02 本轮修复

一次只改一个变量，各自配回归：

1. **ASR final / segment 身份**（`app/transport.py`）
   - 用显式的 `segment_capable` 标记分段适配器，不再用“还没见过 segment”推断旧协议。
   - 分段适配器的 final 只登记到 `pending_finals[input_id]`，由随后的 segment 带时长和媒体时间戳入缓冲；同 `input_id` 的 segment 到达即清除登记。
   - 若 segment 在 `_FINAL_GRACE_SECONDS = 1.0` 内缺失，才把 final 文本单独入缓冲，按 hold 提交一次。
   - 旧适配器（`open_asr` 不接受 `on_segment`）仍走“每个 final 立即提交”。
   - `AUDIO_GAP` / `ASR_UNAVAILABLE` 时同时清空 `pending_finals`。
2. **句间音频顺序**（`app/transport.py`）
   - 队首句子 3 s 没有音频块时，整轮语音降级为字幕：为所有未交付句子发一次 `TTS_UNAVAILABLE`，`audio_failed=True`。
   - 之后继续排空队列但不再向前端发送音频块，避免合成线程卡在满队列上；迟到音频被丢弃。
   - 不再出现“只播第二句”。
3. **语气线索的否定与引用**（`wanghao/voice/lab.py`）
   - `_spoken()` 把成对引号（中英文双引号、单引号、直角引号）内的内容等长遮蔽；未闭合引号遮蔽到句尾。
   - `_negated()` 检查线索词前紧邻的否定词（允许“很/太/是/会…”一个填充词）。
   - `_has_cue()` 至少一次未被否定的出现才算线索；`line_emotion()` 与笑声参考音判定共用。
   - E07 等明确正例保持 happy / 笑声参考音。
4. **句间播放状态保护**（`web/avatar-preview/replay.mjs`）
   - `turn.state` 的保护条件从“当前有 playback”扩展到“存在未播完的其他轮次句子”（`view.sentences`）。
   - 另一条 `listening/waiting/closing` 不再在句间空档切走界面。
5. **模型路径标签**（`wanghao/tools/voice/long_text_eval.py`）
   - `_model_label()` 同时用 `PurePosixPath` 与 `PureWindowsPath` 判断绝对路径；覆盖盘符、UNC、正反斜杠、末尾分隔符。
   - `组织/模型`（HF 标识）不是绝对路径，原样保留。
6. **实验室客户端与队列取消**（`wanghao/voice/lab.py`、`wanghao/tools/voice/lab_tts_server.py`）
   - 读线程阻塞在 `read1` 时，先调用 `/tts/{task_id}/cancel` 拿回执，再用后台线程关闭本地响应；Windows 上关闭 `HTTPResponse` 不再拖住生成器返回。
   - 队列/取消实现已并入仓库的 `lab_tts_server.py`：统一 worker 串行推理，请求带 `X-Task-ID`，排队中/在途都可取消；客户端在首包前、半句与断开时都会通知远端。
   - 线上 8440 的队列文件（sha256 `22a9ddf0…`）已于 2026-12-16T12:24:32Z 部署并复测（见 3.3）；其参考音是 B_cat3/13_cat3，与定稿的 B_cat4/13_cat2 不一致；2026-12-17 语音线确认重新部署以 B_cat4/13_cat2 为准，线上尚未重启。

改动文件与哈希见 `repro-before.json` 的 `after.source_sha256`。

## 03 修复后验证（2026-12-16 快照）

所有命令均在工作树根目录执行，证据在 `reports/voice/2026-12-16-baseline/`。本节数字是
2026-12-16 冻结时的快照；当前提交的复验数字、版本与源码哈希见 `revalidation-2026-12-17.md`，
两轮数字不混用。

| 检查 | 命令 | 结果 |
|---|---|---|
| 话轮 | `python -B check-turn.py .` | 退出 0，12/12 修复；继续说话只提交一次（4300 ms），不继续时 2500 ms 提交 |
| 句间音频 | `python -B check-late.py .` | 退出 0；1200 ms 两句按序播放；4000 ms 整轮降级为字幕（无音频、两句都有错误） |
| 语气 | `python -B check-style.py .` | 退出 0；`unexpected_happy=[]`，E07 正例仍为 happy |
| 前端状态 | `node replay-gap.mjs .` | 退出 0；界面停在 A、字幕“第二句。”、`playback=["A","s2"]`；打断后 `stopped=["A"]`、`cancelTurns=["A"]` |
| 语音单测 | `python -m pytest -q wanghao/tests/voice` | 55 passed, 1 skipped |
| 应用单测 | `python -m pytest -q tests` | 628 passed |
| 前端单测 | `node --test tests/*.test.mjs tests/web/*.test.mjs` | 19 passed |
| 探针自测 | `python -B probe-lab.py --self-test` | pass（合成数据） |
| 判定器自测 | `python -B test-gate.py` | 六种异常均被拦下 |

Node 使用便携版 v22.24.0（`%USERPROFILE%\tools\node-v22.24.0-win-x64`）；实验室与本机原先都没有 Node。
2026-12-17 复验改用 v20.20.2（`.audit-tools`），结果见 `revalidation-2026-12-17.md`。

## 04 实验室 G0（单请求，已预热）

服务为实验室 8440 的 `lab_tts_server_queue.py`（IndexTTS-2.5，base + 小卡 LoRA），绑定 GPU 1；
以下为**补丁重启前**的 G0：检查时队列为空、worker 存活，服务已预热约 7 天。GPU 0 正被他人任务
占用（97%），本轮未触碰。补丁重启后的三音色冒烟见第 05 节。

| 用例 | 音色 | 字数 | 首个完整 PCM | 有效能量确认 | 完成 | PCM 时长 | 客户端 RTF |
|---|---|---|---|---|---|---|---|
| S01 | B | 25 | 3789.7 ms | 3790.2 ms | 3804.8 ms | 5749.6 ms | 0.662 |
| E05 | 01 | 9 | 1705.4 ms | 1705.6 ms | 1720.2 ms | 2789.0 ms | 0.617 |
| P01 | 13 | 22 | 3401.7 ms | 3402.0 ms | 3435.6 ms | 4751.1 ms | 0.723 |

口径：`probe-lab.py` 的单 HTTP 请求，`first_pcm_ms` 含服务端整句合成，**不是耳端首声，也不是接话首声**；
服务端 RTF 与客户端读取交织，不能当作吞吐或并发结论。原始 JSON 在 `probe/`，完整部署信息在 `deployment.json`。

## 05 打断与取消实测

### 首包前取消，20 轮（实验室 8440，GPU 1，队列空，同一公开句）

| 指标 | P50 | P95 | 最大 |
|---|---|---|---|
| 取消到客户端生成器返回 | 78 ms | 94 ms | 109 ms |
| 取消到服务端队列清空 | 3469 ms | 3812 ms | 4031 ms |

20/20 无错误，最终 `depth=0`、`active=null`、worker 存活。客户端“停”在约 0.1 s 内完成；服务端声明
取消后仍要等当前推理产出第一段 WAV 才会检查取消点并释放，因此下一轮最长可能被阻塞约 4 s。
这正是工单 C 要求区分“本地停”和“GPU 释放”的原因；原始数据在 `probe/cancel-repeat.json`。

### 排队中取消：发现服务端响应不终止与 PENDING 泄漏

现场对实验室 8440 试run：A 占住 worker，B 排队时调用取消接口，B 的 HTTP 响应始终不结束。
隔离复现（未打补丁的本地副本）：B 响应在 6 s 后仍未结束，`PENDING` 残留 1；首包前取消同样
残留 1。根因是 `_emit()` 在 `cancel` 已置位时直接返回 False，队列 worker 对已取消任务调用
`_emit(end)` 永远不会写入终态，等待响应只能靠客户端断开退出；排队取消分支也没有 `PENDING.pop()`。

补丁后的隔离结果（假模型，本地 CPU，真实 HTTP/uvicorn）：

| 场景 | 响应结束 | PENDING 残留 | 再次取消回执 |
|---|---|---|---|
| 排队中取消（未补丁） | 6 s 后仍未结束 | 1 | `cancelled: true`（残留） |
| 排队中取消（补丁） | 1547 ms | 0 | `unknown_or_finished` |
| 首包前取消（补丁） | 296 ms | 0 | `unknown_or_finished` |

证据：`probe/queue-selftest-before.json`、`probe/queue-selftest.json`。

### 补丁部署与四类取消复测（2026-12-16T12:24:32Z）

经用户批准，已在实验室 8440 执行：备份原文件（sha256 `04df5658…`）、上传补丁（sha256 `22a9ddf0…`）、
校验哈希、重启 tmux `tts8440`、确认 `/health` 为 `ok=true, loaded=true`、队列为空、worker 存活。
服务仍绑定 GPU 1；GPU 0 仍为他人任务，未触碰。重启后三音色单请求冒烟正常：B/S01 首个完整 PCM
3862.2 ms、01/E05 1742.2 ms、13/P01 3619.8 ms。部署与复测证据：`probe/cancel-matrix-summary.json`、
`probe/lab-8440-postpatch-log.txt`。

四类时点各 20 轮，全部 80/80 成功、0 错误：

| 时点 | 轮数 | 成功 | 客户端取消/关闭 | 服务端队列清空 | 说明 |
|---|---|---|---|---|---|
| 首包前取消 | 20 | 20 | 取消到生成器返回 P50 78 / P95 94 / 最大 94 ms | P50 3344 / P95 3531 / 最大 3547 ms | 20/20 `depth=0`、worker 存活 |
| 排队中取消 | 20 | 20 | 取消请求 P50 63 / P95 125 / 最大 140 ms；本地关闭 0 ms | P50 3297 / P95 3531 / 最大 3578 ms | B 在 A 占 worker 时排队；20/20 二次取消为 `unknown_or_finished` |
| 半句（首块后，客户端） | 20 | 20 | 取消到生成器返回 P50 78 / P95 110 / 最大 110 ms | P50 125 / P95 125 / 最大 125 ms | 取消后音频块 0；服务端整句已合成完时队列已空 |
| 客户端断开（合成中） | 20 | 20 | 连接关闭 0 ms | P50 3609 / P95 3968 / 最大 4000 ms | 20/20 关闭时任务仍在 active；二次取消为 `unknown_or_finished` |

部署后日志（最后一次 `Application startup complete` 之后）：87 个任务完成，`cancelled=True` 41、
`cancelled=False` 46、无音频任务 41、`Traceback` 0、`ERROR` 0。排队中取消的 B 任务走 worker 取消分支，
只写终态并清理 PENDING，不打印 `done` 行，因此不计入 41。

口径：20 轮仍少于通用统计规则的 30 个样本，P50/P95 只能算本轮工单口径的试点；半句时点服务端通常已在
客户端开始播放前完成整句合成，真正决定“用户是否听到后续”的是客户端生成器立即返回；服务端清空时间
受当前推理剩余时间限制，最长约 4 s。真实浏览器/扬声器下的取消后无声仍未测。

## 06 未完成 / 未验证（不得宣称完成）

- 真实浏览器、真实播放器、扬声器与麦克风；回声/误停 60 条负例；语音打断 60 次时延。
- 字幕与可听起点的 120 ms 偏差；长对话 EOT；30 分钟双会话与 120 次稳定性。
- 双卡 G1–G4：GPU 0 被他人占用，未做同版本隔离、模型分流、请求分流与预取对比。
- 队列补丁已部署并完成四类各 20 轮复测，但回退/重启演练、30 秒以上长句与并发多会话、
  真实浏览器/扬声器下的取消后无声仍未验证；20 轮也仍属试点样本。
- T1 18 组合、3 篇未调参文本、严格 `gate-t1.py` 与新 `deployment/evidence` 清单。
- T2 语境盲听、自然度评分；60 条 16 kHz 录音与安静/外放/噪声 CER。
- 生产入口切换授权；本轮只在实验室 8440 部署了队列补丁，没有切换生产入口，也没有替换任何线上模型或权重。

## 07 复现命令

这些回归脚本放在本机私有工具目录（与本仓库平级的 `output/voice-supervision-20261216`），
**不随仓库提供，干净 clone 无法执行**；下面只记录本机调用方式，路径用 `<本机工具目录>` 代替。

```powershell
# 离线回归（工作树根目录）
.venv\Scripts\python.exe -B "<本机工具目录>\check-turn.py" .
.venv\Scripts\python.exe -B "<本机工具目录>\check-late.py" .
.venv\Scripts\python.exe -B "<本机工具目录>\check-style.py" .
"%USERPROFILE%\tools\node-v22.24.0-win-x64\node.exe" "<本机工具目录>\replay-gap.mjs" .
```

```powershell
# 实验室单请求探针（先建立已授权的本机隧道；URL 与凭据不写入仓库）
$env:PSYCHE_TTS_URL = "http://127.0.0.1:<已授权隧道端口>"
.venv\Scripts\python.exe -B "<本机工具目录>\probe-lab.py" . --voice B --case S01 --run
```

旧故障复现：把待测根目录换成 `.audit-tmp\repro-cbd716a`，并在四个命令末尾加 `--expect=broken`。

补丁部署、四类取消复测、汇总与 `latency.csv` 生成的脚本在 `probe/repro/`，运行说明见
`probe/repro/README.md`；地址与凭据仍由环境注入，不写入仓库。
