# Changelog

本文件记录面向 main 的阶段性版本变化；完整证据、测试环境与限制说明见对应日期的发布文档（例如 [docs/release-2026-12-19.md](docs/release-2026-12-19.md)）。

## [Unreleased]

### Changed

- **2026-12-19 日常版数字人 UI 与当前位置天气**
  - 合并 PR #62：液态玻璃界面、底栏、显示城市与当地天气/时间（Open-Meteo）、实景配景、小猫、便签/茶杯/唱片机/回信、环境声、倾听与姿态、视线跟随与音频驱动口型；保留 3D 捏脸/写实预设、aria-live 与离线占位逻辑。
  - 在设置中增加「使用当前位置」按钮，通过浏览器定位获取坐标并直接查询 Open-Meteo 当地天气与时间；坐标不落盘，失败/拒绝时可手动输入城市。
- **2026-12-19 音色更名为 小红 / 小卡 / 小优**
  - `voice/lab.py`、`voice/tts.py`、`tools/voice/lab_tts_server.py`、配置/文档/测试与成品 manifest 的显示名统一为 小红、小卡、小优（内部 id 保持 `B` / `01` / `13` 不变，兼容 API）。
  - 页面音色下拉继续从 `/api/session/bootstrap` 的 `voices` 动态生成；后续男声训练包接入时按 `docs/voice/README.md` 增加音色配置即可出现在选择列表。
- **2026-12-19 main 工程化重构（文档与元数据）**
  - 重写 `README.md` 为工程化项目入口：定位与非临床边界、视觉方法创新点、心理学结合创新点、六条创新策略、架构与目录地图、快速开始、验证与 CI、隐私边界、文档导航与已知限制。
  - 新增 `docs/architecture.md`（系统边界、事件流、模块/依赖矩阵、降级、未接线清单）、`docs/innovation.md`（详细创新点与创新策略）、`docs/security-privacy.md`、`docs/README.md`（文档索引与历史/设计状态标注）。
  - 新增 `SECURITY.md`、`CHANGELOG.md`、`.editorconfig`、`pyproject.toml`（仅项目元数据；`pytest.ini` 仍是 pytest 权威配置）。
  - `.gitignore` 增加 `pytest-of-*/`、`vision-recording-*.jsonl` 与常见视频格式（`.mp4/.mov/.webm`），减少 pytest 临时目录与个人视觉导出误提交；同步修正 `docs/acceptance.md` 中合成 10 分钟静息归零的过期数字（4731 ms/❌）。
  - 修复 `tests/devpack/test_devpack.py` 的子进程编码设置，使 `python -m pytest -q` 在非 UTF-8 Windows 控制台也稳定通过；修正文档中 `replay_metrics` / `replay_vision` 职责、Git Bash 通配符与 `--host` 无 TLS 强制的说明；修复两处历史文档相对链接。
  - 未改动运行时代码、契约路径与启动入口。
- **2026-12-19 光流法创新说明补充（文档）**
  - 在 `README.md` 与 `docs/innovation.md` 补充 LK 稀疏光流 + 头部运动补偿 + RANSAC 局部残差 + DTW 离线对齐的方法、参数与接口说明，并明确主线仅入库算法章节/离线工具/`extras.lk`/`fuseClipLK` 接口，运行时 `lk.js`/`startVision({lk:true})`/A0–A3 对照未交付、实验分支未核验。
- **2026-12-19 main 架构重构（领域目录归并）**
  - 移除个人姓名顶层目录 `wanghao/`、`wangjie/`：语音服务端归并到 `voice/`（真实包，替换原兼容转发）、浏览器音频归并到 `web/audio/`、语音工具归并到 `tools/voice/` 与 `tools/asr/`、语音测试归并到 `tests/voice/`、配音成品归并到 `assets/voice/final/`、语音文档归并到 `docs/voice/`；视觉个人文档归并到 `members/wangjie/`（工作记录 `vision-worklog.md`）。
  - 同步更新 `app/__init__.py` 的 `/web/audio/...` 静态路由、`web/avatar-preview` 与 `app/static` 引用、`devpack` 检查/ASR 依赖路径、`tools/voice` 与 `tests/voice` 的导入和根路径、README/架构/部署文档与测试。
  - 业务逻辑与接口契约未变，仅调整模块路径、导入、静态路由与文档引用。
- **2026-12-19 数字人 UI 重构与 3D 捏脸/写实形象集成**
  - 合入原 PR #45：3D HumanForge 捏脸、写实/插画预设、临时照片生成形象（`POST /api/avatars/generate`，Pillow 去元数据）与舞台右栏；新增 `tests/integration/test_portrait.py`、`tests/web/portraits.test.mjs` 与素材许可文件。
  - 合入原 PR #38：`/user` 用户对话页、`/demo` 答辩演示页、用户当前对话记录/结束会话、字幕逐句进度、打断按钮与移动端布局、`acceptance.mjs` 和对应前端/路由测试；保留当前 main 的 6 秒素材超时与离线占位 `render()`，并修复打断按钮双图标与输入字幕 aria-live。
  - `devpack/check_env.py` 新增 `--env-file` 以隔离测试与本机 `devpack/lab-tts.env`；`requirements-live.txt` 增加 `Pillow==11.3.0`。

## [2026-12-19]

### Added

- 本地开发包 `devpack/`：`setup.ps1` / `setup.sh`（创建 `.venv`、安装 `requirements-live.txt`、自检，可选 ASR）、`check_env.py`（依赖/关键文件/`/health` 探活，不打印凭据）、`envfile.py`（读取被忽略的 `devpack/lab-tts.env` 中 `PSYCHE_TTS_*`）、`lab-tts.env.example`。
- 部署与语音指南 `docs/lab-tts-final-guide.md`：Windows/macOS 安装、实验室 relay/SSH 隧道、云端/离线回退、三音色（小红/小卡/小优）、8 维情感与逐句情绪、叠字 beam 稳定解码、字面笑声参考音、语速换算、队列/取消与排障。
- `docs/release-2026-12-19.md`：发布范围、项目整体检查、创新评估、验证记录与已知限制。
- 新增 `tests/devpack/test_devpack.py`。

### Fixed / Integrated

- 视觉集成（原 PR #52 → #55）：质量/不可用/撤回时进行中事件显式收尾、评估与证据一致性、`affect.conflict` 契约字段、CI Worker 生成物 `--check`、标注页测试 CRLF 兼容。
- 语音/对话集成（原 PR #53 → #54）：风险路由与撤回/转述安全回归修复、链接/HTML 输出门禁、部署与风险路由复验记录。
- 合入 #34（12 类标签 family 映射与未知类降权）、#36（关闭会话删除摘要）、#44（vision-state 对接约定与回归）、#50（同片段配对指标）、#51（离线文字与预览降级）、#56（开发包）、#57（发布状态文档）。
- 关闭不符合标准的 #37、#39、#45、#47、#48；#52/#53 由集成 PR 取代并被 GitHub 标记为 merged。

### Verification（发布记录快照）

- 2026-12-19 发布点 `dfc3246` 复验：pytest 1524 passed / 1 skipped；Node 371 passed / 0 failed；契约回放 5/5；`build_worker.mjs --check` 通过（3280 行）；`devpack/check_env.py --probe-tts` 通过（relay `loaded=true`、三音色、队列空闲）。
- Windows 11 x64 实机验证自检、启动与 HTTP/WS 联调；macOS 仅脚本/文档检查，未实机；真实摄像头、ASR 真机、TTS 听测与 P95 ≤ 1.0 s 未验证。
- 上述数字绑定当时的 commit、环境与夹具口径，不代表临床/真人效果结论。
