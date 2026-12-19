# Windows 本地运行记录：vision_state 对话隔离

## 环境

| 项目 | 实测 |
| --- | --- |
| 成员与执行范围 | 施孔烨模块。Codex 执行隔离部署及合成交互 |
| 日期 | 2026-12-14（北京时间） |
| 操作系统 | Windows 11 家庭版中文版，构建 26300 |
| CPU / 内存 | Intel Core i7-10875H，15.9 GiB |
| Python / Node | Python 3.11.11，Node 20.20.2 |
| 浏览器 / 设备 | 使用 HTTP/WebSocket 客户端。浏览器界面、实体摄像头及麦克风未测 |
| 分支 | `docs/shikongye-vision-state-alignment` |
| 测试来源 | 团队 main `e3084fe1657875850cac4ed3d2beabd92b46a90c` 加两份成员文档与回归测试。送测源码树为 `9e59b8408b7db90a7140ca778dfb2ec67f3a8d12`，测试后补记本日志 |

## 干净安装与启动

从送测源码树导出 ZIP，解压到独立目录，新建 Python 虚拟环境并运行安装。安装成功，用时 57.26 秒。`pip check` 通过。

```powershell
python -B -m venv .venv
.\.venv\Scripts\python.exe -B -X utf8 -m pip --isolated --disable-pip-version-check install --index-url https://pypi.org/simple -r requirements-live.txt -r requirements.txt
.\.venv\Scripts\python.exe -B -m pip check
.\.venv\Scripts\python.exe -B -X utf8 start-psyche.py --no-creds --no-open --host 127.0.0.1 --port 52016
```

最后一轮实际进程在 `127.0.0.1:52016` 监听，健康检查返回 HTTP 200，用时 2.34 秒。测试使用独立临时数据库、无凭据配置及离线模型设置，结束后端口释放。

## 实际操作

| 操作 | 实际结果 |
| --- | --- |
| 创建会话，发送合成文字并回执字幕 | 收到正常回复，回到 `ready` |
| 发送现有 `unavailable` 事件后继续文字 | 下一轮去掉视觉表情提示，文本正常返回并结束 |
| 发送未注册的 `vision_state`，再继续文字 | 返回 `INVALID_EVENT`，连接继续使用，文本正常回复 |

## 测试与证据

- Python 7 项通过，包含 4 项对话隔离用例与 3 项独立本机 WebSocket 探针。
- Node 10 项通过，覆盖视觉事件协议、摄像头切换及对话生命周期。
- `python tools/replay_contract.py` 5 例通过。
- 原始安装与运行记录保存在独立 Windows 验证目录。提交只包含脱敏的操作和结果。
- 实体摄像头、王杰客户端 1 Hz 摘要、浏览器界面、真实生成与语音模型及 macOS 均未覆盖。
