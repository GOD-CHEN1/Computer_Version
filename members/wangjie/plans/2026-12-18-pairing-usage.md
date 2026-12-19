# 配对四列怎么用（给陈尧武/王皓）

工具：`vision/tools/pairing_metrics.mjs`（本地，不依赖数据文件入库）。

## 输入

一行一个决策，JSONL：

```json
{"turn_id":"c1","type":"continuation","reference_ms":10000,"decision_ms":9700}
{"turn_id":"h1","type":"handoff","reference_ms":20000,"decision_ms":null}
```

| 字段 | 含义 |
| --- | --- |
| `type` | `continuation`（续说段）或 `handoff`（交棒段） |
| `reference_ms` | 该段“应该开口”的参考时刻；续说=停顿结束，交棒=对方说完 |
| `decision_ms` | 系统实际决策/开口时刻；`null` = 未接 |

## 输出

```bash
node vision/tools/pairing_metrics.mjs --input turns.jsonl --window 300
```

- 四列互斥：`early / onTime / late / miss`；
- **抢话率** = `early / continuation`（只用续说段作分母）；
- **未接率** = `handoff` 里的 `miss / handoff`（只用交棒段作分母）；
- 另外给出按 type 的交叉计数，方便看是哪类段出错。

## 记录要求

- 同一段只记一条；`decision_ms` 用与视觉事件同一时钟（页面 `performance.now()` 或录音起点）；
- 没有决策就写 `null`，不要补 0；
- 24 段 = 6 人 ×（2 续说 + 2 交棒）；每人 4 条；
- 三条件（关视觉/正常/低质撤回）各一份文件，文件名带条件。

## 边界

- 这个工具只算“决策相对参考时刻”的分布，不评价回应内容；
- 内容是否越界由施孔烨看；系统未触发时记 `miss`，不要算成“按时”。
