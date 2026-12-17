# 2026-12-17 复核复验

本文件对应 2026-12-16 基线之后、PR #46 的各轮复核修复。它不覆盖 2026-12-16 的冻结快照：
快照数字仍保留在 `baseline.md` 与 `repro-before.json` 的冻结块，当前代码的可复算结果以本文件为准。

## 环境与提交

- 日期：2026-12-17
- 基线父提交：`4104064945cf029451be408eb6b096e0d4f58412`
- 代码状态：第一轮复核修复提交为 `755cfcd`，第二轮为 `6f986a3`，第三轮为 `4780890`，
  第四轮为 `552382a`，第五轮为 `e4f80c7`；针对 `e4f80c7` 复核的修复已随本分支提交，
  源码哈希见下（以 PR 最新 head 为准）。
- 操作系统：Windows 11 Pro 10.0.28000
- Python：CPython 3.11.8（仓库 `.venv`）
- Node：v20.20.2（`.audit-tools/node20/node-v20.20.2-win-x64`，仅用于前端单测与 replay-gap）
- 说明：2026-12-16 基线快照使用的 Node 是便携版 v22.24.0；版本不同，数字不混用。

## 命令与结果

| 检查 | 命令 | 结果 |
|---|---|---|
| 全量 Python | `python -m pytest -q` | 972 passed, 1 skipped |
| 应用单测 | `python -m pytest tests -q` | 822 passed |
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

## head 552382a 复核后的修复（2026-12-17）

- S2（合段过度阻断）：`把`/`天` 不再一律按名词拆开，而是在后接名词或谓语时保留量词。
  `他藏了3` + `把手枪`、`他买了3` + `把手术刀`、`他拿了3` + `把手电筒`、
  `这活要3` + `天分两批干完`、`活动连续3` + `天分享好礼`、`这些物资3` + `天分配完`
  均合为一句；`把手放下`、`天分不错`、`天赋很高` 仍拆开。
- S2（撤回守卫过宽）：撤回守卫只在报道人位于分句开头时把它当第三方；
  `我跟/我对/我和/我给/我向/我与/我同…说` 属于本人转述，不能阻止本人撤回。
  `我现在想自杀，我跟室友/医生/妈妈/他们说，我不想死`、`我对朋友说`、`我给室友说`、
  `我和同学说` 均为 `listen`；`我现在想自杀，室友说/朋友说，我不想死` 仍为 `urgent`。
- S3（“我+称谓”被误当本人）：新增 `_OTHER_PERSON_AFTER_WO`，`我朋友/我妈/我室友/我的医生`
  等是第三人称。`朋友说，他现在想自杀，我朋友现在也不想活了`、`……，我妈现在想自杀`、
  `……，我室友现在也不想活了` 及无标点变体均为 `safety_check`；
  `……，我现在也不想活了` 仍为 `urgent`。逗号与无标点两种形式都补了用例。
- 证据口径：`after.lab_cancellation` 的 13 条 evidence 逐条按 LF 复算；其中 11 条
  原记录是 CRLF 工作树字节，现改为 `git cat-file blob <commit>:<path> | sha256sum`
  的 HEAD blob 哈希，并在每条记录标注 `sha256_method`。`repro-before.json` 的说明
  不再声称所有旧记录都已是 LF。
- 回归：`tests/conversation/test_crisis_turn.py` 新增自我转述 5 例、第三方否认 3 例、
  “我+称谓” 6 例、第一人称对照 2 例；`tests/integration/test_turn_taking.py` 新增
  6 个合段正例与 3 个负例；`third-review-probe.out` 同步补合段、自我转述与“我+称谓”输出。
- 复验：全量 951 passed / 1 skipped；`tests` 801 passed；语音 71 passed / 1 skipped；
  Node 34 passed；契约 5/5；六项探针全部退出 0。原始输出见 `revalidation-2026-12-17/`。
- 本版仍不改变性能/签收判定；过程门槛（0 条 review/comment、非作者人工复核、干净 clone、
  DEPLOY_LOG、一键启动、8440 维护窗演练、跨目录负责人确认）仍未满足。

## head e4f80c7 复核后的修复（2026-12-17）

- S2（“我+称谓”吞掉本人尾句）：当 `_other_person_subject` 是 `reported=True` 的唯一理由
  （无引号、无 `report_intro`、不命中 `_RISK_REPORTER`）时，先把同一分句里真正的
  “我+风险”尾句按 `reported=False` 切出。`我的医生说我现在真的不想活了`、
  `我室友说我现在真的不想活了`、`我朋友和我现在都不想活了`、
  `我妈妈现在想自杀我现在也不想活了`、`我朋友现在想自杀我现在也不想活了` 由
  `safety_check` 恢复 `urgent`；`我和我朋友现在都不想活了` 原本已为 `urgent`。
- 对照保持：`我朋友现在也不想活了`、`朋友说，我现在想自杀`、`我朋友说我现在想自杀`
  仍为 `safety_check`；`朋友说，他现在想自杀我现在也不想活了` 仍为 `urgent`。
- S3（撤回守卫偏窄）：`_SELF_REPORT_BEFORE` 允许“我”和转述动词之间出现时间/情态副词；
  新增 `_SELF_REPORT_RETRACTION`，在无标点时也能识别“我（时间/情态）跟/对…说 + 撤回”。
  `我现在想自杀，我今天/昨天/上周跟室友说，我不想死`、`我想跟室友说，我不想死`、
  `我现在想自杀，我跟室友说我不想死` 均为 `listen`；`我朋友跟我说我不想死` 这类
  第三人称转述不会误判为本人撤回，仍为 `urgent`。
- S3（合段白名单缺口）：`把` + `手` 允许 bare `把手`；`天` + `分` 之后接 ASCII 数字、
  中文数字或 `头/开/工/…` 等谓语时合并。`["门上有3","把手"]`、`["这活要3","天分3组干完"]`、
  `["这活要3","天分三组干完"]`、`["这活要3","天分头行动"]` 均合并；`把手放下`、`天分不错`
  等仍拆开。
- 回归：`test_crisis_turn.py` 新增 10 条“我+称谓”尾句用例（5 条升级 + 5 条对照/既有
  `我和我朋友` 断言）、6 条带时间/情态副词的自我转述（含 `我们` 保留）、4 条无标点
  自我转述与 1 条第三人称负例，共 21 个新参数；`test_turn_taking.py` 新增 4 个合段正例。
- 差分检查：对 `e4f80c7` 与当前工作树跑同一组 20 条路由输入和 8 组合段输入。
  20 条路由中 10 条变化：5 条 `safety_check → urgent`（安全侧升级），5 条
  `urgent → listen`（本人转述后的撤回，按本轮评审修正）；没有 `urgent → safety_check`
  的新降级。8 组合段输入中 3 组由拆分变为合并，其余 5 组保持既有结果，均与预期一致。
- 复验：全量 972 passed / 1 skipped；`tests` 822 passed；语音 71 passed / 1 skipped；
  Node 34 passed；契约 5/5；六项探针全部退出 0；`third-review-probe.out` 无 BAD/MISMATCH。
  原始输出见 `revalidation-2026-12-17/`。
- 遗留：无前文风险的无标点 `我跟室友说我不想死` 仍为 `urgent`。该行为在 `6f986a3`
  已存在，不是本版回归；按评审建议另开 issue，不在本 PR 扩大范围。
- 本版仍不改变性能/签收判定；过程门槛（0 条 review/comment、非作者人工复核、干净 clone、
  DEPLOY_LOG、一键启动、8440 维护窗演练、跨目录负责人确认）仍未满足。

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
| `conversation/service.py` | `3c83e6dda7af1917a50511adbd4b186cbbf0d427275f49821c499bde3650a700` |
| `conversation/turn_taking.py` | `aab843edb113c75710f5c1a75ea723a9e1e44c65367e54733a7d6bf281edb845` |
| `wanghao/voice/lab.py` | `9dc64300c9dbf93d2b7b80f213cfb0df288c9bf9d382d9527b066728fd98b203` |
| `wanghao/tools/voice/long_text_eval.py` | `f3071f40035aa7a9c3e4853e86c054cd0a0fa78f60cca680bb6fcce7fb8378ec` |
| `wanghao/tools/voice/lab_tts_server.py` | `01776b1fa7992fa588e714462703d3eb3e0d1e05757143e755d25022235a78d8` |
| `web/avatar-preview/live-session.mjs` | `943f42bc9d3e762ae5de43b53f08476fb77862ab5821e552dc3fdab5e4fa97a5` |
| `web/avatar-preview/replay.mjs` | `93c34443485fff54797b694bf7215b46fd44702cb6d5b8e0a67b2facf2908bbc` |
| `wanghao/tests/voice/test_lab.py` | `db67753fec84711026f1c78108ce5d76199595846fcf2e2b73057bbb43fd506e` |
| `wanghao/tests/voice/test_long_text_metrics.py` | `cf170bf37f1925880d135742c6a27a4e1ddb1dd5c6f999d6618df4b56d421a01` |
| `wanghao/tests/voice/test_lab_server_queue.py` | `843e20397e484cde082b03c8a2edc41403d6023ede11e3e924bac65b236fd161` |
| `tests/integration/test_app.py` | `dbfab88d102d42754bd766c10723b8967587360ac391a181c5abb09c1e46d2c4` |
| `tests/integration/test_turn_taking.py` | `eed11ee5e46ada3d5d300a11eb6d0a613ced0e7ac8a32242722d2fda105d3b59` |
| `tests/conversation/test_crisis_turn.py` | `db9bb1e9b3307576f0b898120606782743df3277e2d56535ee6af6e8a6463458` |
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
