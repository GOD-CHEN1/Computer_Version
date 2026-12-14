# 已知问题：视线（gaze）信号不可用

状态：**OPEN，待校准**　提出：王杰　日期：2026-12-11　优先级：中
影响：验收项「视线看/不看与人工一致 >80%」暂**不可测**；`gaze_on_ratio` 不能作为结论。

## 现象

| 数据 | 结果 |
| --- | --- |
| 2026-12-04 真机录像（4150 帧） | `\|gazeX\|` 的 p50/p90/p99 **全是 1.000**（饱和） |
| 2026-12-11 六场景导出 | `gaze_on_ratio` 全 0；`gaze_x_median = -1`（回退到 blendshape 后仍饱和） |

## 已做的处理（不编造）

1. `eyeGaze()` 与 `gazeFromBlendshapes()`：`\|gazeX\| ≥ 0.98` 视为饱和 → 返回 `null`；
2. `emotion.js`：无 `gaze` 时输出 `gaze=null`，`gaze_source=null`；
3. 聚合摘要：无视线样本时 `gaze_on_ratio = 0`，并在文档/证据里标注"不可用"；
4. 验收表把该项标为**不可测**，不写"0% 通过/失败"。

## 可能的根因

- MediaPipe FaceLandmarker 的虹膜点（468–477）在不 refine 时可能为 0/异常；
- `eyeLook*` blendshape 的左右语义与我们的合成公式可能不一致（实测常驻同向饱和）。

## 下一步（谁做）

1. 用真机录一段"看屏幕 / 看左边 / 看右边 / 闭眼"的对照素材（10 次 × 2 s）；
2. 同时导出 `gazeX`（虹膜）与 `eyeLook*` 原始值，判断哪一路可用；
3. 若虹膜可用：修 `pick`/归一化；若只有 eyeLook 可信：按对照数据重新标定符号与阈值；
4. 验收标准：与人工标注一致率 >80%，且静息时 `gaze_on_ratio` 不低于 80%。

## 依据与出处

- 数据：`members/wangjie/evidence/scene-*.json`、`vision/recordings/real-10min.jsonl`（本地）；
- 代码：`vision/runtime/signals.js`、`emotion.js`、`aggregate.js`；
- 无外部论文依据：仅本仓库工具输出。
