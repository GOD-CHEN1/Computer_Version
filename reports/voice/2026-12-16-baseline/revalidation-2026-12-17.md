# 2026-12-17 复核复验

本文件对应 2026-12-16 基线之后、PR #46 的第二轮复核修复。它不覆盖 2026-12-16 的冻结快照：
快照数字仍保留在 `baseline.md` 与 `repro-before.json`，当前提交的可复算结果以本文件为准。

## 环境与提交

- 日期：2026-12-17
- 基线父提交：`4104064945cf029451be408eb6b096e0d4f58412`
- 代码状态：修复提交为 PR #46 最新 head（2026-12-17）；本文件在提交前按同一代码树生成，
  源码哈希与提交内容一致。
- 操作系统：Windows 11 Pro 10.0.28000
- Python：CPython 3.11.8（仓库 `.venv`）
- Node：v20.20.2（`.audit-tools/node20/node-v20.20.2-win-x64`，仅用于前端单测与 replay-gap）
- 说明：2026-12-16 基线快照使用的 Node 是便携版 v22.24.0；两轮版本不同，数字不混用。

## 命令与结果

| 检查 | 命令 | 结果 |
|---|---|---|
| 全量 Python | `python -m pytest -q` | 868 passed, 1 skipped |
| 应用单测 | `python -m pytest tests -q` | 721 passed |
| 语音单测 | `python -m pytest wanghao/tests/voice -q` | 68 passed, 1 skipped |
| 前端单测 | `node --test tests/web/*.test.mjs`（v20.20.2） | 33 passed |
| 契约回放 | `python tools/replay_contract.py` | 5/5 OK，退出 0 |
| 话轮回归 | `python -B check-turn.py .` | 退出 0；`matched=true`、`failed_indices=[]` |
| 句间音频回归 | `python -B check-late.py .` | 退出 0；`matched=true`、`failed_indices=[]` |
| 语气回归 | `python -B check-style.py .` | 退出 0；`positive=true`、`matched=true`、`unexpected_happy=[]` |
| 前端状态回归 | `node replay-gap.mjs .` | 退出 0；`observed=fixed`、`matchesExpectation=true` |
| 探针自测 | `python -B probe-lab.py --self-test` | `result=pass`（合成数据） |
| 判定器自测 | `python -B test-gate.py` | 退出 0；六种异常均被拦下 |

`check-*.py`、`replay-gap.mjs`、`probe-lab.py`、`test-gate.py` 来自本机工具目录（`<本机工具目录>`），
不在仓库内；干净 clone 不能直接执行，但仓库内单测与下面的源码哈希可以复算。

## 本轮修复

- S1.1：`session.error(AUDIO_GAP)` 没有 `turn_id` 时，前端不再 `degradeTurn(undefined)` 抛
  `TypeError`；改为会话级字幕降级（`live-session.mjs`），新增 Node 回归。
- S1.2：风险路由使用基线言说人集合 `_RISK_REPORTER`，并补 `可(?=我)` 转折分句；
  “医生/室友/妈妈说没事可我现在真的不想活了”为 `urgent`，“朋友说，我现在想自杀。”仍为 `safety_check`。
- S2.3：单位边界补 `本书/月份/年级/号线/周年/分内/份额/页面/楼层/位置/把手/朵花/天假` 正例，
  保留 `分享/周末/条件/支持` 负例。
- S2.4：排除 `特别/告别/区别/类别/性别/级别` 等词内的“别”；按“被/把”判断情绪主体；
  “老师让我说开心的事/电视里有人在笑哈哈/听说有人…”不再触发 happy 或笑声参考音。
- S2.6：`resolve_asr` 的 `reason`、行级 `asr_error` 与错误日志统一脱敏 Windows/UNC/主目录/
  挂载路径，保留异常类型与后端名。
- S3（部分）：`_finish` 在正常完成/慢客户端时等待消费端腾位，只有取消后才丢弃旧音频；
  兜底分支登记已消费的 `input_id`，3.4 s 迟到的 segment 不再另起一轮；前端重连时清空只增集合。

## 源码哈希

| 文件 | SHA-256 |
|---|---|
| `app/transport.py` | `ce4fc884247a60aaa104ee2dd2dd7cf4b80d52e6082635192c9b60287fff4088` |
| `conversation/service.py` | `695f16a64cb97d287fdcdc5f2314bc7f1f6e64add3d7a5228e9e7cb31a318dfb` |
| `conversation/turn_taking.py` | `68a4a6466406fd94f93f55f229306af907b618f9198a2b6623882d38f9b85595` |
| `wanghao/voice/lab.py` | `c9029b169824db5b3a865dd4159a76943a8c94e5c8ffff815a8760d32be67df3` |
| `wanghao/tools/voice/long_text_eval.py` | `72bf6bf59a5f347d695a8715f4035cc9b777ee3bd7c77d746fc265f70ab91fc7` |
| `wanghao/tools/voice/lab_tts_server.py` | `a85aab18c995a81776c22181880b7bc7b40911baa0edaef07e8473569e562e95` |
| `web/avatar-preview/live-session.mjs` | `e2118af87613548eaa60a65090a8ec40d2f0e086d9de5476db38f8fea2ac2031` |
| `web/avatar-preview/replay.mjs` | `1400fdb0487e3f1a9911cb3be1da3f52d89ecef5a170dba5bcbb755cb3bc0481` |
| `wanghao/tests/voice/test_lab.py` | `df26ec6cdbcaf47ef6ab47de16ad35fce9da5e87a61d166f2cbd4e6a7910fdaa` |
| `wanghao/tests/voice/test_long_text_metrics.py` | `ea63a980bfbf5d8eb1df303845a37cf541f1e2ba77674180f18fa38bbd3714a9` |
| `wanghao/tests/voice/test_lab_server_queue.py` | `bc3122d2963c16383cdfa2f9b8970649f525eaaf43327b7e9b487175ec2b1428` |
| `tests/integration/test_app.py` | `c31d19b304d8d6144d40f951502e7b4599e606d9b668aa9aef9714b687fa8839` |
| `tests/integration/test_turn_taking.py` | `66725d8bd52aa19d5c3ecb6214b14673e1de998734e3e908dca1bf9680ba7c5f` |
| `tests/conversation/test_crisis_turn.py` | `d8d282e8169b40249c3007b1722611d3883aa2d9264e017dc952d98e4acbc6a1` |
| `tests/web/turn-lifecycle.test.mjs` | `b148af1ed80223bd3dd3df3f81b8bc4149fbb8aaf711ec15db2dd3781f478aab` |

完整哈希见 `repro-before.json` 的 `after.source_sha256`。

## 仍未做 / 不能宣称

- 真人听测（12 人 × 216 票）、T1 18 组、双卡 G1–G4、真机摄像头/麦克风回放仍未执行。
- 8440 未重启；参考音按 B_cat4/13_cat2 重新部署仍需维护窗口，部署后按 `decision.md` 复测。
- S3 其余项（`_repeat_requested`、`_NO_HELP`、`_NO_QUESTION`/`_LISTEN_ONLY`、`_recent_turn_pairs`、
  `lab.py` 的流结束/超时语义、`_model_label` 的边缘路径）未在本轮改动，保留为已知问题。
