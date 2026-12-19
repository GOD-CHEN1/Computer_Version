# SECURITY

本项目是本地优先的多模态心理辅助 / 陪伴演示，涉及摄像头、麦克风、心理支持对话与模型凭据。请同时阅读 [docs/security-privacy.md](docs/security-privacy.md)。

## 不要提交或公开

- API Key、`PSYCHE_TTS_TOKEN`、DashScope 凭据 CSV、`devpack/lab-tts.env`、`*apiKey*.csv` / `*DashScope*.csv`；
- 真实个人录音、录像、摄像头画面、视觉录制 JSONL、数据集、模型权重；
- `instance/`、`.venv/`、SQLite 数据库、脱敏不完整的日志或截图。

`.gitignore` 已覆盖 `instance/`、`.venv/`、`devpack/lab-tts.env`、`recordings/`、`models/`、`vision-recording-*.jsonl`、常见视频格式（`.mp4/.mov/.webm`）及凭据/密钥文件，但**任意命名的个人音视频、截图或浏览器下载导出不会自动忽略**：请保存在仓库外（或 `recordings/` 等忽略目录），提交前检查 `git status`，不要用 `git add -f` 绕过。若发现密钥泄露，请先在对应平台轮换/吊销，并清理相关内容。

## 隐私边界摘要

- 原始视频帧只在浏览器内推理，不上传；WS 只传派生视觉事件/过程量。
- 本地录制的视觉 JSONL **包含** 52 维特征（无视频），只在用户主动导出时产生，必须留在本机。
- 文字会发送给配置的 LLM/TTS 服务；`--offline` 可禁用外部生成、语音与视觉。
- 视觉/语音是弱线索，不写入用户事实记忆；记忆需授权或草稿确认，可撤回、删除、按用户隔离。
- 危机话术的团队核准在 `conversation/policy.yml` 中仍为占位（`crisis_text_approved=false`）；现场启用前必须完成核准。
- 这不是临床诊断/治疗系统，不替代专业咨询，不承诺疗效。

## 报告安全问题

- 不要将密钥、真实音视频或利用细节发到公开 issue。
- 请通过仓库维护者的 GitHub 私下渠道报告（仓库 owner：`XiaoBaner`）；仓库未配置专门安全邮箱，请勿编造地址。
- 报告请包含：受影响文件/版本、最小复现步骤（脱敏）、影响范围与建议修复方向。

完整数据流、权限与已知限制见 [docs/security-privacy.md](docs/security-privacy.md)。
