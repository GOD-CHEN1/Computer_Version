#!/usr/bin/env python3
"""检查本地开发包是否具备启动与实验室语音所需条件。

不打印令牌、API Key 或凭据 CSV 内容；只报告环境变量/配置键名与是否已设置。
用法：
    python devpack/check_env.py
    python devpack/check_env.py --probe-tts
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from devpack.envfile import DEFAULT_ENV_FILE, load_env_file  # noqa: E402

REQUIRED_FILES = (
    "start-psyche.py",
    "tools/run_local_demo.py",
    "requirements-live.txt",
    "contracts/events.v1.json",
    "web/avatar-preview/index.html",
    "vision/runtime/worker.classic.js",
    "voice/lab.py",
    "voice/tts.py",
)


def _module_available(name: str) -> bool:
    try:
        return importlib.util.find_spec(name) is not None
    except (ImportError, ValueError):
        return False


def probe_tts(url: str, token: str = "", timeout: float = 2.5) -> dict:
    headers = {"Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(url.rstrip("/") + "/health", headers=headers)
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read(65536))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--probe-tts", action="store_true",
                        help="访问 PSYCHE_TTS_URL/health 检查实验室 TTS 是否已加载")
    parser.add_argument("--timeout", type=float, default=2.5, help="TTS 探活超时秒数")
    parser.add_argument("--env-file", default=None,
                        help="覆盖默认 devpack/lab-tts.env 的本地配置文件路径")
    args = parser.parse_args(argv)

    failures: list[str] = []
    version = sys.version_info
    print(f"Python: {version.major}.{version.minor}.{version.micro} ({sys.executable})")
    if version < (3, 11):
        failures.append("需要 Python 3.11 或更新版本")

    missing_files = [name for name in REQUIRED_FILES if not (ROOT / name).is_file()]
    print("关键文件：" + ("齐全" if not missing_files else "缺少 " + ", ".join(missing_files)))
    if missing_files:
        failures.append("项目文件不完整，请在仓库根目录重新 git clone")

    required_modules = (("flask", "Flask"), ("flask_sock", "flask-sock"),
                        ("simple_websocket", "simple-websocket"))
    optional_modules = (("dashscope", "云端对话/TTS"), ("PIL", "人像上传接口"),
                        ("funasr", "本地流式 ASR"), ("torch", "FunASR 依赖"))
    for module, label in required_modules:
        ok = _module_available(module)
        print(f"依赖 {label}: {'可用' if ok else '缺失'}")
        if not ok:
            failures.append(f"缺少 {label}，请运行 pip install -r requirements-live.txt")
    for module, label in optional_modules:
        ok = _module_available(module)
        print(f"可选 {label}: {'已安装' if ok else '未安装（不影响文字/摄像头启动）'}")

    env_file = Path(args.env_file) if args.env_file else DEFAULT_ENV_FILE
    loaded = load_env_file(env_file)
    env_label = args.env_file or "devpack/lab-tts.env"
    print(f"本地语音配置 {env_label}：" + ("已读取 " + ", ".join(loaded) if loaded else "未读取或为空"))
    backend = os.environ.get("PSYCHE_TTS_BACKEND", "auto")
    url = os.environ.get("PSYCHE_TTS_URL", "http://127.0.0.1:8430")
    token_set = bool(os.environ.get("PSYCHE_TTS_TOKEN", "").strip())
    print(f"TTS 后端: {backend}；地址: {url}；令牌: {'已设置' if token_set else '未设置'}")
    creds = os.environ.get("PSYCHE_CREDS", "").strip()
    if creds:
        print("DashScope 凭据 CSV: " + ("文件存在" if Path(creds).expanduser().is_file() else "环境变量已设置但文件不存在"))
    else:
        print("DashScope 凭据 CSV: 未通过 PSYCHE_CREDS 指定（桌面自动发现由启动器处理）")

    if args.probe_tts:
        try:
            health = probe_tts(url, os.environ.get("PSYCHE_TTS_TOKEN", ""), args.timeout)
            voices = health.get("voices") or {}
            voice_names = ", ".join(f"{key}={value.get('name', '?')}" for key, value in voices.items())
            queue = health.get("queue") or {}
            print("TTS /health: ok={ok} loaded={loaded} sample_rate={rate} voices=[{voices}] "
                  "queue.depth={depth} worker_alive={alive}".format(
                      ok=health.get("ok"), loaded=health.get("loaded"),
                      rate=health.get("sample_rate"), voices=voice_names,
                      depth=queue.get("depth"), alive=queue.get("worker_alive")))
            if health.get("ok") is not True or health.get("loaded") is not True:
                failures.append("TTS 服务未就绪（ok/loaded 不为 true）")
        except (urllib.error.URLError, OSError, ValueError, json.JSONDecodeError) as exc:
            print(f"TTS /health: 连接失败（{type(exc).__name__}: {exc}）", file=sys.stderr)
            failures.append("无法连接 PSYCHE_TTS_URL；可检查 relay 地址、SSH 隧道或令牌")

    if failures:
        print("检查未通过：")
        for item in failures:
            print(f"- {item}")
        return 1
    print("检查通过：可以启动 start-psyche.py（语音实验室是否在线以 --probe-tts 为准）。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
