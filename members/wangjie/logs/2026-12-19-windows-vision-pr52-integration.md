# PR #52 · Windows 干净部署与视觉集成修复复验

2026-12-19，由 Claude Code（Agent）在 Windows 本机执行，服务于 PR #52（作者王杰）的集成修复。
记录绑定代码提交 `a67eef24847eef6c11c72c83574cff6efb484f90`（合并 main 后的运行时/工具/文档/契约修复）
与证据提交 `0dd39ce1a7196e936e42e46f3c36fd729cc787e9`（重生成回放 JSON）；本日志随后单独提交。
本文只记录实际执行的工程检查；非作者人工评审、王皓签核、陈尧武对契约/传输的确认、真机摄像头操作均不能由 Agent 代填。

## 1. 环境

| 项 | 值 |
| --- | --- |
| 成员 | 王杰（PR #52 作者，Agent 代执行并记录） |
| 日期 | 2026-12-19 |
| 操作系统 | Windows 11 专业版 10.0.28000（x64） |
| CPU / 内存 | AMD Ryzen 7 9700X 8-Core / 系统可见 22.9 GB |
| GPU（如有） | NVIDIA GeForce RTX 5060 Ti（本次未使用）；AMD Radeon 集成显卡 |
| Python | `Python 3.11.8`（全新 `live-env`） |
| Node（如用到前端构建） | `v20.20.2`（仅用于 Node 测试与 Worker 构建校验，不参与启动） |
| 浏览器 | 未使用浏览器：本次为 HTTP + WebSocket 协议层自动化合成输入 |
| 仓库分支 | `integration/pr52-fixes`（main 与 `audit-pr/52` 的集成修复分支） |
| commit SHA | `0dd39ce1a7196e936e42e46f3c36fd729cc787e9`（树内代码为 `a67eef2`；本日志随后单独提交） |

## 2. 干净安装

在独立工作目录 `deploy-pr52/` 下从本地集成分支克隆到 `repo/`，新建 `live-env/` 虚拟环境，不复用 `.venv` 或已有会话；未读取 DashScope 凭据 CSV。

```powershell
git -c core.autocrlf=false clone --quiet --no-hardlinks --branch integration/pr52-fixes <本地仓库路径> repo
python -B -m venv live-env
.\live-env\Scripts\python.exe -m pip install --isolated --disable-pip-version-check --no-cache-dir --no-compile --timeout 15 --retries 1 -q -r repo\requirements-live.txt
.\live-env\Scripts\python.exe -m pip check
.\live-env\Scripts\python.exe -B repo\start-psyche.py --check --no-creds --no-open
```

- 安装耗时：44 秒（创建虚拟环境 + 安装 `requirements-live.txt`）
- 是否报错：否
- 报错原文（脱敏）：无
- 解决方式：不需要
- `pip check`：`No broken requirements found.`
- 依赖检查：`依赖检查通过：Flask / WebSocket / DashScope 可用。`
- 克隆后 `start-avatar.cmd`、`vision/tools/open-demo.bat` 因换行属性显示修改，属既有 EOL 噪声，未改动、未提交。

## 3. 启动

```powershell
.\live-env\Scripts\python.exe -B repo\start-psyche.py --no-creds --no-open --port 54912
```

- 实际端口：54912（监听 `127.0.0.1`）
- 打开地址：`http://127.0.0.1:54912/web/avatar-preview/index.html?live=1`
- 启动是否成功：是，`GET /health` 返回 `{"status":"ok","v":1}`
- 启动日志中的关键行（脱敏）：

```text
正在加载应用与语音模型，首次启动可能需要十几秒……
[2026-12-19 17:30:31,230] INFO in __init__: 对话提供方：未配置（使用内置短句）
危机话术尚未经团队核准（policy.yml safety.approval）：现场启用前必须替换。
[2026-12-19 17:30:31,238] WARNING in media: ASR 预热失败，当前可用文字输入。
数字人页：http://127.0.0.1:54912/web/avatar-preview/index.html?live=1
DashScope 凭据 CSV：未读取，保留环境变量配置。
 * Running on http://127.0.0.1:54912
```

测试结束后已停止监听 54912 的进程，端口已释放（curl `/health` 失败）。

## 4. 真实操作

**如实标注：本轮是自动化脚本的协议层合成输入**（`requests` GET `/` 取得会话 cookie →
`GET /api/session/bootstrap` 带 `X-Page-ID` → `simple_websocket` 连接 `/ws/session`，
发 `session.ready(audio_output=false)` 与 `input.text`，收到 `reply.text` 后按协议回
`reply.playback state=shown`，等 `turn.state=ready`）。不是真人浏览器点击，不是真人摄像头/麦克风/扬声器操作；
未调用云端模型或 TTS（服务端日志 `对话提供方：未配置（使用内置短句）`）。

| # | 操作（合成输入） | 预期 | 实际 | 结果 |
| --- | --- | --- | --- | --- |
| 1 | 文本：你好，我今天有点累，想随便聊聊。 | 收到回复、回到 ready、无 session.error | `reply.text` 合并为“我在听。”；事件序列含 transcript/reply.text/turn.state(ready) | 通过 |
| 2 | 文本：我想继续聊聊今天发生的事。 | 收到回复、回到 ready | “我在听。” | 通过 |
| 3 | 发送 v2 视觉帧：`affect_state` + `model_result`（`vision/tests/fixtures/v2-frames.jsonl` 两帧）后发文本 | bootstrap `features.vision=true, vision_revision=2`；帧被接受；无 session.error | features 为 `{"asr":false,"memory":true,"tts":false,"vision":true,"vision_revision":2}`；`frames_sent=["affect_state","model_result"]`；回复“我在听。”；`error=null` | 通过 |

未执行（Agent 不能冒充真人复核）：浏览器真实点击、MediaPipe 摄像头出帧/校准、六场景与关镜复测、语音合成/打断、
macOS 部署。对应记录仍以仓库证据文档中的真机日志为准，且已知失败项如实列于第 7 节。

## 5. 测试与契约

在集成工作树 `wt-pr52`（Python 3.11.8，`PYTHONDONTWRITEBYTECODE=1`）运行：

```powershell
python -B tools/replay_contract.py
python -B -m pytest -q
node --test vision/tests/*.test.mjs tests/*.test.mjs tests/web/*.test.mjs
node vision/tools/build_worker.mjs --check
node --test vision/tests/docs-hygiene.test.mjs
```

- 结果：
  - `tools/replay_contract.py`：opening-interrupt / text-and-memory / visual-practice / tts-fallback / voice-switch 5 组全部 OK，exit 0
  - `pytest`：`1245 passed, 1 skipped in 49.79s`
  - Node：`tests 371 / pass 371 / fail 0 / skipped 0`
  - Worker 构建校验：`与源文件一致（3280 行）`；`--check` 在 LF 与 CRLF 检出均通过，故意改坏时打印首个差异行/字符偏移并 exit 1
  - `docs-hygiene.test.mjs`：通过（全仓无 C0 控制字符）
- 失败项：无。跳过项：FunASR 相关用例（本机未安装 FunASR/模型）。
- 是否与本次改动相关：是。合并 #43/#40 后修复了 `emotion.js`/`temporal.js`/`index.js`/Worker 构建冲突与语义分叉；
  `contracts/events.v1.json` 的 `affect.optional` 新增 `conflict: "bool"`，使新的 `affect.js` 输出经传输层保留、
  `test_browser_affect_frame_reaches_dialogue_and_survives_only_in_history` 通过；重生成 `v2-frames.jsonl` 并验证服务端接受。

## 6. 日志与证据

- 终端日志路径：`.audit-tmp/work-20261219/deploy-pr52/run/server.log`（本机临时目录，未入库；关键行已摘录于本文第 3、4 节）
- 协议探测脚本与输出：`.audit-tmp/work-20261219/deploy-pr52/run/ws_probe.py`、`cases.json`、`probe_out.json`、
  `vision_probe.py`、`vision_probe_out.json`（本机临时目录，未入库）
- 浏览器控制台日志路径：无（未使用浏览器）
- 截图 / 录屏：无
- 脱敏说明：未涉及密钥、姓名、个人录音/录像或个人数据；本地仓库路径以 `<本地仓库路径>` 代替；未读取或回显 DashScope 凭据 CSV；
  合成测试句与 fixture 动作值来自仓库。

## 7. 已知问题与复现

- 已知问题（流程签核，Agent 不能代填）：
  - 非作者组员人工评审、王皓对视觉证据/验收口径的签核、陈尧武对 `contracts/events.v1.json` 新增可选 `conflict` 字段的确认，
    本文均未提供。复现步骤：见 GitHub PR 评审记录；影响范围：合并流程合规；是否阻塞合并：按团队规范需相应负责人确认。
  - 真实浏览器点击、真机摄像头/校准/六场景、真人语音、macOS 部署未由本轮验证。
- 已知问题（证据与验收口径，已在文档如实披露）：
  - 六场景（2026-12-11）：场景 1/6 为边界（2 s min 0.947；关镜 stale_age 1.633 s > 1.5 s）；场景 3 中等转头未达“在场不下降”
    （60 s min 0.649、2 s min 0.348，主要由 unavailable 0.351 导致）；场景 5 部分通过（presence_at 停更 13.362 s）；
    场景 2/4 为旧构建导出（无 quality 字段）；视线看屏不可用；导出为多轮混合构建。
  - 录制 A（3.5 分钟朗读）与录制 B（12 分钟，含 390–570 s、630–690 s 暂停，非连续）回放门槛均 FAIL
    （最差 2 s 翻转分别 2>1、4>1，归零失败）；录制 B 仅场景级方向符合，转头/抬眉/收尾段覆盖 0.75/0.24/0.35。
  - 59 窗逐窗指标（单人标注、无 κ）：`mouth_active` F1 0.824；`head_turn_raw_yaw_proxy` F1 0.800 与
    `smile_sticky_label_proxy` F1 0.762 是**代理口径**，不是运行时 `head_turn` / `smile_onset` 事件准确率；
    brow 28 次误报、gaze 不可用；presence 59 窗全为 1 属平凡正确；原始录制/标注未入库，评审不能直接复跑。
  - 回放证据：`replay_vision` fingerprint `a8838d676054053a`（合成 fixture，9 事件，PASS）；
    `replay_conditions` normal 9 / withdraw 7（含 `unavailable` 通知 @5229 ms，无新动作事件；撤回点在进行中的事件按
    `end+quality_lost` 收尾，见 `replay-conditions.test.mjs` 的 `withdrawAt=2000`）。
  - LK 光流运行时未随本 PR 交付（当前树无 `vision/runtime/emotion/lk.js`，仅保留 `extras.lk` 可选接口与离线工具/文档），
    实验分支 `exp/lk-runtime` 未推送、不可复核，相关证据已标为实验分支记录。
  - `policy.yml safety.approval` 未核准，启动日志会提示“危机话术尚未经团队核准”：现场启用前必须替换或签核。
- 已知问题（分支关系）：原 PR #52/#53 与本分支均改视觉/语音材料；后续以本集成分支 PR 取代原 PR 合并，原 PR 关闭时说明。
- 复现步骤：按第 2、3 节启动后运行 `run/ws_probe.py <base_url> run/cases.json run/probe_out.json` 与
  `run/vision_probe.py <base_url> repo/vision/tests/fixtures/v2-frames.jsonl run/vision_probe_out.json`。
- 影响范围：`vision/runtime/`（emotion/events/index/worker/metrics/signals 等）、`vision/tools/`、`vision/docs/`、
  `contracts/events.v1.json`、`docs/weekend-wire.md`、`members/wangjie/` 证据与记录、`.github/workflows/contract.yml`。
- 是否阻塞合并：代码阻断项已在本分支修复并通过本机测试/契约/构建校验；人工评审与签核项按流程另行确认。

## 8. 结论

- [x] 干净环境可安装
- [x] 可一键启动
- [x] 至少一条真实操作通过（协议层合成文本 2 条 + 合成视觉帧 2 条均通过；未使用浏览器与真人语音/摄像头）
- [x] 日志已脱敏并提交（`git add -f`，因 `.gitignore` 的 `logs/` 忽略规则）
- [x] 没有提交密钥、个人音视频、数据集、模型权重、`instance/`、`.venv/`
