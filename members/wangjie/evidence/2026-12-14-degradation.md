# 断网 / 无摄像头降级验证（2026-12-14）

对应验收项：**「断网/无摄像头时降级不影响对话」**。
结论分两层：**服务端已自动化覆盖；浏览器端仍需一条人工记录**。

## 1. 服务端（可复现）

```bash
.venv\Scripts\python.exe -m pytest tests/integration/test_app.py -q
# 21 passed in 12.51s

.venv\Scripts\python.exe -m pytest tests/integration/test_app.py -q \
  -k "local_text_reply_without_camera_or_provider or chat_memory_and_vision"
# 3 passed, 18 deselected
```

| 用例 | 覆盖什么 | 结果 |
| --- | --- | --- |
| `test_local_text_reply_without_camera_or_provider[no_credentials]` | 没有摄像头、也没有模型凭据 → 文字回合仍能返回回复 | ✅ |
| `test_local_text_reply_without_camera_or_provider[network_unreachable]` | 提供方网络不可达（`URLError`）→ 文字回复仍返回，reason 记为 `provider_failure` | ✅ |
| `test_chat_memory_and_vision` | 会话中途发 `vision.event=unavailable` → 后续文字回合正常，`turn.state` 不带视觉表情 | ✅ |
| `test_affect_websocket_supersession_expiry_and_reconnect` | 摄像头断开后 `camera_quality=unavailable`，回合照常完成；重连后状态一致 | ✅ |

关键断言（节选）：

- 无摄像头时：`assert receive(ws, sid, "reply.text")["text"]` 非空；
- 视觉不可用后：`assert "expression" not in receive(ws, sid, "turn.state")`；
- 断线重连：`turn.state.reason == "reconnected"`，回复仍正常。

## 2. 浏览器端（部分）

代码里已有降级路径（`web/avatar-preview/devices.mjs`）：

- `canObserve = bootstrap.features.vision && startVision && navigator.mediaDevices`，
  不具备条件时直接显示“摄像头不可用”，**不阻塞文字输入**；
- `cameraFailure()` / `cameraUnavailable()` 只在视觉通道发 `unavailable`，
  不触碰对话连接；
- 关摄像头后 `stopVision` 会发一次 `unavailable`，服务端据此清空视觉。

但**还没有一条“浏览器里关摄像头/断网后继续文字对话”的人工记录**，
所以这一层只能标“代码路径存在、待人工复核”。

## 3. 建议的人工复核（约 2 分钟）

1. 启动主应用，打开对话页；
2. 不授予摄像头权限（或先开再关），发送一句文字；
3. 期望：能收到回复，`turn.state` 不带表情，页面不卡死；
4. 断网（禁用网络）后再发一句：期望走本地/降级回复或明确提示，不白屏。

## 4. 结论

| 层 | 状态 |
| --- | --- |
| 服务端降级 | ✅ 自动化通过（21 项集成测试） |
| 浏览器端降级 | ⚠️ 代码路径存在，缺人工记录 |

因此整项**暂不能标“完全通过”**；若验收口径接受“服务端自动化 + 前端代码路径”，可以勾选并注明“浏览器待人工复核”。

## 5. 依据与出处

- 测试：`tests/integration/test_app.py`；
- 前端：`web/avatar-preview/devices.mjs`；
- 无外部依据。
