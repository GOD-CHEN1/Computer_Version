# 逐窗真机指标（59 窗，2026-12-17）

数据：`rec-quality-1644.jsonl`（116.9 s）+ `labels-quality-a.jsonl`（59 个 2 s 窗，单人标注）。
对齐：录屏比摄像头早约 4.1 s，标注时已按偏移换算成 JSONL 时间。
**限制**：单人标注，没有第二人，不能报 κ；`label` 列 59 窗都未填，所以没有八类准确率。
**代理口径（2026-12-19 更正）**：`head_turn_raw_yaw_proxy` 不是运行时 `head_turn` 事件检测器
（个人 yaw 基线/滚动参考/两帧起判/滞回）的准确率，而是按帧上 `head.yaw` 绝对值 >= 2 的静态阈值逐帧多数表决；
`smile_sticky_label_proxy` 沿用最近一次 happiness 标签，也不是运行时 `smile_onset` 事件检测器的准确率。

## 结果

| 字段 | 准确率 | 精确率 | 召回 | F1 | tp/fp/fn/tn |
| --- | --- | --- | --- | --- | --- |
| presence | 1.000 | 1.000 | 1.000 | 1.000 | 59/0/0/0 |
| gaze_on | 0.203 | — | 0.000 | — | 0/0/47/12 |
| head_turn_raw_yaw_proxy | **0.915** | 0.714 | **0.909** | **0.800** | 10/4/1/44 |
| mouth_active | **0.898** | 0.875 | 0.778 | 0.824 | 14/2/4/39 |
| smile_sticky_label_proxy | **0.915** | 0.889 | 0.667 | 0.762 | 8/1/4/46 |
| brow | 0.525 | 0.034 | 1.000 | 0.067 | 1/28/0/30 |

## 怎么读

- **mouth_active 可用**（tp14/fp2/fn4/tn39）；**head_turn_raw_yaw_proxy / smile_sticky_label_proxy 是代理指标**，
  只能说明对应动作维度有区分度（head 召回 0.909、微笑 0.667），不能写成运行时 `head_turn` / `smile_onset` 事件准确率；
- **presence 的 100% 是“平凡正确”**：59 窗标注全是 1，没有反例，不能当能力；
- **gaze 不可用**：系统 47 个“看屏幕”窗全判 0，与 `open-issues/gaze-unusable.md` 一致；
- **brow 误报严重**：28 个假阳性。这个人的 `browInnerUp` 静息中位数约 0.5，固定阈值 0.55 仍会踩线；
  试过“相对个人基线”，但会把持续抬眉的 fixture 也压掉，单测失败，已回退。**需要个体基线 + 更多数据**（§07/郭的个体变化特征）。

## 这组数字能写进材料吗

- 可以写：真机 59 窗、mouth_active 的 P/R/F1、两个**代理**字段的 P/R/F1、brow 的误报问题、gaze 不可用；
- 不可以写：八类情绪准确率（label 未标）、κ（单人）、presence 能力（无反例）、
  把 head_turn_raw_yaw_proxy / smile_sticky_label_proxy 写成运行时事件检测器的准确率。

## 复现

```bash
node vision/tools/evaluate_vision.mjs \
  --recording members/wangjie/recording/2026-12-17/rec-quality-1644.jsonl \
  --labels members/wangjie/recording/2026-12-17/labels-quality-a.jsonl \
  --window 2000 --out eval.json
```

（录制与标注文件在本地 `members/wangjie/recording/2026-12-17/`，未入库，评审不能直接复跑；
入库的 `2026-12-17-eval-quality-a.json` 已同步改名为代理字段并附 `proxies` 说明，数值未变。）
