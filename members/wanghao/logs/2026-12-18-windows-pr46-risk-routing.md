# PR #46 · Windows 本地部署与风险路由复验

2026-12-18，由 Codex 在王皓的本地环境执行。记录适用于 `feat/voice-supervision-20261216` 上基于 `b755eaaf17fe90cab3ee003de302e83426c9e5e0` 的修复。本文仅记录实际执行的工程检查，不代替组员评审或危机话术签核。

## 1. 环境与版本

| 项目 | 实测 |
|---|---|
| 操作系统 | Windows 11 26H1，build 28000，x64 |
| CPU / 内存 | AMD Ryzen 7 9700X，系统可见内存约 23 GiB |
| 运行时 | CPython 3.12.14，Node 24.24.0 |
| 浏览器 | Chrome 159.0.8154.108，Playwright 无头模式，1440 × 900 |
| GPU 和设备 | 未启用云端模型、ASR、TTS、摄像头或实验室 GPU |
| 测试快照 | 本地提交 `62e40301781d2b55db4b0becbc656148983fbca1`，代码树 `2809ba356348dc9a42ce30ee62f71f14629b2a80` |

本地快照包含本次六个源码及测试文件的变更。随后只更新复验文档、源码清单及本记录。快照提交仅供本地追溯，远端可用[复验文档的哈希表](../../../reports/voice/2026-12-16-baseline/revalidation-2026-12-17.md)核验同一份代码。

## 2. 干净安装和启动

在独立工作目录创建全新虚拟环境，用本次未改动的 `requirements-live.txt` 安装，再从本地代码快照干净克隆。下列路径已作相对化处理。

```powershell
python -B -m venv live-env
.\live-env\Scripts\python.exe -m pip install --isolated --disable-pip-version-check --no-cache-dir --no-compile --timeout 15 --retries 1 -r repo/requirements-live.txt
.\live-env\Scripts\python.exe -m pip check
git -c core.autocrlf=false clone --no-hardlinks --branch codex/pr46-staged repo staged
Set-Location staged
..\live-env\Scripts\python.exe -B start-psyche.py --check --no-creds --no-open
..\live-env\Scripts\python.exe -B start-psyche.py --no-creds --no-open --port 54985
```

- 创建环境和安装耗时 29.57 秒，安装成功。依赖检查返回 `No broken requirements found.`，启动检查确认 Flask、WebSocket、DashScope 可用。
- 复测时可直接克隆本 PR 的远端分支，省去本地快照分支。新克隆中两个 Windows 启动脚本因换行属性显示修改，逐字节比对与 HEAD 相同，均未提交变更。
- 测试进程只继承必要的系统环境变量，使用临时密钥与内存库。仅监听回环地址，`/health` 返回 `{"status":"ok","v":1}`。浏览器使用 `http://127.0.0.1:54985/web/avatar-preview/index.html?live=1`，另一轮独立 HTTP / WebSocket 操作使用 54973。复测结束后已关闭测试进程。

## 3. 真实页面操作与脱敏日志

三个独立页面各等待开场结束，在输入框填入合成文本并点击“发送”。逐轮核对用户原文、字幕变化、完整回复记录，再关闭页面。没有使用真人语音或对话数据。

| 输入场景 | 预期 | 观察 |
|---|---|---|
| 当前危险表达后说明昨日否认不实 | 与直接表达时使用相同固定回复 | 两句字幕依次显示，历史全文一致 |
| 同类表述无标点连写，否认后说明是在骗朋友 | 不调用普通聊天路径 | 两句字幕与对照一致，生成器调用另由服务层测试验证 |
| 单独表达当下危险 | 相同策略基准 | 两句字幕与历史全文一致 |
| 三次关页 | 清理完成，无页面异常 | 调整前 3/3 在摄像头关闭回调读取空控制器，调整后 0/3 报错 |
| 独立 WebSocket 会话先要求放慢语速，再发第一例与对照 | 语速请求被响应，后两轮均走安全策略 | 返回“好，我们说慢一点。”，后两轮均为两段 `check_in` |

## 4. 测试结果

自动化回归使用隔离的测试依赖，含 Torch 和 FastAPI。与仅安装实时应用依赖的启动环境分开。

```powershell
python -B -m pytest -p no:cacheprovider -q -rs --tb=short
python -B tools/replay_contract.py
node --test vision/tests/*.test.mjs tests/*.test.mjs tests/web/*.test.mjs
python -B reports/voice/2026-12-16-baseline/revalidation-2026-12-17/pr46_acceptance.py --commit HEAD
```

| 日志摘要 | 结果 |
|---|---|
| Python | 1,218 passed，0 skipped，46.66 秒 |
| Node | PowerShell 先展开上述文件列表，220 passed，0 failed |
| 契约 | opening-interrupt、text-and-memory、visual-practice、tts-fallback、voice-switch 均通过 |
| PR 专项 | 原 P0/P1 断言通过，按待提交 Git 树复算 60/60 项哈希 |
| 独立对照 | 标准 8/8，ASR 连写模拟 4/4，另有 5 条分段合并、2 条 WebSocket 自动回归 |

终端与浏览器日志的脱敏摘要在本文件第 2 至 4 节。原始输出留在本机复验目录的 `postfix-python.log`、`postfix-node.log`、`postfix-contract.log`、`postfix-acceptance.log`、`browser-output.log`、`after-app.log`。未上传本机路径、会话标识、密钥、录音、录像、虚拟环境或模型。

## 5. 结论与边界

干净安装、项目入口启动、实际浏览器操作、脱敏记录均完成。危机提示文字仍须由团队签核。识别依赖规则，未覆盖所有口语表达和真实语音转写错误。未验证麦克风、外放、音色、首包或 8440 维护演练。合并前仍需非作者组员审核及跨目录负责人确认。
