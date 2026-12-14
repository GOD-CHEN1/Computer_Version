# `vision_state` 字段对齐单（生产者：王杰 / 消费者：施孔烨）

状态：**消费方确认不需要（2026-12-14），通道关闭**。
字段仍按本文 §1 定稿，客户端摘要照常输出；对话侧不消费，因此不新增契约事件、
不需要陈尧武排期。若未来对话需要 presence/engagement，优先由 transport 从现有 v2 帧聚合。
关联：《团队工作要求更新-2026-12-09》王杰 P0 第 ③ 项、`vision-state-12s.md`、
`contract-transport-requirements-2026-12-11.md` §1.3。

## 1. 生产者已定的字段（1 Hz，12 秒窗口，只有摘要）

```json
{
  "engagement": 0.62,
  "affect_trend": "stable",
  "presence_ratio": 0.98,
  "gaze_on_ratio": 0.81,
  "mouth_active_ratio": 0.34,
  "head_turn_ratio": 0.12,
  "blink_count": 4,
  "blink_rate_per_min": 20,
  "blink_last_ms": 123100,
  "confidence": 0.95,
  "source": "vision-aggregate-v1",
  "updated_at": 123456,
  "presence_at": 123400,
  "motion_at": 123300,
  "quality": { "good_ratio": 0.95, "low_ratio": 0.04, "unavailable_ratio": 0.01 },
  "frames": { "short": 24, "mid": 145, "long": 720 }
}
```

- 不含原始帧/关键点/52 维原值；
- 不含 `end / interrupt / cancel / action / turn_id` 等控制字段；
- 顶层比例取 12 s 中窗；`windows.long`（60 s）只作趋势参考。

## 2. 建议的消费方式（待确认）

| 场景 | 建议 | 明确不要做 |
| --- | --- | --- |
| 轮次/结束判定 | 视觉只作**弱佐证**：与音频/文本一致时提高置信度；不一致时忽略视觉 | 不得用 `presence_ratio=0` / `gaze_on_ratio=0` 单独结束或打断 |
| 话术节奏 | `affect_trend=falling` + 低 `gaze_on_ratio` → 放慢、多留白 | 不得据此推断“回避/撒谎/抑郁” |
| 记忆/事实库 | 不写入；`vision_state` 只在当轮上下文 | 不得把数值写进 prompt 或用户档案 |
| 质量 | `confidence < 0.5` 或 `quality.unavailable_ratio > 0.3` 时整段忽略 | 不得在低质时沿用旧结论 |

## 3. 待施孔烨确认的问题

1. **字段够用吗？** 当前 9 个摘要量（engagement/affect_trend/presence/gaze/mouth/head/blink×2/confidence）里，哪些会真正被对话消费？需要新增/删除哪个？
2. **`affect_trend` 够吗？** 是否需要原始 `valence` 均值，还是三档（rising/stable/falling）就够？
3. **频率 1 Hz 合适吗？** 对话轮次判定是否需要更快（例如 2 Hz）或更慢（2 s）？
4. **缺失时怎么处理？** 摄像头关闭/断网时摘要停止更新，对话侧期望“保持最后值”“置空”还是“标记 unavailable”？
5. **门槛**：`confidence` 低于多少应当整段忽略？`quality.unavailable_ratio` 上限？
6. **变更策略**：字段增删是否走 `v`/`source` 版本号，还是只在文档记录？

## 4. 签字

| 角色 | 姓名 | 结论 | 日期 |
| --- | --- | --- | --- |
| 生产者 | 王杰 | 字段已定稿（本文 §1） | 2026-12-14 |
| 消费者 | 施孔烨 | ⬜ 待确认 | |
| 契约/传输 | 陈尧武 | ⬜ 待确认（`vision_state` 通道方案 A） | |

## 5. 确认后的落地顺序

1. 施孔烨确认字段与消费方式 → 本文 §3 打勾；
2. 陈尧武在契约加可选事件 `vision_state`（方案 A）并透传到 `ctx['vision_state']`；
3. 施孔烨在 `conversation/` 消费（只当弱线索，不进 prompt/记忆）；
4. 补服务端回归：只发 `vision_state` 不发音频/文本 → 不产生 `turn.state=interrupted/closing`。

## 6. 依据与出处

- 字段定义：`vision/runtime/aggregate.js`、`vision/docs/vision-state-12s.md`；
- 通道需求：`vision/docs/contract-transport-requirements-2026-12-11.md`；
- 团队要求：`docs/团队工作要求更新-2026-12-09.md`（王杰 P0 第 ③ 项）；
- 无外部依据。
