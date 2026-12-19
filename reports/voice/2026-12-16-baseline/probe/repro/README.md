# 取消复测复现脚本

这些脚本只向已授权的实验室 TTS 发送包内公开测试句；地址与凭据由环境注入，不写入仓库。
所有命令都在仓库根目录运行，Python 使用仓库 `.venv`，并加 `-I` 隔离。

## 1. 部署补丁（远程侧）

`restart-8440.sh` 是实验室远程执行的脚本，不含主机地址、用户名或口令。先备份并上传补丁，
再由已授权操作者执行：

```bash
ssh <authorized-host> 'bash -s' < reports/voice/2026-12-16-baseline/probe/repro/restart-8440.sh
```

脚本会拒绝在队列非空时重启；重启后轮询 `/health`，并输出新进程、文件哈希和健康状态。
部署前确认备份文件哈希为 `04df5658…`，补丁哈希为 `22a9ddf0…`。
报告中的脚本已把实验室绝对路径替换为 `$HOME`，与执行时指向同一位置；原始绝对路径不入库。

## 2. 四类取消复测（本机，经授权隧道）

```powershell
$env:PSYCHE_TTS_URL = "http://127.0.0.1:<已授权隧道端口>"
.venv\Scripts\python.exe -I reports/voice/2026-12-16-baseline/probe/repro/cancel-matrix.py queued 20 reports/voice/2026-12-16-baseline/probe/cancel-queued-patched.json
.venv\Scripts\python.exe -I reports/voice/2026-12-16-baseline/probe/repro/cancel-matrix.py half-client 20 reports/voice/2026-12-16-baseline/probe/cancel-half-patched.json
.venv\Scripts\python.exe -I reports/voice/2026-12-16-baseline/probe/repro/cancel-matrix.py disconnect 20 reports/voice/2026-12-16-baseline/probe/cancel-disconnect-patched.json
.venv\Scripts\python.exe -I reports/voice/2026-12-16-baseline/probe/repro/cancel-repeat.py > reports/voice/2026-12-16-baseline/probe/cancel-repeat-patched.json
```

`cancel-repeat.py` 在 Windows 控制台可能按 cp936 输出；如需 UTF-8，用 `python -X utf8 -I`，
或在分析时按 cp936 解码后再解析。本轮原始 stdout 已无损转换为 UTF-8，未保留重复副本。

## 3. 汇总与原始耗时表

```powershell
.venv\Scripts\python.exe -I reports/voice/2026-12-16-baseline/probe/repro/make_cancel_summary.py
.venv\Scripts\python.exe -I reports/voice/2026-12-16-baseline/probe/repro/make_latency.py
.venv\Scripts\python.exe -B -I reports/voice/2026-12-16-baseline/probe/repro/gen_repro.py
```

`make_cancel_summary.py` 读取四类复测 JSON，生成 `cancel-matrix-summary.json`；
`make_latency.py` 读取 G0、补丁前后取消证据，展开为 `latency.csv`；
`gen_repro.py` 汇总 before/after、部署与交付文件哈希，写 `repro-before.json`。
三个脚本都只读证据，不重算阈值，也不会删除失败轮次。
