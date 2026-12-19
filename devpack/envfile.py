"""读取本地开发包的环境变量文件，不打印任何值。

只接受 ``PSYCHE_TTS_*`` 变量，供实验室 TTS 的地址、后端和令牌使用。
已存在的进程环境变量优先；占位符值（``replace-with-...`` 或 ``<...>``）跳过。
"""

from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_ENV_FILE = ROOT / "devpack" / "lab-tts.env"
ALLOWED_PREFIX = "PSYCHE_TTS_"


def load_env_file(path: str | Path | None = None, environ: dict | None = None) -> list[str]:
    """把本地 env 文件中的 PSYCHE_TTS_* 设置写入 environ，返回实际写入的键名。"""
    target = os.environ if environ is None else environ
    env_path = DEFAULT_ENV_FILE if path is None else Path(path)
    if not env_path.is_file():
        return []
    try:
        text = env_path.read_text(encoding="utf-8-sig")
    except (OSError, UnicodeError):
        return []
    loaded: list[str] = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export "):].strip()
        if "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if not key.startswith(ALLOWED_PREFIX) or not key.replace("_", "").isalnum():
            continue
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        if not value or value.startswith("<") or value.lower().startswith("replace-with"):
            continue
        if key in target:
            continue
        target[key] = value
        loaded.append(key)
    return loaded
