# 真机录制分析 A（2026-12-17）

数据：`rec-a-1217.jsonl`（本地，未提交）、`summary-a-1217.json`（本地）。
只含 52 维动作值与轻量 gaze/head/quality，不含画面。

## 1. 录制概况

| 项 | 值 |
| --- | --- |
| 帧数 | 2356（含 1 条 stop） |
| 时长 | **209.7 s（约 3.5 分钟）** |
| 帧率 | 11.23 FPS |
| 质量 | good 2355 / 其余 1，无 low/unavailable |
| 摘要（60 条） | presence 中位 1.00、mouth 0.89、gaze 0、head_turn 0、blink 0 |

判断：这段基本是**连续说话/朗读**，没有开头静息段，也没有结尾关镜段。

## 2. 回放结果（不含人工标注）

```bash
node vision/tools/replay_vision.mjs --input members/wangjie/recording/2026-12-17/rec-a-1217.jsonl
```

| 指标 | 结果 |
| --- | --- |
| 事件 | `mouth_motion` 起 427、`brow_flash` 起 **62**、`gaze_aversion` 起 51、`smile_onset` 起 3、`head_turn` 起 2、`blink` 起 1 |
| 开始延迟 P95 | 270.5 ms（n=122） |
| 结束延迟 P95 | 0 ms（n=127） |
| 标签翻转 | 平均 0.04 次/2s；**最差滚动 2s = 2 次** |
| 归零 | **未通过**（没有静息段，强度回不到地板） |
| 两次回放一致 | ✅ |

结论：**FAIL**（flips、zero 两项未过）。

## 3. 暴露的问题

1. **录制不完整**：缺“开头静息 / 结尾关镜”，归零无法判定；
2. **brow_flash 62 次**：3.5 分钟朗读段出现 62 次抬眉事件，明显偏高，需要人工标注确认是误报还是真实抬眉（这是 §04/§07 要查的）；
3. **gaze 代理仍为 0**：摘要里 `gaze_on_ratio=0`、`gaze_source=blendshape`，与 `open-issues/gaze-unusable.md` 一致，暂不可用；
4. 最差滚动 2s 翻转 2 次：超过 ≤1 的门槛，需要定位是朗读内容导致还是分类抖动。

## 4. 下一步（按顺序）

1. 按台词卡**重录完整 10 分钟**：静息 60 s → 朗读 → 静默微笑 → 边讲边笑 → 侧脸/遮挡/换光 → 低头看稿 → 回视 → 转头 → 关镜；
2. 录完先「导出 JSONL」，再「导出 60 秒摘要」，命名 `rec-a-1217-full.jsonl`；
3. 对同一段做双人标注（2 s 窗），重点标 `brow`、`smile`、`gaze_on`，用来判定 62 次 brow_flash 的真假；
4. 我拿到标注后跑 `evaluate_vision`，按人/条件出召回、误报、覆盖率。

## 5. 隐私

- 原始 JSONL 与摘要只在本机 `members/wangjie/recording/2026-12-17/`，**未提交**；
- 等待受试者对“脱敏数值入库”的勾选结果再决定是否提交。

## 6. 修复后复跑（同段录像）

| 指标 | 修复前 | 修复后 |
| --- | --- | --- |
| brow_flash start | 62 | **26** |
| gaze_aversion start | 51 | **0**（视线代理不可用时禁用） |
| 开始延迟 P95 | 270.5 ms | **180.3 ms** |
| mouth_motion start | 427 | 427（说话段本身密集，待人工标注确认） |

修复内容：brow_flash 阈值 0.34→0.45 + 冷却 800 ms；gaze_aversion 仅接受 iris 来源；
所有事件类型加最小冷却。Worker 已重建（worker.version.js 自动换版本）。

## 7. 静息 36 s 复测（rec-still-1609）

| 指标 | 修复前 | 修复后 |
| --- | --- | --- |
| mouth_motion start | 58 | **0** |
| brow_flash | 1 | 1 |
| 其它事件 | — | 无 |

根因：mouthActivity 把 pucker/stretch/upper/lower 等**静息也有 0.1–0.6 噪声**的唇形通道相加；
36 s 静息能到 0.625。改为“只认 jawOpen + mouthFunnel”，静息回落到 p99 0.131 以下。
说话段 mouth 事件从 427 → 156（仍随说话发生，属预期）。

model_result 每秒 +1 是服务端 1.5 s 有效期的**心跳**，不是误报。
