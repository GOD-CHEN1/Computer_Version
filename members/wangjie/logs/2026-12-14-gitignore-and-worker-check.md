# .gitignore 收紧与 Worker 生成物校验（2026-12-14）

PR：#40。目的：修掉审查指出的两个问题——成员日志例外过宽、`--check` 只重写不比较。

## 1. .gitignore 规则（置于文件开头，后面的凭据/运行数据排除继续生效）

```gitignore
# 成员目录：只放行 logs/ 直属的 Markdown 报告
logs/
!members/*/logs/
members/*/logs/*
!members/*/logs/*.md
```

删除了原来散落在运行数据段的 `logs/` 与两行宽例外（`!members/*/logs/`、`!members/*/logs/**`）。

## 2. `git check-ignore --no-index` 复测（16 条路径）

命令：逐条 `git check-ignore --no-index -q -- <path>`，返回 0 表示被忽略。

| 期望 | 路径 | 结果 |
| --- | --- | --- |
| 放行 | `members/wangjie/logs/2026-12-08-windows-clean-clone-vision.md` | ✅ |
| 放行 | `members/wangjie/logs/2026-12-14-windows-clean-clone-and-tests.md` | ✅ |
| 放行 | `members/wangjie/evidence/scene-1-rest.json` | ✅ |
| 放行 | `vision/docs/acceptance.md` | ✅ |
| 忽略 | `members/wangjie/logs/.env` | ✅ |
| 忽略 | `members/wangjie/logs/password.pem` | ✅ |
| 忽略 | `members/wangjie/logs/user.sqlite` | ✅ |
| 忽略 | `members/wangjie/logs/DashScope-apikey.csv` | ✅ |
| 忽略 | `members/wangjie/logs/debug.log` | ✅ |
| 忽略 | `members/wangjie/logs/notes.txt` | ✅ |
| 忽略 | `members/wangjie/logs/sub/report.md`（子目录不放行） | ✅ |
| 忽略 | `logs/2026-12-08.md`（仓库根） | ✅ |
| 忽略 | `instance/app.sqlite` | ✅ |
| 忽略 | `.venv/bin/python` | ✅ |
| 忽略 | `vision/recordings/real-10min.jsonl` | ✅ |
| 忽略 | `members/wangjie/logs/x.md.bak` | ✅ |

16/16 通过，只有 `members/*/logs/*.md` 被放行。提交前仍需人工检查日志正文是否脱敏。

## 3. `build_worker --check`（只读校验）

`vision/tools/build_worker.mjs` 新增：

- `--check`：读取现有 `worker.classic.js`，与按拼接规则生成的内容**逐字节比较**，不调用 `writeFileSync`；
- 不一致时打印“磁盘 N 行 / 期望 M 行”并 `exit 1`；
- 不带参数时行为不变（写入并打印 `wrote`）。

### 复测用例

| 用例 | 操作 | 期望 | 实测 |
| --- | --- | --- | --- |
| A 一致 | 先 `node vision/tools/build_worker.mjs`，再 `--check` | exit 0，文件不被改写 | ✅ exit 0，SHA1 不变 |
| B 源改了没重建 | 往 `signals.js` 追加一行注释后 `--check` | exit 1，生成物不被改写 | ✅ exit 1，SHA1 不变 |
| C 还原后 | 删除探针再 `--check` | exit 0 | ✅ |

另外：本分支基线（main）的 `worker.classic.js` 是**过期**的（磁盘 2367 行 / 期望 2405 行），
已用构建脚本重新生成并随本 PR 提交，避免“校验永远失败”。

## 4. CI 兜底

`.github/workflows/contract.yml` 的步骤改为：

```yaml
run: |
  node vision/tools/build_worker.mjs --check
  git diff --exit-code -- vision/runtime/worker.classic.js
```

`--check` 只读比对；`git diff` 再兜底，防止未来有人把 `--check` 改成“只重写就返回 0”。

## 5. 与 #29 的关系

- `--check` 的实现本 PR 自带（不依赖 #29 合并）；#29 的版本额外带“内容哈希版本号”，
  合并时以源文件为准，冲突处保留 #29 的版本号逻辑 + 本 PR 的 `--check` 分支；
- 已从 #29 移除 `.gitignore` 的纯换行改动（提交 `6ca84ab`），避免两 PR 冲突。

## 6. 依据与出处

- 无外部依据；规则来自 `members/DEPLOY_LOG_TEMPLATE.md` 与审查意见；
- 复测命令与输出见本文件第 2、3 节。
