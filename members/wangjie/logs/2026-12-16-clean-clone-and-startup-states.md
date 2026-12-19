# 干净目录与降级复测（2026-12-16）

对应整改文档 §18：干净目录、真实操作、脱敏日志、启动依赖四态。

## 1. 环境

| 项 | 值 |
| --- | --- |
| 成员 | 王杰 |
| 日期 | 2026-12-16 |
| 操作系统 | Windows 11 家庭版 中文版 10.0.26200 |
| Node | v24.18.0 |
| Python（仅静态服务） | 系统 Python 3.10.0（stdlib） |
| 分支 / 提交 | `feat/vision-session-state-v2` @ `a4c908c` |
| clone 位置 | `default-workspace/.clean-clone-2026-12-16`（仓库外） |

## 2. 干净 clone

```bash
git clone --branch feat/vision-session-state-v2 <本地仓库> .clean-clone-2026-12-16
cd .clean-clone-2026-12-16
git rev-parse --short HEAD     # a4c908c
```

- 没有复制 `.venv`、`vision/runtime/models/`、`vision/recordings/`、`node_modules`；
- clone 内 `node --test vision/tests/*.test.mjs` → **257 passed / 0 failed**。

## 3. 启动与探测（系统 Python + 标准库 serve.py）

```bash
"C:\Program Files\Python310\python.exe" vision/tools/serve.py --port 8447
```

| 请求 | 结果 | 说明 |
| --- | --- | --- |
| `/vision/runtime/demo.html` | **200**（41 KB） | 页面存活 |
| `/vision/runtime/worker.classic.js` | **200**（120 KB） | 生成物随仓库提交 |
| `/vision/runtime/worker.version.js` | **200**（111 B） | 版本号用于破缓存 |
| `/vision/runtime/models/vendor/vision_bundle.js` | **404** | 本地 vendor 未入库（`.gitignore: models/`） |
| `/vision/runtime/models/face_landmarker.task` | **404** | 模型未入库 |

## 4. 启动依赖四态（如实）

| 状态 | 判定 | 本次结果 |
| --- | --- | --- |
| 存活 | 页面/服务可访问 | ✅ demo.html 200 |
| 已配置 | 模型与运行时 URL 有值 | ✅ 默认 CDN（`jsdelivr` + `storage.googleapis.com`），Worker 本地路径 + CDN 回退 |
| 已就绪 | 模型实际加载成功、能出帧 | ❌ 未验证（需要摄像头/网络；本次只探测 HTTP） |
| 降级 | 本地 404 / 无相机时能继续 | ⚠️ 代码路径存在：Worker `visionLoadUmd` 先本地后 CDN；无相机走 `unavailable`；浏览器人工未执行 |

**结论**：干净 clone 能启动、能跑测试、能打开页面；**“已就绪”不能凭 HTTP 200 冒充**，
必须用摄像头实际出帧才能勾。文档要求的四态已分开记录。

## 5. 真实操作

- 本次完成：干净 clone、Node 257 项、静态服务、5 条路径探测；
- **摄像头人工操作未执行**（需要真人面对镜头；Agent 无法代替）；
- 因此不声称“视觉链路已就绪”，只声称“服务与生成物在干净目录可用”。

## 6. 数据边界

- 原始视频帧与关键点不上传：模型在浏览器/Worker 内运行；
- 本地模型与录像均未入库（`.gitignore` 的 `models/`、`recordings/`）；
- 本日志不含姓名、学号、联系方式、密钥。

## 7. 待办

- [ ] 有摄像头时按 `camera-acceptance-2026-12-11.md` 跑一次“已就绪”；
- [ ] 断网时验证 CDN 不可达的降级提示（页面应显示“摄像头不可用/模型加载失败”，不白屏）；
- [ ] 把本日志与 `2026-12-14-windows-clean-clone-and-tests.md` 合并进答辩材料时，注明分支与提交号。
