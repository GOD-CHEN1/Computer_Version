# 契约 / 传输 接口需求（2026-12-11，王杰 → 陈尧武）

依据：《团队工作要求更新-2026-12-09》§2.6、§3（王杰行）、《long-dialogue-division-review-2026-12-09》§5.4 / §6.1–6.2。
本文件只列**需要契约 owner（陈尧武）改的部分**；视觉侧已完成的部分见文末。

## 1. 契约：`contracts/events.v1.json`

### 1.1 已具备（无需改动，确认即可）

`types` 里已经有，视觉侧已按此输出：

| 类型 | 字段 |
| --- | --- |
| `blink` | `level / left / right / unilateral / rate / last_ms` |
| `gaze` | `gazeX / gazeY / on_screen / off_ms` |
| `head` | `yaw / pitch / roll / eyeSpan / noseX / yawCenter` |

### 1.2 需要新增：`mouth`

```json
"mouth": {
  "type": "object",
  "required": {},
  "optional": {
    "active": "bool",
    "closed_ratio": "score",
    "silent_ms": "uint"
  }
}
```

并在 `events.vision.event.optional` 里加 `"mouth": "mouth"`。

- 视觉侧已按此形状输出（`{active, closed_ratio, silent_ms}`），当前**只在内存态**，契约加完即可写入 v2 帧；
- 现有 `test_contract_v2_gate.py` / `emit-contract.test.mjs` 会在加完后自动覆盖到（视觉侧会把 `mouth` 加回 `EXTENDED_KEYS`）。


> **2026-12-14 复核（王杰）**：`origin/main`（e3084fe）与陈尧武的 open PR #36/#37 均无
> `vision_state` / `session_state` 实现；施孔烨的 PR #39 也没有消费 `vision_state`。
> 消费方（施孔烨）已确认**不需要**该通道（2026-12-14），因此本项**关闭**，不作为 12-15 的阻塞项：
> - 客户端摘要（1 Hz、只给摘要）已交付，P0-1 的“不传原始帧”不受影响；
> - 若对话侧后续确认需要 presence/engagement，优先让 transport **从现有 v2 帧自行聚合**
>   （gaze/head/blink/mouth 事件已在帧里），避免新增事件与契约升版；
> - 确需新事件时再按方案 A 加可选 `vision_state`。

### 1.3 需要决定：`vision_state` 走哪条通道

`ctx['vision_state']` 是内部字段，但需要从浏览器送上来。两个方案，建议 **A**：

**A（推荐）：新增可选事件 `vision_state`**

```json
"vision_state": {
  "type": "object",
  "required": {
    "presence_ratio": "score",
    "gaze_on_ratio": "score",
    "mouth_active_ratio": "score",
    "engagement": "score",
    "confidence": "score",
    "source": "vision_source",
    "updated_at": "uint"
  },
  "optional": {
    "affect_trend": { "enum": ["rising", "stable", "falling", "unknown"] },
    "presence_at": "nullable_time",
    "motion_at": "nullable_time",
    "window_ms": "uint"
  }
}
```

- 枚举 `vision_event` 增加 `"vision_state"`；
- 频率：**1 Hz 心跳**（60 s 窗口为主）；只在 `presence_at` 刷新或质量变化时发，空闲不发；
- 服务端处理建议：像 `affect_state` 一样**只存摘要**（`session_state` 合并），不进 `observations`、不进个人事实库；
- 视觉侧发送端已就绪（`startVision.onVisionState` 1 Hz 回调），只等契约与 transport 分支。

**B（不改枚举）：塞进 `affect_state` 的 optional**

把上述字段加到 `vision.event.optional`，由 `affect_state` 携带。缺点是语义混杂（"过程量"里混入会话级摘要），不推荐。

### 1.4 不能破的线

- `version` 保持 1；不加必填字段；`turn_state` 七枚举不改义；
- 新增字段全部 optional / 新枚举值，旧客户端忽略即可。

## 2. 传输：`app/transport.py`（owner：陈尧武）

| # | 改动 | 说明 |
| --- | --- | --- |
| 1 | 接收 `vision_state`（若采纳方案 A） | 按 `declared_fields` 存摘要；`session_state` 合并时视觉分量用 `presence_ratio / gaze_on_ratio / affect_trend` |
| 2 | `ctx['vision_state']` 暴露给对话 | 施孔烨消费；**不写进 prompt 数值、不进记忆** |
| 3 | `presence_at` 语义 | 视觉侧只在"有人脸且 quality=good"时刷新；服务端 `expression=attentive` 改用它，关镜 1.5 s 内归零 |
| 4 | 结构化字段透传 | `gaze/head/blink` 已在 optional 里，`declared_fields` 会自动带上；`mouth` 加进契约后同样自动 |
| 5 | `labels[:8]` 解除（P1） | 郭子毅 labels v2 会到 12 类；当前 8 类不受影响 |

**四个重建点**（视觉侧已同步，供核对）：

| 位置 | 状态 |
| --- | --- |
| `vision/runtime/signals.js: pushModelResult` | ✅ 已带 `gaze/head/blink`（v2 路径） |
| `vision/runtime/emit.js: toVisionFrame / EXTENDED_KEYS` | ✅ `gaze/head/blink` 已列；`mouth` 待契约 |
| `vision/runtime/worker.classic.body.js` | ✅ 已重建（`build_worker.mjs`，含聚合与结构化字段） |
| `app/transport.py` | ⏳ **待陈尧武**（本文件第 2 节） |

## 3. 验收命令（改完请跑）

```bash
python tools/replay_contract.py          # 5 例应仍 OK
python -m pytest -q                       # 现有 367 项不回退
node --test tests/web/*.mjs               # 前端生命周期
```

视觉侧对应回归：

```bash
node --test "vision/tests/*.test.mjs"     # 176 项（含 aggregate / structured-fields / quality-events）
node vision/tools/build_worker.mjs --check
```

## 4. 视觉侧已完成（不需要你改）

| 项 | 状态 |
| --- | --- |
| `vision/runtime/aggregate.js`（2 s/10 s/60 s 窗口，固定环形缓冲） | ✅ |
| `startVision({ onVisionState })` 1 Hz 摘要（主线程 + Worker 两条路径） | ✅ |
| `gaze/head/blink` 结构化字段 | ✅ 进 v2 帧 |
| `mouth:{active,closed_ratio,silent_ms}` | ✅ 内存态（等契约第 1.2 节） |
| 低质事件收尾（`quality_lost`）、排队事件 400 ms 过期、质量心跳 | ✅ |
| 视觉不得单独触发结束/打断 | ✅ 摘要无控制字段，文档与测试锁死 |

## 5. 依据与出处

- 无外部论文依据：字段与频率来自组内 2026-12-09 要求与既有契约结构；
- 相关实现：`vision/runtime/aggregate.js`、`vision/docs/vision-state-12s.md`、
  `contracts/events.v1.json`（当前 main `4f0833c`）。