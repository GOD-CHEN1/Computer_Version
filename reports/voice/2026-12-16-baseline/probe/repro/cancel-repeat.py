"""首包前打断重复探针：每轮取消后等待服务端队列清空。只发公开测试句。"""
import json
import math
import sys
import threading
import time
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(".").resolve()))
from wanghao.voice import lab  # noqa: E402

TEXT = "嗯，我在。你不用急着说清楚，想到哪儿说到哪儿就行。"
ROUNDS = 20


def health():
    with urllib.request.urlopen(lab.url() + "/health", timeout=2) as response:
        return json.loads(response.read())


def wait_idle(deadline_s=20.0):
    began = time.monotonic()
    while time.monotonic() - began <= deadline_s:
        state = health()
        if state["queue"]["active"]["task_id"] is None:
            return round((time.monotonic() - began) * 1000, 1), state
        time.sleep(0.05)
    return None, state


def one_round():
    cancelled = threading.Event()
    result = {}

    def consume():
        began = time.monotonic()
        try:
            for _chunk in lab.synthesize(TEXT, "gentle", cancelled.is_set, voice="B"):
                pass
        except Exception as exc:
            result["error"] = type(exc).__name__
        result["returned_ms"] = round((time.monotonic() - began) * 1000, 1)

    thread = threading.Thread(target=consume)
    thread.start()
    time.sleep(0.3)
    cancel_at = time.monotonic()
    cancelled.set()
    thread.join(15)
    result["cancel_to_return_ms"] = round((time.monotonic() - cancel_at) * 1000, 1)
    clear_after, state = wait_idle()
    result["queue_clear_after_cancel_ms"] = clear_after
    result["worker_alive"] = state["queue"]["worker_alive"]
    result["queue_depth_after"] = state["queue"]["depth"]
    return result


def pct(values, p):
    if not values:
        return None
    ordered = sorted(values)
    return ordered[max(0, math.ceil(p * len(ordered)) - 1)]


runs = []
for index in range(ROUNDS):
    run = one_round()
    run["round"] = index + 1
    runs.append(run)
    print(json.dumps(run, ensure_ascii=False), file=sys.stderr, flush=True)

returns = [run["cancel_to_return_ms"] for run in runs if "error" not in run]
clears = [run["queue_clear_after_cancel_ms"] for run in runs
          if run["queue_clear_after_cancel_ms"] is not None]
summary = {
    "scope": "first-packet cancellation, single request at a time, warm service",
    "rounds": ROUNDS,
    "errors": [run["round"] for run in runs if "error" in run],
    "cancel_to_return_ms": {
        "p50": pct(returns, 0.50), "p95": pct(returns, 0.95),
        "max": max(returns) if returns else None,
    },
    "queue_clear_after_cancel_ms": {
        "p50": pct(clears, 0.50), "p95": pct(clears, 0.95),
        "max": max(clears) if clears else None,
    },
    "all_cleared": len(clears) == ROUNDS,
    "final_health": health(),
    "runs": runs,
}
print(json.dumps(summary, ensure_ascii=False))
