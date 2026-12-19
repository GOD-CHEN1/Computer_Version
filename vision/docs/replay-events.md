# 视觉事件回放（验收执行记录）

对应验收项：**「视觉事件回放通过」**。
工具：`vision/tools/replay_vision.mjs`（读 JSONL → 跑真实流水线 → 输出事件序列/指标/指纹）。

## 1. 怎么跑

```bash
node vision/tools/replay_vision.mjs \
  --input vision/tests/fixtures/replay-demo.jsonl \
  --json members/wangjie/evidence/replay-events-2026-12-14.json
```

- 输入 fixture 已入库（98 帧，7.97 s，含静息→微笑→抬眉→眨眼→视线偏移→转头）；
- 不接受原始帧/画面：fixture 只有 52 维动作单元与轻量 gaze/head/quality。

## 2. 判定标准（全部满足才 PASS）

| # | 检查 | 阈值 |
| --- | --- | --- |
| 1 | 事件延迟 P95 | ≤ 300 ms |
| 2 | 标签翻转 | ≤ 1 次 / 2 s |
| 3 | 静息后强度归零 | `pass.zero = true` |
| 4 | stop 后不再输出 | `pass.stop = true` |
| 5 | 必需事件齐全 | `smile_onset`、`brow_flash`、`blink` 的 start/end |
| 6 | 可复现 | 同一输入回放两次，事件序列与 SHA256 指纹一致 |
| 7 | 无控制字段 | 事件里没有 `end_session / interrupt / cancel / turn_id / action` |

## 3. 本次结果（2026-12-19 按当前代码重跑）

| 项 | 结果 |
| --- | --- |
| 时长 / 输出状态 | 7968 ms / 77 |
| 事件（9 条） | `smile_onset` start/end、`brow_flash` start/end、`blink` start/end、`gaze_aversion` start/end、`head_turn` start×1（见 `eventList`） |
| `pass` | latency ✅ / flips ✅ / zero ✅（口径 B：intensity-to-rest-floor）/ stop ✅ |
| 两次回放一致 | ✅（fingerprint `a8838d676054053a`，`deterministic=true`） |
| 缺失必需事件 | 无 |
| 未通过项 | 无 |
| **结论** | **PASS** |

证据：`members/wangjie/evidence/replay-events-2026-12-14.json`（文件名沿用旧日期；内容为当前代码重跑输出，
含 `generatedAt` 与 `commit`；`commit` 是生成时的代码提交，文档/证据随后单独提交，故与该证据文件所在提交不同）。


## 3.1 指标口径（2026-12-15 更正）

| 项 | 口径 | 当前结果 |
| --- | --- | --- |
| 开始延迟 | `announce_ms − start_ms` | P95 **249 ms**（n=4） |
| 结束延迟 | `announce_ms − end_ms`（不能只看 start） | P95 **0 ms**（n=4，同帧收尾） |
| 合并延迟 | 开始 + 结束一起算 | P95 **249 ms** |
| 标签翻转（平均） | 全程平均，仅参考 | 0.25 次/2 s |
| **标签翻转（最差滚动 2 s）** | 任意 2 s 窗口内最大变化数，**通过判定用它** | **1 次** |
| 未测项 | 没有 stop 标记 / 没有延迟样本 / 没有标签序列 | 无 |
| 生成信息 | 工具输出 `generatedAt` 与 `commit`（`git rev-parse HEAD`） | 见证据 JSON |

> 空输入、无停摄标记时不再显示“通过”，而是 `pass.stop = null`、`untested` 列出缺什么。
> Markdown 里对应单元格显示“未测”。

## 4. 局限（如实写）

1. fixture 是**合成**动作单元，不是真人画面；它能证明“流水线→事件→指标”链路可复现，
   但不能替代真机录像的行为验证；
2. 2026-12-04 的真机 10 分钟录像**未入库**（个人面部数据、`recordings/` 被忽略），
   其 P95 264 ms / 翻转 0.07 / stop 0 只能算本地 pilot，**不可由评审复核**；
3. 回放台校验的是“事件与指标”，不是浏览器 MediaPipe 的实时帧率；
   实时性能仍以 demo 页 `实测 FPS` 与真机日志为准。

## 5. 与六场景验收的关系

- 六场景（`camera-acceptance-2026-12-11.md`）验证的是**在场/质量/关镜归零**；
- 本文件验证的是**事件识别与指标门槛**；
- 两者合起来才覆盖“视觉事件回放通过”这条验收项；单有六场景摘要不算通过。

## 6. 依据与出处

- 工具：`vision/runtime/metrics.js`（指标）、`vision/tools/replay_vision.mjs`（执行）；
- 数据：`vision/tests/fixtures/replay-demo.jsonl`（已入库）；
- 无外部依据。

## 7. 三条件回放（§11 表 12）

同一段输入只改视觉，验证“关掉/撤回视觉时不会留下旧证据”：

```bash
node vision/tools/replay_conditions.mjs \
  --input vision/tests/fixtures/replay-demo.jsonl \
  --withdraw-at 4000 \
  --json members/wangjie/evidence/replay-conditions-2026-12-16.json
```

| 条件 | 帧数 | 事件数 | 撤回点（4000 ms）后事件 | 是否被采用 | 理由 |
| --- | --- | --- | --- | --- | --- |
| 关闭视觉 | 0 | 0 | — | ❌ | `vision_disabled` |
| 正常视觉 | 98 | 9 | 3（`gaze_aversion` end、`head_turn` start 等正常动作） | ✅ | `vision_available` |
| 低质/撤回 | 98 | 7 | **1（仅 `unavailable` 状态通知，announce 5229 ms；无新动作事件）** | ❌ | `vision_withdrawn` |

- 撤回条件把 4 s 后的帧置为 `quality=unavailable`、`face=false`、`landmarks/gaze/head=null`，但**保留 blendshape 原值**，
  让帧真正进入运行时 unavailable 路径（signals 宽限期后发 `unavailable`；emotion 走 `quality != good` 收尾），不再跳过状态机；
- 撤回前已结束的事件（`smile_onset`/`brow_flash`/`blink` 各一对）保留；正常条件里 4 s 后才宣布的 `gaze_aversion` 与 `head_turn` 在撤回条件被压制；
- 撤回点仍在进行的事件会被显式收尾（`end` + `reason=quality_lost`），见 `replay-conditions.test.mjs` 的 `withdrawAt=2000` 用例；
  随后不再产出动作事件，采用判定为 `vision_withdrawn`；
- 该工具只输出视觉侧证据，对话侧“提交时刻/首声”仍由陈尧武、王皓的配对试验记录。

证据：`members/wangjie/evidence/replay-conditions-2026-12-16.json`（文件名沿用旧日期；内容为当前代码重跑输出，含 `generatedAt` 与 `commit`）。
