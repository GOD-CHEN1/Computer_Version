# 陈尧武 · 2026-12-18 归档复验

- 基于 #37 的 8be044fb，送测代码树 cb476e2c01b586e8bb29205a2524f6c8420e834f（不含本记录）。按 12 月 16 日 [评审](https://github.com/XiaoBaner/Computer_Version/pull/37#pullrequestreview-6371044914) 复现并修复归档遗漏。无新增依赖。
- Windows 11、Python 3.11.9、Node 24.16、Edge 159。git archive 独立解压，新 venv，使用本机 wheelhouse 和 requirements.txt 安装，pip check 通过。沙箱限制临时安装和 MIME 注册表读取，解除该限制后重跑。未使用云端、真实音视频或私人对话。
- 先运行 python -X utf8 -m pytest -q tests/integration/test_archive_privacy.py。初始 14 条合成敏感输入或回复均进入 SQLite，含评审六例。修复后扩充为 17 条，落库 0/17，普通对照 3/3 入库。测试通过同源授权、真实 WebSocket、固定回复、逐句 shown、数据库与 HTTP 详情双重核对。否定陈述保守不留存，未据此改变风险路由。
- python -X utf8 -m pytest -q 共 714 通过，5 个 NumPy 相关模块跳过。python tools/replay_contract.py 五例通过。另将 #36 的 6af59cb4 关会话改动与本改动三方合并，加载 #39 的 7169f998 对话目录，执行 test_app、test_archive_privacy、test_pr39_live_catalog、test_pr39_archive_length 共 23 项通过。未声称三分支全量验收。
- 运行 python start-psyche.py --no-creds --no-open --port 8473，隔离环境关闭语音后端、使用内存库与内置回复。在 Edge 授权、重开会话、输入虚构课堂文字、查询档案 1 轮、关闭 204、撤回 200、再查询 404，页面异常 0。合成音频 22050 Hz 播放器开始与结束回调正常，未验听感。
- 范围限新增归档写入。未清理历史数据，未覆盖所有同义改写。#39 重导出 HARD_DENY，归档另保留对复合动词和把字句的防护。Codex 协助实现、测试与记录，待成员本人核验、非作者人工评审。
