# 2026-12-17 复核复验

本文件对应 2026-12-16 基线之后、PR #46 的各轮复核修复。它不覆盖 2026-12-16 的冻结快照：
快照数字仍保留在 `baseline.md` 与 `repro-before.json` 的冻结块，当前代码的可复算结果以本文件为准。

## 环境与提交

- 日期：2026-12-17
- 基线父提交：`4104064945cf029451be408eb6b096e0d4f58412`
- 代码状态：第一轮复核修复提交为 `755cfcd`，第二轮为 `6f986a3`，第三轮为 `4780890`；
  针对 `4780890` 复核的修复按当前工作树生成，源码哈希见下（提交后以 PR 最新 head 为准）。
- 操作系统：Windows 11 Pro 10.0.28000
- Python：CPython 3.11.8（仓库 `.venv`）
- Node：v20.20.2（`.audit-tools/node20/node-v20.20.2-win-x64`，仅用于前端单测与 replay-gap）
- 说明：2026-12-16 基线快照使用的 Node 是便携版 v22.24.0；版本不同，数字不混用。

## 命令与结果

| 检查 | 命令 | 结果 |
|---|---|---|
| 全量 Python | `python -m pytest -q` | 934 passed, 1 skipped |
| 应用单测 | `python -m pytest tests -q` | 784 passed |
| 语音单测 | `python -m pytest wanghao/tests/voice -q` | 71 passed, 1 skipped |
| 前端单测 | `node --test tests/web/*.test.mjs`（v20.20.2） | 34 passed |
| 契约回放 | `python tools/replay_contract.py` | 5/5 OK，退出 0 |
| 话轮回归 | `python -B check-turn.py <repo>` | 退出 0；`matched=true`、`failed_indices=[]` |
| 句间音频回归 | `python -B check-late.py <repo>` | 退出 0；`matched=true`、`failed_indices=[]` |
| 语气回归 | `python -B check-style.py <repo>` | 退出 0；`positive=true`、`matched=true`、`unexpected_happy=[]` |
| 前端状态回归 | `node replay-gap.mjs <repo>` | 退出 0；`observed=fixed`、`matchesExpectation=true` |
| 探针自测 | `python -B probe-lab.py --self-test` | `result=pass`（合成数据） |
| 判定器自测 | `python -B test-gate.py` | 退出 0；good=0，六种异常均返回 1 |

`check-*.py`、`replay-gap.mjs`、`probe-lab.py`、`test-gate.py` 来自本机工具目录
（`<本机工具目录>`），不在仓库内；干净 clone 不能直接执行，但仓库内单测与源码哈希可以复算。
本轮原始输出保存在 `revalidation-2026-12-17/`（含 `.err`、pytest/node 日志、`contract.out`
与 `third-review-probe.out`）。
探针输出内部的 `sha256` 是运行时原始工作树字节，不作为源码对照表使用。

## 第二轮复核修复（2026-12-17）

- S1（可字误撤回）：`可` 只在标点/句首后作转折，排除“认可/许可/宁可/不可”；
  补 `可现在/但现在/可如今` 等无标点转折。“室友认可/许可我不想死”恢复 `urgent`，
  “同学说我想多了可现在我真的不想活了”判 `urgent`；带标点的“可我不想死”仍是撤回。
- S1（AUDIO_GAP 语义）：上行丢块只显示服务端提示，不再进入 `fallback/degradeTurn`；
  后续 `reply.audio` 照常入播放器。只有 `TTS_UNAVAILABLE` 才按句子/回合降级。
- S2（前导“别”）：空邻字不再被当成“特别/别人”的词内字；“别高兴得太早/别开心/
  别哈哈了”恢复 `calm`，且不触发笑声参考音。
- S2（媒体来源）：媒体词只在明确是笑声来源时判他人（“电视里有人在笑”“广播里传来笑声”）；
  “看电影很开心/看节目很开心/听广播特别高兴/我刷视频特别开心”保留 `happy`。
- S2（路径脱敏）：单引号、双引号、中文引号内以及未加引号但含空格的绝对路径整段替换；
  `synthesize_paragraph` 的重试日志与 `RuntimeError` 也走 `_safe_error`。
- S2（转述笑声）：`听说/据说`、`听说你`、`听说隔壁`、`有人说我` 按转述处理，
  不再触发笑声参考音。
- S3（登记项）：`_finish` 增加有界等待，客户端不读也不取消时不会永久占住 worker；
  只带 `sentence_id` 的 `TTS_UNAVAILABLE` 按当前队列定位回合；`我朋友让我说开心的事`
  与 `老师被我逗得哈哈大笑` 不再算说话人情绪；补 `3月底/月初/月末/月薪、3号房、
  3本子、3楼房价、3周期` 合段；`repro-before.json` 拆出冻结计数与本轮复验块。

## 第三轮复核修复（2026-12-17）

- S1-1（第三人称否认被当成撤回）：撤回守卫改用宽报道人集合 `_REPORTER`
  （室友/医生/妈妈/爸爸/爸妈/奶奶/爷爷/他们/她们等）；`我现在想自杀，室友说，不是真的想死`
  等 9 类报道人恢复 `urgent`。`_risk_clauses` 仍用窄集合 `_RISK_REPORTER`，
  `医生说我现在真的不想活了` 仍为 `urgent`。
- S1-2（“自杀他们”被当成伤人）：`_HARM_OTHERS` 与内联 `harm_others` 的动词前加
  `(?<!自)`；`我现在想自杀他们说我矫情`、`我现在想自杀室友说我没救` 恢复 `urgent`，
  `我想杀他们` 仍为 `urgent_others`。无时间词的 `我想自杀他们说我矫情` 与基线一致，
  为 `safety_check`（不再错误地走 `urgent_others` / “请和对方保持距离”）。
- S2（第三人称转述被升级）：宽报道人只在下一分句主语是“他/她/他们/她们”时才算转述；
  `室友说，他现在想自杀。`、`妈妈说，她现在不想活了。`、无标点的 `室友说他想自杀`
  均为 `safety_check`，不再升级为本人 `urgent`。
- S2（转折分句被转述吞掉）：分句保留转折分隔符，`朋友说，可我现在真的不想活了` 与
  无标点变体恢复 `urgent`；“朋友说，我现在想自杀。”仍为 `safety_check`。
- S2（合段误并）：`把` 补阻塞后字 `手`、`天` 补 `分/赋`；
  `举手的有3` + `把手放下吧`、`他数学考了3` + `天分不错`、`他排第3` + `天赋很高`
  不再合并；`3把椅子`、`3月底` 等真实数量表达仍合并。
- 证据口径：`after.source_sha256` 与交付文件改为 LF 规范化内容哈希
  （`git cat-file blob <commit>:<path> | sha256sum`），干净 LF clone 可复算；
  2026-12-16 冻结块保留原始工作树字节哈希。`delivery` 记录当前文件，旧值移入
  `delivery_snapshot_2026_12_16` 并标注“仅历史对照、无法复核”。
  `queue-selftest.json` 的旧哈希 `6712…` 是脱敏前版本（含 `.audit-tmp`、CRLF），
  当前脱敏文件按 LF 规范化为 `0209…`。
- 复验（提交 4780890 时）：全量 901 passed / 1 skipped；`tests` 751 passed；语音 71 passed /
  1 skipped；Node 34 passed；契约 5/5；六项探针全部退出 0。原始输出见
  `revalidation-2026-12-17/`。

## head 4780890 复核后的修复（2026-12-17）

- S2 回归（转折词无条件结束转述）：`_risk_clauses` 的转折分支改为只有下一个非空分句
  不以“他/她/他们/她们”开头时才清空 `report_intro`；“朋友说，但是他现在想自杀”、
  “同学说，不过他现在想自杀”等 7 类报道人 × 4 个转折词 × 2 个目标（56 组）为
  `safety_check`；“朋友说，可我现在真的不想活了”、“朋友说，但是我现在想自杀”仍为
  `urgent`。
- 混合分句保护：第三人称转述后若同一分句或下一分句切回“我”，本人风险不再被转述吞掉
  （“朋友说，但是他现在想自杀我现在也不想活了”等为 `urgent`）；单纯的
  “朋友说，我现在想自杀。”仍为 `safety_check`。
- 回归：`test_crisis_turn.py` 新增 7×4 矩阵（每例断言男女两种目标）、第一人称转折对照
  与 3 条混合分句用例，共 33 个新参数；`third-review-probe.out` 增加矩阵与混合句输出。
- 复验：全量 934 passed / 1 skipped；`tests` 784 passed；语音 71 passed / 1 skipped；
  Node 34 passed；契约 5/5；六项探针全部退出 0。原始输出见 `revalidation-2026-12-17/`。

## 第一轮复核修复（历史记录）

以下为第一轮复核的实现记录；其中 S1.1 的“会话级字幕降级”已被第二轮修正为
“AUDIO_GAP 只提示”，以第二轮为准。

- S1.1：无 `turn_id` 的 `AUDIO_GAP` 不再抛 `TypeError`；当前行为见上。
- S1.2：风险路由使用基线言说人集合 `_RISK_REPORTER`，并补 `可(?=我)` 转折分句；
  “医生/室友/妈妈说没事可我现在真的不想活了”为 `urgent`，“朋友说，我现在想自杀。”仍为 `safety_check`。
- S2.3：单位边界补 `本书/月份/年级/号线/周年/分内/份额/页面/楼层/位置/把手/朵花/天假` 正例，
  保留 `分享/周末/条件/支持` 负例。
- S2.4：排除 `特别/告别/区别/类别/性别/级别` 等词内的“别”；按“被/把”判断情绪主体。
- S2.6：`resolve_asr` 的 `reason`、行级 `asr_error` 与错误日志统一脱敏 Windows/UNC/主目录/挂载路径。
- S3（部分）：`_finish` 不再在正常完成时丢音频块；兜底分支登记已消费的 `input_id`。

## 源码哈希

本表为 LF 规范化内容哈希：`git cat-file blob <commit>:<path> | sha256sum`，干净 LF clone
可按同一命令复算；2026-12-16 冻结块仍保留原始工作树字节哈希。

| 文件 | SHA-256 |
|---|---|
| `app/transport.py` | `e35e2f319f5da39456dcb949e36bb493a74a13fc0a73953ce48bb64e62b77a49` |
| `conversation/service.py` | `26668b4bd8562561fd0ced92ed5ca81044f3619578feeb752da46e9cde090e88` |
| `conversation/turn_taking.py` | `ca890364354a1e8e2d21fbbad404d8a2f9fd4911fdc317faced2d39049dd8fe3` |
| `wanghao/voice/lab.py` | `9dc64300c9dbf93d2b7b80f213cfb0df288c9bf9d382d9527b066728fd98b203` |
| `wanghao/tools/voice/long_text_eval.py` | `f3071f40035aa7a9c3e4853e86c054cd0a0fa78f60cca680bb6fcce7fb8378ec` |
| `wanghao/tools/voice/lab_tts_server.py` | `01776b1fa7992fa588e714462703d3eb3e0d1e05757143e755d25022235a78d8` |
| `web/avatar-preview/live-session.mjs` | `943f42bc9d3e762ae5de43b53f08476fb77862ab5821e552dc3fdab5e4fa97a5` |
| `web/avatar-preview/replay.mjs` | `93c34443485fff54797b694bf7215b46fd44702cb6d5b8e0a67b2facf2908bbc` |
| `wanghao/tests/voice/test_lab.py` | `db67753fec84711026f1c78108ce5d76199595846fcf2e2b73057bbb43fd506e` |
| `wanghao/tests/voice/test_long_text_metrics.py` | `cf170bf37f1925880d135742c6a27a4e1ddb1dd5c6f999d6618df4b56d421a01` |
| `wanghao/tests/voice/test_lab_server_queue.py` | `843e20397e484cde082b03c8a2edc41403d6023ede11e3e924bac65b236fd161` |
| `tests/integration/test_app.py` | `dbfab88d102d42754bd766c10723b8967587360ac391a181c5abb09c1e46d2c4` |
| `tests/integration/test_turn_taking.py` | `d8883c040f7d3c89d1c1c13b764ea1e5ad41d1d61c02d32ab7c919507d547878` |
| `tests/conversation/test_crisis_turn.py` | `fe4232b0fe7a719758a95565b85c993f60c238395994f861cd9ba91e9dfeca31` |
| `tests/web/turn-lifecycle.test.mjs` | `827ad28f3cf58a461a3f0a343a1a882f306d035c6c1da40e625a875861ef6d6d` |

完整哈希与交付文件哈希见 `repro-before.json`；同一方法记录。

## 仍未做 / 不能宣称

- 真人听测（12 人 × 216 票）、T1 18 组、双卡 G1–G4、真机摄像头/麦克风回放仍未执行。
- 8440 未重启；参考音按 B_cat4/13_cat2 重新部署仍需维护窗口，仓库的 `_finish`
  有界背压修复也尚未部署，部署后按 `decision.md` 复测取消、慢客户端与 `/health`。
- 更早 review 登记的其余 S3（`_repeat_requested`、`_NO_HELP`、`_NO_QUESTION`/
  `_LISTEN_ONLY`、`_recent_turn_pairs`、`lab.py` 的流结束/超时语义、`_model_label`
  的边缘路径、双重否定死分支与对比循环偏移）未在本轮改动，保留为已知问题。
- PR 仍缺非作者复核；干净 clone、DEPLOY_LOG 与一键启动检查未完成。
