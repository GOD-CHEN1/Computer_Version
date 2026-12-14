# 12 秒会话聚合 · 真机导出分析（2026-12-11）

数据：`vision-state-2026-12-11-08-01-53.json`（同一目录），来自 demo 页「导出 60 秒摘要」。
只含 1 Hz 聚合摘要，**不含画面、关键点、52 维原值**。

## 1. 数据概况

| 项 | 值 |
| --- | --- |
| 样本数 | 60 |
| `updated_at` 跨度 | **28.3 s**（相邻间隔中位数 0.9 s） |
| 来源 | `vision-aggregate-v1` |
| 导出时间 | 2026-12-11 16:01:53（本地） |

> 说明：导出设计是"最近 60 条 1 Hz 摘要"，但这份数据只覆盖约 28 秒，
> 说明会话中途有重复时间戳/停顿（60 条里有 54 个不同时刻）。
> **一次导出无法覆盖 6 类场景（约 10 分钟）**，见第 4 节。

## 2. 能确认的

| 指标 | 观测 | 判断 |
| --- | --- | --- |
| `presence_ratio` | min 0.729 / 中位 0.868 / max 0.974 | 在场比例持续较高，无长时间丢失 |
| `presence < 0.6` 的样本 | **0 条** | 这份数据里没有离屏/低头段 |
| `mouth_active_ratio` | 0.435–0.576，中位 0.50 | 嘴部活动明显（像在说话） |
| `engagement` | 0.458–0.602 | 随在场/看屏/嘴动变化，量纲正常 |
| `affect_trend` | `falling / stable / unknown` | 三种状态都出现过，未越界 |
| `presence_at` 与 `updated_at` | 末样本两者相等 | 在场时间戳在持续刷新 |

## 3. 不能确认的（如实记录）

### 3.1 `gaze_on_ratio` 全为 0——视线链路不可用

- 本文件：60 条样本 `gaze_on_ratio` 全部 0。
- 对照 2026-12-04 的真机录像（`vision/recordings/real-10min.jsonl`）：
  `|gazeX|` 的 p50/p90/p99 **全是 1.000**，`|gazeX| ≤ 0.35` 占比 **0%**。
- 结论：`eyeGaze()` 当前输出**饱和在 ±1**，不是"用户一直没看屏幕"。
  按验收要求"无虹膜时 gaze=null，不编造"，这属于**不可用数据**，
  不能算"看屏比例 0%"通过或失败——应标**不可测**。
- 已加保护（见第 5 节）：饱和（|gazeX| ≥ 0.98）时输出 `gaze=null`，避免把坏数据当结论。

### 3.2 六类场景只覆盖了 1 类（部分是）

本文件没有：低头/离屏（presence 掉到 ≤10%）、遮挡（quality 变 low）、关镜（presence 归零）。
因此**不能**用它判定场景 4/5/6 通过。

### 3.3 关镜 1.5 s 归零未验证

数据在摄像头仍开启时导出，没有关镜后的样本。

## 4. 要完成验收，还需要什么

每跑完一类场景就点一次「导出 60 秒摘要」，重命名后一起给我：

| 场景 | 期望 | 需要的数据 |
| --- | --- | --- |
| 1 静坐 30 s | 在场 ≥95%、嘴动 ≤5% | `scene-1-rest.json` |
| 2 说话 30 s | 嘴动明显上升（≥50%） | `scene-2-talk.json` |
| 3 转头 5 s | 在场**不下降** | `scene-3-turn.json` |
| 4 低头/离屏 30 s | 在场 ≤10%、`presence_at` 停止刷新 | `scene-4-away.json` |
| 5 遮挡 10 s | quality=low、标签停发 | `scene-5-occlud.json` |
| 6 关镜 | 1.5 s 内在场归零 | `scene-6-close.json` |

文件放到 `members/wangjie/evidence/`，我批量核对并更新
`vision/docs/acceptance.md` 的第 5/6 项。

## 5. 本次据此做的代码调整

1. `signals.js: eyeGaze()`：`|gazeX| ≥ 0.98` 视为饱和/不可信，返回 `null`
   （对应"无虹膜时 gaze=null，不编造"）；
2. 新增 `gazeFromBlendshapes()`：虹膜缺失/饱和时，用 MediaPipe 自带的
   `eyeLookOut/In/Up/Down` 估算 `gazeX/gazeY`，`emotion.js` 自动回退；
3. 新增单测：饱和虹膜 → null；eyeLook 同向/反向的符号正确；无 eyeLook → null；
4. 这份 JSON 是在回退上线**之前**导出的，`gaze_on_ratio=0` 属旧行为。
   重新导出一次即可看到基于 blendshape 的看屏比例。

## 6. 依据与出处

- 数据：本目录 `vision-state-2026-12-11-08-01-53.json`（demo 页导出，脱敏）；
- 对照：`vision/recordings/real-10min.jsonl`（2026-12-04 真机录像，本地，未入库）；
- 口径：`vision/docs/vision-state-12s.md`、`camera-acceptance-2026-12-11.md`；
- 无外部论文依据：本报告只陈述本仓库工具的实际输出。