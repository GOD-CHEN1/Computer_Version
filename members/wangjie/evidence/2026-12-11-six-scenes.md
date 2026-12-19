# 六类场景真机导出分析（2026-12-11，按入库 JSON 复算）

数据：`scene-1-rest.json` … `scene-6-close.json`（同目录），来自 demo 页「导出 60 秒摘要」，
只含 1 Hz 聚合摘要，**不含画面、关键点、52 维原值**。

> 2026-12-19 复核更正：旧版本文引用的中间轮次数值（如“60 样本 / 30.3 s”）与当前入库 JSON 不一致，
> 已全部按提交的 6 份 JSON 重算；本文所有数字可用下面命令复算。
>
> ```bash
> node vision/tools/scene_summary.mjs --dir members/wangjie/evidence --md
> ```
>
> 口径：`presence_ratio` / `mouth_active_ratio` 为样本的 60 s 窗口比，`windows.short.*` 为 2 s 窗口比；
> 表中列出跨样本 **min / median(中位) / max**；`quality.*_ratio` 为样本内质量分布；
> `stale_age_s = (updated_at − presence_at) / 1000`（`presence_at` 停更多久）。
> 老构建（08:16/08:18 UTC 导出）没有 `quality` 字段，表中写“未导出”，不补 0。

## 1. 导出批次与构建线索（多轮数据，不混算）

| 文件 | exported_at (UTC) | 构建线索 |
| --- | --- | --- |
| `scene-1-rest.json` | 2026-12-11T08:32:31.444Z | 新构建：含 `quality` 分布与 `gaze_x_median` |
| `scene-2-talk.json` | 2026-12-11T08:16:56.197Z | 旧构建：无 `quality` 分布字段 |
| `scene-3-turn.json` | 2026-12-11T08:33:04.759Z | 新构建：含 `quality` 分布与 `gaze_x_median` |
| `scene-4-away.json` | 2026-12-11T08:18:22.332Z | 旧构建：无 `quality` 分布字段 |
| `scene-5-occlud.json` | 2026-12-11T08:26:55.322Z | 新构建：含 `quality` 分布与 `gaze_x_median` |
| `scene-6-close.json` | 2026-12-11T08:39:12.374Z | 新构建：含 `presence_stale` |

## 2. 数值摘要（与 JSON 逐项一致）

| 场景文件 | 样本/跨度 | 在场 60s min/中位/max | 在场 2s min/中位/max | 嘴动 60s 中位 | 质量 good/low/unavail 中位 | 末样本 60s/2s · stale |
| --- | --- | --- | --- | --- | --- | --- |
| rest | 33 / 16.561 s | 0.950 / 1.000 / 1.000 | 0.947 / 1.000 / 1.000 | 0.000 | 1.000 / 0.000 / 0.000 | 0.995 / 0.958 · false (0.044 s) |
| talk | 58 / 29.423 s | 0.952 / 1.000 / 1.000 | 0.950 / 1.000 / 1.000 | 0.811 | 未导出 | 1.000 / 1.000 · false (0 s) |
| turn | 30 / 15.908 s | 0.649 / 1.000 / 1.000 | 0.348 / 1.000 / 1.000 | 0.202 | 0.684 / 0.202 / 0.000 | 0.985 / 0.667 · false (1.717 s) |
| away | 36 / 33.406 s | 0.000 / 0.000 / 0.929 | 0.000 / 0.000 / 1.000 | 0.000 | 未导出 | 0.037 / 0.609 · false (0 s) |
| occlud | 39 / 30.366 s | 0.239 / 0.635 / 1.000 | 0.000 / 0.217 / 1.000 | 0.162 | 0.635 / 0.000 / 0.365 | 0.239 / 0.000 · false (13.362 s) |
| close | 10 / 5.645 s | 0.000 / 1.000 / 1.000 | 0.714 / 1.000 / 1.000 | 0.000 | 1.000 / 0.000 / 0.000 | 0.000 / 0.714 · true (1.633 s) |

各质量分量的 max（同样来自 JSON）：rest good max 1.000 / unavailable max 0.050；turn good min 0.527 / low max 0.359 / unavailable max 0.351；occlud unavailable max 0.761 / low 全 0；close unavailable max 0.050。

## 3. 按 camera-acceptance 判定标准逐场景复核

判定标准来自 `vision/docs/camera-acceptance-2026-12-11.md §1/§3`（以 2 s 窗口为主）。

| # | 场景 | 数据事实 | 结论 |
| --- | --- | --- | --- |
| 1 | 静坐 | 在场 60s min 0.950 / 2s min **0.947**；嘴动 0；good 中位 1.000、unavailable max 0.050 | ⚠️ **边界**：60s 达标（≥95%），2s 有单个样本 0.947 略低于 95%（低 0.003，来自 5% unavailable）；嘴动 0 达标；看屏不可用未计 |
| 2 | 说话 | 嘴动 60s 中位 **0.811**（min 0 / max 1，含停顿）、2s 中位 0.826；在场 ≥0.950；quality 未导出（旧构建） | ✅ 嘴动显著上升（中位 ≥50%）且在场 ≥95%；质量分布因旧构建未导出 |
| 3 | 中等转头 | 在场 60s min **0.649** / 中位 1.000；2s min **0.348**；quality low max 0.359、**unavailable max 0.351**（good 中位 0.684） | ❌ **未达「在场不下降」**（部分通过）：low 质量不再扣在场，但 unavailable 最高 0.351 时 presence = 1 − unavailable ≈ 0.649（2s 最低 0.348），是最低点来源；说明该次转头幅度导致人脸部分离画/无脸，不是 low 惩罚。需按“中等幅度转头”重测才能判通过 |
| 4 | 低头/离屏 | 36 样本中前 32 个 presence_60=0、presence_at=null、short=0；后 4 个样本回到画面（max 0.929、末 2s 0.609） | ✅ 离屏期间在场 0 且 `presence_at` 不刷新（满足 ≤10% 与停更）；旧构建无 quality 分布 |
| 5 | 遮挡半张脸 | unavailable 中位 **0.365** / max 0.761；low 全 0；presence 60s min 0.239 / 中位 0.635；`stale_age_s` **13.362 s**（presence_at 停更）；末 2s presence=0 | ⚠️ **部分通过**：出现 unavailable（非 low）且 presence_at 停更 13.362 s；但“标签停发/恢复后事件不残留”不在摘要 JSON 中，本文件不能证明，需事件日志或录像复核 |
| 6 | 关镜 | 10 样本 / 5.645 s；末样本 presence_60=0、`presence_stale=true`、`stale_age_s` **1.633 s**；末 2s presence=0.714 | ⚠️ **边界**：presence TTL 已触发、末样本归零；但观测到归零距 `presence_at` 1.633 s > 1.5 s，1 Hz 摘要粒度下**不能证明严格“1.5 s 内归零”**，只能说明 stale 机制生效 |

**所有场景共同问题**：`gaze_on_ratio` 全为 0（min=max=0），`gaze_source` 仅为 `blendshape` 或 null，
`gaze_x_median = -1`（饱和保护为 null 之前）→ 视线代理不可用，不能写“看屏比例 0%”，
见 `vision/docs/open-issues/gaze-unusable.md`。

## 4. 结论与边界

- 可以写：静坐/说话/离屏的摘要指标、遮挡时 unavailable 与 presence_at 停更、关镜 stale TTL 触发、
  场景 3 的下降来源（unavailable 而非 low）；
- 不可以写：场景 3 “转头在场不下降 ✅”、场景 6 “1.5 s 内归零已证明”、视线看屏比例、多人/低光泛化
  （单人单设备、混合构建、1 Hz 摘要）；
- 不可把不同导出批次混为同一构建/同一轮次的连续实验。

## 5. 依据与出处

- 数据：本目录 6 个 JSON（demo 导出，脱敏）；
- 复算：`vision/tools/scene_summary.mjs`（公式写在该文件头部注释）；
- 代码：`vision/runtime/aggregate.js`、`signals.js`、`emotion.js`、`index.js`；
- 口径：`vision/docs/vision-state-12s.md`、`camera-acceptance-2026-12-11.md`；
- 无外部论文依据：本文只陈述本仓库工具的实际输出。
