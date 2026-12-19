# 本地部署与真实操作日志（12 秒会话聚合 · 2026-12-11）

## 1. 环境

| 项 | 值 |
| --- | --- |
| 成员 | 王杰 |
| 日期 | 2026-12-11 |
| 操作系统 | Windows 11 家庭版 中文版 10.0.26200 |
| CPU / 内存 | AMD Ryzen 5 4600H / 15.4 GB |
| GPU | NVIDIA GeForce GTX 1650 Ti |
| Python / Node | 3.11.11 / v24.18.0 |
| 浏览器 | Microsoft Edge 158.0.4370.61 |
| 仓库分支 | `feat/vision-session-state`（未提交，本地） |
| commit SHA | 基于 `4f0833c` + 本地改动（2026-12-11 多轮导出；构建线索见 §3 与 six-scenes.md） |

## 2. 安装与启动

- 复用 `Computer_Version/.venv`（本分支无新增依赖）；
- 干净 clone 流程与已知网络问题见 `2026-12-08-windows-clean-clone-vision.md`；
- 启动 demo 服务：

```bash
.venv\Scripts\python.exe vision/tools/serve.py --port 8433
```

- 打开 `http://127.0.0.1:8433/vision/runtime/demo.html`，Worker 模式，端口 8433。

## 3. 真实操作（六类场景，2026-12-11 多轮导出）

> 2026-12-19 复核更正：下表数值已按入库的 `members/wangjie/evidence/scene-1..6*.json` 重算
> （公式见 `vision/tools/scene_summary.mjs` 与 `members/wangjie/evidence/2026-12-11-six-scenes.md`），
> 与旧日志中的面板口述值不一致处以 JSON 为准。导出为 1 Hz 摘要、多轮混合构建：
> `scene-2/4`（08:16/08:18 UTC）无 quality 字段；`scene-5/1/3/6`（08:26–08:39 UTC）含 quality 字段。

| # | 操作 | JSON 数值（min / 中位 / max） | 结论 |
| --- | --- | --- | --- |
| 1 | 静坐 | 在场 60s 0.950/1.000/1.000；2s 0.947/1.000/1.000；嘴动 0；good 中位 1.000、unavailable max 0.050 | ⚠️ 边界：60s ≥95%，2s 最小 0.947 略低 0.003 |
| 2 | 说话 | 嘴动 60s 中位 0.811（min 0 / max 1）；在场 60s min 0.952；quality 未导出（旧构建） | ✅ 嘴动显著上升；质量分布缺 |
| 3 | 中等左右转头 | 在场 60s 0.649/1.000/1.000；2s 0.348/1.000/1.000；low max 0.359、**unavailable max 0.351** | ❌ 未达“在场不下降”（部分通过）：最低来自 unavailable，不是 low 惩罚；需中等幅度重测 |
| 4 | 低头/离屏 | 前 32 样本 presence=0、presence_at=null；后 4 样本回画面（max 0.929、末 2s 0.609） | ✅ 离屏期间在场 0 且 presence_at 不刷新 |
| 5 | 遮挡半张脸 | unavailable 中位 0.365 / max 0.761；low 全 0；presence 60s 中位 0.635；stale_age 13.362 s | ⚠️ 部分通过：unavailable 与 presence_at 停更成立；标签停发/恢复无残留不在摘要中 |
| 6 | 关闭摄像头后导出 | 10 样本 / 5.645 s；末样本 presence=0、presence_stale=true、stale_age 1.633 s | ⚠️ 边界：TTL 归零机制生效，但 1.633 s > 1.5 s，1 Hz 粒度不能证明严格 1.5 s 内归零 |

每类场景导出 `vision-state` 摘要（1 Hz，最多 60 条），文件与逐项分析：
`members/wangjie/evidence/scene-1..6*.json`、`2026-12-11-six-scenes.md`。
共同限制：`gaze_on_ratio` 全 0（视线代理不可用，`gaze_source=blendshape/null`），看屏比例不计入通过项。

## 4. 测试与契约

```bash
node --test vision/tests/*.test.mjs     # 180 passed
python -m pytest vision/tests -q        # 35 passed
python tools/replay_contract.py         # 5 场景 OK
node vision/tools/build_worker.mjs --check  # 生成物与源一致
```

## 5. 已知问题

- **视线不可用**：虹膜与 `eyeLook*` 均饱和，`gaze_on_ratio` 不可作为结论 →
  `vision/docs/open-issues/gaze-unusable.md`；
- camera 6 场景为**单人、单设备**，多人/低光照未覆盖；
- 合并前需契约 owner 加 `mouth` 类型，`mouth` 目前只在内存态。

## 6. 日志与证据

- 证据：`members/wangjie/evidence/`（6 份 JSON + 3 份分析）；
- 脱敏：摘要不含画面/关键点/52 维原值；无姓名、学号、联系方式。

## 7. 结论

- [x] 可一键启动
- [x] 至少一条真实操作通过（实际完成 6 类）
- [x] 回放/摘要可复现（同一场景导出结构一致）
- [x] 日志已脱敏并提交
- [ ] 摄像头人工验证已覆盖多人/低光（未做）