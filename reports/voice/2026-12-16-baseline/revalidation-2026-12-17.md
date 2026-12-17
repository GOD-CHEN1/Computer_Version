# 2026-12-17 复核复验

本文件对应 2026-12-16 基线之后、PR #46 的两轮复核修复。它不覆盖 2026-12-16 的冻结快照：
快照数字仍保留在 `baseline.md` 与 `repro-before.json` 的冻结块，当前代码的可复算结果以本文件为准。

## 环境与提交

- 日期：2026-12-17
- 基线父提交：`4104064945cf029451be408eb6b096e0d4f58412`
- 代码状态：第一轮复核修复提交为 `755cfcd`；第二轮复核修复在提交前按同一工作树生成，
  源码哈希见下（提交后以 PR 最新 head 为准）。
- 操作系统：Windows 11 Pro 10.0.28000
- Python：CPython 3.11.8（仓库 `.venv`）
- Node：v20.20.2（`.audit-tools/node20/node-v20.20.2-win-x64`，仅用于前端单测与 replay-gap）
- 说明：2026-12-16 基线快照使用的 Node 是便携版 v22.24.0；两轮版本不同，数字不混用。

## 命令与结果

| 检查 | 命令 | 结果 |
|---|---|---|
| 全量 Python | `python -m pytest -q` | 879 passed, 1 skipped |
| 应用单测 | `python -m pytest tests -q` | 729 passed |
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
本轮原始输出保存在 `revalidation-2026-12-17/`（含 `.err` 与 pytest/node 日志）。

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

| 文件 | SHA-256 |
|---|---|
| `app/transport.py` | `ce4fc884247a60aaa104ee2dd2dd7cf4b80d52e6082635192c9b60287fff4088` |
| `conversation/service.py` | `dfa6c294e1b56e3e36237aac4d17a39f8ab7de11a7134b8ea5bfe262c1561620` |
| `conversation/turn_taking.py` | `9f58cc690fb87c812b682f2e47165ed8d3e5510b930b471d8ab4333f8a30b17e` |
| `wanghao/voice/lab.py` | `480f226ad141f76b3f9c1f3f8feeb2f3580739536ecbfb1225b829139f34f2a9` |
| `wanghao/tools/voice/long_text_eval.py` | `059e5e82ec1005e0ac97e94c749fe93e55003c1122ede121fb5f1056f48e15b2` |
| `wanghao/tools/voice/lab_tts_server.py` | `acc46f1dc9e56db362e7c449723f6617e2def9759352c89ee7d4eb8eb001716f` |
| `web/avatar-preview/live-session.mjs` | `a2420c23d97e66a58761a51a75496b55384be4dbb1edf5fab5e5ac46662fc898` |
| `web/avatar-preview/replay.mjs` | `1400fdb0487e3f1a9911cb3be1da3f52d89ecef5a170dba5bcbb755cb3bc0481` |
| `wanghao/tests/voice/test_lab.py` | `da9f31ab8f877fdd4e7f95477697cd94978ab2558975a07a9c0b319b69463255` |
| `wanghao/tests/voice/test_long_text_metrics.py` | `0aa3260fd14be0f065680164b64f80c1e0d32407dbf7c094bcfbfbf64f567315` |
| `wanghao/tests/voice/test_lab_server_queue.py` | `843e20397e484cde082b03c8a2edc41403d6023ede11e3e924bac65b236fd161` |
| `tests/integration/test_app.py` | `c31d19b304d8d6144d40f951502e7b4599e606d9b668aa9aef9714b687fa8839` |
| `tests/integration/test_turn_taking.py` | `9f23a4a08fb451d5dd7de66a318514f9213a62e30aab23ea52f7d4ab43d93c9e` |
| `tests/conversation/test_crisis_turn.py` | `def4ed4cd0a11b37c5d91ffdba91fcf37f66dcbe963f47381bbbc6bcdf463a46` |
| `tests/web/turn-lifecycle.test.mjs` | `0971d718d1adfb9985a5461ad3288436e64e2e3125ce27ecafc78a4c7b82f814` |

完整哈希见 `repro-before.json` 的 `after.source_sha256`。

## 仍未做 / 不能宣称

- 真人听测（12 人 × 216 票）、T1 18 组、双卡 G1–G4、真机摄像头/麦克风回放仍未执行。
- 8440 未重启；参考音按 B_cat4/13_cat2 重新部署仍需维护窗口，仓库的 `_finish`
  有界背压修复也尚未部署，部署后按 `decision.md` 复测取消、慢客户端与 `/health`。
- 更早 review 登记的其余 S3（`_repeat_requested`、`_NO_HELP`、`_NO_QUESTION`/
  `_LISTEN_ONLY`、`_recent_turn_pairs`、`lab.py` 的流结束/超时语义、`_model_label`
  的边缘路径、双重否定死分支与对比循环偏移）未在本轮改动，保留为已知问题。
- PR 仍缺非作者复核；干净 clone、DEPLOY_LOG 与一键启动检查未完成。
