"""跨平台一键启动入口（Windows / macOS / Linux）。

实际启动逻辑在 tools/run_local_demo.py；这里只保证从仓库根目录直接运行：

    python start-psyche.py
    python start-psyche.py --check
    python start-psyche.py --no-creds --no-open

Windows 可双击 start-psyche.cmd，macOS 可双击 start-psyche.command。
"""

from __future__ import annotations

import runpy
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
from devpack.envfile import DEFAULT_ENV_FILE, load_env_file

# 本地开发包可选配置（devpack/lab-tts.env，已被 .gitignore 忽略）。只读取
# PSYCHE_TTS_*，不覆盖已有环境变量，也不打印任何值。
load_env_file(DEFAULT_ENV_FILE)
runpy.run_path(str(ROOT / "tools" / "run_local_demo.py"), run_name="__main__")
