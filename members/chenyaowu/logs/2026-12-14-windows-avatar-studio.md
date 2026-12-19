# 陈尧武 · 数字人形象和舞台右栏本机验证

## 1. 环境

| 项目 | 实测 |
| --- | --- |
| 日期 | 2026-12-14 |
| 系统 | Windows 11 专业版 10.0.26300 |
| 硬件 | AMD Ryzen 9 6900HX、约 16 GB 内存、RTX 3060 Laptop GPU。无头验证使用软件 WebGL |
| 版本 | Python 3.11.9、Node 24.16.0、Microsoft Edge 159.0.4402.55 |
| 分支 | feat/avatar-studio |
| 基线 | e3084fe1657875850cac4ed3d2beabd92b46a90c |
| 本机验证版本 | 本机提交 7d287481f5bbd191432f1cea32a7c9b3dad8da28，Git 树 fe38548af549c109d6dd4e214e4f6978edfb68bd。发布时通过 GitHub 连接器重新创建提交，以树哈希比对文件 |

## 2. 干净安装

使用已有上游缓存新克隆独立目录，检出上述 main 基线，应用本次变更。两个原有批处理文件因 CRLF 显示为修改，忽略行尾差异后无内容变化，未纳入提交。以下路径用变量代替。

```powershell
git clone --no-checkout --no-local $cache psyche-avatar-pr
Set-Location psyche-avatar-pr
git fetch --update-shallow $cache refs/verify/dec14main:refs/remotes/verified/main
git switch -c feat/avatar-studio verified/main
# 应用本次变更后
python -m venv .venv
.venv/Scripts/python.exe -m pip install --no-index --find-links=$wheelhouse -r requirements-live.txt -r requirements.txt
.venv/Scripts/python.exe -m pip check
```

离线安装及检查耗时约 23.2 秒，输出 `No broken requirements found.`。联网复现可从本 PR 分支直接克隆并去掉两个离线选项。3D 资源和浏览器运行时随代码提供，启动不需要 npm 或访问 CDN。

## 3. 启动

```powershell
.venv/Scripts/python.exe start-psyche.py --no-creds --no-open --port 8433
```

实际访问 http://127.0.0.1:8433/web/avatar-preview/index.html?live=1 ，返回 HTTP 200。隔离浏览器配置，测试使用内存数据库、内置文字回复和临时会话密钥，关闭云端凭据。日志节选为「对话提供方：未配置（使用内置短句）」。

## 4. 真实操作

通过 Edge 浏览器驱动实际 Flask 页面及 WebSocket，验证结果如下。

| 操作 | 预期和实际观察 | 结果 |
| --- | --- | --- |
| 人为暂停 head.png 请求 | 在恢复图片前已连上会话并收到开场消息 | 通过 |
| 分别使用写实与 3D 角色展开和收起开发参数 | 1300、920、820 像素下右栏不覆盖舞台和聊天区，384 像素下移到对话下方。视觉、对话、链路、语音可切换 | 通过 |
| 逐个选择三个写实与三个插画预设，刷新页面 | 画布标识切换正确，刷新后恢复先前的预设 | 通过 |
| 进入独立 3D 创建页，切换男女和全部 19 个发型，调整发色、肤色、服装和脸型，旋转、随机、撤销 | 每次载入后能继续编辑，撤销恢复原发型，保存后显示独立 3D 画布，刷新恢复自定义角色 | 通过 |
| 使用项目自带 neutral.png，缩放、键盘移动、校准口型并生成两次 | 第一次切换成功并发送测试文字收到回复，可移除。第二次生成后刷新未保留照片 | 通过 |

## 5. 测试与契约

- `python -X utf8 -m pytest -q -rs --tb=short` 通过 722 项。环境未安装 NumPy，跳过 5 项训练及长文本指标测试。
- `python -X utf8 tools/replay_contract.py` 通过 5 组契约回放。
- `node --test vision/tests/*.test.mjs tests/*.test.mjs tests/web/*.test.mjs` 通过 184 项。
- 试跑期间曾发生发型切换及刷新等待超时。新增传输超时、一次瞬时失败重试和分批加载，复测完成上述流程。

## 6. 日志与证据

本文件保存终端与浏览器驱动的脱敏节选。未上传完整诊断输出、用户目录、会话标识、凭据、真实照片或音视频。

```text
722 passed, 5 skipped in 29.39s
tests 184 / pass 184 / fail 0
websocket and opening message ready while head layer paused
side at 1300,920,820,384, 4 tabs, all presets, undo, reload, photo x2, text reply, remove and forget passed 2220
```

[舞台右栏截图](../evidence/2026-12-14-avatar/stage.png) · [3D 编辑器截图](../evidence/2026-12-14-avatar/editor.png)

## 7. 已知问题与复现

- 在不支持 WebGL 2 的环境中创建 3D 角色会失败。可继续使用内置角色与照片模式。跨版型搭配时局部发丝和衣物可能穿插。
- 照片模式为当前页的二维肖像。3D 配方仅保存到本机浏览器。未验证真实麦克风、摄像头、云端对话和语音合成，也未在实体手机上测试。
- 未修改心理内容、对话策略或事件契约。接口与前端入口和其他在审 PR 部分重叠，合并前需按最新基线复核。

## 8. 结论

- [x] 新克隆目录与独立虚拟环境安装完成
- [x] 统一入口启动并完成真实页面交互
- [x] 日志和截图已脱敏
- [x] 只提交应用、静态角色资源、许可、测试、文档和验证证据，未提交个人运行数据、训练数据或模型权重
