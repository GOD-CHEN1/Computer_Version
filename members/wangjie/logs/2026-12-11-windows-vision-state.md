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
| commit SHA | 基于 `4f0833c` + 本地改动 |

## 2. 安装与启动

- 复用 `Computer_Version/.venv`（本分支无新增依赖）；
- 干净 clone 流程与已知网络问题见 `2026-12-08-windows-clean-clone-vision.md`；
- 启动 demo 服务：

```bash
.venv\Scripts\python.exe vision/tools/serve.py --port 8433
```

- 打开 `http://127.0.0.1:8433/vision/runtime/demo.html`，Worker 模式，端口 8433。

## 3. 真实操作（六类场景）

| # | 操作 | 结果 |
| --- | --- | --- |
| 1 | 静坐 15–30 s | 在场 95–100%、嘴动 0% |
| 2 | 说话 30 s | 嘴动 81% |
| 3 | 中等左右转头 | 在场 min 65%、不可用 0%（转头不清空在场） |
| 4 | 低头/离屏 30 s | 离屏期间在场 0% |
| 5 | 遮挡半张脸 | 不可用 36%、`presence_at` 停更 13.4 s |
| 6 | 关摄像头后等 2 s 再导出 | 末样本在场 0、`presence_stale=true`（差 1.63 s） |

每类场景导出 `vision-state` 摘要（1 Hz，最多 60 条），文件与逐项分析：
`members/wangjie/evidence/scene-1..6*.json`、`2026-12-11-six-scenes.md`。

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