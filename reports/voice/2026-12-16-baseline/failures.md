# 失败片段、定位与处置（2026-12-16）

状态口径：**fixed** = 已有可复现的回归或实测从失败转为通过；**open** = 原服务仍存在，未部署修复；
**untested** = 还没在真实设备或真实并发下验证。fixed 不等于真机通过。本轮 F1–F6 均已 fixed，
其中 F6 已部署到实验室 8440 并完成四类各 20 轮复测；真实浏览器、设备与 T1/T2 仍未测。

## F1 话轮被重复提交 / 提前提交

- 现象：`transcript_then_segment` 且用户继续说话时，1700 ms 与 4000 ms 各提交一轮；不继续说话时
  1700 ms 就提交，没有等到 hold。
- 失败样本：`before/check-turn-broken.json`（12 例中全部可复现）。
- 定位：`app/transport.py::deliver_asr`，final 分支用 `(legacy_asr or not saw_segment)` 判断旧适配器。
  真实适配器先发 `transcript(final)` 再发 `segment`，final 到达时 `saw_segment` 仍为假，于是走旧路径提前提交。
- 修复：显式 `segment_capable`；分段适配器的 final 进入 `pending_finals[input_id]`，由同 `input_id`
  的 segment 入缓冲；1.0 s 宽限后仍无 segment 才按 final 单独入缓冲。
- 验证：`check-turn-after.json` 12/12 fixed；继续说话只提交一次（4300 ms），不继续时 2500 ms 提交。
- 状态：fixed（离线）；真实浏览器与麦克风未测。

## F2 首句超时后只播第二句

- 现象：首句音频延迟 4000 ms 时，3000 ms 报第一句 `TTS_UNAVAILABLE`，但 4200 ms 仍把第二句音频发给前端。
- 失败样本：`before/check-late-broken.json`。
- 定位：`app/transport.py::deliver_audio` 超时只把队首句子移出 `audio_wait`，没有停止整轮语音。
- 修复：队首 3 s 无音频块时整轮降级为字幕；所有未交付句子各报一次 `TTS_UNAVAILABLE`，`turn.audio_failed=True`；
  之后继续排空合成队列避免线程阻塞，迟到音频丢弃。
- 验证：`check-late-after.json`；1200 ms 两句按序播放；4000 ms 无音频、两句都有错误。
- 状态：fixed（离线）；真实浏览器播放未测。

## F3 否定与引用误触发 happy / 笑声参考音

- 现象：E01“你不开心吗？”、E02“这件事并不好玩。”、E03“他说‘哈哈’，我听着却有点难受。”、
  E04“我没说‘我很开心’。”触发 `emo=happy`。
- 失败样本：`before/check-style-broken.json`，`unexpected_happy=[E01,E02,E03,E04]`。
- 定位：`wanghao/voice/lab.py::line_emotion` 与 `_request` 只做子串匹配，不区分否定与引号。
- 修复：`_spoken()` 等长遮蔽成对引号内容；`_negated()` 允许一个填充词；`_has_cue()` 至少一次未被否定的
  出现才算线索；`line_emotion` 与笑声参考音共用。
- 验证：`check-style-after.json`，`unexpected_happy=[]`，E07 正例仍为 happy；新增单测覆盖 E01–E04、
  E09、E07 与真实笑声参考音。
- 状态：fixed（离线）；未做听测，不能宣称“语气自然”。

## F4 句间空档界面切走、打断未停未取消

- 现象：`viewTurn=B`、字幕退回“第一句。”、`playback=null`；打断后 `stopped=[]`、`cancelTurns=[]`。
- 失败样本：`before/replay-gap-broken.json`。
- 定位：`web/avatar-preview/replay.mjs` 的 `turn.state` 保护只看 `view.playback`，句间为 null 时另一条
  `listening` 状态把界面切走。
- 修复：新增 `hasUnfinishedOtherTurn(view, turn)`，检查 `view.sentences` 中是否还有该轮未播完的句子；
  另一轮有播放或未完成句子时，`listening/waiting/closing` 不再切走界面。
- 验证：`replay-gap-after.json`；界面停在 A、字幕“第二句。”、`playback=["A","s2"]`；打断后
  `stopped=["A"]`、`cancelTurns=["A"]`。
- 状态：fixed（假播放器）；真实播放器与浏览器未测。

## F5 Windows 上模型路径标签泄漏绝对路径

- 现象：`test_model_label_hides_absolute_path` 失败；Windows 的 `Path` 不把 POSIX 绝对路径视为绝对路径。
- 定位：`wanghao/tools/voice/long_text_eval.py::_model_label`。
- 修复：同时用 `PurePosixPath` 与 `PureWindowsPath` 判断绝对路径；覆盖盘符、UNC、正反斜杠与末尾分隔符；
  HF 标识 `组织/模型` 原样保留。
- 验证：新增 7 个单测；`pytest wanghao/tests/voice` 55 passed, 1 skipped。
- 状态：fixed（单测）。

## F6 实验室队列：取消的排队任务响应不结束、PENDING 泄漏（fixed，已部署）

- 现象：A 占住 worker，B 排队时调用 `/tts/{task_id}/cancel`，B 的 HTTP 响应始终不结束；隔离复现中
  6 s 后仍未结束，`PENDING` 残留 1。首包前取消同样残留 1。
- 失败样本：`probe/queue-selftest-before.json`；现场试跑记录见 `baseline.md` 第 05 节。
- 定位：`lab_tts_server_queue.py` 的 `_emit()` 在 `task.cancel` 置位时直接返回 False，队列 worker 对已取消
  任务调用的 `_emit(task, ("end", None))` 永远不会写入终态；排队取消分支也没有 `PENDING.pop()`。
- 补丁：实验室队列文件（部署后 sha256 `22a9ddf0…`）新增 `_finish(task)`，终态写入不受
  cancel 影响；取消分支与 worker `finally` 都走 `_finish` 并清理 `PENDING`；`/tts` 先登记再入队。
  实现已并入仓库的 `wanghao/tools/voice/lab_tts_server.py`（不保留逐字副本）。
- 隔离验证（假模型、本地 CPU、真实 HTTP/uvicorn）：排队取消 1547 ms 结束、PENDING 0；首包前取消
  296 ms 结束、PENDING 0（`probe/queue-selftest.json`）。
- 处置：2026-12-16T12:24:32Z 经用户批准完成部署：备份原文件（sha256 `04df5658…`）、上传补丁
  （sha256 `22a9ddf0…`）、校验哈希、重启 tmux `tts8440`、确认 `/health` 正常、队列为空、worker 存活。
- 部署后复测：首包前、排队中、半句（客户端首块后）、客户端断开（合成中）各 20 轮，80/80 成功、
  0 错误；排队中与断开两类 20/20 二次取消回执为 `unknown_or_finished`，未观察到 PENDING 残留；
  断开时 20/20 任务仍在 active，队列最长 4000 ms 清空；日志 87 个任务、0 `Traceback`、0 `ERROR`。
- 状态：fixed（已部署并复测）。回退/重启演练、30 秒以上长句、并发多会话与真实浏览器取消后无声
  仍未验证；20 轮仍属试点样本。

## 未撤回项与边界

- 本轮没有替换模型、权重、参考音或生产入口；没有用旧演示音频冒充实时输出。
- 四个离线回归是逻辑修复证据，不是首包、耳端、回声或并发性能证据。
- 没有失败项被删除或重跑后挑好结果；所有失败输出保留在 `before/` 与 `probe/`。
