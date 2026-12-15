# vision_state：12 秒观测窗口的聚合摘要（接口说明）

对应要求：《组内工作要求更新-2026-12-09》§2.6、《long-dialogue-division-review-2026-12-09》§5.4 P0-1。
实现：`vision/runtime/aggregate.js`（`createSessionWindow`）+ `startVision({ onVisionState })`。

## 1. 它是什么、不是什么

- 是**摘要**：每 1 秒（默认）输出一次窗口统计，供 `ctx['vision_state']` 使用；
- 不是逐帧数据：**不包含原始帧、关键点、52 维原值、图像**；
- 不是控制信号：**不包含“结束/打断/取消”字段**，视觉不得单独触发结束或打断。

- 单人脸检测（`numFaces=1`）只保证处理一张脸，**不声称能排除画面中的旁人**；多人场景未验证。

## 2. 字段（生产者：王杰；消费者：陈尧武合并 `session_state`、施孔烨对话上下文）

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
  "frames": { "short": 24, "mid": 145, "long": 720 }
}
```

| 字段 | 类型 | 含义 | 计算口径 |
| --- | --- | --- | --- |
| `engagement` | 0–1 | 参与度 | `0.5×presence + 0.3×gaze_on + 0.2×mouth_active`（权重写死、可测） |
| `affect_trend` | enum | 效价走向 | `rising / stable / falling / unknown`：短窗均值 − 长窗均值 >0.1 为 rising，<−0.1 为 falling |
| `presence_ratio` | 0–1 | 在场比例 | **12 s 中窗**内 `有人脸 且 quality≠unavailable` 的帧占比（转头/暗光仍算在场） |
| `gaze_on_ratio` | 0–1 | 看屏比例 | **12 s 中窗**内 `on_screen` 帧 / **有视线数据**的帧；无视线数据时为 0，不编造 |
| `mouth_active_ratio` | 0–1 | 嘴部活动比例 | **12 s 中窗**内 `mouthActive` 帧占比 |
| `head_turn_ratio` | 0–1 | 转头比例 | **12 s 中窗**内有脸的帧里 `headTurned` 占比 |
| `blink_count` | int | 眨眼次数 | **12 s 中窗**内 `blinkActive` 的 0→1 上升沿次数 |
| `blink_rate_per_min` | number | 每分钟眨眼 | `blink_count / 12 × 60` |
| `blink_last_ms` | int/null | 最近一次眨眼 | 最近一次上升沿的 `t_ms` |
| `confidence` | 0–1 | 摘要可信度 | `good 帧占比 × min(1, 12 s 帧数/30)` |
| `source` | string | 版本标识 | 固定 `vision-aggregate-v1` |
| `updated_at` | int | 摘要时刻 | 浏览器单调时钟（`t_ms`）|
| `presence_at` | int/null | 最近一次“在场”时刻 | 有人脸且 quality≠unavailable 时刷新；关镜后不再刷新，摘要按 1.5 s TTL 归零 |
| `motion_at` | int/null | 最近一次“有动作”时刻 | 现有 mouth/head 事件语义；**转头不会清空在场** |
| `frames` | object | 三个窗口的实际帧数（调试用） | short 2 s / mid **12 s** / long 60 s |
| `windows` | object | 三个窗口的完整统计 | 同上述字段，按窗口分别给出 |

- 窗口长度可配：`visionStateWindows: { shortMs: 2000, midMs: 12000, longMs: 60000 }`；
- **顶层字段一律取 12 s 中窗**；`windows.long`（60 s）只作趋势/质控参考；
- 输出频率可配：`visionStateIntervalMs`（默认 1000 ms）。

## 3. 使用方式

```js
await startVision(video, onObservation, {
  onVisionState: (summary) => {
    // 交给传输层/会话状态合并；不要根据它单独结束会话或打断用户
    session.updateVisionState(summary);
  },
});
```

- 只有接了 `onVisionState` 才会创建聚合器（不接不产生额外开销）；
- 聚合器用**固定环形缓冲**（默认容量 ≈ 60 s ÷ 帧间隔 × 1.2），长时间运行内存不增长；
- `push()` 只累计计数与时间戳，不保留图像/关键点。

## 4. 边界（必须遵守）

1. **视觉不得单独触发结束/打断**：本摘要没有控制字段；结束判定至少两个模态一致
   （见《团队工作要求更新-2026-12-09》§2.6）。
2. **不进用户事实库、不出现在回复里**：`vision_state` 只作为生成上下文与状态合并输入。
3. **断网/无摄像头降级**：无脸时 `presence_ratio → 0`、`presence_at` 停止刷新，
   对话不受影响（页面与 service 继续走文字/语音）。

## 5. 验收用例（`vision/tests/aggregate.test.mjs`，8 项）

| 用例 | 断言 |
| --- | --- |
| 30 s 静坐 | presence/gaze ≥0.95，mouth ≤0.05 |
| 30 s 说话 | mouth_active_ratio ≥0.9 |
| 30 s 离屏 | presence ≤0.25，`presence_at` 不再刷新；全程无脸时 gaze_on_ratio = 0 |
| quality=low | 仍算在场（presence 只排除 unavailable） |
| 情绪走向 | 前负后正 → rising；前正后负 → falling |
| 内存 | 喂 20000 帧后 `size == capacity`，容量不随运行时间增长 |
| 字段边界 | 只允许上述字段，且不含 end/interrupt/cancel/raw/landmarks/values |
| 可复现 | 同一输入两次摘要 deepEqual |

## 6. P0-3 / P0-4 的落地情况

| 项 | 状态 | 位置 |
| --- | --- | --- |
| `gaze:{gazeX,gazeY,on_screen,off_ms,source}` | ✅ 已输出；虹膜饱和/缺失时回退到 blendshape 的 eyeLook*，`source` 标明来源 | `emotion.js` / `signals.js` |
| `head:{yaw,pitch,roll}` | ✅ 已输出（契约已声明） | `emotion.js` |
| `blink:{rate,last_ms,level,left,right,unilateral}` | ✅ 已输出（rate=最近 60 s 次数、last_ms=最近一次） | `emotion.js` |
| `mouth:{active,closed_ratio,silent_ms}` | ⚠️ **仅内存态**：契约里还没有 `mouth` 类型，暂不写入协议帧；等陈尧武加 optional 后一行开启 | `emotion.js` |
| 低质收尾 | ✅ `quality != good` 时把进行中事件按 `phase:"end", reason:"quality_lost"` 收尾，并复位手势 | `emotion/events.js` `flush()` + `emotion.js` |
| 排队事件过期 | ✅ `pendingMaxAgeMs=400`：超过 400 ms 的排队事件丢弃，不补发旧结论 | `emotion.js` |
| 质量心跳 | ✅ 质量变化立即更新、低质持续按 1 Hz 刷新（`quality_heartbeat:{quality,reasons,at}`，内存态） | `emotion.js` |
| `stop()` 单次 unavailable | ✅ 已有 `stopped` 守卫（主线程与 Worker 各一处），重复 stop 不双发 | `index.js` |
| Worker 路径聚合 | ⚠️ 未接：当前只在主线程分支创建 `sessionWindow` | `index.js` |
| 摄像头人工验证 | ❌ 未做（需真人操作） | — |

> 结构化字段的帧内传输：`gaze/head/blink` 已在 `EXTENDED_KEYS` 里，
> `contractVersion>=2` 才会写入；v1 帧仍然只带契约字段（有测试锁死）。

## 7. 依据与出处

- 无外部论文依据：窗口口径、字段与权重来自组内 2026-12-09 要求与本仓库既有信号定义；
- 参考实现约束：`vision/runtime/signals.js`（quality/mouthActive/headTurned 语义）、
  `vision/runtime/emotion.js`（affect 输出）。

## 6. 为什么视觉不可能单独触发“结束/打断”

这条要求（《团队工作要求更新-2026-12-09》给王杰的 ②）分三层保证：

| 层 | 做法 | 证据 |
| --- | --- | --- |
| 摘要字段 | 只允许白名单字段；`end / interrupt / cancel / action / turn_id` 等控制字段**不在摘要里** | `vision/tests/aggregate.test.mjs` 的“视觉不得单独触发结束/打断”用例 |
| 传输 | `app/transport.py` 处理 `vision.event` 时只更新 `observations` / `vision_at` / `affect_state`，**不调用** `cancel()` 或 `state()`；`cancel()` 只由客户端的 `turn.cancel` 触发 | `app/transport.py:620-654`（vision 分支）、`:611-612`（turn.cancel）、`:227-239`（state/cancel） |
| 对话消费 | `vision_state` 只作为弱线索/置信度输入；结束与打断仍由音频/文本的轮次判定产生，视觉需另有模态佐证 | `vision/docs/contract-transport-requirements-2026-12-11.md` §1.3、§2 |

因此即使浏览器把 `presence_ratio=0` 或 `gaze_on_ratio=0` 报上来，服务端也**没有路径**把它变成
“结束/打断”；它最多让 `vision_at` 过期、在本轮上下文里降低视觉置信度。

> 待补：`vision_state` 通道（方案 A）合并后，需要在服务端加一条回归用例：
> “只发 `vision_state` 不发音频/文本 → 不产生 `turn.state=interrupted/closing`”。
> 这属于陈尧武的 transport 范围，已写进需求文档。
