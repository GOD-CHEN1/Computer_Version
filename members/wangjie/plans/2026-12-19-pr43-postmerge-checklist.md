# PR43 合并后验收清单（王杰）

对应郭子毅 `members/guoziyi/logs/pr43-session-checklist.csv`（`75eba4e`）。
原则：实际执行才填“通过”；未执行写“未测”，不补造。记录提交号、设备、浏览器、匿名片段号。

## 0. 前置

| 项 | 状态 | 证据 |
| --- | --- | --- |
| #43 合入 main | 待验证 | PR #43 |
| `integration/pr43-session` rebase 到新 main | 待验证 | 提交号：____ |
| 冲突解决（index/build_worker/emotion/worker body） | 待验证 | 6 文件，生成物重建 |
| `build_worker --check` | 待验证 | 输出：____ |

## 1. 默认关闭

| 项 | 操作 | 预期 | 状态 |
| --- | --- | --- | --- |
| 缺省 | 不传 `emotionTemporal` | 与旧版标签/事件/节流一致 | 待验证 |
| false | 显式 `emotionTemporal:false` | 与缺省一致 | 待验证 |
| 旧版 | 旧版基线同片 | 标签/事件一致 | 待验证 |

## 2. 丢脸

协同动作中途遮挡/丢脸 → 恢复：旧候选清空，恢复后重新计时；`temporal_events` 不跨段。

## 3. 低质量

动作中途降质（low）→ 恢复：不沿用前一段增强和 `lag_ms`；`temporal.happiness.boost` 归零。

## 4. 讲话

比较朗读、边说边笑、停止讲话：

- 同一帧 `speaking` 在主线程与 Worker 一致；
- `jaw` 只应用一次 `speechPolicy`（默认 off）；
- 讲话结束后不沿用旧候选；
- 时序层暂停除 surprise 外的增强。

## 5. 双路径

主线程与 Worker 回放同帧同配置，比较 `labels`、`events`、`t_ms`，记录**首个差异帧**。

## 6. 协议

分别导出 v1/v2：

- 无 `temporal` / `temporal_events`；
- 普通 `events` 不含时序事件；
- `area` / `overlap_ms` 只在本地调试，不进契约。

## 7. 构建

rebase 后重建 Worker：

```bash
node vision/tools/build_worker.mjs
node vision/tools/build_worker.mjs --check
```

唯一 `WORKER_VERSION`，`temporal.js` 在 `emotion.js` 之前；LF/CRLF 归一。

## 8. 回归

```bash
node --test vision/tests/*.test.mjs
python -m pytest vision/tests -q
python tools/replay_contract.py
node vision/tools/replay_conditions.mjs --input vision/tests/fixtures/replay-demo.jsonl
```

保留输出，失败/跳过单独记录；真机 59 窗指标（head/mouth/smile）不得回退。

## 9. 真机

- 设备/浏览器：____
- 匿名片段号：____
- 摄像头：正脸/侧头/低头/遮挡/离开/低光；
- 关闭视觉 / 正常 / 低质撤回三条件。

> 真机与干净启动需要真人/本机网络；未执行记“未测”。
