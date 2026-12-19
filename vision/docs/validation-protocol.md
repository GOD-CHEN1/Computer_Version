# 视觉判断正确性怎么验收（方法）

> 结论先说：**单元测试通过 ≠ 判断正确**。要确认“判断正确”，必须有**独立真值**（人工标注）
> 和**事先约定的指标/门槛**，并在**未参与调参的数据**上评估。

## 1. 先定义“判断”是什么

| 判断 | 真值怎么来 | 评估单位 |
| --- | --- | --- |
| 在场 / 离屏 | 人工看录像标“画面里有没有人” | 1 s 窗 |
| 质量 good/low/unavailable | 人工标“能否用于判断”（暗、遮挡、侧脸） | 1 s 窗 |
| 视线在屏 / 离屏 | 人工标“是否看屏幕” | 1 s 窗 |
| 转头事件 | 人工标起止时间 | 事件区间 |
| 嘴动事件 | 人工标起止时间 | 事件区间 |
| 眨眼次数 | 人工数 10 s 内眨眼次数 | 10 s 窗 |
| 表情标签（8 类） | **两名标注者独立标**，分歧仲裁 | 2 s 窗 |

弱表情（微笑 AU 0.2–0.5）建议只评“是否非中性 / 是否检出微笑事件”，
不要评具体七类——现有规则分类器没有足够证据区分。

## 2. 标注流程（避免自证）

1. 每人录 **≥10 分钟**、包含静坐/说话/转头/低头/遮挡/关镜/弱表情的自然片段；
2. 两名标注者**独立**标注，不看系统输出；
3. 计算标注者一致性（Cohen's κ；连续量用 ICC），κ < 0.6 的片段先仲裁或丢弃；
4. 标注文件按 `t_start_ms, t_end_ms, 字段…` 存 JSONL，和录像一起**经同意后**入库
   （只存 AU 值与标签，不存画面）。

## 3. 指标与门槛（建议，需团队确认）

| 指标 | 建议门槛 | 说明 |
| --- | --- | --- |
| 在场 accuracy | ≥ 95% | 平衡准确率也报 |
| 视线 agreement | ≥ 80% | 只在有视线数据的窗口计 |
| 转头 / 嘴动 事件 F1 | ≥ 0.8 | 事件级匹配（±500 ms） |
| 微笑事件召回 | ≥ 0.6（明显微笑）/ ≥ 0.3（弱微笑） | 分开报，别混 |
| 误报 | ≤ 1 次/分钟 | 无动作时误触发 |
| 表情 macro-F1 | 先测基线，再定 | 数据不足不要承诺 8 类 |
| 延迟 P95 | ≤ 300 ms | 已有回放台覆盖 |

同时报告**置信区间**（Wilson / bootstrap），样本量建议 ≥ 300 个 2 s 窗。

## 4. 怎么跑（工具已就绪）

```bash
# 1) 回放 + 事件/指标（已有）
node vision/tools/replay_vision.mjs --input <recording.jsonl>

# 2) 预测 vs 人工标注（本次新增）
node vision/tools/evaluate_vision.mjs \
  --recording <recording.jsonl> \
  --labels <labels.jsonl> \
  --window 2000 --out metrics.json
```

复现 §5 表格的命令（fixture 自带标注，窗口 1000 ms）：

```bash
node vision/tools/evaluate_vision.mjs \
  --recording vision/tests/fixtures/replay-demo.jsonl \
  --labels vision/tests/fixtures/replay-demo-labels.jsonl \
  --window 1000
```

输出：每个字段的 accuracy / precision / recall / F1、标签混淆矩阵、参与评分的窗口数，
以及 `proxies` 口径声明。没有传感器数据的窗口会被跳过（不把“没数据”算成“否”）。

## 5. 合成 fixture 能证明什么、不能证明什么

- 能证明：**工具链与指标计算正确**、回放可复现、事件能触发；
- 不能证明：真人的判断准确率。`replay-demo` 的“真值”来自生成脚本，
  用它可以自测工具，但**不能写进验收结论**。

当前在 `replay-demo`（`replay-demo-labels.jsonl`，`--window 1000`，9 个参与评分的窗口）上的
自测结果（仅演示工具；数字由上面命令复算，`vision/tests/evaluate-vision.test.mjs` 锁住关键计数）：

| 字段 | accuracy | precision | recall | 说明 |
| --- | --- | --- | --- | --- |
| presence | 1.00 | 1.00 | 1.00 | tp=9，全程有人脸 |
| brow（brow_flash 事件） | 0.89 | — | 0.00 | fn=1、tn=8：抬眉窗口未命中，工具如实暴露差异 |
| smile_sticky_label_proxy（sticky-label 代理） | 0.89 | 0.50 | 1.00 | tp=1、fp=1、tn=7：有 1 窗中性被判成 happiness；不是 `smile_onset` 事件准确率 |
| head_turn_raw_yaw_proxy（raw-yaw 代理） | 0.00 | — | 0.00 | 仅 1 窗（yaw=0.8 低于代理阈值 2，fn=1）；不是运行时 `head_turn` 事件准确率 |
| gaze_on | 1.00 | — | — | 仅 1 窗有传感器数据（tn=1），其余窗跳过 |
| mouth_active | 1.00 | — | — | tn=9，fixture 全程无说话 |
| 标签整体 | 0.78 | — | — | 9 个窗口 7 个一致（confusion 见输出） |

> 两句提醒：
> 1. `head_turn_raw_yaw_proxy` / `smile_sticky_label_proxy` 是离线代理口径（静态 raw-yaw 阈值、
>    沿用最近标签），**不是**运行时 `head_turn` / `smile_onset` 事件检测器的准确率；
>    运行时事件需用 `replay_vision.mjs`（事件回放）或真人标注评估。对照测试见
>    `vision/tests/evaluate-vision.test.mjs`（原始 yaw≈3° 稳定保持时运行时事件=0，而 raw-yaw 代理=1）。
> 2. 表格如实保留不一致项（brow / head_turn / smile 代理），不用单元测试掩盖。

## 6. 验收结论怎么写

- ✅ 可以写：“在 X 名受试者、Y 分钟、Z 个标注窗口上，presence accuracy = …（95% CI …），
  视线 agreement = …，事件 F1 = …”；
- ❌ 不能写：“单元测试通过，所以判断正确”；
- ❌ 不能写：“合成 fixture 上 100%，所以真人可用”。

## 7. 依据与出处

- 工具：`vision/tools/replay_vision.mjs`、`vision/tools/evaluate_vision.mjs`；
- 指标定义：`vision/runtime/metrics.js`；
- 无外部论文依据；门槛为建议值，需团队确认。
