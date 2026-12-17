# 稳定版本、回退命令与演练（2026-12-16）

## 稳定版本

- 稳定起点：`cbd716ac5924cb268ff9965523248318dfe4888e`（2026-12-15 的 `origin/main`）。
- 当前开发分支：`feat/voice-supervision-20261216`，源码已提交并推送为 PR #46（未合并；最新 head 以 PR 为准）。
- 实验室 8440 自 2026-12-16T12:24:32Z 起运行队列补丁（sha256 `22a9ddf0…`）；
  2026-12-17 只读核对线上文件与备份哈希，与记录一致（`04df5658…` 为备份）。
- 生产入口未切换，模型、权重、参考音未替换。

## 应用侧回退（已提交，未合并）

PR #46 尚未合并，直接关闭 PR 即可让 `main` 不受影响。如果已经合并，用 revert 恢复，
不要改写共享历史：

```powershell
git log --oneline origin/main..HEAD        # 先核对 PR 内的提交列表
git revert --no-commit origin/main..HEAD   # 从新到旧回退整个 PR
git commit -m "revert: 回退语音线 PR #46"
```

恢复后重跑：

```powershell
.venv\Scripts\python.exe -m pytest -q wanghao\tests\voice
.venv\Scripts\python.exe -m pytest -q tests
node --test tests\web\*.test.mjs
```

## 实验室队列服务回退

补丁已于 2026-12-16T12:24:32Z 部署到实验室 8440，原文件已备份：

- 线上文件：`~/psyche/index-tts/lab_tts_server_queue.py`，sha256 `22a9ddf0…`
- 备份：`~/psyche/index-tts/lab_tts_server_queue.py.bak-20261216`，sha256 `04df5658…`

回退步骤：

1. 把 `.bak-20261216` 覆盖回 `lab_tts_server_queue.py`，重算哈希应为 `04df5658…`。
2. 重启 8440 的 tmux 会话 `tts8440`，等待 `/health` 返回 `ok=true, loaded=true`。
3. 复测：三音色首句、首包前取消 20 轮、排队中取消 20 轮、客户端断开 20 轮；确认 worker 存活、
   队列清空，二次取消回执为 `unknown_or_finished`。

**2026-12-17 只读核对**：线上文件 `22a9ddf0…`、备份 `04df5658…` 与部署记录一致
（仅执行 `sha256sum`，未重启服务）。**回退/重启演练仍未执行**，需要维护窗口；
部署本身已完成四类各 20 轮复测（80/80、0 错误）。

## 开关与兼容性缺口

- 本轮改动是文件级回退，没有为分句、语气、队列路由、预取分别提供运行期开关；这不符合指南第 10 节对
  “分别提供可关闭开关”的要求，属于后续工单，不能宣称已具备灰度能力。
- 客户端 `wanghao/voice/lab.py` 的取消路径会先调 `/tts/{task_id}/cancel`；点在不支持该接口的旧包装上时异常被吞掉，
  仍会关闭本地响应，但服务端是否释放 GPU 不做保证。切换服务端版本时必须重跑取消与重连测试。
- 按会话固定版本：当前没有“一句话中途切模型”的路径；任何模型或 LoRA 切换都需先排空或明确终止旧任务，
  回退后重跑首句、三音色、两会话、打断与恢复测试（未演练）。
