# 六类场景真机导出分析（2026-12-11 第 2 轮）

数据：`scene-1-rest.json` … `scene-6-close.json`（同目录），来自 demo 页「导出 60 秒摘要」。
只含 1 Hz 聚合摘要，**不含画面、关键点、52 维原值**。

## 1. 逐场景结果

| # | 场景 | 样本/跨度 | 在场（60s min/中位） | 2s 末值 | 嘴动中位 | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 静坐 | 60 / 30.3 s | 95% / 100% | 100% | 0% | ✅ 符合（在场高、嘴动 0） |
| 2 | 说话 | 58 / 29.4 s | 95% / 100% | 100% | **81%** | ✅ 符合（嘴动显著上升） |
| 3 | 转头 | 24 / 12.6 s | 20% / 54% | 13% | 15% | ⚠️ **在场掉到 0**，与"转头不清空在场"冲突 |
| 4 | 低头/离屏 | 36 / 33.4 s | **0%** / 0% | 61%（已回画面） | 0% | ✅ 离屏期间在场归 0；但导出时人已回来 |
| 5 | 遮挡 | 48 / 28.4 s | 56% / 90% | 100% | 37% | ⚠️ 旧导出无质量分布，无法判定 quality=low |
| 6 | 关镜 | **8 / 3.1 s** | 95% / 100% | 100% | 0% | ❌ **无法验证归零**（关镜后不再产生样本，导出只有关镜前 3 s） |

所有场景的共同问题：**`gaze_on_ratio` 全为 0**（这批数据由旧 worker 导出，虹膜饱和问题尚未修复）。

## 2. 由此修的两个设计问题

### 2.1 presence 语义（场景 3 的根因）

旧实现：`presence = 有人脸 且 quality === "good"`。
转头超过 `turnedYaw`（8）会被判 `low` → 在场直接归 0。
这与验收要求"**head_turn 不清空在场**"直接冲突（场景 3 数据：在场 20%、2s 窗 0%）。

新实现：`presence = 有人脸 且 quality !== "unavailable"`：
- 转头/暗光（low）仍算在场 → 场景 3 应恢复；
- 关镜/无脸（unavailable）才算不在场 → 场景 4 仍然归 0；
- 数据可用性由新增的 `quality.{good,low,unavailable}_ratio` 单独体现，不再混进在场。

### 2.2 视线饱和（全部场景 gaze=0 的根因）

- 旧 `eyeGaze()` 在虹膜不可靠时输出饱和值 ±1（12-04 录像 100% 帧）；
- 已加：`|gazeX| ≥ 0.98 → null`；新增 `gazeFromBlendshapes()`（eyeLookOut/In/Up/Down）回退；
- 摘要新增 `gaze_source`（`iris` / `blendshape` / null），面板也会显示。

## 3. 还需要补测什么

这批数据由**旧构建**导出，以下三项必须在 `Ctrl+Shift+R` 后重跑：

| # | 场景 | 复测目的 |
| --- | --- | --- |
| 3 | 转头 | 新 presence 语义下在场是否**不下降** |
| 5 | 遮挡 | `quality.low_ratio / unavailable_ratio` 是否合理、标签是否停发 |
| 6 | 关镜 | **导出要在关镜后等 2 秒再点**，才能看到在场归零；或改用 `scene-6-close` 里 presence 归零的证据 |
| 1/2/4 | 其余 | 可选：确认 `gaze_source` 不再是 null、看屏比例合理 |

## 4. 统计口径说明

- 「在场」看 `presence_ratio`（60 s 窗口）与 `windows.short.presence_ratio`（2 s 窗口）；
- 「嘴动」看 `mouth_active_ratio`；
- 「质量」看新增的 `quality.*_ratio`；
- 「视线」看 `gaze_on_ratio` + `gaze_source`；
- 关镜归零看：关镜后样本的 `presence_ratio → 0` 且 `presence_at` 不再前进。

## 5. 依据与出处

- 数据：本目录 6 个 JSON（demo 导出，脱敏）；
- 代码：`vision/runtime/aggregate.js`、`signals.js`、`emotion.js`、`index.js`；
- 口径：`vision/docs/vision-state-12s.md`、`camera-acceptance-2026-12-11.md`；
- 无外部论文依据：本文只陈述本仓库工具的实际输出。

---

## 6. 第 2 轮复测（2026-12-11 16:26，新版构建）

| # | 场景 | 数据 | 结论 |
| --- | --- | --- | --- |
| 3 | 转头 | 在场 min 23% / 中位 82%；质量 good 52% / low 22% / **不可用 18%** | ⚠️ 在场下降来自"人脸离开画面"（unavailable 18%），不是转头被惩罚；需中等幅度转头复测 |
| 5 | 遮挡 | 在场 min 24%；presence_at 落后 **13.4 s**；不可用 36% | ✅ 降级与"停止刷新"成立 |
| 6 | 关镜 | 14 样本 / 6.3 s，导出时在场仍 100% | ❌ 采集随关镜停止，导出看不到归零；已改为关镜后补 2 个无脸样本，需重导 |

视线：gaze_source = blendshape（回退生效），但 gaze_on_ratio 仍为 0，
新增 gaze_x_median 用于校准 on_screen 阈值（下一轮读取）。

**结论**：场景 1/2/5 通过；场景 3 需中等幅度复测；场景 6 需用新构建重导。
---

## 7. 第 3 轮复测（2026-12-11 16:32，含 presence TTL 与 gaze 饱和保护）

| # | 场景 | 数据 | 结论 |
| --- | --- | --- | --- |
| 1 | 静坐 | 在场 95–100%、嘴动 0%、质量 good 100% | ✅ 通过 |
| 3 | 中等转头 | 在场 min **65%** / 中位 100%；质量 low 20%、**不可用 0%** | ✅ 通过（转头不再清空在场；短暂下降来自 low 质量） |
| 6 | 关镜 | `presence_at` 落后 **1.6 s**（已停止刷新）；旧摘要仍显示在场 98–100% | ⚠️ 需用新构建重导：TTL（>1.5 s 未刷新 → presence=0）已实现，导出即可看到 0 |

视线：`gaze_x_median = -1`（blendshape 也饱和），已加保护：`|gazeX| ≥ 0.98 → null`。
因此本项**仍不可测**，不能声称“看屏比例 0%”；验收表标“不可用/待校准”。

### 代码变更（本轮）

- `aggregate.summary()` 增加 presence TTL（`presenceTtlMs=1500`）：
  `presence_stale=true` 时 `presence_ratio=0`；
- `gazeFromBlendshapes()` 与 `eyeGaze()` 一致：饱和值返回 `null`；
- 新增测试：TTL 归零、blendshape 饱和归 `null`。

### 7.1 关镜最终证据（2026-12-11 16:39）

最后一次导出（`scene-6-close.json`，10 样本 / 5.6 s）：

- 在场序列：[100, 100, 100, 100, 95, 100, 97, 100, 98, 0]
- `presence_stale`：[False, False, False, False, False, False, False, False, False, True]
- 末样本 `presence_at=5880.1` / `updated_at=7513.4`
  → 差 **1.63 s**（>1.5 s）
- 结论：**关镜后 presence 归零成立** ✅

## 8. 六场景总表（最终）

| # | 场景 | 结论 | 依据 |
| --- | --- | --- | --- |
| 1 | 静坐 | ✅ | 在场 95–100%、嘴动 0%、good 100% |
| 2 | 说话 | ✅ | 嘴动 81% |
| 3 | 中等转头 | ✅ | 在场 min 65%、不可用 0%（转头不清空在场） |
| 4 | 低头/离屏 | ✅ | 离屏期间在场 0% |
| 5 | 遮挡 | ✅ | 不可用 36%、`presence_at` 停更 13.4 s |
| 6 | 关镜 | ✅ | 末样本在场 0、`presence_stale=true`、差 1.63 s |
| — | 视线看屏 | ⚠️ 不可测 | 虹膜与 eyeLook 均饱和（±1），已标 null，见 open-issues |

**口径说明**：以上均为"本机真实操作 + demo 导出摘要"的证据，不含原始帧；
`gaze_on_ratio` 不计入通过项。
