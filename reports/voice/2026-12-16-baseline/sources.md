# 来源与证据等级（2026-12-16）

本轮结论只依赖下表“已核对”的本地一手材料。外部资料尚未做一手核查，因此**没有任何已交结论引用外部论文或文档**；
需要外部依据的 T1、双卡与盲听任务，来源核查状态一律为“待核实”。

## 已核对（本地一手）

| 材料 | 版本 / 位置 | 用于 | 核对方式 |
|---|---|---|---|
| 升级指南 | `CLAUDE-VOICE.md` sha256 `2636adfa…`；`语音服务升级与验收指南.html` sha256 `dcf0bd34…` | 工单、阈值、交付格式 | 全文读取；哈希与 `SHA256SUMS.txt` 一致 |
| 工具包 | `check-turn.py` `7ff52b6c…`、`check-late.py` `f02bb18d…`、`check-style.py` `7492e002…`、`replay-gap.mjs` `88be6a10…`、`probe-lab.py` `469c1ffd…`、`gate-t1.py` `7b799361…`、`test-gate.py` `09354a44…` | 回归、探针、T1 判定 | 20 个文件逐一重算 SHA256，全部与 `SHA256SUMS.txt` 一致 |
| 语料 | `cases.json` sha256 `40d8c964…`；`wanghao/tools/voice/long_text_cases.json` sha256 `a62720d8…` | S/P/E/T 短句与 T1 A/B/C 长文 | 读取内容；仅在 manifest 中冻结，未改动 |
| 待测仓库 | `cbd716ac5924cb268ff9965523248318dfe4888e`（2026-12-15 `origin/main`） | 故障复现与修复基线 | `git archive` 取纯净树；冻结块保留工作树字节哈希，当前 `after.source_sha256` 与交付文件按 LF 规范化内容哈希（`git cat-file blob` 后取 SHA-256） |
| 话轮与 ASR 回调 | `app/transport.py`、`wanghao/voice/asr/stream.py`（`_finalize` 先 final、再 segment、再 speech(False)） | F1 定位 | 源码阅读 + 合成事件回归 |
| 音频交付 | `app/transport.py::deliver_audio` | F2 定位 | 源码阅读 + 合成事件回归 |
| 语气判定 | `wanghao/voice/lab.py::line_emotion`、`_request`、`LAUGH_CUES` | F3、取消接口 | 源码阅读 + E01–E12 回归 + 单测 |
| 前端播放状态 | `web/avatar-preview/replay.mjs`、`live-session.mjs`、`player.mjs` | F4 | 源码阅读 + 假播放器回归 + 19 条前端单测 |
| 实验室 TTS 服务 | `lab_tts_server_queue.py` sha256 `04df5658d7de4fd33b127d3e1af760a5cb7bcbf68194b67deade78d60ec5b676` | G0、取消、F6 | 下载副本阅读；`/health`、单请求探针、20 轮取消实测 |
| 实验室队列补丁 | 线上文件 sha256 `22a9ddf0…`；实现并入 `wanghao/tools/voice/lab_tts_server.py`；线上备份 sha256 `04df5658…` | F6 修复 | 隔离假模型测试；2026-12-16T12:24:32Z 部署到 8440；四类各 20 轮复测 |
| 部署后日志统计 | `probe/lab-8440-postpatch-log.txt`、`probe/cancel-matrix-summary.json` | 任务计数与取消结果 | SSH 只读统计；87 任务、0 Traceback、0 ERROR |
| 部署快照 | `deployment.json` | 权重、参考音、GPU、版本 | 实验室 `/health` 与文件哈希、`nvidia-smi` |
| 历史 T1 表 | `t1-history.json`（工具包） | 仅作历史对照 | 未当作本轮结果；18 项中 8 项超线 |
| 旧波形归档 | `archive.json`、`audit-wav.py` | 仅说明旧素材的零段/削波复核方法 | 本轮未用旧音频做任何结论 |

## 待核实（外部一手来源，尚未查阅）

以下条目来自指南第 09 节；在对应实验开始前必须补齐“主张—来源—章节/代码位置—与本项目差别—反证”，
否则相关结论只能标“证据不足”。

| 任务 | 待查一手来源 | 计划回答 | 状态 |
|---|---|---|---|
| IndexTTS 推理与韵律 | arXiv 2601.03888；index-tts 固定提交 `d9e41aac…/indextts/infer_v2_5.py` | 流式粒度、`stream_return`/`interval_silence`/`duration_factor`/`emo_alpha` 的实际作用 | 待核实（T1 前） |
| 双卡服务 | NVIDIA `nvidia-smi` 文档、CUDA 环境变量、compute capability | 显存占用、实例是否同卡、冷启动/排队/吞吐哪段改善 | 待核实（F1–F4 前） |
| 分块与传输 | Python `http.client.HTTPResponse`、`io` 文档 | 代理是否凑块、断开能否中止读取 | 待核实（取消工单收尾前） |
| 端点与插话 | FunASR streaming demo；ACL 2025 findings 视觉话轮论文 | 哪些分块可用、final 时机、误停/抢话/接话测法 | 待核实（D1/D2 前） |
| 二维口型与播放 | W3C Web Audio 1.0；MDN `getOutputTimestamp` | 调度时钟与输出时钟的区别、回录偏差 | 待核实（D3 前） |
| 中文表达与盲听 | ITU-T P.85；Interspeech 2022 语速与停顿研究 | 量表、听者任务、语言与材料限制 | 待核实（T2 前） |
| 替代引擎与分发 | IndexTTS-2.5 LICENSE；CosyVoice3 模型卡；vLLM-Omni 配方 | 代码/权重/参考音/衍生模型授权与兼容性 | 待核实（任何换引擎讨论前） |

## 证据等级标记

- **外部论文/文档**：本轮未使用。
- **团队旧报告**：仅 `t1-history.json` 作历史对照，不作为本轮通过依据。
- **离线注入测试**：四个回归、单测；只证明逻辑，不证明实时性能。
- **实验室实测**：G0 三个单请求；补丁部署后首包前、排队中、半句、断开四类各 20 轮；
  有原始 JSON、音频哈希与服务端日志统计。
- **真人盲听**：未做。

## 保存边界

实验室队列/取消实现已并入仓库内的 `wanghao/tools/voice/lab_tts_server.py`；本目录只保留
接口、行为说明与线上文件哈希，不再保存服务端逐字副本。线上队列文件
`lab_tts_server_queue.py` 的 sha256 为 `22a9ddf0…`（2026-12-16T12:24:32Z 部署），其参考音为
B_cat3/13_cat3，与 2026-12-02 定稿的 B_cat4/13_cat2 不一致。2026-12-17 语音线确认：
重新部署以 B_cat4/13_cat2 为准；线上文件未更换，需维护窗口重启。
仓库实现另有 2026-12-17 的 `_finish` 有界背压修复（正常完成时等待消费端，
超时才为终态腾位），线上 8440 尚未更新，部署时需一并复测取消与慢客户端路径。
本目录其他文件不含实验室地址、账号或口令；引用时只写“实验室 8440”。
