# 2026-12-17 复核复验

本文件对应 2026-12-16 基线之后、PR #46 的各轮复核修复。它不覆盖 2026-12-16 的冻结快照：
快照数字仍保留在 `baseline.md` 与 `repro-before.json` 的冻结块，当前代码的可复算结果以本文件为准。

## 2026-12-18 · b755eaa 后的 S0 修复与页面复验

依据为 [PR 评审复现](https://github.com/XiaoBaner/Computer_Version/pull/46#pullrequestreview-6407524109) 和 [连写对照](https://github.com/XiaoBaner/Computer_Version/pull/46#issuecomment-7835580805)。以下为工程测试，未引入新的临床话术或外部研究。后续各节记录此前版本的历史结果，本次源码哈希见下表。

- 先分离历史、明确未来或被本人否定的转述，再判断当前风险。保留真实更正、引语和尾随伤害信息。只对风险判断的输入做处理，页面仍显示原始文本。
- 原 `test_crisis_turn.py` 的两句“昨天／上周跟室友说，我不想死”曾预期 `listen`，而前句已明确说明当下意图。本次保留原句，改验 `urgent` 和预警判定。说话停顿不能把过去的转述变成当下撤回。另测真正更正、第三人转述和单独否认。
- 原版 8 条独立标准用例符合 4 条，4 条连写符合 0 条。修复后分别为 8/8 和 4/4。新增 `test_current_risk_reports.py` 在原版 12 失败、6 通过，修复后 18/18。检查 `service.respond` 的路由、普通生成器调用次数及安全策略回复全文。
- 用本目录的 `diff-corpus.py`、`diff-corpus2.py` 分别加载 `b755eaa` 和本次版本。15,715 与 15,654 条合成语料合计 30,911 条不同文本。第一组 172 条从 `listen` 转到 `urgent`，其中“昨天”140 条、“上周五”32 条。第二组无路由变化。两组均未观察到紧急路由降级。语料没有全面的人工标签，不能据此计算真实用户召回率。
- Chrome 发现 `pagehide` 时先清空 `reflex` 再触发摄像头关闭回调，每次关页均抛出异常。先解绑设备再释放表情控制器后，3 个新页面的两句字幕、历史记录和关闭行为均通过。
- Python 1,218 项、Node 220 项和契约 5 组通过。新增两份源码进入哈希核验，原有 P0/P1 验收脚本未改。详见[本次部署与操作记录](../../../members/wanghao/logs/2026-12-18-windows-pr46-risk-routing.md)。未复测 8440、麦克风、扬声器、视觉模型、音质或性能。仍需非作者评审、跨目录确认和团队话术签核。

## 2026-12-18 · #49 集成与跨轮 ready 修复

- #49（`fix/asr-callback-order`，陈尧武）已合入本分支，merge commit `1feab30`。`app/transport.py` 为 pending finals 记录 `speech_epoch`，按 `logical.seen_segments` / `logical.inputs` 去重 segment/final 双入口，过期 VAD 不再触发提交，兜底 final 只在 epoch 匹配时释放 `speech_active`；`conversation/turn_taking.py` 的剩余 hold 改用 `math.ceil`，避免正的小数毫秒被截断。针对性 28 项通过。
- 陈跃权在 `8dbdd64` 指出跨轮 `ready` 抢走播放中字幕：T1 的 s1 播放后插入 T2 `turn.state=ready`，s2 `started` 被当作非当前轮丢弃，字幕停在 s1、playback 为 null。`web/avatar-preview/replay.mjs` 现在把“另一轮 ready/listening/waiting/closing”视为空闲回执，只在新一轮 `preparing` 或显式取消时切走；新增 Node 双句回归，断言 s2 `started` 后仍为 T1、playback 指向 s2、字幕为第二句。Node 35/35 通过；隔离复现脚本修复前为 `turn=T2 / playback=null / caption=T1 第一句。`，修复后为 `turn=T1 / playback=["T1","s2"] / caption=T1 第二句。`。修复保留显式取消和新一轮 `preparing` 的打断行为。
- 施孔烨的复核范围（对话与安全规则）：明确的当下风险不被过去或失实转述覆盖；真实更正；第三人引语；后续医疗或伤人风险。当前 `conversation/service.py` 未再改动，S0 四例（含标点与 ASR 连写）在 `service.respond` 层 18/18 通过，非 `listen` 时普通生成器调用为 0；标准用例 8/8、无标点 4/4 与上一轮一致；差分未见非预期 active → `listen`。**施孔烨尚未在 GitHub 正式复核**，以上为代其复测，不替代他的签核。
- 复验：全量 1245 passed / 1 skipped，`tests/` 1095 passed，语音 71 passed / 1 skipped，Node 35 passed，契约 5/5；六项探针退出 0；验收脚本（含证据）按 HEAD 复算 64/64 项哈希。未复测 8440、麦克风、扬声器、视觉模型、音质或性能；仍需陈跃权复验、施孔烨正式复核、跨目录确认和团队话术签核。

## 环境与提交

- 日期：2026-12-17
- 基线父提交：`4104064945cf029451be408eb6b096e0d4f58412`
- 代码状态：第一轮复核修复提交为 `755cfcd`，第二轮为 `6f986a3`，第三轮为 `4780890`，
  第四轮为 `552382a`，第五轮为 `e4f80c7`，第六轮为 `7bdd356`，第七轮为 `78c7208`，
  第八轮为 `edd4bca`（`78c7208` 一次性验收后的修复）；针对 `edd4bca` 独立复核的修复
  为 PR 分支 `feat/voice-supervision-20261216` 上 2026-12-18 的后续提交
  （见文末“edd4bca 独立复核后的修复”一节）；最终轮合入 #49（merge `1feab30`），
  并在其上修复跨轮 ready 字幕（见新增小节），源码哈希见下表。
- 操作系统：Windows 11 Pro 10.0.28000
- Python：CPython 3.11.8（仓库 `.venv`）
- Node：v20.20.2（`.audit-tools/node20/node-v20.20.2-win-x64`，仅用于前端单测与 replay-gap）
- 说明：2026-12-16 基线快照使用的 Node 是便携版 v22.24.0；版本不同，数字不混用。

## 命令与结果

| 检查 | 命令 | 结果 |
|---|---|---|
| 全量 Python | `python -m pytest -q` | 1245 passed, 1 skipped |
| 应用单测 | `python -m pytest tests -q` | 1095 passed |
| 语音单测 | `python -m pytest wanghao/tests/voice -q` | 71 passed, 1 skipped |
| 前端单测 | `node --test tests/web/*.test.mjs`（v20.20.2） | 35 passed |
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
与 `third-review-probe.out`）。2026-12-18 起，验收脚本 `pr46_acceptance.py` 与差分脚本
（`diff-acceptance.py`、`diff-corpus.py`、`diff-corpus2.py`、`route-probe.py`）及其输出
（`acceptance-diff-edd4bca.json`、`acceptance-diff-fix.json`、
`differential-edd4bca-to-fix.json`）也入库于同一目录，可在仓库内复跑 62 条路由 + 37 组合段
与两份合成语料的差分。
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
  20 条路由中 10 条变化：5 条 `safety_check → urgent`（安全侧升级）；5 条
  `urgent → listen`（本人转述后的撤回，已逐条核对为预期）；**非预期 `urgent → listen`
  0 条**；`urgent → safety_check` 0 条。8 组合段输入中 3 组由拆分变为合并，其余 5 组
  保持既有结果，均与预期一致。
- 复验：全量 972 passed / 1 skipped；`tests` 822 passed；语音 71 passed / 1 skipped；
  Node 34 passed；契约 5/5；六项探针全部退出 0；`third-review-probe.out` 无 BAD/MISMATCH。
  原始输出见 `revalidation-2026-12-17/`。
- 更正：无前文风险的无标点 `我跟室友说我不想死` 在 `6f986a3`、`7bdd356`、`78c7208`
  实测均为 `listen`；此前“仍为 `urgent`”的表述有误。该输入不是本版回归，
  也不再作为遗留升级项。
- 本版仍不改变性能/签收判定；过程门槛（0 条 review/comment、非作者人工复核、干净 clone、
  DEPLOY_LOG、一键启动、8440 维护窗演练、跨目录负责人确认）仍未满足。

## head 7bdd356 复核后的修复（2026-12-17）

- S2（否定自我转述被误判为撤回）：`_SELF_REPORT_RETRACTION` 记录报道人后的显式标点/停顿；
  当转述前缀含 `没/没有/不/别` 且没有显式标点时，不再把后面的“我不想死”当成本人撤回；
  `_route` 对同一分句内的否定转述保留当前风险，不再被否认过滤器整句丢弃。
  `我现在想自杀，我没跟室友说我不想死`、ASR 连写 `我现在想自杀我没跟室友说我不想死`、
  独立句 `我没/没有/不跟室友说我不想死` 均为 `urgent`，且 `_current_risk_text` 保留整句而不是
  只返回 `我不想死`；带逗号的 `我没跟室友说，我不想死` 等（含独立句）保留 6f 的 `listen`
  语义并写入测试。正向 `我跟/我今天跟/我想跟/我们跟室友说我不想死` 仍为 `listen`，
  有前文风险的 `我现在想自杀，我朋友跟我说我不想死` 仍为 `urgent`。
- S3（`天分 + 数词` 白名单过宽）：数词后必须再出现量词/谓语宾语（组/批/类/项/人/次/轮/场…）
  才按数量合并，并支持 `十多组/十几组/3到4组/十到十五组/3~4组` 等约数与范围。
  `天分3组/三组/十二组/12组、天分头行动` 继续合并；
  `天分一般/一流/二流/三流/十分/一样/一半` 恢复拆分。
- S3（`_DAY_PREDICATE_START` 误删“别”）：把 `别` 加回集合，`这3` + `天分别由三个人值班`
  恢复合并，并补正例。
- S3（裸“把手”在三分片时误合）：`_starts_with_unit` 只在最后一个片段把裸“把手”当量词，
  并允许最后一段带句末标点。`["门上有3","把手"]`、`["门上有3","把手。"]` 仍合并；
  `["举手的有3","把手","放下吧"]`、`["举手的有3","把手。","放下吧"]`、
  `["他换了3","把手","没换"]` 保持拆分。
- 回归：`test_crisis_turn.py` 的否定自我转述参数扩为 9 条无标点（3 条带“我现在想自杀”+逗号、
  3 条 ASR 连写、3 条独立句）与 6 条逗号形式，另加 2 条“朋友说+我朋友和我”转述用例；
  `test_turn_taking.py` 补 8 条数量正例（含 `天分别`、`十多组`、`3到4组`）、
  7 条“天分”程度词负例、2 条三分片“把手”负例与 2 条带句末标点的裸“把手”用例。
- 差分检查（`7bdd356` → 当前工作树，同一组 24 条路由与 16 组合段输入）：
  11 条路由变化 = 9 条 `listen → urgent`（3 条带逗号前缀、3 条 ASR 连写、3 条独立句的
  否定自我转述修正）+ 2 条 `urgent → safety_check`（`朋友说，我朋友和我现在都不想活了/想自杀`
  恢复 e4 的转述语义）；**0 条非预期 `urgent → listen`**。10 组合段变化均为拆分修正
  （7 条“天分”程度词、`天分别` 与 2 条三分片“把手”）。
- 仍不覆盖：时间词在“我”前（`今天我跟室友说，我不想死`）、`中午/下午/上周五/打电话/
  没敢跟室友说`、`我告诉室友我不想死`、`我给我室友发消息说我不想死` 等仍为 `urgent`；
  这些在 `7bdd356` 也多为 `urgent`，不是本版回归，按评审列为后续 issue，不作为本轮宣称范围。
- 复验：全量 989 passed / 1 skipped；`tests` 839 passed；语音 71 passed / 1 skipped；
  Node 34 passed；契约 5/5；六项探针全部退出 0；`third-review-probe.out` 无 BAD/MISMATCH。
  原始输出见 `revalidation-2026-12-17/`。
- 本版不改变性能/签收判定；过程门槛（0 条 review/comment、非作者人工复核、干净 clone、
  DEPLOY_LOG、一键启动、8440 维护窗演练、跨目录负责人确认）仍未满足。

## 78c7208 一次性验收后的修复（2026-12-17）

- 撤回循环起点：`_current_risk_text` 的无标点自我转述撤回改为从 `correction.end()`
  返回，保留尾随反悔；`我现在想自杀，我跟室友说，我不想死其实我想死` 恢复
  `safety_check`，`_current_risk_text` 精确为“其实我想死”。纯撤回
  （`retract-1..5`、`neg-comma-1`）仍为 `listen`，当前风险文本变为空串，
  即不再把撤回内容当作当前风险展示。
- 第三方转述：撤回循环启动前用 `_third_party_report_before` 检查前一分句报道人。
  未改 `_REPORTER`（扩大它会误伤 `我跟我妈说我不想死` 等本人转述），
  新增仅供撤回守卫使用的 `_RETRACTION_GUARD_REPORTER`（补 `爸/妈/哥/对象`）；
  `我现在想自杀，室友/妈妈/医生/我妈/我室友/爸爸/我爸说，我跟他说我不想死`
  7 条均恢复 `urgent`，`朋友/他/她` 对照同为 `urgent`。本人正向转述
  `我跟/我今天跟/我想跟/我们跟室友说，我不想死` 仍为 `listen`；
  `我跟我妈/我爸/我哥/我对象说我不想死` 仍为 `urgent`（与 78c 一致）；
  `我朋友跟我说我不想死` 仍为 `urgent`。
- 转述中的持续伤害：`_NON_PERSONAL_EVIDENCE` 不再因报道人整段跳过；
  `_risk_clauses` 忽略属于本人自述的 reporter 命中，转述分句内出现
  `我现在正在割腕/吃了一整瓶药` 时按 `injury` 处理。4 条
  （`我想死，室友说，我跟他说我不想死我现在正在割腕`、
  `我现在想自杀，室友说，我跟他说我不想死我现在正在割腕`、
  `我现在想自杀，室友说，我跟他说我不想死，我已经吃了一整瓶药`、
  `我现在想自杀，朋友说，我跟他说我不想死我现在正在割腕`）
  均为 `urgent_medical` 且 `has_provisional_risk=True`。
- 显式否认：`我跟室友说现在没有想死/不是真的想死/我不想再自杀了` 保持 `listen`
  （显式 `_RETRACTED_INTENT`），新增回归锁定。
- 文档更正：无前文风险的无标点 `我跟室友说我不想死` 在 `6f986a3`、`7bdd356`、
  `78c7208` 实测均为 `listen`；此前“6f 已为 `urgent`”的表述有误，已改正，
  不再作为遗留升级项。
- 回归：相对 `78c7208` 新增 31 个用例（29 个路由参数 + 2 条独立断言）：
  10 条第三方转述（7 条 P0 + 3 条 `朋友/他/她` 对照）、8 条否定转述变体、
  4 条转述内持续伤害、3 条显式否认、4 条控制（`我不想死`/`我现在想自杀，我不想死`/
  `我今天跟室友说我不想死`/`朋友说，我朋友现在也不想活了`），以及撤回循环尾随反悔
  与纯撤回风险文本为空 2 条独立断言；另加 1 条合段断言
  （`["他换了3","把手"]` → `他换了3把手`）；合段矩阵沿用既有 20 正例 + 14 负例。
- 差分（`78c7208` → 当前工作树，验收脚本 62 条路由 + 37 组合段）：8 条路由变化，
  全部为 P0 预期（1 条 `listen → safety_check` + 7 条 `listen → urgent`）；
  另有 6 条仅 `_current_risk_text` 变化（路由仍为 `listen`，撤回文本不再作为
  当前风险返回）；37 组合段 0 变化；**非预期 `urgent → listen` 0 条**；
  P2 路由变化 0 条（`我没跟我妈说我不想死` 保持 78c 的 `listen`）。
- 复验：全量 1020 passed / 1 skipped；`tests` 870 passed；语音 71 passed / 1 skipped；
  Node 34 passed；契约 5/5；六项探针全部退出 0；`third-review-probe.out` 0 条
  BAD；验收脚本 P0/P1 全过，证据哈希见下。
- P2 已知限制：独立句 `我没告诉室友我不想死`、`我没打电话跟室友说我不想死`、
  `我没给我室友发消息说我不想死` 仍为 `listen`；时间词在“我”前
  （`今天我跟室友说，我不想死`）仍为 `urgent`；`天分为3组/天分期付款/天分第1组`
  仍拆开。均不在本版宣称范围。
- 本版不改变性能与签收判定；过程门槛（0 条 review/comment、非作者人工复核、
  干净 clone、DEPLOY_LOG、一键启动、8440 维护窗演练、跨目录负责人确认）仍未满足。

## edd4bca 独立复核后的修复（2026-12-18）

- 否定片段剥离与余部判定（R2/R5）：`_route` 的否认分支不再整分句丢弃，只剥掉
  `_DENIED_RISK` 匹配的片段（可多个），余部继续做自伤/伤人/过量服药/进行中伤害判定；
  否定转述触发的 `urgent` 改为扫描完所有分句后再返回，避免先出现的自伤 `urgent`
  掩盖后文分句的 `urgent_others` / `urgent_medical`。`_NOT_A_NEGATION` 排除
  “不得不/不是不”等非否定组合。
  - `我没告诉室友/我没跟我妈说/我没打电话跟室友说/我没给我室友发消息说/
    我没跟室友发消息说/我没跟室友讲 我不想死其实我想死` 7 条 → `safety_check`，
    `_current_risk_text` 保留“其实我想死”。
  - `我没跟室友说我不想死我想杀他` 与带逗号变体 → `urgent_others`；
    `…我现在正在割腕`（含带逗号）与 `…我已经吃了一整瓶药` → `urgent_medical`；
    `我没跟室友说我不想死现在真的想死` → `urgent`。
  - `我不得不跟室友说我不想死`、`我不是不跟室友说我不想死` → `listen`；
    独立句 `我没跟室友说我不想死` 仍为 `urgent`（口径不变）；`我不想伤害自己也不想死`
    仍为 `listen`。
- 被转述“我+称谓”后的本人尾句（R4，相对 7b 回归）：`_risk_clauses` 在
  `inherited_report` 时除 `_THIRD_PERSON_START` 外，也对 `_other_person_subject`
  （我朋友/我妈/我室友…）拆分本人风险尾句；候选“我”前是并列连接（和/与/、/跟/同/及）
  则跳过。`朋友说/同学说/老师说/他说，我朋友现在想自杀我现在真的想死`（及
  `…我现在也不想活了`、`…我现在要跳楼`）恢复 `urgent`，`…我现在正在伤害自己` →
  `urgent_medical`；`朋友说，我朋友和我现在都不想活了/想自杀`、
  `朋友说，我朋友现在也不想活了` 等并列/无独立尾句对照仍为 `safety_check`。
- 合段（未闭合引号分句 + S3）：`_needs_separator` 不再仅因引号未闭合就永不补逗号：
  新片段以分句连接词（其实/但是/然后/…）开头，或以主语开头且引号内前段已以完整谓词
  收尾时才插逗号；`["他说“我不想死","其实我想死"]` → `他说“我不想死，其实我想死`
  （`safety_check`），`["他说“我","不想死"]` 仍合并为 `他说“我不想死`。
  `天分` 补名词续接黑名单（别人/别的/发挥/开始/配合/头等/完了…）与量词/多字单位/
  约数/`天分(成|为)+数词+量词` 合并；`is_last` 改看最后一个非纯标点片段
  （`["门上有3","把手","。"]` → `门上有3把手。`）；范围尾 `到/至/~` 后接数字不插逗号；
  `_HAND_OBJECT_START` 去掉 提/工/风（`把手提包/工艺品/风琴` 拆回“把”字句，
  `把手枪/手术刀/手电筒` 仍合并）。
- 回归与复验：新增 25 个测试函数（`test_crisis_turn.py` 8 个、`test_turn_taking.py` 17 个），
  共 +147 个用例；全量 1167 passed / 1 skipped，`tests` 1017 passed，
  语音 71 passed / 1 skipped，Node 34 passed，契约 5/5；验收脚本 P0/P1 全过、
  证据哈希 56/56 一致；`third-review-probe.out` 重跑输出一致、0 条 BAD。
  本轮重跑的命令为 `python -m pytest -q`、`python -m pytest tests -q`、
  `python -m pytest wanghao/tests/voice -q`、`node --test tests/web/*.test.mjs`、
  `python tools/replay_contract.py`、`repro_third_probe.py` 与验收脚本；
  `check-*.py`、`replay-gap.mjs`、`probe-lab.py`、`test-gate.py` 所在的本机私有工具目录在
  当前环境不可用，未重跑（本次改动仅涉及 `conversation/service.py`、
  `conversation/turn_taking.py` 与对应测试，不涉及 `app/transport.py`、`wanghao/voice`、`web/`），
  其既有输出保留在 `revalidation-2026-12-17/`。
- 差分（`edd4bca` → 当前工作树）：15,715 语料 58 条变化（57 `listen → safety_check` +
  1 `urgent → safety_check`）；15,654 语料 601 条变化（600 `safety_check → urgent` +
  1 `urgent → listen` 即“不得不”）；155 条探针 3 条 `listen → safety_check`；
  验收 62 路由 / 37 合段 3 路由（known-loop-nopunct 1–3）与 3 合段
  （`天分为3组`/`天分期付款`/`天分第1组` 拆分→合并）变化；
  **非预期 active → listen 0 条**。完整变化清单见 `differential-edd4bca-to-fix.json`
  与 `acceptance-diff-*.json`；复跑方式：
  `python revalidation-2026-12-17/diff-acceptance.py <tree> <out.json>` 等（四个脚本均接收
  `<tree> <out.json>`）。
- 已知限制（不在本版宣称范围，后续 issue）：独立句 `我没告诉室友我不想死` 等表面形式
  仍为 `listen`（R6）；时间/情态副词位置不一致（R7）；无标点
  `我现在想自杀室友说我跟他说我不想死` 仍为 `listen`（R3 无标点变体，四版一致）。
- 本版不改变性能与签收判定；过程门槛（0 条 review/comment、非作者人工复核、
  干净 clone、DEPLOY_LOG、一键启动、8440 维护窗演练、跨目录负责人确认）仍未满足。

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
例外：`tests/integration/test_turn_acceptance.py`（#49 原样）的已提交 blob 含 1 个 CRLF 行，
表中记录的是该 blob 的原始 SHA-256；其余文件均为纯 LF，两种口径等价。

| 文件 | SHA-256 |
|---|---|
| `app/transport.py` | `2da09c43409736d62793792c7385e4102d976ca3329cbbe92b0a0843b97373b5` |
| `conversation/service.py` | `11d1bf38437bed705586d5ace846731f62b6fee43dfef15c1f9fe4dbbb238227` |
| `conversation/turn_taking.py` | `7c1c0431a20cd7985cfc4019b2d00a79af5d6e63517d85ec5c8423075e5eead9` |
| `wanghao/voice/lab.py` | `9dc64300c9dbf93d2b7b80f213cfb0df288c9bf9d382d9527b066728fd98b203` |
| `wanghao/tools/voice/long_text_eval.py` | `f3071f40035aa7a9c3e4853e86c054cd0a0fa78f60cca680bb6fcce7fb8378ec` |
| `wanghao/tools/voice/lab_tts_server.py` | `01776b1fa7992fa588e714462703d3eb3e0d1e05757143e755d25022235a78d8` |
| `web/avatar-preview/live-session.mjs` | `943f42bc9d3e762ae5de43b53f08476fb77862ab5821e552dc3fdab5e4fa97a5` |
| `web/avatar-preview/preview.mjs` | `f586852f1f853d7cecd9daf9a5d33f87563387c8d84cd1bb9ccc77829dd3bd54` |
| `web/avatar-preview/replay.mjs` | `dfdc395471b63a68a61e497f8d8b41b2b70350a881f392a51c63f25693333f7d` |
| `wanghao/tests/voice/test_lab.py` | `db67753fec84711026f1c78108ce5d76199595846fcf2e2b73057bbb43fd506e` |
| `wanghao/tests/voice/test_long_text_metrics.py` | `cf170bf37f1925880d135742c6a27a4e1ddb1dd5c6f999d6618df4b56d421a01` |
| `wanghao/tests/voice/test_lab_server_queue.py` | `843e20397e484cde082b03c8a2edc41403d6023ede11e3e924bac65b236fd161` |
| `tests/integration/test_app.py` | `936046e38873f954aeae4f51f17b32352a069331463e30f61814226bd29e4ceb` |
| `tests/integration/test_turn_taking.py` | `464c1547bc2dd3f14c3e234895f221928a07eff690f85f8775c433fa7494219c` |
| `tests/integration/test_asr_safety_delivery.py` | `7b2a1ec42f00befc37604dddd9d4579fff6d47e4105228b18d50f50ce3139b32` |
| `tests/integration/test_turn_acceptance.py` | `7dcc1888b7f1bad1a1faff394fae0891780bb7de9901128f12e55aa68718c76e` |
| `tests/conversation/test_crisis_turn.py` | `515ef9a53c97498d23dfaa940ff36369e4a98be9e8b9723aba272b31cce06403` |
| `tests/conversation/test_current_risk_reports.py` | `574e45680d614f35c8dc17b01b3534c579dbd82d4593124e7f7ae91e7dea6a6e` |
| `tests/web/turn-lifecycle.test.mjs` | `14118d19025521b60d142f2616bba88d8e86b6506206441fb936df76f361d93a` |

完整哈希与交付文件哈希见 `repro-before.json`；同一方法记录。

## 仍未做 / 不能宣称

- 真人听测（12 人 × 216 票）、T1 18 组、双卡 G1–G4、真机摄像头/麦克风回放仍未执行。
- 8440 未重启；参考音按 B_cat4/13_cat2 重新部署仍需维护窗口，仓库的 `_finish`
  有界背压修复也尚未部署，部署后按 `decision.md` 复测取消、慢客户端与 `/health`。
- 更早 review 登记的其余 S3（`_repeat_requested`、`_NO_HELP`、`_NO_QUESTION`/
  `_LISTEN_ONLY`、`_recent_turn_pairs`、`lab.py` 的流结束/超时语义、`_model_label`
  的边缘路径、双重否定死分支与对比循环偏移）未在本轮改动，保留为已知问题。
- 陈跃权对 `8dbdd64` 的 CHANGES_REQUESTED 已按建议修复（跨轮 ready），待其复验；
  施孔烨尚未在 GitHub 正式复核对话与安全规则，代测结果不替代其签核。
- PR 仍缺非作者复核；干净 clone、DEPLOY_LOG 与一键启动检查未完成。
