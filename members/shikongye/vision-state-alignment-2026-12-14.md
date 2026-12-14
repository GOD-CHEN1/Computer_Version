# 对话模块与视觉摘要对齐（2026-12-14）

对话侧确认采用 Issue #41 的关闭口径。王杰在 Issue #41 记录客户端继续生成 1 Hz、12 秒窗口的 `vision_state` 摘要，生产侧实际输出与 WebSocket 发包尚待复核。当前发布范围内，对话侧消费字段为 0，集成端无需新增事件或向 `ctx` 透传。现有 `vision.event` 流程照常对接。未来确有回合体验需求时，先由传输从现有 v2 事件评估是否能得到所需信号。

依据：[团队工作要求 §2.6、§3、§5](https://github.com/XiaoBaner/Computer_Version/blob/main/docs/%E5%9B%A2%E9%98%9F%E5%B7%A5%E4%BD%9C%E8%A6%81%E6%B1%82%E6%9B%B4%E6%96%B0-2026-12-09.md) · [Issue #41 原始六问](https://github.com/XiaoBaner/Computer_Version/issues/41) · [王杰的关闭结论](https://github.com/XiaoBaner/Computer_Version/issues/41#issuecomment-7692671253)

## 六项确认

| 问题 | 对话侧口径 |
| --- | --- |
| 1. 消费字段与增删 | 当前消费 0 项。生产侧继续保留 `engagement`、`affect_trend`、`presence_ratio`、`gaze_on_ratio`、`mouth_active_ratio`、`head_turn_ratio`、`blink_count`、`blink_rate_per_min`、`blink_last_ms`，以及 `confidence`、`source`、`updated_at`、`presence_at`、`motion_at`、`quality`、`frames`。无增删请求。 |
| 2. 趋势三档与均值 | 同意生产侧保留现有三档；对话侧无需 valence 均值。 |
| 3. 频率与窗口 | 接受客户端 1 Hz、12 秒聚合口径。它不参与本期服务端判停时间或话轮计时。 |
| 4. 关闭相机、断流和重连 | 对话侧按缺失信号运行，不采用旧值。已有实时视觉信号继续走当前的失效处理。客户端状态建议明确显示不可用。 |
| 5. 质量门槛 | 生产侧质量口径为 good、low、unavailable。本期无消费门槛。未来启用前由生产、传输、对话负责人用同一份回放确定质量与过期阈值，缺失、低质、过期均整段忽略。现有 `affect_state` 有自己的阈值，不能直接当作 `vision_state` 的约定。 |
| 6. 版本与变更 | 本期在对齐文档和 Issue 留痕，现有 v1 事件保持原契约。有真实新增接收需求后，由陈尧武依组规定义兼容的可选字段或事件，并随兼容性回归一起确认。 |

如果后续启用，`vision_state` 只提供表达节奏或留白的弱佐证。用户自述和明确指令优先。视觉本身不触发结束、打断、危机或风险分流。T6 会话摘要中的情绪走向只从用户发言提取，与客户端 affect_trend 分开。该客户端摘要不进入生成与审核 prompt、事实库、长期记忆或会话摘要，不传原始帧、关键点或控制指令。

现有 vision.event 的 affect_state 与 observations.affect 属于独立接口。后者会把筛选后的数值传给模型。若把本次摘要的限制扩展到旧接口，由负责人确认统一口径后另行调整。

生产侧回放要核对摘要仅留在客户端，同时核对现有 WebSocket 不含这个未注册事件。若误发，当前服务端返回 INVALID_EVENT，前端可显示“事件格式无效”，文字仍能继续。

## 成员交接

| 负责人 | 对话模块接口与验收 |
| --- | --- |
| 王杰（视觉） | 保留本地生产摘要和现有 v2 事件。回放验证有画面、相机关闭、断流、低质。以后确需 `presence` / `engagement` 时，先评估现有帧可聚合性。 |
| 陈尧武（传输与集成） | 对接 `respond(ctx, text, cancelled)`、`ctx.summary`、`delete_summary`、审计字段和档案 API。以文本或聚合后的正式语音话轮驱动生成，校验会话关闭后摘要删除。#41 当前无需排期新增通道。 |
| 王皓（语音） | 对接 `neutral / gentle / practice / check_in` 与语速、停顿。传输按 `SegmentInfo` 聚合，以 `last_voice_t_ms` 为末次有声时刻，保持 `ASR_UNAVAILABLE` 或 `AUDIO_GAP` 的恢复约定与 22050 Hz 输出。与前端共同实测 3 分钟独白只回一次及打断后 300 ms 内停声。 |
| 郭子毅（分类器） | 对齐现有 v2 标签与 family 的兼容口径。未知子类按既有降权策略处理。视觉分类及置信度只作弱线索，不进入事实库。 |
| 陈跃权（前端） | 对接 `reply.text`、`turn.state` 和逐句显示/播报确认。按现有生命周期处理打断、长回复和等待态，只有新的 preparing 可顶替旧播报。技术说明面板使用已签核技术卡映射核对技术名、证据等级及出处。另负责可理解性和伦理交叉复核。 |
| 项目负责人 | 签核正式心理技术和危机文本，组织 30 轮忠实度评审。对话模块提供可追溯的路由和回退记录。 |

对接备注。旧版分工复盘提出用在场时间点控制数字人的 attentive。当前传输仍用近期高置信度嘴部或转头动作。若团队仍要求静坐时保持 attentive，由王杰和陈尧武基于现有 v2 事件另验。[复盘验收说明](../../docs/long-dialogue-division-review-2026-12-09.md#L295)

## 核对记录

本轮核对以团队主线 `e3084fe` 和 Issue #41 的最终评论为准。本页记录对话侧确认。生产者字段以 Issue #41 的公开清单为依据，目前公开分支中无法核对王杰原对齐单和签字表。

- Windows 本机测试。团队主线的对话和集成 628 项、Node 180 项、契约回放 5 例通过。
- [对话侧隔离回归](../../tests/conversation/test_vision_state_alignment.py) 的四个输入变体在主线和 PR #39 v6 组合副本均通过。生成、审核、路由、回复、摘要和记忆与没有该字段时一致。
- 本机 WebSocket 3 项通过，确认未注册事件被拒绝后会话可继续，只有视觉事件时既不会自行开始一轮，也不会取消正在生成的回复。同三项在 PR #39 v6 与主线组合副本通过。
- 组合副本的视觉及相机定向测试 45 项通过，覆盖过期、不可用、迟到帧和重连。测试使用夹具或合成数据，尚未核对王杰的客户端 1 Hz 生产实现和实体摄像头。
